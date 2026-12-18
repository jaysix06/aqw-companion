//! The short cards the panel shows in place of a wiki page: a quest with its map and
//! what it asks for, a page of quests, and a map with what's in it. Also reads the wiki
//! addresses the game opens, so they can be shown here instead.

use rusqlite::{params, Connection, OptionalExtension};
use serde::Serialize;
use serde_json::Value;

use super::query::{self, Hit};

type R<T> = rusqlite::Result<T>;

/// An item a quest asks for or gives.
#[derive(Serialize, Debug, Clone, PartialEq)]
pub struct Thing {
    pub name: String,
    pub slug: Option<String>,
    pub item_id: Option<i64>,
    pub qty: i64,
    /// AC, Legend, Rare and the like, from the item data.
    pub badges: Vec<&'static str>,
    /// The item's wiki category, e.g. "armors".
    pub category: Option<String>,
    /// Monsters the quest page says drop it.
    pub dropped_by: Vec<String>,
    /// Where those monsters are, the quest's own map first.
    pub drops: Vec<Place>,
    /// A reward you only have a chance of.
    pub random: bool,
}

/// A monster and a map it's in.
#[derive(Serialize, Debug, Clone, PartialEq)]
pub struct Place { pub monster: String, pub map: Option<String>, pub join: Option<String> }

#[derive(Serialize, Debug)]
pub struct QuestCard {
    pub id: i64,
    pub name: String,
    /// The wiki page the quest is listed on.
    pub page: String,
    pub page_slug: String,
    pub map: Option<String>,
    pub map_slug: Option<String>,
    pub join: Option<String>,
    pub npc: Option<String>,
    /// What you must have done first, in the wiki's words.
    pub requirements: Option<String>,
    pub gold: Option<i64>,
    pub exp: Option<i64>,
    pub badges: Vec<&'static str>,
    pub needs: Vec<Thing>,
    pub rewards: Vec<Thing>,
}

/// One quest in a list.
#[derive(Serialize, Debug, Clone, PartialEq)]
pub struct QuestLine { pub id: i64, pub name: String, pub map: Option<String>, pub join: Option<String>, pub badges: Vec<&'static str> }

#[derive(Serialize, Debug)]
pub struct QuestPage { pub name: String, pub slug: String, pub quests: Vec<QuestLine> }

/// A named wiki link: a monster, shop, NPC or quest page.
#[derive(Serialize, Debug, Clone, PartialEq)]
pub struct Link { pub name: String, pub slug: Option<String> }

#[derive(Serialize, Debug)]
pub struct MapCard {
    pub id: i64,
    pub name: String,
    pub slug: String,
    pub join: Option<String>,
    pub room_limit: Option<i64>,
    pub badges: Vec<&'static str>,
    pub monsters: Vec<Link>,
    pub shops: Vec<Link>,
    pub npcs: Vec<Link>,
    /// Quest pages for the map's NPCs.
    pub quest_pages: Vec<Link>,
    /// How to get there when it isn't just a /join, in the wiki's words.
    pub access: Vec<String>,
}

const BADGES: [&str; 7] = ["AC", "Legend", "Rare", "Seasonal", "Pseudo rare", "Special offer", "Hard farm"];

/// An item's id, category and badges, by wiki slug or else by exact name.
fn item_facts(conn: &Connection, slug: Option<&str>, name: &str) -> R<Option<(i64, String, Vec<&'static str>)>> {
    let row = |r: &rusqlite::Row| -> R<(i64, String, Vec<&'static str>)> {
        let mut b = vec![];
        for (i, t) in BADGES.iter().enumerate() { if r.get::<_, bool>(2 + i)? { b.push(*t); } }
        Ok((r.get(0)?, r.get(1)?, b))
    };
    const COLS: &str = "SELECT id, category, ac, legend, rare, seasonal, pseudo_rare, special_offer, hard_farm FROM items";
    if let Some(s) = slug {
        let hit = conn.prepare_cached(&format!("{COLS} WHERE slug = ?1 LIMIT 1"))?.query_row([s], row).optional()?;
        if hit.is_some() { return Ok(hit); }
    }
    conn.prepare_cached(&format!("{COLS} WHERE name = ?1 COLLATE NOCASE LIMIT 1"))?.query_row([name], row).optional()
}

fn thing(conn: &Connection, name: String, slug: Option<String>, qty: i64, dropped_by: Vec<String>, random: bool) -> R<Thing> {
    let f = item_facts(conn, slug.as_deref(), &name)?;
    Ok(Thing {
        item_id: f.as_ref().map(|f| f.0), category: f.as_ref().map(|f| f.1.clone()), badges: f.map(|f| f.2).unwrap_or_default(),
        name, slug, qty: qty.max(1), dropped_by, drops: vec![], random,
    })
}

/// Maps for each monster: only the quest's own map when the monster is there, else up to two.
fn drops(conn: &Connection, monsters: &[String], here: Option<&str>) -> R<Vec<Place>> {
    let mut out = vec![];
    for m in monsters.iter().take(4) {
        let maps = super::items::monster_maps(conn, None, m)?;
        let at_here = maps.iter().find(|(_, j)| j.is_some() && j.as_deref() == here);
        match at_here {
            Some((map, join)) => out.push(Place { monster: m.clone(), map: Some(plain(map)), join: join.clone() }),
            None if maps.is_empty() => out.push(Place { monster: m.clone(), map: None, join: None }),
            None => out.extend(maps.into_iter().take(2).map(|(map, join)| Place { monster: m.clone(), map: Some(plain(&map)), join })),
        }
    }
    Ok(out)
}

fn names(json: Option<String>) -> Vec<String> {
    json.and_then(|j| serde_json::from_str::<Vec<String>>(&j).ok()).unwrap_or_default()
}

fn links(json: Option<String>) -> Vec<Link> {
    let v: Value = json.and_then(|j| serde_json::from_str(&j).ok()).unwrap_or(Value::Null);
    v.as_array().into_iter().flatten().filter_map(|m| Some(Link {
        name: m.get("name")?.as_str()?.to_string(),
        slug: m.get("slug").and_then(Value::as_str).map(str::to_string),
    })).collect()
}

/// The map a quest or shop names, as (name, slug, /join).
fn map_of(conn: &Connection, slug: Option<&str>, name: Option<&str>) -> R<Option<(String, String, Option<String>)>> {
    if slug.is_none() && name.is_none() { return Ok(None); }
    conn.prepare_cached("SELECT name, slug, join_cmd FROM locations WHERE slug = ?1 OR name = ?2 ORDER BY slug = ?1 DESC LIMIT 1")?
        .query_row(params![slug, name], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?))).optional()
}

/// "Forge (Location)" → "Forge".
fn plain(name: &str) -> String { name.trim_end_matches(" (Location)").to_string() }

fn quest_badges(daily: bool, member: bool) -> Vec<&'static str> {
    let mut b = vec![];
    if daily { b.push("Daily"); }
    if member { b.push("Member"); }
    b
}

pub fn quest(conn: &Connection, id: i64) -> R<Option<QuestCard>> {
    type Row = (String, String, String, Option<String>, Option<String>, Option<String>, Option<String>, Option<i64>, Option<i64>, bool, bool);
    let Some((name, page, page_slug, loc, loc_slug, npc, requirements, gold, exp, daily, member)) = conn.query_row(
        "SELECT name, page, page_slug, location, location_slug, npc, requirements, gold, exp, daily, member_only FROM quests WHERE id = ?1",
        [id], |r| Ok::<Row, _>((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?, r.get(5)?, r.get(6)?, r.get(7)?, r.get(8)?, r.get(9)?, r.get(10)?)),
    ).optional()? else { return Ok(None) };
    let m = map_of(conn, loc_slug.as_deref(), loc.as_deref())?;

    let reqs: Vec<(String, Option<String>, i64, Option<String>)> = conn.prepare_cached(
        "SELECT name, slug, max(qty), dropped_by FROM quest_requires WHERE quest_id = ?1 GROUP BY name ORDER BY min(rowid)")?
        .query_map([id], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)))?.collect::<R<_>>()?;
    let here = m.as_ref().and_then(|m| m.2.clone());
    let needs = reqs.into_iter().map(|(n, s, q, by)| {
        let mut t = thing(conn, n, s, q, names(by), false)?;
        t.drops = drops(conn, &t.dropped_by, here.as_deref())?;
        Ok(t)
    }).collect::<R<Vec<_>>>()?;
    let rews: Vec<(String, Option<String>, i64, bool)> = conn.prepare_cached(
        "SELECT name, slug, max(qty), min(random) FROM quest_rewards WHERE quest_id = ?1 GROUP BY name ORDER BY min(rowid)")?
        .query_map([id], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)))?.collect::<R<_>>()?;
    let rewards = rews.into_iter().map(|(n, s, q, rnd)| thing(conn, n, s, q, vec![], rnd)).collect::<R<Vec<_>>>()?;

    Ok(Some(QuestCard {
        id, name, page, page_slug,
        map: m.as_ref().map(|m| plain(&m.0)).or(loc.as_deref().map(plain)),
        map_slug: m.as_ref().map(|m| m.1.clone()).or(loc_slug),
        join: m.and_then(|m| m.2),
        npc, requirements: requirements.filter(|r| !r.trim().is_empty()),
        gold: gold.filter(|g| *g > 0), exp: exp.filter(|x| *x > 0),
        badges: quest_badges(daily, member), needs, rewards,
    }))
}

/// Every quest listed on one wiki page, in page order.
pub fn quest_page(conn: &Connection, slug: &str) -> R<Option<QuestPage>> {
    let rows: Vec<(i64, String, String, Option<String>, Option<String>, bool, bool)> = conn.prepare_cached(
        "SELECT min(id), name, page, location, location_slug, daily, member_only FROM quests WHERE page_slug = ?1 GROUP BY name ORDER BY min(id) LIMIT 300")?
        .query_map([slug], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?, r.get(5)?, r.get(6)?)))?.collect::<R<_>>()?;
    let Some(page) = rows.first().map(|r| r.2.clone()) else { return Ok(None) };
    let quests = rows.into_iter().map(|(id, name, _, loc, loc_slug, daily, member)| {
        let m = map_of(conn, loc_slug.as_deref(), loc.as_deref())?;
        Ok(QuestLine { id, name, map: m.as_ref().map(|m| plain(&m.0)).or(loc.as_deref().map(plain)), join: m.and_then(|m| m.2), badges: quest_badges(daily, member) })
    }).collect::<R<Vec<_>>>()?;
    Ok(Some(QuestPage { name: page, slug: slug.to_string(), quests }))
}

pub fn map(conn: &Connection, id: i64) -> R<Option<MapCard>> {
    conn.query_row(
        "SELECT id, name, slug, join_cmd, room_limit, rare, monsters, shops, npcs, quests, access FROM locations WHERE id = ?1",
        [id],
        |r| {
            let join: Option<String> = r.get(3)?;
            let access: Vec<String> = names(r.get(10)?).into_iter().filter(|a| Some(a) != join.as_ref()).collect();
            Ok(MapCard {
                id: r.get(0)?, name: plain(&r.get::<_, String>(1)?), slug: r.get(2)?, join, room_limit: r.get(4)?,
                badges: if r.get::<_, bool>(5)? { vec!["Rare"] } else { vec![] },
                monsters: links(r.get(6)?), shops: links(r.get(7)?), npcs: links(r.get(8)?), quest_pages: links(r.get(9)?), access,
            })
        },
    ).optional()
}

// ---------------------------------------------------------------- wiki addresses

/// What a wiki address asks for.
#[derive(Debug, PartialEq)]
pub enum WikiLink {
    /// The wiki's search, as the game's W button on a quest opens it.
    Search(String),
    /// A page, e.g. "/dragon-rogue".
    Page(String),
}

/// Undoes %XX and + in an address.
fn unescape(s: &str) -> String {
    let b = s.as_bytes();
    let hex = |c: u8| (c as char).to_digit(16).map(|d| d as u8);
    let mut out = Vec::with_capacity(b.len());
    let mut i = 0;
    while i < b.len() {
        match (b[i], b.get(i + 1).copied().and_then(hex), b.get(i + 2).copied().and_then(hex)) {
            (b'%', Some(h), Some(l)) => { out.push(h * 16 + l); i += 3; }
            (b'+', ..) => { out.push(b' '); i += 1; }
            (c, ..) => { out.push(c); i += 1; }
        }
    }
    String::from_utf8_lossy(&out).into_owned()
}

/// Reads an AQW Wiki address. Anything else (another site, the wiki's home page) is None.
pub fn wiki_link(url: &str) -> Option<WikiLink> {
    let rest = url.trim().split_once("://").map_or(url.trim(), |(_, r)| r);
    let (host, path) = rest.split_once('/').unwrap_or((rest, ""));
    let host = host.to_ascii_lowercase();
    if host != "aqwwiki.wikidot.com" && host != "www.aqwwiki.wikidot.com" { return None; }
    let path = path.split(['?', '#']).next().unwrap_or("");
    if let Some(q) = path.strip_prefix("search:site").and_then(|p| p.split_once("/q/")).map(|(_, q)| q) {
        let q = unescape(q.split('/').next().unwrap_or("")).trim().to_string();
        return (!q.is_empty()).then_some(WikiLink::Search(q));
    }
    let slug = path.split('/').next().unwrap_or("").to_ascii_lowercase();
    (!slug.is_empty() && !slug.contains(':')).then(|| WikiLink::Page(format!("/{slug}")))
}

/// Where a wiki address leads in the companion: a search hit to open, or words to search for.
#[derive(Serialize, Debug, PartialEq)]
pub struct LinkTarget { pub hit: Option<Hit>, pub query: Option<String> }

pub fn resolve(conn: &Connection, link: &WikiLink) -> R<LinkTarget> {
    match link {
        WikiLink::Page(slug) => {
            let hit = query::by_slug(conn, slug)?;
            let query = hit.is_none().then(|| slug.trim_start_matches('/').replace('-', " "));
            Ok(LinkTarget { hit, query })
        }
        WikiLink::Search(words) => {
            // The W button searches for the quest's name: an exact quest name opens it.
            let hit = conn.prepare_cached(
                "SELECT kind, ref, name, detail, slug FROM search WHERE name = ?1 COLLATE NOCASE
                 ORDER BY kind = 'quest' AND detail <> 'Quest page' DESC, kind = 'item' DESC, ref LIMIT 1")?
                .query_row([words], |r| Ok(Hit { kind: r.get(0)?, id: r.get(1)?, name: r.get(2)?, detail: r.get(3)?, slug: r.get(4)? }))
                .optional()?;
            Ok(LinkTarget { query: hit.is_none().then(|| words.clone()), hit })
        }
    }
}
