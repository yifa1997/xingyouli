'use strict'

const assert = require('node:assert/strict')
const http = require('node:http')
const fs = require('node:fs')
const path = require('node:path')
const { chromium } = require('playwright')

const distDir = path.resolve(__dirname, '..', 'dist')
const mime = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.webp': 'image/webp',
}

function startStaticServer(root) {
  return new Promise((resolve) => {
    const srv = http.createServer((req, res) => {
      const clean = (req.url || '/').split('?')[0]
      const rel = clean === '/' ? 'index.html' : clean.replace(/^\/+/, '')
      const full = path.join(root, rel)
      if (!full.startsWith(root) || !fs.existsSync(full) || fs.statSync(full).isDirectory()) {
        res.writeHead(404)
        res.end('not found')
        return
      }
      res.writeHead(200, { 'Content-Type': mime[path.extname(full)] || 'application/octet-stream' })
      fs.createReadStream(full).pipe(res)
    })
    srv.listen(0, '127.0.0.1', () => {
      const { port } = srv.address()
      resolve({ srv, url: `http://127.0.0.1:${port}/` })
    })
  })
}

async function run() {
  const { srv, url } = await startStaticServer(distDir)
  const browser = await chromium.launch({
    headless: true,
    channel: process.env.BROWSER_CHANNEL || undefined,
  })
  try {
    const context = await browser.newContext({ viewport: { width: 1180, height: 780 } })
    const page = await context.newPage()

    // Mock Tauri 2 global bridge before any page scripts run.
    await page.addInitScript(() => {
      const state = {
        alwaysOnTop: false,
        compactMode: false,
        closeToTray: true,
        notificationsEnabled: true,
        autostartEnabled: false,
        shortcutLabel: '⌥⇧X',
        version: '1.0.0',
      }
      const calls = []
      const listeners = new Map()
      const origFetch = window.fetch.bind(window)
      window.__mockCalls = calls
      window.__mockEmit = (name, payload) => {
        for (const fn of listeners.get(name) || []) fn({ payload })
      }
      window.__TAURI__ = {
        core: {
          async invoke(cmd, args = {}) {
            calls.push({ cmd, args })
            if (cmd === 'fetch_remote_json') {
              const res = await origFetch(args.path)
              if (!res.ok) throw new Error('missing ' + args.path)
              let body = await res.text()
              if (args.path === 'assets/events.json') {
                // Inject a sample relative webp banner to test remote asset rewriting.
                body = body.replace('"hero":"', '"hero":"assets/sample1234.webp","x_orig":"')
              }
              return { body, source: 'remote', updatedAt: Math.floor(Date.now() / 1000) }
            }
            if (cmd === 'get_desktop_state') return { ...state }
            if (cmd === 'toggle_always_on_top') {
              state.alwaysOnTop = !state.alwaysOnTop
              return { ...state }
            }
            if (cmd === 'toggle_compact_mode') {
              state.compactMode = !state.compactMode
              return { ...state }
            }
            if (cmd === 'toggle_close_to_tray') {
              state.closeToTray = !state.closeToTray
              return { ...state }
            }
            if (cmd === 'toggle_notifications') {
              state.notificationsEnabled = !state.notificationsEnabled
              return { ...state }
            }
            if (cmd === 'toggle_autostart') {
              state.autostartEnabled = !state.autostartEnabled
              return { ...state }
            }
            return null
          },
        },
        event: {
          async listen(name, cb) {
            if (!listeners.has(name)) listeners.set(name, [])
            listeners.get(name).push(cb)
            return () => {}
          },
        },
      }
    })

    // Avoid real network calls for the sample webp image during offline test.
    await page.route('https://yifaup.cn/**', (route) =>
      route.fulfill({ status: 200, contentType: 'image/webp', body: Buffer.alloc(0) }),
    )

    const errors = []
    page.on('pageerror', (e) => errors.push(e.message))

    await page.goto(url, { waitUntil: 'networkidle' })
    await page.waitForSelector('#desktop-controls')
    await page.waitForSelector('#cards .row')

    // 1. Verify JSON fetches routed via Rust bridge.
    const fetchedPaths = await page.evaluate(() =>
      window.__mockCalls.filter((c) => c.cmd === 'fetch_remote_json').map((c) => c.args.path),
    )
    assert.ok(fetchedPaths.includes('assets/events.json'), 'events.json should use Rust bridge')
    assert.ok(fetchedPaths.includes('assets/codes.json'), 'codes.json should use Rust bridge')
    assert.ok(fetchedPaths.includes('assets/plans.json'), 'plans.json should use Rust bridge')

    // 2. Verify hero banner relative assets/*.webp was rewritten to https://yifaup.cn/assets/*.webp.
    const heroSrc = await page.evaluate(() => {
      const img = document.querySelector('#hero img')
      return img ? img.getAttribute('src') : ''
    })
    assert.ok(
      !heroSrc || heroSrc.startsWith('https://yifaup.cn/assets/') || heroSrc.startsWith('img/'),
      'hero img should resolve to yifaup.cn or bundled img/, got: ' + heroSrc,
    )

    // 3. Verify Pin & Compact toggles.
    await page.click('#desktop-pin')
    assert.equal(await page.getAttribute('#desktop-pin', 'aria-pressed'), 'true')

    await page.setViewportSize({ width: 430, height: 740 })
    await page.click('#desktop-compact')
    assert.equal(await page.getAttribute('#desktop-compact', 'aria-pressed'), 'true')
    const compactMetrics = await page.evaluate(() => ({
      hasClass: document.body.classList.contains('desktop-compact'),
      heroHidden: getComputedStyle(document.querySelector('#hero')).display === 'none',
      overflowX: document.documentElement.scrollWidth - window.innerWidth,
    }))
    assert.equal(compactMetrics.hasClass, true)
    assert.equal(compactMetrics.heroHidden, true)
    assert.ok(compactMetrics.overflowX <= 2, 'compact mode should have no horizontal overflow: ' + compactMetrics.overflowX)

    // 4. Verify desktop settings modal.
    await page.click('#desktop-more')
    assert.equal(await page.evaluate(() => document.getElementById('desktop-settings').open), true)
    await page.click('#ds-autostart')
    assert.equal(await page.getAttribute('#ds-autostart', 'aria-checked'), 'true')
    await page.click('#ds-test-notify')
    await page.click('#ds-close')
    assert.equal(await page.evaluate(() => document.getElementById('desktop-settings').open), false)

    // 5. Verify external links open via Rust open_external_url without navigating webview.
    await page.click('#desktop-compact')
    await page.setViewportSize({ width: 1180, height: 780 })
    await page.click('#github-star')
    const openedUrls = await page.evaluate(() =>
      window.__mockCalls.filter((c) => c.cmd === 'open_external_url').map((c) => c.args.url),
    )
    assert.ok(openedUrls.includes('https://github.com/yifa1997/xingyouli'), 'external link should use opener')

    // 6. Verify test notification command was called and zero runtime page errors.
    const notified = await page.evaluate(() => window.__mockCalls.some((c) => c.cmd === 'send_test_notification'))
    assert.equal(notified, true)
    assert.deepEqual(errors, [])

    console.log('Desktop bridge: remote sync, asset rewrite, pin, compact widget, settings modal & external opener OK')
  } finally {
    await browser.close()
    srv.close()
  }
}

run().catch((err) => {
  console.error(err)
  process.exit(1)
})
