import { useEffect, useState, type ReactNode } from 'react';
import { count, data, hitIcon, type Hit, type ItemDetail } from '../lib/data';
import { items, SOURCE_ICON, type Farm, type ItemSources, type ItemTree, type Node, type Source, type Tracked } from '../lib/items';
import { copyText, Icon, ItemIcon, Loading } from '../lib/ui';
import { DataEmpty } from './Wiki';
import type { Gear } from '../lib/gear';
import type { useDataStatus } from './useData';

type Data = ReturnType<typeof useDataStatus>;
/** An item to open, with how many something else needs of it (the default target). */
interface Open { id: number; name: string; need?: number; forItem?: string }

/** One list row. `open` makes the name a link; buttons can sit beside it. */
const Row = ({ icon, owned, name, open, indent, depth = 0, children }: {
  icon: string; owned?: boolean; name: ReactNode; open?: () => void; indent?: boolean; depth?: number; children?: ReactNode;
}) => (
  <li className={indent || depth ? 'in' : ''}>
    <div className="r" style={depth > 1 ? { paddingLeft: 10 + depth * 24 } : undefined}>
      <ItemIcon name={icon} owned={owned} />
      {open ? <button className="nm link" onClick={open}>{name}</button> : <span className="nm">{name}</span>}
      {children}
    </div>
  </li>
);

const Join = ({ join }: { join: string | null }) =>
  join ? <button className="btn" onClick={e => copyText(e.currentTarget, join)} title={join}>Copy /join</button> : null;

const WEAPONS = /sword|axe|dagger|staff|wand|mace|polearm|bow|gun|gauntlet|whip|scythe|weapon/;
/** Our icon for a wiki item category. */
const catIcon = (c?: string) => !c ? 'bag' : /helm|hood/.test(c) ? 'helm' : /cape/.test(c) ? 'cape'
  : /class|armor/.test(c) ? 'class' : WEAPONS.test(c) ? 'weapon' : 'bag';

/** Items: your farming list, search, and one item's sources and materials. Tabs as in the wiki. */
export function ItemsPage({ query, view, setView, setTabs, d, farm, gear }: {
  query: string; view: number; setView: (v: number) => void; setTabs: (t: [string, number?][]) => void; d: Data; farm: Farm; gear: Gear;
}) {
  /** What you have: your synced gear when the item is in it, else the count you typed. */
  const have = (name: string, t?: Tracked) => gear.haveOf(name) ?? t?.have ?? null;
  const [hits, setHits] = useState<Hit[]>([]);
  const [open, setOpen] = useState<Open | null>(null);
  const [back, setBack] = useState<Open[]>([]);
  const [src, setSrc] = useState<ItemSources | null>(null);
  const [tree, setTree] = useState<ItemTree | null>(null);
  const [item, setItem] = useState<ItemDetail | null>(null);
  const q = query.trim();

  useEffect(() => {
    if (!d.status?.ready || !q) { setHits([]); return; }
    let live = true;
    const t = setTimeout(() => data.search(q).then(h => {
      if (live) { setHits(h.filter(x => x.kind === 'item' || x.kind === 'class')); setView(1); }
    }).catch(() => {}), 140);
    return () => { live = false; clearTimeout(t); };
  }, [q, d.status?.ready]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    setSrc(null); setTree(null); setItem(null);
    if (!open) return;
    let live = true;
    data.item(open.id).then(i => live && setItem(i)).catch(() => {});
    items.tree(open.id).then(t => live && setTree(t)).catch(() => {});
    items.sources(open.id).then(s => live && setSrc(s)).catch(() => live && setSrc({ sources: [], wiki: 'missing' }));
    return () => { live = false; };
  }, [open]);

  useEffect(() => { if (view >= 2 && !open) setView(0); }, [view, open]); // eslint-disable-line react-hooks/exhaustive-deps

  const hasTree = !!tree?.tree.children.length;
  useEffect(() => {
    setTabs([
      ['Farming list', farm.list.length],
      [q ? 'Results' : 'Search', q ? hits.length : undefined],
      ...(open ? [['Ways to get', src?.sources.length] as [string, number?]] : []),
      ...(open && hasTree ? [['Materials'] as [string]] : []),
    ]);
  }, [q, hits.length, farm.list.length, open, src, hasTree]); // eslint-disable-line react-hooks/exhaustive-deps

  const show = (o: Open, keepBack = true) => {
    if (keepBack && open && open.id !== o.id) setBack(b => [...b.slice(-20), open]);
    if (!keepBack) setBack([]);
    setOpen(o); setView(2);
  };
  const goBack = back.length ? () => { setOpen(back[back.length - 1]); setBack(b => b.slice(0, -1)); setView(2); } : undefined;

  if (!d.status) return null;
  if (!d.status.ready) return <DataEmpty d={d} />;

  if (view === 0) return <FarmList farm={farm} gear={gear} have={have} openItem={(t: Tracked) => t.item_id != null && show({ id: t.item_id, name: t.name, need: t.target, forItem: t.for_item ?? undefined }, false)} />;

  if (view === 1) {
    if (!q) return <div className="empty"><div><Icon name="bag" className="big icon" /><h3>Find an item</h3>
      <p>Type an item's name to see every quest, drop and merge shop that gives it, with the /join for each map.</p></div></div>;
    if (!hits.length) return <div className="empty"><div><h3>No items match "{q}"</h3><p>Try fewer or shorter words, like "void aura".</p></div></div>;
    return <div className="list scroll"><ul className="rows">{hits.map(h =>
      <li key={h.kind + h.id}><button className="r" onClick={() => show({ id: h.id, name: h.name }, false)}>
        <ItemIcon name={hitIcon(h)} owned={gear.haveOf(h.name) != null} /><span className="nm">{h.name}</span><span className="kv">{h.detail}</span></button></li>)}
    </ul></div>;
  }

  if (!open) return null;
  const slug = item?.slug ?? '';
  const tracked = farm.bySlug(slug);
  const facts = item && [item.damage && `Damage ${item.damage}`, item.bonus_pct && `+${item.bonus_pct}% vs ${item.bonus_vs === 'All' ? 'all monsters' : item.bonus_vs}`, ...item.tags].filter(Boolean).join(', ');
  const track = () => item && (tracked
    ? farm.untrack(slug)
    : farm.track([{ slug, item_id: item.id, name: item.name, target: open.need ?? 1, have: 0, for_item: open.forItem ?? null }]));

  return (
    <div className="article scroll">
      <div className="hdr"><Icon name={catIcon(item?.category)} /><div><h2>{item?.name ?? open.name}</h2>
        <p>{tracked ? <>On your list, {count(tracked.have)} of {count(tracked.target)}{tracked.for_item ? ` for ${tracked.for_item}` : ''}</>
          : open.need ? <>{count(open.need)} needed{open.forItem ? ` for ${open.forItem}` : ''}</> : facts || item?.category.replace(/-/g, ' ')}</p></div>
        <button className="btn" aria-pressed={!!tracked} onClick={track} disabled={!item}>{tracked ? 'On farming list' : 'Add to farming list'}</button>
        {goBack && <button className="btn" onClick={goBack}>Back</button>}
      </div>
      {view === 2 && <Sources src={src} item={item} have={have} openItem={o => show({ ...o, forItem: item?.name })} />}
      {view === 3 && tree && <Materials tree={tree} farm={farm} have={have} openItem={show} />}
    </div>
  );
}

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

function Sources({ src, item, have, openItem }: { src: ItemSources | null; item: ItemDetail | null; have: (n: string) => number | null; openItem: (o: Open) => void }) {
  if (!src) return <Loading text="Looking up where to get it." />;
  if (!src.sources.length) return <p className="note">No source in the data or on the wiki page{src.wiki === 'missing' ? ", which couldn't be loaded" : ''}. It may be a rare or retired item.</p>;
  return <>
    <ul className="rows">{src.sources.map((s, i) => [
      <Row key={i} icon={SOURCE_ICON[s.kind]} name={<>{s.kind === 'drop' ? `Dropped by ${s.name}` : s.name}<span className="line2">{sourceLine(s)}</span></>}>
        <Join join={s.join} />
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

function Materials({ tree, farm, have, openItem }: { tree: ItemTree; farm: Farm; have: (n: string, t?: Tracked) => number | null; openItem: (o: Open) => void }) {
  const rows: ReactNode[] = [];
  const total = (slug: string | null) => tree.leaves.find(l => l.slug === slug)?.qty ?? 0;
  const walk = (n: Node, depth: number, forItem: string) => {
    const h = have(n.name, n.slug ? farm.bySlug(n.slug) : undefined);
    const sub = [n.how, n.map && !n.how?.includes(n.map) ? n.map : null].filter(Boolean).join(', ');
    rows.push(<Row key={rows.length} depth={depth} icon={n.children.length ? 'weapon' : 'bag'} owned={h != null && h >= Math.max(n.qty, total(n.slug))}
      name={<>{n.name}{sub && <span className="line2">{sub}</span>}</>}
      open={n.item_id != null ? () => openItem({ id: n.item_id!, name: n.name, need: n.qty, forItem }) : undefined}>
      {!n.children.length && <Join join={n.join} />}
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
          <Join join={l.join} /><span className="kv qty">{h != null ? <>{count(h)} /</> : 'x'}<b>{count(l.qty)}</b></span></Row>;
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

function FarmList({ farm, gear, have, openItem }: { farm: Farm; gear: Gear; have: (n: string, t?: Tracked) => number | null; openItem: (t: Tracked) => void }) {
  if (!farm.list.length) return <div className="empty"><div><Icon name="bag" className="big icon" /><h3>Your farming list is empty</h3>
    <p>Search an item, then click Add to farming list. On a merge, the Materials tab adds every part at once with the totals you need.</p></div></div>;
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
        <Join join={b?.join ?? null} />
        <button className="btn icon-btn" aria-label={`Remove ${t.name}`} title="Remove" onClick={() => farm.untrack(t.slug)}>
          <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4 4l8 8M12 4l-8 8" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" /></svg></button>
      </Row>;
    })}
  </ul></div>;
}
