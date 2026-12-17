//! Turns the AQWikiTools JSON files into the SQLite game database.
//!
//! The dataset is scraped wiki text, so every field is read defensively: a value with an
//! unexpected shape is skipped rather than failing the whole import.

use rusqlite::{params, Connection};
use serde_json::{Map, Value};

pub const SCHEMA: &str = include_str!("schema.sql");

/// The dataset files, in import order. All of them are required.
pub const FILES: [&str; 7] =
    ["WikiItems", "Classes", "HardFarm", "drop_rates", "quests", "locations", "merge_shops"];

#[derive(Debug, Default, Clone, Copy, PartialEq, Eq, serde::Serialize)]
pub struct Counts {
    pub items: u32,
    pub quests: u32,
    pub locations: u32,
    pub shops: u32,
}

#[derive(Debug, thiserror::Error)]
pub enum ImportError {
    #[error("the {0} file is not in the expected format")]
    Shape(&'static str),
    #[error("database error: {0}")]
    Db(#[from] rusqlite::Error),
}

/// Leading slash, no anchor, lower case: the form wiki page slugs are compared in.
pub fn norm_slug(s: &str) -> String {
    let s = s.trim().split('#').next().unwrap_or("").trim_start_matches('/');
    if s.is_empty() { String::new() } else { format!("/{}", s.to_ascii_lowercase()) }
}

/// Decode the few HTML entities the scraped text carries.
pub fn unescape(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    let mut rest = s;
    while let Some(i) = rest.find('&') {
        out.push_str(&rest[..i]);
        rest = &rest[i..];
        let end = rest.find(';').filter(|&e| e <= 10);
        let decoded = end.and_then(|e| {
            let ent = &rest[1..e];
            let ch = match ent {
                "amp" => Some('&'), "lt" => Some('<'), "gt" => Some('>'), "quot" => Some('"'),
                "apos" | "#39" => Some('\''), "nbsp" => Some(' '),
                _ if ent.starts_with("#x") => u32::from_str_radix(&ent[2..], 16).ok().and_then(char::from_u32),
                _ if ent.starts_with('#') => ent[1..].parse().ok().and_then(char::from_u32),
                _ => None,
            };
            ch.map(|c| (c, e))
        });
        match decoded {
            Some((c, e)) => { out.push(c); rest = &rest[e + 1..]; }
            None => { out.push('&'); rest = &rest[1..]; }
        }
    }
    out.push_str(rest);
    out.trim().to_string()
}

fn text(v: Option<&Value>) -> Option<String> {
    match v? {
        Value::String(s) => Some(unescape(s)).filter(|s| !s.is_empty()),
        Value::Number(n) => Some(n.to_string()),
        _ => None,
    }
}
fn num(v: Option<&Value>) -> Option<i64> {
    match v? {
        Value::Number(n) => n.as_i64(),
        Value::String(s) => s.trim().replace(',', "").parse().ok(),
        _ => None,
    }
}
fn flag(v: Option<&Value>) -> bool { v.and_then(Value::as_bool).unwrap_or(false) }
fn obj_text(v: Option<&Value>, key: &str) -> Option<String> { text(v?.get(key)) }

/// Item and class files store each entry as `[slug, [field, value], ..., category]`.
struct Fields<'a> {
    slug: String,
    category: Option<&'a str>,
    map: Vec<(&'a str, &'a Value)>,
}
impl<'a> Fields<'a> {
    fn parse(v: &'a Value) -> Option<Self> {
        let arr = v.as_array()?;
        let slug = norm_slug(arr.first()?.as_str()?);
        let mut map = Vec::new();
        let mut category = None;
        for e in &arr[1..] {
            match e {
                Value::Array(pair) if pair.len() == 2 => {
                    if let Some(k) = pair[0].as_str() { map.push((k, &pair[1])); }
                }
                Value::String(s) => category = Some(s.as_str()),
                _ => {}
            }
        }
        if map.is_empty() { return None; } // "Failed to retrive" entries
        Some(Self { slug, category, map })
    }
    fn get(&self, k: &str) -> Option<&'a Value> { self.map.iter().find(|(n, _)| *n == k).map(|(_, v)| *v) }
}

struct Price { kind: Option<String>, text: Option<String>, source: Option<String>, source_slug: Option<String>, recipe: Vec<(String, String, i64)> }

fn parse_price(v: Option<&Value>) -> Price {
    let mut p = Price { kind: None, text: None, source: None, source_slug: None, recipe: vec![] };
    let Some(arr) = v.and_then(Value::as_array) else { return p };
    let kind = arr.first().and_then(Value::as_str).unwrap_or("").trim().to_string();
    let s1 = text(arr.get(1));
    match kind.as_str() {
        "AC" => p.text = s1.filter(|s| s != "N/A").map(|s| format!("{s} AC")),
        "GOLD" => p.text = s1.map(|s| format!("{s} gold")),
        "Drop" | "Quest" => {
            p.source = s1;
            p.source_slug = arr.get(2).and_then(Value::as_str).map(norm_slug);
        }
        "Merge" => {
            p.source = s1;
            p.source_slug = arr.get(2).and_then(Value::as_str).map(norm_slug);
            for ing in arr.get(3).and_then(Value::as_array).into_iter().flatten() {
                let Some(i) = ing.as_array() else { continue };
                if let (Some(name), Some(slug)) = (text(i.first()), i.get(1).and_then(Value::as_str)) {
                    p.recipe.push((name, norm_slug(slug), num(i.get(2)).unwrap_or(1)));
                }
            }
        }
        _ => p.text = Some(kind.clone()).filter(|s| !s.is_empty()),
    }
    p.kind = Some(kind).filter(|s| !s.is_empty());
    p
}

/// Damage is `"N/A"` or `[min, max, [bonus%, target]]`.
fn parse_damage(v: Option<&Value>) -> (Option<i64>, Option<i64>, Option<i64>, Option<String>) {
    let Some(a) = v.and_then(Value::as_array) else { return (None, None, None, None) };
    let bonus = a.get(2).and_then(Value::as_array);
    (num(a.first()), num(a.get(1)), bonus.and_then(|b| num(b.first())), bonus.and_then(|b| text(b.get(1))))
}

fn category_label(c: &str) -> &str {
    match c {
        "helmets-hoods" => "Helm", "capes-back-items" => "Cape", "classes" => "Class", "armors" => "Armor",
        "misc-items" => "Item", "pets" | "battle-pets" => "Pet", "swords" => "Sword", "daggers" => "Dagger",
        "axes" => "Axe", "maces" => "Mace", "polearms" => "Polearm", "staffs" => "Staff", "wands" => "Wand",
        "bows" => "Bow", "guns" | "handguns" | "rifles" => "Gun", "gauntlets" => "Gauntlet", "whips" => "Whip",
        "necklaces" => "Necklace", "houses" => "House", "wall-items" | "floor-items" | "grounds" => "House item",
        _ => "Item",
    }
}

fn index(tx: &Connection, name: &str, detail: &str, kind: &str, id: i64, slug: &str) -> rusqlite::Result<()> {
    tx.prepare_cached("INSERT INTO search(name, detail, kind, ref, slug) VALUES (?1, ?2, ?3, ?4, ?5)")?
        .execute(params![name, detail, kind, id, slug])?;
    Ok(())
}

fn insert_item(tx: &Connection, name: &str, f: &Fields, category: &str, hard_farm: bool) -> rusqlite::Result<i64> {
    let price = parse_price(f.get("Price"));
    let (dmin, dmax, bonus, vs) = parse_damage(f.get("Damage"));
    tx.prepare_cached(
        "INSERT INTO items(name, slug, category, description, price_kind, price, source, source_slug,
           dmg_min, dmg_max, bonus_pct, bonus_vs, ac, legend, rare, seasonal, pseudo_rare, special_offer, hard_farm)
         VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14,?15,?16,?17,?18,?19)",
    )?
    .execute(params![
        name, f.slug, category, text(f.get("Description")), price.kind, price.text, price.source, price.source_slug,
        dmin, dmax, bonus, vs, flag(f.get("AC")), flag(f.get("Legend")), flag(f.get("Rare")), flag(f.get("Seasonal")),
        flag(f.get("Pseudo Rare")), flag(f.get("Special Offer")), hard_farm
    ])?;
    let id = tx.last_insert_rowid();
    for (n, s, q) in &price.recipe {
        tx.prepare_cached("INSERT INTO item_recipe(item_id, name, slug, qty) VALUES (?1,?2,?3,?4)")?.execute(params![id, n, s, q])?;
    }
    let kind = if category == "classes" { "class" } else { "item" };
    index(tx, name, category_label(category), kind, id, &f.slug)?;
    Ok(id)
}

fn as_obj<'a>(v: &'a Value, file: &'static str) -> Result<&'a Map<String, Value>, ImportError> {
    v.as_object().ok_or(ImportError::Shape(file))
}

/// Import every file into an empty database. `files` maps a name from [`FILES`] to its parsed JSON.
pub fn import(conn: &mut Connection, files: &dyn Fn(&str) -> Option<Value>, stamp: &str) -> Result<Counts, ImportError> {
    let tx = conn.transaction()?;
    tx.execute_batch(SCHEMA)?;
    let mut counts = Counts::default();

    // Items, then classes and hard-farm entries the item list lacks.
    let hard = files("HardFarm").ok_or(ImportError::Shape("HardFarm"))?;
    let hard = as_obj(&hard, "HardFarm")?;
    {
        let items = files("WikiItems").ok_or(ImportError::Shape("WikiItems"))?;
        for (name, v) in as_obj(&items, "WikiItems")? {
            let Some(f) = Fields::parse(v) else { continue };
            let cat = f.category.unwrap_or("misc-items").to_string();
            insert_item(&tx, &unescape(name), &f, &cat, hard.contains_key(name))?;
            counts.items += 1;
        }
    }
    let classes = files("Classes").ok_or(ImportError::Shape("Classes"))?;
    for (file, set) in [("Classes", as_obj(&classes, "Classes")?), ("HardFarm", hard)] {
        for (name, v) in set {
            let Some(f) = Fields::parse(v) else { continue };
            let known: bool = tx.query_row("SELECT EXISTS(SELECT 1 FROM items WHERE name = ?1)", [name], |r| r.get(0))?;
            if !known {
                let cat = if file == "Classes" { "classes" } else { f.category.unwrap_or("misc-items") };
                insert_item(&tx, &unescape(name), &f, cat, file == "HardFarm")?;
                counts.items += 1;
            }
        }
    }

    // Drop rates: { items: { name: {tier, rate, note} } }, with "_comment" keys mixed in.
    if let Some(rates) = files("drop_rates") {
        for (name, r) in rates.get("items").and_then(Value::as_object).into_iter().flatten() {
            if name.starts_with('_') || !r.is_object() { continue; }
            tx.execute(
                "INSERT OR REPLACE INTO drop_rates(item, tier, rate, note) VALUES (?1,?2,?3,?4)",
                params![name, obj_text(Some(r), "tier"), obj_text(Some(r), "rate"), obj_text(Some(r), "note")],
            )?;
        }
    }

    // Quest pages hold one or more quests each; index pages are skipped.
    let quests = files("quests").ok_or(ImportError::Shape("quests"))?;
    for page in as_obj(&quests, "quests")?.values() {
        let tags: Vec<&str> = page.get("tags").and_then(Value::as_array).into_iter().flatten().filter_map(Value::as_str).collect();
        if tags.contains(&"_index") { continue; }
        let page_name = text(page.get("name")).unwrap_or_default();
        let page_slug = norm_slug(page.get("slug").and_then(Value::as_str).unwrap_or(""));
        let member = tags.contains(&"member");
        let mut first = true;
        for q in page.get("quests").and_then(Value::as_array).into_iter().flatten() {
            let Some(name) = text(q.get("name")) else { continue };
            let loc = q.get("location").or(page.get("location"));
            let npc = q.get("npc").or(page.get("npc"));
            let rewards = q.get("rewards");
            let daily = tags.contains(&"daily") && name.to_ascii_lowercase().contains("daily") || name.contains("(Daily)");
            tx.prepare_cached(
                "INSERT INTO quests(page, page_slug, anchor, name, description, location, location_slug, npc, npc_slug,
                   requirements, gold, exp, daily, member_only) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14)",
            )?
            .execute(params![
                page_name, page_slug, text(q.get("section_anchor")), name, text(q.get("description")),
                obj_text(loc, "name"), obj_text(loc, "slug").map(|s| norm_slug(&s)),
                obj_text(npc, "name"), obj_text(npc, "slug").map(|s| norm_slug(&s)),
                text(q.get("requirements_note")), num(rewards.and_then(|r| r.get("gold"))),
                num(rewards.and_then(|r| r.get("exp"))), daily, member
            ])?;
            let qid = tx.last_insert_rowid();
            counts.quests += 1;
            for i in q.get("items_required").and_then(Value::as_array).into_iter().flatten() {
                let Some(n) = text(i.get("name")) else { continue };
                let by: Vec<String> = i.get("dropped_by").and_then(Value::as_array).into_iter().flatten()
                    .filter_map(|d| text(d.get("name"))).collect();
                tx.prepare_cached("INSERT INTO quest_requires(quest_id, name, slug, qty, dropped_by) VALUES (?1,?2,?3,?4,?5)")?
                    .execute(params![qid, n, obj_text(Some(i), "slug").map(|s| norm_slug(&s)), num(i.get("qty")).unwrap_or(1),
                        (!by.is_empty()).then(|| serde_json::to_string(&by).unwrap_or_default())])?;
            }
            for i in rewards.and_then(|r| r.get("items")).and_then(Value::as_array).into_iter().flatten() {
                let Some(n) = text(i.get("name")) else { continue };
                tx.prepare_cached("INSERT INTO quest_rewards(quest_id, name, slug, qty, random) VALUES (?1,?2,?3,?4,?5)")?
                    .execute(params![qid, n, obj_text(Some(i), "slug").map(|s| norm_slug(&s)), num(i.get("qty")).unwrap_or(1), flag(i.get("random"))])?;
            }
            let at = obj_text(loc, "name").map(|l| format!("{page_name}, {l}")).unwrap_or_else(|| page_name.clone());
            index(&tx, &name, &at, "quest", qid, &page_slug)?;
            if first && page_name != name { index(&tx, &page_name, "Quest page", "quest", qid, &page_slug)?; }
            first = false;
        }
    }

    let locations = files("locations").ok_or(ImportError::Shape("locations"))?;
    for l in as_obj(&locations, "locations")?.values() {
        let Some(name) = text(l.get("name")) else { continue };
        let slug = norm_slug(l.get("slug").and_then(Value::as_str).unwrap_or(""));
        let js = |k: &str| l.get(k).filter(|v| v.is_array()).map(|v| v.to_string());
        tx.prepare_cached(
            "INSERT INTO locations(name, slug, map, join_cmd, room_limit, description, rare, monsters, npcs, shops, quests, access)
             VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12)",
        )?
        .execute(params![name, slug, text(l.get("map_name")), text(l.get("join_cmd")), num(l.get("room_limit")),
            text(l.get("description")), flag(l.get("rare")), js("monsters"), js("npcs"), js("shops"), js("quests"), js("access_points")])?;
        let id = tx.last_insert_rowid();
        counts.locations += 1;
        index(&tx, &name, &text(l.get("join_cmd")).unwrap_or_else(|| "Location".into()), "location", id, &slug)?;
    }

    let shops = files("merge_shops").ok_or(ImportError::Shape("merge_shops"))?;
    for s in as_obj(&shops, "merge_shops")?.values() {
        let Some(name) = text(s.get("name")) else { continue };
        let slug = norm_slug(s.get("slug").and_then(Value::as_str).unwrap_or(""));
        let loc = s.get("location");
        tx.prepare_cached("INSERT INTO merge_shops(name, slug, npc, location, location_slug, rare) VALUES (?1,?2,?3,?4,?5,?6)")?
            .execute(params![name, slug, obj_text(s.get("npc"), "name"), obj_text(loc, "name"),
                obj_text(loc, "slug").map(|x| norm_slug(&x)), flag(s.get("rare"))])?;
        let sid = tx.last_insert_rowid();
        counts.shops += 1;
        for tab in s.get("tabs").and_then(Value::as_array).into_iter().flatten() {
            for it in tab.get("items").and_then(Value::as_array).into_iter().flatten() {
                let Some(n) = text(it.get("name")) else { continue };
                let ings: Vec<Value> = it.get("ingredients").and_then(Value::as_array).into_iter().flatten()
                    .filter_map(|g| Some(serde_json::json!({
                        "name": text(g.get("name"))?, "slug": obj_text(Some(g), "slug").map(|x| norm_slug(&x)), "qty": num(g.get("qty")).unwrap_or(1)
                    }))).collect();
                tx.prepare_cached("INSERT INTO merge_items(shop_id, tab, name, slug, cost_type, ingredients) VALUES (?1,?2,?3,?4,?5,?6)")?
                    .execute(params![sid, text(tab.get("name")), n, obj_text(Some(it), "slug").map(|x| norm_slug(&x)),
                        text(it.get("cost_type")), Value::Array(ings).to_string()])?;
            }
        }
        let at = obj_text(loc, "name").map(|l| format!("Merge shop, {l}")).unwrap_or_else(|| "Merge shop".into());
        index(&tx, &name, &at, "shop", sid, &slug)?;
    }

    for (k, v) in [("updated", stamp.to_string()), ("items", counts.items.to_string()), ("quests", counts.quests.to_string()),
                   ("locations", counts.locations.to_string()), ("shops", counts.shops.to_string())] {
        tx.execute("INSERT INTO meta(key, value) VALUES (?1, ?2)", params![k, v])?;
    }
    tx.execute("INSERT INTO search(search) VALUES ('optimize')", [])?;
    tx.commit()?;
    Ok(counts)
}
