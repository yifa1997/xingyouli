use std::collections::HashSet;
use std::fs;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use serde::{Deserialize, Serialize};
use tauri::image::Image;
use tauri::menu::{CheckMenuItem, Menu, MenuItem, PredefinedMenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Emitter, LogicalSize, Manager, RunEvent, Size, WindowEvent};
use tauri_plugin_autostart::{MacosLauncher, ManagerExt as AutostartExt};
use tauri_plugin_global_shortcut::{Code, GlobalShortcutExt, Modifiers, Shortcut, ShortcutState};
use tauri_plugin_notification::NotificationExt;
use tauri_plugin_opener::OpenerExt;

const REMOTE_BASE: &str = "https://yifaup.cn/";
const USER_AGENT: &str = "Mozilla/5.0 (compatible; XingyouliDesktop/1.0; +https://yifaup.cn/)";
const NORMAL_WIDTH: f64 = 1180.0;
const NORMAL_HEIGHT: f64 = 780.0;
const COMPACT_WIDTH: f64 = 430.0;
const COMPACT_HEIGHT: f64 = 740.0;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct DesktopSettings {
    #[serde(default)]
    always_on_top: bool,
    #[serde(default)]
    compact_mode: bool,
    #[serde(default = "default_true")]
    close_to_tray: bool,
    #[serde(default = "default_true")]
    notifications_enabled: bool,
    #[serde(default = "default_game")]
    active_game: String,
    #[serde(default)]
    starred_ids: Vec<String>,
    #[serde(default)]
    notified_events: Vec<String>,
    #[serde(default)]
    known_codes: Vec<String>,
    #[serde(default)]
    codes_seeded: bool,
}

fn default_true() -> bool {
    true
}

fn default_game() -> String {
    "ww".to_string()
}

impl Default for DesktopSettings {
    fn default() -> Self {
        Self {
            always_on_top: false,
            compact_mode: false,
            close_to_tray: true,
            notifications_enabled: true,
            active_game: default_game(),
            starred_ids: Vec::new(),
            notified_events: Vec::new(),
            known_codes: Vec::new(),
            codes_seeded: false,
        }
    }
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct DesktopStateView {
    always_on_top: bool,
    compact_mode: bool,
    close_to_tray: bool,
    notifications_enabled: bool,
    autostart_enabled: bool,
    shortcut_label: &'static str,
    version: &'static str,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct RemoteJsonResponse {
    body: String,
    source: String,
    updated_at: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
struct CachedPayload {
    etag: Option<String>,
    updated_at: u64,
    body: String,
}

struct TrayHandles {
    pin: CheckMenuItem<tauri::Wry>,
    compact: CheckMenuItem<tauri::Wry>,
    autostart: CheckMenuItem<tauri::Wry>,
    notify: CheckMenuItem<tauri::Wry>,
}

struct AppState {
    http: reqwest::Client,
    settings: Mutex<DesktopSettings>,
    tray_handles: Mutex<Option<TrayHandles>>,
    quitting: AtomicBool,
}

fn now_unix() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0)
}

fn shortcut_label() -> &'static str {
    #[cfg(target_os = "macos")]
    {
        "⌥⇧X"
    }
    #[cfg(not(target_os = "macos"))]
    {
        "Alt+Shift+X"
    }
}

fn settings_file_path(app: &AppHandle) -> Option<PathBuf> {
    app.path()
        .app_data_dir()
        .ok()
        .map(|dir| dir.join("settings.json"))
}

fn load_settings(app: &AppHandle) -> DesktopSettings {
    let Some(path) = settings_file_path(app) else {
        return DesktopSettings::default();
    };
    fs::read_to_string(path)
        .ok()
        .and_then(|raw| serde_json::from_str::<DesktopSettings>(&raw).ok())
        .unwrap_or_default()
}

fn save_settings(app: &AppHandle, settings: &DesktopSettings) {
    let Some(path) = settings_file_path(app) else {
        return;
    };
    if let Some(parent) = path.parent() {
        let _ = fs::create_dir_all(parent);
    }
    if let Ok(json) = serde_json::to_string_pretty(settings) {
        let _ = fs::write(path, json);
    }
}

fn is_allowed_json_path(path: &str) -> bool {
    if path.is_empty() || path.len() > 96 || !path.ends_with(".json") {
        return false;
    }
    if path.starts_with('/') || path.contains("..") || path.contains('\\') {
        return false;
    }
    path.bytes()
        .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'/' | b'_' | b'-' | b'.'))
}

fn cache_file_path(app: &AppHandle, rel_path: &str) -> Option<PathBuf> {
    let safe_name = rel_path.replace('/', "__");
    app.path()
        .app_cache_dir()
        .ok()
        .map(|dir| dir.join("remote-cache").join(format!("{safe_name}.cache.json")))
}

fn read_disk_cache(app: &AppHandle, rel_path: &str) -> Option<CachedPayload> {
    let path = cache_file_path(app, rel_path)?;
    let raw = fs::read_to_string(path).ok()?;
    serde_json::from_str(&raw).ok()
}

fn write_disk_cache(app: &AppHandle, rel_path: &str, payload: &CachedPayload) {
    let Some(path) = cache_file_path(app, rel_path) else {
        return;
    };
    if let Some(parent) = path.parent() {
        let _ = fs::create_dir_all(parent);
    }
    if let Ok(raw) = serde_json::to_string(payload) {
        let _ = fs::write(path, raw);
    }
}

async fn fetch_remote_json_inner(
    app: &AppHandle,
    client: &reqwest::Client,
    rel_path: &str,
    force: bool,
) -> Result<RemoteJsonResponse, String> {
    if !is_allowed_json_path(rel_path) {
        return Err("invalid json path".to_string());
    }

    let cached = read_disk_cache(app, rel_path);
    let url = format!("{REMOTE_BASE}{rel_path}");
    let mut req = client.get(&url).header(reqwest::header::USER_AGENT, USER_AGENT);
    if !force {
        if let Some(etag) = cached.as_ref().and_then(|c| c.etag.as_deref()) {
            req = req.header(reqwest::header::IF_NONE_MATCH, etag);
        }
    }

    match req.send().await {
        Ok(resp) if resp.status() == reqwest::StatusCode::NOT_MODIFIED => {
            if let Some(c) = cached {
                let updated = now_unix();
                return Ok(RemoteJsonResponse {
                    body: c.body,
                    source: "remote".to_string(),
                    updated_at: updated,
                });
            }
        }
        Ok(resp) if resp.status().is_success() => {
            let etag = resp
                .headers()
                .get(reqwest::header::ETAG)
                .and_then(|v| v.to_str().ok())
                .map(|s| s.to_string());
            if let Ok(body) = resp.text().await {
                if !body.trim().is_empty() && serde_json::from_str::<serde_json::Value>(&body).is_ok() {
                    let updated_at = now_unix();
                    write_disk_cache(
                        app,
                        rel_path,
                        &CachedPayload {
                            etag,
                            updated_at,
                            body: body.clone(),
                        },
                    );
                    return Ok(RemoteJsonResponse {
                        body,
                        source: "remote".to_string(),
                        updated_at,
                    });
                }
            }
        }
        _ => {}
    }

    if let Some(c) = cached {
        return Ok(RemoteJsonResponse {
            body: c.body,
            source: "cache".to_string(),
            updated_at: c.updated_at,
        });
    }

    Err(format!("unable to fetch {rel_path}"))
}

fn current_state_view(app: &AppHandle) -> DesktopStateView {
    let state = app.state::<AppState>();
    let s = state.settings.lock().unwrap().clone();
    let autostart_enabled = app.autolaunch().is_enabled().unwrap_or(false);
    DesktopStateView {
        always_on_top: s.always_on_top,
        compact_mode: s.compact_mode,
        close_to_tray: s.close_to_tray,
        notifications_enabled: s.notifications_enabled,
        autostart_enabled,
        shortcut_label: shortcut_label(),
        version: env!("CARGO_PKG_VERSION"),
    }
}

fn sync_tray_and_frontend(app: &AppHandle) -> DesktopStateView {
    let view = current_state_view(app);
    let state = app.state::<AppState>();
    if let Some(handles) = state.tray_handles.lock().unwrap().as_ref() {
        let _ = handles.pin.set_checked(view.always_on_top);
        let _ = handles.compact.set_checked(view.compact_mode);
        let _ = handles.autostart.set_checked(view.autostart_enabled);
        let _ = handles.notify.set_checked(view.notifications_enabled);
    }
    let _ = app.emit("desktop://state-changed", &view);
    view
}

fn apply_window_modes(app: &AppHandle, always_on_top: bool, compact_mode: bool) {
    if let Some(win) = app.get_webview_window("main") {
        let _ = win.set_always_on_top(always_on_top);
        let size = if compact_mode {
            LogicalSize::new(COMPACT_WIDTH, COMPACT_HEIGHT)
        } else {
            LogicalSize::new(NORMAL_WIDTH, NORMAL_HEIGHT)
        };
        let _ = win.set_size(Size::Logical(size));
    }
}

fn show_main_window(app: &AppHandle) {
    if let Some(win) = app.get_webview_window("main") {
        let _ = win.unminimize();
        let _ = win.show();
        let _ = win.set_focus();
    }
}

fn toggle_main_window(app: &AppHandle) {
    if let Some(win) = app.get_webview_window("main") {
        let visible = win.is_visible().unwrap_or(false);
        let minimized = win.is_minimized().unwrap_or(false);
        if visible && !minimized {
            let _ = win.hide();
        } else {
            show_main_window(app);
        }
    }
}

#[tauri::command]
async fn fetch_remote_json(
    app: AppHandle,
    state: tauri::State<'_, AppState>,
    path: String,
    force: Option<bool>,
) -> Result<RemoteJsonResponse, String> {
    fetch_remote_json_inner(&app, &state.http, &path, force.unwrap_or(false)).await
}

#[tauri::command]
fn open_external_url(app: AppHandle, url: String) -> Result<(), String> {
    if !(url.starts_with("https://") || url.starts_with("http://")) {
        return Err("unsupported url scheme".to_string());
    }
    app.opener()
        .open_url(url, None::<&str>)
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn get_desktop_state(app: AppHandle) -> DesktopStateView {
    current_state_view(&app)
}

#[tauri::command]
fn toggle_always_on_top(app: AppHandle) -> DesktopStateView {
    let state = app.state::<AppState>();
    let (pin, compact) = {
        let mut s = state.settings.lock().unwrap();
        s.always_on_top = !s.always_on_top;
        save_settings(&app, &s);
        (s.always_on_top, s.compact_mode)
    };
    if let Some(win) = app.get_webview_window("main") {
        let _ = win.set_always_on_top(pin);
    }
    let _ = compact;
    sync_tray_and_frontend(&app)
}

#[tauri::command]
fn toggle_compact_mode(app: AppHandle) -> DesktopStateView {
    let state = app.state::<AppState>();
    let (pin, compact) = {
        let mut s = state.settings.lock().unwrap();
        s.compact_mode = !s.compact_mode;
        save_settings(&app, &s);
        (s.always_on_top, s.compact_mode)
    };
    apply_window_modes(&app, pin, compact);
    show_main_window(&app);
    sync_tray_and_frontend(&app)
}

#[tauri::command]
fn toggle_close_to_tray(app: AppHandle) -> DesktopStateView {
    let state = app.state::<AppState>();
    {
        let mut s = state.settings.lock().unwrap();
        s.close_to_tray = !s.close_to_tray;
        save_settings(&app, &s);
    }
    sync_tray_and_frontend(&app)
}

#[tauri::command]
fn toggle_notifications(app: AppHandle) -> DesktopStateView {
    let state = app.state::<AppState>();
    {
        let mut s = state.settings.lock().unwrap();
        s.notifications_enabled = !s.notifications_enabled;
        save_settings(&app, &s);
    }
    sync_tray_and_frontend(&app)
}

#[tauri::command]
fn toggle_autostart(app: AppHandle) -> Result<DesktopStateView, String> {
    let manager = app.autolaunch();
    let enabled = manager.is_enabled().unwrap_or(false);
    if enabled {
        manager.disable().map_err(|e| e.to_string())?;
    } else {
        manager.enable().map_err(|e| e.to_string())?;
    }
    Ok(sync_tray_and_frontend(&app))
}

#[tauri::command]
fn sync_user_context(app: AppHandle, active_game: String, starred_ids: Vec<String>) {
    let state = app.state::<AppState>();
    let mut s = state.settings.lock().unwrap();
    if matches!(active_game.as_str(), "ww" | "ys" | "sp") {
        s.active_game = active_game;
    }
    s.starred_ids = starred_ids.into_iter().take(200).collect();
    save_settings(&app, &s);
}

#[tauri::command]
fn send_test_notification(app: AppHandle) -> Result<(), String> {
    app.notification()
        .builder()
        .title("星游日历桌面端")
        .body("系统通知已就绪，活动临期与新兑换码将自动提醒你。")
        .show()
        .map_err(|e| e.to_string())
}

#[derive(Deserialize)]
struct EventsFile {
    #[serde(default)]
    events: Vec<EventEntry>,
}

#[derive(Deserialize)]
struct EventEntry {
    id: String,
    game: String,
    kind: String,
    name: String,
    start: i64,
    end: i64,
}

#[derive(Deserialize)]
struct CodesFile {
    #[serde(default)]
    codes: Vec<CodeEntry>,
}

#[derive(Deserialize)]
struct CodeEntry {
    game: String,
    code: String,
    #[serde(default)]
    tag: String,
    #[serde(default)]
    reward: String,
    #[serde(default)]
    end: Option<i64>,
}

fn game_label(code: &str) -> &'static str {
    match code {
        "ww" => "鸣潮",
        "ys" => "原神",
        "sp" => "白银之城",
        _ => "二游",
    }
}

async fn run_background_alerts(app: AppHandle) {
    // Wait briefly on startup before first background alert scan.
    tokio::time::sleep(Duration::from_secs(25)).await;
    let mut ticker = tokio::time::interval(Duration::from_secs(20 * 60));

    loop {
        ticker.tick().await;
        let state = app.state::<AppState>();
        let snapshot = state.settings.lock().unwrap().clone();
        if !snapshot.notifications_enabled {
            continue;
        }

        let now = now_unix() as i64;
        let starred: HashSet<String> = snapshot.starred_ids.iter().cloned().collect();
        let mut notified: HashSet<String> = snapshot.notified_events.iter().cloned().collect();
        let mut changed = false;

        // 1. Check events ending within 24h for starred items or current active game's major events.
        if let Ok(res) = fetch_remote_json_inner(&app, &state.http, "assets/events.json", false).await {
            if let Ok(parsed) = serde_json::from_str::<EventsFile>(&res.body) {
                let mut alert_lines = Vec::new();
                for ev in parsed.events {
                    let remaining = ev.end - now;
                    if ev.start > now || remaining <= 0 || remaining > 86_400 {
                        continue;
                    }
                    let relevant = starred.contains(&ev.id)
                        || (ev.game == snapshot.active_game
                            && matches!(ev.kind.as_str(), "role" | "event" | "gift" | "challenge"));
                    if !relevant || notified.contains(&ev.id) {
                        continue;
                    }
                    let hours = ((remaining + 1800) / 3600).max(1);
                    alert_lines.push(format!("「{}」{} 剩余约 {} 小时", game_label(&ev.game), ev.name, hours));
                    notified.insert(ev.id);
                    changed = true;
                }

                if !alert_lines.is_empty() {
                    let body = if alert_lines.len() == 1 {
                        alert_lines[0].clone()
                    } else {
                        format!("{} 等 {} 项活动将在 24 小时内结束", alert_lines[0], alert_lines.len())
                    };
                    let _ = app
                        .notification()
                        .builder()
                        .title("星游日历 · 活动即将结束")
                        .body(body)
                        .show();
                }
            }
        }

        // 2. Check for brand-new active redeem codes.
        if let Ok(res) = fetch_remote_json_inner(&app, &state.http, "assets/codes.json", false).await {
            if let Ok(parsed) = serde_json::from_str::<CodesFile>(&res.body) {
                let mut known: HashSet<String> = snapshot.known_codes.iter().cloned().collect();
                let mut new_codes = Vec::new();
                for c in parsed.codes {
                    if let Some(end) = c.end {
                        if end > 0 && end < now {
                            continue;
                        }
                    }
                    let key = format!("{}:{}", c.game, c.code);
                    if !known.contains(&key) {
                        known.insert(key);
                        if snapshot.codes_seeded {
                            new_codes.push(c);
                        }
                        changed = true;
                    }
                }
                if !snapshot.codes_seeded {
                    let mut s = state.settings.lock().unwrap();
                    s.codes_seeded = true;
                    s.known_codes = known.into_iter().take(200).collect();
                    save_settings(&app, &s);
                } else {
                    if !new_codes.is_empty() {
                        let first = &new_codes[0];
                        let detail = if !first.reward.is_empty() {
                            first.reward.clone()
                        } else if !first.tag.is_empty() {
                            first.tag.clone()
                        } else {
                            "点击客户端一键复制".to_string()
                        };
                        let body = if new_codes.len() == 1 {
                            format!("「{}」{} ({})", game_label(&first.game), first.code, detail)
                        } else {
                            format!(
                                "「{}」{} 等 {} 个新兑换码已上线",
                                game_label(&first.game),
                                first.code,
                                new_codes.len()
                            )
                        };
                        let _ = app
                            .notification()
                            .builder()
                            .title("星游日历 · 发现新兑换码")
                            .body(body)
                            .show();
                    }
                    if changed {
                        let mut s = state.settings.lock().unwrap();
                        s.known_codes = known.into_iter().take(200).collect();
                        s.notified_events = notified.into_iter().take(300).collect();
                        save_settings(&app, &s);
                    }
                    continue;
                }
            }
        }

        if changed {
            let mut s = state.settings.lock().unwrap();
            s.notified_events = notified.into_iter().take(300).collect();
            save_settings(&app, &s);
        }
    }
}

fn setup_tray(app: &tauri::App) -> tauri::Result<()> {
    let handle = app.handle();
    let view = current_state_view(handle);

    let show_item = MenuItem::with_id(handle, "tray_show", "显示 / 隐藏星游日历", true, None::<&str>)?;
    let sync_item = MenuItem::with_id(handle, "tray_sync", "立即同步最新数据", true, None::<&str>)?;
    let sep1 = PredefinedMenuItem::separator(handle)?;
    let pin_item = CheckMenuItem::with_id(handle, "tray_pin", "窗口始终置顶", true, view.always_on_top, None::<&str>)?;
    let compact_item = CheckMenuItem::with_id(
        handle,
        "tray_compact",
        "桌面迷你挂件模式",
        true,
        view.compact_mode,
        None::<&str>,
    )?;
    let notify_item = CheckMenuItem::with_id(
        handle,
        "tray_notify",
        "活动临期 / 兑换码提醒",
        true,
        view.notifications_enabled,
        None::<&str>,
    )?;
    let autostart_item = CheckMenuItem::with_id(
        handle,
        "tray_autostart",
        "开机自动启动",
        true,
        view.autostart_enabled,
        None::<&str>,
    )?;
    let sep2 = PredefinedMenuItem::separator(handle)?;
    let quit_item = MenuItem::with_id(handle, "tray_quit", "退出星游日历", true, None::<&str>)?;

    let menu = Menu::with_items(
        handle,
        &[
            &show_item,
            &sync_item,
            &sep1,
            &pin_item,
            &compact_item,
            &notify_item,
            &autostart_item,
            &sep2,
            &quit_item,
        ],
    )?;

    {
        let state = handle.state::<AppState>();
        *state.tray_handles.lock().unwrap() = Some(TrayHandles {
            pin: pin_item,
            compact: compact_item,
            autostart: autostart_item,
            notify: notify_item,
        });
    }

    let tray_builder = TrayIconBuilder::with_id("main-tray");
    #[cfg(target_os = "macos")]
    let tray_builder = tray_builder.icon_templated(Image::from_bytes(include_bytes!(
        "../icons/tray-template.png"
    ))?);
    #[cfg(not(target_os = "macos"))]
    let tray_builder = tray_builder.icon(Image::from_bytes(include_bytes!(
        "../icons/tray-color.png"
    ))?);

    tray_builder
        .tooltip("星游日历 · 二游活动日历")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| match event.id.as_ref() {
            "tray_show" => toggle_main_window(app),
            "tray_sync" => {
                let _ = app.emit("desktop://refresh", ());
            }
            "tray_pin" => {
                let _ = toggle_always_on_top(app.clone());
            }
            "tray_compact" => {
                let _ = toggle_compact_mode(app.clone());
            }
            "tray_notify" => {
                let _ = toggle_notifications(app.clone());
            }
            "tray_autostart" => {
                let _ = toggle_autostart(app.clone());
            }
            "tray_quit" => {
                let state = app.state::<AppState>();
                state.quitting.store(true, Ordering::SeqCst);
                app.exit(0);
            }
            _ => {}
        })
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                toggle_main_window(tray.app_handle());
            }
        })
        .build(app)?;

    Ok(())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let http = reqwest::Client::builder()
        .timeout(Duration::from_secs(12))
        .build()
        .expect("failed to build reqwest client");

    let app = tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            show_main_window(app);
        }))
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_autostart::init(
            MacosLauncher::LaunchAgent,
            Some(vec!["--minimized"]),
        ))
        .plugin(
            tauri_plugin_global_shortcut::Builder::new()
                .with_handler(|app, _shortcut, event| {
                    if event.state() == ShortcutState::Pressed {
                        toggle_main_window(app);
                    }
                })
                .build(),
        )
        .manage(AppState {
            http,
            settings: Mutex::new(DesktopSettings::default()),
            tray_handles: Mutex::new(None),
            quitting: AtomicBool::new(false),
        })
        .invoke_handler(tauri::generate_handler![
            fetch_remote_json,
            open_external_url,
            get_desktop_state,
            toggle_always_on_top,
            toggle_compact_mode,
            toggle_close_to_tray,
            toggle_notifications,
            toggle_autostart,
            sync_user_context,
            send_test_notification,
        ])
        .setup(|app| {
            let handle = app.handle();
            let loaded = load_settings(handle);
            {
                let state = handle.state::<AppState>();
                *state.settings.lock().unwrap() = loaded.clone();
            }

            apply_window_modes(handle, loaded.always_on_top, loaded.compact_mode);

            // If started via OS autostart with --minimized, stay silently in tray.
            let start_minimized = std::env::args().any(|arg| arg == "--minimized");
            if start_minimized {
                if let Some(win) = app.get_webview_window("main") {
                    let _ = win.hide();
                }
            }

            setup_tray(app)?;

            // Register global Alt+Shift+X (macOS Option+Shift+X) without failing startup if occupied.
            let shortcut = Shortcut::new(Some(Modifiers::ALT | Modifiers::SHIFT), Code::KeyX);
            let _ = app.global_shortcut().register(shortcut);

            let bg_handle = handle.clone();
            tauri::async_runtime::spawn(async move {
                run_background_alerts(bg_handle).await;
            });

            Ok(())
        })
        .on_window_event(|window, event| {
            if let WindowEvent::CloseRequested { api, .. } = event {
                let app = window.app_handle();
                let state = app.state::<AppState>();
                let quitting = state.quitting.load(Ordering::SeqCst);
                let close_to_tray = state.settings.lock().unwrap().close_to_tray;
                if !quitting && close_to_tray {
                    api.prevent_close();
                    let _ = window.hide();
                }
            }
        })
        .build(tauri::generate_context!())
        .expect("error while building 星游日历 desktop client");

    app.run(|app_handle, event| match event {
        #[cfg(target_os = "macos")]
        RunEvent::Reopen { .. } => {
            show_main_window(app_handle);
        }
        RunEvent::ExitRequested { .. } => {
            let state = app_handle.state::<AppState>();
            state.quitting.store(true, Ordering::SeqCst);
        }
        _ => {}
    });
}
