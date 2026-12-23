'use strict'
const $ = (s) => document.querySelector(s)
const games = { ww: '鸣潮', ys: '原神', sp: '白银之城' }
const sites = {
  ww: 'https://mc.kurogames.com/main/news',
  ys: 'https://ys.mihoyo.com/main/news',
  sp: 'https://silverpalace.leyuansu.com/zh-cn/news',
}
const kinds = {
  all: '全部',
  challenge: '深渊更新',
  role: '角色卡池',
  weapon: '武器卡池',
  event: '限时活动',
  regular: '常规活动',
  double: '双倍掉落',
  gift: '签到福利',
}
const types = {
  challenge: 'refresh-cw',
  regular: 'calendar-days',
  role: 'sparkles',
  weapon: 'swords',
  event: 'calendar-range',
  double: 'layers-3',
  gift: 'gift',
}
const icons = (n) => '<svg aria-hidden="true"><use href="icons.svg#' + n + '"/></svg>'
const esc = (s) =>
  String(s).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;')
const pad = (n) => String(n).padStart(2, '0')
const day = 86400,
  offset = 28800
const now = () => Math.floor(Date.now() / 1000)
const cn = (t) => new Date((t + offset) * 1000)
const today = () => Math.floor((now() + offset) / day) * day - offset
const format = (t, year = false) => {
  const d = cn(t)
  return (
    (year ? d.getUTCFullYear() + '/' : '') +
    pad(d.getUTCMonth() + 1) +
    '/' +
    pad(d.getUTCDate()) +
    ' ' +
    pad(d.getUTCHours()) +
    ':' +
    pad(d.getUTCMinutes())
  )
}
function read(k, def) {
  try {
    return JSON.parse(localStorage.getItem('star-calendar:' + k)) ?? def
  } catch {
    return def
  }
}
function save(k, v) {
  try {
    localStorage.setItem('star-calendar:' + k, JSON.stringify(v))
  } catch {
    toast('浏览器未开启本地存储')
  }
}
let game = read('game', 'ww'),
  kind = 'all',
  view = 'list',
  order = 0,
  favorites = false,
  hero = 0,
  selected = today(),
  lastDay = today()
if (!Object.hasOwn(games, game)) game = 'ww'
const stars = new Set(read('stars', []))
let events = [],
  sync = {},
  boundary = Infinity,
  toastTimer,
  opened
const state = (e) => (now() < e.start ? 'soon' : now() > e.end ? 'ended' : 'live')
const label = (e) => ({ soon: '即将开始', live: '进行中', ended: '已结束' })[state(e)]
const title = (e) => (e.kind === 'role' && !e.sub.includes('自选') ? e.sub + ' · ' + e.name : e.name)
const gameEvents = () => events.filter((e) => e.game === game)
const activeRoles = () => gameEvents().filter((e) => e.hero && state(e) === 'live')
const heroArt = (e) =>
  '<picture>' +
  (e.mobile ? '<source media="(max-width:700px)" srcset="' + e.mobile + '">' : '') +
  '<img fetchpriority="high" src="' +
  e.hero +
  '" alt="' +
  esc(e.name) +
  '立绘"></picture>'
const action = (a, v, body, extra = '') =>
  '<button data-' + a + '="' + esc(v) + '" ' + extra + '>' + body + '</button>'
const button = (a, v, text, active) => action(a, v, text, 'aria-pressed="' + active + '"')
const left = () => icons('chevron-left'),
  right = () => icons('chevron-right')
function toast(text) {
  $('#notice').textContent = text
  clearTimeout(toastTimer)
  toastTimer = setTimeout(() => ($('#notice').textContent = ''), 2000)
}
function timeLeft(t, full = false) {
  const n = Math.max(0, t - now()),
    values = [Math.floor(n / day), Math.floor(n / 3600) % 24, Math.floor(n / 60) % 60, n % 60]
  return values
    .map((v, i) => (full || (i === 0 ? v : i < 3 || n < 3600) ? '<b>' + pad(v) + '</b>' + '天时分秒'[i] : ''))
    .join('')
}
function tick() {
  if (document.hidden) return
  if (now() >= refreshPlannerAt) {
    renderTools()
    if (panel.open && $('#stream')) showStream()
  }
  if (now() >= nextCodeEnd) {
    renderTools()
    if (panel.open && $('#panel-title').textContent === '兑换码') showCodes()
  }
  if (lastDay !== today() || now() >= boundary) {
    if (selected === lastDay) selected = today()
    lastDay = today()
    render()
    if ($('#detail').open) {
      const previous = events.find((e) => e.id === opened)
      const followingCurrent = $('#detail [data-period="current"][aria-pressed="true"]')
      const replacement =
        followingCurrent && previous && state(previous) === 'ended'
          ? challengeWindows(previous).current
          : null
      showDetail(replacement?.id || opened, true)
    }
    return
  }
  $('#clock').textContent = cn(now()).toISOString().slice(11, 19)
  document.querySelectorAll('[data-time]').forEach((el) => {
    const t = Number(el.dataset.time)
    if (el.dataset.full || t - now() < 3600 || el.dataset.minute !== String(Math.floor((t - now()) / 60))) {
      el.innerHTML = timeLeft(t, !!el.dataset.full)
      el.dataset.minute = String(Math.floor((t - now()) / 60))
    }
  })
}
function renderHero() {
  const choices = activeRoles(),
    e = choices[hero] || choices[0]
  if (!e) {
    $('#hero').innerHTML =
      '<div class="wrap fallback"><img src="img/' +
      game +
      '.svg" alt=""><h1>' +
      games[game] +
      '</h1><span>暂无已收录的当期角色卡池</span></div>'
    return
  }
  const dots = choices
    .map((n, i) =>
      action('slide', i, '', 'aria-label="' + esc(n.name) + '" aria-pressed="' + (n.id === e.id) + '"'),
    )
    .join('')
  $('#hero').innerHTML =
    '<div class="art" data-art="' +
    e.id +
    '">' +
    heroArt(e) +
    '</div>' +
    '<div class="wrap billboard"><div class="eyebrow"><i></i>限定角色 UP<span></span>' +
    esc(e.sub) +
    '</div>' +
    '<h1>' +
    esc(e.name) +
    '</h1><div class="count"><span>距卡池结束</span><strong data-full="1" data-time="' +
    e.end +
    '"></strong></div>' +
    action('detail', e.id, '查看详情' + icons('arrow-right'), 'class="primary"') +
    (choices.length > 1
      ? '<div class="slides">' +
        action('slide', (hero + choices.length - 1) % choices.length, left(), 'aria-label="上一位角色"') +
        dots +
        action('slide', (hero + 1) % choices.length, right(), 'aria-label="下一位角色"') +
        '</div>'
      : '') +
    '</div>'
  tick()
}
function render() {
  const scroll = $('#kinds').scrollLeft
  boundary = Math.min(...events.flatMap((e) => [e.start, e.end + 1]).filter((n) => n > now()))
  document.body.dataset.game = game
  $('#games').innerHTML = Object.keys(games)
    .map((k) =>
      button(
        'game',
        k,
        '<img width="32" height="32" alt="" src="img/' + k + '.svg">' + games[k],
        k === game,
      ),
    )
    .join('')
  $('#favorites').setAttribute('aria-pressed', favorites)
  const date = cn(now())
  $('#date').textContent =
    date.getUTCMonth() + 1 + '月' + date.getUTCDate() + '日  星期' + '日一二三四五六'[date.getUTCDay()]
  $('#modes').innerHTML =
    button('view', 'list', icons('list') + '列表', view === 'list') +
    button('view', 'month', icons('calendar-days') + '月历', view === 'month')
  $('#kinds').innerHTML = Object.entries(kinds)
    .map(([k, v]) =>
      button(
        'kind',
        k,
        (types[k] ? icons(types[k]) : '') + (game === 'sp' && k === 'weapon' ? '动机卡池' : v),
        kind === k,
      ),
    )
    .join('')
  $('#kinds').scrollLeft = scroll
  $('#sort span').textContent = ['默认排序', '结束优先', '开始优先'][order]
  const overdue = now() - sync[game] > 86400
  $('#foot').innerHTML =
    '<a href="' +
    sites[game] +
    '" target="_blank" rel="noopener">' +
    games[game] +
    '官方公告 ' +
    icons('external-link') +
    '</a><span>国服 · 北京时间 (UTC+8)</span><span class="' +
    (overdue ? 'warn' : '') +
    '">' +
    (sync[game] ? (overdue ? '数据可能过期 · ' : '') + '更新于 ' + format(sync[game]) : '暂无同步记录') +
    '</span>'
  renderHero()
  renderTools()
  renderList()
}
// Assign colors before filtering, so a pool keeps its color across months and views.
const timelineColors = [
  '#b79bfa',
  '#66ccbe',
  '#f4b477',
  '#83b7ff',
  '#f28eaa',
  '#b3d883',
  '#8b94fc',
  '#f5d279',
  '#72d2ee',
  '#de98ed',
  '#61d5a2',
  '#f39276',
  '#9bb4de',
  '#cecb78',
  '#74a7f1',
  '#eea1cd',
  '#68baba',
  '#b39aca',
]
function timelineColor(index) {
  return timelineColors[index] || 'hsl(' + ((index * 137.508) % 360) + ' 65% 72%)'
}

function renderCalendar(rows) {
  const d = cn(selected),
    y = d.getUTCFullYear(),
    m = d.getUTCMonth()
  const first = Date.UTC(y, m, 1) / 1000 - offset,
    end = Date.UTC(y, m + 1, 1) / 1000 - offset
  const count = (end - first) / day
  const previous = $('#calendar .timeline-scroll')
  const oldScroll = previous?.dataset.first === String(first) ? previous.scrollLeft : null
  const included = rows.filter((e) => e.start < end && e.end >= first)
  const colors = new Map(gameEvents().map((e, i) => [e.id, timelineColor(i)]))
  const hits = (t) => included.filter((e) => e.start < t + day && e.end >= t).length
  const fields = Array.from({ length: count }, (_, i) => {
    const t = first + i * day,
      dow = cn(t).getUTCDay()
    const styles = ['column', t === today() ? 'today' : '', dow === 6 || dow === 0 ? 'weekend' : ''].join(' ')
    const label = format(t).slice(0, 5) + '，' + hits(t) + ' 项活动'
    return action(
      'day',
      t,
      '<span><small>' + '日一二三四五六'[dow] + '</small><b>' + (i + 1) + '</b></span>',
      'class="' +
        styles +
        '" style="grid-column:' +
        (i + 2) +
        '" aria-pressed="' +
        (selected === t) +
        '" aria-label="' +
        label +
        '" title="' +
        label +
        '"',
    )
  }).join('')
  const lines = included
    .map((e, i) => {
      const a = Math.max(e.start, first),
        b = Math.min(e.end + 1, end)
      const from = ((a - first) / (end - first)) * 100,
        width = ((b - a) / (end - first)) * 100
      const continuesLeft = e.start < first,
        continuesRight = e.end >= end
      const range = format(e.start, true) + ' — ' + format(e.end, true)
      const tip = esc(e.name + ' · ' + range + (e.series ? ' · ' + challengeDate(e) : ''))
      const style = 'style="grid-row:' + (i + 2) + ';--tone:' + colors.get(e.id) + '"'
      const name = action(
        'detail',
        e.id,
        '<i></i><span>' +
          esc(e.name) +
          (e.endEstimated ? ' · 截止预计' : e.forecast || e.uncertain ? ' · 预计' : '') +
          '</span>',
        'class="event-name" title="' + tip + '" ' + style,
      )
      const cls =
        'span-bar' +
        (from > 50 ? ' align-left' : '') +
        (continuesLeft ? ' earlier' : '') +
        (continuesRight ? ' later' : '') +
        (selected <= e.end && selected + day > e.start ? ' includes-day' : '')
      const text =
        '<span>' +
        (continuesLeft ? '‹ ' : '') +
        format(e.start) +
        '</span><span>' +
        format(e.end) +
        (continuesRight ? ' ›' : '') +
        '</span>'
      const sameDate = Math.floor((e.start + offset) / day) === Math.floor((e.end + offset) / day)
      const compact = format(e.start) + (sameDate ? ' – ' + format(e.end).slice(6) : ' – ' + format(e.end))
      const bar = action(
        'detail',
        e.id,
        text + '<em>' + compact + '</em>',
        'class="' +
          cls +
          '" style="--from:' +
          from +
          '%;--span:' +
          width +
          '%" title="' +
          tip +
          '" aria-label="' +
          tip +
          '"',
      )
      return name + '<div class="track" ' + style + '>' + bar + '</div>'
    })
    .join('')
  const todayButton = action('day', today(), '今天', 'class="jump-today"')
  $('#calendar').innerHTML =
    '<section class="month"><div>' +
    action('day', Date.UTC(y, m - 1, 1) / 1000 - offset, left(), 'aria-label="上个月"') +
    '<strong>' +
    y +
    ' 年 ' +
    (m + 1) +
    ' 月</strong>' +
    action('day', end, right(), 'aria-label="下个月"') +
    todayButton +
    '</div><div class="timeline-scroll" data-first="' +
    first +
    '"><div class="grid" style="--n:' +
    count +
    ';--lines:' +
    Math.max(included.length, 1) +
    '">' +
    '<div class="corner">活动名称 <small>' +
    included.length +
    ' 项</small></div>' +
    fields +
    lines +
    '</div></div></section><h3>' +
    format(selected).slice(0, 5) +
    ' 当日活动 <small>' +
    hits(selected) +
    ' 项</small></h3>'
  const wrap = $('.timeline-scroll'),
    active = wrap.querySelector('[aria-pressed=true]')
  const pinned = wrap.querySelector('.corner').offsetWidth
  const mid = active.offsetLeft + active.offsetWidth / 2
  wrap.scrollLeft = oldScroll ?? mid - (wrap.clientWidth + pinned) / 2
  if (mid < wrap.scrollLeft + pinned || mid > wrap.scrollLeft + wrap.clientWidth)
    wrap.scrollLeft = mid - (wrap.clientWidth + pinned) / 2
  if (!included.length)
    wrap
      .querySelector('.grid')
      .insertAdjacentHTML('beforeend', '<div class="no-events">本月暂无匹配的活动</div>')
}

function favorite(e, full = false) {
  const active = stars.has(e.id)
  return action(
    'star',
    e.id,
    icons('star') + (full ? (active ? '已收藏' : '收藏活动') : ''),
    'class="star" aria-pressed="' +
      active +
      '" aria-label="' +
      (active ? '取消收藏' : '收藏') +
      esc(e.name) +
      '"',
  )
}
const lazy = new IntersectionObserver(
  (entries) => {
    for (const { target, isIntersecting } of entries) {
      if (!isIntersecting) continue
      target.src = target.dataset.src
      lazy.unobserve(target)
    }
  },
  { rootMargin: '75px' },
)
function progress(e) {
  return Math.max(0, Math.min(100, (100 * (now() - e.start)) / (e.end - e.start)))
}
function card(e, i) {
  const s = state(e),
    current = s === 'live',
    pct = progress(e)
  const date = e.series ? challengeDate(e) : format(e.start) + '<span>—</span>' + format(e.end)
  const text =
    e.kind === 'weapon' && game === 'sp'
      ? '动机卡池'
      : e.kind === 'event' && groupFor(e) === 'regular'
        ? kinds.regular
        : kinds[e.kind]
  const remain =
    s === 'ended'
      ? format(e.end)
      : (current ? '剩余' : '距开始') + '<strong data-time="' + (current ? e.end : e.start) + '"></strong>'
  return (
    '<article class="' +
    e.kind +
    ' ' +
    s +
    '">' +
    action(
      'detail',
      e.id,
      (e.series
        ? ''
        : '<div class="thumb"><img ' +
          (i > 2 ? 'data-' : '') +
          'src="' +
          (e.img || 'img/' + game + '.svg') +
          '" alt=""></div>') +
        '<div class="meta"><div><span class="type">' +
        text +
        '</span><h3>' +
        esc(title(e)) +
        '</h3></div>' +
        '<div class="dates">' +
        icons('calendar-range') +
        date +
        '</div></div>' +
        '<div class="remaining"><div><span class="state">' +
        label(e) +
        '</span><span class="time">' +
        remain +
        '</span></div><div class="bar"><i style="width:' +
        pct.toFixed(2) +
        '%"></i></div></div>',
      'class="row"',
    ) +
    favorite(e) +
    '<div class="row-extra">' +
    reward(e) +
    (e.series ? periodControls(e) : '') +
    (e.kind === 'role'
      ? action('materials', e.sub.includes('自选') ? 'auto' : e.name, icons('book-open') + '材料')
      : '') +
    (!e.series && !['role', 'weapon'].includes(e.kind) && e.guide
      ? action('detail', e.id, icons('book-open') + '玩法说明', 'class="guide-trigger"')
      : '') +
    (!e.sub.includes('自选') ? guides(e) : '') +
    '</div>' +
    '</article>'
  )
}
function challengeDate(e) {
  const prefix = e.forecast || e.uncertain || (e.endEstimated && state(e) !== 'soon') ? '预计' : ''
  if (state(e) === 'soon') return prefix + format(e.start) + ' 开启'
  if (e.reset && state(e) === 'live') return prefix + format(e.end + 1) + ' 重置'
  return prefix + format(e.end) + (state(e) === 'ended' ? ' 已结束' : ' 截止')
}
function groupFor(e) {
  if (e.kind === 'challenge') return 'challenge'
  if (['role', 'weapon'].includes(e.kind)) return 'banner'
  if (
    e.kind === 'gift' ||
    /电台|纪行|行令|礼包|维护|砺行修远|绮衣珍赏|服饰/.test(e.name) ||
    e.id === 'ww-50922'
  )
    return 'regular'
  return 'event'
}
const expanded = read('sections', {})
function renderGroups(rows) {
  if (kind !== 'all' || favorites || rows.length < 2) return rows.map(card).join('')
  const groups = [
    ['challenge', '深渊更新', 'refresh-cw'],
    ['event', '限时活动', 'calendar-range'],
    ['regular', '常规活动', 'calendar-days'],
    ['banner', game === 'sp' ? '角色与动机卡池' : '角色与武器卡池', 'sparkles'],
  ]
  const first = groupFor(rows[0])
  return groups
    .map(([key, name, icon]) => {
      const items = rows.filter((e) => groupFor(e) === key)
      if (!items.length) return ''
      const id = game + '-' + key
      const show = expanded[id] ?? key === (rows.some((e) => e.series) ? 'challenge' : first)
      const moment = (e) => (state(e) === 'soon' ? e.start : e.end)
      const nearest = items
        .slice()
        .sort(
          (a, b) => Number(state(a) === 'ended') - Number(state(b) === 'ended') || moment(a) - moment(b),
        )[0]
      const summary = nearest.series
        ? challengeDate(nearest)
        : format(moment(nearest)) +
          (state(nearest) === 'soon' ? ' 开启' : state(nearest) === 'ended' ? ' 已结束' : ' 截止')
      return (
        '<section class="collection ' +
        key +
        '"><button class="group-toggle" data-section="' +
        id +
        '" aria-controls="items-' +
        id +
        '" aria-expanded="' +
        show +
        '">' +
        icons(icon) +
        '<b>' +
        name +
        '</b><small>' +
        items.length +
        '</small><span>' +
        esc(nearest.name) +
        '</span><time>' +
        esc(summary) +
        '</time>' +
        icons('chevron-down') +
        '</button><div class="group-items" id="items-' +
        id +
        '" ' +
        (show ? '' : 'hidden') +
        '>' +
        items.map((e, i) => card(e, show ? i : i + 3)).join('') +
        '</div></section>'
      )
    })
    .join('')
}
const groupedPeriods = () => view === 'list' && $('#status').value === 'open' && !favorites
function renderList() {
  const status = $('#status').value
  let rows = gameEvents().filter(
    (e) =>
      (!favorites || stars.has(e.id)) &&
      (kind === 'all' || (['event', 'regular'].includes(kind) ? groupFor(e) === kind : kind === e.kind)) &&
      (status === 'open' ? view === 'month' || state(e) !== 'ended' : state(e) === status),
  )
  // Show one current window per recurring mode. Month view and explicit filters retain all periods.
  if (groupedPeriods()) {
    const visible = new Map()
    rows = rows.filter((e) => {
      if (!e.series) return true
      if (!visible.has(e.series)) {
        const { current, next } = challengeWindows(e)
        visible.set(e.series, current || next)
      }
      return visible.get(e.series) === e
    })
  }
  const priority = (e) => (e.series && state(e) === 'soon' ? e.start : e.end)
  const lead = ['role', 'double', 'event', 'weapon', 'gift'].map((k) =>
    rows.find((e) => e.kind === k && state(e) === 'live'),
  )
  const rank = (e) => (lead.includes(e) ? lead.indexOf(e) : 5)
  rows.sort((a, b) =>
    order === 1
      ? a.end - b.end
      : order === 2
        ? a.start - b.start
        : rank(a) - rank(b) || priority(a) - priority(b),
  )
  if (view === 'month') {
    renderCalendar(rows)
    rows = rows.filter((e) => e.start < selected + day && e.end >= selected)
  } else $('#calendar').replaceChildren()
  const empty = favorites ? '本次筛选中没有已收藏的活动' : '暂无符合条件的活动'
  lazy.disconnect()
  $('#cards').innerHTML =
    renderGroups(rows) ||
    '<div class="empty">' +
      icons(favorites ? 'star' : 'calendar-days') +
      empty +
      action('reset', 1, '查看全部活动') +
      '</div>'
  document.querySelectorAll('img[data-src]').forEach((el) => lazy.observe(el))
  tick()
}
const safeHref = (url) => (typeof url === 'string' && url.startsWith('https://') ? url : '')
function renderGuideSection(sec) {
  return (
    '<div class="guide-section">' +
    (sec.title ? '<h4>' + esc(sec.title) + '</h4>' : '') +
    '<ul>' +
    sec.items.map((item) => '<li>' + esc(item) + '</li>').join('') +
    '</ul></div>'
  )
}
function renderGuideSource(source) {
  const href = safeHref(source?.url)
  if (!href) return ''
  const label = source.label || '官方动态'
  const extra = source.pics ? ' · 含 ' + source.pics + ' 张官方图文' : ''
  return (
    '<div class="guide-source"><a href="' +
    esc(href) +
    '" target="_blank" rel="noopener noreferrer">' +
    esc(label + extra) +
    icons('external-link') +
    '</a></div>'
  )
}
function renderGuide(e) {
  const g = e.guide
  if (!g) return ''
  const sections = Array.isArray(g.sections) ? g.sections.filter((s) => s?.items?.length) : []
  const reqHtml = g.requirement
    ? '<div class="guide-req"><b>参与条件</b><span>' + esc(g.requirement) + '</span></div>'
    : ''
  const sumHtml = g.summary ? '<p class="guide-summary">' + esc(g.summary) + '</p>' : ''
  const srcHtml = renderGuideSource(g.source)
  if (!reqHtml && !sumHtml && !sections.length && !srcHtml) return ''

  const badge =
    g.source?.label === 'B站官方动态'
      ? '官方动态'
      : e.series && !e.noticeId
        ? '模式规则'
        : '官方说明'

  if (e.series) {
    return (
      '<details class="gameplay challenge-guide"><summary><span class="guide-head">' +
      icons('book-open') +
      '<b>玩法说明</b><small>' +
      badge +
      '</small></span>' +
      icons('chevron-down') +
      '</summary><div class="guide-body">' +
      reqHtml +
      sumHtml +
      sections.map(renderGuideSection).join('') +
      srcHtml +
      '</div></details>'
    )
  }

  if (e.kind === 'role' || e.kind === 'weapon') {
    const more = reqHtml + sections.map(renderGuideSection).join('')
    return (
      '<div class="gameplay banner-guide"><div class="guide-head">' +
      icons('book-open') +
      '<b>卡池说明</b><small>' +
      badge +
      '</small></div>' +
      sumHtml +
      (more
        ? '<details class="guide-more"><summary>查看开放条件与详细规则' +
          icons('chevron-down') +
          '</summary><div class="guide-more-body">' +
          more +
          '</div></details>'
        : '') +
      srcHtml +
      '</div>'
    )
  }

  const heading = e.kind === 'gift' ? '活动与领取说明' : '玩法说明'
  const totalItems = sections.reduce((sum, s) => sum + s.items.length, 0)
  const totalChars = sections.reduce((sum, s) => sum + s.items.join('').length, 0)
  let bodyHtml = ''
  if (sections.length <= 2 && totalItems <= 5 && totalChars <= 460) {
    bodyHtml = sections.map(renderGuideSection).join('')
  } else if (sections.length) {
    const first = sections[0]
    const firstChars = first.items.join('').length
    const splitFirst = first.items.length > 4 || firstChars > 420
    const visibleFirst = splitFirst ? { ...first, items: first.items.slice(0, 3) } : first
    const restSections = [
      ...(splitFirst ? [{ title: '', items: first.items.slice(3) }] : []),
      ...sections.slice(1),
    ]
    const restTitles = restSections.map((s) => s.title).filter(Boolean)
    const restCount = restSections.reduce((sum, s) => sum + s.items.length, 0)
    const moreHint = restTitles.length ? restTitles.slice(0, 2).join('、') : '余下 ' + restCount + ' 条'
    bodyHtml =
      renderGuideSection(visibleFirst) +
      '<details class="guide-more"><summary>展开完整详细介绍（' +
      esc(moreHint) +
      '）' +
      icons('chevron-down') +
      '</summary><div class="guide-more-body">' +
      restSections.map(renderGuideSection).join('') +
      '</div></details>'
  }

  return (
    '<div class="gameplay"><div class="guide-head">' +
    icons('book-open') +
    '<b>' +
    heading +
    '</b><small>' +
    badge +
    '</small></div>' +
    reqHtml +
    sumHtml +
    bodyHtml +
    srcHtml +
    '</div>'
  )
}
function showDetail(id, switching = false) {
  const e = events.find((e) => e.id === id),
    d = $('#detail')
  if (!e) {
    d.close()
    return
  }
  const selectedPeriod = switching && d.querySelector('[data-period="selected"]')?.dataset.detail
  const origin = selectedPeriod && events.find((r) => r.id === selectedPeriod)
  const preferredTab = switching ? d.querySelector('[data-stage][aria-pressed=true]')?.textContent : null
  opened = id
  d.classList.toggle('battle', !!e.series)
  d.classList.toggle('has-guide', !e.series && !!e.guide)
  const live = state(e) === 'live'
  const notes = {
    'ww-50926':
      '联觉等级达到 19 级后，完成「无音清剿」并消耗结晶波片可获双倍奖励。每天可领取 3 次，北京时间 04:00 刷新。',
    'ww-50905': '五星共鸣者「秧秧・玄翎」的唤取概率提升。同期四星角色为丹瑾、白芷和渊武。',
    'sp-34': '行令购买提前一小时关闭，请在 02:59:59 前完成购买。',
  }
  const guideHtml = renderGuide(e)
  d.innerHTML =
    action('close', 1, icons('x'), 'aria-label="关闭" class="close"') +
    (e.series ? '' : e.hero ? heroArt(e) : e.img ? '<img src="' + e.img + '" alt="">' : '') +
    '<section><small>' +
    games[game] +
    ' · ' +
    esc(e.sub || kinds[e.kind]) +
    '</small><h2 id="detail-name">' +
    esc(e.name) +
    '</h2>' +
    '<p class="countdown">' +
    (state(e) === 'ended'
      ? '已结束'
      : (live ? (e.endEstimated ? '预计距结束' : '距结束') : '距开始') +
        '<strong data-full="1" data-time="' +
        (live ? e.end : e.start) +
        '"></strong>') +
    '</p>' +
    (e.series ? periodControls(e, origin || e) : '') +
    '<p class="period"><span>开始　' +
    format(e.start, true) +
    (e.estimated ? '（版本更新后，预计）' : '') +
    '</span><br><span>' +
    (e.endEstimated ? '预计结束　' : '结束　') +
    format(e.end, true) +
    (e.end % 60 === 59 ? ':59' : '') +
    '</span></p>' +
    (e.series
      ? '<div class="inside">' +
        reward(e) +
        guides(e) +
        '</div>' +
        guideHtml +
        '<div id="stages">正在读取关卡…</div>'
      : '') +
    (e.series
      ? '<p class="cycle-note"><b>' +
        esc(challengeDate(e)) +
        '</b><br>' +
        esc(e.notes) +
        (e.forecast ? ' 本期按周期推算。' : '') +
        ' <a target="_blank" rel="noreferrer" href="' +
        esc(e.source) +
        '">排期来源' +
        icons('external-link') +
        '</a></p>'
      : '') +
    (!e.series
      ? '<div class="inside">' +
        reward(e) +
        guides(e) +
        (e.kind === 'role'
          ? action('materials', e.sub.includes('自选') ? 'auto' : e.name, icons('book-open') + '养成材料')
          : '') +
        '</div>' +
        (guideHtml || (notes[id] ? '<p>' + notes[id] + '</p>' : ''))
      : '') +
    '<small>以上均为北京时间，以游戏内公告为准。</small><div class="actions">' +
    favorite(e, true) +
    action('export', id, icons('calendar-plus') + '导出日历') +
    '</div></section>'
  if (!d.open) d.showModal()
  d.scrollTop = 0
  if (e.series) showStages(e, preferredTab)
  if (switching) d.querySelector('[data-period][aria-pressed=true]')?.focus({ preventScroll: true })
  tick()
}
function exportEvent(id) {
  const e = events.find((e) => e.id === id)
  const utc = (t) => new Date(t * 1000).toISOString().replaceAll(/[-:]/g, '').slice(0, 15) + 'Z'
  const summary = (games[game] + ' · ' + title(e)).replaceAll(/[\r\n]/g, '').replaceAll(/[\\,;]/g, '\\$&')
  const data = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Star Calendar//CN',
    'BEGIN:VEVENT',
    'UID:' + id + '@star-calendar',
    'DTSTAMP:' + utc(now()),
    'DTSTART:' + utc(e.start),
    'DTEND:' + utc(e.end + (e.series ? 1 : 0)),
    'SUMMARY:' + (e.endEstimated ? '[截止预计] ' : e.forecast || e.uncertain ? '[预计] ' : '') + summary,
    'END:VEVENT',
    'END:VCALENDAR',
    '',
  ].join('\r\n')
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([data], { type: 'text/calendar;charset=utf-8' }))
  a.download = e.id + '.ics'
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 1000)
}
function reset() {
  kind = 'all'
  favorites = false
  selected = today()
  view = 'list'
  $('#status').value = 'open'
  order = 0
}
function navigateTo(target) {
  if (!target || typeof target !== 'object') return
  const targetGame = target.game && Object.hasOwn(games, target.game) ? target.game : null
  if (targetGame && targetGame !== game) {
    game = targetGame
    save('game', game)
    hero = 0
    reset()
  }
  if ($('#updates')?.open) $('#updates').close()
  if (panel.open) panel.close()
  if ($('#detail').open) $('#detail').close()

  if (target.kind === 'event') {
    const ev =
      (target.id && events.find((e) => e.id === target.id)) ||
      (target.series &&
        events
          .filter((e) => e.game === game && e.series === target.series)
          .sort(
            (a, b) =>
              Number(state(a) === 'ended') - Number(state(b) === 'ended') ||
              (target.sub ? Number(!a.sub.includes(target.sub)) - Number(!b.sub.includes(target.sub)) : 0) ||
              a.start - b.start,
          )[0])
    if (ev) {
      if (ev.game !== game) {
        game = ev.game
        save('game', game)
        hero = 0
      }
      reset()
      if (state(ev) === 'ended') $('#status').value = 'ended'
      const sectionId = game + '-' + groupFor(ev)
      expanded[sectionId] = true
      save('sections', expanded)
      render()
      showDetail(ev.id)
      return
    }
    reset()
    render()
    $('#cards')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
    toast('该活动已不在当前排期中，已定位到活动列表')
    return
  }
  if (target.kind === 'events') {
    reset()
    if (target.filterKind && Object.hasOwn(kinds, target.filterKind)) kind = target.filterKind
    render()
    $('#cards')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
    return
  }
  if (target.kind === 'month') {
    reset()
    view = 'month'
    render()
    $('#calendar')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
    return
  }
  if (target.kind === 'pulls') {
    render()
    const versions = plans[game]?.versions || []
    const picked = target.version ? versions.find((v) => v.v === target.version) : null
    showPulls(picked || currentPlan())
    return
  }
  if (target.kind === 'stream') {
    render()
    showStream()
    return
  }
  if (target.kind === 'codes') {
    render()
    showCodes()
    return
  }
  if (target.kind === 'materials') {
    render()
    showMaterials(target.role || 'auto')
  }
}
document.addEventListener('click', (ev) => {
  const b = ev.target.closest('button')
  if (!b) return
  if (b.closest('#budget, #custom-timer, #stages, .guide-search, #bell, #updates')) return
  const p = b.dataset
  if (p.section) {
    const show = b.getAttribute('aria-expanded') !== 'true'
    b.setAttribute('aria-expanded', show)
    b.nextElementSibling.hidden = !show
    expanded[p.section] = show
    save('sections', expanded)
    return
  }
  if (p.game) {
    game = p.game
    save('game', game)
    hero = 0
    reset()
  } else if (p.panel || p.materials || p.scheduled || p.hint || p.copy || p.dismiss || p.mtab) return
  else if (p.reset) reset()
  else if (p.kind) kind = p.kind
  else if (p.slide) {
    hero = +p.slide
    return renderHero()
  } else if (p.day) {
    selected = +p.day
    return renderList()
  } else if (p.view) view = p.view
  else if (p.detail) {
    const switching = !!b.closest('.period-tabs')
    if (switching && p.detail === opened) return
    return showDetail(p.detail, switching)
  } else if (p.close) return $('#detail').close()
  else if (p.export) return exportEvent(p.export)
  else if (p.star) {
    if (stars.has(p.star)) stars.delete(p.star)
    else stars.add(p.star)
    save('stars', [...stars])
    renderList()
    if ($('#detail').open)
      b.outerHTML = favorite(
        events.find((e) => e.id === p.star),
        true,
      )
    else toast(stars.has(p.star) ? '已加入我的收藏' : '已取消收藏')
    return
  } else if (b.id === 'favorites') {
    const on = !favorites
    reset()
    favorites = on
  } else if (b.id === 'sort') order = (order + 1) % 3
  else if (b.id === 'retry') return loadData()
  render()
})
$('#detail').onclick = (ev) => {
  if (ev.target === $('#detail')) $('#detail').close()
}
$('#status').onchange = renderList
document.addEventListener('visibilitychange', tick)
let lastUpdate = 0
async function loadData() {
  try {
    const res = await fetch('assets/events.json')
    if (!res.ok) throw Error(res.status)
    const data = await res.json()
    events = data.events
    sync = data.sync
    lastUpdate = now()
    render()
  } catch (err) {
    console.error(err)
    if (!events.length)
      $('#cards').innerHTML = '<p class="empty">活动加载失败<button id="retry">重新加载</button></p>'
  }
}
;('use strict')
// Preview dates are only shown as exact times after a dated game announcement arrives.
const previews = {
  ww: [
    [
      '4.0 上半',
      '2026-12-22',
      '安娜、爱弥斯、莫宁',
      '魇欲、永远的启明星、宙算仪轨',
      '版本更新后',
      'https://www.zw148.com/news/8258.html',
    ],
    [
      '4.0 下半',
      '',
      '露希尔、清宵、达妮娅',
      '喵呜、云琅、赝作的矮星',
      '具体日期待公布',
      'https://www.zw148.com/news/8258.html',
      '2027-01-31',
    ],
  ],
  ys: [
    [
      '7.3 下半',
      '',
      '尼可、法尔伽',
      '',
      '具体时间待公布',
      'https://wiki.biligame.com/ys/原神7.3版本前瞻直播总结',
      '2027-01-26',
    ],
  ],
  sp: [
    [
      '限定剧目',
      '2027-01-04',
      '红蔷薇',
      '蔷薇战争',
      '具体时刻待公布',
      'https://tinystatic.happyelements.cn/official/image/20261204/2f8df914d65c94e41d341164a53fd860.png',
    ],
    [
      '旧愿与新雪',
      '2027-01-25',
      '绊生',
      '无愿无回',
      '具体时刻待公布',
      'https://tinystatic.happyelements.cn/official/image/20261204/2f8df914d65c94e41d341164a53fd860.png',
    ],
  ],
}
const info = {
  'ww-50918': [
    '星声 ×1,200、调频仪 ×5、特级调谐器 ×100、特级密音筒 ×10、特级共鸣促剂 ×8、特级能源核心 ×8、贝币 ×53 万、印章 / 头像 / 自拍动作 / 表情 / 相框各 ×1',
    '90–150 分钟',
  ],
  'ww-50921': [
    '星声 ×300、特级调谐器 ×400、特级密音筒 ×31、凝素特级物资箱 ×24、特级拾遗封装箱 ×42、贝币 ×52 万、称号 ×1',
    '30–50 分钟',
  ],
  'ww-50916': ['唤声涡纹 ×5、浮金波纹 ×5', '每天 1 分钟，共 7 天'],
  'ww-50917': ['星声 ×300、调频仪 ×5、特级密音筒 ×10、特级调谐器 ×100、贝币 ×20 万', '每天 1 分钟，共 7 天'],
  'ww-50924': ['免费档 · 唤声涡纹 ×5、调频仪 ×6、结晶溶剂 ×5', '每天 10–15 分钟'],
  'ww-50926': ['声骸材料 ×2，每天 3 次，04:00 刷新', '每天 5–10 分钟'],
  'ww-50922': ['服饰 ×1、头像 ×1，特惠价 1,980 月相', '购买约 1 分钟'],
  'ww-50953': ['维护补偿 · 星声 ×300、结晶溶剂 ×2', '维护 7 小时，领取约 1 分钟'],
  'ys-22053': ['速核寒锋套装 ×1、重现晶簇（按进度）', '每周 20–40 分钟'],
  'ys-22044': ['原石 ×420（攻略统计）、祝圣油膏、冒险家的经验、精锻用魔矿、摩拉', '15–30 分钟'],
  'ys-22039': ['第八幕两项任务原石各 ×30，限时额外奖励数量待核实', '3–5 小时'],
  'ys-22042': ['免费档 · 相遇之缘 ×5，付费档可另选 4 星武器 ×1', '每天 10–15 分钟'],
  'ys-21971': ['额外原石 ×400', '2–4 小时'],
  'ys-21892': ['自选命星 ×1，需完成 8 次每周目标', '每天 10–15 分钟，每周 5 天'],
  'sp-50': ['稳定剂 ×10', '领取约 1 分钟'],
  'sp-37': ['审视弹 ×20、解谜弹 ×10', '分 3 封邮件，约 1 分钟'],
  'sp-36': ['首次免费 ×1，奖池含审视弹 ×10、马匹 ×1、外观 ×1 等，抽满 10 次可得全部', '抽取约 1–3 分钟'],
  'sp-32': ['付费 · 两种限时礼匣各含对应弹药 ×10、盎司 ×10,000', '购买约 1 分钟'],
  'sp-34': [
    '免费档 · 演绎弹 ×5，付费档另含反应釜晶体 ×680、审视弹 ×5、演绎弹 ×2、行令谜题集 ×1',
    '每天 10–20 分钟',
  ],
}
function reward(e) {
  const banner = ['role', 'weapon'].includes(e.kind)
  const [prize, duration] = info[e.id] || [
    banner
      ? e.sub.includes('自选')
        ? '自选 UP 目标，抽取结果随机'
        : '限定 UP · 抽取结果随机'
      : e.reward || '奖励数量待核实',
    e.duration ||
      (banner
        ? '抽取约 1 分钟'
        : e.kind === 'gift'
          ? '领取约 1 分钟'
          : e.kind === 'double'
            ? '每天 5–10 分钟'
            : '约 20–40 分钟'),
  ]
  return (
    '<div class="prize">' +
    icons(banner ? 'sparkles' : 'gift') +
    '<span>' +
    esc(prize) +
    '</span></div><div class="effort">' +
    icons('timer') +
    '预计 ' +
    esc(duration.replace('约 ', '')) +
    '</div>'
  )
}
function bili(name) {
  const q = games[game] + ' ' + name + ' 攻略'
  return (
    '<a class="bili" target="_blank" rel="noopener noreferrer" href="https://search.bilibili.com/all?keyword=' +
    encodeURIComponent(q) +
    '" title="' +
    esc(q) +
    '">' +
    icons('video') +
    'B 站攻略</a>'
  )
}
function guides(e) {
  if (e.kind === 'role' && e.sub.includes('自选'))
    return game === 'ww'
      ? ['椿', '洛可可', '菲比', '布兰特'].map((n) => '<div>' + esc(n) + bili(n) + '</div>').join('')
      : ''
  return ['role', 'event', 'double', 'challenge'].includes(e.kind) && !e.name.includes('维护')
    ? bili(e.name)
    : ''
}
let codes = [],
  lastCodes = {},
  materials,
  guideRole = '',
  currentMaterials,
  matTab = 0,
  nextCodeEnd = Infinity
const poolRows = () => gameEvents().filter((e) => ['role', 'weapon'].includes(e.kind) && state(e) === 'soon')
function upcoming() {
  const listed = new Set(
    gameEvents()
      .filter((e) => e.kind === 'role' && state(e) !== 'ended')
      .map((e) => e.name),
  )
  return previews[game].flatMap(([phase, d, names, weapons, note, url, until]) => {
    if (Date.parse((d || until) + 'T23:59:59+08:00') < Date.now()) return []
    const pairs = names
      .split('、')
      .map((n, i) => [n, weapons.split('、')[i]])
      .filter(([n]) => !listed.has(n))
    return pairs.length
      ? [
          [
            phase,
            d,
            pairs.map(([n]) => n).join('、'),
            pairs
              .map(([, w]) => w)
              .filter(Boolean)
              .join('、'),
            note,
            url,
          ],
        ]
      : []
  })
}
function futureRoles() {
  const roles = new Map()
  for (const [phase, , names, weapons] of upcoming())
    names
      .split('、')
      .forEach((n, i) => roles.set(n, { phase, weapon: game === 'sp' ? '' : weapons.split('、')[i] }))
  for (const e of poolRows())
    if (e.kind === 'role' && !e.sub.includes('自选')) roles.set(e.name, { phase: format(e.start) + ' 开启' })
  return roles
}
const materialLinks = (names) =>
  '<div class="material-links">' +
  names
    .split('、')
    .map((n) => action('materials', n, icons('book-open') + esc(n) + '材料'))
    .join('') +
  '</div>'
const gameCodes = () =>
  codes.filter((c) => c.game === game).sort((a, b) => b.official - a.official || b.end - a.end)
const valid = (c) => !c.end || c.end > now()
function renderTools() {
  const live = gameCodes().filter(valid),
    first = live[0]
  nextCodeEnd = Math.min(Infinity, ...live.filter((c) => c.end).map((c) => c.end))
  const next = poolRows().find((e) => e.kind === 'role') || poolRows()[0],
    preview = upcoming()[0]
  const pool = next
    ? format(next.start) + ' ' + next.name
    : preview
      ? preview[0] +
        ' · ' +
        (preview[2].includes('、')
          ? preview[2].split('、')[0] + '等' + preview[2].split('、').length + '人'
          : preview[2])
      : '暂无新排期'
  const code = first ? esc(first.code) : '暂无新码'
  $('#features').innerHTML =
    '<div class="quick voucher">' +
    action(
      'panel',
      'codes',
      icons('ticket') +
        '<div>兑换码 <small>' +
        live.length +
        '</small><strong>' +
        code +
        '</strong></div>' +
        right(),
    ) +
    (first ? action('copy', first.code, icons('copy'), 'title="复制兑换码" aria-label="复制兑换码"') : '') +
    '</div>' +
    action(
      'panel',
      'future',
      icons('sparkles') + '<div>未来卡池<strong>' + esc(pool) + '</strong></div>' + right(),
      'class="quick"',
    ) +
    action(
      'materials',
      'auto',
      icons('book-open') +
        '<div>养成材料<strong>角色升级 · 技能 · ' +
        (game === 'sp' ? '动机' : '武器') +
        '</strong></div>' +
        right(),
      'class="quick"',
    ) +
    plannerButtons()
}
const panel = $('#panel')
function openPanel(name, html) {
  panel.innerHTML =
    action('dismiss', 1, icons('x'), 'class="close" aria-label="关闭"') +
    '<div id="floating" hidden></div><section><small>' +
    games[game] +
    ' · 国服</small><h2 id="panel-title">' +
    name +
    '</h2>' +
    html +
    '</section>'
  if (!panel.open) panel.showModal()
  panel.scrollTop = 0
}
function showCodes() {
  const current = gameCodes().filter(valid),
    old = gameCodes().filter((c) => !valid(c))
  const row = (c) =>
    '<div class="coupon"><div><b>' +
    esc(c.code) +
    '</b><small>' +
    esc(c.tag) +
    ' · ' +
    (valid(c) ? (c.end ? format(c.end) + ' 截止' : '有效期待核实') : '已过期 · ' + format(c.end)) +
    '</small><a target="_blank" rel="noreferrer" href="' +
    esc(c.link) +
    '">' +
    esc(c.source) +
    icons('external-link') +
    '</a></div>' +
    (valid(c) ? action('copy', c.code, icons('copy') + '复制') : '') +
    '</div>'
  openPanel(
    '兑换码',
    (current.map(row).join('') || '<p>暂无未过期的兑换码</p>') +
      (old.length
        ? '<details><summary>历史兑换码（' +
          old.length +
          '）</summary>' +
          old.map(row).join('') +
          '</details>'
        : '') +
      '<small>社区收录的兑换码未经实测，以游戏内兑换结果为准。' +
      (lastCodes[game] ? '最近收录于 ' + format(lastCodes[game]) : '') +
      '</small>',
  )
}
function showFuture() {
  const scheduled = poolRows().map(
    (e) =>
      '<div class="preview"><small>' +
      format(e.start, true) +
      (e.estimated ? ' 预计开启' : ' 开启') +
      '</small><h3>' +
      esc(e.name) +
      '</h3>' +
      action('scheduled', e.id, '卡池详情' + right()) +
      (e.kind === 'role' && !e.sub.includes('自选') ? materialLinks(e.name) : '') +
      '</div>',
  )
  const plans = upcoming().map(
    ([phase, d, names, weapon, note, url]) =>
      '<div class="preview"><small>' +
      phase +
      ' · ' +
      (d ? d + ' ' : '') +
      note +
      '</small><h3>' +
      names +
      '</h3><p>' +
      (game === 'sp' ? '动机卡池' : '武器') +
      ' · ' +
      (weapon || '尚未确认') +
      '</p><a target="_blank" rel="noreferrer" href="' +
      url +
      '">' +
      (game === 'sp' ? '官方版本日历' : '前瞻整理') +
      icons('external-link') +
      '</a>' +
      materialLinks(names) +
      '</div>',
  )
  openPanel('未来卡池', scheduled.join('') + plans.join('') || '<p>暂未公布新的卡池排期。</p>')
}
function materialPanel() {
  const future = new Map([...futureRoles()].map(([n, p]) => [roleName(n), p]))
  const catalog = catalogs[game]
  const roster = new Set([...Object.keys(materials[game]), ...Object.keys(catalog?.roles || {})])
  const active = new Set()
  for (const e of gameEvents())
    if (e.kind === 'role' && !e.sub.includes('自选') && state(e) === 'live') active.add(roleName(e.name))
  for (const name of active) future.delete(name)
  for (const name of [...active, ...future.keys()]) roster.delete(name)
  if (!active.has(guideRole) && !roster.has(guideRole) && !future.has(guideRole))
    guideRole = [...active, ...roster, ...future.keys()][0]
  const item = materials[game][guideRole],
    preview = future.get(guideRole)
  const role = catalog?.roles[guideRole]
  const guide = role ? growthGuide(catalog, role, matTab) : null
  const fallback = materials.templates[game]
  const [scope, group, ref] = guide
    ? [guide.scope, guide.rows]
    : item?.groups[matTab] || fallback.groups[matTab]
  currentMaterials = group
  const options = (label, keys) =>
    keys.length
      ? '<optgroup label="' +
        label +
        '">' +
        keys
          .map((n) => '<option ' + (n === guideRole ? 'selected' : '') + '>' + esc(n) + '</option>')
          .join('') +
        '</optgroup>'
      : ''
  const prefix =
    ref && matTab === 2 ? (preview?.weapon || (game === 'sp' ? '动机待定' : '武器待定')) + ' · ' : ''
  const allNames = [...active, ...future.keys(), ...sortedNames(roster)]
  const url = guide?.url || (ref ? fallback.source : (matTab === 2 && item.weaponSource) || item.source)
  openPanel(
    '养成材料',
    (catalog
      ? '<div class="guide-search">' +
        icons('search') +
        '<input type="search" aria-label="搜索角色" placeholder="搜索 ' +
        allNames.length +
        ' 个角色或形态" autocomplete="off"><div hidden></div></div>'
      : '') +
      '<div class="guide-select"><select id="roles" aria-label="选择角色">' +
      options('当前 UP', [...active]) +
      options('未来 UP', [...future.keys()]) +
      options('已收录角色', sortedNames(roster)) +
      '</select>' +
      bili(guideRole) +
      '</div>' +
      (guide?.profile || '') +
      '<div class="tabbar">' +
      ['角色升级', '技能', game === 'sp' ? '动机' : '武器']
        .map((n, i) => button('mtab', i, n, i === matTab))
        .join('') +
      '</div>' +
      (guide?.controls || '') +
      '<p>' +
      (preview ? '<span class="phase">未来 UP · ' + esc(preview.phase) + '</span>' : '') +
      (guide?.beta || '') +
      esc(prefix + scope) +
      (ref
        ? '<small class="estimate">材料待确认，数量按「' + esc(ref) + '」同类养成需求估算。</small>'
        : '') +
      '</p>' +
      '<div class="matgrid">' +
      group
        .map(([n, c, h, unknown], i) =>
          action(
            'hint',
            i,
            '<span>' +
              esc(n) +
              (unknown ? '<small>待定</small>' : '') +
              '</span><b>× ' +
              (typeof c === 'number' ? c.toLocaleString() : c) +
              '</b>',
            'aria-describedby="mat-tip" aria-label="' + esc(n + ' × ' + c + '。' + h) + '"',
          ),
        )
        .join('') +
      '</div>' +
      '<div id="mat-tip" role="status">悬停或点按材料，查看获取方法</div>' +
      referenceLink(url, guide?.source || (ref ? '估算参考' : '资料来源')) +
      (game !== 'sp' && !catalog
        ? '<p class="estimate">扩展资料暂时无法读取，当前仅显示基础材料表。</p>'
        : ''),
  )
  const chooseRole = (name) => {
    guideRole = name
    resetPicks()
    materialPanel()
  }
  $('#roles').onchange = (ev) => chooseRole(ev.target.value)
  if (catalog) bindSearch(allNames, chooseRole)
  if ($('#skill-pick'))
    $('#skill-pick').onchange = (ev) => {
      skillPick = ev.target.value
      materialPanel()
    }
  if ($('#weapon-pick'))
    $('#weapon-pick').onchange = (ev) => {
      weaponPick = ev.target.value
      materialPanel()
    }
}
let guideRequest = 0
async function showMaterials(name) {
  const request = ++guideRequest,
    requestedGame = game
  guideRole = roleName(name === 'auto' ? activeRoles()[hero]?.name : name)
  matTab = 0
  resetPicks()
  openPanel('养成材料', '<p id="loading-guide">正在读取材料…</p>')
  try {
    const [base, catalog] = await Promise.all([
      referenceFile('materials'),
      game === 'sp' ? null : referenceFile('assets/roster-' + game).catch(() => null),
    ])
    if (request !== guideRequest || game !== requestedGame || !panel.open || !$('#loading-guide')) return
    materials = base
    catalogs[game] = catalog
    materialPanel()
  } catch (err) {
    if (request === guideRequest && panel.open && $('#loading-guide'))
      openPanel('养成材料', '<p>材料加载失败，请稍后再试。</p>')
  }
}
function hint(ev) {
  const b = ev.target.closest('[data-hint]')
  if (!b) return
  const [n, , how, , id] = currentMaterials[+b.dataset.hint]
  $('#mat-tip').textContent = n + ' · ' + how
  if (id) {
    const url = 'https://' + (game === 'ww' ? 'ww' : 'gi') + '.nanoka.cc/item/' + id
    $('#mat-tip').insertAdjacentHTML('beforeend', '　' + referenceLink(url, '物品资料'))
  }
  panel.querySelectorAll('[data-hint]').forEach((x) => x.classList.toggle('chosen', x === b))
  const tip = $('#floating')
  if (ev.type === 'mouseover' && matchMedia('(hover:hover)').matches) {
    tip.textContent = how
    tip.hidden = false
    const box = b.getBoundingClientRect(),
      parent = panel.getBoundingClientRect()
    tip.style.left =
      Math.max(12, Math.min(box.left - parent.left, parent.width - tip.offsetWidth - 12)) + 'px'
    tip.style.top = box.top - parent.top + panel.scrollTop - tip.offsetHeight - 7 + 'px'
  }
}
function hideTip() {
  const tip = $('#floating')
  if (tip) tip.hidden = true
}
panel.addEventListener('mouseover', hint)
panel.addEventListener('focusin', hint)
panel.addEventListener('mouseout', hideTip)
panel.addEventListener('scroll', hideTip)
panel.addEventListener('click', (ev) => {
  if (ev.target === panel) panel.close()
})
async function copyCode(b) {
  const v = b.dataset.copy
  try {
    if (navigator.clipboard && window.isSecureContext) await navigator.clipboard.writeText(v)
    else {
      const area = document.createElement('textarea')
      area.value = v
      area.style = 'position:fixed;top:0;left:0;opacity:0'
      ;(panel.open ? panel : document.body).append(area)
      area.select()
      const copied = document.execCommand('copy')
      area.remove()
      if (!copied) throw Error()
    }
    const original = b.innerHTML
    b.innerHTML = icons('check') + '已复制'
    setTimeout(() => {
      b.innerHTML = original
    }, 1300)
  } catch {
    window.prompt('请手动复制兑换码', v)
  }
}
document.addEventListener('click', (ev) => {
  const b = ev.target.closest('button')
  if (!b) return
  const p = b.dataset
  if (p.copy) return copyCode(b)
  if (p.panel === 'codes') showCodes()
  if (p.panel === 'future') showFuture()
  if (p.panel === 'pulls') showPulls()
  if (p.panel === 'stream') showStream()
  if (p.scheduled) {
    panel.close()
    showDetail(p.scheduled)
  }
  if (p.dismiss) panel.close()
  if (p.materials) showMaterials(p.materials)
  if (p.mtab) {
    matTab = +p.mtab
    materialPanel()
  }
  if (p.hint) hint(ev)
})
async function loadCodes() {
  try {
    const r = await fetch('assets/codes.json')
    const data = await r.json()
    const changed = announced[game]?.start !== data.streams?.[game]?.start
    announced = data.streams || {}
    codes = data.codes
    lastCodes = data.sync
    renderTools()
    if (changed && panel.open && $('#stream')) showStream()
    if (panel.open && $('#panel-title').textContent === '兑换码') showCodes()
  } catch {
    renderTools()
  }
}
loadCodes()
loadPlans()
setInterval(() => {
  if (!document.hidden) {
    loadCodes()
    loadPlans()
  }
}, 600000)

loadData()
setInterval(tick, 1000)
function updateProgress() {
  if (document.hidden) return
  if (now() - lastUpdate >= 1800 && !$('#detail').open) return loadData()
  document.querySelectorAll('.row').forEach((row) => {
    const e = events.find((item) => item.id === row.dataset.detail)
    if (e) row.querySelector('.bar i').style.width = progress(e).toFixed(2) + '%'
  })
}
setInterval(updateProgress, 60000)
document.addEventListener('visibilitychange', updateProgress)
