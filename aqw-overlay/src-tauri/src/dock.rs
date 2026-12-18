//! Docking the card beside the game window, and the click-through lock.
//!
//! Only what any window manager sees is read: a window's title, the program that owns it,
//! and its position. Never its contents, the game's memory or its traffic.

use std::{path::PathBuf, sync::Mutex, time::Duration};

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter, Manager, PhysicalPosition};

/// A top-level window the card could dock beside.
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct GameWindow {
    /// The window handle, only good while that window exists.
    pub id: isize,
    pub title: String,
    /// The program's file name, e.g. "Artix Game Launcher.exe".
    pub process: String,
}

/// Screen rectangle in physical pixels.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Rect { pub left: i32, pub top: i32, pub right: i32, pub bottom: i32 }

/// Overlay settings that the Rust side needs before any page loads, saved as settings.json.
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct Settings {
    pub dock: bool,
    /// The window you picked, found again by title and program after a restart.
    pub dock_title: Option<String>,
    pub dock_process: Option<String>,
    pub click_through: bool,
    /// Hotkeys you changed, by id ("start", "resync"...). Missing ones use their default.
    #[serde(default)]
    pub hotkeys: std::collections::BTreeMap<String, String>,
    /// Show the boss card beside the game. On unless you turn it off.
    #[serde(default = "yes")]
    pub show_card: bool,
    /// The panel's close button hides it in the tray instead of quitting.
    #[serde(default)]
    pub close_to_tray: bool,
}

fn yes() -> bool { true }

impl Default for Settings {
    fn default() -> Self {
        Settings { dock: false, dock_title: None, dock_process: None, click_through: false, hotkeys: Default::default(), show_card: true, close_to_tray: false }
    }
}

/// How likely a window is the game: the Artix launcher first, then a window titled
/// for AQW. 0 means not at all. Our own windows are left out before this is asked.
pub fn score(w: &GameWindow) -> u8 {
    let t = w.title.to_lowercase();
    let p = w.process.to_lowercase();
    if t.contains("companion") { return 0; }
    if p.contains("artix") { return 4; }
    if t.contains("adventurequest worlds") || t.contains("aqworlds") { return 3; }
    if t.split(|c: char| !c.is_alphanumeric()).any(|w| w == "aqw") && !t.contains("wiki") { return 2; }
    0
}

/// The window to follow: the one you picked (same program, then same title), else the best guess.
pub fn choose<'a>(list: &'a [GameWindow], s: &Settings) -> Option<&'a GameWindow> {
    if let Some(p) = &s.dock_process {
        let same: Vec<&GameWindow> = list.iter().filter(|w| w.process.eq_ignore_ascii_case(p)).collect();
        if let Some(w) = s.dock_title.as_ref().and_then(|t| same.iter().find(|w| &w.title == t)) { return Some(w); }
        if let Some(w) = same.first() { return Some(w); }
    }
    list.iter().filter(|w| score(w) > 0).max_by_key(|w| score(w))
}

/// The game window's frame: the one you picked or docking follows, else the likeliest game.
pub fn game_rect(s: &Settings) -> Option<Rect> {
    let list = windows();
    choose(&list, s).and_then(|w| win::rect(w.id))
}

/// Where the card goes: just right of the game's right edge, top edges level. When the
/// screen has no room there (a maximized game), inside the game's right edge instead.
/// Always kept within the screen's work area.
pub fn place(game: Rect, card_w: i32, card_h: i32, work: Rect) -> (i32, i32) {
    let mut x = game.right;
    if x + card_w > work.right { x = game.right.min(work.right) - card_w; }
    let x = x.clamp(work.left, (work.right - card_w).max(work.left));
    let y = game.top.clamp(work.top, (work.bottom - card_h).max(work.top));
    (x, y)
}

// ---------------------------------------------------------------- Windows calls

#[cfg(windows)]
mod win {
    use super::{GameWindow, Rect};
    use windows::Win32::Foundation::{CloseHandle, HWND, LPARAM, RECT};
    use windows::Win32::Graphics::Dwm::{DwmGetWindowAttribute, DWMWA_CLOAKED, DWMWA_EXTENDED_FRAME_BOUNDS};
    use windows::Win32::System::Threading::{GetCurrentProcessId, OpenProcess, QueryFullProcessImageNameW, PROCESS_NAME_WIN32, PROCESS_QUERY_LIMITED_INFORMATION};
    use windows::Win32::UI::WindowsAndMessaging::{
        EnumWindows, GetWindowLongW, GetWindowTextLengthW, GetWindowTextW, GetWindowThreadProcessId, IsIconic, IsWindow, IsWindowVisible,
        GWL_EXSTYLE, WS_EX_TOOLWINDOW,
    };
    use windows::core::{BOOL, PWSTR};

    fn hwnd(id: isize) -> HWND { HWND(id as *mut core::ffi::c_void) }

    fn process_name(pid: u32) -> String {
        unsafe {
            let Ok(h) = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid) else { return String::new() };
            let mut buf = [0u16; 512];
            let mut len = buf.len() as u32;
            let ok = QueryFullProcessImageNameW(h, PROCESS_NAME_WIN32, PWSTR(buf.as_mut_ptr()), &mut len).is_ok();
            let _ = CloseHandle(h);
            if !ok { return String::new(); }
            let path = String::from_utf16_lossy(&buf[..len as usize]);
            path.rsplit(['\\', '/']).next().unwrap_or("").to_string()
        }
    }

    unsafe extern "system" fn each(h: HWND, lp: LPARAM) -> BOOL {
        let out = unsafe { &mut *(lp.0 as *mut Vec<(HWND, u32)>) };
        unsafe {
            if !IsWindowVisible(h).as_bool() { return BOOL(1); }
            if GetWindowLongW(h, GWL_EXSTYLE) as u32 & WS_EX_TOOLWINDOW.0 != 0 { return BOOL(1); }
            let mut cloaked = 0u32;
            let _ = DwmGetWindowAttribute(h, DWMWA_CLOAKED, &mut cloaked as *mut u32 as *mut _, 4);
            if cloaked != 0 || GetWindowTextLengthW(h) == 0 { return BOOL(1); }
            let mut pid = 0u32;
            GetWindowThreadProcessId(h, Some(&mut pid));
            out.push((h, pid));
        }
        BOOL(1)
    }

    /// Visible, titled top-level windows of other programs.
    pub fn list() -> Vec<GameWindow> {
        let mut found: Vec<(HWND, u32)> = Vec::new();
        unsafe { let _ = EnumWindows(Some(each), LPARAM(&mut found as *mut _ as isize)); }
        let me = unsafe { GetCurrentProcessId() };
        found.into_iter().filter(|(_, pid)| *pid != me).filter_map(|(h, pid)| {
            let mut buf = [0u16; 256];
            let n = unsafe { GetWindowTextW(h, &mut buf) };
            (n > 0).then(|| GameWindow { id: h.0 as isize, title: String::from_utf16_lossy(&buf[..n as usize]), process: process_name(pid) })
        }).collect()
    }

    pub fn alive(id: isize) -> bool { unsafe { IsWindow(Some(hwnd(id))).as_bool() } }

    /// The window's visible frame, or None while it's minimized or gone.
    pub fn rect(id: isize) -> Option<Rect> {
        let h = hwnd(id);
        unsafe {
            if !IsWindow(Some(h)).as_bool() || IsIconic(h).as_bool() { return None; }
            let mut r = RECT::default();
            DwmGetWindowAttribute(h, DWMWA_EXTENDED_FRAME_BOUNDS, &mut r as *mut RECT as *mut _, size_of::<RECT>() as u32).ok()?;
            Some(Rect { left: r.left, top: r.top, right: r.right, bottom: r.bottom })
        }
    }
}

#[cfg(not(windows))]
mod win {
    use super::{GameWindow, Rect};
    pub fn list() -> Vec<GameWindow> { Vec::new() }
    pub fn alive(_: isize) -> bool { false }
    pub fn rect(_: isize) -> Option<Rect> { None }
}

/// Other programs' windows, likeliest game first.
pub fn windows() -> Vec<GameWindow> {
    let mut l = win::list();
    l.sort_by(|a, b| score(b).cmp(&score(a)).then_with(|| a.title.to_lowercase().cmp(&b.title.to_lowercase())));
    l
}

// ---------------------------------------------------------------- state and the follow loop

pub struct Dock {
    path: PathBuf,
    pub settings: Mutex<Settings>,
    /// The window being followed right now, if it's open.
    pub following: Mutex<Option<GameWindow>>,
}

#[derive(Serialize, Clone)]
pub struct Status {
    pub dock: bool, pub click_through: bool, pub following: Option<GameWindow>, pub wanted: Option<String>,
    pub show_card: bool, pub close_to_tray: bool,
}

impl Dock {
    pub fn open(dir: &std::path::Path) -> Self {
        let path = dir.join("settings.json");
        let settings = std::fs::read_to_string(&path).ok().and_then(|t| serde_json::from_str(&t).ok()).unwrap_or_default();
        Dock { path, settings: Mutex::new(settings), following: Mutex::new(None) }
    }
    pub fn get(&self) -> Settings { self.settings.lock().map(|s| s.clone()).unwrap_or_default() }
    pub fn set(&self, f: impl FnOnce(&mut Settings)) -> Result<Settings, String> {
        let mut s = self.settings.lock().map_err(|e| e.to_string())?;
        f(&mut s);
        std::fs::write(&self.path, serde_json::to_string_pretty(&*s).map_err(|e| e.to_string())?).map_err(|e| e.to_string())?;
        Ok(s.clone())
    }
    pub fn status(&self) -> Status {
        let s = self.get();
        Status {
            dock: s.dock, click_through: s.click_through,
            following: self.following.lock().ok().and_then(|f| f.clone()),
            wanted: s.dock_title.clone().or(s.dock_process.clone()),
            show_card: s.show_card, close_to_tray: s.close_to_tray,
        }
    }
}

/// Every quarter second while docking is on: find the game window, and move the card
/// when the game (or the card's size) has changed. While it's off, it only looks once a
/// second to see whether it was turned on.
pub fn start(app: AppHandle, card_label: &'static str) {
    std::thread::spawn(move || {
        let mut target: Option<isize> = None;
        let mut wanted: Option<Settings> = None;
        let mut last: Option<(Rect, (u32, u32))> = None;
        let mut idle = false;
        loop {
            std::thread::sleep(Duration::from_millis(if idle { 1000 } else { 250 }));
            let dock = app.state::<Dock>();
            let s = dock.get();
            idle = !s.dock;
            if !s.dock {
                if target.take().is_some() { set_following(&app, None); }
                last = None;
                continue;
            }
            if wanted.as_ref() != Some(&s) || target.is_some_and(|t| !win::alive(t)) {
                wanted = Some(s.clone());
                let list = windows();
                let w = choose(&list, &s).cloned();
                target = w.as_ref().map(|w| w.id);
                last = None;
                set_following(&app, w);
            }
            let (Some(t), Some(card)) = (target, app.get_webview_window(card_label)) else { continue };
            let Some(r) = win::rect(t) else { continue };
            let Ok(size) = card.outer_size() else { continue };
            if last == Some((r, (size.width, size.height))) { continue; }
            last = Some((r, (size.width, size.height)));
            let mid = ((r.left + r.right) / 2, (r.top + r.bottom) / 2);
            let monitors = card.available_monitors().unwrap_or_default();
            let mon = monitors.iter().find(|m| {
                let (p, z) = (m.position(), m.size());
                mid.0 >= p.x && mid.0 < p.x + z.width as i32 && mid.1 >= p.y && mid.1 < p.y + z.height as i32
            }).or(monitors.first());
            let Some(mon) = mon else { continue };
            let wa = mon.work_area();
            let work = Rect { left: wa.position.x, top: wa.position.y, right: wa.position.x + wa.size.width as i32, bottom: wa.position.y + wa.size.height as i32 };
            let (x, y) = place(r, size.width as i32, size.height as i32, work);
            let _ = card.set_position(PhysicalPosition::new(x, y));
        }
    });
}

fn set_following(app: &AppHandle, w: Option<GameWindow>) {
    let dock = app.state::<Dock>();
    let changed = dock.following.lock().map(|mut f| { let c = *f != w; *f = w; c }).unwrap_or(false);
    if changed { let _ = app.emit("dock-changed", ()); }
}
