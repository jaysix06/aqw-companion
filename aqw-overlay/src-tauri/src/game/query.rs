//! Read-side queries over the game database: search, item and location details.

use rusqlite::{params, Connection, OptionalExtension};
use serde::Serialize;
use serde_json::Value;

#[derive(Debug, Serialize, Clone, PartialEq)]
pub struct Hit {
    pub kind: String, // item, class, quest, location, shop
    pub id: i64,
    pub name: String,
    pub detail: String,
    pub slug: String,
}

/// Prefix match on every word, so "necro sw" finds "Necrotic Sword of Doom".
pub fn fts_query(input: &str) -> Option<String> {
    let words: Vec<String> = input
        .split(|c: char| !c.is_alphanumeric())
        .filter(|w| !w.is_empty())
        .take(8)
        .map(|w| format!("\"{}\"*", w.to_lowercase()))
        .collect();
    (!words.is_empty()).then(|| words.join(" "))
}

pub fn search(conn: &Connection, input: &str, limit: u32) -> rusqlite::Result<Vec<Hit>> {
    let Some(q) = fts_query(input) else { return Ok(vec![]) };
    let typed = input.trim().to_lowercase();
    let mut st = conn.prepare_cached(
        "SELECT kind, ref, name, detail, slug FROM search WHERE search MATCH ?1
         ORDER BY lower(name) = ?2 DESC, lower(name) LIKE ?2 || '%' DESC, bm25(search, 10.0, 1.0)
         LIMIT ?3",
    )?;
    let rows = st.query_map(params![q, typed, limit], |r| {
        Ok(Hit { kind: r.get(0)?, id: r.get(1)?, name: r.get(2)?, detail: r.get(3)?, slug: r.get(4)? })
    })?;
    rows.collect()
}

#[derive(Debug, Serialize)]
pub struct Ingredient { pub name: String, pub slug: Option<String>, pub qty: i64 }

#[derive(Debug, Serialize)]
pub struct QuestRef { pub id: i64, pub quest: String, pub page: String, pub page_slug: String, pub location: Option<String>, pub qty: i64, pub random: bool, pub daily: bool }

#[derive(Debug, Serialize)]
pub struct ShopRef { pub shop: String, pub slug: String, pub location: Option<String>, pub ingredients: Vec<Ingredient> }

#[derive(Debug, Serialize)]
pub struct ItemDetail {
    pub id: i64,
    pub name: String,
    pub slug: String,
    pub category: String,
    pub description: Option<String>,
    pub price_kind: Option<String>,
    pub price: Option<String>,
    pub source: Option<String>,
    pub source_slug: Option<String>,
    pub damage: Option<String>,
    pub bonus_pct: Option<i64>,
    pub bonus_vs: Option<String>,
    pub tags: Vec<&'static str>,
    pub recipe: Vec<Ingredient>,
    pub rewarded_by: Vec<QuestRef>,
    pub sold_in: Vec<ShopRef>,
    pub drop_rate: Option<String>,
}

pub fn ingredients_json(json: Option<String>) -> Vec<Ingredient> { ingredients(json) }

fn ingredients(json: Option<String>) -> Vec<Ingredient> {
    let v: Value = json.and_then(|j| serde_json::from_str(&j).ok()).unwrap_or(Value::Null);
    v.as_array().into_iter().flatten().filter_map(|g| Some(Ingredient {
        name: g.get("name")?.as_str()?.to_string(),
        slug: g.get("slug").and_then(Value::as_str).map(str::to_string),
        qty: g.get("qty").and_then(Value::as_i64).unwrap_or(1),
    })).collect()
}

pub fn item(conn: &Connection, id: i64) -> rusqlite::Result<Option<ItemDetail>> {
    let Some(mut d) = conn.query_row(
        "SELECT id, name, slug, category, description, price_kind, price, source, source_slug, dmg_min, dmg_max,
                bonus_pct, bonus_vs, ac, legend, rare, seasonal, pseudo_rare, special_offer, hard_farm
         FROM items WHERE id = ?1",
        [id],
        |r| {
            let (dmin, dmax): (Option<i64>, Option<i64>) = (r.get(9)?, r.get(10)?);
            let mut tags = vec![];
            for (i, t) in [(13, "AC"), (14, "Legend"), (15, "Rare"), (16, "Seasonal"), (17, "Pseudo rare"), (18, "Special offer"), (19, "Hard farm")] {
                if r.get::<_, bool>(i)? { tags.push(t); }
            }
            Ok(ItemDetail {
                id: r.get(0)?, name: r.get(1)?, slug: r.get(2)?, category: r.get(3)?, description: r.get(4)?,
                price_kind: r.get(5)?, price: r.get(6)?, source: r.get(7)?, source_slug: r.get(8)?,
                damage: dmin.zip(dmax).map(|(a, b)| format!("{a}-{b}")),
                bonus_pct: r.get(11)?, bonus_vs: r.get(12)?, tags,
                recipe: vec![], rewarded_by: vec![], sold_in: vec![], drop_rate: None,
            })
        },
    ).optional()? else { return Ok(None) };

    d.recipe = conn.prepare_cached("SELECT name, slug, qty FROM item_recipe WHERE item_id = ?1")?
        .query_map([id], |r| Ok(Ingredient { name: r.get(0)?, slug: r.get(1)?, qty: r.get(2)? }))?
        .collect::<Result<_, _>>()?;
    d.rewarded_by = conn.prepare_cached(
        // The same quest can sit on more than one wiki page; list it once.
        "SELECT min(q.id), q.name, q.page, q.page_slug, q.location, w.qty, w.random, q.daily
         FROM quest_rewards w JOIN quests q ON q.id = w.quest_id WHERE w.slug = ?1 OR (w.slug IS NULL AND w.name = ?2)
         GROUP BY q.name, w.qty ORDER BY q.daily DESC, w.qty DESC LIMIT 40",
    )?
    .query_map(params![d.slug, d.name], |r| Ok(QuestRef {
        id: r.get(0)?, quest: r.get(1)?, page: r.get(2)?, page_slug: r.get(3)?, location: r.get(4)?,
        qty: r.get(5)?, random: r.get(6)?, daily: r.get(7)?,
    }))?
    .collect::<Result<_, _>>()?;
    d.sold_in = conn.prepare_cached(
        "SELECT s.name, s.slug, s.location, m.ingredients FROM merge_items m JOIN merge_shops s ON s.id = m.shop_id
         WHERE m.slug = ?1 LIMIT 20",
    )?
    .query_map([&d.slug], |r| Ok(ShopRef { shop: r.get(0)?, slug: r.get(1)?, location: r.get(2)?, ingredients: ingredients(r.get(3)?) }))?
    .collect::<Result<_, _>>()?;
    d.drop_rate = conn.query_row("SELECT rate || ' (' || tier || ')' FROM drop_rates WHERE item = ?1", [&d.name], |r| r.get(0)).optional()?;
    Ok(Some(d))
}

#[derive(Debug, Serialize)]
pub struct LocationDetail { pub name: String, pub slug: String, pub join_cmd: Option<String>, pub room_limit: Option<i64>, pub monsters: Vec<String>, pub shops: Vec<String> }

pub fn location(conn: &Connection, id: i64) -> rusqlite::Result<Option<LocationDetail>> {
    let names = |j: Option<String>| -> Vec<String> {
        let v: Value = j.and_then(|j| serde_json::from_str(&j).ok()).unwrap_or(Value::Null);
        v.as_array().into_iter().flatten().filter_map(|m| m.get("name")?.as_str().map(str::to_string)).collect()
    };
    conn.query_row(
        "SELECT name, slug, join_cmd, room_limit, monsters, shops FROM locations WHERE id = ?1",
        [id],
        |r| Ok(LocationDetail { name: r.get(0)?, slug: r.get(1)?, join_cmd: r.get(2)?, room_limit: r.get(3)?, monsters: names(r.get(4)?), shops: names(r.get(5)?) }),
    ).optional()
}

/// The first search hit for an exact wiki slug, used when a wiki link is followed.
pub fn by_slug(conn: &Connection, slug: &str) -> rusqlite::Result<Option<Hit>> {
    conn.query_row(
        "SELECT kind, ref, name, detail, slug FROM search WHERE slug = ?1 ORDER BY kind = 'quest' AND detail <> 'Quest page' LIMIT 1",
        [slug],
        |r| Ok(Hit { kind: r.get(0)?, id: r.get(1)?, name: r.get(2)?, detail: r.get(3)?, slug: r.get(4)? }),
    ).optional()
}

/// What a boss name tells us about its ultra room.
pub enum Join { Found(String), Ambiguous, Unknown }

/// The ultra room for a boss name: an exact "Ultra <name>" map, or the only ultra map
/// whose name contains it. A name that fits two different rooms is ambiguous.
pub fn ultra_join(conn: &Connection, name: &str) -> Join {
    match ultra_rooms(conn, name) {
        Some(Ok(j)) => Join::Found(j),
        Some(Err(())) => Join::Ambiguous,
        None => Join::Unknown,
    }
}

fn ultra_rooms(conn: &Connection, name: &str) -> Option<Result<String, ()>> {
    let k = crate::game::guides::key(name);
    if k.len() < 4 { return None; }
    let mut st = conn.prepare("SELECT name, join_cmd FROM locations WHERE join_cmd IS NOT NULL AND lower(name) LIKE '%ultra%'").ok()?;
    let rows: Vec<(String, String)> = st.query_map([], |r| Ok((r.get(0)?, r.get(1)?))).ok()?.filter_map(Result::ok)
        .map(|(n, j): (String, String)| (crate::game::guides::key(n.trim_end_matches("(Location)")), j))
        .filter(|(n, _)| n.contains(&k)).collect();
    let exact = rows.iter().find(|(n, _)| *n == k || *n == format!("ultra{k}"));
    match (rows.len(), exact) {
        (0, _) => None,
        (1, _) => Some(Ok(rows[0].1.clone())),
        (_, Some(e)) if rows.iter().all(|(n, _)| n == &e.0 || n.contains("hub")) => Some(Ok(e.1.clone())),
        _ => Some(Err(())),
    }
}

pub fn meta(conn: &Connection, key: &str) -> Option<String> {
    conn.query_row("SELECT value FROM meta WHERE key = ?1", [key], |r| r.get(0)).ok()
}
