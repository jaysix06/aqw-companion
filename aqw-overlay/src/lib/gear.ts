// Your synced inventory and bank, and how it marks things as owned around the app.
import { invoke } from '@tauri-apps/api/core';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { inApp } from './host';
import { key, listenTo } from './guides';

export interface GearItem { name: string; kind: string; count: number; bank: boolean; ac: boolean; member: boolean; added: string | null }
export interface GearStatus {
  synced: string | null; source: string | null; total: number; bank: number; kinds: [string, number][];
  reported_total: number | null; code: string; port: number; receiver: string | null;
}

const mock = () => import('./mock-gear');
const call = async <T>(cmd: string, args?: Record<string, unknown>): Promise<T> =>
  inApp ? invoke<T>(cmd, args) : (await mock()).answer(cmd, args) as T;

export const gearApi = {
  status: () => call<GearStatus>('gear_status'),
  items: () => call<GearItem[]>('gear_items'),
  import: (text: string, source: string) => call<GearStatus>('gear_import', { text, source }),
  clear: () => call<void>('gear_clear'),
  newCode: () => call<string>('gear_new_code'),
  extensionFolder: () => call<string>('extension_folder'),
};

/** "Necrotic Sword of Doom (Sword)" → "Necrotic Sword of Doom": the wiki adds the type, the game doesn't. */
const base = (name: string) => name.replace(/\s*\([^()]*\)\s*$/, '');

/** Everything synced, with lookups by item or class name. Reloads in both windows after a sync. */
export function useGear() {
  const [status, setStatus] = useState<GearStatus | null>(null);
  const [items, setItems] = useState<GearItem[]>([]);
  const load = useCallback(async () => {
    try { const [s, i] = await Promise.all([gearApi.status(), gearApi.items()]); setStatus(s); setItems(i); } catch { /* keep what we had */ }
  }, []);
  useEffect(() => { load(); return listenTo('gear-changed', load); }, [load]);

  const counts = useMemo(() => {
    const m = new Map<string, number>();
    for (const i of items) { const k = key(i.name); m.set(k, (m.get(k) ?? 0) + i.count); }
    return m;
  }, [items]);
  const classKeys = useMemo(() => items.filter(i => /class/i.test(i.kind)).flatMap(i => [key(i.name), key(base(i.name))]), [items]);

  /** How many you have in all (inventory and bank), or null when it isn't in your synced gear. */
  const haveOf = useCallback((name: string): number | null => {
    if (!items.length) return null;
    return counts.get(key(name)) ?? counts.get(key(base(name))) ?? null;
  }, [counts, items.length]);

  return { status, items, synced: !!status?.synced, classKeys, haveOf, load };
}
export type Gear = ReturnType<typeof useGear>;

/** "2026-12-17T08:30:00Z" → "17 Dec, 4:30 pm" in your own time. */
export const syncedAt = (iso: string | null | undefined) => {
  if (!iso) return '';
  const d = new Date(iso);
  if (isNaN(+d)) return iso;
  return d.toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', hour12: true });
};
