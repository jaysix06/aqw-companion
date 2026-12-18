# AQW desktop companion overlay (Rust + Tauri)

## Context

**Is it possible? Yes.** You want a personal, Dota Plus-style overlay for Classic AQW with boss rotations, quest item locations, a wiki, and builds from gear you own. It will be built with Rust and Tauri. The data for all four exists, and your PC already has everything needed to build it (Rust 1.99, the C++ build tools, WebView2).

The one real difference from Dota Plus is that the overlay won't read the live game, because Artix's terms ban software that intercepts or collects information through it. Instead it is **semi-live**: boss timers you start with a hotkey, and quick gear updates.

## Your two guides: the core of rotations and builds

Both are public Google Sheets, so the app can read them directly:

| Guide | What it gives the app |
|---|---|
| **Simplified classes guide**, 97 tabs: 90 classes plus intro, progression checklist, enhancements and tier lists | Per class: enhancement sets for each mode (for example Arcana Invoker: Lucky class, Lucky Awe Blast weapon, Forge helm, Vainglory cape, Fate Tonic), a "How to use" combo, star ratings for 12 ultra bosses, and skill damage and cooldowns |
| **Simplified bosses guide**, linked from the first: 18 boss tabs including Gramiel, Speaker, Drago, Darkon, Nulgath, Dage, Drakath, Tyndarius and the Time Inn trio | Per boss: the recommended group, enhancement setup per role, class ratings by role (Support, Healer, DPS) and step-by-step mechanics |

**How the app uses them**
- An "Update guides" button downloads each spreadsheet in one request and saves it on your PC, so the guides work offline.
- **Handling the guides:** they state no licence, so the app downloads them when you ask, doesn't ship a copy, and shows the author's link and feedback thread. That's fine for personal use; to share the app, ask the author first.
- The layout is made for human readers, so the app checks each tab against the guide's own Template tab. If a tab doesn't match, it shows that tab's text as-is with a "couldn't read layout" note, so nothing is lost.
- You can add your own notes or a combo from Reddit or Google, and they're kept when the guides update.

## Gear sync

This uses the same approach as AQW Companion: one click in your signed-in browser, reading the request the Inventory page already makes. It gets **inventory and bank** (name, type, count, bank or bag, AC, date added), without your password or cookies. Importing a JSON file works too, with no extension.

**Risk:** his README says Artix's approval "is not established". Botters do get banned every week ([Artix, Nov 2024](https://www.aq.com/gamedesignnotes/aqw-12nov24-playersupport-botsbad-9758)), but this app isn't a bot and never plays for you. I've found no ban for sync tools, but the risk isn't zero. **Approving this plan accepts it.** To avoid it, ask me to keep only file import.

## What you'll get

- **Compact overlay:** small and always on top. Shows the chosen boss, your class, its skill combo, its enhancement set, and that boss's mechanics, such as "both crystals must die within 5 seconds". It doesn't take keyboard focus, so your skill keys still reach the game.
- **Strategy dropdown:** switch between the combos and setups for your class: the guide's general combo, each mode (for example Forgeless, Early Forge, Farming, Full DPS), the boss guide's setup for this boss, and your own notes.
- **Boss timers:** press a hotkey when the fight starts to count down to big attacks. A second hotkey re-syncs them if they drift.
- **Automatic boss pick:** copying a boss's `/join` command from the app opens its guide.
- **Full panel:** opened with `Ctrl+Shift+A` (changeable). Tabs: Bosses, Classes, Items, Wiki, Builds, Sync.
- **Bosses:** mechanics, recommended group, and which of **your owned classes** rank best per role.
- **Items:** where an item drops, its quest or shop, a `/join` copy button, and owned against needed (for example Void Aura 320/800).
- **Wiki:** offline search; full pages are loaded and saved when opened.
- **Builds:** pick a class and a mode, and it shows the guide's enhancement set plus your owned gear ranked by damage bonus, with what to farm next.

**Limits**
- The sync has no enhancement data, so you tick your Forge unlocks once.
- The overlay needs the game in a window or borderless, not exclusive fullscreen.
- The app can't see which class you have equipped, so you pick it on the card. It remembers your last pick per boss and lists your owned classes first.

## UI and UX (your choices)

**Overlay: a side card**
- A narrow card at the right edge of the game, always clickable. "Dock beside game" snaps it to the game window's right edge and follows it if the window moves.
- If the game is maximized, the card covers its right edge, so it can shrink to just the combo and timers. A click-through lock is available in settings, off by default.
- Card layout, top to bottom: boss, your class (pick from a list), the strategy dropdown, the skill combo as written in the guide, the enhancement set, timers, then the current mechanic in one or two lines. Click the mechanic for the full step list.

```
+--------------------+
| GRAMIEL            |
| Arcana Invoker  v  |
| Full DPS        v  |
| 2, then 3 4 3 5    |
| Lucky/Ravenous/    |
| Forge/Vainglory    |
| Beam          12s  |
| Crystals: kill     |
| both within 5s     |
+--------------------+
```

**Style: AQW classic**
- Parchment panels, deep blue frames, gold borders and headings, a fantasy serif for titles and a plain font for body text.
- The card is solid by default, because parchment is hard to read see-through. Opacity can be lowered in settings.
- Star ratings show as gold stars, as in your guides, and "untested" or "your note" labels show as small wax-seal tags.

**Full panel: tabs first**
- Tabs down the left side: Bosses, Classes, Items, Wiki, Builds, Sync, Settings. Each tab has its own search box.
- Boss and class pages link to each other: a boss lists its best classes, your owned ones first, and a class lists its boss ratings.
- `Ctrl+Shift+A` opens the panel; `Esc` closes it.

**Small details**
- Owned items are marked with a check, missing ones show how to get them.
- Empty states explain the next step, for example "Sync your gear to see your best classes" with a Sync button.
- Every guide-based screen shows its source and the last update date.

## Technical approach

Tauri 2 with a Rust backend. The interface is TypeScript, React and Vite inside Tauri's window.

| Job | Rust crate or plugin |
|---|---|
| Database and search | `rusqlite`, with SQLite's built-in text search |
| Downloads | `reqwest`, one request at a time with a cache |
| Read guide spreadsheets (`.xlsx` export) | `calamine` |
| Clean wiki pages | `scraper` + `ammonia` |
| Gear receiver from the extension | `axum` on `127.0.0.1` only, with a pairing code, size limit and format checks |
| Hotkeys | `tauri-plugin-global-shortcut` |
| Docking beside the game window | the `windows` crate, to find the game window's position |

**Data to download**

| Source | Used for | Licence |
|---|---|---|
| `R41CY/AQWikiTools` `data/*.json`, about 49 MB | 46,979 items, 1,260 quest pages, 1,295 locations, 685 merge shops, 287 classes | MIT, from CC BY-SA 3.0 wiki text |
| `aqwwiki.wikidot.com`, page by page when opened | Boss attacks, skills, newer items | CC BY-SA 3.0, credited in the app |
| Your two Google Sheets, when you click Update | Combos, enhancement sets, boss mechanics, ratings | None stated; personal use with credit |

**Main files**, in a new `aqw-overlay/` project in this session's folder
- `src-tauri/src/` - `windows.rs` (overlay and panel), `db.rs`, `wiki.rs`, `sync_server.rs`, `dock.rs`, `guides/` (download and spreadsheet reading)
- `src-tauri/src/core/` - plain logic with tests: `inventory.rs`, `item_sources.rs`, `build_ranker.rs`, `boss_timers.rs`, `strategies.rs`, `guide_parser.rs`
- `src/` - React overlay and panel
- `extension/` - sync button, with access only to `account.aq.com` and the local app
- `src-tauri/src/bin/build_db.rs` - turns the dataset into the database

## Steps

0. **Clickable mockup:** an HTML mockup of the side card and full panel in the AQW classic style, using real data from your guides (Gramiel and Arcana Invoker). *You approve or adjust the look before any Rust is written.*
1. **Shell:** Tauri project, overlay and panel windows, hotkeys, tray, saved position. *You check it over the real game before I go further.*
2. **Database and wiki:** import the dataset, search, page viewer, credits.
3. **Guides:** download both sheets, read the class and boss tabs, Classes and Bosses tabs, note editor.
4. **Items:** sources, locations, `/join` copy, material tree.
5. **Gear sync:** file import first, then the extension. *You sign in and click Sync; I never handle your login.*
6. **Builds:** enhancement sets from the guide, owned gear ranking, owned-class picks per boss, Forge checklist.
7. **Semi-live:** boss timers, docking, automatic boss pick. *You test these in a real fight.*
8. **Package:** Windows installer and a short README.

My working time is roughly 45-90 minutes, longer than before because Rust builds are slower. That doesn't count your checks in steps 0, 1, 5 and 7.

## Verification

- **Rust tests:** guide reading for Arcana Invoker and Void Highlord and the Gramiel boss tab, matched against what the sheets show; a tab with a changed layout falls back to text; inventory import with good, incomplete and malformed files; Necrotic Sword of Doom lookup (800 Void Aura, 51% bonus to all monsters); build ranking with made-up inventories; timer re-sync; the strategy list for Arcana Invoker on Gramiel holds the guide combo, each mode and the boss setup, and keeps your notes after a guide update.
- **Gear receiver:** rejects a wrong pairing code, an oversized request and an unknown origin.
- **App run:** start it, take screenshots of every tab, and confirm search, saved wiki pages and guides work offline.
- **With you:** the mockup matches what you want; overlay stays above the game, docks beside it, and skill keys still work; synced item count matches the Account Manager total; timers behave in a real fight.

## Not included

Automatic skill use, botting, watching the game's screen in the background (one snapshot on the quest hotkey is fine), reading its memory or network traffic, changing the game client, background syncing, AQW Infinity, publishing the guides' content.
