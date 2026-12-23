'use strict'

;(() => {
  const tauri = window.__TAURI__
  if (!tauri || !tauri.core || typeof tauri.core.invoke !== 'function') return

  const invoke = tauri.core.invoke
  const listen = tauri.event && typeof tauri.event.listen === 'function' ? tauri.event.listen : null
  const REMOTE_ORIGIN = 'https://yifaup.cn/'
  const nativeFetch = window.fetch.bind(window)

  document.documentElement.classList.add('is-desktop')

  const syncMeta = {
    source: 'remote',
    updatedAt: 0,
    forceNext: false,
  }

  let desktopState = {
    alwaysOnTop: false,
    compactMode: false,
    closeToTray: true,
    notificationsEnabled: true,
    autostartEnabled: false,
    shortcutLabel: navigator.platform.includes('Mac') ? '⌥⇧X' : 'Alt+Shift+X',
    version: '1.0.0',
  }

  function normalizeJsonPath(input) {
    const raw = typeof input === 'string' ? input : input && typeof input.url === 'string' ? input.url : ''
    if (!raw) return null
    if (/^(?:https?:|data:|blob:)/i.test(raw)) return null
    const clean = raw.replace(/^\.?\//, '').split(/[?#]/)[0]
    if (!/^[a-zA-Z0-9/_-]+\.json$/.test(clean) || clean.includes('..')) return null
    return clean
  }

  function rewriteRemoteAssets(path, body) {
    if (path !== 'assets/events.json' && path !== 'materials.json') return body
    // Rewrite dynamically hashed webp/png/jpg banners from live JSON to Cloudflare CDN.
    return body.replace(
      /"(assets\/[a-zA-Z0-9._-]+\.(?:webp|png|jpe?g))"/gi,
      (_, rel) => `"${REMOTE_ORIGIN}${rel}"`,
    )
  }

  function updateStatusUi() {
    const dot = document.getElementById('ds-status-dot')
    const text = document.getElementById('ds-status-text')
    if (!dot || !text) return
    dot.className = 'desktop-dot'
    if (syncMeta.source === 'cache') {
      dot.classList.add('is-cache')
      text.textContent = '离线缓存模式'
    } else if (syncMeta.source === 'bundled') {
      dot.classList.add('is-bundled')
      text.textContent = '内置快照模式（未联网）'
    } else {
      text.textContent = '已在线同步 · yifaup.cn'
    }
    if (syncMeta.updatedAt) {
      const d = new Date(syncMeta.updatedAt * 1000)
      const hh = String(d.getHours()).padStart(2, '0')
      const mm = String(d.getMinutes()).padStart(2, '0')
      text.textContent += ` (${hh}:${mm})`
    }
  }

  // Intercept relative JSON requests and route through Rust caching client.
  window.fetch = async function desktopFetch(input, init) {
    const jsonPath = normalizeJsonPath(input)
    if (!jsonPath) return nativeFetch(input, init)

    try {
      const force = syncMeta.forceNext || (init && init.cache === 'no-store')
      const result = await invoke('fetch_remote_json', { path: jsonPath, force })
      if (result && typeof result.body === 'string' && result.body.length > 0) {
        if (jsonPath === 'assets/events.json') {
          syncMeta.source = result.source || 'remote'
          syncMeta.updatedAt = result.updatedAt || Math.floor(Date.now() / 1000)
          updateStatusUi()
        }
        const rewritten = rewriteRemoteAssets(jsonPath, result.body)
        return new Response(rewritten, {
          status: 200,
          headers: { 'Content-Type': 'application/json; charset=utf-8' },
        })
      }
    } catch (err) {
      console.warn('[desktop] remote fetch fallback for', jsonPath, err)
    }

    if (jsonPath === 'assets/events.json') {
      syncMeta.source = 'bundled'
      syncMeta.updatedAt = 0
      updateStatusUi()
    }
    return nativeFetch(input, init)
  }

  // Open all external http(s) links in the OS default browser.
  document.addEventListener(
    'click',
    (ev) => {
      const anchor = ev.target && ev.target.closest ? ev.target.closest('a[href]') : null
      if (!anchor) return
      const href = anchor.getAttribute('href') || ''
      if (!/^https?:\/\//i.test(href)) return
      ev.preventDefault()
      ev.stopPropagation()
      invoke('open_external_url', { url: href }).catch((err) => {
        console.error('[desktop] failed to open external url', err)
      })
    },
    true,
  )

  function readLocalJson(key, fallback) {
    try {
      const raw = localStorage.getItem('star-calendar:' + key)
      return raw ? JSON.parse(raw) : fallback
    } catch {
      return fallback
    }
  }

  let prefTimer = null
  function pushUserPrefsToRust() {
    clearTimeout(prefTimer)
    prefTimer = setTimeout(() => {
      const activeGame = readLocalJson('game', 'ww')
      const stars = readLocalJson('stars', [])
      invoke('sync_user_context', {
        activeGame: typeof activeGame === 'string' ? activeGame : 'ww',
        starredIds: Array.isArray(stars) ? stars.filter((s) => typeof s === 'string') : [],
      }).catch(() => {})
    }, 150)
  }

  // Mirror game/stars localStorage updates to Rust so tray background alerts stay aware.
  const origSetItem = Storage.prototype.setItem
  Storage.prototype.setItem = function patchedSetItem(k, v) {
    origSetItem.call(this, k, v)
    if (k === 'star-calendar:game' || k === 'star-calendar:stars') {
      pushUserPrefsToRust()
    }
  }

  function applyDesktopState(next) {
    desktopState = { ...desktopState, ...next }
    document.body.classList.toggle('desktop-compact', !!desktopState.compactMode)

    const pinBtn = document.getElementById('desktop-pin')
    if (pinBtn) {
      pinBtn.setAttribute('aria-pressed', String(!!desktopState.alwaysOnTop))
      pinBtn.title = desktopState.alwaysOnTop ? '取消窗口置顶' : '窗口置顶'
    }

    const compactBtn = document.getElementById('desktop-compact')
    if (compactBtn) {
      compactBtn.setAttribute('aria-pressed', String(!!desktopState.compactMode))
      compactBtn.title = desktopState.compactMode ? '切换回标准窗口' : '切换为桌面迷你挂件'
    }

    const bindSwitch = (id, checked) => {
      const el = document.getElementById(id)
      if (el) el.setAttribute('aria-checked', String(!!checked))
    }
    bindSwitch('ds-autostart', desktopState.autostartEnabled)
    bindSwitch('ds-notify', desktopState.notificationsEnabled)
    bindSwitch('ds-tray', desktopState.closeToTray)
    bindSwitch('ds-pin', desktopState.alwaysOnTop)
    bindSwitch('ds-compact', desktopState.compactMode)

    const shortcutEl = document.getElementById('ds-shortcut')
    if (shortcutEl) shortcutEl.textContent = desktopState.shortcutLabel
    const versionEl = document.getElementById('ds-version')
    if (versionEl) versionEl.textContent = 'v' + desktopState.version
  }

  async function forceRefreshAll() {
    const syncBtn = document.getElementById('desktop-sync')
    if (syncBtn) syncBtn.classList.add('is-syncing')
    syncMeta.forceNext = true
    try {
      const tasks = []
      if (typeof window.loadData === 'function') tasks.push(window.loadData())
      if (typeof window.loadCodes === 'function') tasks.push(window.loadCodes())
      if (typeof window.loadPlans === 'function') tasks.push(window.loadPlans())
      await Promise.allSettled(tasks)
      if (typeof window.toast === 'function') {
        window.toast(syncMeta.source === 'remote' ? '已同步最新活动数据' : '当前离线，已展示本地缓存')
      }
    } finally {
      syncMeta.forceNext = false
      if (syncBtn) syncBtn.classList.remove('is-syncing')
    }
  }

  function svgPin() {
    return '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 17v5"/><path d="M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8a2 2 0 0 0 0 4 1 1 0 0 1 1 1z"/></svg>'
  }

  function svgCompact() {
    return '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M14 4v16"/></svg>'
  }

  function svgSliders() {
    return '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 21v-7"/><path d="M4 10V3"/><path d="M12 21v-9"/><path d="M12 8V3"/><path d="M20 21v-5"/><path d="M20 12V3"/><path d="M2 14h4"/><path d="M10 8h4"/><path d="M18 16h4"/></svg>'
  }

  function mountDesktopUi() {
    document.body.classList.add('is-desktop')

    const tools = document.querySelector('header .tools')
    if (tools && !document.getElementById('desktop-controls')) {
      const box = document.createElement('div')
      box.id = 'desktop-controls'
      box.className = 'desktop-controls'
      box.innerHTML =
        '<button id="desktop-sync" class="desktop-btn" title="立即从 yifaup.cn 同步最新数据" aria-label="同步数据">' +
        '<svg aria-hidden="true"><use href="icons.svg#refresh-cw"/></svg></button>' +
        '<button id="desktop-pin" class="desktop-btn" aria-pressed="false" title="窗口置顶" aria-label="窗口置顶">' +
        svgPin() +
        '</button>' +
        '<button id="desktop-compact" class="desktop-btn" aria-pressed="false" title="切换桌面迷你挂件" aria-label="迷你模式">' +
        svgCompact() +
        '</button>' +
        '<button id="desktop-more" class="desktop-btn" title="客户端设置" aria-label="客户端设置">' +
        svgSliders() +
        '</button>'
      tools.appendChild(box)
    }

    if (!document.getElementById('desktop-settings')) {
      const dlg = document.createElement('dialog')
      dlg.id = 'desktop-settings'
      dlg.setAttribute('aria-labelledby', 'ds-heading')
      dlg.innerHTML = `
        <div class="ds-head">
          <h2 id="ds-heading">${svgSliders()} 桌面客户端设置</h2>
          <button class="ds-close" id="ds-close" aria-label="关闭设置">
            <svg aria-hidden="true"><use href="icons.svg#x"/></svg>
          </button>
        </div>
        <div class="ds-body">
          <div class="ds-meta">
            <span class="desktop-status-pill">
              <i id="ds-status-dot" class="desktop-dot" aria-hidden="true"></i>
              <span id="ds-status-text">已在线同步 · yifaup.cn</span>
            </span>
            <span>全局呼出 <kbd class="ds-kbd" id="ds-shortcut">${desktopState.shortcutLabel}</kbd> · <span id="ds-version">v1.0.0</span></span>
          </div>
          <div class="ds-row">
            <div class="ds-info">
              <span class="ds-title">窗口始终置顶</span>
              <span class="ds-desc">悬浮在其他窗口上方，边玩游戏边看倒计时</span>
            </div>
            <button id="ds-pin" class="ds-switch" role="switch" aria-checked="false"></button>
          </div>
          <div class="ds-row">
            <div class="ds-info">
              <span class="ds-title">桌面迷你挂件模式</span>
              <span class="ds-desc">精简为 430px 侧边小窗，收起大图立绘</span>
            </div>
            <button id="ds-compact" class="ds-switch" role="switch" aria-checked="false"></button>
          </div>
          <div class="ds-row">
            <div class="ds-info">
              <span class="ds-title">活动临期与兑换码通知</span>
              <span class="ds-desc">后台每 20 分钟检查，活动剩余 ≤24h 或新兑换码时推送系统提醒</span>
            </div>
            <button id="ds-notify" class="ds-switch" role="switch" aria-checked="true"></button>
          </div>
          <div class="ds-row">
            <div class="ds-info">
              <span class="ds-title">关闭窗口时最小化到托盘</span>
              <span class="ds-desc">点关闭按钮隐藏至菜单栏/系统托盘，保持后台轻静默运行</span>
            </div>
            <button id="ds-tray" class="ds-switch" role="switch" aria-checked="true"></button>
          </div>
          <div class="ds-row">
            <div class="ds-info">
              <span class="ds-title">开机自动启动</span>
              <span class="ds-desc">登录系统后自动在托盘启动星游日历</span>
            </div>
            <button id="ds-autostart" class="ds-switch" role="switch" aria-checked="false"></button>
          </div>
          <div class="ds-actions">
            <button id="ds-test-notify" class="ds-action-btn">测试系统通知</button>
            <button id="ds-sync-now" class="ds-action-btn">立即同步数据</button>
          </div>
        </div>
      `
      document.body.appendChild(dlg)

      dlg.addEventListener('click', (ev) => {
        if (ev.target === dlg) dlg.close()
      })
      document.getElementById('ds-close').onclick = () => dlg.close()
      document.getElementById('ds-pin').onclick = () => invoke('toggle_always_on_top').then(applyDesktopState)
      document.getElementById('ds-compact').onclick = () => invoke('toggle_compact_mode').then(applyDesktopState)
      document.getElementById('ds-notify').onclick = () => invoke('toggle_notifications').then(applyDesktopState)
      document.getElementById('ds-tray').onclick = () => invoke('toggle_close_to_tray').then(applyDesktopState)
      document.getElementById('ds-autostart').onclick = () =>
        invoke('toggle_autostart')
          .then(applyDesktopState)
          .catch(() => {
            if (typeof window.toast === 'function') window.toast('开机自启切换失败')
          })
      document.getElementById('ds-test-notify').onclick = () =>
        invoke('send_test_notification')
          .then(() => {
            if (typeof window.toast === 'function') window.toast('已发送测试通知，请留意系统弹窗')
          })
          .catch(() => {
            if (typeof window.toast === 'function') window.toast('通知权限未开启，请在系统设置中允许星游日历通知')
          })
      document.getElementById('ds-sync-now').onclick = () => forceRefreshAll()
    }

    document.getElementById('desktop-sync').onclick = () => forceRefreshAll()
    document.getElementById('desktop-pin').onclick = () => invoke('toggle_always_on_top').then(applyDesktopState)
    document.getElementById('desktop-compact').onclick = () => invoke('toggle_compact_mode').then(applyDesktopState)
    document.getElementById('desktop-more').onclick = () => {
      updateStatusUi()
      document.getElementById('desktop-settings').showModal()
    }

    invoke('get_desktop_state').then(applyDesktopState).catch(() => {})
    pushUserPrefsToRust()
    updateStatusUi()
  }

  if (listen) {
    listen('desktop://state-changed', (ev) => {
      if (ev && ev.payload) applyDesktopState(ev.payload)
    })
    listen('desktop://refresh', () => {
      forceRefreshAll()
    })
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', mountDesktopUi)
  } else {
    mountDesktopUi()
  }
})()
