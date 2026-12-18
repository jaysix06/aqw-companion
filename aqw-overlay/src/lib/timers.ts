// Boss timers you set yourself: an attack that first comes some seconds after you start
// the fight, then repeats. The guides give few fixed timings (most attacks follow HP or
// a message), so these come from timing a fight yourself.
import { useCallback, useEffect, useState } from 'react';
import { call, listenTo } from './host';

export interface BossTimer { id: number; boss_key: string; name: string; first_s: number; every_s: number; warn_s: number }

export const timersApi = {
  list: (bossKey?: string) => call<BossTimer[]>('boss_timers', { bossKey: bossKey ?? null }),
  save: (timer: BossTimer) => call<BossTimer>('save_boss_timer', { timer }),
  remove: (id: number) => call<void>('delete_boss_timer', { id }),
};

/** When it first comes: its own first time, or one period in when only a period is set. */
const firstAt = (t: BossTimer) => (t.first_s > 0 ? t.first_s : t.every_s);

/** Seconds until the timer's next attack, `elapsed` seconds into the fight; null when it won't come again. */
export function nextIn(t: BossTimer, elapsed: number): number | null {
  const first = firstAt(t);
  if (elapsed <= first) return first - elapsed;
  if (t.every_s <= 0) return null;
  const k = Math.ceil((elapsed - first) / t.every_s - 1e-9);
  return first + k * t.every_s - elapsed;
}

/** Every time the timer's attack is due, as seconds into the fight, up to `until`. */
function hits(t: BossTimer, until: number): number[] {
  const out = [firstAt(t)];
  if (t.every_s > 0) while (out[out.length - 1] + t.every_s <= until) out.push(out[out.length - 1] + t.every_s);
  return out;
}

/**
 * Re-sync: you press it the moment an attack lands. The attack due nearest to now (within
 * half its period, or 10 seconds for a one-off) is taken to be the one that landed, and the
 * fight clock moves so it's due now. Returns the seconds to add to the fight clock (positive:
 * it was behind, so every later attack now comes sooner), or null when no attack is near enough.
 */
export function resyncShift(timers: BossTimer[], elapsed: number): number | null {
  let best: number | null = null;
  for (const t of timers) {
    const reach = t.every_s > 0 ? t.every_s / 2 : 10;
    for (const at of hits(t, elapsed + reach)) {
      const d = at - elapsed;
      if (Math.abs(d) <= reach && (best == null || Math.abs(d) < Math.abs(best))) best = d;
    }
  }
  return best;
}

const median = (xs: number[]) => { const s = [...xs].sort((a, b) => a - b), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
const half = (n: number) => Math.round(n * 2) / 2;

/**
 * A timer from the moments you marked an attack landing (seconds into the fight). A gap about
 * twice the shortest one is a press you missed, so each gap counts as that many repeats; the
 * repeat is the average over them, and the first time is the one that best fits every mark.
 * One mark is a one-off attack. Rounded to half seconds.
 */
export function fromMarks(marks: number[]): { first_s: number; every_s: number } | null {
  if (!marks.length) return null;
  const gaps = marks.slice(1).map((m, i) => m - marks[i]).filter(g => g >= 0.5);
  if (!gaps.length) return { first_s: half(marks[0]), every_s: 0 };
  const shortest = Math.min(...gaps);
  const counts = gaps.map(g => Math.max(1, Math.round(g / shortest)));
  const every = gaps.reduce((a, g) => a + g, 0) / counts.reduce((a, n) => a + n, 0);
  let n = 0;
  const first = median(marks.map((m, i) => { if (i > 0 && m - marks[i - 1] >= 0.5) n += Math.max(1, Math.round((m - marks[i - 1]) / shortest)); return m - n * every; }));
  return { first_s: half(Math.max(0, first)), every_s: half(every) };
}

/** A recorded timer handed from the card to the panel's Timers tab, to name and save. */
export interface TimerDraft { boss_key: string; first_s: number; every_s: number; marks: number; at: number }

/** "First at 8s, then every 12s" */
export function describe(t: BossTimer): string {
  const s = (n: number) => `${Math.round(n * 10) / 10}s`;
  if (t.every_s <= 0) return `Once, at ${s(t.first_s)}`;
  return t.first_s > 0 ? `First at ${s(t.first_s)}, then every ${s(t.every_s)}` : `Every ${s(t.every_s)}`;
}

/** Your timers, every boss, kept fresh in both windows. */
export function useTimers() {
  const [all, setAll] = useState<BossTimer[]>([]);
  const load = useCallback(() => { timersApi.list().then(setAll).catch(() => {}); }, []);
  useEffect(() => { load(); return listenTo('user-changed', load); }, [load]);
  return { all, load, of: (bossKey: string) => all.filter(t => t.boss_key === bossKey) };
}

/** The card's short form when the fight isn't running: "every 12s", "at 30s". */
export const short = (t: BossTimer) => (t.every_s > 0 ? `every ${Math.round(t.every_s * 10) / 10}s` : `at ${Math.round(t.first_s * 10) / 10}s`);
