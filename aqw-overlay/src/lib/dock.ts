// Docking the card beside the game window and the click-through lock. The Rust side does
// the work (it reads only window titles, programs and positions); this is the switches.
import { invoke } from '@tauri-apps/api/core';
import { useCallback, useEffect, useState } from 'react';
import { inApp } from './host';
import { listenTo } from './guides';

export interface GameWindow { id: number; title: string; process: string }
export interface DockStatus { dock: boolean; click_through: boolean; following: GameWindow | null; wanted: string | null }

// Browser preview: a pretend launcher window, so the switches can be tried.
const sample: GameWindow[] = [
  { id: 1, title: 'Artix Game Launcher', process: 'Artix Game Launcher.exe' },
  { id: 2, title: 'Notes - Notepad', process: 'notepad.exe' },
];
let preview: DockStatus = { dock: false, click_through: false, following: null, wanted: null };

export const dockApi = {
  status: (): Promise<DockStatus> => inApp ? invoke('dock_status') : Promise.resolve(preview),
  windows: (): Promise<GameWindow[]> => inApp ? invoke('game_windows') : Promise.resolve(sample),
  set: (on: boolean, window?: GameWindow | null): Promise<DockStatus> => inApp
    ? invoke('set_dock', { on, window: window ?? null, pick: window !== undefined })
    : Promise.resolve(preview = { ...preview, dock: on, following: on ? (window ?? sample[0]) : null, wanted: window?.title ?? preview.wanted }),
  clickThrough: (on: boolean): Promise<DockStatus> => inApp
    ? invoke('set_click_through', { on })
    : Promise.resolve(preview = { ...preview, click_through: on }),
};

/** Dock status, refreshed when the app reports a change and every few seconds while shown. */
export function useDock(active: boolean) {
  const [status, setStatus] = useState<DockStatus | null>(null);
  const [list, setList] = useState<GameWindow[]>([]);
  const load = useCallback(() => { dockApi.status().then(setStatus).catch(() => {}); }, []);
  const loadList = useCallback(() => { dockApi.windows().then(setList).catch(() => {}); }, []);
  useEffect(() => {
    if (!active) return;
    load(); loadList();
    const off = listenTo('dock-changed', load);
    const iv = setInterval(load, 3000);
    return () => { off(); clearInterval(iv); };
  }, [active, load, loadList]);
  return {
    status, list, loadList,
    setDock: async (on: boolean, w?: GameWindow | null) => setStatus(await dockApi.set(on, w)),
    setClickThrough: async (on: boolean) => setStatus(await dockApi.clickThrough(on)),
  };
}
