// Typed calls into the Rust data store. In a plain browser (UI preview) a small
// built-in sample answers instead, so the screens can be checked without the app.
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { inApp } from './host';

export interface Status { ready: boolean; updated: string | null; items: number; quests: number; locations: number; shops: number; saved_pages: number; busy: boolean }
export interface Progress { stage: 'download' | 'import' | 'done' | 'failed'; done: number; total: number; file: string }
export type Kind = 'item' | 'class' | 'quest' | 'location' | 'shop' | 'page';
export interface Hit { kind: Kind; id: number; name: string; detail: string; slug: string }
export interface Ingredient { name: string; slug: string | null; qty: number }
export interface QuestRef { id: number; quest: string; page: string; page_slug: string; location: string | null; qty: number; random: boolean; daily: boolean }
export interface ShopRef { shop: string; slug: string; location: string | null; ingredients: Ingredient[] }
export interface ItemDetail {
  id: number; name: string; slug: string; category: string; description: string | null;
  price_kind: string | null; price: string | null; source: string | null; source_slug: string | null;
  damage: string | null; bonus_pct: number | null; bonus_vs: string | null; tags: string[];
  recipe: Ingredient[]; rewarded_by: QuestRef[]; sold_in: ShopRef[]; drop_rate: string | null;
}
export interface LocationDetail { name: string; slug: string; join_cmd: string | null; room_limit: number | null; monsters: string[]; shops: string[] }
export interface WikiPage { slug: string; title: string; html: string; saved: string; stale: boolean }
export interface SavedPage { slug: string; title: string; saved: string }
export interface Place { monster: string; map: string | null; join: string | null }
/** An item a quest asks for or gives. */
export interface Thing {
  name: string; slug: string | null; item_id: number | null; qty: number; badges: string[]; category: string | null;
  dropped_by: string[]; drops: Place[]; random: boolean;
}
export interface QuestCard {
  id: number; name: string; page: string; page_slug: string; map: string | null; map_slug: string | null; join: string | null;
  npc: string | null; requirements: string | null; gold: number | null; exp: number | null; badges: string[]; needs: Thing[]; rewards: Thing[];
}
export interface QuestLine { id: number; name: string; map: string | null; join: string | null; badges: string[] }
export interface QuestPage { name: string; slug: string; quests: QuestLine[] }
export interface Link { name: string; slug: string | null }
export interface MapCard {
  id: number; name: string; slug: string; join: string | null; room_limit: number | null; badges: string[];
  monsters: Link[]; shops: Link[]; npcs: Link[]; quest_pages: Link[]; access: string[];
}
/** Where a wiki address leads: a hit to open, or words to search for. */
export interface LinkTarget { hit: Hit | null; query: string | null }

const mock = () => import('./mock');
const call = async <T>(cmd: string, args?: Record<string, unknown>): Promise<T> =>
  inApp ? invoke<T>(cmd, args) : (await mock()).answer(cmd, args) as T;

export const data = {
  status: () => call<Status>('data_status'),
  update: () => call<Status>('data_update'),
  search: (q: string) => call<Hit[]>('search', { q, limit: 80 }),
  item: (id: number) => call<ItemDetail | null>('item_detail', { id }),
  location: (id: number) => call<LocationDetail | null>('location_detail', { id }),
  findSlug: (slug: string) => call<Hit | null>('find_slug', { slug }),
  wiki: (slug: string, refresh = false) => call<WikiPage>('wiki_page', { slug, refresh }),
  saved: () => call<SavedPage[]>('saved_pages'),
  quest: (id: number) => call<QuestCard | null>('quest_card', { id }),
  questPage: (slug: string) => call<QuestPage | null>('quest_page', { slug }),
  map: (id: number) => call<MapCard | null>('map_card', { id }),
  /** null when the address isn't the AQW Wiki. */
  openLink: (url: string) => call<LinkTarget | null>('open_link', { url }),
  /** The wiki address the app was started with, once. */
  takeLink: () => call<string | null>('take_link'),
};

/** An AQW Wiki address, as the game opens it. */
export const isWikiUrl = (s: string) => /^\s*(https?:\/\/)?(www\.)?aqwwiki\.wikidot\.com\//i.test(s);

/** What Ctrl+Shift+Q read from the game's quest window. */
export interface QuestRead { hit: Hit | null; query: string | null; message: string | null }
export function onQuestRead(fn: (r: QuestRead) => void) {
  if (!inApp) return () => {};
  const p = listen<QuestRead>('quest-read', e => fn(e.payload));
  return () => { p.then(un => un()); };
}

/** A wiki address handed to the app, shown in the panel. */
export function onWikiLink(fn: (url: string) => void) {
  if (!inApp) return () => {};
  const p = listen<string>('wiki-link', e => fn(e.payload));
  return () => { p.then(un => un()); };
}

export function onProgress(fn: (p: Progress) => void) {
  if (!inApp) return () => {};
  const p = listen<Progress>('data-progress', e => fn(e.payload));
  return () => { p.then(un => un()); };
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** 2026-12-17 → 17 Dec 2026 */
export const niceDate = (d: string | null | undefined) => {
  const m = d?.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  return m ? `${+m[3]} ${MONTHS[+m[2] - 1]} ${m[1]}` : (d ?? '');
};
export const count = (n: number) => n.toLocaleString('en-US');

/** Which of our icons stands for a search hit. */
export function hitIcon(h: { kind: Kind; detail?: string }) {
  if (h.kind === 'class') return 'class';
  if (h.kind === 'quest') return 'guide';
  if (h.kind === 'location') return 'boss';
  if (h.kind === 'shop' || h.kind === 'page') return 'wiki';
  switch (h.detail) {
    case 'Helm': return 'helm';
    case 'Cape': return 'cape';
    case 'Armor': case 'Class': return 'class';
    case 'Item': case 'Pet': case 'House': case 'House item': case 'Necklace': return 'bag';
    default: return 'weapon';
  }
}
