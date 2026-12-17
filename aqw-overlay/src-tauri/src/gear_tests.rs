//! Reading inventory lists in the shapes they may come in, and the receiver's checks.

use crate::gear::{self, GearItem, Page, Upload, PORT};

fn names(items: &[GearItem]) -> Vec<&str> { items.iter().map(|i| i.name.as_str()).collect() }

#[test]
fn reads_the_public_character_page_list() {
    let body = r#"[{"intCharId":3,"strName":"Arcana Invoker","bUpgrade":false,"bCoins":true,"intCount":302500,"strType":"Class","sortOrder":1},
                   {"intCharId":3,"strName":"Void Aura","bUpgrade":false,"bCoins":true,"intCount":320,"strType":"Item","sortOrder":9}]"#;
    let p = gear::parse(body).unwrap();
    assert_eq!(p.items[1], GearItem { name: "Void Aura".into(), kind: "Item".into(), count: 320, bank: false, ac: true, member: false, added: None });
    assert_eq!(p.items[0].count, 302500);
    assert_eq!(p.reported_total, None);
}

#[test]
fn reads_a_wrapped_grid_list_with_markup_bank_and_dates() {
    let body = r#"{"draw":1,"recordsTotal":3,"recordsFiltered":3,"data":[
        {"ItemID":1,"Name":"Necrotic Sword of Doom","Type":"Sword","Quantity":"1","Bank":"Yes","Coins":1,"Member":"0","Added":"12/17/2026"},
        {"ItemID":2,"Name":"<a href='x'>Blinding Light &amp; Destiny</a>","Type":"Sword","Quantity":"1","Bank":"No","Coins":0,"Member":"1","Added":"1/2/2020"},
        {"ItemID":3,"Name":"Legion Token","Type":"Item","Quantity":"2,150","Location":"Inventory"}]}"#;
    let p = gear::parse(body).unwrap();
    assert_eq!(names(&p.items), ["Necrotic Sword of Doom", "Blinding Light & Destiny", "Legion Token"]);
    assert_eq!((p.items[0].bank, p.items[0].ac, p.items[0].added.as_deref()), (true, true, Some("12/17/2026")));
    assert_eq!((p.items[1].bank, p.items[1].member), (false, true));
    assert_eq!(p.items[2].count, 2150);
    assert_eq!(p.reported_total, Some(3));
}

#[test]
fn reads_a_list_sent_as_a_string_and_the_extensions_saved_file() {
    let inner = r#"[{"strName":"Shaman","strType":"Class","intCount":1}]"#;
    let wrapped = serde_json::json!({ "d": inner }).to_string();
    assert_eq!(names(&gear::parse(&wrapped).unwrap().items), ["Shaman"]);
    // "Save the list as a file" in the extension writes the page's own responses.
    let saved = serde_json::json!({ "pages": [{ "url": "https://account.aq.com/AQW/InventoryData", "body": inner }] }).to_string();
    assert_eq!(names(&gear::parse(&saved).unwrap().items), ["Shaman"]);
}

#[test]
fn says_what_is_wrong_with_a_bad_file() {
    assert!(gear::parse("<html>Sign in</html>").unwrap_err().contains("isn't a JSON"));
    assert!(gear::parse(r#"{"rows":[{"id":1}]}"#).unwrap_err().contains("No items"));
}

#[test]
fn pages_of_one_list_merge_without_doubles() {
    let a = r#"[{"Name":"Void Aura","Type":"Item","Count":300},{"Name":"Shaman","Type":"Class","Count":1}]"#;
    let b = r#"[{"Name":"Void Aura","Type":"Item","Count":320},{"Name":"Void Aura","Type":"Item","Count":5,"Bank":true}]"#;
    let m = gear::merge(&[a, b, a]).unwrap();
    assert_eq!(m.items.len(), 3);
    assert_eq!(m.items[0].count, 320, "the higher count wins");
    assert!(m.items[2].bank);
}

#[test]
fn the_receiver_only_takes_the_extension_with_the_right_code() {
    let host = format!("127.0.0.1:{PORT}");
    let ext = Some("chrome-extension://abcdefghijklmnop");
    assert!(gear::check(ext, Some(&host), Some("abcd-efgh"), "ABCD-EFGH").is_ok(), "case and dash don't matter");
    assert_eq!(gear::check(ext, Some(&host), Some("ABCD-EFGX"), "ABCD-EFGH").unwrap_err().0, 401);
    assert_eq!(gear::check(ext, Some(&host), None, "ABCD-EFGH").unwrap_err().0, 401);
    assert_eq!(gear::check(Some("https://evil.example"), Some(&host), Some("ABCD-EFGH"), "ABCD-EFGH").unwrap_err().0, 403, "web pages are refused");
    assert_eq!(gear::check(None, Some(&host), Some("ABCD-EFGH"), "ABCD-EFGH").unwrap_err().0, 403);
    assert_eq!(gear::check(ext, Some("evil.example:47821"), Some("ABCD-EFGH"), "ABCD-EFGH").unwrap_err().0, 403, "a renamed host is refused");
    assert!(!gear::same_code("", ""));
}

#[test]
fn uploads_must_come_from_the_account_manager() {
    let page = |url: &str| Page { url: url.into(), body: r#"[{"Name":"Void Aura","Count":1}]"#.into() };
    assert!(gear::read_upload(&Upload { pages: vec![page("https://evil.example/InventoryData")] }).unwrap_err().message.contains("account.aq.com"));
    assert!(gear::read_upload(&Upload { pages: vec![] }).is_err());
    let ok = gear::read_upload(&Upload { pages: vec![page("https://account.aq.com/AQW/InventoryData?x=1")] }).unwrap();
    assert_eq!(names(&ok.items), ["Void Aura"]);
}

#[test]
fn saving_replaces_the_list_and_keeps_the_code() {
    let dir = std::env::temp_dir().join(format!("aqwc-gear-{}", std::process::id()));
    std::fs::create_dir_all(&dir).unwrap();
    let g = gear::Gear::open(&dir).unwrap();
    let code = g.code();
    assert_eq!(code.len(), 9);
    let p = gear::parse(r#"{"recordsTotal":5,"data":[{"Name":"A","Type":"Sword","Bank":1},{"Name":"B","Type":"Class"}]}"#).unwrap();
    let s = g.save(&p, "Account Manager", "2026-12-17T08:00:00Z").unwrap();
    assert_eq!((s.total, s.bank, s.reported_total), (2, 1, Some(5)));
    let s = g.save(&gear::parse(r#"[{"Name":"C"}]"#).unwrap(), "File: x.json", "2026-12-17T09:00:00Z").unwrap();
    assert_eq!((s.total, s.reported_total, s.source.as_deref()), (1, None, Some("File: x.json")));
    assert_eq!(gear::Gear::open(&dir).unwrap().code(), code, "reopening keeps the code");
    assert_ne!(g.renew_code().unwrap(), code);
    g.clear().unwrap();
    assert_eq!(g.status().unwrap().total, 0);
    drop(g);
    let _ = std::fs::remove_dir_all(&dir);
}

#[test]
fn every_page_of_a_paged_list_adds_up_to_the_whole_list() {
    let page = |from: usize| serde_json::json!({ "total": 250, "rows": (from..(from + 100).min(250)).map(|i| serde_json::json!({ "strName": format!("Item {i}"), "intCount": 1 })).collect::<Vec<_>>() }).to_string();
    let pages = [page(0), page(100), page(200)];
    let up = gear::Upload { pages: pages.iter().map(|b| Page { url: "https://account.aq.com/AQW/InventoryData?offset=0&limit=100".into(), body: b.clone() }).collect() };
    let p = gear::read_upload(&up).unwrap();
    assert_eq!((p.items.len(), p.reported_total), (250, Some(250)));
    let one = gear::read_upload(&gear::Upload { pages: vec![Page { url: "https://account.aq.com/x".into(), body: page(0) }] }).unwrap();
    assert_eq!((one.items.len(), one.reported_total), (100, Some(250)), "one page alone shows what's missing");
}

#[test]
fn the_extensions_saved_file_imports_every_page() {
    let page = |from: usize| serde_json::json!({ "total": 250, "rows": (from..(from + 100).min(250)).map(|i| serde_json::json!({ "strName": format!("Item {i}") })).collect::<Vec<_>>() }).to_string();
    let file = serde_json::json!({ "saved": "2026-12-17T10:00:00Z", "note": "done", "request": { "method": "GET", "url": "https://account.aq.com/AQW/InventoryData?offset=0&limit=100", "body": null, "headers": ["X-Requested-With"] },
        "pages": [{ "url": "https://account.aq.com/AQW/InventoryData", "body": page(0) }, { "url": "https://account.aq.com/AQW/InventoryData", "body": page(100) }, { "url": "https://account.aq.com/AQW/InventoryData", "body": page(200) }] }).to_string();
    assert_eq!(gear::parse_file(&file).unwrap().items.len(), 250);
    assert_eq!(gear::parse_file(&page(0)).unwrap().items.len(), 100, "a plain list still works");
}

/// A file the extension saved from the real site: `GEAR_FILE=<path> cargo test --lib real_saved_file -- --ignored --nocapture`
#[test]
#[ignore]
fn real_saved_file() {
    let text = std::fs::read_to_string(std::env::var("GEAR_FILE").unwrap()).unwrap();
    let p = gear::parse_file(&text).unwrap();
    let bank = p.items.iter().filter(|i| i.bank).count();
    let mut kinds: Vec<_> = p.items.iter().map(|i| i.kind.as_str()).collect();
    kinds.sort(); kinds.dedup();
    println!("items {}, in the bank {bank}, total reported {:?}, types {kinds:?}", p.items.len(), p.reported_total);
    println!("first: {:?}", p.items.first());
}

#[test]
fn boss_timers_are_checked_before_saving() {
    use crate::guide_store::BossTimer;
    let t = |name: &str, first: f64, every: f64, warn: f64| BossTimer { id: 0, boss_key: "gramiel".into(), name: name.into(), first_s: first, every_s: every, warn_s: warn };
    let ok = t("  Beam  ", 8.0, 12.0, 99.0).checked().unwrap();
    assert_eq!((ok.name.as_str(), ok.warn_s), ("Beam", 30.0));
    assert!(t("", 8.0, 12.0, 3.0).checked().is_err());
    assert!(t("Never", 0.0, 0.0, 3.0).checked().is_err());
    assert!(t("Too fast", 0.0, 0.5, 3.0).checked().is_err());
    assert!(t("Too late", 5000.0, 0.0, 3.0).checked().is_err());
    assert!(t("Odd", f64::NAN, 10.0, 3.0).checked().is_err());
    assert!(t("Once", 30.0, 0.0, 3.0).checked().is_ok());
}
