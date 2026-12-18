//! Ways to get an item and its materials, against the small fixture dataset.

use rusqlite::Connection;

use super::items::{self, Source};
use super::tests::db;

fn id(c: &Connection, slug: &str) -> i64 {
    c.query_row("SELECT id FROM items WHERE slug = ?1", [slug], |r| r.get(0)).unwrap()
}

fn brief(s: &[Source]) -> Vec<(String, String, String)> {
    s.iter().map(|s| (s.kind.to_string(), s.name.clone(), s.join.clone().unwrap_or_default())).collect()
}

#[test]
fn quest_rewards_come_with_their_map_and_what_to_collect() {
    let c = db();
    let s = items::sources(&c, id(&c, "/void-aura")).unwrap();
    assert_eq!(brief(&s), [
        ("quest".into(), "The Encroaching Shadows (Daily)".into(), "/join shadowfall".into()),
        ("quest".into(), "Retrieve Void Auras".into(), "/join shadowfall".into()),
    ]);
    assert_eq!(s[0].qty, 50);
    let need = &s[1].needs[0];
    assert_eq!((need.name.as_str(), need.qty, need.dropped_by.as_slice()), ("Carnax Essence", 20, &["Carnax".to_string()][..]));
}

#[test]
fn drops_list_every_map_the_monster_is_in() {
    let c = db();
    let s = items::sources(&c, id(&c, "/sketchy-helm")).unwrap();
    assert_eq!(brief(&s), [("drop".into(), "Sketchy Dragon".into(), "/join sketchy".into())]);
    assert_eq!(s[0].map.as_deref(), Some("Sketchy Lair"));
}

#[test]
fn merges_name_the_shop_its_map_and_the_ingredients() {
    let c = db();
    let s = items::sources(&c, id(&c, "/necrotic-blade-of-doom")).unwrap();
    assert_eq!(brief(&s), [("merge".into(), "Necrotic Sword of Doom (Shop)".into(), "/join shadowfall".into())]);
    assert_eq!(s[0].needs.iter().map(|n| (n.name.as_str(), n.qty, n.item_id.is_some())).collect::<Vec<_>>(),
        [("Necrotic Sword of Doom (Sword)", 1, true), ("Void Aura", 750, true)]);

    // A shop the dataset has no list for still comes from the item's own price.
    let s = items::sources(&c, id(&c, "/necrotic-sword-of-doom-sword")).unwrap();
    assert_eq!((s[0].kind, s[0].name.as_str(), s[0].join.as_deref()), ("merge", "Yulgar's Dual Wield Drop Off", None));
    assert_eq!(s[0].needs.len(), 3);
}

#[test]
fn a_shop_item_with_no_known_place_says_so() {
    let c = db();
    let s = items::sources(&c, id(&c, "/gold-thing")).unwrap();
    assert_eq!(brief(&s), [("shop".into(), "Sold for gold".into(), String::new())]);
}

const WIKI: &str = r##"<p><strong>Locations:</strong></p>
<ul><li><a href="#wiki:/nsod-shop">Necrotic Sword of Doom (Shop)</a> - <a href="#wiki:/shadowfall">Shadowfall</a></li>
<li><a href="#wiki:/sketchy-lair">Sketchy Lair</a></li></ul>
<p><strong>Price:</strong> N/A</p>
<ul><li>Dropped by <a href="#wiki:/carnax">Carnax (Monster)</a></li>
<li>Reward from the '<a href="#wiki:/braeus-quests">Retrieve Void Auras</a>' quest</li></ul>
<p><strong>Sellback:</strong> 0 Gold</p>"##;

#[test]
fn the_wiki_page_adds_places_the_dataset_lacks() {
    let c = db();
    let w = items::wiki_sources(&c, WIKI).unwrap();
    assert_eq!(brief(&w), [
        ("map".into(), "Necrotic Sword of Doom (Shop)".into(), "/join shadowfall".into()),
        ("map".into(), "Sketchy Lair".into(), "/join sketchy".into()),
        ("drop".into(), "Carnax".into(), "/join sketchy".into()),
        ("quest".into(), "Retrieve Void Auras".into(), "/join shadowfall".into()),
    ]);
    assert!(w.iter().all(|s| s.from_wiki));

    // A generic "sold for gold" gives way to the real places; known quests aren't repeated.
    let gold = items::sources(&c, id(&c, "/gold-thing")).unwrap();
    assert_eq!(items::combine(gold, w.clone()).len(), 2, "map rows that a drop or quest already covers are left out");
    let aura = items::sources(&c, id(&c, "/void-aura")).unwrap();
    let both = items::combine(aura, w);
    assert_eq!(both.iter().filter(|s| s.name == "Retrieve Void Auras").count(), 1);
    assert_eq!(both.len(), 2 + 1);
}

#[test]
fn the_materials_tree_multiplies_totals_down_each_level() {
    let c = db();
    let t = items::tree(&c, id(&c, "/necrotic-blade-of-doom")).unwrap().unwrap();
    assert_eq!(t.how.as_deref(), Some("Merge at Necrotic Sword of Doom (Shop)"));
    assert_eq!(t.join.as_deref(), Some("/join shadowfall"));
    let names: Vec<_> = t.children.iter().map(|n| (n.name.as_str(), n.qty, n.children.len())).collect();
    assert_eq!(names, [("Necrotic Sword of Doom (Sword)", 1, 3), ("Void Aura", 750, 0)]);
    assert_eq!(t.children[0].children[1].qty, 800);
    assert_eq!(t.children[1].how.as_deref(), Some("The Encroaching Shadows (Daily)"));

    let leaves = items::leaves(&t);
    let aura = leaves.iter().find(|l| l.name == "Void Aura").unwrap();
    assert_eq!(aura.qty, 1550, "750 for the blade plus 800 for the sword");
    assert_eq!(leaves.len(), 3);
}

/// Against the real database: `DATA_DB=<path to data.db> cargo test --lib real_items -- --ignored --nocapture`
#[test]
#[ignore]
fn real_items() {
    let c = Connection::open(std::env::var("DATA_DB").unwrap()).unwrap();
    let t0 = std::time::Instant::now();
    for slug in ["/void-aura", "/kraken-doubloon", "/necrotic-sword-of-doom-sword", "/sketchy-helm", "/blinding-light-of-destiny", "/legion-token", "/arcana-invoker"] {
        let Ok(id) = c.query_row("SELECT id FROM items WHERE slug = ?1", [slug], |r| r.get::<_, i64>(0)) else { println!("{slug}: not found"); continue };
        let s = items::sources(&c, id).unwrap();
        println!("\n== {slug}: {} sources", s.len());
        for x in s.iter().take(8) {
            println!("  {} {} | map {:?} | {:?} | x{}{}{} | needs {}", x.kind, x.name, x.map, x.join, x.qty, if x.daily { " daily" } else { "" }, if x.random { " random" } else { "" },
                x.needs.iter().map(|n| format!("{} x{}", n.name, n.qty)).collect::<Vec<_>>().join(", "));
        }
        let t = items::tree(&c, id).unwrap().unwrap();
        if !t.children.is_empty() {
            fn show(n: &items::Node, d: usize) { println!("  {}{} x{} | {:?} | {:?}", "  ".repeat(d), n.name, n.qty, n.how, n.join); for c in &n.children { show(c, d + 1); } }
            show(&t, 0);
            println!("  leaves: {}", items::leaves(&t).iter().map(|l| format!("{} x{}", l.name, l.qty)).collect::<Vec<_>>().join(", "));
        }
    }
    println!("\nall in {:?}", t0.elapsed());
}

const WIKI_NESTED: &str = r##"<p><strong>Locations:</strong></p>
<ul><li><a href="#wiki:/battleodium">Battleodium</a></li><li><a href="#wiki:/shadowfall">Shadowfall</a></li></ul>
<p><strong>Price:</strong> N/A</p>
<ul><li>Reward from the following quests:
<ul><li>'<a href="#wiki:/braeus-quests">Retrieve Void Auras</a>'</li><li>'<a href="#wiki:/braeus-quests">The Encroaching Shadows (Daily)</a>' <img alt="legendsmall.png" src="x"></li>
<li>'<a href="#wiki:/braeus-quests">Commanding Shadow Essences</a>'</li></ul></li>
<li>Reward from <a href="#wiki:/gravelyn-npc">Gravelyn</a> for increasing your <a href="#wiki:/friendships">Friendship Meter</a> by giving a gift:
<ul><li>1-2 full hearts for x5</li></ul></li></ul>
<p><strong>Sellback:</strong> 0 AC</p>"##;

const WIKI_CLASS: &str = r##"<p><strong>Location:</strong> <a href="#wiki:/arcana-invoker-class-shop">Arcana Invoker Class Shop</a> - <a href="#wiki:/shadowfall">Shadowfall</a><br>
<strong>Price:</strong> 0 AC<br><strong>Sellback:</strong> 0 AC<br></p>"##;

#[test]
fn nested_quest_lists_inline_locations_and_other_rewards() {
    let c = db();
    let w = items::wiki_sources(&c, WIKI_NESTED).unwrap();
    assert_eq!(w.iter().map(|s| (s.kind, s.name.as_str())).collect::<Vec<_>>(), [
        ("map", "Battleodium"), ("map", "Shadowfall"),
        ("quest", "Retrieve Void Auras"), ("quest", "The Encroaching Shadows (Daily)"), ("quest", "Commanding Shadow Essences"),
        ("other", "Reward from Gravelyn for increasing your Friendship Meter by giving a gift"),
    ]);
    assert_eq!(w[2].join.as_deref(), Some("/join shadowfall"), "a known quest gets its map");
    assert_eq!(w[4].join, None, "an unknown one doesn't");

    // Quests the data has already are not repeated, and the Shadowfall map row is covered by them.
    let all = items::combine(items::sources(&c, id(&c, "/void-aura")).unwrap(), w);
    assert_eq!(all.iter().map(|s| s.name.as_str()).collect::<Vec<_>>(), [
        "The Encroaching Shadows (Daily)", "Retrieve Void Auras", "Battleodium", "Commanding Shadow Essences",
        "Reward from Gravelyn for increasing your Friendship Meter by giving a gift",
    ]);

    let cls = items::wiki_sources(&c, WIKI_CLASS).unwrap();
    assert_eq!(cls.len(), 1);
    assert_eq!((cls[0].name.as_str(), cls[0].map.as_deref(), cls[0].join.as_deref()), ("Arcana Invoker Class Shop", Some("Shadowfall"), Some("/join shadowfall")));
}

const WIKI_SHOP_MAPS: &str = r##"<p><strong>Locations:</strong></p>
<ul><li><a href="#wiki:/legendary-suggestion-shop">Legendary Suggestion Shop</a>
<ul><li><a href="#wiki:/shadowfall">Shadowfall</a></li><li><a href="#wiki:/sketchy-lair">Sketchy Lair</a></li></ul></li></ul>
<p><strong>Price:</strong> 500,000 Gold</p>"##;

#[test]
fn a_shop_over_a_list_of_maps_names_the_shop_on_each_map() {
    let c = db();
    let w = items::wiki_sources(&c, WIKI_SHOP_MAPS).unwrap();
    assert_eq!(w.iter().map(|s| (s.name.as_str(), s.map.as_deref(), s.join.as_deref())).collect::<Vec<_>>(), [
        ("Legendary Suggestion Shop", Some("Shadowfall"), Some("/join shadowfall")),
        ("Legendary Suggestion Shop", Some("Sketchy Lair"), Some("/join sketchy")),
    ]);
}
