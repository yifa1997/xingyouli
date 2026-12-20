const { chromium } = require('playwright')
const assert = require('node:assert/strict')
;(async () => {
  const b = await chromium.launch({ channel: process.env.BROWSER_CHANNEL || undefined })
  try {
    const p = await b.newPage({ viewport: { width: 390, height: 844 }, timezoneId: 'America/Los_Angeles' })
    const errors = []
    p.setDefaultTimeout(8000)
    p.on('pageerror', (e) => errors.push(e.message))
    const base = Date.parse('2026-12-20T02:00:00+08:00')
    await p.clock.install({ time: new Date(base) })
    await p.goto(process.argv[2] || 'http://127.0.0.1:5731/')
    await p.waitForSelector('.stream-quick')
    const close = () => p.keyboard.press('Escape')
    const amount = async () => Number(await p.locator('.pull-summary b').first().innerText())
    for (const [game, free, monthly, paid] of [
      ['ww', 77, 100, 109],
      ['ys', 61, 84, 93],
      ['sp', 136, 159, 169],
    ]) {
      await p.click('nav [data-game=' + game + ']')
      for (const width of [320, 360, 390, 701, 1024, 1101, 1341]) {
        await p.setViewportSize({ width, height: 844 })
        assert(
          await p.evaluate(() =>
            [...document.querySelectorAll('.stream-quick strong,.pull-quick strong')].every(
              (i) => i.scrollWidth <= i.clientWidth + 1,
            ),
          ),
          game + width,
        )
      }
      await p.setViewportSize({ width: 320, height: 800 })
      await p.click('[data-panel=pulls]')
      assert.equal(await amount(), free)
      await p.click('[data-tier="1"]')
      assert.equal(await amount(), monthly)
      await p.click('[data-tier="2"]')
      assert.equal(await amount(), paid)
      assert(
        await p.evaluate(
          () =>
            document.querySelector('#panel').scrollWidth <= document.querySelector('#panel').clientWidth + 1,
        ),
      )
      await p.click('[data-tier="0"]')
      await p.click('.income input')
      const lower = await amount()
      assert(lower < free)
      await close()
      await p.reload()
      await p.click('[data-panel=pulls]')
      assert.equal(await amount(), lower)
      await p.click('[data-allincome]')
      assert.equal(await amount(), free)
      if (game === 'ww') {
        await p.click('[data-version="4.0"]')
        // 4.0: official activity rewards + regular income + the remaining estimates.
        assert.equal(await amount(), 112)
        assert.equal(await p.locator('.income-status.official').count(), 12)
      }
      await close()
      await p.click('[data-panel=stream]')
      assert.match(await p.innerText('#stream'), game === 'sp' ? /待官宣/ : /预计/)
      assert(
        await p
          .locator('.live-actions a')
          .getAttribute('href')
          .then((h) => h.startsWith('https://live.bilibili.com/')),
      )
      await p.fill('#stream-input', '2026-12-23T19:15')
      await p.click('#custom-timer [type=submit]')
      assert((await p.innerText('#stream')).includes('2026/12/23 19:15'))
      await p.click('[data-clearstream]')
      assert.equal(await p.locator('[data-clearstream]').count(), 0)
      await p.click('#stream [data-panel=codes]')
      await p.waitForSelector('.coupon')
      await close()
      console.log(game, 'tiers, selection, custom time, mobile OK')
    }
    await p.click('nav [data-game=ww]')
    await p.route('**/assets/codes.json', (r) =>
      r.fulfill({
        json: {
          sync: {},
          codes: [],
          streams: { ww: { version: '4.1', start: base / 1000 + 3600, link: 'https://www.kurobbs.com/' } },
        },
      }),
    )
    await p.reload()
    await p.waitForSelector('.stream-quick')
    await p.click('[data-panel=stream]')
    await p.locator('#stream strong').filter({ hasText: '已官宣' }).waitFor()
    await p.clock.fastForward(3600000)
    assert.match(await p.innerText('#stream'), /已到开播时间/)
    await p.clock.fastForward(7200000)
    assert.match(await p.innerText('#stream'), /待官宣/)
    await close()
    await p.clock.fastForward(50 * 3600 * 1000)
    assert.match(await p.innerText('.pull-quick'), /4[.]0/)
    assert.deepEqual(errors, [])
    console.log('Official time priority, start and expiry, version change OK')
  } finally {
    await b.close()
  }
})().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
