//! Quest, quest-page and map cards, and reading the wiki addresses the game opens.

use super::cards::{self, WikiLink};
use super::tests::db;

fn quest_id(c: &rusqlite::Connection, name: &str) -> i64 {
    c.query_row("SELECT min(id) FROM quests WHERE name = ?1", [name], |r| r.get(0)).unwrap()
}

#[test]
fn a_quest_card_has_its_map_join_needs_and_rewards_with_badges() {
    let c = db();
    let q = cards::quest(&c, quest_id(&c, "Retrieve Void Auras")).unwrap().unwrap();
    assert_eq!((q.map.as_deref(), q.join.as_deref()), (Some("Shadowfall"), Some("/join shadowfall")));
    assert_eq!(q.requirements.as_deref(), Some("Must have Rank 10 Evil ."));
    assert_eq!((q.gold, q.exp), (Some(10000), Some(10000)));
    let need = &q.needs[0];
    assert_eq!((need.name.as_str(), need.qty, need.dropped_by.as_slice()), ("Carnax Essence", 20, &["Carnax".to_string()][..]));
    // Carnax is in Sketchy Lair, not the quest's own map.
    assert_eq!(need.drops.iter().map(|p| (p.monster.as_str(), p.join.as_deref())).collect::<Vec<_>>(), [("Carnax", Some("/join sketchy"))]);
    let aura = &q.rewards[0];
    assert_eq!(aura.name, "Void Aura");
    assert!(aura.item_id.is_some());
    assert!(aura.badges.contains(&"AC") && aura.badges.contains(&"Hard farm"), "{:?}", aura.badges);
}

#[test]
fn daily_quests_say_so_and_random_rewards_are_marked() {
    let c = db();
    let q = cards::quest(&c, quest_id(&c, "The Encroaching Shadows (Daily)")).unwrap().unwrap();
    assert_eq!(q.badges, vec!["Daily"]);
    assert!(q.needs.is_empty());
    assert_eq!(q.rewards.iter().map(|r| (r.name.as_str(), r.qty, r.random)).collect::<Vec<_>>(),
        [("Void Aura", 50, false), ("(Necro) Scroll of Dark Arts", 1, true)]);
}

#[test]
fn a_quest_page_lists_each_quest_with_its_join() {
    let c = db();
    let p = cards::quest_page(&c, "/braeus-quests").unwrap().unwrap();
    assert_eq!(p.name, "Braeus' Quests");
    assert_eq!(p.quests.iter().map(|q| (q.name.as_str(), q.join.as_deref())).collect::<Vec<_>>(),
        [("Retrieve Void Auras", Some("/join shadowfall")), ("The Encroaching Shadows (Daily)", Some("/join shadowfall"))]);
    assert!(cards::quest_page(&c, "/nobody-s-quests").unwrap().is_none());
}

#[test]
fn a_map_card_lists_monsters_and_shops_and_hides_the_plain_join_from_access() {
    let c = db();
    let id: i64 = c.query_row("SELECT id FROM locations WHERE slug = '/shadowfall'", [], |r| r.get(0)).unwrap();
    let m = cards::map(&c, id).unwrap().unwrap();
    assert_eq!((m.name.as_str(), m.join.as_deref(), m.room_limit), ("Shadowfall", Some("/join shadowfall"), Some(10)));
    assert_eq!(m.monsters[0].name, "Skeleton Warrior");
    assert_eq!(m.shops[0].slug.as_deref(), Some("/nsod-shop"));
    assert!(m.access.is_empty());
}

#[test]
fn reads_wiki_search_and_page_addresses() {
    assert_eq!(cards::wiki_link("https://aqwwiki.wikidot.com/search:site/a/p/q/Praxis"), Some(WikiLink::Search("Praxis".into())));
    assert_eq!(cards::wiki_link("http://aqwwiki.wikidot.com/search:site/q/Thief%20of+Hours"), Some(WikiLink::Search("Thief of Hours".into())));
    assert_eq!(cards::wiki_link("http://aqwwiki.wikidot.com/Dragon-Rogue#toc1"), Some(WikiLink::Page("/dragon-rogue".into())));
    assert_eq!(cards::wiki_link("aqwwiki.wikidot.com/yami?x=1"), Some(WikiLink::Page("/yami".into())));
    assert_eq!(cards::wiki_link("https://aqwwiki.wikidot.com/"), None);
    assert_eq!(cards::wiki_link("https://aqwwiki.wikidot.com/system:recent-changes"), None);
    assert_eq!(cards::wiki_link("https://www.aq.com/yami"), None);
}

#[test]
fn a_search_for_a_quest_name_opens_the_quest() {
    let c = db();
    let t = cards::resolve(&c, &WikiLink::Search("retrieve void auras".into())).unwrap();
    assert_eq!(t.hit.map(|h| (h.kind, h.name)), Some(("quest".into(), "Retrieve Void Auras".into())));
    let t = cards::resolve(&c, &WikiLink::Search("void".into())).unwrap();
    assert_eq!((t.hit, t.query.as_deref()), (None, Some("void")));
    let t = cards::resolve(&c, &WikiLink::Page("/void-aura".into())).unwrap();
    assert_eq!(t.hit.map(|h| h.kind), Some("item".into()));
    let t = cards::resolve(&c, &WikiLink::Page("/no-such-page".into())).unwrap();
    assert_eq!(t.query.as_deref(), Some("no such page"));
}

/// Against the real database: `DATA_DB=<path to data.db> cargo test --lib real_cards -- --ignored --nocapture`
#[test]
#[ignore]
fn real_cards() {
    let c = rusqlite::Connection::open(std::env::var("DATA_DB").expect("DATA_DB")).unwrap();
    let t = cards::resolve(&c, &cards::wiki_link("https://aqwwiki.wikidot.com/search:site/a/p/q/Praxis").unwrap()).unwrap();
    println!("{t:?}");
    let q = cards::quest(&c, t.hit.unwrap().id).unwrap().unwrap();
    println!("{} | {:?} {:?} | {:?}", q.name, q.map, q.join, q.badges);
    for n in &q.needs {
        println!("  needs {} x{} {:?} {:?} {:?}", n.name, n.qty, n.badges, n.item_id, n.dropped_by);
        for s in super::items::sources(&c, n.item_id.unwrap()).unwrap() { println!("      {} {} | {:?} {:?}", s.kind, s.name, s.map, s.join); }
    }
    for n in &q.rewards { println!("  gives {} x{} {:?}", n.name, n.qty, n.badges); }
}
