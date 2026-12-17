// Browser-preview stand-in for the builds commands. Made-up sample content shaped like the
// classes guide's Enhancements and Progression Checklist tabs; never used inside the app.
import type { BuildGuide, OwnedWeapon } from './builds';

const params = new URLSearchParams(location.search);
const e = (group: string, slot: 'Weapon' | 'Helm' | 'Cape', name: string, summary: string) => ({ group, slot, name, summary, notes: ['Sample note'] });

const guide: BuildGuide = params.has('guides') ? {
  enhancements: [
    e('Sample Awe', 'Weapon', 'Kappa', '30% chance on attack'),
    e('Sample Forge Helms', 'Helm', 'Zeta', '-33% mana cost'),
    e('Sample Forge Capes', 'Cape', 'Eta', '+15% damage boost, -50% healing received'),
    e('Sample Forge Capes', 'Cape', 'Iota', '+25% damage resistance'),
    e('Sample Forge Capes', 'Cape', 'Lambda', '+20% critical chance'),
    e('Sample Forge Weapons', 'Weapon', 'Epsilon', 'Activates on [3], no cooldown'),
    e('Sample Forge Weapons', 'Weapon', 'Theta', 'Activates on attack'),
  ],
  progression: [
    { band: 'Level 1~20', column: 'Classes', name: 'Sample Revenant', mark: 'recommended' },
    { band: 'Level 1~20', column: 'Enhancements / Consumables', name: 'Sample Awe', mark: 'required' },
    { band: 'Level 1~20', column: 'Items', name: 'Sample Blade', mark: 'required' },
    { band: 'Level 30~60', column: 'Classes', name: 'Sample Invoker', mark: 'required' },
    { band: 'Level 30~60', column: 'Enhancements / Consumables', name: 'Zeta', mark: 'required' },
    { band: 'Level 30~60', column: 'Enhancements / Consumables', name: 'Sample Tonic', mark: 'recommended' },
    { band: 'Level 30~60', column: 'Items', name: 'Necrotic Sword of Doom', mark: 'required' },
    { band: 'Level 30~60', column: 'Items', name: 'Sample Junk', mark: 'skip' },
    { band: 'Level 100+', column: 'Seasonal Items', name: 'Sample Seasonal Pet', mark: 'optional' },
  ],
} : { enhancements: [], progression: [] };

const weapons: OwnedWeapon[] = params.has('gear') ? [
  { name: 'Necrotic Sword of Doom', kind: 'Sword', bank: true, item_id: 1, bonus_pct: 51, bonus_vs: 'All', damage: '27-33' },
  { name: 'Sample DragonBlade', kind: 'Sword', bank: false, item_id: 2, bonus_pct: 75, bonus_vs: 'Dragon', damage: '27-33' },
  { name: 'Sample Daggers', kind: 'Dagger', bank: false, item_id: 3, bonus_pct: null, bonus_vs: null, damage: '27-33' },
] : [];

export async function answer(cmd: string): Promise<unknown> {
  await new Promise(r => setTimeout(r, 60));
  switch (cmd) {
    case 'build_guide': return guide;
    case 'owned_weapons': return weapons;
  }
  throw new Error('unknown command ' + cmd);
}
