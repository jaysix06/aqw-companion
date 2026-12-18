// Browser-preview stand-in for the Rust store. Never used inside the app.
import type { Hit, ItemDetail, LocationDetail, MapCard, QuestCard, QuestPage, Status, Thing, WikiPage } from './data';
import { mockDownload } from './host';

let ready = new URLSearchParams(location.search).has('data');
const status = (): Status => ({ ready, updated: ready ? '2026-12-17' : null, items: ready ? 47038 : 0, quests: ready ? 10140 : 0, locations: ready ? 1295 : 0, shops: ready ? 685 : 0, saved_pages: ready ? 1 : 0, busy: false });

const hits: Hit[] = [
  { kind: 'item', id: 1, name: 'Necrotic Sword of Doom (Sword)', detail: 'Sword', slug: '/necrotic-sword-of-doom-sword' },
  { kind: 'item', id: 2, name: 'Void Aura', detail: 'Item', slug: '/void-aura' },
  { kind: 'quest', id: 3, name: 'The Encroaching Shadows (Daily)', detail: "Yulgar's Quests, Yulgar's Inn", slug: '/yulgar-s-quests' },
  { kind: 'location', id: 4, name: 'Shadowfall', detail: '/join shadowfall', slug: '/shadowfall' },
  { kind: 'shop', id: 5, name: 'Necrotic Sword of Doom (Shop)', detail: 'Merge shop, Shadowfall', slug: '/necrotic-sword-of-doom-shop' },
  { kind: 'class', id: 6, name: 'Void Highlord', detail: 'Class', slug: '/void-highlord-class' },
  { kind: 'quest', id: 2485, name: 'Praxis', detail: "Cysero's Forge's Quests, Forge", slug: '/cysero-s-forge-s-quests' },
  { kind: 'quest', id: 10, name: 'Retrieve Void Auras', detail: "Braeus' Quests, Shadowfall", slug: '/braeus-quests' },
  { kind: 'quest', id: 2400, name: "Cysero's Forge's Quests", detail: 'Quest page', slug: '/cysero-s-forge-s-quests' },
];

const thing = (name: string, item_id: number | null, category: string, qty = 1, badges: string[] = [], extra: Partial<Thing> = {}): Thing =>
  ({ name, slug: '/' + name.toLowerCase().replace(/\W+/g, '-'), item_id, qty, badges, category, dropped_by: [], drops: [], random: false, ...extra });
const quests: Record<number, QuestCard> = {
  2485: { id: 2485, name: 'Praxis', page: "Cysero's Forge's Quests", page_slug: '/cysero-s-forge-s-quests', map: 'Forge', map_slug: '/forge', join: '/join forge',
    npc: "Cysero's Forge", requirements: null, gold: null, exp: 1000000, badges: [], rewards: [],
    needs: [thing('DragonSoul Shinobi (Armor)', 13943, 'armors', 1, ['AC']), thing('Imperial Chunin Clone', 24858, 'capes-back-items'), thing('Dragon Rogue', 13708, 'armors'),
      thing('Hashashin Armor', 23037, 'armors'), thing('Thief of Hours Armor', 41945, 'armors'), thing('Yami', 46477, 'misc-items', 3)] },
  10: { id: 10, name: 'Retrieve Void Auras', page: "Braeus' Quests", page_slug: '/braeus-quests', map: 'Shadowfall', map_slug: '/shadowfall', join: '/join shadowfall',
    npc: 'Braeus', requirements: 'Must have Rank 10 Evil.', gold: 10000, exp: 10000, badges: ['Member'],
    needs: [thing('Carnax Essence', null, 'misc-items', 20, [], { dropped_by: ['Carnax'], drops: [{ monster: 'Carnax', map: 'Shadowfall', join: '/join shadowfall' }] }),
      thing('Skeleton Bone', null, 'misc-items', 5, [], { dropped_by: ['Skeleton Warrior'], drops: [{ monster: 'Skeleton Warrior', map: 'Graveyard', join: '/join graveyard' }, { monster: 'Skeleton Warrior', map: 'Doomwood', join: '/join doomwood' }] })],
    rewards: [thing('Void Aura', 2, 'misc-items', 1, ['AC', 'Hard farm']), thing('(Necro) Scroll of Dark Arts', null, 'misc-items', 1, [], { random: true })] },
};
const forgePage: QuestPage = { name: "Cysero's Forge's Quests", slug: '/cysero-s-forge-s-quests', quests: [
  { id: 2485, name: 'Praxis', map: 'Forge', join: '/join forge', badges: [] },
  { id: 2486, name: 'Unknown Alloy for Blacksmithing', map: 'Forge', join: '/join forge', badges: ['Daily'] },
] };
const forge: MapCard = { id: 511, name: 'Forge', slug: '/forge', join: '/join forge', room_limit: 7, badges: [], monsters: [],
  npcs: [{ name: "Cysero's Forge", slug: '/cysero-s-forge' }], quest_pages: [{ name: "Cysero's Forge's Quests", slug: '/cysero-s-forge-s-quests' }],
  shops: [{ name: 'Forge Weapon Enhancements', slug: '/forge-weapon-enhancements' }, { name: 'Forge Cape Enhancements', slug: '/forge-cape-enhancements' }],
  access: ["Battleon Town- Walk west of Cysero's Forge (Entrance)"] };

const nsod: ItemDetail = {
  id: 1, name: 'Necrotic Sword of Doom (Sword)', slug: '/necrotic-sword-of-doom-sword', category: 'swords',
  description: 'The darkness compels… DOOOOOOOOOOOM!!!', price_kind: 'Merge', price: null,
  source: "Yulgar's Dual Wield Drop Off", source_slug: '/yulgar-s-dual-wield-drop-off', damage: '27-33', bonus_pct: 51, bonus_vs: 'All', tags: ['AC'],
  recipe: [{ name: "Necrotic Sword's Blade", slug: '/necrotic-sword-s-blade', qty: 1 }, { name: "Necrotic Sword's Hilt", slug: '/necrotic-sword-s-hilt', qty: 1 },
    { name: "Necrotic Sword's Aura", slug: '/necrotic-sword-s-aura', qty: 1 }, { name: 'Void Aura', slug: '/void-aura', qty: 800 }, { name: 'Doom Heart', slug: '/doom-heart', qty: 1 }],
  rewarded_by: [], sold_in: [{ shop: 'Necrotic Sword of Doom (Shop)', slug: '/necrotic-sword-of-doom-shop', location: 'Shadowfall', ingredients: [] }], drop_rate: null,
};
const aura: ItemDetail = {
  ...nsod, id: 2, name: 'Void Aura', slug: '/void-aura', category: 'misc-items', description: 'Required to create the Necrotic Sword of Doom.',
  price_kind: 'AC', source: null, source_slug: null, damage: null, bonus_pct: null, bonus_vs: null, tags: ['AC', 'Hard farm'], recipe: [], sold_in: [],
  rewarded_by: [{ id: 9, quest: 'Glimpse Into The Dark (Daily)', page: "Yulgar's Quests", page_slug: '/yulgar-s-quests', location: "Yulgar's Inn", qty: 100, random: false, daily: true },
    { id: 3, quest: 'The Encroaching Shadows (Daily)', page: "Yulgar's Quests", page_slug: '/yulgar-s-quests', location: "Yulgar's Inn", qty: 50, random: false, daily: true }],
};
const shadowfall: LocationDetail = { name: 'Shadowfall', slug: '/shadowfall', join_cmd: '/join shadowfall', room_limit: 10, monsters: ['Skeleton Warrior', 'Ghoul', 'Shadow Creeper'], shops: ['Necrotic Sword of Doom (Shop)'] };
/** A stand-in item picture for the browser preview. */
const pic = (fill: string, text: string) => 'data:image/svg+xml,' + encodeURIComponent(
  `<svg xmlns="http://www.w3.org/2000/svg" width="220" height="300"><rect width="220" height="300" fill="${fill}"/><text x="110" y="155" font-size="24" fill="#fff" text-anchor="middle" font-family="sans-serif">${text}</text></svg>`);
const page = (slug: string): WikiPage => ({
  slug, title: 'Necrotic Sword of Doom (Sword)', saved: '2026-12-17', stale: false,
  html: `<p><strong>Locations:</strong></p><ul><li><a href="#wiki:/necrotic-sword-of-doom-shop">Necrotic Sword of Doom (Shop)</a> - <a href="#wiki:/shadowfall">Shadowfall</a></li></ul>
<p><strong>Price:</strong> N/A</p><ul><li>Merge the following:<ul><li><a href="#wiki:/void-aura">Void Aura</a> x800</li><li><a href="#wiki:/doom-heart">Doom Heart</a> x1</li></ul></li></ul>
<p><strong>Sellback:</strong> 0 AC<br><strong>Base Damage:</strong> 27-33<br><strong>Description:</strong> The darkness compels… DOOOOOOOOOOOM!!!</p>
<div><ul><li><a><em>Male</em></a></li><li><a><em>Female</em></a></li></ul><div><div><img alt="m.png" src="${pic('#5a3a8a', 'Male')}"></div><div><img alt="f.png" src="${pic('#8a3a5a', 'Female')}"></div></div></div>
<p><strong>Notes:</strong></p><ul><li>This item is themed from <a>Necrotic Sword of Doom</a> from <a>DragonFable</a>.</li><li>When equipped, this item does 51% more damage to <a href="#wiki:/monsters">all monsters</a>.</li></ul>`,
});

export async function answer(cmd: string, a: Record<string, unknown> = {}): Promise<unknown> {
  await new Promise(r => setTimeout(r, 120));
  switch (cmd) {
    case 'data_status': return status();
    case 'data_update': await mockDownload('data-progress', 7); ready = true; return status();
    case 'search': { const q = String(a.q).toLowerCase(); return hits.filter(h => q.split(/\W+/).every(w => h.name.toLowerCase().includes(w))); }
    case 'item_detail': return a.id === 2 ? aura : nsod;
    case 'location_detail': return shadowfall;
    case 'find_slug': return hits.find(h => h.slug === a.slug) ?? null;
    case 'wiki_page': return page(String(a.slug));
    case 'quest_card': return quests[Number(a.id)] ?? null;
    case 'quest_page': return forgePage;
    case 'map_card': return forge;
    case 'open_link': {
      const u = String(a.url);
      const q = u.match(/search:site\/.*\/q\/([^/?#]+)/)?.[1];
      if (q) { const words = decodeURIComponent(q.replace(/\+/g, ' ')); const hit = hits.find(h => h.name.toLowerCase() === words.toLowerCase()) ?? null; return { hit, query: hit ? null : words }; }
      const slug = '/' + (u.match(/wikidot\.com\/([^/?#]+)/)?.[1] ?? '').toLowerCase();
      return { hit: hits.find(h => h.slug === slug) ?? null, query: null };
    }
    case 'take_link': return null;
    case 'saved_pages': return [{ slug: 'necrotic-sword-of-doom-sword', title: 'Necrotic Sword of Doom (Sword)', saved: '2026-12-17' }];
  }
  throw new Error('unknown command ' + cmd);
}
