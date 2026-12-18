//! Which quest the game's quest window shows, from the text read off the screen: its
//! title (the largest line) and its "Items required" list ("Dragon Rogue 0/1,"). Both are
//! matched loosely, because the reader gets a letter wrong now and then.

use std::collections::HashMap;

use rusqlite::{Connection, OptionalExtension};
use serde::Serialize;

use super::query::Hit;

type R<T> = rusqlite::Result<T>;

/// A line of text, how tall it was on screen and where its top-left corner was.
pub struct Text<'a> { pub text: &'a str, pub height: f64, pub left: f64, pub top: f64 }

/// What the snapshot showed: a quest to open, or words to search for.
#[derive(Serialize, Debug, Clone, PartialEq)]
pub struct QuestRead { pub hit: Option<Hit>, pub query: Option<String>, pub message: Option<String> }

fn norm(s: &str) -> String { s.chars().filter(|c| c.is_alphanumeric()).flat_map(char::to_lowercase).collect() }

/// A name without a trailing "(Armor)" or "(Class)".
fn bare(s: &str) -> &str {
    match s.trim_end().strip_suffix(')').and_then(|t| t.rfind(" (").map(|i| &s[..i])) { Some(b) => b, None => s.trim() }
}

/// Edit distance, for names the reader got a letter or two wrong.
fn distance(a: &str, b: &str) -> usize {
    let b: Vec<char> = b.chars().collect();
    let mut row: Vec<usize> = (0..=b.len()).collect();
    for (i, ca) in a.chars().enumerate() {
        let mut prev = row[0];
        row[0] = i + 1;
        for (j, cb) in b.iter().enumerate() {
            let here = row[j + 1];
            row[j + 1] = (prev + usize::from(ca != *cb)).min(row[j] + 1).min(here + 1);
            prev = here;
        }
    }
    row[b.len()]
}

/// How many letters a name this long may have wrong.
fn slack(len: usize) -> usize { match len { 0..=4 => 0, 5..=9 => 1, _ => 2 } }

/// Could this word be a count like "0/10" as the reader sees it? It mixes up 0 and O,
/// 1 with l, I and i, and / with i or l, so "0/10" can come back as "Oil O".
fn count_like(w: &str) -> bool {
    let w = w.trim_end_matches([',', '.']);
    !w.is_empty() && w.len() <= 7 && w.chars().all(|c| c.is_ascii_digit() || "/OoIilL|".contains(c))
}

/// The item in a line like "Dragon Rogue 0/1," (the count is often misread).
pub fn item_of(line: &str) -> Option<String> {
    // Stray marks the reader adds after the count (" ,") aren't words.
    let words: Vec<&str> = line.split_whitespace().filter(|w| w.chars().any(|c| c.is_alphanumeric())).collect();
    // The count is the line's last word or two.
    let tail = words.iter().rev().take(2).take_while(|w| count_like(w)).count();
    // A count read right has a digit; one read as letters needs two words of it ("Oil O") or a "/".
    let at = words.len() - tail;
    let count = words[at..].join(" ");
    let real = count.chars().any(|c| c.is_ascii_digit()) && (count.contains('/') || count.trim_end_matches([',', '.']).len() <= 3);
    let misread = !count.chars().any(|c| c.is_ascii_digit()) && (tail == 2 || count.contains('/'));
    // "0 It": a count, then a stray misread bit.
    let stray = tail == 0 && words.len() >= 2 && {
        let w = words[words.len() - 2].trim_end_matches(',');
        w.len() <= 3 && w.chars().all(|c| c.is_ascii_digit()) && words[words.len() - 1].len() <= 2
    };
    let at = if stray { words.len() - 2 } else { at };
    if at == 0 || !(real || misread || stray) { return None; }
    let name = words[..at].join(" ");
    (norm(&name).chars().filter(|c| c.is_alphabetic()).count() >= 3).then_some(name)
}

/// Does a required item's name match one read off the screen?
fn same_item(want: &str, seen: &str) -> bool {
    let (w, s) = (norm(bare(want)), norm(seen));
    if w.is_empty() || s.is_empty() { return false; }
    w == s || (s.len() >= 6 && (w.starts_with(&s) || s.starts_with(&w))) || distance(&w, &s) <= slack(w.len().min(s.len()))
}

fn requires(conn: &Connection, quest: i64) -> R<Vec<String>> {
    conn.prepare_cached("SELECT DISTINCT name FROM quest_requires WHERE quest_id = ?1")?
        .query_map([quest], |r| r.get(0))?.collect()
}

/// The "Current Quests" list in the corner: its heading and the lines under it.
fn tracker(lines: &[Text]) -> Vec<bool> {
    let mut out = vec![false; lines.len()];
    // The heading is fancy script and often misread ("Curvcnt Quests:").
    let heading = |t: &str| { let n: String = norm(t).chars().take(13).collect(); n.len() >= 11 && distance(&n, "currentquests") <= 3 };
    for h in lines.iter().filter(|l| heading(l.text)) {
        let width = h.text.len() as f64 * h.height * 0.5;
        for (i, l) in lines.iter().enumerate() {
            let under = l.top >= h.top && l.top <= h.top + 12.0 * h.height;
            if under && l.left >= h.left - width { out[i] = true; }
        }
    }
    out
}

pub fn find(conn: &Connection, lines: &[Text]) -> R<QuestRead> {
    // The quest tracker names quests too (yours in progress); it isn't the open quest window.
    let in_tracker = tracker(lines);
    let lines: Vec<&Text> = lines.iter().zip(&in_tracker).filter(|(_, t)| !**t).map(|(l, _)| l).collect();
    let items: Vec<String> = lines.iter().filter_map(|l| item_of(l.text)).collect();
    // The quest window's own words, or a list of what it needs ("Name 0/1").
    const MARKS: [&str; 6] = ["required", "accept", "decline", "abandon", "turn in", "rewards"];
    let quest_window = items.len() >= 2 || lines.iter().any(|l| { let t = l.text.to_lowercase(); MARKS.iter().any(|m| t.contains(m)) });
    let tallest = lines.iter().map(|l| l.height).fold(0.0, f64::max);

    // Titles: any line that is (nearly) a quest's name. Taller lines are likelier titles.
    let all: Vec<(i64, String)> = conn.prepare_cached("SELECT id, name FROM quests")?.query_map([], |r| Ok((r.get(0)?, r.get(1)?)))?.collect::<R<_>>()?;
    let mut by_name: HashMap<String, Vec<i64>> = HashMap::new();
    for (id, name) in &all { by_name.entry(norm(name)).or_default().push(*id); }
    let mut score: HashMap<i64, i32> = HashMap::new();
    for l in lines.iter().filter(|l| item_of(l.text).is_none()) {
        let n = norm(l.text);
        if n.len() < 3 || n.len() > 60 { continue; }
        let big = if tallest > 0.0 && l.height >= tallest * 0.95 { 3 } else { 0 };
        if let Some(ids) = by_name.get(&n) {
            for id in ids { *score.entry(*id).or_default() += 10 + big; }
        } else if slack(n.len()) > 0 {
            for (_, ids) in by_name.iter().filter(|(k, _)| k.len().abs_diff(n.len()) <= slack(n.len()) && distance(k, &n) <= slack(n.len())) {
                for id in ids { *score.entry(*id).or_default() += 7 + big; }
            }
        }
    }
    // Quests that ask for what the window lists, when the title wasn't read.
    if !items.is_empty() {
        for seen in &items {
            let mut st = conn.prepare_cached("SELECT DISTINCT quest_id FROM quest_requires WHERE name = ?1 COLLATE NOCASE OR name LIKE ?1 || ' (%' LIMIT 400")?;
            for id in st.query_map([seen], |r| r.get::<_, i64>(0))? { score.entry(id?).or_insert(0); }
        }
    }
    // Each candidate gains for every required item seen. Unseen ones cost nothing: the list is
    // often scrolled or hidden behind the chat.
    let mut best: Option<(i64, i32)> = None;
    for (&id, &base) in &score {
        let reqs = requires(conn, id)?;
        let seen = reqs.iter().filter(|r| items.iter().any(|s| same_item(r, s))).count() as i32;
        let s = base + 4 * seen;
        if s > best.map_or(i32::MIN, |b| b.1) || (s == best.map_or(i32::MIN, |b| b.1) && id < best.unwrap().0) { best = Some((id, s)); }
    }

    // Enough to go on: a title, or most of a list of items.
    if let Some((id, _)) = best.filter(|b| b.1 >= 8 && quest_window) {
        let hit = conn.query_row("SELECT name, page, page_slug FROM quests WHERE id = ?1", [id],
            |r| Ok(Hit { kind: "quest".into(), id, name: r.get(0)?, detail: r.get(1)?, slug: r.get(2)? })).optional()?;
        return Ok(QuestRead { hit, query: None, message: None });
    }
    // No match: search for the title, if this looks like a quest window at all.
    let title = if !quest_window { None } else { lines.iter().filter(|l| l.height >= tallest * 0.95 && norm(l.text).len() >= 3).map(|l| l.text.trim().to_string()).next() };
    let message = Some(if lines.is_empty() {
        "Couldn't read any text in the game window. Open a quest in the game, then press the hotkey again.".to_string()
    } else if title.is_some() {
        "Couldn't match the quest window to a quest, so here's a search for its title.".to_string()
    } else {
        "No quest window found. Open a quest in the game, then press the hotkey again.".to_string()
    });
    Ok(QuestRead { hit: None, query: title, message })
}
