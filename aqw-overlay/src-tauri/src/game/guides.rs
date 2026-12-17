//! Reads the two community guides (Google Sheets, exported as .xlsx).
//!
//! The sheets are laid out for people, not programs: merged cells, icons, notes beside
//! the values. So every section is found by its heading text ("Ultra Bosses", "Tips",
//! "Mechanics", a role header with "Rating" beside it) and read at a fixed offset from
//! that heading. A tab whose headings can't be found is kept as plain text, so nothing
//! in the guide is lost when its author changes a layout.

use std::collections::BTreeMap;

use serde::{Deserialize, Serialize};

/// One tab as a sparse grid of trimmed, non-empty cell texts. Rows and columns from 0.
#[derive(Default)]
pub struct Grid {
    cells: BTreeMap<(u32, u32), String>,
}

/// Spaces, plus the invisible filler characters the guides use for indentation.
fn trim(s: &str) -> &str {
    s.trim_matches(|c: char| c.is_whitespace() || c == '\u{FFA0}' || c == '\u{3164}' || c == '\u{1160}' || c == '\u{115F}' || c == '\u{200B}')
}

/// Cell text with its line breaks kept, each line trimmed, runs of blank lines collapsed.
fn clean(s: &str) -> String {
    let mut out: Vec<&str> = Vec::new();
    for line in s.lines().map(trim) {
        if line.is_empty() && out.last().is_none_or(|l| l.is_empty()) { continue; }
        out.push(line);
    }
    while out.last().is_some_and(|l| l.is_empty()) { out.pop(); }
    out.join("\n")
}

impl Grid {
    pub fn set(&mut self, row: u32, col: u32, value: &str) {
        let v = clean(value);
        if !v.is_empty() { self.cells.insert((row, col), v); }
    }

    /// Build from rows of strings, for tests: `grid(&[(0, &["A1", "B1"])])`.
    #[cfg(test)]
    pub fn from_rows(rows: &[(u32, &[&str])]) -> Self {
        let mut g = Grid::default();
        for (r, vals) in rows { for (c, v) in vals.iter().enumerate() { g.set(*r, c as u32, v); } }
        g
    }

    pub fn get(&self, row: u32, col: u32) -> Option<&str> { self.cells.get(&(row, col)).map(String::as_str) }
    fn owned(&self, row: u32, col: u32) -> Option<String> { self.get(row, col).map(str::to_string) }

    /// Cells whose whole text equals `text`, ignoring case, in reading order.
    fn find(&self, text: &str) -> Vec<(u32, u32)> {
        self.cells.iter().filter(|(_, v)| v.eq_ignore_ascii_case(text)).map(|(k, _)| *k).collect()
    }
    fn first(&self, text: &str) -> Option<(u32, u32)> { self.find(text).into_iter().next() }

    pub(crate) fn col(&self, col: u32, rows: std::ops::Range<u32>) -> impl Iterator<Item = (u32, &str)> {
        self.cells.range((rows.start, 0)..(rows.end, 0)).filter(move |((_, c), _)| *c == col).map(|((r, _), v)| (*r, v.as_str()))
    }
    pub(crate) fn row(&self, row: u32) -> impl Iterator<Item = (u32, &str)> {
        self.cells.range((row, 0)..(row + 1, 0)).map(|((_, c), v)| (*c, v.as_str()))
    }
    pub(crate) fn last_row(&self) -> u32 { self.cells.keys().next_back().map(|k| k.0).unwrap_or(0) }

    /// Every cell in reading order, one line each: the fallback view of a tab.
    pub fn text(&self, rows: std::ops::Range<u32>) -> String {
        let mut out = String::new();
        let mut last = None;
        for ((r, _), v) in self.cells.range((rows.start, 0)..(rows.end, 0)) {
            if last.is_some_and(|l| l != *r) { out.push('\n'); }
            out.push_str(v);
            out.push('\n');
            last = Some(*r);
        }
        out.trim_end().to_string()
    }
}

/// Lowercase letters and digits only, so "Void HighLord", "VoidHighlord" and
/// "void highlord" all meet as "voidhighlord".
pub fn key(name: &str) -> String {
    name.chars().filter(|c| c.is_alphanumeric()).flat_map(char::to_lowercase).collect()
}

fn stars(s: &str) -> Option<u8> {
    s.contains('★').then(|| s.chars().filter(|&c| c == '★').count().min(5) as u8)
}

/// "- Tankier\n- High base damage" → ["Tankier", "High base damage"].
fn bullets(s: Option<&str>) -> Vec<String> {
    s.map(|s| s.lines().map(|l| trim(l.trim_start_matches(['-', '•']))).filter(|l| !l.is_empty()).map(str::to_string).collect())
        .unwrap_or_default()
}

/// A value cell that spans lines ("Lament\n\nVainglory (potions)") as one line.
fn one_line(s: Option<&str>) -> String {
    s.map(|s| s.lines().map(trim).filter(|l| !l.is_empty()).collect::<Vec<_>>().join(" / ")).unwrap_or_default()
}

// ---------------------------------------------------------------- classes guide

#[derive(Serialize, Deserialize, Clone, Debug, Default, PartialEq)]
pub struct Stat { pub name: String, pub stars: u8 }

/// One column of enhancements: a mode in the full layout, a build in the compact one.
#[derive(Serialize, Deserialize, Clone, Debug, Default, PartialEq)]
pub struct Setup {
    pub name: String,
    pub class: String,
    pub weapon: String,
    pub helm: String,
    pub cape: String,
    pub potions: Vec<String>,
    /// The guide's reasons for each pick, in slot order.
    pub notes: Vec<String>,
}

#[derive(Serialize, Deserialize, Clone, Debug, Default, PartialEq)]
pub struct Pick { pub name: String, pub notes: Vec<String> }

#[derive(Serialize, Deserialize, Clone, Debug, Default, PartialEq)]
pub struct SlotPicks { pub slot: String, pub picks: Vec<Pick> }

#[derive(Serialize, Deserialize, Clone, Debug, Default, PartialEq)]
pub struct Skill { pub name: String, pub kind: String, pub damage: String, pub power: String, pub cooldown: String }

#[derive(Serialize, Deserialize, Clone, Debug, Default, PartialEq)]
pub struct ClassGuide {
    pub key: String,
    pub name: String,
    /// "full", "compact" or "text" (couldn't read the layout; see `text`).
    pub layout: String,
    pub blurb: Option<String>,
    pub footnote: Option<String>,
    pub role: Option<String>,
    pub tags: Vec<String>,
    /// Difficulty, Solo, Farming, Group.
    pub ratings: Vec<Stat>,
    pub setups: Vec<Setup>,
    /// The full layout's enhancement choices per slot, with the guide's reasons.
    pub options: Vec<SlotPicks>,
    pub skills: Vec<Skill>,
    pub how_to: Option<String>,
    pub considerations: Option<String>,
    pub tips: Option<String>,
    /// The role this class plays in ultras, from the full layout ("DPS").
    pub ultra_role: Option<String>,
    /// Rated per ultra boss, by the guide's short boss names ("Gramiel", "Grim Chall").
    pub boss_ratings: Vec<Stat>,
    pub text: Option<String>,
    pub warnings: Vec<String>,
}

const RATING_LABELS: [&str; 4] = ["Difficulty", "Solo", "Farming", "Group"];
const SLOTS: [&str; 5] = ["Class", "Weapon", "Helm", "Cape", "Consumable"];

/// Column A labels with stars in column B, between two rows.
fn star_rows(g: &Grid, rows: std::ops::Range<u32>) -> Vec<Stat> {
    g.col(0, rows).filter_map(|(r, name)| g.get(r, 1).and_then(stars).map(|s| Stat { name: name.to_string(), stars: s })).collect()
}

/// Role, tags, footnote and the four ratings: the left column both layouts share.
fn read_profile(g: &Grid, top: u32, out: &mut ClassGuide) {
    let Some(first_rating) = g.col(0, top..200).find(|(_, v)| RATING_LABELS.iter().any(|l| v.eq_ignore_ascii_case(l))).map(|(r, _)| r) else {
        out.warnings.push("No ratings found.".into());
        return;
    };
    out.ratings = star_rows(g, first_rating..first_rating + 10).into_iter()
        .filter(|s| RATING_LABELS.iter().any(|l| s.name.eq_ignore_ascii_case(l))).collect();
    out.blurb = g.owned(top + 2, 0).filter(|_| top + 2 < first_rating);
    let mut role_found = false;
    for r in top + 3..first_rating {
        for c in 0..2 {
            let Some(v) = g.get(r, c) else { continue };
            if v.starts_with('*') { out.footnote = Some(v.to_string()); }
            else if !role_found && c == 0 { out.role = Some(v.to_string()); role_found = true; }
            else if role_found { out.tags.push(v.to_string()); }
        }
    }
}

/// The full layout: five slot columns of choices, skills, how-to, five modes, boss ratings.
fn read_full(g: &Grid, out: &mut ClassGuide) -> Result<(), String> {
    let (hr, _) = g.find("Class").into_iter().find(|(r, _)| *r < 6).ok_or("no slot header row")?;
    let (mr, _) = g.first("Ultra Bosses").ok_or("no Ultra Bosses section")?;
    let slot_cols: Vec<(&str, u32)> = SLOTS.iter().filter_map(|s| g.row(hr).find(|(_, v)| v.eq_ignore_ascii_case(s)).map(|(c, _)| (*s, c))).collect();
    if slot_cols.len() < 4 { return Err("slot headers missing".into()); }
    let skills_row = g.find("Skill 2").into_iter().next().map(|(r, _)| r).unwrap_or(mr);

    read_profile(g, hr, out);

    for (slot, c) in &slot_cols {
        let picks = g.col(*c, hr + 1..skills_row.min(mr))
            .map(|(r, v)| Pick { name: one_line(Some(v)), notes: bullets(g.get(r + 2, c - 1)) })
            .collect::<Vec<_>>();
        if !picks.is_empty() { out.options.push(SlotPicks { slot: slot.to_string(), picks }); }
    }

    if skills_row < mr {
        for (c, name) in g.row(skills_row).filter(|(_, v)| v.starts_with("Skill")) {
            let at = |d| g.get(skills_row + d, c).map(str::to_string).unwrap_or_default();
            out.skills.push(Skill { name: name.lines().next().unwrap_or(name).to_string(), kind: at(2), damage: at(4), power: at(6), cooldown: at(8) });
        }
    }

    if let Some((r, c)) = g.first("How to use the class") { out.how_to = g.owned(r + 2, c); }
    if let Some((r, c)) = g.first("Considerations") { out.considerations = g.owned(r + 2, c); }

    out.ultra_role = g.owned(mr + 2, 0);
    for (c, name) in g.row(mr).filter(|(c, _)| *c >= 3) {
        let pick = |d: u32| one_line(g.get(mr + d, c));
        let note = |d: u32| bullets(g.get(mr + d + 2, c - 1)).join(", ");
        let potions_row = g.col(c, mr + 18..mr + 30).find(|(_, v)| v.eq_ignore_ascii_case("Potions")).map(|(r, _)| r);
        let potions = potions_row.map(|r| bullets(g.get(r + 2, c - 1))).unwrap_or_default();
        out.setups.push(Setup {
            name: name_line(name), class: pick(2), weapon: pick(7), helm: pick(12), cape: pick(17), potions,
            notes: vec![note(2), note(7), note(12), note(17)],
        });
    }
    out.boss_ratings = star_rows(g, mr + 3..mr + 40);
    Ok(())
}

/// The compact layout: up to four build columns, shared potions, ratings and tips.
fn read_compact(g: &Grid, out: &mut ClassGuide) -> Result<(), String> {
    let (hr, tips_col) = g.find("Tips").into_iter().chain(g.find("Tips:")).find(|(r, _)| *r < 6).ok_or("no Tips header")?;
    read_profile(g, hr, out);
    out.tips = g.owned(hr + 2, tips_col);
    let potions: Vec<String> = g.col(3, hr + 1..hr + 16).flat_map(|(_, v)| bullets(Some(v))).collect();
    for (c, name) in g.row(hr).filter(|(c, _)| *c >= 3 && *c < tips_col) {
        let pick = |d: u32| one_line(g.get(hr + d, c + 1));
        let note = |d: u32| bullets(g.get(hr + d, c)).join(", ");
        out.setups.push(Setup {
            name: name_line(name), class: pick(3), weapon: pick(9), helm: pick(15), cape: pick(21),
            potions: potions.clone(), notes: vec![note(5), note(11), note(17), note(23)],
        });
    }
    if out.setups.is_empty() { return Err("no build columns".into()); }
    Ok(())
}

pub fn read_class(tab: &str, g: &Grid) -> ClassGuide {
    let name = g.get(1, 0).map(name_line).unwrap_or_else(|| tab.trim().to_string());
    let mut out = ClassGuide { key: key(&name), name, ..Default::default() };
    let full = g.first("Ultra Bosses").is_some();
    let res = if full { read_full(g, &mut out) } else { read_compact(g, &mut out) };
    match res {
        Ok(()) => {
            out.layout = if full { "full" } else { "compact" }.into();
            let empty = out.setups.iter().all(|s| s.class.is_empty() && s.weapon.is_empty());
            if empty { out.warnings.push("Setups have no enhancements yet.".into()); }
        }
        Err(e) => {
            out = ClassGuide { key: out.key, name: out.name, layout: "text".into(), ..Default::default() };
            out.warnings.push(format!("Couldn't read this tab's layout ({e}); showing it as text."));
            out.text = Some(g.text(0..u32::MAX));
        }
    }
    out
}

// ---------------------------------------------------------------- bosses guide

#[derive(Serialize, Deserialize, Clone, Debug, Default, PartialEq)]
pub struct Member {
    pub class: String,
    pub weapon: String,
    pub class_enh: String,
    pub helm: String,
    pub cape: String,
    /// The cell as written, for when it isn't the usual "Weapon | Class / Helm | Cape".
    pub raw: String,
}

#[derive(Serialize, Deserialize, Clone, Debug, Default, PartialEq)]
pub struct RoleRatings { pub role: String, pub classes: Vec<Stat> }

#[derive(Serialize, Deserialize, Clone, Debug, Default, PartialEq)]
pub struct BossGuide {
    pub key: String,
    pub tab: String,
    pub name: String,
    /// The block's own title when the tab holds one boss ("The Graceful"), else the tab.
    pub sub: Option<String>,
    /// "standard" or "text".
    pub layout: String,
    pub requirement: Option<String>,
    pub tags: Vec<String>,
    pub group_label: Option<String>,
    pub best_group: Vec<Member>,
    pub recommended: Vec<String>,
    pub ratings: Vec<RoleRatings>,
    pub mechanics: Option<String>,
    pub text: Option<String>,
    pub warnings: Vec<String>,
}

/// "Lucky Aweblast | Lucky\nBase Forge | Penitence" → weapon, class, helm, cape.
fn member(class: &str, setup: Option<&str>) -> Member {
    let raw = setup.map(|s| s.lines().map(trim).filter(|l| !l.is_empty()).collect::<Vec<_>>().join("\n")).unwrap_or_default();
    let parts: Vec<String> = raw.lines().flat_map(|l| l.split('|')).map(|p| trim(p).to_string()).collect();
    let mut m = Member { class: one_line(Some(class)), raw: raw.clone(), ..Default::default() };
    if parts.len() == 4 {
        m.weapon = parts[0].clone(); m.class_enh = parts[1].clone(); m.helm = parts[2].clone(); m.cape = parts[3].clone();
    }
    m
}

fn read_block(g: &Grid, tab: &str, title_row: u32, mech_row: u32, end: u32) -> BossGuide {
    let title = g.get(title_row, 0).map(name_line).unwrap_or_default();
    let mut b = BossGuide { tab: tab.to_string(), name: title, layout: "standard".into(), ..Default::default() };
    b.requirement = g.owned(title_row, 2);
    let rec = g.cells.iter()
        .find(|((r, _), v)| (title_row..mech_row).contains(r) && v.eq_ignore_ascii_case("Recommended Group"))
        .map(|(k, _)| *k);
    let top_end = rec.map(|(r, _)| r).unwrap_or(mech_row);

    b.tags = g.col(3, title_row + 2..top_end).map(|(_, v)| one_line(Some(v))).collect();

    // The group column: a "Best Group" (or "Core") header, members every few rows,
    // each member's enhancements two rows below them in the column to the left.
    if let Some(gc) = g.row(title_row).find(|(c, v)| *c >= 4 && !v.eq_ignore_ascii_case("Rating")).map(|(c, _)| c) {
        if gc < 8 {
            b.group_label = g.owned(title_row, gc);
            b.best_group = g.col(gc, title_row + 2..top_end).map(|(r, v)| member(v, g.get(r + 2, gc - 1))).collect();
        }
    }
    if let Some((rr, rc)) = rec {
        b.recommended = g.cells.iter()
            .filter(|((r, c), _)| (rr + 1..mech_row).contains(r) && (*c == rc || *c == rc + 2))
            .map(|(_, v)| one_line(Some(v))).collect();
    }

    // Rating columns: a role header with "Rating" to its right, then a class and its
    // stars every two rows until the next header or a gap.
    let headers: Vec<(u32, u32)> = g.cells.iter()
        .filter(|((r, c), _)| (title_row..end).contains(r) && g.get(*r, c + 1).is_some_and(|v| v.eq_ignore_ascii_case("Rating")))
        .map(|(k, _)| *k).collect();
    for &(hr, hc) in &headers {
        let mut classes = Vec::new();
        let mut r = hr + 2;
        while r < end && !headers.contains(&(r, hc)) {
            match (g.get(r, hc), g.get(r, hc + 1).and_then(stars)) {
                (Some(name), Some(s)) => classes.push(Stat { name: one_line(Some(name)), stars: s }),
                (Some(name), None) => classes.push(Stat { name: one_line(Some(name)), stars: 0 }),
                (None, _) if g.get(r + 2, hc).is_none() => break,
                _ => {}
            }
            r += 2;
        }
        if let Some(role) = g.get(hr, hc) { b.ratings.push(RoleRatings { role: one_line(Some(role)), classes }); }
    }
    b.mechanics = g.owned(mech_row + 2, 0);
    if b.best_group.is_empty() { b.warnings.push("No group found.".into()); }
    if b.ratings.is_empty() { b.warnings.push("No class ratings found.".into()); }
    b
}

/// A boss tab: one or more stacked bosses, each ending in a "Mechanics" section.
pub fn read_boss_tab(tab: &str, g: &Grid) -> Vec<BossGuide> {
    let tab = tab.trim();
    let mechs: Vec<u32> = g.col(0, 0..u32::MAX).filter(|(_, v)| v.eq_ignore_ascii_case("Mechanics")).map(|(r, _)| r).collect();
    let titles: Vec<u32> = mechs.iter().map(|&m| {
        // The title sits 28 rows above "Mechanics" in the template; allow a little drift.
        (m.saturating_sub(32)..m.saturating_sub(20)).rev().find(|&r| g.get(r, 0).is_some_and(|v| v.parse::<f64>().is_err()))
            .unwrap_or(m.saturating_sub(28))
    }).collect();
    let mut out: Vec<BossGuide> = Vec::new();
    for (i, (&t, &m)) in titles.iter().zip(&mechs).enumerate() {
        let end = titles.get(i + 1).copied().unwrap_or(g.last_row() + 1);
        out.push(read_block(g, tab, t, m, end));
    }
    if out.is_empty() {
        return vec![BossGuide {
            key: key(tab), tab: tab.into(), name: tab.into(), layout: "text".into(),
            text: Some(g.text(0..u32::MAX)),
            warnings: vec!["This tab has its own layout; showing it as text.".into()],
            ..Default::default()
        }];
    }
    if out.len() == 1 {
        let b = &mut out[0];
        if !b.name.is_empty() && !b.name.eq_ignore_ascii_case(tab) { b.sub = Some(std::mem::take(&mut b.name)); }
        b.name = tab.into();
        b.key = key(tab);
    } else {
        for b in &mut out {
            b.sub = Some(tab.into());
            b.key = format!("{}-{}", key(tab), key(&b.name));
        }
    }
    out
}

// ---------------------------------------------------------------- whole workbooks

/// Tabs that are about the guide itself, not one class or boss.
const CLASS_SKIP: [&str; 8] = ["INTRO", "Progression Checklist", "Assets", "Chrono Index", "Attributes", "Enhancements", "Farming Tierlists", "Template"];
const BOSS_SKIP: [&str; 4] = ["Intro", "Sheet27", "Template", "Assets"];

pub struct Read { pub classes: Vec<ClassGuide>, pub bosses: Vec<BossGuide>, pub build: super::builds::BuildGuide, pub skipped: Vec<String> }

/// `tabs` in workbook order. Tabs before and including "Template" are the guide's own pages.
pub fn read_guides(class_tabs: Vec<(String, Grid)>, boss_tabs: Vec<(String, Grid)>) -> Read {
    let build = super::builds::read_build_guide(&class_tabs);
    let mut r = Read { classes: Vec::new(), bosses: Vec::new(), build, skipped: Vec::new() };
    let skip = |list: &[&str], name: &str| list.iter().any(|s| s.eq_ignore_ascii_case(name.trim()));
    for (name, g) in class_tabs {
        if skip(&CLASS_SKIP, &name) || g.cells.is_empty() { r.skipped.push(name); continue; }
        let c = read_class(&name, &g);
        if !c.key.is_empty() && !r.classes.iter().any(|x| x.key == c.key) { r.classes.push(c); }
    }
    for (name, g) in boss_tabs {
        if skip(&BOSS_SKIP, &name) || g.cells.is_empty() { r.skipped.push(name); continue; }
        for b in read_boss_tab(&name, &g) {
            if !r.bosses.iter().any(|x| x.key == b.key) { r.bosses.push(b); }
        }
    }
    r
}

/// Load every tab of an .xlsx file into grids, in workbook order.
pub fn load_xlsx(path: &std::path::Path) -> Result<Vec<(String, Grid)>, String> {
    use calamine::{open_workbook, Data, Reader, Xlsx};
    let mut wb: Xlsx<_> = open_workbook(path).map_err(|e| format!("Couldn't open the spreadsheet: {e}"))?;
    let mut out = Vec::new();
    for name in wb.sheet_names().to_vec() {
        let Ok(range) = wb.worksheet_range(&name) else { continue };
        let (r0, c0) = range.start().unwrap_or((0, 0));
        let mut g = Grid::default();
        for (r, c, v) in range.cells() {
            let text = match v {
                Data::Empty => continue,
                Data::String(s) => s.clone(),
                Data::Float(f) if f.fract() == 0.0 && f.abs() < 1e15 => format!("{}", *f as i64),
                other => other.to_string(),
            };
            g.set(r as u32 + r0, c as u32 + c0, &text);
        }
        out.push((name, g));
    }
    Ok(out)
}

/// A title written over two lines ("Chrono\nCommandant") as one name.
fn name_line(s: &str) -> String { s.lines().map(trim).filter(|l| !l.is_empty()).collect::<Vec<_>>().join(" ") }
