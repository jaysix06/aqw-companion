# AQW Companion: handoff notes

Read PLAN.md first (the approved plan). This file says where the work stands.

## Layout of this folder
- `aqw-overlay/` - the app: Rust + Tauri 2 backend in `src-tauri/`, React/Vite/TS UI in `src/`,
  browser extension source in `extension/`, built app in `build/aqw-companion.exe` and the installer
  `build/AQW Companion_0.1.0_x64-setup.exe`.
- `README.md` - for the player: install, first run, sync, timers, docking, data, credits.
- `extension/` - the copy of the extension loaded in Chrome (unpacked). Keep it in step with
  `aqw-overlay/extension/` after changing the extension: copy the seven files over, bump the version in
  `manifest.json` AND the `FILES` constant in `popup.js`, then reload it in chrome://extensions.

## Steps
| # | Step | Status |
|---|---|---|
| 0 | Mockup | Done |
| 1 | Shell (card + panel, hotkeys, tray) | Done; still to be checked beside the game |
| 2 | Database and wiki | Done. The Wiki page shows short cards (quest, quest page, map, item) built from the data, with a copy button per /join and "Here" for the quest's own map; the wiki's own page is folded under them |
| 3 | Guides (two Google Sheets, downloaded on Update) | Done |
| 4 | Items (sources, material tree, farming list) | Done |
| 5 | Gear sync (extension + file import) | Nearly done: extension 0.1.5 fetches every page of the paged Inventory grid. Waiting for a real sync to confirm ~3238 items arrive |
| 6 | Builds (setup you can use now, Forge checklist, your weapons, farm next, boss picks) | Done; to be checked in the real app with real synced gear |
| 7 | Semi-live: boss timers you set per boss, docking beside the game, click-through, automatic boss pick | Done; to be tested in a real fight with the game open |
| 8 | Package: installer + README | Done: `build/AQW Companion_0.1.0_x64-setup.exe` (per-user, no admin) and `README.md`. Silent install, launch and uninstall tested |

## Building
From `aqw-overlay/`: `npm install` once, then `npx tauri build` for the installer (lands in
`target/release/bundle/nsis/`; NSIS is fetched by Tauri the first time) or `npx tauri build --no-bundle` for the exe only (add `--features e2e` for a test build
with the WebView2 debug port 9333). Copy the exe from `target/release/` to `build/`. Rust tests: `cargo test --lib`
in `src-tauri/` (real-data checks are `#[ignore]` tests: see `real_items`, `real_build_guide`, `real_weapons`). `npm run dev` previews the UI in a browser with made-up sample data.
Pixel art is generated, not hand-edited: `node tools/make-icons.cjs` (icons, including the Close button, and the app icon)
and `node tools/make-frame.cjs` (the gold window rim and corner brackets in `public/frame/`), both from `aqw-overlay/`.

## Releases and updates
- Public repo: https://github.com/jaysix06/aqw-companion. The app's **Check for updates** (Settings > Data) reads
  `latest.json` from the newest GitHub release and installs only an installer signed with the project's key.
- The signing key is `%USERPROFILE%\.tauri\aqw-companion.key` (no password). It is NOT in the repo. Back it up somewhere
  safe: without it, installed copies can never be updated again (a new key means a new public key in the app,
  which old copies don't trust). The public key is in `src-tauri/tauri.conf.json` under `plugins.updater`.
- To release: bump the version in `tauri.conf.json`, `Cargo.toml` and `package.json`, commit, push, then from
  `aqw-overlay/` run `node tools/release.cjs "What changed."`. It builds, signs, writes latest.json and makes the
  GitHub release `vX.Y.Z`.
- Test builds (`--features e2e`) have an `update_selftest` command: check, download and verify the newest release
  without installing.

## Facts worth knowing
- The Account Manager Inventory grid is DevExtreme: `GET /myapi/inventory/InventoryData?skip=N&take=100&requireTotalCount=true&sort=...`
  answering `{data:[{ID,Name,Type,Count,Bank,Coins,Member,Added}], totalCount}`.
- The app's receiver listens on 127.0.0.1:47821 and only accepts extension origins with the pairing code.
- Wiki links from the game: the game opens them in the default browser. Extension 0.1.6 watches for AQW Wiki pages
  handed in from outside the browser (webNavigation transition `start_page`, older Chrome `auto_toplevel`), POSTs the
  address to the receiver's `/wiki`, and closes the tab when the app answers ok. Typed, bookmarked and clicked wiki pages
  are left alone. The W button on a quest opens `/search:site/a/p/q/<quest name>` (the wiki's search is down), which
  the app reads as the quest's name. `aqw-companion.exe <wiki address>` does the same (cards.rs `wiki_link`).
- Test builds (`--features e2e`) can move the receiver with `AQWC_PORT`, to run beside the real app.
- Ctrl+Shift+Q (`read_quest` in lib.rs): hides the panel if it's open, copies the game window's area of the screen
  (GDI BitBlt; the main screen when no game window is found), reads it at twice the size with Windows.Media.Ocr
  (`screen.rs`), and `game/quest_read.rs` picks the quest: a line that is (nearly) a quest's name, taller lines
  counting more, plus 4 per required item seen ("Name 0/1"; unseen items cost nothing). It needs quest-window words
  (Accept, Decline, Required...) or two item lines, skips the Current Quests tracker and the text under our own windows.
  No match searches the tallest line.
  Test builds have `quest_selftest(path)` to run it on a saved screenshot.
- Builds reads two more tabs of the classes guide: **Enhancements** (each Awe/Forge enhancement with its trait) and
  **Progression Checklist** (five columns by level band; marks ! = must have, ⬆ recommended, - optional, ⬇ skip). They're
  stored in guides.db meta key `build`; older guides.db files get them read once from the saved `guides/classes.xlsx`.
- The item data has a damage bonus only for weapons (`[min, max, [pct, vs]]` in WikiItems), so only weapons are ranked.
- Enhancement unlocks and hand-ticked checklist lines are kept in the windows' localStorage (`aqwc.unlocked`,
  `aqwc.stepsDone`), like hand-marked owned classes (`aqwc.ownedClasses`).
- Boss timers: the guides give almost no fixed timings (most attacks follow HP marks or messages), so timers are
  entered per boss on Bosses > Timers (user.db `boss_timers`). Ctrl+Shift+R re-syncs: the attack due nearest to now
  (within half its period, 10s for a one-off) is taken to have just landed and the fight clock moves to match.
- Docking (`src-tauri/src/dock.rs`) reads only other windows' titles, programs and positions. It prefers a program
  named like "Artix", then a title with AQWorlds / AdventureQuest Worlds. Docking and click-through are saved in
  `settings.json` in the app data folder; the tray has a click-through tick to undo it.
- Automatic boss pick: any "/join" copied with a Copy button writes `aqwc.lastJoin`; the card switches to the boss
  whose room matches (instance number ignored).
- App data lives in `%APPDATA%\dev.personal.aqw-companion\` (data.db, cache.db, guides.db, user.db, settings.json).

## Rules this project keeps
- Never handle the AQW login or password; the user signs in and clicks Sync.
- No botting or automation; never read the game's memory or network traffic; no background syncing.
- The game's screen is read only when you press the quest hotkey: one snapshot of the game window, read on this PC
  with Windows' own text recognition, never stored or sent. Nothing watches the screen in the background.
- Don't publish or bundle the guides' content (credit the author; download only on Update).
- Don't copy CptMundo's AQW-Companion code (no licence); don't extract or trace Artix game art.
- Don't show a "next skill" highlight: show the skill combo and a strategy dropdown for the chosen class.
