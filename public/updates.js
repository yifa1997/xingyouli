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
    lastCheck = 0

  function updateBadges() {
    const count = entries.filter((item) => !seen.has(item.id)).length
    const title = count ? `通知中心，${count} 条未读` : '通知中心'
    bell.title = title
    bell.setAttribute('aria-label', title)
    bell.classList.toggle('unread', count > 0)
    readAll.disabled = !count
    for (const button of list.querySelectorAll('[data-entry]')) {
      const unread = !seen.has(button.dataset.entry)
      button.classList.toggle('unread', unread)
      button.title = unread ? '标为已读' : '已读'
      button.setAttribute('aria-disabled', String(!unread))
    }
  }

  function renderList() {
    let html = '',
      date = ''
    for (const item of entries) {
      if (filter !== 'all' && filter !== item.type) continue
      const [day, time] = format(Date.parse(item.at) / 1000, true).split(' ')
      if (day !== date) {
        date = day
        html += `<h3>${day}</h3>`
      }
      html += `<button class="update-item ${item.type}" data-entry="${esc(item.id)}">
        <span class="update-icon">${icons(item.type === 'system' ? 'sparkles' : 'refresh-cw')}</span>
        <span class="update-meta">${labels[item.type]}<time datetime="${esc(item.at)}">${item.approx ? '约 ' : ''}${time}</time></span>
        <b>${esc(item.title)}</b><span class="update-body">${esc(item.body)}</span>
      </button>`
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
    else if (b.dataset.entry && !seen.has(b.dataset.entry)) markRead([b.dataset.entry])
    else if (b.id === 'retry-updates') refresh()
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
