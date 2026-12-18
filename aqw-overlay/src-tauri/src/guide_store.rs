//! The two community guides, read from Google Sheets when you click Update, plus your
//! own combos and notes. Guides live in guides.db, rebuilt on every update; your own
//! writing lives in user.db, which an update never touches.

use std::{
    path::PathBuf,
    sync::{atomic::{AtomicBool, Ordering}, Mutex},
    time::Duration,
};

use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};

use crate::game::builds::{self, BuildGuide};
use crate::game::guides::{self, BossGuide, ClassGuide};
use crate::store::{read_body, today, Progress};

/// The sheets, by the ids in their share links. Exported as .xlsx in one request each.
pub const SHEETS: [(&str, &str, &str); 2] = [
    ("classes", "Simplified Classes Guide", "1WMSUlDwKUSnpg6x0ueP_6pDwxMzMM3Mc5ox3oHqK6OU"),
    ("bosses", "Simplified Bosses Guide", "1yytxo6x0XlvbTIYLLD6TCEF_v1EKV59e_N-gas9Fi8Y"),
];
pub const FEEDBACK: &str = "https://www.reddit.com/r/AQW/comments/1u76wrp/aqw_guides_advanced_settings/";
const MAX_FILE: usize = 60 * 1024 * 1024;

#[derive(Serialize, Clone)]
pub struct Status {
    pub ready: bool,
    pub updated: Option<String>,
    pub classes: u32,
    pub bosses: u32,
    /// Tabs shown as text because their layout couldn't be read.
    pub as_text: u32,
    pub busy: bool,
    pub sources: Vec<Source>,
}

#[derive(Serialize, Clone)]
pub struct Source { pub name: &'static str, pub url: String }

/// A combo or setup you wrote yourself for a class, optionally for one boss.
#[derive(Serialize, Deserialize, Clone)]
pub struct UserCombo {
    #[serde(default)]
    pub id: i64,
    pub class_key: String,
    pub boss_key: Option<String>,
    pub name: String,
    /// Skill keys as typed, for example "2 3 (4 3 5) 3".
    pub keys: String,
    pub repeat: bool,
    pub note: String,
    #[serde(default)]
    pub updated: String,
}

/// An item on your farming list, with how many you have (typed in until gear sync).
#[derive(Serialize, Deserialize, Clone)]
pub struct Tracked {
    pub slug: String,
    pub item_id: Option<i64>,
    pub name: String,
    pub target: i64,
    pub have: i64,
    pub for_item: Option<String>,
    #[serde(default)]
    pub added: String,
}

/// A countdown you set for a boss: an attack that comes `first_s` seconds after you
/// start the fight, then every `every_s` seconds (0 for once).
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct BossTimer {
    #[serde(default)]
    pub id: i64,
    pub boss_key: String,
    pub name: String,
    pub first_s: f64,
    pub every_s: f64,
    /// How many seconds before it the card warns you.
    pub warn_s: f64,
}

impl BossTimer {
    /// Trimmed and in range, or why not.
    pub fn checked(mut self) -> Result<Self, String> {
        self.name = self.name.trim().chars().take(40).collect();
        if self.name.is_empty() { return Err("Give the timer a name, like Beam or Crystals.".into()); }
        if self.boss_key.trim().is_empty() { return Err("Pick a boss for the timer.".into()); }
        let ok = |v: f64| v.is_finite() && (0.0..=3600.0).contains(&v);
        if !ok(self.first_s) || !ok(self.every_s) { return Err("Times must be between 0 and 3600 seconds.".into()); }
        if self.every_s > 0.0 && self.every_s < 1.0 { return Err("Repeat every 1 second or more, or 0 for once.".into()); }
        if self.first_s == 0.0 && self.every_s == 0.0 { return Err("Set when it first comes, how often it repeats, or both.".into()); }
        if !self.warn_s.is_finite() { self.warn_s = 3.0; }
        self.warn_s = self.warn_s.clamp(0.0, 30.0);
        Ok(self)
    }
}

pub struct Guides {
    dir: PathBuf,
    db: Mutex<Option<Connection>>,
    user: Mutex<Connection>,
    http: reqwest::Client,
    busy: AtomicBool,
}

/// The tables of user.db that a backup holds.
const USER_TABLES: [&str; 5] = ["combos", "tracked", "boss_notes", "boss_timers", "kv"];

type Res<T> = Result<T, String>;
fn err(e: impl std::fmt::Display) -> String { e.to_string() }

const SCHEMA: &str = "
CREATE TABLE meta (k TEXT PRIMARY KEY, v TEXT NOT NULL);
CREATE TABLE classes (key TEXT PRIMARY KEY, ord INTEGER NOT NULL, json TEXT NOT NULL);
CREATE TABLE bosses (key TEXT PRIMARY KEY, ord INTEGER NOT NULL, json TEXT NOT NULL);
";

fn meta(c: &Connection, k: &str) -> Option<String> {
    c.query_row("SELECT v FROM meta WHERE k = ?1", [k], |r| r.get(0)).optional().ok().flatten()
}

fn open_guides(path: &PathBuf) -> Option<Connection> {
    let c = Connection::open(path).ok()?;
    meta(&c, "updated").is_some().then_some(c)
}

pub fn sheet_url(id: &str) -> String { format!("https://docs.google.com/spreadsheets/d/{id}") }

/// Write a freshly read pair of guides into a new database file.
pub fn write_db(path: &PathBuf, read: &guides::Read, date: &str) -> Res<()> {
    let _ = std::fs::remove_file(path);
    let mut c = Connection::open(path).map_err(err)?;
    let tx = c.transaction().map_err(err)?;
    tx.execute_batch(SCHEMA).map_err(err)?;
    for (i, g) in read.classes.iter().enumerate() {
        tx.execute("INSERT INTO classes(key, ord, json) VALUES (?1, ?2, ?3)", params![g.key, i as i64, serde_json::to_string(g).map_err(err)?]).map_err(err)?;
    }
    for (i, b) in read.bosses.iter().enumerate() {
        tx.execute("INSERT INTO bosses(key, ord, json) VALUES (?1, ?2, ?3)", params![b.key, i as i64, serde_json::to_string(b).map_err(err)?]).map_err(err)?;
    }
    let as_text = read.classes.iter().filter(|c| c.layout == "text").count() + read.bosses.iter().filter(|b| b.layout == "text").count();
    let build = serde_json::to_string(&read.build).map_err(err)?;
    for (k, v) in [("updated", date.to_string()), ("classes", read.classes.len().to_string()), ("bosses", read.bosses.len().to_string()), ("as_text", as_text.to_string()), ("build", build)] {
        tx.execute("INSERT INTO meta(k, v) VALUES (?1, ?2)", params![k, v]).map_err(err)?;
    }
    tx.commit().map_err(err)
}

impl Guides {
    pub fn open(dir: PathBuf) -> Res<Self> {
        std::fs::create_dir_all(&dir).map_err(err)?;
        let user = Connection::open(dir.join("user.db")).map_err(err)?;
        user.execute_batch(
            "PRAGMA journal_mode = WAL;
             CREATE TABLE IF NOT EXISTS combos (
               id INTEGER PRIMARY KEY, class_key TEXT NOT NULL, boss_key TEXT, name TEXT NOT NULL,
               keys TEXT NOT NULL, repeat INTEGER NOT NULL DEFAULT 0, note TEXT NOT NULL DEFAULT '', updated TEXT NOT NULL);
             CREATE INDEX IF NOT EXISTS combos_class ON combos(class_key);
             CREATE TABLE IF NOT EXISTS tracked (
               slug TEXT PRIMARY KEY, item_id INTEGER, name TEXT NOT NULL, target INTEGER NOT NULL,
               have INTEGER NOT NULL DEFAULT 0, for_item TEXT, added TEXT NOT NULL);
             CREATE TABLE IF NOT EXISTS boss_notes (boss_key TEXT PRIMARY KEY, note TEXT NOT NULL, updated TEXT NOT NULL);
             CREATE TABLE IF NOT EXISTS boss_timers (
               id INTEGER PRIMARY KEY, boss_key TEXT NOT NULL, name TEXT NOT NULL,
               first_s REAL NOT NULL, every_s REAL NOT NULL, warn_s REAL NOT NULL);
             CREATE INDEX IF NOT EXISTS boss_timers_boss ON boss_timers(boss_key);
             CREATE TABLE IF NOT EXISTS kv (key TEXT PRIMARY KEY, value TEXT NOT NULL);",
        ).map_err(err)?;
        let http = reqwest::Client::builder()
            .user_agent(concat!("AQWCompanion/", env!("CARGO_PKG_VERSION"), " (personal guide reader)"))
            .timeout(Duration::from_secs(90))
            .build().map_err(err)?;
        let db = open_guides(&dir.join("guides.db"));
        // Older versions kept the downloaded spreadsheets. Once guides.db holds the Builds tabs
        // (meta "build") nothing reads them again; until then build_guide() still needs them.
        if db.as_ref().is_some_and(|c| meta(c, "build").is_some()) { let _ = std::fs::remove_dir_all(dir.join("guides")); }
        Ok(Self { db: Mutex::new(db), dir, user: Mutex::new(user), http, busy: AtomicBool::new(false) })
    }

    pub fn status(&self) -> Status {
        let guard = self.db.lock().ok();
        let c = guard.as_ref().and_then(|g| g.as_ref());
        let n = |k: &str| c.and_then(|c| meta(c, k)).and_then(|v| v.parse().ok()).unwrap_or(0);
        Status {
            ready: c.is_some(),
            updated: c.and_then(|c| meta(c, "updated")),
            classes: n("classes"), bosses: n("bosses"), as_text: n("as_text"),
            busy: self.busy.load(Ordering::SeqCst),
            sources: SHEETS.iter().map(|(_, name, id)| Source { name, url: sheet_url(id) })
                .chain([Source { name: "Feedback thread on r/AQW", url: FEEDBACK.into() }]).collect(),
        }
    }

    fn all<T: for<'de> Deserialize<'de>>(&self, table: &str) -> Res<Vec<T>> {
        let guard = self.db.lock().map_err(err)?;
        let Some(c) = guard.as_ref() else { return Ok(Vec::new()) };
        let mut st = c.prepare(&format!("SELECT json FROM {table} ORDER BY ord")).map_err(err)?;
        let rows = st.query_map([], |r| r.get::<_, String>(0)).map_err(err)?;
        rows.filter_map(Result::ok).map(|j| serde_json::from_str(&j).map_err(err)).collect()
    }
    pub fn classes(&self) -> Res<Vec<ClassGuide>> { self.all("classes") }
    pub fn bosses(&self) -> Res<Vec<BossGuide>> { self.all("bosses") }

    /// The classes guide's Enhancements and Progression Checklist tabs. Guides saved
    /// before Builds existed don't have them yet: they're read once from the saved
    /// spreadsheet and kept, so no download is needed.
    pub fn build_guide(&self) -> Res<BuildGuide> {
        let guard = self.db.lock().map_err(err)?;
        let Some(c) = guard.as_ref() else { return Ok(BuildGuide::default()) };
        if let Some(j) = meta(c, "build") { return serde_json::from_str(&j).map_err(err); }
        let xlsx = self.dir.join("guides").join("classes.xlsx");
        if !xlsx.exists() { return Ok(BuildGuide::default()); }
        let b = builds::read_build_guide(&guides::load_xlsx(&xlsx)?);
        c.execute("INSERT OR REPLACE INTO meta(k, v) VALUES ('build', ?1)", [serde_json::to_string(&b).map_err(err)?]).map_err(err)?;
        // Read once and kept in guides.db: the spreadsheets aren't needed again.
        let _ = std::fs::remove_dir_all(self.dir.join("guides"));
        Ok(b)
    }

    /// Download both sheets, read them into a new guides.db, then swap it in.
    pub async fn update(&self, progress: impl Fn(Progress) + Send + Sync) -> Res<Status> {
        if self.busy.swap(true, Ordering::SeqCst) { return Err("A guide update is already running.".into()); }
        let result = self.update_inner(&progress).await;
        self.busy.store(false, Ordering::SeqCst);
        result.map(|_| self.status())
    }

    async fn update_inner(&self, progress: &(impl Fn(Progress) + Send + Sync)) -> Res<()> {
        let raw = self.dir.join("guides");
        std::fs::create_dir_all(&raw).map_err(err)?;
        let total = SHEETS.len() as u32;
        for (i, (file, name, id)) in SHEETS.iter().enumerate() {
            let at = |part: f32| progress(Progress { stage: "download", done: i as u32, total, file: name.to_string(), part });
            at(0.0);
            let resp = self.http.get(format!("{}/export?format=xlsx", sheet_url(id))).send().await
                .map_err(|e| format!("Couldn't reach Google Sheets for the {name}: {e}"))?;
            if !resp.status().is_success() { return Err(format!("Google Sheets answered {} for the {name}. Is it still shared publicly?", resp.status())); }
            let bytes = read_body(resp, MAX_FILE, 1 << 20, at).await
                .map_err(|e| format!("Downloading the {name} failed ({e}); update skipped."))?;
            if !bytes.starts_with(b"PK") { return Err(format!("Google didn't send a spreadsheet for the {name}; update skipped.")); }
            std::fs::write(raw.join(format!("{file}.xlsx")), &bytes).map_err(err)?;
        }
        progress(Progress { stage: "import", done: total, total, file: String::new(), part: 1.0 });

        let next = self.dir.join("guides.new.db");
        let (raw2, next2) = (raw.clone(), next.clone());
        tauri::async_runtime::spawn_blocking(move || -> Res<()> {
            let classes = guides::load_xlsx(&raw2.join("classes.xlsx"))?;
            let bosses = guides::load_xlsx(&raw2.join("bosses.xlsx"))?;
            let read = guides::read_guides(classes, bosses);
            if read.classes.len() < 10 || read.bosses.len() < 5 {
                return Err(format!("Only {} classes and {} bosses could be read; kept the guides you had.", read.classes.len(), read.bosses.len()));
            }
            write_db(&next2, &read, &today())
        }).await.map_err(err)??;

        let mut guard = self.db.lock().map_err(err)?;
        *guard = None;
        let live = self.dir.join("guides.db");
        std::fs::rename(&next, &live).map_err(err)?;
        *guard = open_guides(&live);
        // The spreadsheets (about 20 MB) are only read by the import: don't keep them.
        let _ = std::fs::remove_dir_all(&raw);
        progress(Progress { stage: "done", done: total, total, file: String::new(), part: 1.0 });
        Ok(())
    }

    // ------------------------------------------------------------ your own writing

    pub fn combos(&self, class_key: Option<&str>) -> Res<Vec<UserCombo>> {
        let c = self.user.lock().map_err(err)?;
        let mut st = c.prepare(
            "SELECT id, class_key, boss_key, name, keys, repeat, note, updated FROM combos
             WHERE ?1 IS NULL OR class_key = ?1 ORDER BY class_key, id").map_err(err)?;
        let rows = st.query_map([class_key], |r| Ok(UserCombo {
            id: r.get(0)?, class_key: r.get(1)?, boss_key: r.get(2)?, name: r.get(3)?, keys: r.get(4)?,
            repeat: r.get::<_, i64>(5)? != 0, note: r.get(6)?, updated: r.get(7)?,
        })).map_err(err)?;
        rows.collect::<Result<_, _>>().map_err(err)
    }

    pub fn save_combo(&self, mut combo: UserCombo) -> Res<UserCombo> {
        combo.name = combo.name.trim().chars().take(60).collect();
        combo.keys = combo.keys.trim().chars().take(120).collect();
        combo.note = combo.note.trim().chars().take(2000).collect();
        if combo.name.is_empty() { return Err("Give the combo a name.".into()); }
        if combo.class_key.is_empty() { return Err("Pick a class for the combo.".into()); }
        combo.updated = today();
        let c = self.user.lock().map_err(err)?;
        if combo.id > 0 {
            let n = c.execute("UPDATE combos SET class_key=?2, boss_key=?3, name=?4, keys=?5, repeat=?6, note=?7, updated=?8 WHERE id=?1",
                params![combo.id, combo.class_key, combo.boss_key, combo.name, combo.keys, combo.repeat, combo.note, combo.updated]).map_err(err)?;
            if n == 0 { return Err("That combo no longer exists.".into()); }
        } else {
            c.execute("INSERT INTO combos(class_key, boss_key, name, keys, repeat, note, updated) VALUES (?1,?2,?3,?4,?5,?6,?7)",
                params![combo.class_key, combo.boss_key, combo.name, combo.keys, combo.repeat, combo.note, combo.updated]).map_err(err)?;
            combo.id = c.last_insert_rowid();
        }
        Ok(combo)
    }

    pub fn delete_combo(&self, id: i64) -> Res<()> {
        self.user.lock().map_err(err)?.execute("DELETE FROM combos WHERE id = ?1", [id]).map(|_| ()).map_err(err)
    }

    pub fn tracked(&self) -> Res<Vec<Tracked>> {
        let c = self.user.lock().map_err(err)?;
        let mut st = c.prepare("SELECT slug, item_id, name, target, have, for_item, added FROM tracked ORDER BY added DESC, rowid DESC").map_err(err)?;
        let rows = st.query_map([], |r| Ok(Tracked {
            slug: r.get(0)?, item_id: r.get(1)?, name: r.get(2)?, target: r.get(3)?, have: r.get(4)?, for_item: r.get(5)?, added: r.get(6)?,
        })).map_err(err)?;
        rows.collect::<Result<_, _>>().map_err(err)
    }

    /// Add items or update them. Adding one already on the list keeps your count and
    /// raises the target if the new one is higher.
    pub fn track(&self, items: Vec<Tracked>, replace: bool) -> Res<()> {
        let mut c = self.user.lock().map_err(err)?;
        let tx = c.transaction().map_err(err)?;
        for t in items.into_iter().take(200) {
            if t.slug.is_empty() || t.name.trim().is_empty() { continue; }
            let (target, have) = (t.target.clamp(0, 10_000_000), t.have.clamp(0, 10_000_000));
            let sql = if replace {
                "INSERT INTO tracked(slug, item_id, name, target, have, for_item, added) VALUES (?1,?2,?3,?4,?5,?6,?7)
                 ON CONFLICT(slug) DO UPDATE SET target = excluded.target, have = excluded.have, for_item = excluded.for_item"
            } else {
                "INSERT INTO tracked(slug, item_id, name, target, have, for_item, added) VALUES (?1,?2,?3,?4,?5,?6,?7)
                 ON CONFLICT(slug) DO UPDATE SET target = max(target, excluded.target), for_item = coalesce(for_item, excluded.for_item)"
            };
            tx.execute(sql, params![t.slug, t.item_id, t.name.trim(), target, have, t.for_item, today()]).map_err(err)?;
        }
        tx.commit().map_err(err)
    }

    pub fn untrack(&self, slug: &str) -> Res<()> {
        self.user.lock().map_err(err)?.execute("DELETE FROM tracked WHERE slug = ?1", [slug]).map(|_| ()).map_err(err)
    }

    pub fn timers(&self, boss_key: Option<&str>) -> Res<Vec<BossTimer>> {
        let c = self.user.lock().map_err(err)?;
        let mut st = c.prepare("SELECT id, boss_key, name, first_s, every_s, warn_s FROM boss_timers WHERE ?1 IS NULL OR boss_key = ?1 ORDER BY boss_key, first_s, id").map_err(err)?;
        let rows = st.query_map([boss_key], |r| Ok(BossTimer { id: r.get(0)?, boss_key: r.get(1)?, name: r.get(2)?, first_s: r.get(3)?, every_s: r.get(4)?, warn_s: r.get(5)? })).map_err(err)?;
        rows.collect::<Result<_, _>>().map_err(err)
    }

    pub fn save_timer(&self, t: BossTimer) -> Res<BossTimer> {
        let mut t = t.checked()?;
        let c = self.user.lock().map_err(err)?;
        if t.id > 0 {
            let n = c.execute("UPDATE boss_timers SET boss_key=?2, name=?3, first_s=?4, every_s=?5, warn_s=?6 WHERE id=?1",
                params![t.id, t.boss_key, t.name, t.first_s, t.every_s, t.warn_s]).map_err(err)?;
            if n == 0 { return Err("That timer no longer exists.".into()); }
        } else {
            c.execute("INSERT INTO boss_timers(boss_key, name, first_s, every_s, warn_s) VALUES (?1,?2,?3,?4,?5)",
                params![t.boss_key, t.name, t.first_s, t.every_s, t.warn_s]).map_err(err)?;
            t.id = c.last_insert_rowid();
        }
        Ok(t)
    }

    pub fn delete_timer(&self, id: i64) -> Res<()> {
        self.user.lock().map_err(err)?.execute("DELETE FROM boss_timers WHERE id = ?1", [id]).map(|_| ()).map_err(err)
    }

    pub fn boss_note(&self, boss_key: &str) -> Res<String> {
        let c = self.user.lock().map_err(err)?;
        Ok(c.query_row("SELECT note FROM boss_notes WHERE boss_key = ?1", [boss_key], |r| r.get(0)).optional().map_err(err)?.unwrap_or_default())
    }

    // ------------------------------------------------------------ picks and ticks, backup

    /// Your picks and ticks (owned classes, Forge unlocks, class per boss...), as the pages save them.
    pub fn kv(&self) -> Res<std::collections::HashMap<String, String>> {
        let c = self.user.lock().map_err(err)?;
        let mut st = c.prepare("SELECT key, value FROM kv").map_err(err)?;
        let rows = st.query_map([], |r| Ok((r.get(0)?, r.get(1)?))).map_err(err)?;
        rows.collect::<Result<_, _>>().map_err(err)
    }

    /// Save one value, or remove it with None.
    pub fn set_kv(&self, key: &str, value: Option<&str>) -> Res<()> {
        if key.is_empty() || key.len() > 64 { return Err("Bad key.".into()); }
        if value.is_some_and(|v| v.len() > 1 << 20) { return Err("That value is too big to save.".into()); }
        let c = self.user.lock().map_err(err)?;
        match value {
            Some(v) => c.execute("INSERT OR REPLACE INTO kv(key, value) VALUES (?1, ?2)", params![key, v]),
            None => c.execute("DELETE FROM kv WHERE key = ?1", [key]),
        }.map(|_| ()).map_err(err)
    }

    /// Everything in user.db, table by table, each row an object keyed by column.
    pub fn export(&self) -> Res<serde_json::Map<String, serde_json::Value>> {
        use serde_json::Value;
        let c = self.user.lock().map_err(err)?;
        let mut out = serde_json::Map::new();
        for table in USER_TABLES {
            let mut st = c.prepare(&format!("SELECT * FROM {table}")).map_err(err)?;
            let cols: Vec<String> = st.column_names().iter().map(|s| s.to_string()).collect();
            let rows = st.query_map([], |r| {
                let mut o = serde_json::Map::new();
                for (i, col) in cols.iter().enumerate() {
                    let v = match r.get_ref(i)? {
                        rusqlite::types::ValueRef::Null => Value::Null,
                        rusqlite::types::ValueRef::Integer(n) => Value::from(n),
                        rusqlite::types::ValueRef::Real(f) => Value::from(f),
                        rusqlite::types::ValueRef::Text(t) => Value::from(String::from_utf8_lossy(t).into_owned()),
                        rusqlite::types::ValueRef::Blob(_) => Value::Null,
                    };
                    o.insert(col.clone(), v);
                }
                Ok(Value::Object(o))
            }).map_err(err)?;
            out.insert(table.to_string(), Value::Array(rows.collect::<Result<_, _>>().map_err(err)?));
        }
        Ok(out)
    }

    /// Replace everything in user.db with a backup's tables. Columns the backup has that the
    /// table doesn't are skipped, so an older or newer backup still loads.
    pub fn import(&self, tables: &serde_json::Map<String, serde_json::Value>) -> Res<()> {
        use rusqlite::types::Value as Sql;
        let mut c = self.user.lock().map_err(err)?;
        let tx = c.transaction().map_err(err)?;
        for table in USER_TABLES {
            let Some(rows) = tables.get(table).and_then(|v| v.as_array()) else { continue };
            let cols: Vec<String> = tx.prepare(&format!("SELECT * FROM {table} LIMIT 0")).map_err(err)?
                .column_names().iter().map(|s| s.to_string()).collect();
            tx.execute(&format!("DELETE FROM {table}"), []).map_err(err)?;
            for row in rows {
                let Some(o) = row.as_object() else { continue };
                let (names, vals): (Vec<&String>, Vec<Sql>) = cols.iter().filter_map(|col| {
                    let v = match o.get(col)? {
                        serde_json::Value::Null => Sql::Null,
                        serde_json::Value::Bool(b) => Sql::Integer(*b as i64),
                        serde_json::Value::Number(n) => n.as_i64().map(Sql::Integer).or(n.as_f64().map(Sql::Real))?,
                        serde_json::Value::String(s) => Sql::Text(s.clone()),
                        _ => return None,
                    };
                    Some((col, v))
                }).unzip();
                if names.is_empty() { continue; }
                let marks = vec!["?"; names.len()].join(",");
                let names = names.iter().map(|n| n.as_str()).collect::<Vec<_>>().join(",");
                tx.execute(&format!("INSERT OR REPLACE INTO {table}({names}) VALUES ({marks})"), rusqlite::params_from_iter(vals))
                    .map_err(|e| format!("couldn't restore {table}: {e}"))?;
            }
        }
        tx.commit().map_err(err)
    }

    pub fn save_boss_note(&self, boss_key: &str, note: &str) -> Res<()> {
        let note: String = note.trim().chars().take(4000).collect();
        let c = self.user.lock().map_err(err)?;
        if note.is_empty() {
            c.execute("DELETE FROM boss_notes WHERE boss_key = ?1", [boss_key]).map_err(err)?;
        } else {
            c.execute("INSERT OR REPLACE INTO boss_notes(boss_key, note, updated) VALUES (?1, ?2, ?3)", params![boss_key, note, today()]).map_err(err)?;
        }
        Ok(())
    }
}
