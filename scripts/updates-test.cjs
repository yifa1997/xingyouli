const { chromium } = require('playwright')
const assert = require('node:assert/strict')
const site = process.argv[2] || 'http://127.0.0.1:5731/'
;(async () => {
  const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL || undefined })
  try {
    const p = await browser.newPage({ timezoneId: 'America/New_York' })
    p.setDefaultTimeout(6000)
    const errors = []
    p.on('pageerror', (e) => errors.push(e.message))
    const incoming = []
    let fail = false
    await p.route('**/assets/pulls.json', (r) =>
      r.fulfill(fail ? { status: 503, body: '' } : { json: incoming }),
    )
    await p.clock.install({ time: new Date('2026-12-20T15:00:00+08:00') })
    await p.goto(site)
    const star = p.locator('#github-star:has(+ #bell)')
    assert.equal(await star.getAttribute('href'), 'https://github.com/846483283/xingyouli')
    assert.equal(await star.getAttribute('target'), '_blank')
    await p.click('#bell.unread')
    await p.waitForSelector('.update-item.unread')
    const items = p.locator('.update-item')
    const dates = await p
      .locator('#updates-list time')
      .evaluateAll((nodes) => nodes.map((n) => Date.parse(n.dateTime)))
    assert.deepEqual(
      dates,
      [...dates].sort((a, b) => b - a),
    )
    assert.equal(await p.innerText('[data-entry="events-import"] time'), '14:37')
    assert((await p.locator('#updates-list h3').count()) >= 2)
    for (const width of [1440, 1151, 901, 821, 701, 390, 320]) {
      await p.setViewportSize({ width, height: width === 320 ? 568 : 820 })
      assert(
        await p.evaluate(() => {
          const list = document.querySelector('#updates-list')
          return (
            list.scrollWidth === list.clientWidth &&
            document.documentElement.scrollWidth <= innerWidth &&
            document.querySelector('#bell').getBoundingClientRect().right <= innerWidth
          )
        }),
        `Overflow at ${width}`,
      )
    }
    await p.click('[data-feed=system]')
    const systems = await items.count()
    assert(systems > 0 && systems < dates.length)
    assert.equal(await p.locator('.update-item.data').count(), 0)
    await items.first().click()
    assert.equal(await p.locator('.update-item.unread').count(), systems - 1)
    await p.click('[data-feed=data]')
    assert.equal(await p.locator('.update-item.data.unread').count(), dates.length - systems)
    await p.click('#read-all')
    assert.equal(await p.locator('.update-item.unread').count(), 0)
    assert(await p.isDisabled('#read-all'))
    await p.keyboard.press('Escape')
    assert(await p.isHidden('#updates'))
    await p.reload()
    await p.click('#bell')
    await p.waitForSelector('.update-item')
    assert.equal(await items.count(), dates.length)
    assert.equal(await p.locator('.unread').count(), 0)
    incoming.push({
      id: 'new',
      at: '2026-12-20T15:05:00+08:00',
      type: 'data',
      title: '测试拉取',
      body: '<b>新活动</b>',
    })
    await p.clock.fastForward(601000)
    await p.waitForSelector('[data-entry=new].unread')
    assert.equal(await p.locator('.update-item.unread').count(), 1)
    assert.equal(await p.innerText('[data-entry=new] .update-body'), '<b>新活动</b>')
    await p.click('#updates .close')
    assert(await p.isVisible('#bell.unread'))
    fail = true
    await p.clock.fastForward(601000)
    await p.click('#bell')
    await p.waitForSelector('#retry-updates')
    assert.equal(await items.count(), dates.length + 1)
    fail = false
    await p.click('#retry-updates')
    await p.waitForSelector('#retry-updates', { state: 'detached' })
    await p.mouse.click(2, 2)
    assert(await p.isHidden('#updates'))
    assert.deepEqual(errors, [])
    console.log('Notifications: timeline, filters, persistence, refresh, retry and mobile OK')
  } finally {
    await browser.close()
  }
})().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
