//! The app's local data: the game database (data.db), saved wiki pages (cache.db),
//! downloading the dataset and fetching wiki pages. Everything stays on this PC.

use std::{
    path::PathBuf,
    sync::{atomic::{AtomicBool, Ordering}, Mutex},
    time::{Duration, Instant, SystemTime, UNIX_EPOCH},
};

use rusqlite::{params, Connection, OptionalExtension};
use serde::Serialize;

use crate::game::{builds, cards, import, items, query, wiki_clean};

const DATASET_URL: &str = "https://raw.githubusercontent.com/R41CY/AQWikiTools/main/data/";
const MAX_FILE: usize = 80 * 1024 * 1024;
const USER_AGENT: &str = concat!("AQWCompanion/", env!("CARGO_PKG_VERSION"), " (personal offline wiki cache)");

#[derive(Serialize, Clone)]
pub struct Status {
    pub ready: bool,
    pub updated: Option<String>,
    pub items: u32,
    pub quests: u32,
    pub locations: u32,
    pub shops: u32,
    pub saved_pages: u32,
    pub busy: bool,
}

#[derive(Serialize, Clone)]
pub struct Progress {
    pub stage: &'static str, pub done: u32, pub total: u32, pub file: String,
    /// How much of the file being downloaded has arrived, 0 to 1.
    pub part: f32,
}

/// Read a download, telling `part` how much has arrived (0 to 1), at most every 2%. Where the size
/// isn't sent (gzip or a generated file), it's guessed from `hint` bytes: it keeps rising, slower
/// and slower, and never claims to be done before it is. Over `max` bytes is an error.
pub(crate) async fn read_body(mut resp: reqwest::Response, max: usize, hint: u64, part: impl Fn(f32)) -> Result<Vec<u8>, String> {
    let size = resp.content_length().filter(|&n| n > 0);
    let mut body = Vec::with_capacity(size.unwrap_or(hint).min(max as u64) as usize);
    let mut told = 0.0f32;
    while let Some(chunk) = resp.chunk().await.map_err(|e| e.to_string())? {
        body.extend_from_slice(&chunk);
        if body.len() > max { return Err("larger than expected".into()); }
        let got = body.len() as f64;
        let now = match size { Some(n) => (got / n as f64).min(1.0), None => got / (got + hint as f64) } as f32;
        if now - told >= 0.02 { told = now; part(now); }
    }
    Ok(body)
}

#[derive(Serialize, Clone)]
pub struct WikiPage { pub slug: String, pub title: String, pub html: String, pub saved: String, pub stale: bool }

#[derive(Serialize)]
pub struct ItemTree { pub tree: items::Node, pub leaves: Vec<items::Node> }

#[derive(Serialize)]
pub struct ItemSources { pub sources: Vec<items::Source>, pub wiki: &'static str }

#[derive(Serialize)]
pub struct SavedPage { pub slug: String, pub title: String, pub saved: String }

pub struct Store {
    dir: PathBuf,
    data: Mutex<Option<Connection>>,
    cache: Mutex<Connection>,
    http: reqwest::Client,
    last_fetch: tokio::sync::Mutex<Option<Instant>>,
    busy: AtomicBool,
}

type Res<T> = Result<T, String>;
fn err(e: impl std::fmt::Display) -> String { e.to_string() }

/// Today's date as YYYY-MM-DD in UTC, without pulling in a date crate.
/// Now in UTC, as 2026-12-17T08:30:00Z.
pub fn now_iso() -> String {
    let s = SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0) % 86_400;
    format!("{}T{:02}:{:02}:{:02}Z", today(), s / 3600, s / 60 % 60, s % 60)
}

pub fn today() -> String {
    let days = SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_secs() / 86_400).unwrap_or(0) as i64;
    // Civil-from-days (H. Hinnant).
    let z = days + 719_468;
    let era = z.div_euclid(146_097);
    let doe = z - era * 146_097;
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    let y = yoe + era * 400 + i64::from(m <= 2);
    format!("{y:04}-{m:02}-{d:02}")
}

fn open_data(path: &PathBuf) -> Option<Connection> {
    let c = Connection::open(path).ok()?;
    query::meta(&c, "updated").is_some().then_some(c)
}

impl Store {
    pub fn open(dir: PathBuf) -> Res<Self> {
        std::fs::create_dir_all(&dir).map_err(err)?;
        let cache = Connection::open(dir.join("cache.db")).map_err(err)?;
        cache.execute_batch(
            "PRAGMA journal_mode = WAL;
             CREATE TABLE IF NOT EXISTS wiki_pages (slug TEXT PRIMARY KEY, title TEXT NOT NULL, html TEXT NOT NULL, saved TEXT NOT NULL);",
        ).map_err(err)?;
        let http = reqwest::Client::builder()
            .user_agent(USER_AGENT)
            .timeout(Duration::from_secs(60))
            .build()
            .map_err(err)?;
        let data = open_data(&dir.join("data.db"));
        // Older versions kept the downloaded JSON after importing it; it isn't read again.
        if data.is_some() { let _ = std::fs::remove_dir_all(dir.join("dataset")); }
        Ok(Self {
            data: Mutex::new(data),
            dir,
            cache: Mutex::new(cache),
            http,
            last_fetch: tokio::sync::Mutex::new(None),
            busy: AtomicBool::new(false),
        })
    }

    fn with_data<T>(&self, f: impl FnOnce(&Connection) -> rusqlite::Result<T>) -> Res<T> {
        let guard = self.data.lock().map_err(err)?;
        let conn = guard.as_ref().ok_or("Wiki data isn't downloaded yet.")?;
        f(conn).map_err(err)
    }

    pub fn status(&self) -> Status {
        let saved_pages = self.cache.lock().ok()
            .and_then(|c| c.query_row("SELECT count(*) FROM wiki_pages", [], |r| r.get(0)).ok())
            .unwrap_or(0);
        let guard = self.data.lock().ok();
        let conn = guard.as_ref().and_then(|g| g.as_ref());
        let n = |k: &str| conn.and_then(|c| query::meta(c, k)).and_then(|v| v.parse().ok()).unwrap_or(0);
        Status {
            ready: conn.is_some(),
            updated: conn.and_then(|c| query::meta(c, "updated")),
            items: n("items"), quests: n("quests"), locations: n("locations"), shops: n("shops"),
            saved_pages,
            busy: self.busy.load(Ordering::SeqCst),
        }
    }

    /// Ways to get an item: the dataset's, plus what its wiki page lists. The page is
    /// the saved copy when there is one; otherwise it's fetched (and saved) now.
    /// Where to get an item. With `wiki` false, only what's in the downloaded data (instant);
    /// with it, the item's wiki page adds what the data lacks (fetched the first time).
    pub async fn item_sources(&self, id: i64, wiki: bool) -> Res<ItemSources> {
        let (data, slug) = self.with_data(|c| {
            let slug: String = c.query_row("SELECT slug FROM items WHERE id = ?1", [id], |r| r.get(0))?;
            Ok((items::sources(c, id)?, slug))
        })?;
        if !wiki { return Ok(ItemSources { sources: items::combine(data, vec![]), wiki: "later" }); }
        let (wiki, page) = match self.wiki_page(&slug, false).await {
            Ok(p) => {
                let w = self.with_data(|c| items::wiki_sources(c, &p.html))?;
                (w, if p.stale { "stale" } else { "saved" })
            }
            Err(_) => (vec![], "missing"),
        };
        Ok(ItemSources { sources: items::combine(data, wiki), wiki: page })
    }
    /// The materials tree and its leaves (what you actually farm, totals added up).
    pub fn item_tree(&self, id: i64) -> Res<Option<ItemTree>> {
        self.with_data(|c| Ok(items::tree(c, id)?.map(|tree| ItemTree { leaves: items::leaves(&tree), tree })))
    }
    pub fn item_briefs(&self, ids: &[i64]) -> Res<Vec<items::Brief>> {
        self.with_data(|c| ids.iter().take(200).map(|&id| items::brief(c, id)).collect())
    }
    /// Your synced weapons, matched to the item data and ranked by damage bonus.
    pub fn owned_weapons(&self, gear: &[builds::GearRef]) -> Res<Vec<builds::OwnedWeapon>> { self.with_data(|c| builds::owned_weapons(c, gear)) }
    pub fn search(&self, q: &str, limit: u32) -> Res<Vec<query::Hit>> { self.with_data(|c| query::search(c, q, limit.min(200))) }
    pub fn item(&self, id: i64) -> Res<Option<query::ItemDetail>> { self.with_data(|c| query::item(c, id)) }
    pub fn location(&self, id: i64) -> Res<Option<query::LocationDetail>> { self.with_data(|c| query::location(c, id)) }
    /// The /join command for a boss, tried by each of its names in turn. If a name
    /// fits two rooms, give none rather than guess.
    pub fn ultra_join(&self, names: &[&str]) -> Option<String> {
        self.with_data(|c| {
            for n in names.iter().filter(|n| !n.is_empty()) {
                match query::ultra_join(c, n) {
                    query::Join::Found(j) => return Ok(Some(j)),
                    query::Join::Ambiguous => return Ok(None),
                    query::Join::Unknown => {}
                }
            }
            Ok(None)
        }).ok().flatten()
    }
    pub fn by_slug(&self, slug: &str) -> Res<Option<query::Hit>> {
        let slug = import::norm_slug(slug);
        self.with_data(|c| query::by_slug(c, &slug))
    }
    pub fn quest_card(&self, id: i64) -> Res<Option<cards::QuestCard>> { self.with_data(|c| cards::quest(c, id)) }
    pub fn quest_page(&self, slug: &str) -> Res<Option<cards::QuestPage>> {
        let slug = import::norm_slug(slug);
        self.with_data(|c| cards::quest_page(c, &slug))
    }
    /// The quest a quest window shows, from text read off the screen.
    pub fn read_quest(&self, lines: &[crate::game::quest_read::Text]) -> Res<crate::game::quest_read::QuestRead> {
        self.with_data(|c| crate::game::quest_read::find(c, lines))
    }
    pub fn map_card(&self, id: i64) -> Res<Option<cards::MapCard>> { self.with_data(|c| cards::map(c, id)) }
    /// Where an AQW Wiki address leads; None for any other address.
    pub fn open_link(&self, url: &str) -> Res<Option<cards::LinkTarget>> {
        let Some(link) = cards::wiki_link(url) else { return Ok(None) };
        self.with_data(|c| cards::resolve(c, &link)).map(Some)
    }

    /// Download the dataset, build a new database beside the old one, then swap it in.
    pub async fn update(&self, progress: impl Fn(Progress) + Send + Sync) -> Res<Status> {
        if self.busy.swap(true, Ordering::SeqCst) { return Err("An update is already running.".into()); }
        let result = self.update_inner(&progress).await;
        self.busy.store(false, Ordering::SeqCst);
        result.map(|_| self.status())
    }

    async fn update_inner(&self, progress: &(impl Fn(Progress) + Send + Sync)) -> Res<()> {
        let raw = self.dir.join("dataset");
        std::fs::create_dir_all(&raw).map_err(err)?;
        let total = import::FILES.len() as u32;
        for (i, name) in import::FILES.iter().enumerate() {
            let at = |part: f32| progress(Progress { stage: "download", done: i as u32, total, file: name.to_string(), part });
            at(0.0);
            let resp = self.http.get(format!("{DATASET_URL}{name}.json")).send().await
                .map_err(|e| format!("Couldn't reach GitHub to download {name}: {e}"))?;
            if !resp.status().is_success() { return Err(format!("GitHub answered {} for {name}.", resp.status())); }
            let bytes = read_body(resp, MAX_FILE, 6 << 20, at).await
                .map_err(|e| format!("Downloading {name} failed ({e}); update skipped."))?;
            serde_json::from_slice::<serde_json::Value>(&bytes).map_err(|_| format!("{name} isn't valid JSON; update skipped."))?;
            std::fs::write(raw.join(format!("{name}.json")), &bytes).map_err(err)?;
        }
        progress(Progress { stage: "import", done: total, total, file: String::new(), part: 1.0 });

        let next = self.dir.join("data.new.db");
        let _ = std::fs::remove_file(&next);
        let (raw2, next2) = (raw.clone(), next.clone());
        tauri::async_runtime::spawn_blocking(move || -> Res<()> {
            let mut conn = Connection::open(&next2).map_err(err)?;
            let load = |name: &str| std::fs::read(raw2.join(format!("{name}.json"))).ok().and_then(|b| serde_json::from_slice(&b).ok());
            import::import(&mut conn, &load, &today()).map_err(err)?;
            Ok(())
        }).await.map_err(err)??;

        let mut guard = self.data.lock().map_err(err)?;
        *guard = None; // close before replacing the file
        let live = self.dir.join("data.db");
        std::fs::rename(&next, &live).map_err(err)?;
        *guard = open_data(&live);
        // The downloaded JSON (about 50 MB) is only read by the import: don't keep it.
        let _ = std::fs::remove_dir_all(&raw);
        progress(Progress { stage: "done", done: total, total, file: String::new(), part: 1.0 });
        Ok(())
    }

    fn cached(&self, slug: &str) -> Option<WikiPage> {
        let c = self.cache.lock().ok()?;
        c.query_row("SELECT title, html, saved FROM wiki_pages WHERE slug = ?1", [slug], |r| {
            Ok(WikiPage { slug: slug.to_string(), title: r.get(0)?, html: r.get(1)?, saved: r.get(2)?, stale: false })
        }).optional().ok().flatten()
    }

    /// A saved page, or the live page from the wiki (then saved). `refresh` skips the saved copy.
    pub async fn wiki_page(&self, slug: &str, refresh: bool) -> Res<WikiPage> {
        let slug = wiki_clean::safe_slug(slug).ok_or("That isn't a wiki page address.")?;
        let saved = self.cached(&slug);
        if let (Some(p), false) = (&saved, refresh) { return Ok(p.clone()); }

        // One request at a time, at most one a second, to be gentle with the wiki.
        let mut last = self.last_fetch.lock().await;
        // Another lookup may have fetched it while this one waited (the item card's pictures
        // and its places ask for the same page at once).
        if !refresh { if let Some(p) = self.cached(&slug) { return Ok(p); } }
        if let Some(t) = *last {
            let wait = Duration::from_secs(1).saturating_sub(t.elapsed());
            if !wait.is_zero() { tokio::time::sleep(wait).await; }
        }
        let fetched = async {
            let resp = self.http.get(format!("https://{}/{slug}", wiki_clean::WIKI_HOST))
                .timeout(Duration::from_secs(20)).send().await.map_err(|_| "Couldn't reach the AQW Wiki.".to_string())?;
            if resp.status() == reqwest::StatusCode::NOT_FOUND { return Err("The wiki has no page at that address.".to_string()); }
            if !resp.status().is_success() { return Err(format!("The wiki answered {}.", resp.status())); }
            let body = resp.text().await.map_err(err)?;
            wiki_clean::extract(&body).ok_or_else(|| "That wiki page has no article to show.".to_string())
        }.await;
        *last = Some(Instant::now());
        drop(last);

        match fetched {
            Ok((title, html)) => {
                let page = WikiPage { slug: slug.clone(), title, html, saved: today(), stale: false };
                if let Ok(c) = self.cache.lock() {
                    let _ = c.execute("INSERT OR REPLACE INTO wiki_pages(slug, title, html, saved) VALUES (?1,?2,?3,?4)",
                        params![page.slug, page.title, page.html, page.saved]);
                }
                Ok(page)
            }
            // Offline or the wiki is down: an older saved copy is better than nothing.
            Err(e) => saved.map(|p| WikiPage { stale: true, ..p }).ok_or(e),
        }
    }

    pub fn saved_pages(&self) -> Res<Vec<SavedPage>> {
        let c = self.cache.lock().map_err(err)?;
        let mut st = c.prepare("SELECT slug, title, saved FROM wiki_pages ORDER BY saved DESC, title LIMIT 500").map_err(err)?;
        let rows = st.query_map([], |r| Ok(SavedPage { slug: r.get(0)?, title: r.get(1)?, saved: r.get(2)? })).map_err(err)?;
        rows.collect::<Result<_, _>>().map_err(err)
    }
}
