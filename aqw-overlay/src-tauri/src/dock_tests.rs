use crate::dock::{choose, place, score, GameWindow, Rect, Settings};

fn w(id: isize, title: &str, process: &str) -> GameWindow { GameWindow { id, title: title.into(), process: process.into() } }

#[test]
fn the_artix_launcher_beats_a_browser_tab_and_our_own_windows_never_count() {
    let list = [
        w(1, "AQW Wiki - Necrotic Sword of Doom - Google Chrome", "chrome.exe"),
        w(2, "AQWorlds - Google Chrome", "chrome.exe"),
        w(3, "Artix Game Launcher", "Artix Game Launcher.exe"),
        w(4, "AQW Companion", "aqw-companion.exe"),
        w(5, "Notes", "notepad.exe"),
    ];
    assert_eq!(score(&list[0]), 0, "a wiki tab isn't the game");
    assert_eq!(score(&list[3]), 0);
    assert_eq!(score(&list[4]), 0);
    assert_eq!(choose(&list, &Settings::default()).map(|w| w.id), Some(3));
    assert_eq!(choose(&list[..2], &Settings::default()).map(|w| w.id), Some(2));
    assert_eq!(choose(&list[3..], &Settings::default()), None);
}

#[test]
fn a_window_you_picked_is_found_again_by_program_then_title() {
    let list = [w(1, "Adobe Flash Player 32", "flashplayer_32_sa.exe"), w(2, "Artix Game Launcher", "Artix Game Launcher.exe"), w(3, "Other Flash", "flashplayer_32_sa.exe")];
    let mut s = Settings { dock: true, dock_process: Some("FlashPlayer_32_sa.exe".into()), dock_title: Some("Other Flash".into()), click_through: false, ..Default::default() };
    assert_eq!(choose(&list, &s).map(|w| w.id), Some(3));
    s.dock_title = Some("A title from yesterday".into());
    assert_eq!(choose(&list, &s).map(|w| w.id), Some(1), "same program when the title changed");
    s.dock_process = Some("gone.exe".into());
    assert_eq!(choose(&list, &s).map(|w| w.id), Some(2), "else the best guess");
}

const SCREEN: Rect = Rect { left: 0, top: 0, right: 1920, bottom: 1040 };

#[test]
fn the_card_sits_right_of_the_game_with_tops_level() {
    let game = Rect { left: 100, top: 80, right: 1060, bottom: 700 };
    assert_eq!(place(game, 378, 600, SCREEN), (1060, 80));
}

#[test]
fn with_no_room_on_the_right_the_card_goes_inside_the_game_edge() {
    let maximized = Rect { left: -8, top: -8, right: 1928, bottom: 1048 };
    assert_eq!(place(maximized, 378, 600, SCREEN), (1920 - 378, 0));
    let near_edge = Rect { left: 900, top: 200, right: 1800, bottom: 900 };
    assert_eq!(place(near_edge, 378, 600, SCREEN), (1800 - 378, 200));
}

#[test]
fn the_card_stays_on_screen_vertically_and_on_a_second_monitor() {
    let low = Rect { left: 0, top: 700, right: 800, bottom: 1000 };
    assert_eq!(place(low, 378, 600, SCREEN), (800, 1040 - 600));
    let left_monitor = Rect { left: -1920, top: 0, right: 0, bottom: 1040 };
    let game = Rect { left: -1500, top: 100, right: -700, bottom: 700 };
    assert_eq!(place(game, 378, 600, left_monitor), (-700, 100));
}

/// On this PC: `cargo test --lib real_windows -- --ignored --nocapture`
#[test]
#[ignore]
fn real_windows() {
    let list = crate::dock::windows();
    for w in &list { println!("{} | {:<60} | {}", score(w), w.title.chars().take(60).collect::<String>(), w.process); }
    println!("would follow: {:?}", choose(&list, &Settings::default()).map(|w| &w.title));
}
