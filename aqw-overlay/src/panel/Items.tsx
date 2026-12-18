import { useEffect, useState, type ReactNode } from 'react';
import { count, type ItemDetail } from '../lib/data';
import { SOURCE_ICON, type Farm, type ItemSources, type ItemTree, type Node, type Source, type Tracked } from '../lib/items';
import { Icon, Loading, Row, showToast } from '../lib/ui';
import { JoinBtn } from './Wiki';
import type { Gear } from '../lib/gear';

/** An item to open, with how many something else needs of it (the default target). */
export interface Open { id: number; name: string; need?: number; forItem?: string }

/** One item's parts: where to get it, its merge materials, your farming list. Search.tsx shows them. */

function sourceLine(s: Source): string {
  const at = s.map ? ` in ${s.map}` : '';
  const gives = s.qty > 1 ? `, ${s.random ? 'a chance of' : 'gives'} ${count(s.qty)}` : s.random ? ', a chance to get it' : '';
  switch (s.kind) {
    case 'merge': return `Merge shop${at}`;
    case 'quest': return `${s.daily && !/daily/i.test(s.name) ? 'Daily quest' : 'Quest'}${s.map ? at : ', map not known'}${gives}`;
    case 'drop': return s.map ? `Monster${at}` : 'Monster, map not known';
    case 'map': return s.map && s.map !== s.name ? `In ${s.map}, from the wiki page` : 'From the wiki page';
    case 'other': return 'From the wiki page';
    case 'shop': return "The data doesn't say which shop. Check the item's wiki page.";
  }
}

export function Sources({ src, item, have, openItem }: { src: ItemSources | null; item: ItemDetail | null; have: (n: string) => number | null; openItem: (o: Open) => void }) {
  if (!src) return <Loading text="Looking up where to get it." />;
  if (!src.sources.length) return <p className="note">No source in the data or on the wiki page{src.wiki === 'missing' ? ", which couldn't be loaded" : ''}. It may be a rare or retired item.</p>;
  return <>
    <ul className="rows">{src.sources.map((s, i) => [
      <Row key={i} icon={SOURCE_ICON[s.kind]} name={<>{s.kind === 'drop' ? `Dropped by ${s.name}` : s.name}<span className="line2">{sourceLine(s)}</span></>}>
        <JoinBtn join={s.join} />
      </Row>,
      ...s.needs.slice(0, 6).map(n =>
        <Row key={i + n.name} indent icon="bag" owned={(have(n.name) ?? 0) >= n.qty} name={<>{n.name}{n.dropped_by.length > 0 && <span className="line2">Dropped by {n.dropped_by.slice(0, 3).join(', ')}</span>}</>}
          open={n.item_id != null ? () => openItem({ id: n.item_id!, name: n.name, need: n.qty }) : undefined}>
          <span className="kv">x<b>{count(n.qty)}</b></span></Row>),
    ])}</ul>
    {src.wiki === 'missing' && <p className="note">Couldn't load {item?.name ?? 'the item'}'s wiki page, so only the offline data is shown.</p>}
    {item?.drop_rate && <p className="note">Drop rate: {item.drop_rate}, from the AQWikiTools rate list.</p>}
  </>;
}

export function Materials({ tree, farm, have, openItem }: { tree: ItemTree; farm: Farm; have: (n: string, t?: Tracked) => number | null; openItem: (o: Open) => void }) {
  const rows: ReactNode[] = [];
  const total = (slug: string | null) => tree.leaves.find(l => l.slug === slug)?.qty ?? 0;
  const walk = (n: Node, depth: number, forItem: string) => {
    const h = have(n.name, n.slug ? farm.bySlug(n.slug) : undefined);
    const sub = [n.how, n.map && !n.how?.includes(n.map) ? n.map : null].filter(Boolean).join(', ');
    rows.push(<Row key={rows.length} depth={depth} icon={n.children.length ? 'weapon' : 'bag'} owned={h != null && h >= Math.max(n.qty, total(n.slug))}
      name={<>{n.name}{sub && <span className="line2">{sub}</span>}</>}
      open={n.item_id != null ? () => openItem({ id: n.item_id!, name: n.name, need: n.qty, forItem }) : undefined}>
      {!n.children.length && <JoinBtn join={n.join} />}
      <span className="kv qty">x<b>{count(n.qty)}</b></span></Row>);
    n.children.forEach(c => walk(c, depth + 1, n.name));
  };
  tree.tree.children.forEach(c => walk(c, 1, tree.tree.name));
  // New ones, and ones on the list with a lower target (the list keeps the higher one and your count).
  const missing = tree.leaves.filter(l => { if (!l.slug) return false; const t = farm.bySlug(l.slug); return !t || t.target < l.qty; });
  const trackAll = () => farm.track(missing.map(l => ({ slug: l.slug!, item_id: l.item_id, name: l.name, target: l.qty, have: 0, for_item: tree.tree.name })));
  return <>
    <ul className="rows">
      <li className="rows-head"><div className="r"><span className="nm">To farm
        <span className="line2">{tree.leaves.length} {tree.leaves.length === 1 ? 'thing' : 'things'}, with every merge step added up.</span></span>
        <button className="btn" onClick={trackAll} disabled={!missing.length}>{missing.length ? `Add ${missing.length} to farming list` : 'All on your list'}</button></div></li>
      {tree.leaves.map(l => {
        const h = have(l.name, l.slug ? farm.bySlug(l.slug) : undefined);
        const sub = [l.how, l.map && !l.how?.includes(l.map) ? l.map : null].filter(Boolean).join(', ');
        return <Row key={'l' + (l.slug ?? l.name)} icon="bag" owned={h != null && h >= l.qty} name={<>{l.name}{sub && <span className="line2">{sub}</span>}</>}
          open={l.item_id != null ? () => openItem({ id: l.item_id!, name: l.name, need: l.qty, forItem: tree.tree.name }) : undefined}>
          <JoinBtn join={l.join} /><span className="kv qty">{h != null ? <>{count(h)} /</> : 'x'}<b>{count(l.qty)}</b></span></Row>;
      })}
      <li className="rows-head"><div className="r"><span className="nm">Merge steps<span className="line2">Each part, what it is merged from, and how many.</span></span></div></li>
      {rows}
    </ul>
    {tree.tree.how && <p className="note">{tree.tree.name}: {tree.tree.how}{tree.tree.map ? `, ${tree.tree.map}` : ''}.</p>}
  </>;
}

/** A count you can type over; saved when you leave the box or press Enter. */
function Num({ value, label, onSave }: { value: number; label: string; onSave: (n: number) => void }) {
  const [v, setV] = useState(String(value));
  useEffect(() => setV(String(value)), [value]);
  const save = () => { const n = Math.max(0, Math.floor(Number(v.replace(/[^\d]/g, '')) || 0)); setV(String(n)); if (n !== value) onSave(n); };
  return <input className="num" inputMode="numeric" aria-label={label} value={v} onChange={e => setV(e.target.value)} onBlur={save}
    onKeyDown={e => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); if (e.key === 'Escape') { setV(String(value)); e.stopPropagation(); } }} />;
}

export function FarmList({ farm, gear, have, openItem }: { farm: Farm; gear: Gear; have: (n: string, t?: Tracked) => number | null; openItem: (t: Tracked) => void }) {
  if (!farm.list.length) return <div className="empty"><div><Icon name="bag" className="big icon" /><h3>Your farming list is empty</h3>
    <p>Open an item from your search, then click Add to farming list. On a merge, the Materials tab adds every part at once with the totals you need.</p></div></div>;
  const left = farm.list.filter(t => (have(t.name, t) ?? 0) < t.target).length;
  return <div className="list scroll"><ul className="rows">
    <li className="rows-head"><div className="r"><span className="nm">{left ? `${left} still to farm` : 'All done'}
      <span className="line2">{gear.synced ? 'Counts come from your gear sync; type them for items it doesn\'t have.' : 'Type how many you have, or sync your gear to fill them in.'}</span></span></div></li>
    {farm.list.map(t => {
      const b = t.item_id != null ? farm.briefs[t.item_id] : undefined;
      const where = [b?.how, b?.map && !b.how?.includes(b.map) ? b.map : null].filter(Boolean).join(', ');
      const how = [t.for_item && `For ${t.for_item}`, where].filter(Boolean).join('. ');
      const synced = gear.haveOf(t.name);
      const done = (synced ?? t.have) >= t.target;
      return <Row key={t.slug} icon="bag" owned={done} name={<>{t.name}{how && <span className="line2">{how}</span>}</>} open={() => openItem(t)}>
        <span className={'count' + (done ? ' done' : '')}>
          {synced != null
            ? <b className="synced" title="From your last gear sync">{count(synced)}</b>
            : <Num value={t.have} label={`How many ${t.name} you have`} onSave={n => farm.set({ ...t, have: n })} />}
          <span aria-hidden="true">/</span>
          <Num value={t.target} label={`How many ${t.name} you need`} onSave={n => farm.set({ ...t, target: n })} />
        </span>
        <JoinBtn join={b?.join ?? null} />
        <button className="btn icon-btn" aria-label={`Remove ${t.name}`} title="Remove" onClick={() => farm.untrack(t.slug).then(() => showToast(`Removed ${t.name}`, () => farm.set(t)))}>
          <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4 4l8 8M12 4l-8 8" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" /></svg></button>
      </Row>;
    })}
  </ul></div>;
}
