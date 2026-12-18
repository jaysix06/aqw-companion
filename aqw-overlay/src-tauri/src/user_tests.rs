//! Hotkey rules, the backup round trip, and keeping the panel on screen.
use crate::{guide_store::Guides, parse_keys, top_on_screen, wiki_page_url};

#[test]
fn lone_keys_must_be_safe() {
    for ok in ["F8", "F9", "F24", "Numpad1", "Ctrl+KeyS", "Alt+Digit1", "Ctrl+Shift+KeyA", "Shift+F2", "PageUp"] {
        assert!(parse_keys(ok).is_ok(), "{ok} should be allowed");
    }
    for bad in ["KeyS", "Digit1", "Shift+KeyQ", "Space", "Escape", "F25", "Ctrl+Nope", ""] {
        assert!(parse_keys(bad).is_err(), "{bad} should be refused");
    }
}

#[test]
fn backup_round_trip() {
    let dir = std::env::temp_dir().join(format!("aqwc-user-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&dir);
    std::fs::create_dir_all(&dir).unwrap();
    let g = Guides::open(dir.clone()).unwrap();
    g.set_kv("ownedClasses", Some("[\"lr\"]")).unwrap();
    g.save_boss_note("ultraezrajal", "kill adds first").unwrap();
    let saved = g.export().unwrap();

    g.set_kv("ownedClasses", None).unwrap();
    g.set_kv("compact", Some("true")).unwrap();
    g.save_boss_note("ultraezrajal", "").unwrap();
    g.import(&saved).unwrap();

    let kv = g.kv().unwrap();
    assert_eq!(kv.get("ownedClasses").map(String::as_str), Some("[\"lr\"]"));
    assert!(!kv.contains_key("compact"), "restore replaces, it doesn't merge");
    assert_eq!(g.boss_note("ultraezrajal").unwrap(), "kill adds first");
    assert!(g.set_kv("", Some("x")).is_err());
    drop(g);
    let _ = std::fs::remove_dir_all(&dir);
}

#[test]
fn panel_top_must_be_on_a_screen() {
    let one = [(0, 0, 1920, 1080)];
    let two = [(0, 0, 1920, 1080), (-1920, 0, 1920, 1080)];
    assert!(top_on_screen((500, 100), 860, &one));
    assert!(!top_on_screen((-1801, 47), 860, &one), "a monitor on the left that is gone");
    assert!(top_on_screen((-1801, 47), 860, &two), "the monitor on the left is still there");
    assert!(!top_on_screen((1880, 100), 860, &one), "only 40 px left on screen");
    assert!(!top_on_screen((500, -30), 860, &one), "title above the top edge");
    assert!(!top_on_screen((500, 100), 860, &[]));
}

#[test]
fn only_wiki_page_names_open_in_the_browser() {
    assert_eq!(wiki_page_url("legion-revenant").as_deref(), Some("http://aqwwiki.wikidot.com/legion-revenant#aqwc-open"));
    assert!(wiki_page_url("system:page-tags").is_some());
    for bad in ["", "a b", "../x", "x?y=1", "https://evil.example", "x&calc", "x\""] {
        assert!(wiki_page_url(bad).is_none(), "{bad}");
    }
}
