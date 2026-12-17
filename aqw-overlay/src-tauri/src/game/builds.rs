//! Builds: what the classes guide says about unlocking enhancements, its progression
//! checklist, and which of your synced weapons carry a damage bonus.
//!
//! The Enhancements tab lists each Awe and Forge enhancement in a block: its name with a
//! one-line trait to the right, and the guide's notes two rows down, one column left. The
//! Progression Checklist tab has five columns (classes, seasonal classes, enhancements,
//! items, seasonal items) split into level bands, each entry with a mark beside it.

use std::collections::{HashMap, HashSet};

use rusqlite::Connection;
use serde::{Deserialize, Serialize};

use super::guides::Grid;

/// One enhancement you have to unlock, from the guide's Enhancements tab.
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct Enhancement {
    /// The tab's section heading: "Awe Enhancements", "Forge Helms", ...
    pub group: String,
    /// The gear slot it goes on: "Weapon", "Helm", "Cape", or "" if the heading doesn't say.
    pub slot: String,
    pub name: String,
    /// The short line beside the name: "-33% mana cost", "Activates on [3]".
    pub summary: String,
    pub notes: Vec<String>,
}

/// One line of the progression checklist.
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct Step {
    /// "Level 30~60".
    pub band: String,
    /// The column heading: "Classes", "Seasonal Classes", "Enhancements / Consumables", "Items", "Seasonal Items".
    pub column: String,
    pub name: String,
    /// required, recommended, optional, skip, or "" when the guide left no mark.
    pub mark: String,
}

/// Everything Builds reads from the classes guide besides the class tabs.
#[derive(Serialize, Deserialize, Clone, Debug, Default, PartialEq)]
pub struct BuildGuide { pub enhancements: Vec<Enhancement>, pub progression: Vec<Step> }

fn lines(s: &str) -> impl Iterator<Item = &str> { s.lines().map(str::trim).filter(|l| !l.is_empty()) }

/// "- Reduces HP" → "Reduces HP"; "-33% mana cost" keeps its minus sign.
fn unbullet(l: &str) -> &str { l.strip_prefix("- ").or_else(|| l.strip_prefix("• ")).unwrap_or(l).trim() }

fn slot_of(heading: &str) -> &'static str {
    let h = heading.to_lowercase();
    if h.contains("helm") { "Helm" } else if h.contains("cape") { "Cape" } else if h.contains("weapon") || h.contains("awe") { "Weapon" } else { "" }
}

/// The Enhancements tab. Sections start at a one-line heading in column A; a section
/// that lists no enhancement (like "Acheron Users") is left out.
pub fn read_enhancements(g: &Grid) -> Vec<Enhancement> {
    let heads: Vec<(u32, String)> = g.col(0, 0..u32::MAX)
        .filter(|(_, v)| !v.contains('\n') && !v.starts_with('-'))
        .map(|(r, v)| (r, v.to_string()))
        .collect();
    let mut out = Vec::new();
    for (i, (top, heading)) in heads.iter().enumerate() {
        let end = heads.get(i + 1).map(|h| h.0).unwrap_or(g.last_row() + 1);
        for r in top + 1..end {
            for (c, name) in g.row(r).filter(|(c, _)| c % 5 == 1).map(|(c, v)| (c, v.to_string())).collect::<Vec<_>>() {
                let Some(summary) = g.get(r, c + 1) else { continue };
                if name.contains('\n') { continue; }
                let notes = g.get(r + 2, c - 1).map(|n| lines(n).map(|l| unbullet(l).to_string()).filter(|l| !l.is_empty()).collect())
                    .unwrap_or_default();
                out.push(Enhancement {
                    group: heading.clone(), slot: slot_of(heading).into(), name,
                    summary: lines(summary).map(|l| unbullet(l)).collect::<Vec<_>>().join(", "),
                    notes,
                });
            }
        }
    }
    out
}

fn mark_of(s: &str) -> Option<&'static str> {
    match s.trim() {
        "!" => Some("required"),
        "⬆" | "↑" => Some("recommended"),
        "-" => Some("optional"),
        "⬇" | "↓" => Some("skip"),
        _ => None,
    }
}

/// An entry as one name: lines wrapped by the sheet joined back ("Star Light\nof Destiny"),
/// and a remark in brackets on its own line dropped.
fn entry_name(s: &str) -> String {
    lines(s).filter(|l| !l.starts_with('(')).collect::<Vec<_>>().join(" ")
}

/// The Progression Checklist tab, in the guide's order: band by band, column by column.
pub fn read_progression(g: &Grid) -> Vec<Step> {
    let Some(head) = (0..60).find(|&r| {
        let row: Vec<&str> = g.row(r).map(|(_, v)| v).collect();
        row.iter().any(|v| v.eq_ignore_ascii_case("Classes")) && row.iter().any(|v| v.eq_ignore_ascii_case("Items"))
    }) else { return Vec::new() };
    let cols: Vec<(u32, String)> = g.row(head).map(|(c, v)| (c, v.to_string())).collect();
    let mut bands: Vec<(u32, String)> = Vec::new();
    let mut rows: Vec<(u32, Step)> = Vec::new();
    for r in head + 1..=g.last_row() {
        for (i, (c, column)) in cols.iter().enumerate() {
            let Some(v) = g.get(r, *c) else { continue };
            if v.to_lowercase().starts_with("level") {
                if i == 0 || bands.last().is_none_or(|b| b.0 != r) { bands.push((r, entry_name(v))); }
                continue;
            }
            let next = cols.get(i + 1).map(|x| x.0).unwrap_or(c + 6);
            let mark = (c + 1..next).find_map(|cc| g.get(r, cc).and_then(mark_of)).unwrap_or("");
            let name = entry_name(v);
            if name.is_empty() { continue; }
            let band = bands.last().map(|b| b.1.clone()).unwrap_or_default();
            rows.push((r, Step { band, column: column.clone(), name, mark: mark.into() }));
        }
    }
    // Band by band, and within a band column by column, as the guide reads.
    let band_of = |r: u32| bands.iter().rposition(|b| b.0 <= r).unwrap_or(0);
    let col_of = |s: &Step| cols.iter().position(|c| c.1 == s.column).unwrap_or(0);
    rows.sort_by_key(|(r, s)| (band_of(*r), col_of(s), *r));
    rows.into_iter().map(|(_, s)| s).collect()
}

/// The two tabs together; either may come back empty if its layout changed.
pub fn read_build_guide(tabs: &[(String, Grid)]) -> BuildGuide {
    let tab = |name: &str| tabs.iter().find(|(n, _)| n.trim().eq_ignore_ascii_case(name)).map(|(_, g)| g);
    BuildGuide {
        enhancements: tab("Enhancements").map(read_enhancements).unwrap_or_default(),
        progression: tab("Progression Checklist").map(read_progression).unwrap_or_default(),
    }
}

// ---------------------------------------------------------------- your weapons

/// Wiki categories that hold weapons.
pub const WEAPON_CATEGORIES: [&str; 14] = [
    "swords", "daggers", "maces", "polearms", "staffs", "axes", "guns", "bows", "gauntlets", "wands", "handguns", "whips", "rifles", "scythes",
];

/// A weapon from your synced gear, with what the item data knows of it.
#[derive(Serialize, Clone, Debug, PartialEq)]
pub struct OwnedWeapon {
    pub name: String,
    pub kind: String,
    pub bank: bool,
    pub item_id: Option<i64>,
    pub bonus_pct: Option<i64>,
    /// "All" for every monster, else a monster type such as "Undead".
    pub bonus_vs: Option<String>,
    pub damage: Option<String>,
}

/// The gear fields this needs: name, type and whether it's in the bank.
pub struct GearRef<'a> { pub name: &'a str, pub kind: &'a str, pub bank: bool }

/// Types the Account Manager uses for things that are never weapons.
fn never_weapon(kind: &str) -> bool {
    let k = kind.to_lowercase();
    ["helm", "cape", "armor", "class", "pet", "item", "resource", "quest", "house", "floor", "wall", "necklace", "misc", "ground"]
        .iter().any(|x| k.contains(x))
}

/// A weapon row from the item data.
struct Known { id: i64, name: String, pct: Option<i64>, vs: Option<String>, damage: Option<String>, unbuyable: bool }

/// "Necrotic Sword of Doom (Sword)" → "necrotic sword of doom": the wiki adds the type, the game doesn't.
fn base_name(name: &str) -> String {
    let n = name.trim();
    let n = if n.ends_with(')') { n.rfind(" (").map(|i| &n[..i]).unwrap_or(n) } else { n };
    n.to_lowercase()
}

/// Your weapons, each matched to the item data by name (the wiki may add the type in
/// brackets: "Necrotic Sword of Doom (Sword)"). Best first: a bonus against all monsters
/// beats one against a single type, then higher bonus, then name.
///
/// Every weapon row is read once and matched in memory, so a few thousand synced items
/// cost one query instead of one each.
pub fn owned_weapons(conn: &Connection, gear: &[GearRef]) -> rusqlite::Result<Vec<OwnedWeapon>> {
    let cats = WEAPON_CATEGORIES.iter().map(|c| format!("'{c}'")).collect::<Vec<_>>().join(",");
    let mut st = conn.prepare(&format!(
        "SELECT id, name, bonus_pct, bonus_vs, dmg_min, dmg_max, coalesce(price_kind, 'N/A') = 'N/A' FROM items WHERE category IN ({cats})"
    ))?;
    let mut by_name: HashMap<String, Vec<Known>> = HashMap::new();
    for k in st.query_map([], |r| {
        let (a, b): (Option<i64>, Option<i64>) = (r.get(4)?, r.get(5)?);
        Ok(Known { id: r.get(0)?, name: r.get(1)?, pct: r.get(2)?, vs: r.get(3)?, damage: a.zip(b).map(|(a, b)| format!("{a}-{b}")), unbuyable: r.get(6)? })
    })? {
        let k = k?;
        by_name.entry(base_name(&k.name)).or_default().push(k);
    }

    let mut seen = HashSet::new();
    let mut out: Vec<OwnedWeapon> = Vec::new();
    for g in gear.iter().filter(|g| !never_weapon(g.kind)) {
        let name = g.name.trim();
        let lower = name.to_lowercase();
        if name.is_empty() || !seen.insert(lower.clone()) { continue; }
        // The game's name may itself end in brackets, so look it up both ways.
        let cands = by_name.get(&lower).into_iter().chain(by_name.get(&base_name(name))).flatten();
        let pick = |k: &Known| (k.name.to_lowercase() != lower, k.vs.as_deref() != Some("All"), -k.pct.unwrap_or(0), k.unbuyable, k.id);
        let Some(k) = cands.min_by_key(|k| pick(k)) else { continue };
        out.push(OwnedWeapon {
            name: name.into(), kind: g.kind.into(), bank: g.bank, item_id: Some(k.id),
            bonus_pct: k.pct.filter(|p| *p > 0), bonus_vs: k.vs.clone(), damage: k.damage.clone(),
        });
    }
    let rank = |w: &OwnedWeapon| (w.bonus_pct.is_none(), w.bonus_vs.as_deref() != Some("All"), -w.bonus_pct.unwrap_or(0));
    out.sort_by(|a, b| rank(a).cmp(&rank(b)).then_with(|| a.name.to_lowercase().cmp(&b.name.to_lowercase())));
    Ok(out)
}
