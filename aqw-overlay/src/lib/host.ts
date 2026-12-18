// Thin wrapper over the Tauri API, so the UI also runs in a plain browser
// (vite dev at /?view=card or /?view=panel) for quick checks.
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { invoke, isTauri } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { getCurrentWindow, LogicalSize } from '@tauri-apps/api/window';

export const inApp = isTauri();
export const view: 'card' | 'panel' = inApp
  ? (getCurrentWindow().label as 'card' | 'panel')
  : (new URLSearchParams(location.search).get('view') === 'panel' ? 'panel' : 'card');

export const startDrag = () => { if (inApp) getCurrentWindow().startDragging(); };
let lastSize = '';
/** Resize this window; a call with the size it already has sends nothing. */
export const resizeSelf = (w: number, h: number) => {
  const s = w + 'x' + h;
  if (!inApp || s === lastSize) return;
  lastSize = s;
  getCurrentWindow().setSize(new LogicalSize(w, h));
};
export const openPanel = () => { if (inApp) invoke('open_panel'); };
/** The panel's close button: quit, or hide in the tray when Settings says so. */
export const closePanel = () => { if (inApp) invoke('close_panel'); };

type Mock = { answer: (cmd: string, args?: Record<string, unknown>) => Promise<unknown> };
/** Browser preview only: which sample module answers which command. The rest go to ./mock. */
const MOCKS: [RegExp, () => Promise<Mock>][] = !import.meta.env.DEV ? [] : [
  [/^(build_guide|owned_weapons)$/, () => import('./mock-builds')],
  [/^(gear_|extension_folder$)/, () => import('./mock-gear')],
  [/^boss_timers$|_boss_timer$/, () => import('./mock-timers')],
  [/^(guides?_|user_combos$|save_combo$|delete_combo$|boss_note$|save_boss_note$)/, () => import('./mock-guides')],
  [/^(item_sources|item_tree|item_briefs|tracked_items|track_items|untrack_item)$/, () => import('./mock-items')],
  [/^(hotkey_status|set_hotkey|dock_status|game_windows|set_dock|set_click_through|set_show_card|set_close_to_tray|app_version|check_update|install_update|autostart|set_autostart|user_kv|set_user_kv|export_user_data|import_user_data|open_folder|open_wiki)$/, () => import('./mock-app')],
];

/** A command to the Rust side; in the browser preview, sample data answers. */
export async function call<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  // The sample answers exist only in `npm run dev`: a release build never ships them.
  if (inApp || !import.meta.env.DEV) return invoke<T>(cmd, args);
  const load = MOCKS.find(([re]) => re.test(cmd))?.[1] ?? (() => import('./mock'));
  return (await load()).answer(cmd, args) as Promise<T>;
}

/** Listen to an event from the Rust side; returns the function that stops listening. */
export function listenTo<T>(event: string, fn: (payload: T) => void) {
  if (!inApp) {
    // The browser preview's sample commands send their events here (dev builds only).
    if (!import.meta.env.DEV) return () => {};
    const on = (e: Event) => fn((e as CustomEvent<T>).detail);
    addEventListener('mock:' + event, on);
    return () => removeEventListener('mock:' + event, on);
  }
  const p = listen<T>(event, e => fn(e.payload));
  return () => { p.then(un => un()); };
}

/** Browser preview only: send an event as the app would. */
export const mockEmit = (event: string, payload: unknown) => dispatchEvent(new CustomEvent('mock:' + event, { detail: payload }));

/** Browser preview only: a download's progress events, file by file, then the reading step. */
export async function mockDownload(event: string, total: number, ms = 40) {
  const wait = (n: number) => new Promise(r => setTimeout(r, n));
  for (let done = 0; done < total; done++)
    for (let part = 0; part <= 1; part += 0.1) { mockEmit(event, { stage: 'download', done, total, file: '', part }); await wait(ms); }
  mockEmit(event, { stage: 'import', done: total, total, file: '', part: 1 });
  await wait(600);
  mockEmit(event, { stage: 'done', done: total, total, file: '', part: 1 });
}

// ---------------------------------------------------------------- hotkeys

export interface HotkeyStatus { id: 'start' | 'resync' | 'mark' | 'boss' | 'panel' | 'quest'; keys: string; action: string; ok: boolean }
export const hotkeyStatus = () => call<HotkeyStatus[]>('hotkey_status');
/** Change a hotkey; null puts back its default. Returns every hotkey, or throws why not. */
export const setHotkey = (id: HotkeyStatus['id'], keys: string | null) => call<HotkeyStatus[]>('set_hotkey', { id, keys });

/** "Ctrl+Shift+KeyA" → "Ctrl+Shift+A", "Numpad1" → "Num 1". */
export const prettyKeys = (keys: string) => keys.replace(/\bKey([A-Z])\b/g, '$1').replace(/\bDigit(\d)\b/g, '$1').replace(/\bNumpad/g, 'Num ');

/** Every hotkey, kept fresh when one changes; `keys(id)` is its keys as shown. */
export function useHotkeys() {
  const [list, setList] = useState<HotkeyStatus[]>([]);
  useEffect(() => {
    const load = () => { hotkeyStatus().then(setList).catch(() => {}); };
    load();
    return listenTo('hotkeys-changed', load);
  }, []);
  return { list, setList, keys: (id: HotkeyStatus['id']) => prettyKeys(list.find(h => h.id === id)?.keys ?? '') };
}

// ---------------------------------------------------------------- saved picks and ticks

/** Keys that only pass a message from one window to the other: never saved or backed up. */
const PASSING = new Set(['goto', 'lastJoin', 'timerDraft']);
const MOVED = '__moved';

/**
 * Your picks and ticks (owned classes, Forge unlocks, card settings...), as JSON by key. user.db
 * is the only real copy (so backups have them); this is what this window has read of it. A change
 * goes to user.db, and the app tells both windows (`kv-changed`), so they stay in step.
 */
const kv = new Map<string, string>();
const subs = new Map<string, Set<() => void>>();
const notify = (key: string) => subs.get(key)?.forEach(f => f());

/** Before the first render: read your saved picks. Version 0.2.0 kept them in localStorage only; they move in once. */
export async function loadSaved() {
  if (!inApp) return;
  try {
    const saved = await invoke<Record<string, string>>('user_kv');
    const old = Object.keys(localStorage).filter(k => k.startsWith('aqwc.'));
    if (!saved[MOVED]) {
      for (const k of old) {
        const key = k.slice(5), v = localStorage.getItem(k);
        if (PASSING.has(key) || v == null) continue;
        saved[key] = v;
        await invoke('set_user_kv', { key, value: v });
      }
      await invoke('set_user_kv', { key: MOVED, value: '1' });
    }
    for (const k of old) localStorage.removeItem(k);
    for (const [k, v] of Object.entries(saved)) if (k !== MOVED) kv.set(k, v);
  } catch { /* start with nothing picked */ }
  listenTo<{ key: string; value: string | null }>('kv-changed', ({ key, value }) => {
    if ((kv.get(key) ?? null) === value) return;
    if (value == null) kv.delete(key); else kv.set(key, value);
    notify(key);
  });
}

/** Set a shared value from outside a component (both windows see it). */
export function setShared<T>(key: string, value: T) {
  const json = JSON.stringify(value);
  if (kv.get(key) === json) return;
  kv.set(key, json);
  notify(key);
  if (inApp) invoke('set_user_kv', { key, value: json, save: !PASSING.has(key) }).catch(() => {});
}

/** State shared live between the card and panel windows, and saved in user.db. */
export function useShared<T>(key: string, init: T): [T, (v: T) => void] {
  const initRef = useRef(init);
  const subscribe = useCallback((f: () => void) => {
    let set = subs.get(key);
    if (!set) subs.set(key, (set = new Set()));
    set.add(f);
    return () => { set.delete(f); };
  }, [key]);
  const json = useSyncExternalStore(subscribe, () => kv.get(key));
  const value = useMemo<T>(() => {
    if (json == null) return initRef.current;
    try { return JSON.parse(json); } catch { return initRef.current; }
  }, [json]);
  // A stable setter, so effects and memos that use it don't rerun on every render.
  const set = useCallback((v: T) => setShared(key, v), [key]);
  return [value, set];
}
