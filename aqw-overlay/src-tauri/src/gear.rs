//! Your synced gear: reading an inventory list, keeping it in user.db, and the local
//! receiver the browser extension sends it to.
//!
//! The list comes from the Account Manager's Inventory page (or a saved file). Its exact
//! field names aren't published, so the reader matches them loosely: `strName`, `Name`
//! and `ItemName` all count as the name, and so on.

use std::{collections::HashMap, path::Path, sync::Mutex};

use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use serde_json::Value;

type Res<T> = Result<T, String>;
fn err(e: impl std::fmt::Display) -> String { e.to_string() }

pub const PORT: u16 = 47821;

/// The receiver's port. Test builds can move it (AQWC_PORT) so they run beside the real app.
pub fn port() -> u16 {
    #[cfg(feature = "e2e")]
    if let Some(p) = std::env::var("AQWC_PORT").ok().and_then(|p| p.parse().ok()) { return p; }
    PORT
}
const MAX_ITEMS: usize = 50_000;

#[derive(Serialize, Deserialize, Debug, Clone, PartialEq)]
pub struct GearItem {
    pub name: String,
    pub kind: String,
    pub count: i64,
    pub bank: bool,
    pub ac: bool,
    pub member: bool,
    pub added: Option<String>,
}

#[derive(Debug, PartialEq)]
pub struct Parsed { pub items: Vec<GearItem>, pub reported_total: Option<i64> }

// ---------------------------------------------------------------- reading a list

/// `strName` → `name`, `bCoins` → `coins`, `Count` → `count`.
fn field_key(k: &str) -> String {
    for p in ["str", "int", "dt", "is", "has", "b", "d", "n", "i"] {
        if let Some(rest) = k.strip_prefix(p) {
            if rest.chars().next().is_some_and(|c| c.is_ascii_uppercase()) { return rest.to_ascii_lowercase(); }
        }
    }
    k.to_ascii_lowercase()
}

fn decode(s: &str) -> String {
    // Names can come with markup from a grid: drop tags, decode the usual entities.
    let mut out = String::with_capacity(s.len());
    let mut in_tag = false;
    for c in s.chars() {
        match c { '<' => in_tag = true, '>' if in_tag => in_tag = false, c if !in_tag => out.push(c), _ => {} }
    }
    let out = out.replace("&amp;", "&").replace("&#39;", "'").replace("&apos;", "'").replace("&quot;", "\"").replace("&lt;", "<").replace("&gt;", ">").replace("&nbsp;", " ");
    out.split_whitespace().collect::<Vec<_>>().join(" ")
}

fn as_text(v: &Value) -> Option<String> {
    match v { Value::String(s) => Some(decode(s)).filter(|s| !s.is_empty()), Value::Number(n) => Some(n.to_string()), _ => None }
}
fn as_int(v: &Value) -> Option<i64> {
    match v {
        Value::Number(n) => n.as_i64().or_else(|| n.as_f64().map(|f| f as i64)),
        Value::String(s) => decode(s).replace([',', ' '], "").parse().ok(),
        _ => None,
    }
}
fn as_bool(v: &Value) -> Option<bool> {
    match v {
        Value::Bool(b) => Some(*b),
        Value::Number(n) => n.as_i64().map(|n| n != 0),
        Value::String(s) => match decode(s).to_ascii_lowercase().as_str() {
            "true" | "yes" | "y" | "1" | "bank" => Some(true),
            "false" | "no" | "n" | "0" | "" | "inventory" => Some(false),
            _ => None,
        },
        _ => None,
    }
}

const NAME: &[&str] = &["name", "itemname", "item"];
const KIND: &[&str] = &["type", "itemtype", "category", "equipment", "slot"];
const COUNT: &[&str] = &["count", "quantity", "qty", "stack", "amount"];
const BANK: &[&str] = &["bank", "inbank"];
const AC: &[&str] = &["coins", "ac", "isac"];
const MEMBER: &[&str] = &["upgrade", "member", "membersonly", "legend"];
const ADDED: &[&str] = &["purchased", "added", "dateadded", "date", "acquired", "created"];

fn item_of(obj: &serde_json::Map<String, Value>) -> Option<GearItem> {
    let f: HashMap<String, &Value> = obj.iter().map(|(k, v)| (field_key(k), v)).collect();
    let pick = |names: &[&str]| names.iter().find_map(|n| f.get(*n).copied());
    let name = pick(NAME).and_then(as_text)?;
    if name.len() > 200 { return None; }
    let bank = pick(BANK).and_then(as_bool)
        .or_else(|| f.get("location").and_then(|v| as_text(v)).map(|l| l.to_ascii_lowercase().contains("bank")))
        .unwrap_or(false);
    Some(GearItem {
        name,
        kind: pick(KIND).and_then(as_text).unwrap_or_default(),
        count: pick(COUNT).and_then(as_int).unwrap_or(1).clamp(0, i64::from(i32::MAX)),
        bank,
        ac: pick(AC).and_then(as_bool).unwrap_or(false),
        member: pick(MEMBER).and_then(as_bool).unwrap_or(false),
        added: pick(ADDED).and_then(as_text).map(|s| s.chars().take(40).collect()),
    })
}

/// The longest list of item-like objects anywhere in the value, and a total if one is given.
fn find_list(v: &Value, depth: u32, best: &mut Vec<GearItem>, total: &mut Option<i64>) {
    if depth > 4 { return; }
    match v {
        Value::Array(a) => {
            let items: Vec<GearItem> = a.iter().filter_map(|x| x.as_object().and_then(item_of)).collect();
            if items.len() > best.len() { *best = items; }
            if best.is_empty() { for x in a.iter().take(3) { find_list(x, depth + 1, best, total); } }
        }
        Value::Object(o) => {
            for (k, x) in o {
                if matches!(field_key(k).as_str(), "recordstotal" | "total" | "totalcount" | "count" | "itemcount") && total.is_none() {
                    if !x.is_object() && !x.is_array() { *total = as_int(x); }
                }
                find_list(x, depth + 1, best, total);
            }
        }
        // Some servers wrap the list as a JSON string inside JSON.
        Value::String(s) if s.trim_start().starts_with(['[', '{']) => {
            if let Ok(inner) = serde_json::from_str::<Value>(s) { find_list(&inner, depth + 1, best, total); }
        }
        _ => {}
    }
}

pub fn parse(body: &str) -> Res<Parsed> {
    let v: Value = serde_json::from_str(body.trim_start_matches('\u{feff}'))
        .map_err(|_| "That isn't a JSON inventory list. Use the extension, or a list saved from the Account Manager.".to_string())?;
    let (mut items, mut total) = (Vec::new(), None);
    find_list(&v, 0, &mut items, &mut total);
    if items.is_empty() { return Err("No items found. The list needs at least a name for each item.".into()); }
    if items.len() > MAX_ITEMS { return Err(format!("That list has {} items; the most it takes is {MAX_ITEMS}.", items.len())); }
    Ok(Parsed { items, reported_total: total })
}

/// A file: either a list as the site sends it, or the extension's saved file, whose pages are merged.
pub fn parse_file(text: &str) -> Res<Parsed> {
    let v: Option<Value> = serde_json::from_str(text.trim_start_matches('\u{feff}')).ok();
    let pages: Vec<&str> = v.as_ref().and_then(|v| v.get("pages")).and_then(Value::as_array).into_iter().flatten()
        .filter_map(|p| p.get("body").and_then(Value::as_str)).collect();
    if pages.is_empty() { parse(text) } else { merge(&pages) }
}

/// Several captured responses (pages of one list, or the same one twice) as one list.
pub fn merge(pages: &[&str]) -> Res<Parsed> {
    let mut out: Vec<GearItem> = Vec::new();
    let mut seen: HashMap<(String, String, bool), usize> = HashMap::new();
    let mut total = None;
    let mut last_err = None;
    for body in pages {
        match parse(body) {
            Ok(p) => {
                total = total.max(p.reported_total);
                for it in p.items {
                    let k = (it.name.to_lowercase(), it.kind.to_lowercase(), it.bank);
                    match seen.get(&k) {
                        Some(&i) => out[i].count = out[i].count.max(it.count),
                        None => { seen.insert(k, out.len()); out.push(it); }
                    }
                }
            }
            Err(e) => last_err = Some(e),
        }
    }
    if out.is_empty() { return Err(last_err.unwrap_or_else(|| "Nothing was sent.".into())); }
    Ok(Parsed { items: out, reported_total: total })
}

// ---------------------------------------------------------------- storage

#[derive(Serialize, Clone, Default)]
pub struct GearStatus {
    pub synced: Option<String>,
    pub source: Option<String>,
    pub total: i64,
    pub bank: i64,
    pub kinds: Vec<(String, i64)>,
    /// How many items the page said it had, when that's more than came across.
    pub reported_total: Option<i64>,
    pub code: String,
    pub port: u16,
    pub receiver: Option<String>,
}

pub struct Gear {
    db: Mutex<Connection>,
    /// None while the receiver runs; otherwise why it isn't.
    pub receiver: Mutex<Option<String>>,
}

fn new_code() -> String {
    const ABC: &[u8] = b"ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
    let mut b = [0u8; 8];
    getrandom::fill(&mut b).expect("the system random source");
    let s: String = b.iter().map(|x| ABC[*x as usize % ABC.len()] as char).collect();
    format!("{}-{}", &s[..4], &s[4..])
}
/// Codes compare without the dash or case.
pub fn same_code(a: &str, b: &str) -> bool {
    let n = |s: &str| s.chars().filter(|c| c.is_ascii_alphanumeric()).map(|c| c.to_ascii_uppercase()).collect::<String>();
    let (a, b) = (n(a), n(b));
    a.len() == b.len() && !a.is_empty() && a.bytes().zip(b.bytes()).fold(0u8, |acc, (x, y)| acc | (x ^ y)) == 0
}

impl Gear {
    pub fn open(dir: &Path) -> Res<Self> {
        let c = Connection::open(dir.join("user.db")).map_err(err)?;
        c.busy_timeout(std::time::Duration::from_secs(5)).map_err(err)?;
        c.execute_batch(
            "CREATE TABLE IF NOT EXISTS gear (
               name TEXT NOT NULL, kind TEXT NOT NULL, count INTEGER NOT NULL, bank INTEGER NOT NULL,
               ac INTEGER NOT NULL, member INTEGER NOT NULL, added TEXT);
             CREATE TABLE IF NOT EXISTS gear_meta (k TEXT PRIMARY KEY, v TEXT NOT NULL);",
        ).map_err(err)?;
        let has_code: Option<String> = c.query_row("SELECT v FROM gear_meta WHERE k = 'code'", [], |r| r.get(0)).optional().map_err(err)?;
        if has_code.is_none() { c.execute("INSERT INTO gear_meta(k, v) VALUES ('code', ?1)", [new_code()]).map_err(err)?; }
        Ok(Self { db: Mutex::new(c), receiver: Mutex::new(Some("Starting".into())) })
    }

    fn meta(c: &Connection, k: &str) -> Option<String> {
        c.query_row("SELECT v FROM gear_meta WHERE k = ?1", [k], |r| r.get(0)).optional().ok().flatten()
    }

    pub fn code(&self) -> String { self.db.lock().ok().and_then(|c| Self::meta(&c, "code")).unwrap_or_default() }

    pub fn renew_code(&self) -> Res<String> {
        let code = new_code();
        self.db.lock().map_err(err)?.execute("INSERT OR REPLACE INTO gear_meta(k, v) VALUES ('code', ?1)", [&code]).map_err(err)?;
        Ok(code)
    }

    /// Replace the synced list with a new one.
    pub fn save(&self, p: &Parsed, source: &str, when: &str) -> Res<GearStatus> {
        {
            let mut c = self.db.lock().map_err(err)?;
            let tx = c.transaction().map_err(err)?;
            tx.execute("DELETE FROM gear", []).map_err(err)?;
            {
                let mut st = tx.prepare("INSERT INTO gear(name, kind, count, bank, ac, member, added) VALUES (?1,?2,?3,?4,?5,?6,?7)").map_err(err)?;
                for i in &p.items { st.execute(params![i.name, i.kind, i.count, i.bank, i.ac, i.member, i.added]).map_err(err)?; }
            }
            let partial = p.reported_total.filter(|t| *t > p.items.len() as i64).map(|t| t.to_string()).unwrap_or_default();
            for (k, v) in [("synced", when), ("source", source), ("reported_total", &partial)] {
                tx.execute("INSERT OR REPLACE INTO gear_meta(k, v) VALUES (?1, ?2)", params![k, v]).map_err(err)?;
            }
            tx.commit().map_err(err)?;
        }
        self.status()
    }

    pub fn clear(&self) -> Res<()> {
        let c = self.db.lock().map_err(err)?;
        c.execute_batch("DELETE FROM gear; DELETE FROM gear_meta WHERE k IN ('synced', 'source', 'reported_total');").map_err(err)
    }

    pub fn status(&self) -> Res<GearStatus> {
        let c = self.db.lock().map_err(err)?;
        let (total, bank): (i64, i64) = c.query_row("SELECT count(*), coalesce(sum(bank), 0) FROM gear", [], |r| Ok((r.get(0)?, r.get(1)?))).map_err(err)?;
        let mut st = c.prepare("SELECT kind, count(*) FROM gear GROUP BY kind ORDER BY count(*) DESC").map_err(err)?;
        let kinds = st.query_map([], |r| Ok((r.get(0)?, r.get(1)?))).map_err(err)?.collect::<Result<_, _>>().map_err(err)?;
        Ok(GearStatus {
            synced: Self::meta(&c, "synced"),
            source: Self::meta(&c, "source"),
            total, bank, kinds,
            reported_total: Self::meta(&c, "reported_total").and_then(|s| s.parse().ok()),
            code: Self::meta(&c, "code").unwrap_or_default(),
            port: port(),
            receiver: self.receiver.lock().ok().and_then(|r| r.clone()),
        })
    }

    /// Everything synced, or only classes (kind "Class"), which is all the card needs.
    pub fn items(&self, classes_only: bool) -> Res<Vec<GearItem>> {
        let c = self.db.lock().map_err(err)?;
        let filter = if classes_only { " WHERE kind LIKE '%class%'" } else { "" };
        let mut st = c.prepare(&format!("SELECT name, kind, count, bank, ac, member, added FROM gear{filter} ORDER BY kind, name")).map_err(err)?;
        let rows = st.query_map([], |r| Ok(GearItem {
            name: r.get(0)?, kind: r.get(1)?, count: r.get(2)?, bank: r.get(3)?, ac: r.get(4)?, member: r.get(5)?, added: r.get(6)?,
        })).map_err(err)?;
        rows.collect::<Result<_, _>>().map_err(err)
    }
}

// ---------------------------------------------------------------- the receiver

/// What the extension sends: the responses the Inventory page itself loaded.
#[derive(Deserialize)]
pub struct Upload { pub pages: Vec<Page> }
#[derive(Deserialize)]
pub struct Page { pub url: String, pub body: String }

#[derive(Serialize, Debug, PartialEq)]
pub struct Reply { pub ok: bool, pub message: String, pub total: i64, pub bank: i64, pub missing: i64 }

impl Reply {
    fn no(message: impl Into<String>) -> Self { Reply { ok: false, message: message.into(), total: 0, bank: 0, missing: 0 } }
}

/// The checks every request must pass, apart from its body.
pub fn check(origin: Option<&str>, host: Option<&str>, code: Option<&str>, want_code: &str) -> Result<(), (u16, Reply)> {
    // Only a browser extension (not a web page) may talk to the receiver, and only by this PC's own address.
    let ext = origin.is_some_and(|o| o.starts_with("chrome-extension://") || o.starts_with("moz-extension://"));
    if !ext { return Err((403, Reply::no("Only the AQW Companion browser extension can send gear here."))); }
    let p = port();
    let local = host.is_some_and(|h| h == format!("127.0.0.1:{p}") || h == format!("localhost:{p}"));
    if !local { return Err((403, Reply::no("Wrong address."))); }
    if !code.is_some_and(|c| same_code(c, want_code)) {
        return Err((401, Reply::no("The pairing code doesn't match. Copy it again from the app's Sync page.")));
    }
    Ok(())
}

/// Turn an upload into a list, keeping only responses from the Account Manager.
pub fn read_upload(up: &Upload) -> Result<Parsed, Reply> {
    if up.pages.is_empty() || up.pages.len() > 150 { return Err(Reply::no("Nothing was sent. Reload the Inventory page, wait for the list, then click Sync.")); }
    let ok_url = |u: &str| u.starts_with("https://account.aq.com/");
    let bodies: Vec<&str> = up.pages.iter().filter(|p| ok_url(&p.url)).map(|p| p.body.as_str()).collect();
    if bodies.is_empty() { return Err(Reply::no("That data didn't come from account.aq.com.")); }
    merge(&bodies).map_err(Reply::no)
}
