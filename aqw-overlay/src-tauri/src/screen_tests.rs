//! The screen reader: the doubling it does, and (by hand) reading a real quest window.

use crate::screen;

#[test]
fn doubling_turns_each_pixel_into_four() {
    let px = [1, 2, 3, 4, 5, 6, 7, 8]; // two pixels side by side
    let d = screen::double(2, 1, &px);
    assert_eq!(d.len(), 4 * 4 * 2);
    assert_eq!(&d[0..16], &[1, 2, 3, 4, 1, 2, 3, 4, 5, 6, 7, 8, 5, 6, 7, 8]);
    assert_eq!(&d[16..32], &d[0..16]);
}

/// A saved screenshot: `QUEST_PNG=<path> cargo test --lib read_quest_png -- --ignored --nocapture`
#[test]
#[ignore]
#[cfg(windows)]
fn read_quest_png() {
    let path = std::env::var("QUEST_PNG").expect("QUEST_PNG");
    let t = std::time::Instant::now();
    let lines = screen::read_file(std::path::Path::new(&path)).unwrap();
    for l in &lines { println!("{:5.1} @{:5.0},{:4.0} | {}", l.height, l.left, l.top, l.text); }
    println!("{} lines in {:?}", lines.len(), t.elapsed());
}
