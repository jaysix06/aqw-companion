// Builds: the enhancements you've unlocked, which of a class's setups you can use now,
// your weapons ranked by damage bonus, and the guide's progression checklist.
import { invoke } from '@tauri-apps/api/core';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { inApp, useShared } from './host';
import { key, listenTo, type ClassGuide, type Setup } from './guides';
import type { Progress } from './data';

export interface Enhancement { group: string; slot: 'Weapon' | 'Helm' | 'Cape' | ''; name: string; summary: string; notes: string[] }
export interface Step { band: string; column: string; name: string; mark: 'required' | 'recommended' | 'optional' | 'skip' | '' }
export interface BuildGuide { enhancements: Enhancement[]; progression: Step[] }
export interface OwnedWeapon { name: string; kind: string; bank: boolean; item_id: number | null; bonus_pct: number | null; bonus_vs: string | null; damage: string | null }

const mock = () => import('./mock-builds');
const call = async <T>(cmd: string): Promise<T> => inApp ? invoke<T>(cmd) : (await mock()).answer(cmd) as T;

export const buildsApi = {
  guide: () => call<BuildGuide>('build_guide'),
  weapons: () => call<OwnedWeapon[]>('owned_weapons'),
};

/** "helm:examen": an enhancement's place in your unlocked list. */
export const enhId = (e: Pick<Enhancement, 'slot' | 'name'>) => `${e.slot.toLowerCase()}:${key(e.name)}`;

/** Names as the guides spell them in different places: "Arcana's Concerto", "Aweblast", "Base Forge". */
const loose = (s: string) => s.toLowerCase().replace(/['’]s\b/g, '').replace(/[^\p{L}\p{N}]/gu, '');

/** One way to fill a slot, and the enhancements it needs unlocked. */
export interface Choice { text: string; needs: Enhancement[] }

/**
 * What a setup's slot asks for. "Lament / Vainglory" is two choices, either will do; a
 * remark in brackets is ignored. Each choice needs every unlockable enhancement it names
 * for that slot ("Lucky Awe Blast" needs Awe Blast; "Lucky" needs nothing).
 */
export function choicesFor(slot: string, value: string, enh: Enhancement[]): Choice[] {
  const list = enh.filter(e => e.slot === slot);
  return value.split(/\s+\/\s+|\s+or\s+/i).map(t => t.trim()).filter(Boolean).map(text => {
    const k = loose(text.replace(/\([^)]*\)/g, ''));
    // The longest names first, so "Mana Vamp" isn't also read as something shorter inside it.
    const needs: Enhancement[] = [];
    let rest = k;
    for (const e of [...list].sort((a, b) => b.name.length - a.name.length)) {
      const n = loose(e.name);
      if (n && rest.includes(n)) { needs.push(e); rest = rest.replace(n, '|'); }
    }
    return { text, needs };
  });
}

export const SETUP_SLOTS = ['Class', 'Weapon', 'Helm', 'Cape'] as const;
const slotValue = (s: Setup, slot: (typeof SETUP_SLOTS)[number]) => ({ Class: s.class, Weapon: s.weapon, Helm: s.helm, Cape: s.cape })[slot];

/** Enhancements a setup needs that you haven't ticked, one list per slot (empty when usable). */
export function missingFor(s: Setup, enh: Enhancement[], unlocked: Set<string>) {
  return SETUP_SLOTS.map(slot => {
    const v = slotValue(s, slot);
    if (!v) return [];
    const choices = choicesFor(slot, v, enh);
    const ok = choices.find(c => c.needs.every(e => unlocked.has(enhId(e))));
    return ok ? [] : (choices[0]?.needs.filter(e => !unlocked.has(enhId(e))) ?? []);
  });
}

export const usable = (s: Setup, enh: Enhancement[], unlocked: Set<string>) => missingFor(s, enh, unlocked).every(m => !m.length);

/** A setup made for one boss ("Ultra Gramiel*") rather than general play. */
const forOneBoss = (s: Setup) => /\*\s*$|ultra|^grim|challenge/i.test(s.name);

/**
 * The setup to show first: the furthest-along general setup you can use now (the guide
 * lists them from starter to endgame), leaving out farming ones. Else the first setup.
 */
export function bestSetup(cls: ClassGuide, enh: Enhancement[], unlocked: Set<string>): number {
  let best = -1;
  cls.setups.forEach((s, i) => { if (!forOneBoss(s) && !/farm/i.test(s.name) && usable(s, enh, unlocked)) best = i; });
  if (best < 0) best = cls.setups.findIndex(s => usable(s, enh, unlocked));
  return Math.max(best, 0);
}

/** The first setup in the guide that fills `slot` with something you can use, for "until then". */
export function fallbackFor(cls: ClassGuide, slot: (typeof SETUP_SLOTS)[number], enh: Enhancement[], unlocked: Set<string>): { value: string; setup: string } | null {
  for (const s of cls.setups) {
    const v = slotValue(s, slot);
    if (!v) continue;
    const c = choicesFor(slot, v, enh).find(c => c.needs.every(e => unlocked.has(enhId(e))));
    if (c) return { value: c.text, setup: s.name.replace(/\*+$/, '') };
  }
  return null;
}

/** The enhancement a checklist line names: "Forge Helm", "Vainglory", "Awe Enhancements" (the group). */
export function enhancementsOf(step: Step, enh: Enhancement[]): Enhancement[] {
  const k = loose(step.name);
  const one = enh.find(e => loose(e.name) === k) ?? enh.find(e => loose(e.name + e.slot) === k);
  if (one) {
    // "Forge" alone is three enhancements; the checklist always says which one.
    const same = enh.filter(e => loose(e.name) === k);
    return same.length > 1 ? [] : [one];
  }
  return enh.filter(e => loose(e.group) === k);
}

export const MARK: Record<Step['mark'], string> = { required: 'must have', recommended: 'recommended', optional: 'optional', skip: 'skip it', '': '' };
export const COLUMN: Record<string, { label: string; icon: string }> = {
  classes: { label: 'Class', icon: 'class' },
  seasonalclasses: { label: 'Seasonal class', icon: 'class' },
  enhancementsconsumables: { label: 'Enhancement', icon: 'crystal' },
  items: { label: 'Item', icon: 'bag' },
  seasonalitems: { label: 'Seasonal item', icon: 'bag' },
};
export const columnOf = (s: Step) => COLUMN[key(s.column)] ?? { label: s.column, icon: 'guide' };

/** Builds data shared by the card and panel: the guide's lists, your ticks, your weapons. */
export function useBuilds() {
  const [guide, setGuide] = useState<BuildGuide>({ enhancements: [], progression: [] });
  const [weapons, setWeapons] = useState<OwnedWeapon[] | null>(null);
  const [unlockedList, setUnlockedList] = useShared<string[]>('unlocked', []);
  const [doneList, setDoneList] = useShared<string[]>('stepsDone', []);

  const loadGuide = useCallback(() => { buildsApi.guide().then(setGuide).catch(() => {}); }, []);
  const loadWeapons = useCallback(() => { buildsApi.weapons().then(setWeapons).catch(() => setWeapons([])); }, []);
  useEffect(() => {
    loadGuide(); loadWeapons();
    const offG = listenTo<Progress>('guides-progress', p => { if (p.stage === 'done') loadGuide(); });
    const offW = listenTo('gear-changed', loadWeapons);
    const offD = listenTo<Progress>('data-progress', p => { if (p.stage === 'done') loadWeapons(); });
    return () => { offG(); offW(); offD(); };
  }, [loadGuide, loadWeapons]);

  const unlocked = useMemo(() => new Set(unlockedList), [unlockedList]);
  const done = useMemo(() => new Set(doneList), [doneList]);
  const setUnlocked = (ids: string[], on: boolean) =>
    setUnlockedList(on ? [...new Set([...unlockedList, ...ids])] : unlockedList.filter(x => !ids.includes(x)));
  const setDone = (name: string, on: boolean) =>
    setDoneList(on ? [...new Set([...doneList, key(name)])] : doneList.filter(x => x !== key(name)));
  return { guide, weapons, unlocked, setUnlocked, done, setDone, loadWeapons };
}
export type Builds = ReturnType<typeof useBuilds>;
