// The two community guides and your own combos: typed calls into the Rust store, a
// shared loader for both windows, and the small rules that join guides together.
import { useCallback, useEffect, useState } from 'react';
import { call, listenTo } from './host';
import { percentOf, type Progress } from './data';

export interface Stat { name: string; stars: number }
export interface Setup { name: string; class: string; weapon: string; helm: string; cape: string; potions: string[]; notes: string[] }
export interface Pick { name: string; notes: string[] }
export interface Skill { name: string; kind: string; damage: string; power: string; cooldown: string }
export interface ClassGuide {
  key: string; name: string; layout: 'full' | 'compact' | 'text';
  blurb: string | null; footnote: string | null; role: string | null; tags: string[];
  ratings: Stat[]; setups: Setup[]; options: { slot: string; picks: Pick[] }[]; skills: Skill[];
  how_to: string | null; considerations: string | null; tips: string | null;
  ultra_role: string | null; boss_ratings: Stat[]; text: string | null; warnings: string[];
}
export interface Member { class: string; weapon: string; class_enh: string; helm: string; cape: string; raw: string }
export interface BossGuide {
  key: string; tab: string; name: string; sub: string | null; layout: 'standard' | 'text';
  requirement: string | null; tags: string[]; group_label: string | null; best_group: Member[];
  recommended: string[]; ratings: { role: string; classes: Stat[] }[]; mechanics: string | null;
  text: string | null; warnings: string[]; join: string | null;
}
export interface GuidesStatus { ready: boolean; updated: string | null; classes: number; bosses: number; as_text: number; busy: boolean; sources: { name: string; url: string }[] }
export interface UserCombo { id: number; class_key: string; boss_key: string | null; name: string; keys: string; repeat: boolean; note: string; updated: string }

export const guides = {
  status: () => call<GuidesStatus>('guides_status'),
  update: () => call<GuidesStatus>('guides_update'),
  classes: () => call<ClassGuide[]>('guide_classes'),
  bosses: () => call<BossGuide[]>('guide_bosses'),
  combos: (classKey?: string) => call<UserCombo[]>('user_combos', { classKey: classKey ?? null }),
  saveCombo: (combo: Omit<UserCombo, 'updated'>) => call<UserCombo>('save_combo', { combo: { ...combo, updated: '' } }),
  deleteCombo: (id: number) => call<void>('delete_combo', { id }),
  bossNote: (bossKey: string) => call<string>('boss_note', { bossKey }),
  saveBossNote: (bossKey: string, note: string) => call<void>('save_boss_note', { bossKey, note }),
};

/** Lowercase letters and digits, as the Rust side matches names. */
export const key = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');

/** Everything both windows need from the guides, reloaded when an update finishes in either. */
export function useGuides() {
  const [status, setStatus] = useState<GuidesStatus | null>(null);
  const [classes, setClasses] = useState<ClassGuide[]>([]);
  const [bosses, setBosses] = useState<BossGuide[]>([]);
  const [combos, setCombos] = useState<UserCombo[]>([]);
  const [progress, setProgress] = useState<Progress | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadCombos = useCallback(() => { guides.combos().then(setCombos).catch(() => {}); }, []);
  const refresh = useCallback(async () => {
    try {
      const s = await guides.status();
      setStatus(s);
      if (s.ready) { const [c, b] = await Promise.all([guides.classes(), guides.bosses()]); setClasses(c); setBosses(b); }
    } catch (e) { setError(String(e)); }
  }, []);

  useEffect(() => {
    refresh(); loadCombos();
    const offP = listenTo<Progress>('guides-progress', p => {
      if (p.stage === 'done' || p.stage === 'failed') { setProgress(null); refresh(); } else setProgress(p);
    });
    const offU = listenTo('user-changed', loadCombos);
    return () => { offP(); offU(); };
  }, [refresh, loadCombos]);

  const update = useCallback(async () => {
    setError(null);
    setProgress({ stage: 'download', done: 0, total: 2, file: '', part: 0 });
    try { await guides.update(); } catch (e) { setError(String(e)); }
    setProgress(null);
    refresh();
  }, [refresh]);

  const busy = progress != null || !!status?.busy;
  const step = !progress ? '' : progress.stage === 'download'
    ? `Downloading the ${progress.file || 'guides'} (${progress.done + 1} of ${progress.total})`
    : progress.stage === 'import' ? 'Reading the guides' : 'Done';
  return { status, classes, bosses, combos, busy, step, pct: percentOf(progress), error, update, refresh, loadCombos };
}
export type Guides = ReturnType<typeof useGuides>;

/**
 * Skill keys as you type them: spaces between steps, a group in brackets for a step
 * you only take sometimes. "2 3 (4 3 5) 3" → [[2],[3],[4,3,5],[3]].
 */
export function parseCombo(keys: string): number[][] {
  const out: number[][] = [];
  for (const m of keys.matchAll(/\(([^)]*)\)|([1-6])/g)) {
    if (m[2]) out.push([+m[2]]);
    else { const g = [...(m[1].match(/[1-6]/g) ?? [])].map(Number); if (g.length) out.push(g); }
  }
  return out;
}

type BossRating = { role: string; stars: number };
/** Each boss's best rating per class, worked out once per loaded guide (lists sort by it often). */
const ratingCache = new WeakMap<BossGuide, Map<string, BossRating>>();

/** A class's best rating for a boss across the boss guide's roles. */
export function bossRating(boss: BossGuide, classKey: string): BossRating | null {
  let m = ratingCache.get(boss);
  if (!m) {
    m = new Map();
    for (const r of boss.ratings) for (const c of r.classes) {
      const k = key(c.name), had = m.get(k);
      if (!had || c.stars > had.stars) m.set(k, { role: r.role, stars: c.stars });
    }
    ratingCache.set(boss, m);
  }
  return m.get(classKey) ?? null;
}

/** The class guide's own rating for a boss, by its short boss names ("Temple", "Grim Chall"). */
export function classRatingFor(cls: ClassGuide, boss: BossGuide): number | null {
  const names = [key(boss.tab), key(boss.name)];
  const hit = cls.boss_ratings.find(r => { const k = key(r.name); return k.length > 0 && names.some(n => n.startsWith(k) || n.endsWith(k)); });
  return hit ? hit.stars : null;
}

/** The panel's tabs for the boss you picked, by index (the card opens Timers). */
export const BOSS_TAB = { classes: 0, group: 1, mechanics: 2, timers: 3, notes: 4 } as const;

/** Bosses you picked lately, newest first: the card's dropdown lists them first and F7 cycles them. */
export const RECENT_BOSSES = 'recentBosses';
export const withRecent = (list: string[], key: string) => [key, ...list.filter(k => k !== key)].slice(0, 6);

export const GEAR_SLOTS = ['Class', 'Weapon', 'Helm', 'Cape', 'Potions'] as const;
export const SLOT_ICON: Record<(typeof GEAR_SLOTS)[number], string> = { Class: 'class', Weapon: 'weapon', Helm: 'helm', Cape: 'cape', Potions: 'potion' };

/** One choice in the card's strategy dropdown. */
export interface Strategy {
  id: string; name: string; src: 'Classes guide' | 'Bosses guide' | 'Your combo';
  gear?: [string, string, string, string, string];
  combo?: number[][]; repeat?: boolean; text?: string | null;
}

/**
 * Strategies for a class on a boss, most specific first: the boss guide's setup for this
 * class, the class guide's setups that name this boss, your own combos, then the rest.
 */
export function strategiesFor(cls: ClassGuide, boss: BossGuide | null, combos: UserCombo[]): Strategy[] {
  const text = cls.how_to ?? cls.tips;
  const fromSetup = (s: Setup, i: number): Strategy => ({
    id: 'cg' + i, name: s.name.replace(/\*+$/, ''), src: 'Classes guide', text,
    gear: [s.class, s.weapon, s.helm, s.cape, s.potions.join(', ')],
  });
  const out: Strategy[] = [];
  const member = boss?.best_group.find(m => key(m.class) === cls.key);
  if (boss && member) {
    out.push({
      id: 'bg', name: `${boss.name} group`, src: 'Bosses guide', text,
      gear: member.weapon ? [member.class_enh, member.weapon, member.helm, member.cape, ''] : undefined,
    });
  }
  const setups = cls.setups.map(fromSetup);
  const named = boss ? setups.filter(s => [boss.tab, boss.name].some(n => key(s.name).includes(key(n)))) : [];
  out.push(...named);
  for (const c of combos.filter(c => c.class_key === cls.key && (!c.boss_key || c.boss_key === boss?.key))) {
    out.push({ id: 'uc' + c.id, name: c.name, src: 'Your combo', combo: parseCombo(c.keys), repeat: c.repeat, text: c.note || null });
  }
  out.push(...setups.filter(s => !named.includes(s)));
  return out;
}
