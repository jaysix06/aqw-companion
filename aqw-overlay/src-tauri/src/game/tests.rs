use rusqlite::Connection;
use serde_json::{json, Value};

use super::{import, query, wiki_clean};

/// A small dataset in the same shapes as the AQWikiTools files.
fn fixture(name: &str) -> Option<Value> {
    Some(match name {
        "WikiItems" => json!({
            "Necrotic Sword of Doom (Sword)": ["/necrotic-sword-of-doom-sword",
                ["Price", ["Merge", "Yulgar's Dual Wield Drop Off", "yulgar-s-dual-wield-drop-off",
                    [["Necrotic Sword's Blade", "necrotic-sword-s-blade", "1"], ["Void Aura", "void-aura", "800"], ["Doom Heart", "doom-heart", "1"]]]],
                ["Sellback", ["0", "AC"]], ["Description", " The darkness compels&#8230; DOOOOOOOOOOOM!!!"],
                ["Damage", [27, 33, ["51", "All"]]], ["Rare", false], ["AC", true], ["Legend", false], ["Seasonal", false],
                ["Pseudo Rare", false], ["Special Offer", false], ["Beta", false], ["Color Custom", false], ["Custom Animation", false], "swords"],
            "Void Aura": ["/void-aura", ["Price", ["AC", " N/A"]], ["Sellback", ["0", "AC"]], ["Description", " Required to create the Necrotic Sword of Doom."],
                ["Damage", "N/A"], ["Rare", false], ["AC", true], ["Legend", false], ["Seasonal", false], ["Pseudo Rare", false],
                ["Special Offer", false], ["Beta", false], ["Color Custom", false], ["Custom Animation", false], "misc-items"],
            "Sketchy Helm": ["/sketchy-helm", ["Price", ["Drop", "Sketchy Dragon", "sketchy-dragon"]], ["Sellback", ["0", "Gold"]],
                ["Description", "Hmm."], ["Damage", "N/A"], ["Rare", false], ["AC", false], ["Legend", true], ["Seasonal", false],
                ["Pseudo Rare", false], ["Special Offer", false], ["Beta", false], ["Color Custom", false], ["Custom Animation", false], "helmets-hoods"],
            "Necrotic Blade of Doom": ["/necrotic-blade-of-doom", ["Price", ["Merge", "Necrotic Sword of Doom (Shop)", "necrotic-sword-of-doom-shop",
                [["Necrotic Sword of Doom (Sword)", "necrotic-sword-of-doom-sword", "1"], ["Void Aura", "void-aura", "750"]]]], ["Damage", "N/A"], "swords"],
            "Gold Thing": ["/gold-thing", ["Price", ["GOLD", " 12,013"]], ["Damage", "N/A"], "swords"],
            "Broken Infernal": ["/broken-infernal", "Failed to retrive"]
        }),
        "Classes" => json!({
            "Arcana Invoker": ["/arcana-invoker", ["Price", ["Unknown", "Desconhecido"]], ["AC", true], ["Legend", false], ["Rare", false], ["Seasonal", false]],
            "Void Aura": ["/void-aura", ["AC", true]]
        }),
        "HardFarm" => json!({
            "Void Aura": ["/void-aura", ["AC", true]]
        }),
        "drop_rates" => json!({ "_meta": {"version": 4}, "items": {
            "_comment": "--- section ---",
            "Diamond of Nulgath": {"tier": "vc", "rate": "~50%", "note": "Dev confirmed."}
        }}),
        "quests" => json!({
            "1": {"name": "1", "slug": "/sort-by-all-quests/p/1", "tags": ["_index"], "quests": [{"name": "1", "rewards": {"items": []}}]},
            "Braeus' Quests": {"name": "Braeus' Quests", "slug": "/braeus-quests", "location": {"name": "Shadowfall", "slug": "/shadowfall"},
                "npc": {"name": "Braeus", "slug": "/braeus"}, "tags": ["daily", "quest"], "quests": [
                {"name": "Retrieve Void Auras", "location": {"name": "Shadowfall", "slug": "/shadowfall"}, "npc": {}, "section_anchor": "1",
                 "requirements_note": "Must have Rank 10 Evil .", "items_required": [
                    {"name": "Carnax Essence", "slug": "/carnax-essence", "qty": 20, "dropped_by": [{"name": "Carnax", "slug": "/carnax"}]}],
                 "rewards": {"gold": 10000, "exp": 10000, "items": [{"name": "Void Aura", "slug": "/void-aura", "qty": 1}]}},
                {"name": "The Encroaching Shadows (Daily)", "location": {"name": "Shadowfall", "slug": "/shadowfall"}, "items_required": [],
                 "rewards": {"gold": 50000, "exp": 100000, "items": [{"name": "Void Aura", "slug": "/void-aura", "qty": 50},
                    {"name": "(Necro) Scroll of Dark Arts", "slug": "/necro-scroll-of-dark-arts", "qty": 1, "random": true}]}}
            ]}
        }),
        "locations" => json!({
            "Shadowfall": {"name": "Shadowfall", "slug": "/shadowfall", "map_name": "shadowfall", "join_cmd": "/join shadowfall", "room_limit": 10,
                "monsters": [{"name": "Skeleton Warrior", "slug": "/skeleton-warrior", "count": 4}], "shops": [{"name": "Necrotic Sword of Doom (Shop)", "slug": "/nsod-shop"}],
                "npcs": [], "quests": [], "access_points": ["/join shadowfall"], "tags": [], "rare": false},
            "Sketchy Lair": {"name": "Sketchy Lair", "slug": "/sketchy-lair", "map_name": "sketchy", "join_cmd": "/join sketchy",
                "monsters": [{"name": "Sketchy Dragon", "slug": "/sketchy-dragon", "count": 1}, {"name": "Carnax", "slug": "/carnax", "count": 1}],
                "shops": [], "npcs": [], "quests": [], "tags": [], "rare": false}
        }),
        "merge_shops" => json!({
            "Necrotic Sword of Doom (Shop)": {"name": "Necrotic Sword of Doom (Shop)", "slug": "/necrotic-sword-of-doom-shop",
                "npc": {"name": "Braeus"}, "location": {"name": "Shadowfall", "slug": "/shadowfall"}, "rare": false, "tabs": [
                {"name": "Weapons", "items": [{"name": "Necrotic Blade of Doom", "slug": "/necrotic-blade-of-doom", "cost_type": "merge", "ingredients": [
                    {"name": "Necrotic Sword of Doom (Sword)", "slug": "/necrotic-sword-of-doom-sword", "qty": 1}, {"name": "Void Aura", "slug": "/void-aura", "qty": 750}]}]}
            ]}
        }),
        _ => return None,
    })
}

pub fn db() -> Connection {
    let mut c = Connection::open_in_memory().unwrap();
    let counts = import::import(&mut c, &fixture, "2026-12-17").unwrap();
    assert_eq!(counts, import::Counts { items: 6, quests: 2, locations: 2, shops: 1 });
    c
}

fn find(c: &Connection, q: &str) -> Vec<query::Hit> { query::search(c, q, 20).unwrap() }

#[test]
fn search_matches_word_prefixes_and_ranks_exact_names_first() {
    let c = db();
    let hits = find(&c, "necro sw");
    assert_eq!(hits[0].name, "Necrotic Sword of Doom (Sword)");
    assert_eq!(hits[0].detail, "Sword");
    let hits = find(&c, "void aura");
    assert_eq!(hits[0].name, "Void Aura", "exact name ranks above longer matches");
    assert!(find(&c, "  ").is_empty() && find(&c, "\"*()").is_empty(), "punctuation-only input is not an FTS syntax error");
    assert_eq!(find(&c, "arcana")[0].kind, "class");
    assert_eq!(find(&c, "shadowfall").iter().find(|h| h.kind == "location").unwrap().detail, "/join shadowfall");
    assert!(find(&c, "1").iter().all(|h| h.kind != "quest"), "index pages are skipped");
}

#[test]
fn necrotic_sword_has_its_recipe_and_damage_bonus() {
    let c = db();
    let hit = &find(&c, "necrotic sword of doom")[0];
    let d = query::item(&c, hit.id).unwrap().unwrap();
    assert_eq!((d.bonus_pct, d.bonus_vs.as_deref(), d.damage.as_deref()), (Some(51), Some("All"), Some("27-33")));
    assert_eq!(d.description.as_deref(), Some("The darkness compels\u{2026} DOOOOOOOOOOOM!!!"));
    assert_eq!(d.source.as_deref(), Some("Yulgar's Dual Wield Drop Off"));
    let aura = d.recipe.iter().find(|i| i.name == "Void Aura").unwrap();
    assert_eq!((aura.qty, aura.slug.as_deref()), (800, Some("/void-aura")));
    assert_eq!(d.tags, vec!["AC"]);
}

#[test]
fn void_aura_lists_the_quests_that_reward_it() {
    let c = db();
    let hit = find(&c, "void aura").into_iter().find(|h| h.kind == "item").unwrap();
    let d = query::item(&c, hit.id).unwrap().unwrap();
    assert_eq!(d.price, None, "AC N/A shows no price");
    assert!(d.tags.contains(&"Hard farm"));
    assert_eq!(d.rewarded_by.len(), 2);
    assert_eq!((d.rewarded_by[0].quest.as_str(), d.rewarded_by[0].qty, d.rewarded_by[0].daily), ("The Encroaching Shadows (Daily)", 50, true));
    assert_eq!(d.rewarded_by[1].location.as_deref(), Some("Shadowfall"));
    let blade = c.query_row("SELECT ingredients FROM merge_items WHERE name = 'Necrotic Blade of Doom'", [], |r| r.get::<_, String>(0)).unwrap();
    assert!(blade.contains("\"qty\":750"));
}

#[test]
fn prices_and_flags_read_from_each_price_kind() {
    let c = db();
    let gold = query::item(&c, find(&c, "gold thing")[0].id).unwrap().unwrap();
    assert_eq!(gold.price.as_deref(), Some("12,013 gold"));
    let helm = query::item(&c, find(&c, "sketchy helm")[0].id).unwrap().unwrap();
    assert_eq!((helm.price_kind.as_deref(), helm.source.as_deref(), helm.source_slug.as_deref()), (Some("Drop"), Some("Sketchy Dragon"), Some("/sketchy-dragon")));
    assert_eq!(helm.tags, vec!["Legend"]);
    assert_eq!(query::meta(&c, "updated").as_deref(), Some("2026-12-17"));
}

#[test]
fn location_lists_join_command_and_monsters() {
    let c = db();
    let hit = find(&c, "shadowfall").into_iter().find(|h| h.kind == "location").unwrap();
    let l = query::location(&c, hit.id).unwrap().unwrap();
    assert_eq!((l.join_cmd.as_deref(), l.monsters.as_slice()), (Some("/join shadowfall"), &["Skeleton Warrior".to_string()][..]));
    assert_eq!(query::by_slug(&c, "/shadowfall").unwrap().unwrap().name, "Shadowfall");
}

#[test]
fn a_bad_file_fails_the_import_cleanly() {
    let mut c = Connection::open_in_memory().unwrap();
    let broken = |n: &str| if n == "quests" { Some(json!([1, 2, 3])) } else { fixture(n) };
    assert!(import::import(&mut c, &broken, "x").is_err());
    let tables: i64 = c.query_row("SELECT count(*) FROM sqlite_master WHERE name = 'items'", [], |r| r.get(0)).unwrap();
    assert_eq!(tables, 0, "the transaction rolled back");
}

#[test]
fn unescape_and_slugs() {
    assert_eq!(import::unescape(" Tom &amp; Jerry&#8217;s &#x41;&bogus; "), "Tom & Jerry\u{2019}s A&bogus;");
    assert_eq!(import::norm_slug("Braeus-Quests#2"), "/braeus-quests");
    assert_eq!(wiki_clean::safe_slug("/void-aura#x"), Some("void-aura".into()));
    for bad in ["", "../etc", "a b", "//evil.com", "x?y=../"] {
        assert!(wiki_clean::safe_slug(bad).map_or(true, |s| !s.contains("..") && !s.contains(' ')), "{bad}");
    }
    assert_eq!(wiki_clean::safe_slug("//evil.com"), None);
}

#[test]
fn wiki_pages_are_cut_to_the_article_and_sanitized() {
    let page = r#"<html><body><div id="page-title"> Necrotic Sword of Doom (Sword) </div>
      <div id="page-content">
        <p><strong>Price:</strong> N/A <a href="/void-aura">Void Aura</a> x800</p>
        <p><a href="http://aqwwiki.wikidot.com/shadowfall?x=1">Shadowfall</a> <a href="http://www.dragonfable.com/">DragonFable</a></p>
        <img src="http://i.imgur.com/9OzLTIJ.png" alt="sword" onerror="alert(1)">
        <img src="/local--files/a/b.png"><img src="javascript:alert(1)">
        <script>steal()</script><p style="color:red" onclick="x()">Notes</p>
      </div><script>ads()</script></body></html>"#;
    let (title, html) = wiki_clean::extract(page).unwrap();
    assert_eq!(title, "Necrotic Sword of Doom (Sword)");
    assert!(html.contains(r##"<a href="#wiki:/void-aura">Void Aura</a>"##), "{html}");
    assert!(html.contains(r##"href="#wiki:/shadowfall""##), "{html}");
    assert!(html.contains("<a>DragonFable</a>"), "outside links lose their address: {html}");
    assert!(html.contains(r#"src="https://i.imgur.com/9OzLTIJ.png""#), "{html}");
    assert!(html.contains(r#"src="https://aqwwiki.wikidot.com/local--files/a/b.png""#), "{html}");
    for bad in ["script", "steal", "ads()", "onerror", "onclick", "style=", "javascript:"] {
        assert!(!html.contains(bad), "{bad} survived: {html}");
    }
}

/// Imports the real dataset. Run with:
/// AQWT_DATA=<folder with the 7 json files> cargo test --release -- --ignored --nocapture
#[test]
#[ignore]
fn imports_the_real_dataset() {
    let dir = std::env::var("AQWT_DATA").expect("set AQWT_DATA");
    let load = |n: &str| std::fs::read(format!("{dir}/{n}.json")).ok().and_then(|b| serde_json::from_slice(&b).ok());
    let mut c = Connection::open_in_memory().unwrap();
    let t = std::time::Instant::now();
    let counts = import::import(&mut c, &load, "test").unwrap();
    println!("imported {counts:?} in {:?}", t.elapsed());
    assert!(counts.items > 46_000 && counts.quests > 3_000 && counts.locations > 1_200 && counts.shops > 600, "{counts:?}");
    let t = std::time::Instant::now();
    let hits = query::search(&c, "necrotic sword of doom", 10).unwrap();
    println!("search took {:?}: {:?}", t.elapsed(), hits.iter().map(|h| &h.name).collect::<Vec<_>>());
    let nsod = hits.iter().find(|h| h.name == "Necrotic Sword of Doom (Sword)").expect("NSoD found");
    let d = query::item(&c, nsod.id).unwrap().unwrap();
    assert_eq!((d.bonus_pct, d.recipe.iter().find(|i| i.name == "Void Aura").map(|i| i.qty)), (Some(51), Some(800)));
    let va = query::search(&c, "void aura", 5).unwrap().into_iter().find(|h| h.name == "Void Aura").unwrap();
    let d = query::item(&c, va.id).unwrap().unwrap();
    println!("Void Aura from: {:?}", d.rewarded_by.iter().map(|q| format!("{} x{}", q.quest, q.qty)).collect::<Vec<_>>());
    assert!(d.rewarded_by.iter().any(|q| q.quest.contains("Encroaching Shadows")));
}
