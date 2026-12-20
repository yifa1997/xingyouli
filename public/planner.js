'use strict'
// Rewards are per version. Each line holds [label, currency, featured, weapon-only, standard].
let plans = {}, biliStreams = {}, pendingPlans = {}
let announced = {},
  refreshPlannerAt = Infinity
const cnTimestamp = (iso) => Date.parse(iso + '+08:00') / 1000
const resetAt = (date) => cnTimestamp(date + 'T04:00')
const pretty = (n) => n.toLocaleString('zh-CN')
const external = (href, label) =>
  '<a href="' +
  esc(href) +
  '" target="_blank" rel="noopener noreferrer">' +
  esc(label) +
  icons('external-link') +
  '</a>'
async function loadPlans() {
  try {
    const response = await fetch('assets/plans.json')
    if (!response.ok) throw Error('版本资料读取失败')
    const data = await response.json()
    if (!Object.keys(data.games || {}).length) throw Error('版本资料为空')
    const previous = JSON.stringify([plans[game], biliStreams[game], pendingPlans[game]])
    plans = data.games
    biliStreams = data.streams || {}
    pendingPlans = data.pending || {}
    renderTools()
    if (previous !== JSON.stringify([plans[game], biliStreams[game], pendingPlans[game]]) && panel.open) {
      const version = $('#budget')?.dataset.plan
      if (version) {
        const top = panel.scrollTop
        showPulls(plans[game].versions.find((v) => v.v === version) || currentPlan())
        panel.scrollTop = top
      } else if ($('#stream')) showStream()
    }
  } catch (err) {
    console.warn('版本资料读取失败', err)
  }
}
function currentPlan() {
  const versions = plans[game]?.versions || []
  return versions.find((v) => now() >= resetAt(v.start) && now() < resetAt(v.end)) ||
    versions.findLast((v) => resetAt(v.start) <= now()) || versions[0]
}
function incomeStatus(v, name) {
  return v.evidence?.[name]?.status ||
    (/^(每日活跃|月卡每日领取|先约电台 · 付费增量|珍珠纪行 · 付费增量|侦探行令 · 付费增量)/.test(name)
      ? (v.dateStatus === 'official' ? 'regular' : 'forecast') : 'forecast')
}
const incomeLabels = { official: '已官宣', regular: '常规', forecast: '预估' }
function budget(v) {
  const settings = read('pulls-' + game + '-' + v.v, { tier: 0, skipped: [] })
  const tier = settings.tier
  const days = (resetAt(v.end) - resetAt(v.start)) / day
  const rows = [['每日活跃 · ' + days + ' 天', v.daily * days], ...v.rows]
  if (tier >= 1) rows.push(['月卡每日领取 · ' + days + ' 天', days * 90])
  if (tier === 2) rows.push(plans[game].pass)
  const total = [0, 0, 0, 0], known = [0, 0, 0, 0]
  rows.forEach(([name, ...rewards]) => {
    if (!settings.skipped.includes(name)) rewards.forEach((n, i) => {
      total[i] += n
      if (incomeStatus(v, name) !== 'forecast') known[i] += n
    })
  })
  const [currency, featured, weapon, standard] = total
  const role = Math.floor(currency / 160) + featured
  return {
    settings,
    rows,
    role,
    all: role + weapon + standard,
    total,
    known: Math.floor(known[0] / 160) + known[1],
    days,
    custom: rows.some(([name]) => settings.skipped.includes(name)),
  }
}
function livePlan() {
  const official = officialStream()
  const forecast = plans[game]?.forecast
  const t = now()
  if (official?.start > t - 7200) {
    return { ...official, status: official.start > t ? '已官宣' : '已到开播时间', confirmed: true }
  }
  const custom = Number(read('stream-time-' + game, 0))
  if (custom > t && custom > (official?.start || 0)) return { start: custom, status: '自定义' }
  if (forecast) {
    const [version, when, reason] = forecast
    const start = cnTimestamp(when)
    if (start > t && official?.version !== version && !(official?.start >= start - 7 * day))
      return { start, version, status: '预计', reason }
  }
  return { status: '待官宣' }
}
function officialStream() {
  return [announced[game], biliStreams[game]].filter(Boolean)
    .sort((a, b) => (b.posted || b.start) - (a.posted || a.start))[0]
}
function plannerButtons() {
  const v = currentPlan()
  if (!v) return ''
  const
    b = budget(v),
    live = livePlan()
  const past = now() >= resetAt(v.end)
  refreshPlannerAt = Math.min(
    past ? Infinity : resetAt(v.end),
    live.start ? (live.start > now() ? live.start : live.start + 7200) : Infinity,
  )
  const pulls =
    (past ? '历史 ' : '') +
    v.v +
    ' · ' +
    (b.custom ? '已选 ' : v.isForecast ? '预计 ' : '约 ') +
    b.role +
    ' 抽'
  const stream =
    live.start > now()
      ? live.status + ' <span data-time="' + live.start + '">' + timeLeft(live.start) + '</span>'
      : live.status
  return (
    action(
      'panel',
      'pulls',
      icons('gem') + '<div>版本抽数<strong>' + pulls + '</strong></div>' + right(),
      'class="quick pull-quick" aria-label="版本抽数，限定角色可用 ' + pulls + '"',
    ) +
    action(
      'panel',
      'stream',
      icons('video') + '<div>前瞻倒计时<strong>' + stream + '</strong></div>' + right(),
      'class="quick stream-quick"',
    )
  )
}
function showPulls(v = currentPlan()) {
  if (!v) return
  const plan = plans[game]
  const b = budget(v)
  const [currency, featured, weapon, standard] = b.total
  const tierNames = ['零氪', '月卡', '大小月卡']
  const units = [plan.currency, ...plan.tickets]
  const variants = plan.versions
    .map((item) =>
      button(
        'version',
        item.v,
        item.v + (now() < resetAt(item.start) ? (item.isForecast ? ' 预估' : ' 即将') : now() >= resetAt(item.end) ? ' 历史' : ' 当前'),
        item === v,
      ),
    )
    .join('')
  const dates =
    v.start.slice(5).replace('-', '/') +
    ' – ' +
    v.end.slice(5).replace('-', '/') +
    ' 更新前 · ' +
    b.days +
    ' 天' + (v.dateStatus === 'official' ? '' : ' · 日期预估')
  const summary =
    '<div class="pull-summary"><small>' +
    (b.custom ? '已选项目' : v.isForecast ? '下版本预估' : v.partial ? '已统计及预估项目' : '全版本估算') +
    ' · 限定角色可用</small><div><b>' +
    b.role +
    '</b> 抽<span>含其他券共 ' +
    b.all +
    ' 抽</span></div>' +
    '<p>' +
    pretty(currency) +
    ' ' +
    plan.currency +
    ' ÷ 160 ＋ ' +
    featured +
    ' ' +
    plan.tickets[0] +
    '</p><p class="pull-known">官宣及常规 ' + b.known + ' 抽 · 预估增量 ' + (b.role - b.known) + ' 抽</p>' +
    '<div class="ticket-breakdown"><span>余 ' +
    (currency % 160) +
    ' ' +
    plan.currency +
    '</span>' +
    (game === 'ys' ? '' : '<span>' + plan.tickets[1] + ' ' + weapon + '</span>') +
    '<span>' +
    plan.tickets[2] +
    ' ' +
    standard +
    '</span></div></div>'
  const items = b.rows
    .map(([name, ...amounts], i) => {
      const on = !b.settings.skipped.includes(name)
      const status = incomeStatus(v, name)
      const line = amounts
        .map((n, j) => (n ? units[j] + ' ×' + pretty(n) : ''))
        .filter(Boolean)
        .join(' · ')
      return (
        '<label class="income"><input type="checkbox" value="' +
        i +
        '" ' +
        (on ? 'checked' : '') +
        '><span>' +
        esc(name) + '<small class="income-status ' + status + '">' + incomeLabels[status] + '</small>' +
        '</span><b>' +
        line +
        '</b></label>'
      )
    })
    .join('')
  const html =
    '<div id="budget" data-plan="' +
    v.v +
    '"><div class="version-choice">' +
    (plan.versions.length > 1 ? variants : '<b>' + v.v + ' 版本</b>') +
    '<small>' +
    dates +
    '</small></div>' +
    '<div class="tabbar">' +
    tierNames.map((n, i) => button('tier', i, n, b.settings.tier === i)).join('') +
    '</div>' +
    summary +
    '<div class="income-head"><b>收入明细</b>' +
    action('allincome', '1', '恢复全选') +
    '</div><small>取消勾选即可扣除该项，选择保存在当前浏览器。</small>' +
    '<div class="incomes">' +
    items +
    '</div>' +
    (v.conditional || []).map((row) => '<p class="scope-note">' + esc(row.name) + ' · ' + esc(row.amount) +
      (row.source ? ' ' + external(row.source, '公告') : '') + '</p>').join('') +
    (pendingPlans[game] || []).filter((row) => row.version === v.v).map((row) =>
      '<p class="scope-note">待核对 · ' + external(row.source, row.title) + '</p>').join('') +
    '<p class="scope-note">' +
    esc(v.note) +
    ' 月卡按全程每日领取 90 计算，不计购买时赠送的付费货币。大小月卡另含满级付费通行证增量。</p>' +
    '<div class="sources">' +
    v.sources.map(([name, url]) => external(url, name)).join('') +
    '</div></div>'
  openPanel('版本抽数统计', html)
  const update = (next, focus) => {
    const top = panel.scrollTop
    save('pulls-' + game + '-' + v.v, next)
    renderTools()
    showPulls(v)
    panel.scrollTop = top
    if (focus) panel.querySelector(focus)?.focus({ preventScroll: true })
  }
  $('#budget').onclick = (ev) => {
    const el = ev.target.closest('button')
    if (!el) return
    const { version, tier, allincome } = el.dataset
    if (version) showPulls(plan.versions.find((x) => x.v === version))
    if (tier) update({ ...b.settings, tier: Number(tier) }, '[data-tier="' + tier + '"]')
    if (allincome) update({ ...b.settings, skipped: [] }, '[data-allincome]')
  }
  $('#budget').onchange = (ev) => {
    const index = ev.target.value
    const skipped = new Set(b.settings.skipped)
    const name = b.rows[index][0]
    if (ev.target.checked) skipped.delete(name)
    else skipped.add(name)
    update({ ...b.settings, skipped: [...skipped] }, 'input[value="' + index + '"]')
  }
}
function showStream() {
  if (!plans[game]) return
  const live = livePlan()
  const ahead = live.start > now()
  const room = 'https://live.bilibili.com/' + plans[game].room
  const heading = (live.version ? esc(live.version) + ' 版本' : '下次') + '前瞻'
  const when = live.start ? format(live.start, true) + ' · 北京时间' : '官方尚未公布开播时间'
  const count = ahead
    ? '<div class="live-timer" data-full="1" data-time="' +
      live.start +
      '">' +
      timeLeft(live.start, true) +
      '</div>'
    : ''
  const note = live.confirmed
    ? '开播时间来自官方预告，实际进度请查看直播间。'
    : live.reason
      ? live.reason + ' 尚未官宣，正式预告发布后优先显示官方时间。'
      : live.status === '自定义'
        ? '仅在此浏览器生效，收到正式预告后优先显示官方时间。'
        : '收到正式预告后会自动显示倒计时。'
  const previous = officialStream()
  const past =
    previous && !live.confirmed
      ? '<p>上次前瞻 · ' +
        esc(previous.version || '') +
        ' ' +
        format(previous.start, true) +
        ' ' +
        external(previous.link, '上次公告') +
        '</p>'
      : ''
  const custom = live.confirmed
    ? ''
    : '<form id="custom-timer"><label for="stream-input">自定义时间（北京时间）</label><div><input type="datetime-local" id="stream-input" required><button type="submit">设置</button>' +
      (live.status === '自定义' ? action('clearstream', '1', '取消') : '') +
      '</div></form>'
  openPanel(
    '前瞻倒计时',
    '<div id="stream"><div class="live-box"><div>' +
      heading +
      ' <strong>' +
      live.status +
      '</strong></div>' +
      count +
      '<p>' +
      when +
      '</p></div><p class="scope-note">' +
      note +
      '</p>' +
      '<div class="live-actions">' +
      external(room, 'B站直播间') +
      action('panel', 'codes', icons('ticket') + '查看兑换码') +
      '</div>' +
      '<div class="sources">' +
      external(live.link || sites[game], live.confirmed ? '官方预告' : '官方公告') +
      '</div>' +
      past +
      custom +
      '</div>',
  )
  const form = $('#custom-timer')
  if (form) {
    const input = $('#stream-input')
    input.min = cn(now() + 60)
      .toISOString()
      .slice(0, 16)
    if (ahead) input.value = cn(live.start).toISOString().slice(0, 16)
    form.onsubmit = (ev) => {
      ev.preventDefault()
      const t = cnTimestamp(input.value)
      if (!Number.isFinite(t) || t <= now()) return
      save('stream-time-' + game, t)
      renderTools()
      showStream()
    }
    const clear = form.querySelector('[data-clearstream]')
    if (clear)
      clear.onclick = (ev) => {
        ev.preventDefault()
        save('stream-time-' + game, 0)
        renderTools()
        showStream()
      }
  }
}
