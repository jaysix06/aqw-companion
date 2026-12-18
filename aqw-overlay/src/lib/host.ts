// Thin wrapper over the Tauri window API, so the UI also runs in a plain
// browser (vite dev at /?view=card or /?view=panel) for quick checks.
import { useEffect, useState } from 'react';
import { invoke, isTauri } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { getCurrentWindow, LogicalSize } from '@tauri-apps/api/window';

export const inApp = isTauri();
export const view: 'card' | 'panel' = inApp
  ? (getCurrentWindow().label as 'card' | 'panel')
  : (new URLSearchParams(location.search).get('view') === 'panel' ? 'panel' : 'card');

export const hideSelf = () => { if (inApp) getCurrentWindow().hide(); };
export const startDrag = () => { if (inApp) getCurrentWindow().startDragging(); };
export const resizeSelf = (w: number, h: number) => { if (inApp) getCurrentWindow().setSize(new LogicalSize(w, h)); };
export const openPanel = () => { if (inApp) invoke('open_panel'); };

export type Hotkey = 'start' | 'resync';
export function onHotkey(fn: (k: Hotkey) => void) {
  if (!inApp) return () => {};
  const p = listen<Hotkey>('hotkey', e => fn(e.payload));
  return () => { p.then(un => un()); };
}

export interface HotkeyStatus { keys: string; action: string; ok: boolean }
export async function hotkeyStatus(): Promise<HotkeyStatus[]> {
  if (!inApp) return [
    { keys: 'Ctrl+Shift+S', action: 'Start or stop the fight timer', ok: true },
    { keys: 'Ctrl+Shift+R', action: 'Re-sync boss timers when an attack lands', ok: true },
    { keys: 'Ctrl+Shift+A', action: 'Open or close this panel', ok: true },
    { keys: 'Ctrl+Shift+Q', action: 'Look up the quest open in the game (reads the game window once)', ok: true },
  ];
  return invoke<HotkeyStatus[]>('hotkey_status');
}

/** State saved in localStorage and shared live between the card and panel windows. */
export function useShared<T>(key: string, init: T): [T, (v: T) => void] {
  const k = 'aqwc.' + key;
  const read = (): T => { try { const s = localStorage.getItem(k); return s == null ? init : JSON.parse(s); } catch { return init; } };
  const [v, setV] = useState<T>(read);
  useEffect(() => {
    const on = (e: StorageEvent) => { if (e.key === k) setV(read()); };
    addEventListener('storage', on);
    return () => removeEventListener('storage', on);
  }, [k]); // eslint-disable-line react-hooks/exhaustive-deps
  return [v, (nv: T) => { localStorage.setItem(k, JSON.stringify(nv)); setV(nv); }];
}
