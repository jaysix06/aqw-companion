// Browser-preview stand-in for the app shell: hotkeys, docking, updates, start with
// Windows and backups. Never used inside the app.
import type { HotkeyStatus } from './host';
import type { DockStatus, GameWindow } from './dock';

const windows: GameWindow[] = [
  { id: 1, title: 'Artix Game Launcher', process: 'Artix Game Launcher.exe' },
  { id: 2, title: 'Notes - Notepad', process: 'notepad.exe' },
];
let dock: DockStatus = { dock: false, click_through: false, following: null, wanted: null, show_card: true, close_to_tray: false };
const DEFAULTS: Record<HotkeyStatus['id'], string> = { start: 'F8', resync: 'F9', mark: 'F10', boss: 'F7', panel: 'Ctrl+Shift+KeyA', quest: 'Ctrl+Shift+KeyQ' };
let keys: HotkeyStatus[] = [
  { id: 'start', keys: 'F8', action: 'Start or stop the fight timer', ok: true },
  { id: 'resync', keys: 'F9', action: 'Re-sync boss timers when an attack lands', ok: true },
  { id: 'mark', keys: 'F10', action: 'Record a timer: press each time the attack lands', ok: true },
  { id: 'boss', keys: 'F7', action: 'Switch the card to your next recent boss', ok: true },
  { id: 'panel', keys: 'Ctrl+Shift+KeyA', action: 'Open or close this panel', ok: true },
  { id: 'quest', keys: 'Ctrl+Shift+KeyQ', action: 'Look up the quest open in the game', ok: true },
];
let boot = false;

export async function answer(cmd: string, a: Record<string, unknown> = {}): Promise<unknown> {
  switch (cmd) {
    case 'hotkey_status': return keys;
    case 'set_show_card': dock = { ...dock, show_card: !!a.on }; return dock;
    case 'set_close_to_tray': dock = { ...dock, close_to_tray: !!a.on }; return dock;
    case 'set_hotkey': {
      const id = a.id as HotkeyStatus['id'];
      const k = (a.keys as string | null) ?? DEFAULTS[id];
      if (/^(Shift\+)?(Key[A-Z]|Digit\d|Escape)$/.test(k)) throw new Error('On its own, use an F key or a number pad key. Otherwise hold Ctrl or Alt with it.');
      if (keys.some(h => h.id !== id && h.keys === k)) throw new Error('Another hotkey already uses those keys.');
      keys = keys.map(h => (h.id === id ? { ...h, keys: k, ok: true } : h));
      return keys;
    }
    case 'dock_status': return dock;
    case 'game_windows': return windows;
    case 'set_dock': {
      const w = a.window as GameWindow | null;
      return (dock = { ...dock, dock: !!a.on, following: a.on ? (w ?? windows[0]) : null, wanted: w?.title ?? dock.wanted });
    }
    case 'set_click_through': return (dock = { ...dock, click_through: !!a.on });
    case 'app_version': return '0.2.0';
    case 'check_update': await new Promise(r => setTimeout(r, 400)); return { current: '0.2.0', version: '0.2.1', notes: 'Sample notes for the preview.', date: null };
    case 'install_update': return null;
    case 'autostart': return boot;
    case 'set_autostart': return (boot = !!a.on);
    case 'user_kv': return {};
    case 'set_user_kv': case 'import_user_data': case 'open_folder': case 'open_wiki': return null;
    case 'export_user_data': return 'C:\\Users\\you\\Documents\\AQW Companion\\backups\\aqw-companion-backup-2026-12-18.json';
  }
  throw new Error('unknown command ' + cmd);
}
