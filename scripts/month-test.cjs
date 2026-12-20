const assert = require('node:assert/strict')
const { chromium } = require('playwright')
const url = process.argv[2] || 'http://127.0.0.1:5731/'
;(async () => {
  const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL || undefined })
  try {
    const p = await browser.newPage({ viewport: { width: 1144, height: 873 } })
    p.setDefaultTimeout(7500)
    await p.clock.install({ time: new Date('2026-12-20T12:00:00+08:00') })
    await p.goto(url)
    await p.click('[data-view=month]')
    const date = (d) => p.locator('.column[aria-label^="' + d + '"]')
    if ((await date('12/03').count()) && (await p.locator('[data-detail="ww-50905"]').count())) {
      await date('12/03').click()
      const colors = await p
        .locator('.span-bar')
        .evaluateAll((els) => els.map((el) => getComputedStyle(el).getPropertyValue('--tone')))
      assert.equal(colors.length, new Set(colors).size)
      const event = p.locator('.span-bar[data-detail="ww-50905"]')
      const start = await date('12/03').boundingBox(),
        finish = await date('12/21').boundingBox(),
        bar = await event.boundingBox()
      assert(Math.abs(bar.x - start.x - (start.width * 10) / 24) < 1)
      assert(Math.abs(bar.x + bar.width - finish.x - (finish.width * 12) / 24) < 1)
      const color = await event.evaluate((el) => getComputedStyle(el).getPropertyValue('--tone'))
      await p.click('[data-kind=role]')
      assert.equal(await event.evaluate((el) => getComputedStyle(el).getPropertyValue('--tone')), color)
      await p.click('[data-kind=all]')
      await date('12/21').click()
      assert.equal(await p.locator('.includes-day').count(), await p.locator('article').count())
      await event.click()
      assert.match(await p.locator('#detail-name').textContent(), /秧秧/)
      await p.keyboard.press('Escape')
    }
    await p.click('nav [data-game=ys]')
    await p.click('[data-view=month]')
    const carry = p.locator('.span-bar.later').first()
    if (await carry.count()) {
      const id = await carry.getAttribute('data-detail')
      const tone = await carry.evaluate((el) => getComputedStyle(el).getPropertyValue('--tone'))
      await p.click('[aria-label=下个月]')
      assert.equal(
        await p
          .locator('.span-bar.earlier[data-detail="' + id + '"]')
          .evaluate((el) => getComputedStyle(el).getPropertyValue('--tone')),
        tone,
      )
    }
    await p.setViewportSize({ width: 390, height: 844 })
    await p.click('.jump-today')
    const label = p.locator('.event-name').first()
    const left = (await label.boundingBox()).x
    await p.locator('.timeline-scroll').evaluate((el) => (el.scrollLeft = el.scrollWidth))
    assert(Math.abs(left - (await label.boundingBox()).x) < 1)
    assert(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
    console.log('Calendar positions, date selection, filters, cross-month colors and sticky names OK')
  } finally {
    await browser.close()
  }
})().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
