//! App shell: the always-on-top side card, the full panel, global hotkeys and the tray.
//!
//! The card is created non-focusable, so clicking it never takes keyboard focus away
//! from the game: skill keys keep going to AQW while the card stays clickable.

mod game;
mod extension;
mod gear;
mod guide_store;
mod receiver;
#[cfg(test)]
mod gear_tests;
mod dock;
mod screen;
#[cfg(test)]
mod screen_tests;
#[cfg(test)]
mod dock_tests;
mod store;

use std::sync::Mutex;

use serde::Serialize;
use tauri::{
    menu::{CheckMenuItem, Menu, MenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    AppHandle, Emitter, LogicalPosition, Manager, WebviewUrl, WebviewWindow, WebviewWindowBuilder, WindowEvent,
};
use tauri_plugin_global_shortcut::{Code, GlobalShortcutExt, Modifiers, Shortcut, ShortcutState};
use tauri_plugin_window_state::{AppHandleExt, StateFlags};

use guide_store::Guides;
use store::Store;

const CARD: &str = "card";
const PANEL: &str = "panel";
const CARD_W: f64 = 378.0;

#[derive(Clone, Copy)]
enum Action {
    TogglePanel,
    StartFight,
    Resync,
    ReadQuest,
}

struct Hotkey {
    shortcut: Shortcut,
    keys: &'static str,
    label: &'static str,
    action: Action,
}

fn hotkeys() -> Vec<Hotkey> {
    let cs = Some(Modifiers::CONTROL | Modifiers::SHIFT);
    vec![
        Hotkey { shortcut: Shortcut::new(cs, Code::KeyS), keys: "Ctrl+Shift+S", label: "Start or stop the fight timer", action: Action::StartFight },
        Hotkey { shortcut: Shortcut::new(cs, Code::KeyR), keys: "Ctrl+Shift+R", label: "Re-sync boss timers when an attack lands (restarts the fight time if the boss has none)", action: Action::Resync },
        Hotkey { shortcut: Shortcut::new(cs, Code::KeyA), keys: "Ctrl+Shift+A", label: "Open or close this panel", action: Action::TogglePanel },
        Hotkey { shortcut: Shortcut::new(cs, Code::KeyQ), keys: "Ctrl+Shift+Q", label: "Look up the quest open in the game (reads the game window once)", action: Action::ReadQuest },
    ]
}

/// Which hotkeys registered; one another app already owns shows as not ok in Settings.
#[derive(Clone, Serialize)]
struct HotkeyStatus {
    keys: &'static str,
    action: &'static str,
    ok: bool,
}

#[derive(Default)]
struct HotkeyState(Mutex<Vec<HotkeyStatus>>);

fn window(app: &AppHandle, label: &str) -> Option<WebviewWindow> {
    app.get_webview_window(label)
}

fn show_card(app: &AppHandle) {
    if let Some(w) = window(app, CARD) {
        let _ = w.show();
    }
}

/// Bring the panel up, or hide it when it is already the window in front.
fn toggle_panel(app: &AppHandle) {
    let Some(w) = window(app, PANEL) else { return };
    let in_front = w.is_visible().unwrap_or(false) && w.is_focused().unwrap_or(false);
    if in_front {
        let _ = w.hide();
    } else {
        let _ = w.unminimize();
        let _ = w.show();
        let _ = w.set_focus();
    }
}

fn run(app: &AppHandle, action: Action) {
    match action {
        Action::TogglePanel => toggle_panel(app),
        Action::ReadQuest => { let app = app.clone(); std::thread::spawn(move || read_quest(&app)); }
        Action::StartFight | Action::Resync => {
            show_card(app);
            let name = if matches!(action, Action::StartFight) { "start" } else { "resync" };
            let _ = app.emit_to(CARD, "hotkey", name);
        }
    }
}

/// Ctrl+Shift+Q: one snapshot of the game window, read on this PC, then the quest it
/// shows opens in the panel. The pixels and text are dropped here.
fn read_quest(app: &AppHandle) {
    // Our own windows show quest names too (the panel the last one). Hide the panel, which
    // would cover the quest window, and skip any text where either of them was.
    let mut ours = Vec::new();
    for label in [PANEL, CARD] {
        let Some(w) = window(app, label) else { continue };
        if !w.is_visible().unwrap_or(false) { continue; }
        if let (Ok(p), Ok(s)) = (w.outer_position(), w.outer_size()) {
            ours.push(dock::Rect { left: p.x, top: p.y, right: p.x + s.width as i32, bottom: p.y + s.height as i32 });
        }
        if label == PANEL { let _ = w.hide(); std::thread::sleep(std::time::Duration::from_millis(250)); }
    }
    let rect = dock::game_rect(&app.state::<dock::Dock>().get()).unwrap_or_else(screen::main_screen);
    let read = screen::read_screen(rect).map(|lines| lines.into_iter().filter(|l| {
        let (x, y) = (rect.left + l.left as i32, rect.top + l.top as i32);
        !ours.iter().any(|o| x >= o.left && x < o.right && y >= o.top && y < o.bottom)
    }).collect());
    show_quest(app, read);
}

/// Match what was read to a quest and show it in the panel.
fn show_quest(app: &AppHandle, read: Result<Vec<screen::Line>, String>) {
    use game::quest_read::{QuestRead, Text};
    let failed = |m: String| QuestRead { hit: None, query: None, message: Some(m) };
    // Test builds only: keep what was read, to see why a lookup missed.
    if cfg!(feature = "e2e") {
        if let Ok(lines) = &read {
            let text: String = lines.iter().map(|l| format!("{:5.1} | {}\n", l.height, l.text)).collect();
            let _ = std::fs::write(std::env::temp_dir().join("aqwc-quest-read.log"), text);
        }
    }
    let out = match read {
        Ok(lines) => {
            let texts: Vec<Text> = lines.iter().map(|l| Text { text: &l.text, height: l.height, left: l.left, top: l.top }).collect();
            app.state::<Store>().read_quest(&texts).unwrap_or_else(failed)
        }
        Err(e) => failed(e),
    };
    let _ = app.emit_to(PANEL, "quest-read", out);
    open_panel(app.clone());
}

#[tauri::command]
fn open_panel(app: AppHandle) {
    if let Some(w) = window(&app, PANEL) {
        let _ = w.show();
        let _ = w.set_focus();
    }
}

#[tauri::command]
fn hotkey_status(state: tauri::State<HotkeyState>) -> Vec<HotkeyStatus> {
    state.0.lock().map(|v| v.clone()).unwrap_or_default()
}

// ---- game data and wiki ----

type Cmd<T> = Result<T, String>;

#[tauri::command]
fn data_status(store: tauri::State<Store>) -> store::Status {
    store.status()
}

#[tauri::command]
async fn data_update(app: AppHandle, store: tauri::State<'_, Store>) -> Cmd<store::Status> {
    let result = store.update(|p| { let _ = app.emit("data-progress", p); }).await;
    if result.is_err() {
        let _ = app.emit("data-progress", store::Progress { stage: "failed", done: 0, total: 0, file: String::new() });
    }
    result
}

#[tauri::command]
fn search(store: tauri::State<Store>, q: String, limit: Option<u32>) -> Cmd<Vec<game::query::Hit>> {
    store.search(&q, limit.unwrap_or(60))
}

#[tauri::command]
fn item_detail(store: tauri::State<Store>, id: i64) -> Cmd<Option<game::query::ItemDetail>> {
    store.item(id)
}

#[tauri::command]
fn location_detail(store: tauri::State<Store>, id: i64) -> Cmd<Option<game::query::LocationDetail>> {
    store.location(id)
}

#[tauri::command]
fn find_slug(store: tauri::State<Store>, slug: String) -> Cmd<Option<game::query::Hit>> {
    store.by_slug(&slug)
}

#[tauri::command]
fn quest_card(store: tauri::State<Store>, id: i64) -> Cmd<Option<game::cards::QuestCard>> {
    store.quest_card(id)
}

#[tauri::command]
fn quest_page(store: tauri::State<Store>, slug: String) -> Cmd<Option<game::cards::QuestPage>> {
    store.quest_page(&slug)
}

#[tauri::command]
fn map_card(store: tauri::State<Store>, id: i64) -> Cmd<Option<game::cards::MapCard>> {
    store.map_card(id)
}

#[tauri::command]
fn open_link(store: tauri::State<Store>, url: String) -> Cmd<Option<game::cards::LinkTarget>> {
    store.open_link(&url)
}

/// A wiki address the app was started with or handed, waiting for the panel to show it.
struct PendingLink(Mutex<Option<String>>);

/// The first AQW Wiki address among program arguments.
fn wiki_arg(args: &[String]) -> Option<String> {
    args.iter().skip(1).find(|a| game::cards::wiki_link(a).is_some()).cloned()
}

/// Hand a wiki address to the panel and bring it up.
pub(crate) fn show_link(app: &AppHandle, url: String) {
    if let Some(p) = app.try_state::<PendingLink>() { if let Ok(mut g) = p.0.lock() { *g = Some(url.clone()); } }
    let _ = app.emit_to(PANEL, "wiki-link", url);
    open_panel(app.clone());
}

/// The wiki address waiting to be shown, once.
#[tauri::command]
fn take_link(pending: tauri::State<PendingLink>) -> Option<String> {
    pending.0.lock().ok().and_then(|mut g| g.take())
}

#[tauri::command]
async fn wiki_page(store: tauri::State<'_, Store>, slug: String, refresh: Option<bool>) -> Cmd<store::WikiPage> {
    store.wiki_page(&slug, refresh.unwrap_or(false)).await
}

#[tauri::command]
fn saved_pages(store: tauri::State<Store>) -> Cmd<Vec<store::SavedPage>> {
    store.saved_pages()
}

// ---- guides and your own combos ----

#[tauri::command]
fn guides_status(guides: tauri::State<Guides>) -> guide_store::Status {
    guides.status()
}

#[tauri::command]
async fn guides_update(app: AppHandle, guides: tauri::State<'_, Guides>) -> Cmd<guide_store::Status> {
    let result = guides.update(|p| { let _ = app.emit("guides-progress", p); }).await;
    if result.is_err() {
        let _ = app.emit("guides-progress", store::Progress { stage: "failed", done: 0, total: 0, file: String::new() });
    }
    result
}

#[tauri::command]
fn guide_classes(guides: tauri::State<Guides>) -> Cmd<Vec<game::guides::ClassGuide>> {
    guides.classes()
}

/// Boss guides, each with its /join command when the wiki data knows the room.
#[derive(Serialize)]
struct BossOut {
    #[serde(flatten)]
    guide: game::guides::BossGuide,
    join: Option<String>,
}

#[tauri::command]
fn guide_bosses(guides: tauri::State<Guides>, store: tauri::State<Store>) -> Cmd<Vec<BossOut>> {
    Ok(guides.bosses()?.into_iter().map(|g| {
        let join = if g.layout == "text" { None } else {
            let names = [g.tab.as_str(), g.name.as_str(), g.sub.as_deref().unwrap_or("")];
            store.ultra_join(&names)
        };
        BossOut { guide: g, join }
    }).collect())
}

#[tauri::command]
fn user_combos(guides: tauri::State<Guides>, class_key: Option<String>) -> Cmd<Vec<guide_store::UserCombo>> {
    guides.combos(class_key.as_deref())
}

#[tauri::command]
fn save_combo(app: AppHandle, guides: tauri::State<Guides>, combo: guide_store::UserCombo) -> Cmd<guide_store::UserCombo> {
    let saved = guides.save_combo(combo)?;
    let _ = app.emit("user-changed", ());
    Ok(saved)
}

#[tauri::command]
fn delete_combo(app: AppHandle, guides: tauri::State<Guides>, id: i64) -> Cmd<()> {
    guides.delete_combo(id)?;
    let _ = app.emit("user-changed", ());
    Ok(())
}

#[tauri::command]
fn boss_timers(guides: tauri::State<Guides>, boss_key: Option<String>) -> Cmd<Vec<guide_store::BossTimer>> {
    guides.timers(boss_key.as_deref())
}

#[tauri::command]
fn save_boss_timer(app: AppHandle, guides: tauri::State<Guides>, timer: guide_store::BossTimer) -> Cmd<guide_store::BossTimer> {
    let saved = guides.save_timer(timer)?;
    let _ = app.emit("user-changed", ());
    Ok(saved)
}

#[tauri::command]
fn delete_boss_timer(app: AppHandle, guides: tauri::State<Guides>, id: i64) -> Cmd<()> {
    guides.delete_timer(id)?;
    let _ = app.emit("user-changed", ());
    Ok(())
}

#[tauri::command]
fn boss_note(guides: tauri::State<Guides>, boss_key: String) -> Cmd<String> {
    guides.boss_note(&boss_key)
}

#[tauri::command]
fn save_boss_note(app: AppHandle, guides: tauri::State<Guides>, boss_key: String, note: String) -> Cmd<()> {
    guides.save_boss_note(&boss_key, &note)?;
    let _ = app.emit("user-changed", ());
    Ok(())
}

// ---- app updates (GitHub releases, only when asked) ----

/** An update found by the last check, kept until you install it. */
#[derive(Default)]
struct PendingUpdate(Mutex<Option<tauri_plugin_updater::Update>>);

#[derive(Serialize)]
struct UpdateInfo { current: String, version: Option<String>, notes: Option<String>, date: Option<String> }

#[tauri::command]
fn app_version(app: AppHandle) -> String { app.package_info().version.to_string() }

/// Ask GitHub for the newest release. `version` is None when this copy is up to date.
#[tauri::command]
async fn check_update(app: AppHandle, pending: tauri::State<'_, PendingUpdate>) -> Cmd<UpdateInfo> {
    use tauri_plugin_updater::UpdaterExt;
    // A stalled connection fails after 5 minutes instead of leaving "Installing" up forever.
    let found = app.updater_builder().timeout(std::time::Duration::from_secs(300)).build().map_err(|e| e.to_string())?.check().await
        .map_err(|e| format!("couldn't check for updates: {e}"))?;
    let info = UpdateInfo {
        current: app.package_info().version.to_string(),
        version: found.as_ref().map(|u| u.version.clone()),
        notes: found.as_ref().and_then(|u| u.body.clone()),
        date: found.as_ref().and_then(|u| u.date.map(|d| d.to_string())),
    };
    *pending.0.lock().map_err(|e| e.to_string())? = found;
    Ok(info)
}

/// Download the update found by `check_update` (its signature is checked), then run its installer.
/// The installer closes this copy and starts the new one.
#[tauri::command]
async fn install_update(app: AppHandle, pending: tauri::State<'_, PendingUpdate>) -> Cmd<()> {
    let update = pending.0.lock().map_err(|e| e.to_string())?.take().ok_or("Check for updates first.")?;
    let (mut done, emit) = (0usize, app.clone());
    update.download_and_install(
        move |chunk, total| { done += chunk; let _ = emit.emit("update-progress", (done, total)); },
        || {},
    ).await.map_err(|e| format!("couldn't install the update: {e}"))?;
    app.restart();
}

/// Test builds only: what Ctrl+Shift+Q does, with a saved screenshot in place of the screen.
#[tauri::command]
async fn quest_selftest(app: AppHandle, path: String) -> Cmd<()> {
    if !cfg!(feature = "e2e") { return Err("test builds only".into()); }
    #[cfg(windows)]
    show_quest(&app, screen::read_file(std::path::Path::new(&path)));
    Ok(())
}

/// Test builds only: check, download and verify the newest release without installing it.
#[tauri::command]
async fn update_selftest(app: AppHandle) -> Cmd<String> {
    if !cfg!(feature = "e2e") { return Err("test builds only".into()); }
    use tauri_plugin_updater::UpdaterExt;
    use std::io::Write;
    let log = std::env::temp_dir().join("aqwc-update-selftest.log");
    let mut f = std::fs::File::create(&log).map_err(|e| e.to_string())?;
    let t = std::time::Instant::now();
    let _ = writeln!(f, "{:.2}s checking", t.elapsed().as_secs_f32());
    let Some(u) = app.updater().map_err(|e| e.to_string())?.check().await.map_err(|e| e.to_string())? else { return Ok("up to date".into()) };
    let _ = writeln!(f, "{:.2}s found {} at {}", t.elapsed().as_secs_f32(), u.version, u.download_url);
    let mut got = 0usize;
    let bytes = u.download(|n, total| { got += n; let _ = writeln!(f, "{:.2}s {got} of {total:?}", t.elapsed().as_secs_f32()); }, || {}).await.map_err(|e| e.to_string())?;
    Ok(format!("{} -> {}: {} bytes, signature ok", app.package_info().version, u.version, bytes.len()))
}

// ---- docking and click-through ----

/// The tray's click-through tick, kept so the panel's switch and the tray agree.
#[derive(Default)]
struct ClickItem(Mutex<Option<CheckMenuItem<tauri::Wry>>>);

/// Let mouse clicks pass through the card to the game, or not. The tray can always undo it.
fn apply_click_through(app: &AppHandle, on: bool) {
    if let Some(w) = window(app, CARD) { let _ = w.set_ignore_cursor_events(on); }
    if let Some(item) = app.state::<ClickItem>().0.lock().ok().and_then(|i| i.clone()) { let _ = item.set_checked(on); }
    let _ = app.emit("dock-changed", ());
}

#[tauri::command]
fn dock_status(dock: tauri::State<dock::Dock>) -> dock::Status { dock.status() }

/// Other programs' windows, likeliest game first, for picking which one to dock beside.
#[tauri::command(async)]
fn game_windows() -> Vec<dock::GameWindow> { dock::windows() }

/// Turn docking on or off; `window` picks which window to follow (none: the best guess).
#[tauri::command]
fn set_dock(app: AppHandle, dock: tauri::State<dock::Dock>, on: bool, window: Option<dock::GameWindow>, pick: Option<bool>) -> Cmd<dock::Status> {
    dock.set(|s| {
        s.dock = on;
        if pick.unwrap_or(false) {
            s.dock_title = window.as_ref().map(|w| w.title.clone());
            s.dock_process = window.as_ref().map(|w| w.process.clone());
        }
    })?;
    let _ = app.emit("dock-changed", ());
    Ok(dock.status())
}

#[tauri::command]
fn set_click_through(app: AppHandle, dock: tauri::State<dock::Dock>, on: bool) -> Cmd<dock::Status> {
    dock.set(|s| s.click_through = on)?;
    apply_click_through(&app, on);
    Ok(dock.status())
}

// ---- builds ----

/// The guide's enhancement list and progression checklist. The first call after an
/// upgrade reads them from the saved spreadsheet, so it runs off the main thread.
#[tauri::command(async)]
fn build_guide(guides: tauri::State<Guides>) -> Cmd<game::builds::BuildGuide> {
    guides.build_guide()
}

/// Your synced weapons with their damage bonus, best first. Empty until gear is synced.
#[tauri::command(async)]
fn owned_weapons(gear: tauri::State<gear::Gear>, store: tauri::State<Store>) -> Cmd<Vec<game::builds::OwnedWeapon>> {
    let items = gear.items()?;
    if items.is_empty() { return Ok(Vec::new()); }
    let refs: Vec<game::builds::GearRef> = items.iter().map(|i| game::builds::GearRef { name: &i.name, kind: &i.kind, bank: i.bank }).collect();
    store.owned_weapons(&refs)
}

// ---- items and your farming list ----

#[tauri::command]
async fn item_sources(store: tauri::State<'_, Store>, id: i64, wiki: Option<bool>) -> Cmd<store::ItemSources> {
    store.item_sources(id, wiki.unwrap_or(true)).await
}

#[tauri::command]
fn item_tree(store: tauri::State<Store>, id: i64) -> Cmd<Option<store::ItemTree>> {
    store.item_tree(id)
}

#[tauri::command]
fn item_briefs(store: tauri::State<Store>, ids: Vec<i64>) -> Cmd<Vec<game::items::Brief>> {
    store.item_briefs(&ids)
}

#[tauri::command]
fn tracked_items(guides: tauri::State<Guides>) -> Cmd<Vec<guide_store::Tracked>> {
    guides.tracked()
}

#[tauri::command]
fn track_items(app: AppHandle, guides: tauri::State<Guides>, items: Vec<guide_store::Tracked>, replace: Option<bool>) -> Cmd<()> {
    guides.track(items, replace.unwrap_or(false))?;
    let _ = app.emit("user-changed", ());
    Ok(())
}

#[tauri::command]
fn untrack_item(app: AppHandle, guides: tauri::State<Guides>, slug: String) -> Cmd<()> {
    guides.untrack(&slug)?;
    let _ = app.emit("user-changed", ());
    Ok(())
}

// ---- gear sync ----

#[tauri::command]
fn gear_status(gear: tauri::State<gear::Gear>) -> Cmd<gear::GearStatus> { gear.status() }

#[tauri::command]
fn gear_items(gear: tauri::State<gear::Gear>) -> Cmd<Vec<gear::GearItem>> { gear.items() }

/// A list saved as a file. `source` is the file's name, shown on the Sync page.
#[tauri::command]
fn gear_import(app: AppHandle, gear: tauri::State<gear::Gear>, text: String, source: String) -> Cmd<gear::GearStatus> {
    if text.len() > 16 << 20 { return Err("That file is over 16 MB, too big for an inventory list.".into()); }
    let parsed = gear::parse_file(&text)?;
    let name: String = source.chars().filter(|c| !c.is_control()).take(80).collect();
    let s = gear.save(&parsed, &format!("File: {name}"), &store::now_iso())?;
    let _ = app.emit("gear-changed", ());
    Ok(s)
}

#[tauri::command]
fn gear_clear(app: AppHandle, gear: tauri::State<gear::Gear>) -> Cmd<()> {
    gear.clear()?;
    let _ = app.emit("gear-changed", ());
    Ok(())
}

#[tauri::command]
fn gear_new_code(gear: tauri::State<gear::Gear>) -> Cmd<String> { gear.renew_code() }

/// Write the extension's files to Documents\AQW Companion\extension and show the folder.
#[tauri::command]
fn extension_folder(app: AppHandle) -> Cmd<String> {
    let dir = app.path().document_dir().map_err(|e| e.to_string())?.join("AQW Companion").join("extension");
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    for (name, text) in extension::FILES {
        std::fs::write(dir.join(name), text).map_err(|e| e.to_string())?;
    }
    let _ = std::process::Command::new("explorer").arg(&dir).spawn();
    Ok(dir.display().to_string())
}

fn quit(app: &AppHandle) {
    let _ = app.save_window_state(StateFlags::POSITION);
    app.exit(0);
}

/// Test builds only (`--features e2e`): open a local debugging port so a script can drive
/// the pages without touching the mouse or keyboard. Never part of a normal build.
fn test_hooks<'a, R: tauri::Runtime, M: Manager<R>>(b: WebviewWindowBuilder<'a, R, M>) -> WebviewWindowBuilder<'a, R, M> {
    #[cfg(feature = "e2e")]
    let b = b.additional_browser_args(
        "--remote-debugging-port=9333 --remote-allow-origins=http://127.0.0.1 --disable-features=msWebOOUI,msPdfOOUI,msSmartScreenProtection",
    );
    b
}

fn build_windows(app: &AppHandle) -> tauri::Result<()> {
    // Default spot: the right edge of the main screen. A saved position wins after the first run.
    let (mut x, y) = (1200.0, 80.0);
    if let Some(m) = app.primary_monitor()? {
        let s = m.scale_factor();
        let area = m.work_area();
        x = area.position.x as f64 / s + area.size.width as f64 / s - CARD_W - 12.0;
    }

    test_hooks(WebviewWindowBuilder::new(app, CARD, WebviewUrl::App("index.html".into())))
        .title("AQW Companion card")
        .inner_size(CARD_W, 720.0)
        .position(x, y)
        .decorations(false)
        .transparent(true)
        .shadow(false)
        .resizable(false)
        .always_on_top(true)
        .skip_taskbar(true)
        .focused(false)
        .focusable(false)
        .build()?;

    let panel = test_hooks(WebviewWindowBuilder::new(app, PANEL, WebviewUrl::App("index.html".into())))
        .title("AQW Companion")
        .inner_size(860.0, 800.0)
        .min_inner_size(640.0, 560.0)
        .center()
        .decorations(false)
        .transparent(true)
        .shadow(false)
        .always_on_top(true)
        .visible(false)
        .build()?;
    // Keep the panel on screen if a saved position came from a monitor that is gone.
    if let (Ok(p), Ok(Some(m))) = (panel.outer_position(), panel.current_monitor()) {
        if p.y < m.position().y {
            let _ = panel.set_position(LogicalPosition::new(p.x as f64 / m.scale_factor(), 40.0));
        }
    }
    Ok(())
}

fn build_tray(app: &AppHandle) -> tauri::Result<()> {
    let card = MenuItem::with_id(app, "card", "Show card", true, None::<&str>)?;
    let panel = MenuItem::with_id(app, "panel", "Open panel   Ctrl+Shift+A", true, None::<&str>)?;
    let through = app.state::<dock::Dock>().get().click_through;
    let click = CheckMenuItem::with_id(app, "clickthrough", "Clicks pass through the card", true, through, None::<&str>)?;
    let quit_i = MenuItem::with_id(app, "quit", "Quit", true, None::<&str>)?;
    let menu = Menu::with_items(app, &[&card, &panel, &click, &quit_i])?;
    *app.state::<ClickItem>().0.lock().unwrap() = Some(click);
    TrayIconBuilder::with_id("main")
        .icon(app.default_window_icon().cloned().expect("app icon is bundled"))
        .tooltip("AQW Companion")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, e| match e.id.as_ref() {
            "card" => show_card(app),
            "panel" => open_panel(app.clone()),
            "clickthrough" => {
                let dock = app.state::<dock::Dock>();
                let on = !dock.get().click_through;
                if dock.set(|s| s.click_through = on).is_ok() { apply_click_through(app, on); }
            }
            "quit" => quit(app),
            _ => {}
        })
        .on_tray_icon_event(|tray, e| {
            if let TrayIconEvent::Click { button: MouseButton::Left, button_state: MouseButtonState::Up, .. } = e {
                let app = tray.app_handle();
                show_card(app);
                toggle_panel(app);
            }
        })
        .build(app)?;
    Ok(())
}

fn register_hotkeys(app: &AppHandle) {
    let mut status = Vec::new();
    for hk in hotkeys() {
        let ok = app.global_shortcut().register(hk.shortcut).is_ok();
        if !ok {
            eprintln!("hotkey {} is taken by another app", hk.keys);
        }
        status.push(HotkeyStatus { keys: hk.keys, action: hk.label, ok });
    }
    *app.state::<HotkeyState>().0.lock().unwrap() = status;
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run_app() {
    tauri::Builder::default()
        // A second launch just brings the existing card and panel forward.
        .plugin(tauri_plugin_single_instance::init(|app, args, _cwd| {
            show_card(app);
            match wiki_arg(&args) {
                Some(url) => show_link(app, url),
                None => open_panel(app.clone()),
            }
        }))
        .plugin(tauri_plugin_window_state::Builder::default().with_state_flags(StateFlags::POSITION).build())
        .plugin(
            tauri_plugin_global_shortcut::Builder::new()
                .with_handler(|app, shortcut, event| {
                    if event.state() != ShortcutState::Pressed {
                        return;
                    }
                    if let Some(hk) = hotkeys().into_iter().find(|h| &h.shortcut == shortcut) {
                        run(app, hk.action);
                    }
                })
                .build(),
        )
        .manage(HotkeyState::default())
        .manage(ClickItem::default())
        .manage(PendingUpdate::default())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .invoke_handler(tauri::generate_handler![
            open_panel, hotkey_status, data_status, data_update, search, item_detail, location_detail, find_slug, wiki_page, saved_pages,
            quest_card, quest_page, map_card, open_link, take_link,
            guides_status, guides_update, guide_classes, guide_bosses, user_combos, save_combo, delete_combo, boss_note, save_boss_note,
            item_sources, item_tree, item_briefs, tracked_items, track_items, untrack_item, build_guide, owned_weapons,
            boss_timers, save_boss_timer, delete_boss_timer, dock_status, game_windows, set_dock, set_click_through,
            gear_status, gear_items, gear_import, gear_clear, gear_new_code, extension_folder,
            app_version, check_update, install_update, update_selftest, quest_selftest
        ])
        .setup(|app| {
            let handle = app.handle();
            let dir = handle.path().app_data_dir()?;
            handle.manage(Store::open(dir.clone()).map_err(|e| format!("couldn't open the app data folder: {e}"))?);
            handle.manage(gear::Gear::open(&dir).map_err(|e| format!("couldn't open your gear list: {e}"))?);
            handle.manage(dock::Dock::open(&dir));
            handle.manage(PendingLink(Mutex::new(wiki_arg(&std::env::args().collect::<Vec<_>>()))));
            handle.manage(Guides::open(dir).map_err(|e| format!("couldn't open the guides: {e}"))?);
            receiver::start(handle.clone());
            build_windows(handle)?;
            build_tray(handle)?;
            if handle.state::<PendingLink>().0.lock().is_ok_and(|g| g.is_some()) { open_panel(handle.clone()); }
            if handle.state::<dock::Dock>().get().click_through { apply_click_through(handle, true); }
            dock::start(handle.clone(), CARD);
            register_hotkeys(handle);
            Ok(())
        })
        // Alt+F4 hides a window instead of closing it; Quit lives in the tray.
        .on_window_event(|w, e| {
            if let WindowEvent::CloseRequested { api, .. } = e {
                api.prevent_close();
                let _ = w.hide();
            }
        })
        .run(tauri::generate_context!())
        .expect("error while running AQW Companion");
}
