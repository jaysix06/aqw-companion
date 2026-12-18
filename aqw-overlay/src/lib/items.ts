// Ways to get an item, its materials, and your farming list.
import { invoke } from '@tauri-apps/api/core';
import { useCallback, useEffect, useState } from 'react';
import { inApp } from './host';
import { listenTo } from './guides';

export type SourceKind = 'merge' | 'quest' | 'drop' | 'map' | 'other' | 'shop';
export interface Need { name: string; slug: string | null; qty: number; dropped_by: string[]; item_id: number | null }
export interface Source {
  kind: SourceKind; name: string; slug: string | null; map: string | null; join: string | null;
  qty: number; daily: boolean; random: boolean; needs: Need[]; from_wiki: boolean;
}
/** wiki: 'later' when only the downloaded data was read (asked with wiki = false). */
export interface ItemSources { sources: Source[]; wiki: 'saved' | 'stale' | 'missing' | 'later' }
export interface Node { name: string; slug: string | null; item_id: number | null; qty: number; how: string | null; map: string | null; join: string | null; children: Node[] }
export interface ItemTree { tree: Node; leaves: Node[] }
export interface Brief { id: number; how: string | null; map: string | null; join: string | null }
export interface Tracked { slug: string; item_id: number | null; name: string; target: number; have: number; for_item: string | null; added?: string }

const mock = () => import('./mock-items');
const call = async <T>(cmd: string, args?: Record<string, unknown>): Promise<T> =>
  inApp ? invoke<T>(cmd, args) : (await mock()).answer(cmd, args) as T;

export const items = {
  sources: (id: number, wiki = true) => call<ItemSources>('item_sources', { id, wiki }),
  /** The downloaded data's places at once, then again with the wiki page's added. */
  sourcesInTwo(id: number, show: (s: ItemSources) => void, failed: () => void): () => void {
    let live = true;
    let shown = false;
    items.sources(id, false).then(s => { if (live) { shown = true; show(s); } }).catch(() => {})
      .then(() => items.sources(id, true)).then(s => live && show(s)).catch(() => { if (live && !shown) failed(); });
    return () => { live = false; };
  },
  tree: (id: number) => call<ItemTree | null>('item_tree', { id }),
  briefs: (ids: number[]) => call<Brief[]>('item_briefs', { ids }),
  tracked: () => call<Tracked[]>('tracked_items'),
  /** Add to the list; one already there keeps its count and takes the higher target. */
  track: (list: Tracked[]) => call<void>('track_items', { items: list, replace: false }),
  /** Set the target and count exactly. */
  set: (t: Tracked) => call<void>('track_items', { items: [t], replace: true }),
  untrack: (slug: string) => call<void>('untrack_item', { slug }),
};

export const SOURCE_ICON: Record<SourceKind, string> = { merge: 'bag', quest: 'guide', drop: 'boss', map: 'wiki', other: 'guide', shop: 'bag' };

/** Your farming list with a one-line "how to get it" for each, shared by both windows. */
export function useFarm() {
  const [list, setList] = useState<Tracked[]>([]);
  const [briefs, setBriefs] = useState<Record<number, Brief>>({});
  const load = useCallback(async () => {
    try {
      const l = await items.tracked();
      setList(l);
      const ids = l.map(t => t.item_id).filter((x): x is number => x != null);
      if (ids.length) {
        const b = await items.briefs(ids);
        setBriefs(Object.fromEntries(b.map(x => [x.id, x])));
      }
    } catch { /* the list stays as it was */ }
  }, []);
  useEffect(() => { load(); return listenTo('user-changed', load); }, [load]);
  const after = <A extends unknown[]>(f: (...a: A) => Promise<void>) => async (...a: A) => { await f(...a); await load(); };
  return {
    list, briefs, load,
    track: after(items.track), set: after(items.set), untrack: after(items.untrack),
    bySlug: (slug: string) => list.find(t => t.slug === slug),
  };
}
export type Farm = ReturnType<typeof useFarm>;
