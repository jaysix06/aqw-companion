//! A small log file for bug reports, in the app's log folder. Release builds have no
//! console, so this is where errors go. It starts over when it passes 1 MB.

use std::{io::Write, path::PathBuf, sync::OnceLock};

static FILE: OnceLock<PathBuf> = OnceLock::new();
const MAX: u64 = 1 << 20;

/// Where the log goes, and a panic hook that writes there too.
pub fn init(dir: PathBuf) {
    let _ = std::fs::create_dir_all(&dir);
    let path = dir.join("aqw-companion.log");
    if std::fs::metadata(&path).is_ok_and(|m| m.len() > MAX) {
        let _ = std::fs::rename(&path, dir.join("aqw-companion.old.log"));
    }
    let _ = FILE.set(path);
    let default = std::panic::take_hook();
    std::panic::set_hook(Box::new(move |info| {
        line(&format!("crash: {info}"));
        default(info);
    }));
    line(&format!("started, version {}", env!("CARGO_PKG_VERSION")));
}

/// One line, with the time. Also printed in debug builds.
pub fn line(msg: &str) {
    if cfg!(debug_assertions) { eprintln!("{msg}"); }
    let Some(path) = FILE.get() else { return };
    if let Ok(mut f) = std::fs::OpenOptions::new().create(true).append(true).open(path) {
        let _ = writeln!(f, "{} {msg}", crate::store::now_iso());
    }
}

pub fn path() -> Option<PathBuf> { FILE.get().cloned() }
