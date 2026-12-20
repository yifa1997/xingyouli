const { chromium } = require('playwright')
const assert = require('node:assert/strict')
const url = process.argv[2] || 'http://127.0.0.1:5731/'
;(async () => {
  const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL || undefined })
  try {
    const p = await browser.newPage({
      viewport: { width: 1440, height: 940 },
      timezoneId: 'America/New_York',
    })
    const errors = []
    p.on('pageerror', (e) => errors.push(e.message))
    p.on('response', (res) => {
      if (res.status() >= 400) errors.push([res.status(), res.url()])
    })
    const click = (selector) => p.locator(selector).first().click({ timeout: 6000 })
    const report = async () => {
      await p.waitForSelector('article', { timeout: 10000 })
      await p.waitForLoadState('networkidle')
      console.log(
        await p.evaluate(() => {
          const entries = [
            ...performance.getEntriesByType('navigation'),
            ...performance.getEntriesByType('resource'),
          ]
          return {
            bytes: entries.reduce((s, r) => s + r.transferSize, 0),
            body: entries.reduce((s, r) => s + r.encodedBodySize, 0),
            requests: entries.length,
            loaded: document.querySelectorAll('img[src]').length,
          }
        }),
      )
    }
    await p.clock.install({ time: new Date('2026-12-20T12:00:00+08:00') })
    await p.goto(url)
    await report()
    await p.goto(url)
    await report()
    const games = ['ww', 'ys', 'sp']
    for (const game of games) {
      await click('nav [data-game=' + game + ']')
      const count = await p.locator('article').count()
      console.log(game, count, await p.locator('h1').textContent())
      assert(count > 0)
      if (await p.locator('.art img').count()) await p.locator('.art img').evaluate((i) => i.decode())
      for (const width of [1440, 1024, 820, 768, 701, 600, 390, 360, 320]) {
        await p.setViewportSize({ width, height: 850 })
        const overflow = await p.evaluate(() => document.documentElement.scrollWidth > innerWidth)
        assert(!overflow, game + ' ' + width + ' overflow')
      }
      await p.setViewportSize({ width: 390, height: 844 })
      await click('[data-view=month]')
      assert(await p.locator('.grid .today').count())
      await click('[aria-label=下个月]')
      await click('[aria-label=上个月]')
      await click('.jump-today')
      await click('[data-view=list]')
    }
    await click('nav [data-game=ww]')
    await click('article .star')
    await click('#favorites')
    assert.equal(await p.locator('article').count(), 1)
    await p.reload()
    await click('#favorites')
    assert.equal(await p.locator('article').count(), 1)
    await click('#favorites')
    await click('[data-kind=double]')
    if (await p.locator('article').count()) {
      await click('.row')
      const download = p.waitForEvent('download', { timeout: 5000 })
      await click('[data-export]')
      const file = await download
      const body = require('fs').readFileSync(await file.path(), 'utf8')
      assert.match(body, /DTEND:\d{8}T\d{6}Z/)
      console.log(body.slice(80, 260))
      await click('.close')
    }
    await click('[data-kind=all]')
    await p.selectOption('#status', 'soon')
    assert.equal(await p.locator('article:not(.soon)').count(), 0)
    await p.selectOption('#status', 'open')
    await click('#sort')
    await click('.row')
    await p.keyboard.press('Escape')
    assert(!(await p.locator('#detail').isVisible()))
    assert.deepEqual(errors, [])
    console.log('OK')
  } finally {
    await browser.close()
  }
})().catch((err) => {
  console.error(err)
  process.exitCode = 1
})
