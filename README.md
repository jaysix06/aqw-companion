# AQW Companion

A side card and panel that sit beside AdventureQuest Worlds while you play. The card shows the boss you're
fighting, your class's skill combo and gear setup, and countdowns for boss attacks. The panel holds the full guides,
an offline wiki, where to get items, and builds ranked from gear you own.

It never reads the game's memory or network traffic, never presses keys and never plays for you. It looks at the game's screen only when you press the quest hotkey: one snapshot, read on this PC and thrown away.

## Install

1. Download `AQW-Companion_x.y.z_x64-setup.exe` from the
   [latest release](https://github.com/jaysix06/aqw-companion/releases/latest) and run it. It installs for your
   Windows account only, so it doesn't ask for admin rights. It adds AQW Companion to the Start menu.
2. Start AQW Companion. Its window opens like any app's, and an icon appears in the system tray (near the clock).

Windows 10 and 11 only. The app needs Microsoft Edge WebView2, which Windows 11 already has; on Windows 10 the
installer fetches it if it's missing.

## First run

1. **Download both.** The panel opens on a welcome screen; click **Download both** (or **Download both** on the card).
   It gets the class and boss guides from Google Sheets, then the wiki data from AQWikiTools on GitHub. The guides fill
   the card and the Bosses and Classes pages; the wiki data powers Search and the weapon rankings in Builds.
2. **Sync your gear** (optional, for Builds and "owned" marks). See below.

The downloads happen only when you click them. Update either one later in **Settings > Data**.

## Using it

**The card** stays on top beside the game. It's on unless you untick it on the welcome screen; turn it on or off in
**Settings > General**, or with **Boss card** on the tray icon's menu.
- Click the boss name to change boss: your recent bosses come first. **F7** switches to the next of them. Copying a
  boss's `/join` from the panel also switches the card to that boss.
- Pick your class and strategy from the two dropdowns; the card shows the combo and the gear setup.
- **F8** starts or stops the fight timer. During a fight the attack due next is shown big at the top, turning red just
  before it lands, and the gear rows fold into one line; click it to see them.
- **F9** re-syncs: press it the moment a boss attack lands, and the attack timers line up with it. If the boss has no
  timers, it restarts the fight clock. The card's **Restart clock** button sets the clock back to 0:00.
- **F10** records a timer: during a fight, press it each time the attack lands. Stop the fight and click **Save**; the
  panel opens on Bosses > Timers with the times filled in, to name it. A press you miss doesn't throw it off.
- The card beeps when an attack's warning starts, and a higher pair when it lands. Turn it off or change its volume in
  **Settings > Card**.
- **Ctrl+Shift+Q** looks up the quest you have open in the game. It takes one snapshot of the game window, reads the
  quest's title and required items with Windows' own text recognition, and opens that quest in the panel: its map with a
  /join button, and where to get each item. The snapshot is read on your PC and thrown away.
- Change any hotkey in **Settings > Hotkeys**: click its keys, then press the new ones. On its own a hotkey has to be an
  F key or a number pad key, so it can't take a skill key or a letter you type in chat.
- The card's red X turns the card off. Turn it back on in Settings or from the tray icon (**Boss card**).

**The panel** is the main window. Its red X quits the app, unless **Close to tray** is on in **Settings > General**;
then it hides in the tray and the hotkeys keep working. **Ctrl+Shift+A** (or the tray icon) opens and hides it. **Ctrl+F** jumps to its search box, and
**Q** and **E** step through the tabs. Its pages:
- **Bosses**: mechanics, class ratings, group setups, your timers and your notes for each boss.
- **Classes**: combos and strategies from the classes guide.
- **Search**: items, quests, maps, shops and wiki pages in one search, with your farming list and the wiki pages
  saved for offline use. An item shows every way to get it, its merge materials and its wiki page.
- **Builds**: the best setup you can use now, the Forge checklist, your weapons ranked, what to farm next, and the
  best owned class for each boss.
- **Settings**: card options, hotkeys, gear sync, data and backups, and About (version, updates, the log). The search box finds
  a setting by name.

### Boss timers

The guides give few fixed timings: most attacks come at an HP mark or after a message. So you set timers yourself:
time a fight once, then go to **Bosses > Timers** and enter when each attack first comes and how often it repeats.
Or record it on the card with F10 (above).
In the fight, start the timer with F8 as the fight begins. A row turns red during its warning time. If
the timers drift, press F9 when an attack lands.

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

1. In the panel, open **Settings > Gear sync** and click **Get extension**. It saves the extension to
   `Documents\AQW Companion\extension` and opens that folder.
2. In Chrome or Edge, open `chrome://extensions` (or `edge://extensions`), turn on **Developer mode**, click
   **Load unpacked** and pick that folder. Pin **AQW Companion Sync** to the toolbar.
3. Copy the pairing code from the same tab, click the extension, paste the code, and click **Open Inventory page**.
4. Sign in, wait for your items to show, then click **Sync** in the extension.

Sync again whenever your inventory changes; nothing syncs in the background. You can also use **Import a saved list** on
that tab with a JSON file the extension saved.

## Your data

Everything is stored on your PC in `%APPDATA%\dev.personal.aqw-companion\`: the wiki data, the guides, saved wiki
pages, your synced gear, notes, timers and settings. The only network use is the downloads you click (Google
Sheets, the wiki data on GitHub, wiki pages you open, and Check for updates) and the sync, which goes from the extension to the app on
`127.0.0.1` only.

## Updates

The app never installs an update by itself. In **Settings > About**, click **Check for updates**: it asks GitHub for the newest
release, and if there is one, **Install and restart** downloads it, checks its signature, and installs it over your
copy. Your data stays. You can also turn on **Check for updates when the app starts**: it only asks GitHub and tells
you when there is a newer version.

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
