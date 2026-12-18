// Docking the card beside the game window and the click-through lock. The Rust side does
// the work (it reads only window titles, programs and positions); this is the switches.
import { useCallback, useEffect, useState } from 'react';
import { call, listenTo } from './host';

export interface GameWindow { id: number; title: string; process: string }
export interface DockStatus {
  dock: boolean; click_through: boolean; following: GameWindow | null; wanted: string | null;
  /** The boss card is turned on. */
  show_card: boolean;
  /** The panel's close button hides it in the tray instead of quitting. */
  close_to_tray: boolean;
}

export const dockApi = {
  status: () => call<DockStatus>('dock_status'),
  windows: () => call<GameWindow[]>('game_windows'),
  set: (on: boolean, window?: GameWindow | null) => call<DockStatus>('set_dock', { on, window: window ?? null, pick: window !== undefined }),
  clickThrough: (on: boolean) => call<DockStatus>('set_click_through', { on }),
  showCard: (on: boolean) => call<DockStatus>('set_show_card', { on }),
  closeToTray: (on: boolean) => call<DockStatus>('set_close_to_tray', { on }),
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
    setShowCard: async (on: boolean) => setStatus(await dockApi.showCard(on)),
    setCloseToTray: async (on: boolean) => setStatus(await dockApi.closeToTray(on)),
  };
}
