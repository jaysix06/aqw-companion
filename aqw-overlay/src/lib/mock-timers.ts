// Browser-preview stand-in for boss timers. Never used inside the app.
import type { BossTimer } from './timers';

let timers: BossTimer[] = new URLSearchParams(location.search).has('guides')
  ? [{ id: 1, boss_key: 'sampleultra', name: 'Sample beam', first_s: 8, every_s: 12, warn_s: 3 }, { id: 2, boss_key: 'sampleultra', name: 'Adds', first_s: 30, every_s: 0, warn_s: 5 }]
  : [];
let next = 3;

export async function answer(cmd: string, a: Record<string, unknown> = {}): Promise<unknown> {
  await new Promise(r => setTimeout(r, 40));
  switch (cmd) {
    case 'boss_timers': return timers.filter(t => !a.bossKey || t.boss_key === a.bossKey);
    case 'save_boss_timer': {
      const t = { ...(a.timer as BossTimer) };
      if (!t.name.trim()) throw new Error('Give the timer a name, like Beam or Crystals.');
      if (!t.id) { t.id = next++; timers = [...timers, t]; } else timers = timers.map(x => (x.id === t.id ? t : x));
      return t;
    }
    case 'delete_boss_timer': timers = timers.filter(t => t.id !== a.id); return null;
  }
  throw new Error('unknown command ' + cmd);
}
