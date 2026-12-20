'use strict'

// Load only the current game's reference file. A failed request can be retried.
const references = new Map()
function referenceFile(key) {
  if (!references.has(key)) {
    references.set(
      key,
      fetch(key + '.json')
        .then((res) => {
          if (!res.ok) throw Error(res.status)
          return res.json()
        })
        .catch((err) => {
          references.delete(key)
          throw err
        }),
    )
  }
  return references.get(key)
}
const numeric = (v) => v.toLocaleString('zh-CN')
const referenceLink = (url, label) =>
  '<a class="reference" href="' +
  esc(url) +
  '" target="_blank" rel="noreferrer">' +
  esc(label) +
  icons('external-link') +
  '</a>'
const stageNotes = (notes = []) => notes.map((n) => '<div class="mechanic">' + esc(n) + '</div>').join('')

function bossHint(hint) {
  return hint ? '<span class="boss-hint">（' + esc(hint) + '）</span>' : ''
}

function floorBuffs(buffs) {
  if (!buffs?.length) return ''
  return (
    '<dl class="floor-buffs" aria-label="地脉异常">' +
    buffs.map(([half, text]) => '<dt>' + esc(half) + '</dt><dd>' + esc(text) + '</dd>').join('') +
    '</dl>'
  )
}

// Always resolve against the complete schedule, including in calendar
// and favorites views where the visible rows can omit either rotation.
function challengeWindows(e) {
  const periods = events
    .filter((r) => r.game === e.game && r.series === e.series)
    .sort((a, b) => a.start - b.start)
  const current = periods.findLast((r) => state(r) === 'live')
  const next = periods.find((r) => state(r) === 'soon' && (!current || r.start > current.end))
  return { current, next }
}

function periodControls(e, origin) {
  const inDialog = !!origin
  if (!inDialog && !groupedPeriods()) return action('detail', e.id, icons('swords') + '关卡详情')
  const { current, next } = challengeWindows(e)
  const options = [
    ['current', '当期', current, '未开放'],
    ['next', '下一期', next, '待公布'],
  ]
  if (inDialog && origin !== current && origin !== next) {
    options.push(['selected', '所选期', origin])
  }
  const links = options
    .map(([key, label, row, empty]) => {
      const stamp = row
        ? (row.forecast || row.uncertain ? '预计 ' : '') + format(row.start).slice(0, 5)
        : empty
      const description = row ? label + ' · ' + challengeDate(row) : label + empty
      const text =
        '<span>' + label + '</span>' + (inDialog ? '<small>' + stamp + (row ? ' 开启' : '') + '</small>' : '')
      const attrs = row ? 'data-detail="' + esc(row.id) + '"' : 'disabled'
      return action(
        'period',
        key,
        text,
        attrs + ' title="' + esc(description) + '"' + (inDialog ? ' aria-pressed="' + (e === row) + '"' : ''),
      )
    })
    .join('')
  return (
    '<div class="' +
    (inDialog ? 'period-tabs' : 'period-links') +
    '" role="group" aria-label="' +
    esc(e.name) +
    '期次">' +
    (inDialog ? '' : icons('swords')) +
    links +
    '</div>'
  )
}

function goldTokens(tokens = []) {
  if (!tokens.length) return ''
  const cards = tokens.map((token) => {
    const art = token.icon
      ? '<img src="assets/tokens/' + esc(token.icon) + '.webp" width="38" height="38" alt="">'
      : icons('gem')
    const effect = esc(token.effect).replace(/\d+(?:\.\d+)?(?:%|秒)/g, '<b>$&</b>')
    return (
      '<div class="token-item"><a href="https://ww.nanoka.cc/item/' +
      esc(token.id) +
      '" target="_blank" rel="noreferrer">' +
      art +
      '<span>' +
      esc(token.name) +
      '</span></a><div>' +
      effect +
      '</div></div>'
    )
  })
  return (
    '<details class="gold-tokens" open><summary>金色信物<small class="token-limit"></small></summary>' +
    '<div class="token-list">' +
    cards.join('') +
    '</div></details>'
  )
}

function hpChange({ hp, history }) {
  if (history === 'new') return ['new', 'NEW']
  if (history === 'seen') return ['missing', '暂无同难度记录']
  if (!(hp > 0 && history?.hp > 0)) return ['missing', hp > 0 ? '暂无对照' : '待收录']
  if (hp === history.hp) return ['flat', '持平']
  const pct = Math.abs((hp - history.hp) / history.hp) * 100
  const text = (pct < 0.01 ? '<0.01' : pct.toFixed(2)) + '%'
  return hp > history.hp ? ['up', '↑ ' + text] : ['down', '↓ ' + text]
}

function hpStat(m, series) {
  const old = m.history
  if (!old && !m.hp) return ''
  const current = m.hp > 0 ? '<b>' + numeric(m.hp) + '</b>' : '待收录'
  const label = series === 'matrix' ? '估算生命' : '生命'
  const [kind, text] = hpChange(m)
  const badge = '<span class="hp-badge hp-' + kind + '">' + esc(text) + '</span>'
  const value = '<span>' + label + ' ' + current + '</span>'
  if (!old?.period) return value + (old === 'new' || m.hp ? badge : '')
  const prior = [
    old.period,
    old.location,
    old.level && 'Lv.' + old.level,
    old.hp > 0 ? label + ' ' + numeric(old.hp) : '血量未收录',
  ]
    .filter(Boolean)
    .join(' · ')
  return (
    value +
    '<details class="hp-detail"><summary aria-label="' +
    esc((m.name || m.title) + '，' + text + '，查看上次出场') +
    '">' +
    (m.hp ? badge : '<span class="hp-badge hp-missing">上次出场</span>') +
    '</summary><div>上次出场 · ' +
    esc(prior) +
    '</div></details>'
  )
}

function hpSummary(tab, series) {
  const units = tab.blocks.flatMap((b) =>
    b.sides?.length ? b.sides.flatMap((s) => s.units) : ['war', 'theater'].includes(series) ? [b] : [],
  )
  if (!units.length) {
    return series === 'hotel' && tab.notes?.some((n) => n.includes('可能遭遇'))
      ? '<div class="hp-summary">血量变化 · 仅有可能遭遇的名单，暂无每周实战血量。</div>'
      : ''
  }
  if (units.every((m) => !m.hp && !m.history))
    return (
      '<div class="hp-summary">血量变化 · ' +
      (series === 'brainstorm' ? '首期记录，' : '') +
      '血量待收录。</div>'
    )
  const counts = { up: 0, down: 0, flat: 0, new: 0, missing: 0 }
  for (const m of units) counts[hpChange(m)[0]]++
  const labels = { up: '↑ 上升', down: '↓ 下降', flat: '持平', new: 'NEW', missing: '暂无对照' }
  const summary = Object.entries(counts)
    .filter(([, n]) => n)
    .map(([k, n]) => '<span class="hp-' + k + '">' + labels[k] + ' ' + n + '</span>')
    .join('')
  const scope =
    { abyss: '同楼层', matrix: '同模式、同轮次', tower: '同难度（左右塔互通）', brainstorm: '同假说' }[
      series
    ] || '同难度'
  return (
    '<div class="hp-summary"><strong>血量变化</strong>' +
    summary +
    '<div>按出场次数统计，与上次在本玩法' +
    scope +
    '出场时对比。' +
    (units.some((m) => m.history?.period) ? '点开标记查看详情。' : '') +
    (counts.new ? 'NEW 表示收录以来首次出现。' : '') +
    (series === 'matrix' && units.some((m) => m.hp) ? '血量为估算值。' : '') +
    '</div></div>'
  )
}

function renderUnits(side, series) {
  const enemies = side.units
    .map((m) => {
      const stats =
        hpStat(m, series) +
        [
          ['攻击', m.atk],
          ['防御', m.def],
          ['积分上限', m.points],
        ]
          .filter(([, v]) => v > 0)
          .map(([n, v]) => '<span>' + n + ' <b>' + numeric(v) + '</b></span>')
          .join('')
      return (
        '<li><div><span class="enemy">' +
        esc(m.name) +
        '</span>' +
        bossHint(m.hint) +
        ' <small>Lv.' +
        esc(m.level) +
        '</small>' +
        (m.tag ? '<small class="enemy-tag">' + esc(m.tag) + '</small>' : '') +
        '</div>' +
        (stats ? '<div class="enemy-stats">' + stats + '</div>' : '') +
        '</li>'
      )
    })
    .join('')
  return (
    '<div class="side">' +
    (side.label ? '<div class="side-name">' + esc(side.label) + '</div>' : '') +
    '<ul>' +
    enemies +
    '</ul></div>'
  )
}
function stageBlock(block, series) {
  const extra = (block.extras || [])
    .map(([name, value]) => '<div class="trait"><b>' + esc(name) + '</b>' + esc(value) + '</div>')
    .join('')
  return (
    '<div class="stage-block"><div class="stage-line"><h4>' +
    esc(block.title) +
    bossHint(block.hint) +
    '</h4>' +
    (block.meta ? '<span>' + esc(block.meta) + '</span>' : '') +
    '</div>' +
    (['theater', 'war'].includes(series) && !block.sides?.length && (block.history || block.hp)
      ? '<div class="enemy-stats boss-hp">' + hpStat(block, series) + '</div>'
      : '') +
    stageNotes(block.notes) +
    (block.sides || []).map((side) => renderUnits(side, series)).join('') +
    (extra.length > 460 ? '<details><summary>展开全部效果</summary>' + extra + '</details>' : extra) +
    '</div>'
  )
}
const stageHelp = {
  abyss: ['这里展示第 11、12 层，每层 3 间，分上下半场。', 'gi', 'tower'],
  theater: ['本期可用元素、开幕角色和首领需等轮换名单公布。', 'gi', 'rolecombat'],
  war: ['根据难度查看各阶段的敌人与机制。高难度下需准备多支队伍。', 'gi', 'leyline'],
  tower: ['左右塔仅展示第 4 层，中塔展示第 1 至 4 层。', 'ww', 'tower'],
  wastes: ['无尽湍渊按得分评级，挑战前可为两队分别搭配信物。', 'ww', 'slash'],
  matrix: ['各阶段的回路增益、角色强化及敌人随轮换变化。', 'ww', 'newtower'],
  brainstorm: ['完成长期课题第 10 假说后解锁。请准备两支队伍，按通关剩余时间获得星级。'],
}
// Filter the view, not the cached rotation shared by the calendar and favorites.
function visibleStages(series, tabs) {
  if (series === 'wastes') return tabs.filter((t) => t.label === '无尽湍渊')
  if (series === 'abyss') return tabs.filter((t) => ['第 11 层', '第 12 层'].includes(t.label))
  if (series === 'tower') {
    return tabs
      .map((t) => ({
        ...t,
        blocks: t.blocks.filter((b) =>
          t.label === '深境之塔' ? /^第 [1-4] 层$/.test(b.title) : b.title === '第 4 层',
        ),
      }))
      .filter((t) => t.blocks.length)
  }
  return tabs
}

async function showStages(e, preferredTab) {
  const container = $('#stages')
  const date = cn(e.start).toISOString().slice(0, 10)
  const key = e.series + '/' + date
  try {
    const data = await referenceFile('assets/stages-' + e.game)
    if (!container.isConnected) return
    const season = data[key] || (e.series === 'hotel' && data['hotel/weekly'])
    const tabs = visibleStages(e.series, season?.tabs || [])
    if (!tabs.length) {
      const [rule, g, path] = stageHelp[e.series] || ['']
      const url = g
        ? 'https://' + g + '.nanoka.cc/' + path
        : 'https://silverpalace.life/zh-hans/database/thought-experiment/'
      container.innerHTML =
        '<div class="stage-intro"><h3>本期关卡尚未收录</h3>' +
        stageNotes([rule]) +
        referenceLink(url, '查看最新资料') +
        '</div>'
      return
    }
    const preview = season.preview
      ? '测试服数据 · 可能调整'
      : state(e) === 'soon'
        ? '未开放 · 以实装为准'
        : ''
    const source = season.version ? 'Nanoka · v' + season.version : 'SilverPalace.life'
    container.innerHTML =
      '<div class="stage-intro"><h3>' +
      icons('swords') +
      esc(season.title) +
      (e.series === 'wastes' ? ' · ' + esc(tabs[0].label) : '') +
      '</h3>' +
      (preview ? '<small class="pre-release">' + preview + '</small>' : '') +
      stageNotes(season.notes) +
      goldTokens(season.tokens) +
      '</div>' +
      (e.series === 'wastes'
        ? ''
        : '<div class="stage-tabs" role="group" aria-label="选择关卡或难度">' +
          tabs.map((t, i) => button('stage', i, esc(t.label), false)).join('') +
          '</div>') +
      '<div class="stage-content" aria-live="polite"></div>'
    const show = (index) => {
      const tab = tabs[index]
      const limit = container.querySelector('.token-limit')
      if (limit) {
        const uses = season.tokens[0].uses
        limit.textContent = tab.unlimited
          ? tab.label + '不限次数'
          : uses && season.tokens.every((t) => t.uses === uses)
            ? '每件限用 ' + uses + ' 次'
            : ''
      }
      container
        .querySelectorAll('[data-stage]')
        .forEach((b, i) => b.setAttribute('aria-pressed', i === index))
      container.querySelector('.stage-content').innerHTML =
        stageNotes(tab.notes) +
        floorBuffs(tab.halfBuffs) +
        hpSummary(tab, e.series) +
        tab.blocks.map((block) => stageBlock(block, e.series)).join('') +
        '<div class="stage-source">' +
        (e.game === 'sp' ? '关卡资料' : '数值仅供参考') +
        referenceLink(tab.url || season.url, source) +
        (e.game === 'ys'
          ? referenceLink(
              'https://alioth.wiki/gi/monster/',
              ['theater', 'war'].includes(e.series) ? '血量与机制 · Alioth' : '机制参考 · Alioth',
            )
          : '') +
        '</div>'
    }
    container.onclick = (ev) => {
      const b = ev.target.closest('[data-stage]')
      if (b) {
        const dialog = container.closest('dialog')
        const offset =
          container.querySelector('.stage-intro').getBoundingClientRect().bottom -
          dialog.getBoundingClientRect().top
        const target = dialog.scrollTop + offset - 1
        show(Number(b.dataset.stage))
        if (offset < 0) dialog.scrollTop = target
      }
    }
    const match = tabs.findIndex((tab) => tab.label === preferredTab)
    const initial = tabs.findIndex((tab) => tab.label === season.tabs[season.initial]?.label)
    show(match >= 0 ? match : Math.max(initial, 0))
  } catch (error) {
    container.innerHTML =
      '<div class="stage-intro">关卡资料加载失败。' + action('reload-stages', 1, '重新加载') + '</div>'
    container.onclick = (ev) => {
      if (ev.target.closest('[data-reload-stages]')) showStages(e, preferredTab)
    }
  }
}

const catalogs = {}
const roleName = (name) => name?.replaceAll('秧秧·玄翎', '秧秧・玄翎')
const sortedNames = (names) => [...names].sort((a, b) => a.localeCompare(b, 'zh-CN'))
let skillPick = '',
  weaponPick = ''
function resetPicks() {
  skillPick = ''
  weaponPick = ''
}
function costSelect(id, caption, names, value, weapons) {
  return (
    '<label class="cost-select">' +
    caption +
    '<select id="' +
    id +
    '">' +
    names
      .map(
        (n) =>
          '<option value="' +
          esc(n) +
          '" ' +
          (n === value ? 'selected' : '') +
          '>' +
          (weapons ? esc(weapons[n].stars) + '★　' : '') +
          esc(n) +
          '</option>',
      )
      .join('') +
    '</select></label>'
  )
}
function growthGuide(catalog, role, tab) {
  let detail = role,
    amounts = role.upgrade,
    controls = '',
    kind = 'character'
  let scope =
    (game === 'ww' ? '突破至 90 级 · 另需角色经验 ' : '1 → 90 级 · 含经验书搭配，所需经验 ') +
    numeric(role.xp)
  if (tab === 1) {
    const full = game === 'ww' ? '全部技能与节点' : '三项天赋合计'
    const names = [full, ...Object.keys(role.skills)]
    if (!names.includes(skillPick)) skillPick = full
    controls = costSelect('skill-pick', '培养项目', names, skillPick)
    amounts = {}
    for (const [name, costs] of Object.entries(role.skills)) {
      if (skillPick !== full && name !== skillPick) continue
      for (const [id, n] of Object.entries(costs)) amounts[id] = (amounts[id] || 0) + n
    }
    scope =
      skillPick === '固有技能与属性节点'
        ? '解锁全部固有技能与属性节点'
        : '技能 1 → 10 级' + (game === 'ww' && skillPick === full ? ' · 含固有技能与属性节点' : '')
  }
  if (tab === 2) {
    const names = sortedNames(
      Object.keys(catalog.weapons).filter((n) => catalog.weapons[n].type === role.type),
    ).sort((a, b) => catalog.weapons[b].stars - catalog.weapons[a].stars)
    if (!names.includes(weaponPick)) weaponPick = role.weapon || names[0]
    detail = catalog.weapons[weaponPick]
    kind = 'weapon'
    controls = costSelect('weapon-pick', role.type, names, weaponPick, catalog.weapons)
    scope = '突破至 90 级 · 不含强化经验 · 满级基础攻击 ' + detail.atk
    amounts = detail.upgrade
  }
  const priority = (id) => {
    if (+id === catalog.currency) return 4
    if (game === 'ww' && (id.startsWith('414') || id.startsWith('426'))) return 0
    if (game === 'ys' && (id.startsWith('113') || (id.startsWith('10') && +id < 104000))) return 0
    return id === '104001' || id === '104003' ? 3 : 1
  }
  const rows = Object.entries(amounts)
    .sort(([a], [b]) => priority(a) - priority(b))
    .map(([id, n]) => {
      const [name, how] = catalog.items[id]
      return [name, n, how, false, id]
    })
  const url = 'https://' + (game === 'ww' ? 'ww' : 'gi') + '.nanoka.cc/' + kind + '/' + detail.id
  const stats = ['生命', '攻击', '防御']
    .map((n, i) => '<span>' + n + ' <b>' + numeric(role.stats[i]) + '</b></span>')
    .join('')
  const profile =
    '<div class="role-stats"><div>' +
    esc(role.stars + '★ ' + role.element + ' · ' + role.type) +
    '<small>Lv.90</small></div>' +
    stats +
    '</div>'
  const beta = detail.preview ? '<small class="pre-release">测试服资料，实装后可能调整</small>' : ''
  return { scope, rows, controls, profile, beta, url, source: 'Nanoka · v' + detail.version }
}
function bindSearch(names, choose) {
  const input = $('.guide-search input'),
    results = $('.guide-search div')
  const normalize = (n) => n.replace(/[・·\s]/g, '').toLowerCase()
  input.oninput = () => {
    const keyword = normalize(input.value)
    const matches = names.filter((n) => normalize(n).includes(keyword))
    results.hidden = !keyword
    results.innerHTML =
      matches.map((n) => action('match', n, esc(n))).join('') || '<small>没有匹配的角色</small>'
  }
  input.onkeydown = (ev) => {
    if (ev.key === 'Enter' && !ev.isComposing && !results.hidden) results.querySelector('button')?.click()
  }
  results.onclick = (ev) => {
    const b = ev.target.closest('[data-match]')
    if (b) choose(b.dataset.match)
  }
}
