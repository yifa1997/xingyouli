const { chromium } = require('playwright')
const assert = require('node:assert/strict')
;(async () => {
  const b = await chromium.launch({ channel: process.env.BROWSER_CHANNEL || undefined })
  try {
    const p = await b.newPage({ timezoneId: 'America/New_York', viewport: { width: 390, height: 844 } })
    const midnight = Date.parse('2027-01-01T00:00:00+08:00') / 1000
    await p.clock.install({ time: new Date((midnight - 15) * 1000) })
    await p.route('**/events.json', (route) =>
      route.fulfill({
        json: {
          sync: { ww: midnight },
          events: [
            {
              id: 'ww-1',
              game: 'ww',
              name: '测试一',
              kind: 'role',
              sub: '第一期',
              hero: 'img/ww.svg',
              start: midnight - 3000,
              end: midnight - 1,
            },
            {
              id: 'ww-2',
              game: 'ww',
              name: '测试二',
              kind: 'role',
              sub: '第二期',
              hero: 'img/ww.svg',
              start: midnight,
              end: midnight + 600,
            },
          ],
        },
      }),
    )
    await p.goto(process.argv[2] || 'http://127.0.0.1:5731/')
    await p.waitForSelector('article')
    await p.clock.pauseAt(new Date((midnight - 3) * 1000))
    assert.equal(await p.locator('.live').count(), 1)
    assert.equal(await p.locator('.soon').count(), 1)
    assert.equal(await p.locator('h1').textContent(), '测试一')
    assert.match(await p.locator('#date').textContent(), /12月31日/)
    await p.clock.runFor(4000)
    assert.equal(await p.locator('h1').textContent(), '测试二')
    assert.match(await p.locator('#date').textContent(), /1月1日/)
    assert.equal(await p.locator('.soon').count(), 0)
    assert.equal(await p.locator('article').count(), 1)
    await p.selectOption('#status', 'ended')
    assert.equal(await p.locator('.ended').count(), 1)
    await p.clock.fastForward(601000)
    assert.equal(await p.locator('.ended').count(), 2)
    assert.equal(await p.locator('.art').count(), 0)
    console.log('Date, active banner and countdown transitions OK')
  } finally {
    await b.close()
  }
})().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
