# AQW Companion: handoff notes

Read PLAN.md first (the approved plan). This file says where the work stands.

## Layout of this folder
- `aqw-overlay/` - the app: Rust + Tauri 2 backend in `src-tauri/`, React/Vite/TS UI in `src/`,
  browser extension source in `extension/`, built app in `build/aqw-companion.exe` and the installer
  `build/AQW Companion_0.1.0_x64-setup.exe`.
- `README.md` - for the player: install, first run, sync, timers, docking, data, credits.
- `extension/` - not in git: the folder the app writes the extension to (Sync > set up writes
  Documents\AQW Companion\extension, which is this folder on the dev PC). The source is `aqw-overlay/extension/`.
  After changing it, bump the version in `manifest.json`, rebuild the app, write the files out again and reload it
  in chrome://extensions. The popup compares the manifest on disk with the one Chrome loaded.

## Steps
| # | Step | Status |
|---|---|---|
| 0 | Mockup | Done |
| 1 | Shell (card + panel, hotkeys, tray) | Done; still to be checked beside the game |
| 2 | Database and wiki | Done. The Search page (Items and Wiki merged) shows short cards (quest, quest page, map, item) built from the data, with a copy button per /join and "Here" for the quest's own map; the wiki's own page is folded under them |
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
and `node tools/make-pixel.cjs` (the window corners and the pixel frames of buttons, tabs, keys, toggles, sliders and the
warning timer, in `public/pixel/`), both from `aqw-overlay/`. The window border itself is plain CSS (`.win` in styles.css).

## Releases and updates
- Public repo: https://github.com/jaysix06/aqw-companion. The app's **Check for updates** (Settings > About; also at start if you turn that on, check only) reads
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
- Wiki links from the game: the game opens them in the default browser. Extension 0.1.7 (only when you tick it in its popup; off by default) watches for AQW Wiki pages
  handed in from outside the browser (webNavigation transition `start_page`, older Chrome `auto_toplevel`), POSTs the
  address to the receiver's `/wiki`, and closes the tab when the app answers ok. Typed, bookmarked and clicked wiki pages
  are left alone, and so is a page the app opens itself (`open_wiki`, marked `#aqwc-open`). The W button on a quest opens `/search:site/a/p/q/<quest name>` (the wiki's search is down), which
  the app reads as the quest's name. `aqw-companion.exe <wiki address>` does the same (cards.rs `wiki_link`).
- Test builds (`--features e2e`) can move the receiver with `AQWC_PORT`, to run beside the real app.
- The quest hotkey, Ctrl+Shift+Q by default (`read_quest` in lib.rs): hides the panel if it's open, copies the game window's area of the screen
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
- Enhancement unlocks and hand-ticked checklist lines are shared picks (`unlocked`, `stepsDone`), like hand-marked
  owned classes (`ownedClasses`). Forge's "Tick up to" ticks every enhancement the checklist reaches by that band.
- Boss timers: the guides give almost no fixed timings (most attacks follow HP marks or messages), so timers are
  entered per boss on Bosses > Timers (user.db `boss_timers`). The re-sync hotkey (F9) re-syncs: the attack due nearest to now
  (within half its period, 10s for a one-off) is taken to have just landed and the fight clock moves to match. The
  record hotkey (F10) marks landings; `fromMarks` in timers.ts turns them into first/every (a gap about twice the
  shortest counts as a missed press) and hands a `timerDraft` to the panel's Timers tab. The warning beep is Web Audio
  (sound.ts); both windows get `--autoplay-policy=no-user-gesture-required` so it plays on the never-clicked card.
- Docking (`src-tauri/src/dock.rs`) reads only other windows' titles, programs and positions. It prefers a program
  named like "Artix", then a title with AQWorlds / AdventureQuest Worlds. Docking and click-through are saved in
  `settings.json` in the app data folder; the tray has a click-through tick to undo it.
- Automatic boss pick: any "/join" copied with a Copy button writes `aqwc.lastJoin`; the card switches to the boss
  whose room matches (instance number ignored).
- App data lives in `%APPDATA%\dev.personal.aqw-companion\` (data.db, cache.db, guides.db, user.db, settings.json).
  The downloaded `dataset\*.json` (~50 MB) and `guides\*.xlsx` (~20 MB) are deleted once imported (and at start-up
  when an older version left them). The `#[ignore]` real-data tests take their paths from env vars: keep your own
  copy of the files somewhere else for them.
- Speed rules: commands that touch a database or file are `#[tauri::command(async)]` (off the main thread). The card
  loads only your classes (`gear_items` with `classes`) and no weapon ranking (`useBuilds(false)`); its fight clock
  ticks inside `FightRows` only. Each window loads only its own code (main.tsx imports Card or Panel), and the
  sample data (`mock*.ts`) is left out of release builds.

## Rules this project keeps
- Never handle the AQW login or password; the user signs in and clicks Sync.
- No botting or automation; never read the game's memory or network traffic; no background syncing.
- The game's screen is read only when you press the quest hotkey: one snapshot of the game window, read on this PC
  with Windows' own text recognition, never stored or sent. Nothing watches the screen in the background.
- Don't publish or bundle the guides' content (credit the author; download only on Update).
- Don't copy CptMundo's AQW-Companion code (no licence); don't extract or trace Artix game art.
- Don't show a "next skill" highlight: show the skill combo and a strategy dropdown for the chosen class.

## Hotkeys, your data, the log

- Hotkeys: `HOTKEYS` in lib.rs holds each one's id, default keys and label. Defaults: start F8, re-sync F9, record F10, next boss F7, panel
  Ctrl+Shift+A, quest Ctrl+Shift+Q. Changed keys are saved in settings.json (`hotkeys`) and set with `set_hotkey`,
  which keeps the old keys if another app holds the new ones. A key on its own must be an F key, number pad key or
  a navigation key (`lone_ok`), so a hotkey never takes a skill key or a typed letter.
- Your picks and ticks (`useShared` in host.ts) live only in user.db's `kv` table, so backups have them. Each
  window reads them once (`loadSaved()`, before the first render); `set_user_kv` saves a change and emits `kv-changed`
  to both windows. `goto`, `lastJoin` and `timerDraft` only pass messages between the windows (`save: false`). The
  first run after an upgrade moves any old localStorage copy in, then clears it.
- Backups: Settings > Data > Your data writes Documents\AQW Companion\backups\aqw-companion-backup-DATE.json with
  every user.db table plus settings.json. Restore replaces them and both windows reload.
- Log: `log.rs` writes %LOCALAPPDATA%\dev.personal.aqw-companion\logs\aqw-companion.log (kept under 1 MB, one old copy):
  start-up, panics, failed downloads, update errors, hotkeys another app holds, receiver errors.
- Start with Windows: tauri-plugin-autostart, started with `--autostart`, which keeps the card hidden in the tray.
