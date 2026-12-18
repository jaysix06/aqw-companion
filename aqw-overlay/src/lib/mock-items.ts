// Browser-preview stand-in for the item commands. Never used inside the app.
import type { Brief, ItemSources, ItemTree, Node, Source, Tracked } from './items';

let tracked: Tracked[] = new URLSearchParams(location.search).has('farm')
  ? [{ slug: '/void-aura', item_id: 2, name: 'Void Aura', target: 800, have: 320, for_item: 'Necrotic Sword of Doom (Sword)', added: '2026-12-17' }]
  : [];

const sf = { map: 'Shadowfall', join: '/join shadowfall' };
const yulgar = { map: "Yulgar's Inn", join: '/join yulgar' };
const src = (kind: Source['kind'], name: string, map: string | null, join: string | null, from_wiki = false): Source =>
  ({ kind, name, slug: '/' + name.toLowerCase().replace(/\W+/g, '-'), map, join, qty: 1, daily: false, random: false, needs: [], from_wiki });
const sources: Record<number, ItemSources> = {
  13943: { wiki: 'saved', sources: [src('merge', 'DragonSoul Shinobi (Shop)', 'Shadow Fortress', '/join shadowfortress')] },
  24858: { wiki: 'saved', sources: [src('map', 'Imperial Chunin Shop', 'Dragon Koiz', '/join dragonkoiz', true)] },
  13708: { wiki: 'saved', sources: [src('drop', 'Ektorax', 'Ecto Cave', '/join ectocave')] },
  23037: { wiki: 'saved', sources: [src('map', 'Hashashin Shop', "Yulgar's Inn", '/join yulgar', true)] },
  41945: { wiki: 'saved', sources: [src('quest', 'Thief of Hours', 'The Span', '/join thespan', true), src('map', 'Span Shop', 'The Span', '/join thespan', true), src('drop', 'Time Thief', 'Timespace', '/join timespace')] },
  46477: { wiki: 'saved', sources: [src('quest', 'Embracing Darkness', 'Dark Ally', '/join darkally')] },
  1: { wiki: 'saved', sources: [
    { kind: 'merge', name: "Yulgar's Dual Wield Drop Off", slug: '/yulgar-s-dual-wield-drop-off', ...yulgar, qty: 1, daily: false, random: false, from_wiki: false,
      needs: [{ name: "Necrotic Sword's Blade", slug: '/necrotic-sword-s-blade', qty: 1, dropped_by: [], item_id: 3 }, { name: 'Void Aura', slug: '/void-aura', qty: 800, dropped_by: [], item_id: 2 },
        { name: 'Doom Heart', slug: '/doom-heart', qty: 1, dropped_by: [], item_id: 4 }] },
    { kind: 'map', name: 'Necrotic Sword of Doom (Shop)', slug: '/necrotic-sword-of-doom-shop', ...sf, qty: 1, daily: false, random: false, needs: [], from_wiki: true },
  ] },
  2: { wiki: 'saved', sources: [
    { kind: 'quest', name: 'Glimpse Into The Dark (Daily)', slug: '/braeus-quests', ...sf, qty: 100, daily: true, random: false, from_wiki: false,
      needs: [{ name: 'Kraken Doubloon', slug: '/kraken-doubloon', qty: 13, dropped_by: [], item_id: 5 }, { name: "Ancient Trigora's Horns", slug: null, qty: 3, dropped_by: [], item_id: null }] },
    { kind: 'quest', name: 'The Encroaching Shadows (Daily)', slug: '/braeus-quests', ...sf, qty: 50, daily: true, random: false, needs: [], from_wiki: false },
    { kind: 'quest', name: 'Retrieve Void Auras', slug: '/braeus-quests', ...sf, qty: 1, daily: false, random: false, from_wiki: false,
      needs: [{ name: 'Carnax Essence', slug: '/carnax-essence', qty: 20, dropped_by: ['Carnax'], item_id: null }] },
  ] },
};
const leaf = (name: string, qty: number, how: string, id: number | null, at = sf): Node => ({ name, slug: '/' + name.toLowerCase().replace(/\W+/g, '-'), item_id: id, qty, how, ...at, children: [] });
const nsodTree: Node = {
  name: 'Necrotic Sword of Doom (Sword)', slug: '/necrotic-sword-of-doom-sword', item_id: 1, qty: 1, how: "Merge at Yulgar's Dual Wield Drop Off", ...yulgar,
  children: [
    { ...leaf("Necrotic Sword's Blade", 1, 'Merge at Necrotic Sword of Doom (Shop)', 3), children: [leaf('Void Aura', 100, 'Glimpse Into The Dark (Daily)', 2), leaf('Doom Shard', 3, 'Dropped by Shadow of the Past', 6)] },
    leaf('Void Aura', 800, 'Glimpse Into The Dark (Daily)', 2),
    leaf('Doom Heart', 1, 'Merge at Necrotic Sword of Doom (Shop)', 4),
  ],
};
const trees: Record<number, ItemTree> = {
  1: { tree: nsodTree, leaves: [leaf('Void Aura', 900, 'Glimpse Into The Dark (Daily)', 2), leaf('Doom Shard', 3, 'Dropped by Shadow of the Past', 6), leaf('Doom Heart', 1, 'Merge at Necrotic Sword of Doom (Shop)', 4)] },
};

export async function answer(cmd: string, a: Record<string, unknown> = {}): Promise<unknown> {
  await new Promise(r => setTimeout(r, 100));
  const id = Number(a.id);
  switch (cmd) {
    case 'item_sources': if (a.wiki === false) return { ...(sources[id] ?? { sources: [] }), wiki: 'later', sources: (sources[id]?.sources ?? []).filter(s => !s.from_wiki) };
      return sources[id] ?? { wiki: 'missing', sources: [{ kind: 'shop', name: 'Sold for gold', slug: null, map: null, join: null, qty: 1, daily: false, random: false, needs: [], from_wiki: false }] };
    case 'item_tree': return trees[id] ?? { tree: { ...leaf('Item', 1, '', id), children: [] }, leaves: [] };
    case 'item_briefs': return (a.ids as number[]).map((i): Brief => ({ id: i, how: i === 2 ? 'Glimpse Into The Dark (Daily)' : null, ...sf }));
    case 'tracked_items': return tracked;
    case 'track_items': {
      for (const t of a.items as Tracked[]) {
        const old = tracked.find(x => x.slug === t.slug);
        if (!old) tracked = [{ ...t, added: '2026-12-17' }, ...tracked];
        else if (a.replace) Object.assign(old, { target: t.target, have: t.have, for_item: t.for_item });
        else old.target = Math.max(old.target, t.target);
      }
      return;
    }
    case 'untrack_item': tracked = tracked.filter(t => t.slug !== a.slug); return;
  }
  throw new Error('unknown command ' + cmd);
}
