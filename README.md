# AQW Companion

A side card and panel that sit beside AdventureQuest Worlds while you play. The card shows the boss you're
fighting, your class's skill combo and gear setup, and countdowns for boss attacks. The panel holds the full guides,
an offline wiki, where to get items, and builds ranked from gear you own.

It never reads the game's memory or network traffic, never presses keys and never plays for you. It looks at the game's screen only when you press the quest hotkey: one snapshot, read on this PC and thrown away.

## Install

1. Download `AQW-Companion_x.y.z_x64-setup.exe` from the
   [latest release](https://github.com/jaysix06/aqw-companion/releases/latest) and run it. It installs for your
   Windows account only, so it doesn't ask for admin rights. It adds AQW Companion to the Start menu.
2. Start AQW Companion. The card appears on screen, and an icon appears in the system tray (near the clock).

Windows 10 and 11 only. The app needs Microsoft Edge WebView2, which Windows 11 already has; on Windows 10 the
installer fetches it if it's missing.

## First run

1. **Download the guides.** On the card, click **Download guides** (about 20 MB from Google Sheets). This fills the
   card and the Bosses and Classes pages.
2. **Download the wiki data.** Press **Ctrl+Shift+A** to open the panel, go to **Settings > Data**, and click
   **Download** next to Wiki data. This powers Items, Wiki and the weapon rankings in Builds.
3. **Sync your gear** (optional, for Builds and "owned" marks). See below.

Both downloads happen only when you click them. Click **Update** on the same rows later to get newer versions.

## Using it

**The card** stays on top beside the game.
- Click the boss name to change boss. Copying a boss's `/join` from the panel also switches the card to that boss.
- Pick your class and strategy from the two dropdowns; the card shows the combo and the gear setup.
- **Ctrl+Shift+S** starts or stops the fight timer.
- **Ctrl+Shift+R** re-syncs: press it the moment a boss attack lands, and the attack timers line up with it.
- **Ctrl+Shift+Q** looks up the quest you have open in the game. It takes one snapshot of the game window, reads the
  quest's title and required items with Windows' own text recognition, and opens that quest in the panel: its map with a
  /join button, and where to get each item. The snapshot is read on your PC and thrown away.
  If the boss has no timers, it restarts the fight clock.
- The red X hides the card. Bring it back from the tray icon (**Show card**).

**The panel** opens and closes with **Ctrl+Shift+A** (or from the tray icon). Its pages:
- **Bosses**: mechanics, class ratings, group setups, your timers and your notes for each boss.
- **Classes**: combos and strategies from the classes guide.
- **Items**: where an item comes from and what it needs, with a farming list.
- **Wiki**: search the AQW wiki; pages you open are kept for offline use.
- **Builds**: the best setup you can use now, the Forge checklist, your weapons ranked, what to farm next, and the
  best owned class for each boss.
- **Sync**: your gear sync and pairing code.
- **Settings**: card options, hotkeys and data.

### Boss timers

The guides give few fixed timings: most attacks come at an HP mark or after a message. So you set timers yourself:
time a fight once, then go to **Bosses > Timers** and enter when each attack first comes and how often it repeats.
In the fight, start the timer with Ctrl+Shift+S as the fight begins. A row turns red during its warning time. If
the timers drift, press Ctrl+Shift+R when an attack lands.

### Docking and click-through

In **Settings > Overlay**:
- **Dock beside the game** keeps the card at the game window's right edge and moves it when the game moves. It
  finds the Artix Games Launcher by itself, or you can pick the window. The game must be windowed or borderless.
  On a maximized game the card sits just inside the game's right edge.
- **Let clicks pass through the card** makes the card ignore the mouse, for a card over the game. Turn it off here
  or with **Clicks pass through the card** on the tray icon's menu.

## Syncing your gear

The app learns what you own from your AQW Account Manager page, through a small browser extension. You sign in
yourself; the app never sees your login.

1. In the panel, open **Sync** and click **Get extension**. It saves the extension to
   `Documents\AQW Companion\extension` and opens that folder.
2. In Chrome or Edge, open `chrome://extensions` (or `edge://extensions`), turn on **Developer mode**, click
   **Load unpacked** and pick that folder. Pin **AQW Companion Sync** to the toolbar.
3. Copy the pairing code from the Sync page, click the extension, paste the code, and click **Open Inventory page**.
4. Sign in, wait for your items to show, then click **Sync** in the extension.

Sync again whenever your inventory changes; nothing syncs in the background. You can also use **Import a saved list** on
the Sync page with a JSON file the extension saved.

## Your data

Everything is stored on your PC in `%APPDATA%\dev.personal.aqw-companion\`: the wiki data, the guides, saved wiki
pages, your synced gear, notes, timers and settings. The only network use is the downloads you click (Google
Sheets, the wiki data on GitHub, wiki pages you open, and Check for updates) and the sync, which goes from the extension to the app on
`127.0.0.1` only.

## Updates

The app never updates by itself. In **Settings > Data**, click **Check for updates**: it asks GitHub for the newest
release, and if there is one, **Install and restart** downloads it, checks its signature, and installs it over your
copy. Your data stays.

## Uninstall

Use **Settings > Apps > Installed apps > AQW Companion > Uninstall** in Windows. Your data folder stays unless you
tick the box to delete it in the uninstaller.

## Credits

- **Simplified Classes Guide** and **Simplified Bosses Guide**, by AQW players. The app downloads them from Google
  Sheets when you click Download and reads them on your PC for personal use; their content isn't included in the
  app. Report mistakes in the guides through the feedback thread linked in Settings > Data.
- **AQWikiTools** by R41CY: item, quest and map data (MIT licence).
- **AQW Wiki** contributors: wiki pages and the text behind the data (CC BY-SA 3.0).
- **Fondamento** by Astigmatic: the title font (SIL Open Font Licence).

AdventureQuest Worlds belongs to Artix Entertainment. This is an unofficial fan project and isn't made by or
connected to Artix. The pixel icons and frame are original.

## Building from source

Needs Node.js, Rust (MSVC toolchain) and the Visual Studio C++ build tools. From `aqw-overlay/`:

```powershell
npm install
npx tauri build
```

The installer lands in `src-tauri/target/release/bundle/nsis/` and the app in `src-tauri/target/release/`.
To publish a release that installed copies can update to, bump the version in `src-tauri/tauri.conf.json`,
`src-tauri/Cargo.toml` and `package.json`, commit and push, then run
`node tools/release.cjs "What changed."`. It needs the update signing key (see `HANDOFF.md`).
`npm run dev` previews the interface in a browser with sample data. Rust tests: `cargo test --lib` in `src-tauri/`.
See `HANDOFF.md` for how the project is put together.
