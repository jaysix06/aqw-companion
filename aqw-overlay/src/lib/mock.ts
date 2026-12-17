// Browser-preview stand-in for the Rust store. Never used inside the app.
import type { Hit, ItemDetail, LocationDetail, Status, WikiPage } from './data';

let ready = new URLSearchParams(location.search).has('data');
const status = (): Status => ({ ready, updated: ready ? '2026-12-17' : null, items: ready ? 47038 : 0, quests: ready ? 10140 : 0, locations: ready ? 1295 : 0, shops: ready ? 685 : 0, saved_pages: ready ? 1 : 0, busy: false });

const hits: Hit[] = [
  { kind: 'item', id: 1, name: 'Necrotic Sword of Doom (Sword)', detail: 'Sword', slug: '/necrotic-sword-of-doom-sword' },
  { kind: 'item', id: 2, name: 'Void Aura', detail: 'Item', slug: '/void-aura' },
  { kind: 'quest', id: 3, name: 'The Encroaching Shadows (Daily)', detail: "Yulgar's Quests, Yulgar's Inn", slug: '/yulgar-s-quests' },
  { kind: 'location', id: 4, name: 'Shadowfall', detail: '/join shadowfall', slug: '/shadowfall' },
  { kind: 'shop', id: 5, name: 'Necrotic Sword of Doom (Shop)', detail: 'Merge shop, Shadowfall', slug: '/necrotic-sword-of-doom-shop' },
  { kind: 'class', id: 6, name: 'Void Highlord', detail: 'Class', slug: '/void-highlord-class' },
];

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
const page = (slug: string): WikiPage => ({
  slug, title: 'Necrotic Sword of Doom (Sword)', saved: '2026-12-17', stale: false,
  html: `<p><strong>Locations:</strong></p><ul><li><a href="#wiki:/necrotic-sword-of-doom-shop">Necrotic Sword of Doom (Shop)</a> - <a href="#wiki:/shadowfall">Shadowfall</a></li></ul>
<p><strong>Price:</strong> N/A</p><ul><li>Merge the following:<ul><li><a href="#wiki:/void-aura">Void Aura</a> x800</li><li><a href="#wiki:/doom-heart">Doom Heart</a> x1</li></ul></li></ul>
<p><strong>Sellback:</strong> 0 AC<br><strong>Base Damage:</strong> 27-33<br><strong>Description:</strong> The darkness compels… DOOOOOOOOOOOM!!!</p>
<p><strong>Notes:</strong></p><ul><li>This item is themed from <a>Necrotic Sword of Doom</a> from <a>DragonFable</a>.</li><li>When equipped, this item does 51% more damage to <a href="#wiki:/monsters">all monsters</a>.</li></ul>`,
});

export async function answer(cmd: string, a: Record<string, unknown> = {}): Promise<unknown> {
  await new Promise(r => setTimeout(r, 120));
  switch (cmd) {
    case 'data_status': return status();
    case 'data_update': ready = true; return status();
    case 'search': { const q = String(a.q).toLowerCase(); return hits.filter(h => q.split(/\W+/).every(w => h.name.toLowerCase().includes(w))); }
    case 'item_detail': return a.id === 2 ? aura : nsod;
    case 'location_detail': return shadowfall;
    case 'find_slug': return hits.find(h => h.slug === a.slug) ?? null;
    case 'wiki_page': return page(String(a.slug));
    case 'saved_pages': return [{ slug: 'necrotic-sword-of-doom-sword', title: 'Necrotic Sword of Doom (Sword)', saved: '2026-12-17' }];
  }
  throw new Error('unknown command ' + cmd);
}
