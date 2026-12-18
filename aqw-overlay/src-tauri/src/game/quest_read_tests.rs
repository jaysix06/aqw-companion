//! Finding the quest a quest window shows, from text read off the screen.

use super::quest_read::{self, Text};
use super::tests::db;

fn read(lines: &[(&str, f64)]) -> quest_read::QuestRead {
    // One line under the other, at the left of the screen.
    let t: Vec<Text> = lines.iter().enumerate().map(|(i, (text, height))| Text { text, height: *height, left: 40.0, top: 30.0 * i as f64 }).collect();
    quest_read::find(&db(), &t).unwrap()
}
fn quest(r: &quest_read::QuestRead) -> Option<&str> { r.hit.as_ref().map(|h| h.name.as_str()) }

#[test]
fn counts_after_an_item_mark_it_as_required() {
    assert_eq!(quest_read::item_of("DragonSoul Shinobi 0/1 ,").as_deref(), Some("DragonSoul Shinobi"));
    assert_eq!(quest_read::item_of("Yami 0/3").as_deref(), Some("Yami"));
    assert_eq!(quest_read::item_of("Hashashin Armor 0 It").as_deref(), Some("Hashashin Armor"), "a misread count still counts");
    assert_eq!(quest_read::item_of("1000000"), None);
    assert_eq!(quest_read::item_of("e 68022384"), None, "the gold counter isn't an item");
    assert_eq!(quest_read::item_of("Dark Potion 0/20,").as_deref(), Some("Dark Potion"));
    assert_eq!(quest_read::item_of("Hailstone Ore Oil O").as_deref(), Some("Hailstone Ore"), "0/10 read as letters");
    assert_eq!(quest_read::item_of("Gem Found O/l").as_deref(), Some("Gem Found"));
    assert_eq!(quest_read::item_of("Bring me some Oil"), None, "one word that only looks like a count");
    assert_eq!(quest_read::item_of("Wyverns!"), None);
    assert_eq!(quest_read::item_of("Finally, obtain 3 Yami from /darkally."), None);
}

#[test]
fn the_title_and_its_items_find_the_quest() {
    let r = read(&[("Retrieve Void Auras", 16.0), ("Collect essences for Braeus.", 14.0), ("ITEMS REQUIRED:", 7.0), ("Carnax Essence 0/20 ,", 14.0), ("Back", 10.0)]);
    assert_eq!(quest(&r), Some("Retrieve Void Auras"));
    assert_eq!(r.hit.unwrap().kind, "quest");
    // The same name in chat, with no quest window open, isn't a quest window.
    let r = read(&[("Retrieve Void Auras", 16.0), ("You joined \"forge-1\"", 15.0)]);
    assert_eq!((r.hit, r.query), (None, None));
}

#[test]
fn a_title_still_wins_when_its_items_are_hidden() {
    // The list is behind the chat; other lines on screen look a bit like items.
    let r = read(&[("Retrieve Void Auras", 23.0), ("e 68022384", 14.0), ("Wiki", 30.0), ("Some Other Thing 0/1", 14.0), ("Accept", 17.0)]);
    assert_eq!(quest(&r), Some("Retrieve Void Auras"));
}

#[test]
fn the_current_quests_tracker_is_not_the_quest_window() {
    let at = |text, height, left, top| Text { text, height, left, top };
    let lines = [
        at("Curvcnt Quests:", 22.0, 1400.0, 5.0), // as the reader saw it
        at("Retrieve Void Auras", 20.0, 1400.0, 35.0), // the quest you have going, in the corner
        at("Carnax Essence 0/20", 18.0, 1420.0, 62.0),
        at("The Encroaching Shadows (Daily)", 23.0, 95.0, 165.0), // the open quest window
        at("DESCRIPTION:", 10.0, 78.0, 220.0),
        at("Accept", 17.0, 180.0, 600.0),
    ];
    let r = quest_read::find(&db(), &lines).unwrap();
    assert_eq!(quest(&r), Some("The Encroaching Shadows (Daily)"));
}

#[test]
fn a_misread_letter_in_the_title_still_finds_it() {
    let r = read(&[("Retrieve Vold Auras", 16.0), ("Carnax Essence 0/20", 14.0), ("Abandon", 10.0)]);
    assert_eq!(quest(&r), Some("Retrieve Void Auras"));
}

#[test]
fn a_quest_window_that_matches_nothing_searches_for_its_title() {
    let r = read(&[("Some New Quest", 16.0), ("ITEMS REQUIRED:", 7.0), ("Odd Thing 0/5", 14.0)]);
    assert_eq!((r.hit, r.query.as_deref()), (None, Some("Some New Quest")));
    // Two required items make it a quest window even when the header wasn't read.
    let r = read(&[("Some New Quest", 16.0), ("Odd Thing 0/5", 14.0), ("Other Thing 0/1", 14.0)]);
    assert_eq!(r.query.as_deref(), Some("Some New Quest"));
}

#[test]
fn no_quest_window_says_so() {
    let r = read(&[("You joined \"forge-1\"", 15.0), ("Back", 10.0), ("WARDEN", 36.0), ("Level 12/100", 14.0)]);
    assert_eq!((r.hit.is_none(), r.query.is_none()), (true, true));
    assert!(r.message.unwrap().starts_with("No quest window"));
    assert!(read(&[]).message.unwrap().starts_with("Couldn't read any text"));
}

/// The recording's quest window against the real data:
/// `QUEST_PNG=<png> DATA_DB=<data.db> [QUEST=<name>] cargo test --lib real_quest_window -- --ignored --nocapture`
#[test]
#[ignore]
#[cfg(windows)]
fn real_quest_window() {
    let lines = crate::screen::read_file(std::path::Path::new(&std::env::var("QUEST_PNG").unwrap())).unwrap();
    let c = rusqlite::Connection::open(std::env::var("DATA_DB").unwrap()).unwrap();
    let t0 = std::time::Instant::now();
    let texts: Vec<Text> = lines.iter().map(|l| Text { text: &l.text, height: l.height, left: l.left, top: l.top }).collect();
    let r = quest_read::find(&c, &texts).unwrap();
    println!("{r:?} in {:?}", t0.elapsed());
    assert_eq!(r.hit.map(|h| h.name), Some(std::env::var("QUEST").unwrap_or("Praxis".into())));
}

