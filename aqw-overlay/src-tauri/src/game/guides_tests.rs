//! Guide reading against small made-up tabs laid out like the real ones, plus an
//! opt-in run over the real spreadsheets.

use super::guides::{self, key, read_boss_tab, read_class, Grid};

const S5: &str = "★★★★★";
const S3: &str = "★★★☆☆";

/// A full-layout class tab: slot header on row 2, Ultra Bosses on row 57.
fn full_tab() -> Grid {
    let mut g = Grid::default();
    let mut put = |a1: &str, v: &str| {
        let col = a1.bytes().next().unwrap() - b'A';
        let row: u32 = a1[1..].parse().unwrap();
        g.set(row - 1, col as u32, v);
    };
    put("A2", "Test Invoker");
    for (c, v) in [("E2", " Class"), ("H2", " Weapon"), ("K2", " Helm"), ("N2", " Cape"), ("Q2", " Consumable")] { put(c, v); }
    put("A4", "A short blurb");
    put("E5", " Lucky"); put("D7", "- High Crit Damage\n- Best in groups");
    put("H5", " Lucky Mana Vamp"); put("H10", " Lucky Awe Blast"); put("G12", "- Debuffs enemies");
    put("A17", "Offensive Caster"); put("A19", "DPS"); put("B19", "Farmer");
    put("A22", "\u{FFA0}Difficulty"); put("B22", S3);
    put("A24", "\u{FFA0}Solo"); put("B24", S5);
    put("E32", "Skill 1\n(Basic Attack)"); put("H32", "Skill 2");
    put("E34", "Hybrid"); put("E36", "Physical Damage"); put("E38", "1.2"); put("E40", "2.2 seconds");
    put("A44", "How to use the class"); put("A46", "Use [2] to start.\n\nThen spam [3].");
    put("M44", "Considerations"); put("M46", "Great for F2P.");
    put("A57", "Ultra Bosses"); put("A59", "DPS");
    put("E57", " Forgeless"); put("H57", " Full DPS");
    put("E59", " Lucky"); put("E64", " Lucky Awe Blast"); put("E69", " Lucky"); put("E74", " Lucky");
    put("H59", " Lucky"); put("H64", " Ravenous"); put("H69", " Examen"); put("H74", " Vainglory");
    put("G66", "- Damage on missing HP");
    put("H80", " Potions"); put("G82", " - Fate Tonic\n - Battle Elixir");
    put("A61", "Exaltia"); put("B61", S5);
    put("A63", "Gramiel"); put("B63", S3);
    put("A65", "Temple"); put("B65", S5);
    g
}

#[test]
fn full_class_layout_reads_setups_skills_and_boss_ratings() {
    let c = read_class("Test Invoker", &full_tab());
    assert_eq!(c.layout, "full", "{:?}", c.warnings);
    assert_eq!(c.key, "testinvoker");
    assert_eq!(c.blurb.as_deref(), Some("A short blurb"));
    assert_eq!(c.role.as_deref(), Some("Offensive Caster"));
    assert_eq!(c.tags, ["DPS", "Farmer"]);
    assert_eq!(c.ratings.iter().map(|r| (r.name.as_str(), r.stars)).collect::<Vec<_>>(), [("Difficulty", 3), ("Solo", 5)]);

    assert_eq!(c.setups.len(), 2);
    let fd = &c.setups[1];
    assert_eq!((fd.name.as_str(), fd.class.as_str(), fd.weapon.as_str(), fd.helm.as_str(), fd.cape.as_str()), ("Full DPS", "Lucky", "Ravenous", "Examen", "Vainglory"));
    assert_eq!(fd.potions, ["Fate Tonic", "Battle Elixir"]);
    assert_eq!(fd.notes[1], "Damage on missing HP");

    let weapon = c.options.iter().find(|o| o.slot == "Weapon").unwrap();
    assert_eq!(weapon.picks.iter().map(|p| p.name.as_str()).collect::<Vec<_>>(), ["Lucky Mana Vamp", "Lucky Awe Blast"]);
    assert_eq!(weapon.picks[1].notes, ["Debuffs enemies"]);
    assert_eq!(c.options[0].picks[0].notes, ["High Crit Damage", "Best in groups"]);

    assert_eq!(c.skills[0].name, "Skill 1");
    assert_eq!((c.skills[0].power.as_str(), c.skills[0].cooldown.as_str()), ("1.2", "2.2 seconds"));
    assert_eq!(c.how_to.as_deref(), Some("Use [2] to start.\n\nThen spam [3]."));
    assert_eq!(c.considerations.as_deref(), Some("Great for F2P."));
    assert_eq!(c.ultra_role.as_deref(), Some("DPS"));
    assert_eq!(c.boss_ratings.iter().map(|r| (r.name.as_str(), r.stars)).collect::<Vec<_>>(), [("Exaltia", 5), ("Gramiel", 3), ("Temple", 5)]);
}

#[test]
fn compact_class_layout_reads_builds_potions_and_tips() {
    let g = Grid::from_rows(&[
        (1, &["Legion Test", "", "", "", "", "Basic", "", "Farming", "", "", "", "", "", "Tips"]),
        (3, &["Can farm quite well*", "", "", "", "", "", "", "", "", "", "", "", "", "- Spam everything\n- Use [2] to decay"]),
        (4, &["", "", "", "", "", "", " Wizard", "", " Lucky"]),
        (5, &["", "", "", " Fate Tonic"]),
        (6, &["", "", "", "", "", " - Tankier\n - High base damage"]),
        (8, &["", "", "", " Battle Elixir (dps)\n\n Keen Elixir (farming)"]),
        (10, &["", "", "", "", "", "", " Wizard Spiral Carve", "", " Valiance"]),
        (15, &["*Bad at farming without Acheron"]),
        (16, &["Support / Farming", "", "", "", "", "", " Wizard", "", " Pneuma"]),
        (18, &["Difficulty", S3]),
        (20, &["Solo", S5]),
        (22, &["Farming", S3, "", "", "", "", " Wizard", "", " Lament\n\n Vainglory (potions)"]),
    ]);
    let c = read_class("Legion Test", &g);
    assert_eq!(c.layout, "compact", "{:?}", c.warnings);
    assert_eq!(c.role.as_deref(), Some("Support / Farming"));
    assert_eq!(c.footnote.as_deref(), Some("*Bad at farming without Acheron"));
    assert_eq!(c.tips.as_deref(), Some("- Spam everything\n- Use [2] to decay"));
    assert_eq!(c.ratings.len(), 3);
    assert_eq!(c.setups.len(), 2);
    let f = &c.setups[1];
    assert_eq!((f.name.as_str(), f.class.as_str(), f.weapon.as_str(), f.helm.as_str(), f.cape.as_str()), ("Farming", "Lucky", "Valiance", "Pneuma", "Lament / Vainglory (potions)"));
    assert_eq!(c.setups[0].potions, ["Fate Tonic", "Battle Elixir (dps)", "Keen Elixir (farming)"]);
    assert_eq!(c.setups[0].notes[0], "Tankier, High base damage");
}

#[test]
fn a_class_tab_with_an_unknown_layout_is_kept_as_text() {
    let g = Grid::from_rows(&[(1, &["Odd Class"]), (5, &["Just some notes", "and more"])]);
    let c = read_class("Odd Class", &g);
    assert_eq!(c.layout, "text");
    assert!(c.text.as_deref().unwrap().contains("Just some notes"));
    assert!(!c.warnings.is_empty());
}

/// A boss block like the real tabs: title row, group column, rating columns, mechanics.
fn boss_rows(g: &mut Grid, top: u32, title: &str) {
    let mut put = |r: u32, col: u32, v: &str| g.set(top + r - 2, col, v);
    put(2, 0, title); put(2, 2, "✔ Forge Helm"); put(2, 6, " Best Group");
    put(2, 9, " Support"); put(2, 10, " Rating"); put(2, 13, " Healer"); put(2, 14, " Rating");
    put(4, 6, "Lord of Order"); put(6, 5, " Lucky Aweblast | Lucky\n Base Forge | Penitence");
    put(8, 6, "Legion Revenant"); put(10, 5, " Arcana Concerto | Wizard\n Wizard | Lament");
    put(5, 3, " Looped Taunts"); put(8, 3, " Summons");
    put(4, 9, "Legion Revenant"); put(4, 10, S5); put(6, 9, "ArchFiend"); put(6, 10, S3);
    put(4, 13, "Lord of Order"); put(4, 14, S5);
    put(18, 1, " Recommended Group"); put(20, 1, "Lord of Order"); put(20, 3, "Legion Revenant"); put(22, 1, "StoneCrusher"); put(22, 3, "DPS / Support");
    put(20, 9, " Chrono DPS"); put(20, 10, " Rating"); put(22, 9, "Chrono ShadowHunter"); put(22, 10, S3);
    put(30, 0, "Mechanics"); put(32, 0, " CRYSTALS:\n\n Kill both within 5 seconds.");
}

#[test]
fn a_single_boss_tab_reads_group_ratings_and_mechanics() {
    let mut g = Grid::default();
    boss_rows(&mut g, 1, "The Graceful");
    let b = read_boss_tab("Gramiel", &g);
    assert_eq!(b.len(), 1);
    let b = &b[0];
    assert_eq!((b.key.as_str(), b.name.as_str(), b.sub.as_deref()), ("gramiel", "Gramiel", Some("The Graceful")));
    assert_eq!(b.requirement.as_deref(), Some("✔ Forge Helm"));
    assert_eq!(b.tags, ["Looped Taunts", "Summons"]);
    assert_eq!(b.group_label.as_deref(), Some("Best Group"));
    assert_eq!(b.best_group.len(), 2);
    let lo = &b.best_group[0];
    assert_eq!((lo.class.as_str(), lo.weapon.as_str(), lo.class_enh.as_str(), lo.helm.as_str(), lo.cape.as_str()), ("Lord of Order", "Lucky Aweblast", "Lucky", "Base Forge", "Penitence"));
    assert_eq!(b.recommended, ["Lord of Order", "Legion Revenant", "StoneCrusher", "DPS / Support"]);
    let roles: Vec<_> = b.ratings.iter().map(|r| (r.role.as_str(), r.classes.len())).collect();
    assert_eq!(roles, [("Support", 2), ("Healer", 1), ("Chrono DPS", 1)]);
    assert_eq!(b.ratings[0].classes[1].stars, 3);
    assert_eq!(b.mechanics.as_deref(), Some("CRYSTALS:\n\nKill both within 5 seconds."));
}

#[test]
fn a_tab_with_stacked_bosses_gives_one_guide_each() {
    let mut g = Grid::default();
    boss_rows(&mut g, 1, "Void Flibbi");
    boss_rows(&mut g, 70, "Void Nightbane");
    let b = read_boss_tab("Void Bosses", &g);
    assert_eq!(b.iter().map(|b| (b.key.as_str(), b.name.as_str())).collect::<Vec<_>>(), [("voidbosses-voidflibbi", "Void Flibbi"), ("voidbosses-voidnightbane", "Void Nightbane")]);
    assert_eq!(b[1].best_group.len(), 2);
    assert_eq!(b[1].ratings[0].classes.len(), 2, "ratings stop at the next boss");
}

#[test]
fn an_arena_tab_without_mechanics_is_kept_as_text() {
    let g = Grid::from_rows(&[(1, &["Celestial Arena", "", "Solo Bossrush"]), (16, &["46032"])]);
    let b = read_boss_tab("Celestial Arena", &g);
    assert_eq!((b.len(), b[0].layout.as_str()), (1, "text"));
    assert!(b[0].text.as_deref().unwrap().contains("Solo Bossrush"));
}

#[test]
fn class_names_meet_across_spellings() {
    assert_eq!(key("Void HighLord"), key("VoidHighlord"));
    assert_eq!(key("King's Echo"), key("Kings Echo"));
}

/// GUIDES=<folder with classes.xlsx and bosses.xlsx> cargo test -- --ignored --nocapture guides
#[test]
#[ignore]
fn reads_the_real_guides() {
    let dir = std::path::PathBuf::from(std::env::var("GUIDES").expect("set GUIDES"));
    let t = std::time::Instant::now();
    let read = guides::read_guides(guides::load_xlsx(&dir.join("classes.xlsx")).unwrap(), guides::load_xlsx(&dir.join("bosses.xlsx")).unwrap());
    println!("read in {:?}: {} classes, {} bosses, skipped {:?}", t.elapsed(), read.classes.len(), read.bosses.len(), read.skipped);
    let by = |l: &str| read.classes.iter().filter(|c| c.layout == l).count();
    println!("classes: full {}, compact {}, text {}", by("full"), by("compact"), by("text"));
    for c in read.classes.iter().filter(|c| !c.warnings.is_empty()) { println!("  class {}: {:?}", c.name, c.warnings); }
    for b in &read.bosses {
        println!("  boss {:<16} {:<24} group {} ratings {:?} mech {} {:?}", b.name, b.sub.as_deref().unwrap_or(""), b.best_group.len(),
            b.ratings.iter().map(|r| r.classes.len()).collect::<Vec<_>>(), b.mechanics.as_ref().map_or(0, |m| m.len()), b.warnings);
    }
    let ai = read.classes.iter().find(|c| c.key == "arcanainvoker").unwrap();
    println!("{}", serde_json::to_string_pretty(&ai.setups).unwrap());
    let gr = read.bosses.iter().find(|b| b.key == "gramiel").unwrap();
    println!("{}", serde_json::to_string_pretty(&gr.best_group).unwrap());
    std::fs::write(dir.join("read.json"), serde_json::to_string_pretty(&serde_json::json!({"classes": read.classes, "bosses": read.bosses})).unwrap()).unwrap();
    assert!(read.classes.len() >= 80 && read.bosses.len() >= 20);
    assert_eq!(gr.best_group[0].class, "Lord of Order");
}
