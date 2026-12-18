//! Where to get an item, with the /join for each place, and the tree of materials a
//! merge needs. The dataset covers merges, quests and monster drops; the item's wiki
//! page fills in what it lacks (which maps sell or drop it).

use std::collections::{HashMap, HashSet};

use rusqlite::{params, Connection, OptionalExtension};
use scraper::{ElementRef, Html, Selector};
use serde::Serialize;

#[derive(Serialize, Debug, Clone, PartialEq)]
pub struct Need {
    pub name: String,
    pub slug: Option<String>,
    pub qty: i64,
    pub dropped_by: Vec<String>,
    pub item_id: Option<i64>,
}

#[derive(Serialize, Debug, Clone, PartialEq)]
pub struct Source {
    /// "merge", "quest", "drop", "map" (sold or found there), "other" (the wiki's own words)
    /// or "shop" (no place known).
    pub kind: &'static str,
    pub name: String,
    /// The wiki page to open for this source.
    pub slug: Option<String>,
    pub map: Option<String>,
    pub join: Option<String>,
    /// How many one merge, turn-in or drop gives.
    pub qty: i64,
    pub daily: bool,
    pub random: bool,
    pub needs: Vec<Need>,
    pub from_wiki: bool,
}

impl Source {
    fn new(kind: &'static str, name: impl Into<String>) -> Self {
        Source { kind, name: name.into(), slug: None, map: None, join: None, qty: 1, daily: false, random: false, needs: vec![], from_wiki: false }
    }
}

type R<T> = rusqlite::Result<T>;

/// A map by its wiki slug or name, with its /join command.
fn map_by(conn: &Connection, slug: Option<&str>, name: Option<&str>) -> R<Option<(String, Option<String>)>> {
    conn.prepare_cached("SELECT name, join_cmd FROM locations WHERE slug = ?1 OR name = ?2 LIMIT 1")?
        .query_row(params![slug, name], |r| Ok((r.get(0)?, r.get(1)?))).optional()
}

/// Maps where a monster appears, by its wiki slug or its exact name.
pub(crate) fn monster_maps(conn: &Connection, slug: Option<&str>, name: &str) -> R<Vec<(String, Option<String>)>> {
    let by_slug = slug.map(|s| format!("%\"slug\":\"{s}\"%")).unwrap_or_default();
    let by_name = format!("%\"name\":\"{}\"%", name.replace('"', ""));
    let mut st = conn.prepare_cached(
        "SELECT name, join_cmd FROM locations WHERE (?1 <> '' AND monsters LIKE ?1) OR monsters LIKE ?2 ORDER BY rare, name LIMIT 6")?;
    let rows = st.query_map(params![by_slug, by_name], |r| Ok((r.get(0)?, r.get(1)?)))?;
    rows.collect()
}

/// An item by its wiki slug, or by name when there is none (two lookups, so both use an index).
fn item_id(conn: &Connection, slug: Option<&str>, name: &str) -> R<Option<i64>> {
    match slug {
        Some(s) => conn.prepare_cached("SELECT id FROM items WHERE slug = ?1 LIMIT 1")?.query_row([s], |r| r.get(0)).optional(),
        None => conn.prepare_cached("SELECT id FROM items WHERE name = ?1 COLLATE NOCASE LIMIT 1")?.query_row([name], |r| r.get(0)).optional(),
    }
}

fn names(json: Option<String>) -> Vec<String> {
    json.and_then(|j| serde_json::from_str::<Vec<String>>(&j).ok()).unwrap_or_default()
}

/// What a quest asks for, with the monsters that drop each part.
pub fn quest_needs(conn: &Connection, quest_id: i64) -> R<Vec<Need>> {
    let mut st = conn.prepare_cached("SELECT name, slug, max(qty), dropped_by FROM quest_requires WHERE quest_id = ?1 GROUP BY name ORDER BY rowid")?;
    let rows: Vec<(String, Option<String>, i64, Option<String>)> =
        st.query_map([quest_id], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)))?.collect::<R<_>>()?;
    rows.into_iter().map(|(name, slug, qty, by)| {
        let item_id = item_id(conn, slug.as_deref(), &name)?;
        Ok(Need { name, slug, qty, dropped_by: names(by), item_id })
    }).collect()
}

fn needs_from(ingredients: Vec<super::query::Ingredient>, conn: &Connection) -> R<Vec<Need>> {
    ingredients.into_iter().map(|i| {
        let item_id = item_id(conn, i.slug.as_deref(), &i.name)?;
        Ok(Need { name: i.name, slug: i.slug, qty: i.qty, dropped_by: vec![], item_id })
    }).collect()
}

struct ItemRow { name: String, slug: String, price_kind: Option<String>, source: Option<String>, source_slug: Option<String> }

fn item_row(conn: &Connection, id: i64) -> R<Option<ItemRow>> {
    conn.prepare_cached("SELECT name, slug, price_kind, source, source_slug FROM items WHERE id = ?1")?
        .query_row([id], |r| Ok(ItemRow { name: r.get(0)?, slug: r.get(1)?, price_kind: r.get(2)?, source: r.get(3)?, source_slug: r.get(4)? }))
        .optional()
}

/// Every way the dataset knows to get an item.
pub fn sources(conn: &Connection, id: i64) -> R<Vec<Source>> {
    let Some(it) = item_row(conn, id)? else { return Ok(vec![]) };
    let mut out: Vec<Source> = Vec::new();

    // Merge shops that list it, each in its map.
    let mut st = conn.prepare_cached(
        "SELECT s.name, s.slug, s.location, s.location_slug, m.ingredients FROM merge_items m JOIN merge_shops s ON s.id = m.shop_id
         WHERE m.slug = ?1 LIMIT 12")?;
    let shops: Vec<(String, String, Option<String>, Option<String>, Option<String>)> =
        st.query_map([&it.slug], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?)))?.collect::<R<_>>()?;
    for (name, slug, loc, loc_slug, ing) in shops {
        let mut s = Source::new("merge", name);
        s.slug = Some(slug);
        let m = map_by(conn, loc_slug.as_deref(), loc.as_deref())?;
        s.map = m.as_ref().map(|m| m.0.clone()).or(loc);
        s.join = m.and_then(|m| m.1);
        s.needs = needs_from(super::query::ingredients_json(ing), conn)?;
        out.push(s);
    }
    // The item's own price can name a merge shop the shop list doesn't have.
    if it.price_kind.as_deref() == Some("Merge") && out.is_empty() {
        if let Some(src) = &it.source {
            let mut s = Source::new("merge", src.clone());
            s.slug = it.source_slug.clone();
            let shop_loc: Option<(Option<String>, Option<String>)> = conn.prepare_cached(
                "SELECT location, location_slug FROM merge_shops WHERE slug = ?1 LIMIT 1")?
                .query_row([&it.source_slug], |r| Ok((r.get(0)?, r.get(1)?))).optional()?;
            let m = match &shop_loc {
                Some((l, ls)) => map_by(conn, ls.as_deref(), l.as_deref())?,
                None => map_by(conn, it.source_slug.as_deref(), Some(src))?, // the source can be the map itself
            };
            s.map = m.as_ref().map(|m| m.0.clone());
            s.join = m.and_then(|m| m.1);
            let recipe = conn.prepare_cached("SELECT name, slug, qty FROM item_recipe WHERE item_id = ?1")?
                .query_map([id], |r| Ok(super::query::Ingredient { name: r.get(0)?, slug: r.get(1)?, qty: r.get(2)? }))?
                .collect::<R<Vec<_>>>()?;
            s.needs = needs_from(recipe, conn)?;
            out.push(s);
        }
    }

    // Quests that reward it: dailies and bigger rewards first.
    let mut st = conn.prepare_cached(
        "SELECT min(q.id), q.name, q.page_slug, q.location, q.location_slug, max(w.qty), max(w.random), q.daily
         FROM quest_rewards w JOIN quests q ON q.id = w.quest_id WHERE w.slug = ?1 OR (w.slug IS NULL AND w.name = ?2)
         GROUP BY q.name ORDER BY q.daily DESC, max(w.qty) DESC LIMIT 12")?;
    let quests: Vec<(i64, String, String, Option<String>, Option<String>, i64, bool, bool)> = st
        .query_map(params![it.slug, it.name], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?, r.get(5)?, r.get(6)?, r.get(7)?)))?
        .collect::<R<_>>()?;
    for (qid, name, page, loc, loc_slug, qty, random, daily) in quests {
        let mut s = Source::new("quest", name);
        s.slug = Some(page);
        let m = map_by(conn, loc_slug.as_deref(), loc.as_deref())?;
        s.map = m.as_ref().map(|m| m.0.clone()).or(loc);
        s.join = m.and_then(|m| m.1);
        s.qty = qty.max(1);
        s.random = random;
        s.daily = daily;
        s.needs = quest_needs(conn, qid)?;
        out.push(s);
    }

    // Monster drops: the item's own price, or quests that say who drops it.
    let mut monsters: Vec<(String, Option<String>)> = Vec::new();
    if it.price_kind.as_deref() == Some("Drop") {
        if let Some(m) = &it.source { monsters.push((m.clone(), it.source_slug.clone())); }
    }
    let by: Vec<Option<String>> = conn.prepare_cached("SELECT DISTINCT dropped_by FROM quest_requires WHERE slug = ?1 AND dropped_by IS NOT NULL")?
        .query_map([&it.slug], |r| r.get(0))?.collect::<R<_>>()?;
    for m in by.into_iter().flat_map(names) {
        if !monsters.iter().any(|x| x.0 == m) { monsters.push((m, None)); }
    }
    for (monster, mslug) in monsters.into_iter().take(8) {
        let maps = monster_maps(conn, mslug.as_deref(), &monster)?;
        if maps.is_empty() {
            let mut s = Source::new("drop", monster.clone());
            s.slug = mslug.clone();
            out.push(s);
        }
        for (map, join) in maps {
            let mut s = Source::new("drop", monster.clone());
            s.slug = mslug.clone();
            s.map = Some(map);
            s.join = join;
            out.push(s);
        }
    }

    if out.is_empty() {
        if let Some(k @ ("AC" | "GOLD")) = it.price_kind.as_deref() {
            out.push(Source::new("shop", if k == "AC" { "Sold for AC" } else { "Sold for gold" }));
        }
    }
    Ok(out)
}

// ---------------------------------------------------------------- the wiki page

/// One list entry from the page: its own text and wiki links (slug, text), and any list nested in it.
#[derive(Default, Debug)]
struct Entry { text: String, links: Vec<(String, String)>, nested: Vec<Entry> }

fn squash(s: &str) -> String { s.split_whitespace().collect::<Vec<_>>().join(" ") }

fn link_of(a: ElementRef) -> Option<(String, String)> {
    let href = a.value().attr("href")?.strip_prefix("#wiki:")?;
    Some((href.to_string(), squash(&a.text().collect::<String>())))
}

/// Text and links of an element, leaving out nested lists.
fn own(node: ElementRef, e: &mut Entry) {
    for c in node.children() {
        if let Some(t) = c.value().as_text() { e.text.push_str(t); continue; }
        let Some(el) = ElementRef::wrap(c) else { continue };
        match el.value().name() {
            "ul" | "ol" => e.nested.extend(list(el)),
            name => {
                if name == "a" { if let Some(l) = link_of(el) { e.links.push(l); } }
                own(el, e);
            }
        }
    }
}

fn list(ul: ElementRef) -> Vec<Entry> {
    ul.children().filter_map(ElementRef::wrap).filter(|li| li.value().name() == "li").map(|li| {
        let mut e = Entry::default();
        own(li, &mut e);
        e.text = squash(&e.text);
        e
    }).collect()
}

/// The "Location(s):" and "Price:" parts of a saved wiki page. Each is either a list after
/// its heading or, on class pages, links on the heading's own line.
fn page_lists(html: &str) -> (Vec<Entry>, Vec<Entry>) {
    let doc = Html::parse_fragment(html);
    let strong = Selector::parse("p > strong").unwrap();
    let mut locations = Vec::new();
    let mut price = Vec::new();
    for s in doc.select(&strong) {
        let head = squash(&s.text().collect::<String>());
        let target = if head.starts_with("Location") { &mut locations } else if head.starts_with("Price") { &mut price } else { continue };
        if !target.is_empty() { continue; }
        // Links on the same line, up to the next line break.
        let mut inline = Entry::default();
        for sib in s.next_siblings() {
            if let Some(el) = ElementRef::wrap(sib) {
                if matches!(el.value().name(), "br" | "strong") { break; }
                if el.value().name() == "a" { if let Some(l) = link_of(el) { inline.links.push(l); } }
                inline.text.push_str(&el.text().collect::<String>());
            } else if let Some(t) = sib.value().as_text() { inline.text.push_str(t); }
        }
        inline.text = squash(&inline.text);
        if !inline.links.is_empty() { target.push(inline); continue; }
        // Otherwise the list that follows the paragraph.
        let para = s.parent().and_then(ElementRef::wrap);
        if let Some(ul) = para.and_then(|p| p.next_siblings().filter_map(ElementRef::wrap).next()).filter(|u| u.value().name() == "ul") {
            target.extend(list(ul));
        }
    }
    (locations, price)
}

/// Letters and digits only, so "Keelhaulin a Kraken!" matches "Keelhaulin' a Kraken!".
fn norm(s: &str) -> String { s.chars().filter(|c| c.is_alphanumeric()).flat_map(char::to_lowercase).collect() }

fn wiki_quest(conn: &Connection, page: &str, name: &str) -> R<Source> {
    let mut s = Source::new("quest", name.to_string());
    s.slug = Some(page.to_string());
    s.from_wiki = true;
    let rows: Vec<(String, Option<String>, Option<String>, bool)> = conn.prepare_cached(
        "SELECT name, location, location_slug, daily FROM quests WHERE page_slug = ?1")?
        .query_map([page], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)))?.collect::<R<_>>()?;
    let want = norm(name);
    if let Some((_, loc, ls, daily)) = rows.into_iter().find(|r| norm(&r.0) == want) {
        let m = map_by(conn, ls.as_deref(), loc.as_deref())?;
        s.map = m.as_ref().map(|m| m.0.clone()).or(loc);
        s.join = m.and_then(|m| m.1);
        s.daily = daily;
    }
    Ok(s)
}

fn wiki_drops(conn: &Connection, links: &[(String, String)], out: &mut Vec<Source>) -> R<()> {
    for (slug, text) in links {
        let monster = text.trim_end_matches(" (Monster)").to_string();
        let maps = monster_maps(conn, Some(slug), &monster)?;
        let mut base = Source::new("drop", monster);
        base.slug = Some(slug.clone());
        base.from_wiki = true;
        if maps.is_empty() { out.push(base.clone()); }
        for (map, join) in maps { out.push(Source { map: Some(map), join, ..base.clone() }); }
    }
    Ok(())
}

/// Places the wiki page lists, matched against the maps the dataset knows.
pub fn wiki_sources(conn: &Connection, html: &str) -> R<Vec<Source>> {
    let (locations, price) = page_lists(html);
    let mut out = Vec::new();
    // "Shop - Map" or just "Map": the last link that is a known map gives the /join.
    let place_of = |e: &Entry| -> R<Option<(String, Option<String>)>> {
        for (slug, text) in e.links.iter().rev() {
            if let Some(m) = map_by(conn, Some(slug), Some(text))? { return Ok(Some(m)); }
        }
        Ok(None)
    };
    // `shop` is the line above a nested list of maps, like "Legendary Suggestion Shop" over each map it's in.
    let row = |e: &Entry, place: Option<(String, Option<String>)>, shop: Option<&(String, String)>| -> Source {
        let first = shop.unwrap_or(&e.links[0]);
        let only_map = shop.is_none() && e.links.len() == 1 && place.is_some();
        let mut s = Source::new("map", if only_map { place.as_ref().unwrap().0.clone() } else { first.1.clone() });
        s.slug = Some(first.0.clone());
        s.map = place.as_ref().map(|p| p.0.clone());
        s.join = place.and_then(|p| p.1);
        s.from_wiki = true;
        s
    };
    for e in &locations {
        let place = if e.links.is_empty() { None } else { place_of(e)? };
        let shop = (place.is_none() && !e.nested.is_empty()).then(|| e.links.first()).flatten();
        if !e.links.is_empty() && (shop.is_none() || e.nested.iter().all(|n| n.links.is_empty())) { out.push(row(e, place, None)); }
        for n in e.nested.iter().filter(|n| !n.links.is_empty()) {
            let p = place_of(n)?;
            // A nested map under a shop keeps the shop's name; anything else stands alone.
            if p.is_some() && n.links.len() == 1 { out.push(row(n, p, shop)); } else { out.push(row(n, p, None)); }
        }
    }
    for e in &price {
        let lower = e.text.to_lowercase();
        if lower.starts_with("dropped by") {
            if e.links.is_empty() { for n in &e.nested { wiki_drops(conn, &n.links, &mut out)?; } } else { wiki_drops(conn, &e.links, &mut out)?; }
        } else if lower.starts_with("reward from") && (lower.contains("quest") || lower.contains("following")) {
            // One quest named on the line, or a nested list of them.
            let named: Vec<&(String, String)> = if e.links.is_empty() { e.nested.iter().filter_map(|n| n.links.first()).collect() } else { e.links.iter().take(1).collect() };
            for (slug, text) in named { out.push(wiki_quest(conn, slug, text)?); }
        } else if lower.starts_with("reward from") || lower.starts_with("obtained") || lower.starts_with("received") {
            // Something else, like an NPC's friendship gift: keep the wiki's own words.
            let mut s = Source::new("other", e.text.trim_end_matches(':').to_string());
            s.slug = e.links.first().map(|l| l.0.clone());
            s.from_wiki = true;
            out.push(s);
        }
    }
    Ok(out)
}

/// The dataset's sources plus anything new on the wiki page. Sources match by kind and
/// name; a wiki map row is left out when another source already sends you to that map.
pub fn combine(mut data: Vec<Source>, wiki: Vec<Source>) -> Vec<Source> {
    if data.iter().all(|s| s.kind == "shop") && !wiki.is_empty() { data.clear(); }
    for w in wiki {
        let dup = data.iter().any(|d| norm(&d.name) == norm(&w.name) && (d.kind == w.kind || (w.kind == "map" && d.kind == "merge"))
            || (w.kind == "drop" && d.kind == "drop" && norm(&d.name) == norm(&w.name) && d.map == w.map));
        if !dup { data.push(w); }
    }
    let maps: HashSet<String> = data.iter().filter(|s| s.kind != "map").filter_map(|s| s.map.clone()).collect();
    data.retain(|s| s.kind != "map" || s.map.as_ref().is_none_or(|m| !maps.contains(m)));
    data
}

// ---------------------------------------------------------------- materials

#[derive(Serialize, Debug, Clone, PartialEq)]
pub struct Node {
    pub name: String,
    pub slug: Option<String>,
    pub item_id: Option<i64>,
    /// How many of this the top item needs in all.
    pub qty: i64,
    /// A short "how to get it", from the first source the dataset has.
    pub how: Option<String>,
    pub map: Option<String>,
    pub join: Option<String>,
    pub children: Vec<Node>,
}

fn recipe(conn: &Connection, id: i64, slug: &str) -> R<Vec<super::query::Ingredient>> {
    let own: Vec<super::query::Ingredient> = conn.prepare_cached("SELECT name, slug, qty FROM item_recipe WHERE item_id = ?1")?
        .query_map([id], |r| Ok(super::query::Ingredient { name: r.get(0)?, slug: r.get(1)?, qty: r.get(2)? }))?
        .collect::<R<_>>()?;
    if !own.is_empty() { return Ok(own); }
    let ing: Option<Option<String>> = conn.prepare_cached("SELECT ingredients FROM merge_items WHERE slug = ?1 LIMIT 1")?
        .query_row([slug], |r| r.get(0)).optional()?;
    Ok(super::query::ingredients_json(ing.flatten()))
}

fn how(s: &Source) -> String {
    match s.kind {
        "merge" => format!("Merge at {}", s.name),
        "quest" => format!("{}{}", s.name, if s.daily && !s.name.to_lowercase().contains("daily") { ", daily" } else { "" }),
        "drop" => format!("Dropped by {}", s.name),
        _ => s.name.clone(),
    }
}

#[derive(Serialize, Debug, Clone, PartialEq)]
pub struct Brief { pub id: i64, pub how: Option<String>, pub map: Option<String>, pub join: Option<String> }

/// The first way the dataset knows to get an item, for a one-line summary.
pub fn brief(conn: &Connection, id: i64) -> R<Brief> {
    let s = sources(conn, id)?.into_iter().next();
    Ok(Brief { id, how: s.as_ref().map(how), map: s.as_ref().and_then(|s| s.map.clone()), join: s.and_then(|s| s.join) })
}

/// The materials an item is merged from, and theirs in turn, with totals multiplied out.
pub fn tree(conn: &Connection, id: i64) -> R<Option<Node>> {
    let Some(it) = item_row(conn, id)? else { return Ok(None) };
    let mut walk = Walk { path: HashSet::new(), budget: 150, seen: HashMap::new() };
    build(conn, Some(id), it.name, Some(it.slug), 1, 0, &mut walk).map(Some)
}

/// The parts being merged right now (to stop at loops), a cap on rows, and each item's
/// "how to get it" once found, since the same material turns up many times.
struct Walk { path: HashSet<String>, budget: i32, seen: HashMap<i64, Option<(String, Option<String>, Option<String>)>> }

fn build(conn: &Connection, id: Option<i64>, name: String, slug: Option<String>, qty: i64, depth: u32, w: &mut Walk) -> R<Node> {
    w.budget -= 1;
    let mut node = Node { name, slug: slug.clone(), item_id: id, qty, how: None, map: None, join: None, children: vec![] };
    let Some(id) = id else { return Ok(node) };
    let key = slug.clone().unwrap_or_else(|| node.name.clone());
    let ing = if depth < 5 && w.budget > 0 && w.path.insert(key.clone()) { recipe(conn, id, slug.as_deref().unwrap_or(""))? } else { vec![] };
    // How to get this one, parts that are merged too (their shop and map).
    if !w.seen.contains_key(&id) {
        let first = sources(conn, id)?.into_iter().next().map(|s| (how(&s), s.map, s.join));
        w.seen.insert(id, first);
    }
    if let Some((h, m, j)) = w.seen[&id].clone() {
        node.how = Some(h);
        node.map = m;
        node.join = j;
    }
    for i in ing {
        let child_id = item_id(conn, i.slug.as_deref(), &i.name)?;
        node.children.push(build(conn, child_id, i.name, i.slug, i.qty * qty, depth + 1, w)?);
    }
    w.path.remove(&key);
    Ok(node)
}

/// The leaves of a tree: what you actually farm, totals merged by item.
pub fn leaves(node: &Node) -> Vec<Node> {
    fn walk(n: &Node, out: &mut Vec<Node>) {
        if n.children.is_empty() {
            match out.iter_mut().find(|o| o.slug.is_some() && o.slug == n.slug || o.name == n.name) {
                Some(o) => o.qty += n.qty,
                None => out.push(Node { children: vec![], ..n.clone() }),
            }
        } else {
            for c in &n.children { walk(c, out); }
        }
    }
    let mut out = Vec::new();
    for c in &node.children { walk(c, &mut out); }
    out
}

