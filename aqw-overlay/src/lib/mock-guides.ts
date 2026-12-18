// Browser-preview stand-in for the guides. Made-up sample content in the guides' shape,
// so the screens can be checked without the app; none of it comes from the real guides.
import type { BossGuide, ClassGuide, GuidesStatus, UserCombo } from './guides';
import { mockDownload } from './host';

let ready = new URLSearchParams(location.search).has('guides');
const status = (): GuidesStatus => ({
  ready, updated: ready ? '2026-12-17' : null, classes: ready ? 3 : 0, bosses: ready ? 2 : 0, as_text: ready ? 2 : 0, busy: false,
  sources: [{ name: 'Simplified Classes Guide', url: 'https://example.invalid/classes' }, { name: 'Simplified Bosses Guide', url: 'https://example.invalid/bosses' }, { name: 'Feedback thread on r/AQW', url: 'https://example.invalid/thread' }],
});
const base = { blurb: null, footnote: null, role: null, tags: [], ratings: [], setups: [], options: [], skills: [], how_to: null, considerations: null, tips: null, ultra_role: null, boss_ratings: [], text: null, warnings: [] };
const s = (name: string, ...g: string[]) => ({ name, class: g[0], weapon: g[1], helm: g[2], cape: g[3], potions: ['Sample Tonic', 'Sample Elixir'], notes: ['Sample reason', 'Another reason', '', ''] });

const classes: ClassGuide[] = [
  {
    ...base, key: 'sampleinvoker', name: 'Sample Invoker', layout: 'full', blurb: 'A made-up class for the preview', role: 'Offensive Caster', tags: ['DPS'],
    ratings: [{ name: 'Difficulty', stars: 3 }, { name: 'Solo', stars: 5 }, { name: 'Farming', stars: 4 }, { name: 'Group', stars: 5 }],
    setups: [s('Starter', 'Alpha', 'Beta', 'Gamma', 'Delta'), s('Full DPS', 'Alpha', 'Epsilon', 'Zeta', 'Eta'), s('Sample Ultra*', 'Alpha', 'Theta', 'Zeta', 'Iota')],
    options: [{ slot: 'Weapon', picks: [{ name: 'Beta', notes: ['Good early'] }, { name: 'Epsilon', notes: ['Best damage', 'Costly'] }] }],
    skills: [1, 2, 3, 4, 5].map(n => ({ name: `Skill ${n}`, kind: 'Spell Power', damage: 'Magical Damage', power: String(n / 2), cooldown: `${n + 1} seconds` })),
    how_to: 'Use [2] to open.\n\nThen spam [3], weaving [4] and [5] as mana allows.\n\nCYCLE:\n- Refresh [2] at full stacks\n- Keep [5-4] active',
    considerations: 'Sample considerations text.', ultra_role: 'DPS', boss_ratings: [{ name: 'Sample', stars: 5 }],
  },
  {
    ...base, key: 'samplerevenant', name: 'Sample Revenant', layout: 'compact', role: 'Support / Farming', footnote: '*A sample footnote',
    ratings: [{ name: 'Difficulty', stars: 2 }, { name: 'Solo', stars: 2 }, { name: 'Farming', stars: 3 }, { name: 'Group', stars: 5 }],
    setups: [s('Basic', 'Alpha', 'Beta', 'Alpha', 'Alpha'), s('Group', 'Alpha', 'Kappa', 'Zeta', 'Lambda')],
    tips: '- Spam everything\n\n- Use your [2] to decay the target',
  },
  { ...base, key: 'oddclass', name: 'Odd Class', layout: 'text', text: 'Odd Class\n\nSome notes laid out differently', warnings: ["Couldn't read this tab's layout; showing it as text."] },
];
const bosses: BossGuide[] = [
  {
    key: 'sampleultra', tab: 'Sample Ultra', name: 'Sample Ultra', sub: 'The Example', layout: 'standard', requirement: '✔ Forge Helm', tags: ['Looped Taunts', 'Summons'],
    group_label: 'Best Group', join: '/join example',
    best_group: [
      { class: 'Sample Revenant', weapon: 'Kappa', class_enh: 'Alpha', helm: 'Zeta', cape: 'Lambda', raw: '' },
      { class: 'Sample Invoker', weapon: 'Theta', class_enh: 'Alpha', helm: 'Zeta', cape: 'Iota', raw: '' },
    ],
    recommended: ['Sample Revenant', 'Sample Invoker', 'Sample Healer', 'DPS / Support'],
    ratings: [
      { role: 'Support', classes: [{ name: 'Sample Revenant', stars: 5 }, { name: 'Odd Class', stars: 2 }] },
      { role: 'Endgame DPS', classes: [{ name: 'Sample Invoker', stars: 5 }, { name: 'Odd Class', stars: 3 }] },
    ],
    mechanics: 'PHASE ONE:\n\nThe sample boss taunts on a loop. Take turns taunting.\n\n- Kill both adds within 5 seconds\n- Then focus the boss',
    text: null, warnings: [],
  },
  { key: 'samplearena', tab: 'Sample Arena', name: 'Sample Arena', sub: null, layout: 'text', requirement: null, tags: [], group_label: null, best_group: [], recommended: [], ratings: [], mechanics: null, text: 'Sample Arena\n\nWave 1\n\nWave 2', warnings: ['This tab has its own layout; showing it as text.'], join: null },
];
let combos: UserCombo[] = [{ id: 1, class_key: 'sampleinvoker', boss_key: null, name: 'My opener', keys: '2 3 (4 3 5) 3', repeat: true, note: 'Bracketed keys only when 5 is ready.', updated: '2026-12-17' }];
const notes: Record<string, string> = {};

export async function answer(cmd: string, a: Record<string, unknown> = {}): Promise<unknown> {
  switch (cmd) {
    case 'guides_status': return status();
    case 'guides_update': await mockDownload('guides-progress', 2, 90); ready = true; return status();
    case 'guide_classes': return ready ? classes : [];
    case 'guide_bosses': return ready ? bosses : [];
    case 'user_combos': return combos.filter(c => !a.classKey || c.class_key === a.classKey);
    case 'save_combo': {
      const c = { ...(a.combo as UserCombo), updated: '2026-12-17' };
      if (c.id) combos = combos.map(x => (x.id === c.id ? c : x)); else { c.id = Math.max(0, ...combos.map(x => x.id)) + 1; combos = [...combos, c]; }
      return c;
    }
    case 'delete_combo': combos = combos.filter(c => c.id !== a.id); return null;
    case 'boss_note': return notes[a.bossKey as string] ?? '';
    case 'save_boss_note': notes[a.bossKey as string] = a.note as string; return null;
  }
  throw new Error('No sample answer for ' + cmd);
}
