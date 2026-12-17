use rusqlite::{params, Connection};

use super::builds::{self, GearRef};
use super::guides::Grid;
use super::import;

/// Columns A to T, as the guide's blocks use them ("" is an empty cell).
fn row(cells: &[(u32, &str)]) -> Vec<String> {
    let mut v = vec![String::new(); 24];
    for (c, s) in cells { v[*c as usize] = s.to_string(); }
    v
}

fn grid(rows: &[(u32, Vec<String>)]) -> Grid {
    let mut g = Grid::default();
    for (r, cells) in rows { for (c, v) in cells.iter().enumerate() { g.set(*r, c as u32, v); } }
    g
}

/// The Enhancements tab's shape: a heading, names with a trait beside them, notes
/// two rows down one column left, and a section at the end that lists no enhancement.
fn enhancements_tab() -> Grid {
    grid(&[
        (0, row(&[(0, "Awe Enhancements")])),
        (3, row(&[(1, " Awe Blast"), (2, " 30% Chance on Attack"), (6, " Health Vamp"), (7, " 50% Chance on Attack")])),
        (5, row(&[(0, "\n - Reduces the target's crit chance by 15%\n\n - Deals 100% Damage"), (5, "\n - Heals based on Attack Power")])),
        (41, row(&[(0, "Forge Helms")])),
        (44, row(&[(1, " Forge"), (2, " No trait"), (11, " Examen"), (12, " -33% mana cost")])),
        (46, row(&[(0, "\n - Has no downsides"), (10, "\n - Reduces HP\n - Usable by \"Caster\" classes")])),
        (82, row(&[(0, "Forge Capes")])),
        (85, row(&[(11, " Vainglory"), (12, " +15% damage boost\n -50% healing received")])),
        (123, row(&[(0, "Forge Weapons")])),
        (126, row(&[(6, " Ravenous"), (7, "  - Activates on [3]\n  - No cooldown")])),
        (183, row(&[(0, "Acheron Users"), (3, "Usage"), (4, "Enhancements")])),
        (185, row(&[(0, "ArchMage"), (3, "Permanently active"), (4, "Lucky / Wizard - Pneuma - Absolution")])),
    ])
}

#[test]
fn enhancements_are_read_by_section_with_their_slot() {
    let e = builds::read_enhancements(&enhancements_tab());
    let names: Vec<(&str, &str)> = e.iter().map(|x| (x.slot.as_str(), x.name.as_str())).collect();
    assert_eq!(names, [("Weapon", "Awe Blast"), ("Weapon", "Health Vamp"), ("Helm", "Forge"), ("Helm", "Examen"), ("Cape", "Vainglory"), ("Weapon", "Ravenous")]);
    let examen = &e[3];
    assert_eq!(examen.group, "Forge Helms");
    assert_eq!(examen.summary, "-33% mana cost");
    assert_eq!(examen.notes, ["Reduces HP", "Usable by \"Caster\" classes"]);
    assert_eq!(e[4].summary, "+15% damage boost, -50% healing received");
    assert_eq!(e[5].summary, "Activates on [3], No cooldown");
    assert_eq!(e[0].notes, ["Reduces the target's crit chance by 15%", "Deals 100% Damage"]);
}

#[test]
fn a_tab_with_no_enhancement_blocks_gives_nothing() {
    let g = grid(&[(0, row(&[(0, "Something else")])), (2, row(&[(0, "Some text")]))]);
    assert!(builds::read_enhancements(&g).is_empty());
}

/// The checklist's shape: a legend, the column header row, then bands with entries and marks.
fn progression_tab() -> Grid {
    grid(&[
        (8, row(&[(0, "Member Required"), (15, "Requirement"), (18, "!")])),
        (12, row(&[(0, "Classes"), (5, "Seasonal Classes"), (10, "Enhancements / Consumables"), (15, "Items"), (20, "Seasonal Items")])),
        (14, row(&[(0, "Level 1~20"), (5, "Level 1~20"), (10, "Level 1~20"), (15, "Level 1~20"), (20, "Level 1~20")])),
        (16, row(&[(0, "Dragonslayer"), (3, "⬆")])),
        (18, row(&[(0, "Ninja"), (3, "-"), (10, "Awe Enhancements"), (13, "!"), (15, "Blade of Awe"), (18, "!")])),
        (30, row(&[(0, "Level 30~60"), (5, "Level 30~60"), (10, "Level 30~60"), (15, "Level 30~60"), (20, "Level 30~60")])),
        (32, row(&[(0, "Legendary\nElemental Warrior"), (4, "⬆"), (10, "Forge Helm"), (14, "!")])),
        (34, row(&[(15, "Head of the Legion Beast\n(not worth it)"), (17, "⬇"), (20, "Star Light\nof Destiny")])),
    ])
}

#[test]
fn the_progression_checklist_reads_band_by_band_then_column_by_column() {
    let p = builds::read_progression(&progression_tab());
    let got: Vec<(&str, &str, &str, &str)> = p.iter().map(|s| (s.band.as_str(), s.column.as_str(), s.name.as_str(), s.mark.as_str())).collect();
    assert_eq!(got, [
        ("Level 1~20", "Classes", "Dragonslayer", "recommended"),
        ("Level 1~20", "Classes", "Ninja", "optional"),
        ("Level 1~20", "Enhancements / Consumables", "Awe Enhancements", "required"),
        ("Level 1~20", "Items", "Blade of Awe", "required"),
        ("Level 30~60", "Classes", "Legendary Elemental Warrior", "recommended"),
        ("Level 30~60", "Enhancements / Consumables", "Forge Helm", "required"),
        ("Level 30~60", "Items", "Head of the Legion Beast", "skip"),
        ("Level 30~60", "Seasonal Items", "Star Light of Destiny", ""),
    ]);
}

#[test]
fn a_checklist_without_its_header_row_gives_nothing() {
    let g = grid(&[(0, row(&[(0, "Level 1~20")])), (2, row(&[(0, "Dragonslayer"), (3, "⬆")]))]);
    assert!(builds::read_progression(&g).is_empty());
}

#[test]
fn both_tabs_are_found_by_name() {
    let tabs = vec![("Enhancements".to_string(), enhancements_tab()), (" Progression Checklist ".to_string(), progression_tab())];
    let b = builds::read_build_guide(&tabs);
    assert_eq!(b.enhancements.len(), 6);
    assert_eq!(b.progression.len(), 8);
}

fn weapons_db() -> Connection {
    let c = Connection::open_in_memory().unwrap();
    c.execute_batch(import::SCHEMA).unwrap();
    let add = |id: i64, name: &str, cat: &str, pct: Option<i64>, vs: Option<&str>| {
        c.execute("INSERT INTO items(id, name, slug, category, dmg_min, dmg_max, bonus_pct, bonus_vs) VALUES (?1,?2,?3,?4,27,33,?5,?6)",
            params![id, name, name.to_lowercase().replace(' ', "-"), cat, pct, vs]).unwrap();
    };
    add(1, "Necrotic Sword of Doom (Sword)", "swords", Some(51), Some("All"));
    add(2, "Necrotic Sword of Doom (IoDA)", "swords", Some(51), Some("All"));
    add(3, "Blinding Light of Destiny (Axe)", "axes", Some(75), Some("Undead"));
    add(4, "Hollowborn Reaper's Kamas", "daggers", None, None);
    add(5, "Beleen's DragonBlade", "swords", Some(75), Some("Dragon"));
    add(6, "Default Sword", "swords", Some(10), Some("All"));
    add(7, "Necrotic Sword of Doom Helm", "helmets-hoods", None, None);
    c
}

#[test]
fn owned_weapons_are_matched_by_name_and_ranked_all_monsters_first() {
    let c = weapons_db();
    let gear = [
        GearRef { name: "Default Sword", kind: "Sword", bank: false },
        GearRef { name: "Blinding Light of Destiny", kind: "Axe", bank: true },
        GearRef { name: "necrotic sword of doom", kind: "Sword", bank: true },
        GearRef { name: "Hollowborn Reaper's Kamas", kind: "Dagger", bank: false },
        GearRef { name: "Beleen's DragonBlade", kind: "Sword", bank: false },
        GearRef { name: "Necrotic Sword of Doom Helm", kind: "Helm", bank: false },
        GearRef { name: "Not In The Wiki", kind: "Sword", bank: false },
    ];
    let w = builds::owned_weapons(&c, &gear).unwrap();
    let got: Vec<(&str, Option<i64>, Option<&str>)> = w.iter().map(|x| (x.name.as_str(), x.bonus_pct, x.bonus_vs.as_deref())).collect();
    assert_eq!(got, [
        ("necrotic sword of doom", Some(51), Some("All")),
        ("Default Sword", Some(10), Some("All")),
        ("Beleen's DragonBlade", Some(75), Some("Dragon")),
        ("Blinding Light of Destiny", Some(75), Some("Undead")),
        ("Hollowborn Reaper's Kamas", None, None),
    ]);
    assert!(w[0].bank);
    assert_eq!(w[0].damage.as_deref(), Some("27-33"));
    assert_eq!(w[0].item_id, Some(1), "the plain sword, not the IoDA copy, when both have the same bonus");
}

#[test]
fn a_name_with_like_wildcards_matches_only_itself() {
    let c = weapons_db();
    let w = builds::owned_weapons(&c, &[GearRef { name: "Necrotic%", kind: "Sword", bank: false }, GearRef { name: "_efault Sword", kind: "Sword", bank: false }]).unwrap();
    assert!(w.is_empty());
}

/// Against the real guide: `CLASSES_XLSX=<path to classes.xlsx> cargo test --lib real_build_guide -- --ignored --nocapture`
#[test]
#[ignore]
fn real_build_guide() {
    let tabs = super::guides::load_xlsx(std::path::Path::new(&std::env::var("CLASSES_XLSX").unwrap())).unwrap();
    let b = builds::read_build_guide(&tabs);
    for e in &b.enhancements { println!("{:<18} {:<7} {:<16} {} | {}", e.group, e.slot, e.name, e.summary, e.notes.join("; ")); }
    for s in &b.progression { println!("{:<14} {:<28} {:<40} {}", s.band, s.column, s.name, s.mark); }
    assert!(b.enhancements.len() >= 20);
    assert!(b.progression.len() >= 80);
}

/// Against the real item data: `DATA_DB=<path to data.db> cargo test --lib real_weapons -- --ignored --nocapture`
#[test]
#[ignore]
fn real_weapons() {
    let c = Connection::open(std::env::var("DATA_DB").unwrap()).unwrap();
    let names = ["Necrotic Sword of Doom", "Blinding Light of Destiny", "Hollowborn Reaper's Kamas", "Default Sword", "Beleen's DragonBlade",
        "Dual Necrotic Swords of Doom", "Burning Blade of Abezeth", "Blade of Awe", "Hollowborn Reaper's Hood", "Void Aura"];
    let gear: Vec<GearRef> = names.iter().map(|n| GearRef { name: n, kind: if n.contains("Hood") { "Helm" } else if n.contains("Aura") { "Item" } else { "Sword" }, bank: false }).collect();
    let t = std::time::Instant::now();
    let w = builds::owned_weapons(&c, &gear).unwrap();
    println!("{} weapons in {:?}", w.len(), t.elapsed());
    for x in &w { println!("  {:<34} {:?} {:?} {:?} id {:?}", x.name, x.bonus_pct, x.bonus_vs, x.damage, x.item_id); }
    assert_eq!(w[0].bonus_vs.as_deref(), Some("All"));
}
