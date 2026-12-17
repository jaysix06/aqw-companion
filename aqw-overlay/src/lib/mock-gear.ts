// Browser-preview stand-in for the gear commands. Never used inside the app.
import type { GearItem, GearStatus } from './gear';

let items: GearItem[] = new URLSearchParams(location.search).has('gear') ? [
  { name: 'Arcana Invoker', kind: 'Class', count: 302500, bank: false, ac: true, member: false, added: null },
  { name: 'Legion Revenant', kind: 'Class', count: 302500, bank: false, ac: false, member: true, added: null },
  { name: 'Necrotic Sword of Doom', kind: 'Sword', count: 1, bank: true, ac: true, member: false, added: null },
  { name: 'Void Aura', kind: 'Item', count: 412, bank: false, ac: true, member: false, added: null },
  { name: 'Doom Shard', kind: 'Item', count: 3, bank: false, ac: false, member: false, added: null },
] : [];
let synced: string | null = items.length ? '2026-12-17T08:30:00Z' : null;
let source: string | null = items.length ? 'Account Manager' : null;
let code = 'K7MP-3QXA';

const status = (): GearStatus => {
  const kinds = new Map<string, number>();
  items.forEach(i => kinds.set(i.kind, (kinds.get(i.kind) ?? 0) + 1));
  return { synced, source, total: items.length, bank: items.filter(i => i.bank).length, kinds: [...kinds], reported_total: null, code, port: 47821, receiver: null };
};

export async function answer(cmd: string, a: Record<string, unknown> = {}): Promise<unknown> {
  await new Promise(r => setTimeout(r, 80));
  switch (cmd) {
    case 'gear_status': return status();
    case 'gear_items': return items;
    case 'gear_import': {
      const list = JSON.parse(String(a.text));
      const arr: Record<string, unknown>[] = Array.isArray(list) ? list : list.data ?? [];
      if (!arr.length) throw new Error('No items found. The list needs at least a name for each item.');
      items = arr.map(x => ({ name: String(x.strName ?? x.Name), kind: String(x.strType ?? x.Type ?? ''), count: Number(x.intCount ?? x.Count ?? 1), bank: !!(x.bBank ?? x.Bank), ac: !!x.bCoins, member: !!x.bUpgrade, added: null }));
      synced = new Date().toISOString(); source = 'File: ' + a.source;
      return status();
    }
    case 'gear_clear': items = []; synced = null; source = null; return;
    case 'gear_new_code': code = 'R2D4-XK9P'; return code;
    case 'extension_folder': return 'C:\\Users\\you\\Documents\\AQW Companion\\extension';
  }
  throw new Error('unknown command ' + cmd);
}
