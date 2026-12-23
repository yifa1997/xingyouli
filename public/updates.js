'use strict'
;(() => {
  const bell = $('#bell'),
    dialog = $('#updates'),
    list = $('#updates-list'),
    readAll = $('#read-all')
  const tabs = dialog.querySelectorAll('[data-feed]')
  const labels = { system: '系统更新', data: '数据拉取' }
  const feeds = new Map([
    ['updates.json', []],
    ['assets/pulls.json', []],
  ])
  const key = 'read-updates'
  const saved = read(key, [])
  const seen = new Set(Array.isArray(saved) ? saved : [])
  let filter = 'all',
    entries = [],
    loading = false,
    failed = false,
    lastCheck = 0,
    renderedTargets = new Map()

  function detectGame(text) {
    const matched = Object.entries(games)
      .filter(([, label]) => text.includes(label))
      .map(([id]) => id)
    if (!matched.length) return null
    return matched.includes(game) ? game : matched[0]
  }

  function findEventByName(rawName, targetGame, hint = '') {
    const clean = String(rawName || '')
      .replace(/[（(][^()（）]*预估[^()（）]*[）)]/g, '')
      .replace(/等$/, '')
      .trim()
    if (clean.length < 2) return null
    const pool = events.filter((e) => !targetGame || e.game === targetGame)
    const exact = pool.filter((e) => e.name === clean || title(e) === clean)
    const fuzzy = exact.length
      ? exact
      : pool.filter((e) => e.name.includes(clean) || (e.name.length >= 2 && clean.includes(e.name)))
    if (!fuzzy.length) return null
    const rankState = (e) => ({ live: 0, soon: 1, ended: 2 })[state(e)]
    const subMatch = (e) => {
      if (!hint || !e.sub) return 1
      const parts = e.sub.split(/[·・\s]+/).filter((s) => s.length >= 2)
      return parts.some((p) => hint.includes(p)) ? 0 : 1
    }
    return fuzzy
      .slice()
      .sort(
        (a, b) =>
          subMatch(a) - subMatch(b) ||
          rankState(a) - rankState(b) ||
          (state(a) === 'ended' ? b.end - a.end : a.start - b.start),
      )[0]
  }

  function extractEventNames(titleText, bodyText) {
    const names = []
    for (const m of (titleText + ' ' + bodyText).matchAll(/「([^」]{2,30})」/g)) names.push(m[1])
    for (const seg of bodyText.split(/[；;。]/)) {
      const idx = seg.indexOf('：')
      if (idx < 0) continue
      const prefix = seg.slice(0, idx)
      if (!/(?:新增|更新|条)/.test(prefix)) continue
      for (const part of seg.slice(idx + 1).split('、')) {
        const cleaned = part.replace(/等$/, '').trim()
        if (cleaned) names.push(cleaned)
      }
    }
    return [...new Set(names)]
  }

  function resolveTargets(item) {
    const text = item.title + ' ' + item.body
    const g =
      item.target?.game && Object.hasOwn(games, item.target.game) ? item.target.game : detectGame(text)
    const links = []
    const pushLink = (t) => {
      if (!t) return
      const sig = JSON.stringify([t.kind, t.game || '', t.id || '', t.series || '', t.filterKind || '', t.version || ''])
      if (!links.some((x) => x._sig === sig)) links.push({ ...t, _sig: sig })
    }

    if (item.target && typeof item.target === 'object') {
      const t = item.target
      if (t.kind === 'event') {
        const ids = Array.isArray(t.ids) ? t.ids : t.id ? [t.id] : []
        for (const id of ids) {
          const ev = events.find((e) => e.id === id)
          if (ev) pushLink({ kind: 'event', game: ev.game, id: ev.id, label: ev.name })
        }
        if (!links.length && t.query) {
          const ev = findEventByName(t.query, g, (t.sub || '') + ' ' + text)
          if (ev) pushLink({ kind: 'event', game: ev.game, id: ev.id, label: ev.name })
        }
        if (!links.length && t.series) {
          pushLink({ kind: 'event', game: g, series: t.series, sub: t.sub, label: t.label || '查看活动' })
        }
        if (links.length && (t.more || item.body.includes('等'))) {
          pushLink({ kind: 'events', game: g, label: (g ? games[g] : '') + '全部活动' })
        }
        if (!links.length) {
          pushLink({ kind: 'events', game: g, label: (g ? games[g] : '') + '活动日历' })
        }
      } else if (['events', 'month', 'pulls', 'stream', 'codes', 'materials'].includes(t.kind)) {
        pushLink({ ...t, game: g || t.game })
      }
    }

    if (!links.length) {
      if (/玩法说明/.test(item.title)) {
        const guided =
          events.find((e) => e.game === game && !e.series && !['role', 'weapon'].includes(e.kind) && e.guide && state(e) === 'live') ||
          events.find((e) => e.game === game && !e.series && e.guide) ||
          events.find((e) => e.guide)
        if (guided) pushLink({ kind: 'event', game: guided.game, id: guided.id, label: '查看「' + guided.name + '」玩法' })
      } else if (/活动排期|活动和卡池|新增「/.test(item.title)) {
        for (const name of extractEventNames(item.title, item.body)) {
          const ev = findEventByName(name, g, text)
          if (ev) pushLink({ kind: 'event', game: ev.game, id: ev.id, label: ev.name })
          if (links.length >= 3) break
        }
        if (!links.length || item.body.includes('等')) {
          pushLink({ kind: 'events', game: g, label: (g ? games[g] : '') + '全部活动' })
        }
      } else if (/高难|深渊|期次/.test(item.title)) {
        const active =
          events.find((e) => (!g || e.game === g) && e.series && state(e) === 'live') ||
          events.find((e) => (!g || e.game === g) && e.series)
        if (active && /血量|期次/.test(item.title)) {
          pushLink({ kind: 'event', game: active.game, id: active.id, label: '查看「' + active.name + '」' })
        } else {
          pushLink({ kind: 'events', game: g, filterKind: 'challenge', label: (g ? games[g] : '') + '深渊更新' })
        }
      } else if (/版本抽数/.test(item.title)) {
        const ver = (item.title + ' ' + item.body).match(/(?<!\d)(\d+\.\d+)(?!\d)/)?.[1] || ''
        pushLink({ kind: 'pulls', game: g, version: ver, label: ver ? ver + ' 版本抽数' : '查看版本抽数' })
      } else if (/前瞻/.test(item.title)) {
        pushLink({ kind: 'stream', game: g, label: '查看前瞻倒计时' })
      } else if (/兑换码/.test(item.title)) {
        pushLink({ kind: 'codes', game: g, label: '查看兑换码' })
      } else if (/养成资料/.test(item.title)) {
        pushLink({ kind: 'materials', game: g, label: '查看养成材料' })
      } else if (/月历/.test(item.title)) {
        pushLink({ kind: 'month', label: '查看月历视图' })
      }
    }

    const cleanLinks = links.map(({ _sig, ...rest }) => rest)
    return { primary: cleanLinks[0] || null, links: cleanLinks }
  }

  function updateBadges() {
    const count = entries.filter((item) => !seen.has(item.id)).length
    const titleText = count ? `通知中心，${count} 条未读` : '通知中心'
    bell.title = titleText
    bell.setAttribute('aria-label', titleText)
    bell.classList.toggle('unread', count > 0)
    readAll.disabled = !count
    for (const row of list.querySelectorAll('.update-item[data-entry]')) {
      const unread = !seen.has(row.dataset.entry)
      row.classList.toggle('unread', unread)
      const mainBtn = row.querySelector('.update-main')
      if (mainBtn) {
        const directJump = row.classList.contains('direct-jump')
        mainBtn.title = directJump ? '点击跳转到对应活动' : unread ? '标为已读' : '已读'
        if (!directJump) mainBtn.setAttribute('aria-disabled', String(!unread))
        else mainBtn.removeAttribute('aria-disabled')
      }
    }
  }

  function renderList() {
    let html = '',
      date = ''
    renderedTargets = new Map()
    for (const item of entries) {
      if (filter !== 'all' && filter !== item.type) continue
      const [dayPart, timePart] = format(Date.parse(item.at) / 1000, true).split(' ')
      if (dayPart !== date) {
        date = dayPart
        html += `<h3>${dayPart}</h3>`
      }
      const resolved = resolveTargets(item)
      const directJump = item.type === 'data' && !!resolved.primary
      if (resolved.links.length) renderedTargets.set(item.id, resolved)
      const chips = resolved.links
        .map(
          (t, i) =>
            `<button class="update-jump" data-jump-entry="${esc(item.id)}" data-jump-idx="${i}">${esc(
              t.label || '前往查看',
            )}${icons('arrow-right')}</button>`,
        )
        .join('')
      html += `<div class="update-item ${item.type}${directJump ? ' direct-jump' : ''}" data-entry="${esc(
        item.id,
      )}"><button class="update-main" data-entry-main="${esc(item.id)}">
        <span class="update-icon">${icons(item.type === 'system' ? 'sparkles' : 'refresh-cw')}</span>
        <span class="update-meta">${labels[item.type]}<time datetime="${esc(item.at)}">${
        item.approx ? '约 ' : ''
      }${timePart}</time></span>
        <b>${esc(item.title)}</b><span class="update-body">${esc(item.body)}</span>
      </button>${chips ? `<div class="update-actions">${chips}</div>` : ''}</div>`
    }
    if (failed) html += '<button id="retry-updates">部分通知加载失败，点击重试</button>'
    list.innerHTML = html || `<p>${loading ? '正在读取通知…' : '暂无通知'}</p>`
    updateBadges()
  }

  function selectFeed(type) {
    filter = type
    for (const tab of tabs) tab.setAttribute('aria-pressed', String(tab.dataset.feed === type))
    renderList()
    list.scrollTop = 0
  }

  async function refresh() {
    if (loading) return
    loading = true
    const results = await Promise.allSettled(
      [...feeds.keys()].map(async (url) => {
        const response = await fetch(url, { cache: 'no-cache' })
        if (!response.ok) throw Error(response.status)
        const items = await response.json()
        feeds.set(
          url,
          items.filter(
            (item) =>
              item &&
              Object.hasOwn(labels, item.type) &&
              typeof item.id === 'string' &&
              typeof item.title === 'string' &&
              typeof item.body === 'string' &&
              Number.isFinite(Date.parse(item.at)),
          ),
        )
      }),
    )
    const hadError = failed
    failed = results.some((r) => r.status === 'rejected')
    loading = false
    lastCheck = Date.now()
    const next = [...feeds.values()].flat().sort((a, b) => Date.parse(b.at) - Date.parse(a.at))
    if (entries.length && failed === hadError && JSON.stringify(entries) === JSON.stringify(next)) return
    entries = next
    if (dialog.open) renderList()
    else updateBadges()
  }

  function markRead(ids) {
    for (const id of ids) seen.add(id)
    // Keep the pinned history read even after older automatic entries roll off.
    const current = new Set(entries.map((item) => item.id))
    const older = [...seen].filter((id) => !current.has(id)).slice(-100)
    save(key, [...older, ...[...current].filter((id) => seen.has(id))])
    updateBadges()
  }

  bell.onclick = () => {
    if (failed || Date.now() - lastCheck > 60000) refresh()
    selectFeed('all')
    dialog.showModal()
  }
  dialog.onclick = (event) => {
    const b = event.target.closest('button')
    if (event.target === dialog || b?.matches('.close')) return dialog.close()
    if (!b) return
    if (b.dataset.feed) selectFeed(b.dataset.feed)
    else if (b === readAll) markRead(entries.map((item) => item.id))
    else if (b.dataset.jumpEntry) {
      const id = b.dataset.jumpEntry
      const target = renderedTargets.get(id)?.links?.[Number(b.dataset.jumpIdx)]
      if (!seen.has(id)) markRead([id])
      if (target) navigateTo(target)
    } else if (b.dataset.entryMain) {
      const id = b.dataset.entryMain
      if (!seen.has(id)) markRead([id])
      const resolved = renderedTargets.get(id)
      const item = entries.find((e) => e.id === id)
      if (item?.type === 'data' && resolved?.primary) navigateTo(resolved.primary)
    } else if (b.id === 'retry-updates') refresh()
  }
  window.addEventListener('storage', (event) => {
    if (event.key !== 'star-calendar:' + key) return
    const ids = read(key, [])
    if (Array.isArray(ids)) {
      seen.clear()
      for (const id of ids) seen.add(id)
      updateBadges()
    }
  })
  refresh()
  setInterval(() => {
    if (!document.hidden) refresh()
  }, 600000)
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && Date.now() - lastCheck > 60000) refresh()
  })
})()
