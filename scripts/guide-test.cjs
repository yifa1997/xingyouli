const { chromium } = require('playwright')
const assert = require('node:assert/strict')
const site = process.argv[2] || 'http://127.0.0.1:5731/'
;(async () => {
  const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL || undefined })
  try {
    const p = await browser.newPage({
      viewport: { width: 1280, height: 860 },
      timezoneId: 'America/New_York',
    })
    p.setDefaultTimeout(7000)
    const errors = []
    p.on('pageerror', (e) => errors.push(e.message))
    await p.clock.install({ time: new Date('2026-12-20T12:00:00+08:00') })
    await p.goto(site)
    await p.waitForSelector('article')

    // 1. Expand WW 限时活动 and open 梦野寻奇 via the card's 玩法说明 trigger.
    await p.click('[data-kind=event]')
    const trigger = p.locator('button.guide-trigger[data-detail="ww-50921"]')
    assert.equal(await trigger.count(), 1)
    await trigger.click()
    await p.waitForSelector('#detail.has-guide .gameplay')
    assert.match(await p.innerText('#detail .gameplay'), /参与条件/)
    assert.match(await p.innerText('#detail .gameplay'), /界碑/)
    const more = p.locator('#detail .guide-more')
    assert.equal(await more.count(), 1)
    assert.equal(await more.evaluate((el) => el.open), false)
    await more.locator('summary').click()
    assert.equal(await more.evaluate((el) => el.open), true)
    assert.match(await p.innerText('#detail .guide-more-body'), /排行榜/)
    const srcHref = await p.locator('#detail .guide-source a').getAttribute('href')
    assert(srcHref.startsWith('https://www.bilibili.com/opus/'))
    for (const width of [1280, 768, 390, 320]) {
      await p.setViewportSize({ width, height: 820 })
      const ok = await p.evaluate(() => {
        const d = document.querySelector('#detail')
        return d.scrollWidth <= d.clientWidth + 1 && document.documentElement.scrollWidth <= innerWidth
      })
      assert(ok, `Detail guide overflow at ${width}`)
    }
    await p.keyboard.press('Escape')

    // 2. Challenge event shows collapsible gameplay guide without blocking stages.
    await p.setViewportSize({ width: 1280, height: 860 })
    await p.click('[data-kind=challenge]')
    await p.locator('article.challenge .row').first().click()
    await p.waitForSelector('#detail.battle .challenge-guide')
    assert.equal(await p.locator('#detail .challenge-guide').evaluate((el) => el.open), false)
    await p.click('#detail .challenge-guide summary')
    assert.equal(await p.locator('#detail .challenge-guide').evaluate((el) => el.open), true)
    assert.match(await p.innerText('#detail .challenge-guide .guide-body'), /深境区|再生海域|回路增益/)
    await p.keyboard.press('Escape')

    // 3. Banner event shows concise summary and collapsible rules.
    await p.click('nav [data-game=sp]')
    await p.click('[data-kind=role]')
    await p.locator('article .row').first().click()
    await p.waitForSelector('#detail .banner-guide')
    assert.match(await p.innerText('#detail .guide-summary'), /灰姑娘/)
    await p.click('#detail .guide-more summary')
    assert.match(await p.innerText('#detail .guide-more-body'), /审视弹/)
    await p.keyboard.press('Escape')

    // 4. Growth materials skill/weapon select controls render without border/height clipping.
    await p.route('**/assets/roster-ww.json', (r) =>
      r.fulfill({
        json: {
          currency: 2,
          items: {
            2: ['贝币', '常规副本'],
            1001: ['全频战源声核', '残象掉落'],
          },
          roles: {
            '秧秧・玄翎': {
              id: 1,
              stars: 5,
              element: '气动',
              type: '迅刀',
              weapon: '天之苍苍',
              xp: 2438000,
              stats: [12238, 375, 1198],
              version: '3.8',
              upgrade: { 2: 170000, 1001: 12 },
              skills: {
                常态攻击: { 2: 500000, 1001: 20 },
                固有技能与属性节点: { 2: 300000, 1001: 10 },
              },
            },
          },
          weapons: {
            天之苍苍: {
              id: 2,
              stars: 5,
              type: '迅刀',
              atk: 587,
              version: '3.8',
              upgrade: { 2: 330000, 1001: 16 },
            },
          },
        },
      }),
    )
    await p.click('nav [data-game=ww]')
    await p.click('[data-materials=auto]')
    await p.waitForSelector('#roles')
    for (const [tabIdx, selectId] of [
      [1, '#skill-pick'],
      [2, '#weapon-pick'],
    ]) {
      await p.click(`[data-mtab="${tabIdx}"]`)
      await p.waitForSelector(selectId)
      const metrics = await p.evaluate((sel) => {
        const label = document.querySelector('.cost-select')
        const select = document.querySelector(sel)
        const ls = getComputedStyle(label)
        const ss = getComputedStyle(select)
        return {
          labelBorder: ls.borderTopWidth,
          selectHeight: select.getBoundingClientRect().height,
          fontSize: parseFloat(ss.fontSize),
          padY: parseFloat(ss.paddingTop) + parseFloat(ss.paddingBottom),
        }
      }, selectId)
      assert.equal(metrics.labelBorder, '0px', `${selectId} outer label border`)
      assert(
        metrics.selectHeight - metrics.padY >= metrics.fontSize * 1.2,
        `${selectId} text clipped: ${JSON.stringify(metrics)}`,
      )
    }
    await p.keyboard.press('Escape')

    // 5. HTML escaping & unsafe URL rejection.
    const nowSec = Math.floor(Date.parse('2026-12-20T12:00:00+08:00') / 1000)
    await p.route('**/assets/events.json', (r) =>
      r.fulfill({
        json: {
          sync: { ww: nowSec },
          events: [
            {
              id: 'ww-xss',
              game: 'ww',
              kind: 'event',
              name: '安全测试活动',
              sub: '测试',
              start: nowSec - 3600,
              end: nowSec + 3600,
              guide: {
                summary: '<img src=x onerror=alert(1)>',
                requirement: '<b>等级≥10</b>',
                sections: [{ title: '规则', items: ['<script>bad()</script>'] }],
                source: { label: '坏链接', url: 'javascript:alert(1)' },
              },
            },
          ],
        },
      }),
    )
    await p.click('nav [data-game=ww]')
    await p.reload()
    await p.click('button.guide-trigger[data-detail="ww-xss"]')
    await p.waitForSelector('#detail .gameplay')
    assert.equal(await p.innerText('#detail .guide-summary'), '<img src=x onerror=alert(1)>')
    assert.equal(await p.locator('#detail .guide-source').count(), 0)
    assert.deepEqual(errors, [])
    console.log('Gameplay guides: card trigger, expand/collapse, challenge, banner, mobile & XSS OK')
  } finally {
    await browser.close()
  }
})().catch((err) => {
  console.error(err)
  process.exitCode = 1
})
