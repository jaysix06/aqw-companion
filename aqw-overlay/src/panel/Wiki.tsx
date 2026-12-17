import { useEffect, useState, type MouseEvent, type ReactNode } from 'react';
import { count, data, hitIcon, niceDate, type Hit, type ItemDetail, type LocationDetail, type SavedPage, type WikiPage } from '../lib/data';
import { copyText, Icon, ItemIcon } from '../lib/ui';
import type { useDataStatus } from './useData';

type Data = ReturnType<typeof useDataStatus>;
const Row = ({ icon, name, children, onClick, sel }: { icon: string; name: ReactNode; children?: ReactNode; onClick?: () => void; sel?: boolean }) => (
  <li className={sel ? 'sel' : ''}>{onClick
    ? <button className="r" onClick={onClick}><ItemIcon name={icon} /><span className="nm">{name}</span>{children}</button>
    : <div className="r"><ItemIcon name={icon} /><span className="nm">{name}</span>{children}</div>}</li>
);

export function DataEmpty({ d }: { d: Data }) {
  return (
    <div className="empty"><div>
      <Icon name="wiki" className="big icon" />
      <h3>{d.busy ? d.step || 'Working' : 'Download the wiki data'}</h3>
      <p>{d.busy
        ? 'This takes about a minute. You can keep playing; the panel fills in when it finishes.'
        : 'Search 47,000 items, 10,000 quests and every map offline. About 49 MB from the AQWikiTools project on GitHub, saved on this PC.'}</p>
      {d.error && <p className="err" role="alert">{d.error}</p>}
      <button className="btn pri" onClick={d.update} disabled={d.busy}>{d.busy ? 'Downloading' : d.error ? 'Try again' : 'Download wiki data'}</button>
    </div></div>
  );
}

/** Live search, the saved-pages list and one open article. Tabs: Results, Saved, Article. */
export function Wiki({ query, view, setView, setTabs, d }: {
  query: string; view: number; setView: (v: number) => void; setTabs: (t: [string, number?][]) => void; d: Data;
}) {
  const [hits, setHits] = useState<Hit[]>([]);
  const [saved, setSaved] = useState<SavedPage[]>([]);
  const [open, setOpen] = useState<Hit | null>(null);
  const [back, setBack] = useState<Hit[]>([]);
  const q = query.trim();

  useEffect(() => {
    if (!d.status?.ready || !q) { setHits([]); return; }
    let live = true;
    const t = setTimeout(() => data.search(q).then(h => { if (live) { setHits(h); setView(0); } }).catch(() => {}), 140);
    return () => { live = false; clearTimeout(t); };
  }, [q, d.status?.ready]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (view === 1) data.saved().then(setSaved).catch(() => {}); }, [view, d.status?.saved_pages]);
  useEffect(() => {
    setTabs([[q ? 'Results' : 'Search', q ? hits.length : undefined], ['Saved', d.status?.saved_pages ?? 0], ...(open ? [['Article'] as [string]] : [])]);
  }, [q, hits.length, d.status?.saved_pages, open]); // eslint-disable-line react-hooks/exhaustive-deps

  const show = (h: Hit, from?: Hit | null) => { if (from) setBack(b => [...b.slice(-20), from]); setOpen(h); setView(2); };
  const followSlug = async (slug: string) => {
    const hit = await data.findSlug(slug).catch(() => null);
    show(hit ?? { kind: 'page', id: 0, name: slug.replace(/^\//, '').replace(/-/g, ' '), detail: 'Wiki page', slug }, open);
  };

  if (!d.status) return null;
  if (!d.status.ready) return <DataEmpty d={d} />;

  if (view === 2 && open) return <Article key={open.kind + open.id + open.slug} hit={open} follow={followSlug}
    goBack={back.length ? () => { setOpen(back[back.length - 1]); setBack(b => b.slice(0, -1)); } : undefined} onSaved={d.refresh} />;

  if (view === 1) return saved.length
    ? <div className="list scroll"><ul className="rows">{saved.map(p =>
        <Row key={p.slug} icon="wiki" name={p.title} onClick={() => followSlug('/' + p.slug)}><span className="kv">Saved<b>{niceDate(p.saved)}</b></span></Row>)}</ul></div>
    : <div className="empty"><div><Icon name="wiki" className="big icon" /><h3>No pages saved yet</h3><p>Pages you open are saved here, so they work without internet.</p></div></div>;

  if (!q) return (
    <div className="empty"><div><Icon name="wiki" className="big icon" /><h3>Search the wiki</h3>
      <p>Type an item, class, quest, map or merge shop. {count(d.status.items)} items and {count(d.status.quests)} quests are on this PC, updated {niceDate(d.status.updated)}.</p></div></div>
  );
  if (!hits.length) return <div className="empty"><div><h3>Nothing matches "{q}"</h3><p>Try fewer or shorter words, like "necro sword".</p></div></div>;
  return <div className="list scroll"><ul className="rows">{hits.map(h =>
    <Row key={h.kind + h.id + h.name} icon={hitIcon(h)} name={h.name} onClick={() => { setBack([]); show(h); }}><span className="kv">{h.detail}</span></Row>)}</ul></div>;
}

function Article({ hit, follow, goBack, onSaved }: { hit: Hit; follow: (slug: string) => void; goBack?: () => void; onSaved: () => void }) {
  const [item, setItem] = useState<ItemDetail | null>(null);
  const [loc, setLoc] = useState<LocationDetail | null>(null);
  const [page, setPage] = useState<WikiPage | null>(null);
  const [pageErr, setPageErr] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const slug = (hit.kind === 'item' || hit.kind === 'class' ? item?.slug : null) ?? hit.slug;

  useEffect(() => {
    if (hit.kind === 'item' || hit.kind === 'class') data.item(hit.id).then(setItem).catch(() => {});
    if (hit.kind === 'location') data.location(hit.id).then(setLoc).catch(() => {});
  }, [hit]);
  const load = (refresh: boolean) => {
    setLoading(true); setPageErr(null);
    data.wiki(slug, refresh).then(p => { setPage(p); onSaved(); }).catch(e => setPageErr(String(e))).finally(() => setLoading(false));
  };
  useEffect(() => { load(false); }, [slug]); // eslint-disable-line react-hooks/exhaustive-deps

  const link = (e: MouseEvent) => {
    const a = (e.target as HTMLElement).closest('a');
    const href = a?.getAttribute('href');
    if (href?.startsWith('#wiki:')) { e.preventDefault(); follow(href.slice(6)); }
  };
  const go = (s?: string | null) => (s ? () => follow(s) : undefined);
  const facts = item && [item.damage && `Damage ${item.damage}`, item.bonus_pct && `+${item.bonus_pct}% vs ${item.bonus_vs === 'All' ? 'all monsters' : item.bonus_vs}`, ...item.tags].filter(Boolean).join(', ');

  return (
    <div className="article scroll" onClick={link}>
      <div className="hdr"><Icon name={hitIcon(hit)} /><div><h2>{item?.name ?? loc?.name ?? hit.name}</h2><p>{facts || hit.detail}</p></div>
        {loc?.join_cmd && <button className="btn" onClick={e => copyText(e.currentTarget, loc.join_cmd!)}>Copy /join</button>}
        {goBack && <button className="btn" onClick={goBack}>Back</button>}
      </div>

      {item && <WaysToGet item={item} go={go} />}
      {loc && (loc.monsters.length > 0 || loc.shops.length > 0) && <><h3 className="sec">In this map</h3><ul className="rows">
        {loc.monsters.slice(0, 12).map(m => <Row key={'m' + m} icon="boss" name={m}><span className="kv">Monster</span></Row>)}
        {loc.shops.slice(0, 8).map(s => <Row key={'s' + s} icon="bag" name={s}><span className="kv">Shop</span></Row>)}
      </ul></>}

      <h3 className="sec">From the AQW Wiki</h3>
      {item?.description && !page && <p className="lede">{item.description}</p>}
      {loading && !page && <p className="note">Loading the wiki page.</p>}
      {pageErr && !page && <p className="note">{pageErr} {item ? 'The summary above works offline.' : ''} <button className="btn" onClick={() => load(true)}>Try again</button></p>}
      {page && <>
        <div className="wiki-html" dangerouslySetInnerHTML={{ __html: page.html }} />
        <p className="note">{page.stale ? "Couldn't reach the wiki, so this is the copy " : 'Saved '}{page.stale ? 'saved ' : ''}{niceDate(page.saved)} from the AQW Wiki, shared under CC BY-SA 3.0.{' '}
          <button className="btn" onClick={() => load(true)} disabled={loading}>{loading ? 'Refreshing' : 'Refresh'}</button></p>
      </>}
    </div>
  );
}

function WaysToGet({ item, go }: { item: ItemDetail; go: (s?: string | null) => (() => void) | undefined }) {
  const rows: ReactNode[] = [];
  const k = item.price_kind;
  if (k === 'Merge' && item.source) rows.push(<Row key="m" icon="wiki" name={<>Merge at {item.source}</>} onClick={go(item.source_slug)}><span className="kv">Merge</span></Row>);
  if (k === 'Drop' && item.source) rows.push(<Row key="d" icon="boss" name={<>Dropped by {item.source}</>} onClick={go(item.source_slug)}><span className="kv">{item.drop_rate ?? 'Drop'}</span></Row>);
  if (k === 'Quest' && item.source) rows.push(<Row key="q" icon="guide" name={<>Reward from {item.source}</>} onClick={go(item.source_slug)}><span className="kv">Quest</span></Row>);
  if (item.price) rows.push(<Row key="p" icon="bag" name={<>Buy for {item.price}</>}><span className="kv">Shop</span></Row>);
  for (const r of item.recipe) rows.push(<Row key={'r' + r.name} icon="bag" name={<><span className="sub">Needs </span>{r.name}</>} onClick={go(r.slug)}><span className="kv">x<b>{count(r.qty)}</b></span></Row>);
  for (const q of item.rewarded_by) rows.push(<Row key={'w' + q.id} icon="guide" name={<>{q.quest}{q.location && <span className="sub">, {q.location}</span>}</>} onClick={go(q.page_slug)}>
    <span className="kv">{q.random ? 'Chance of' : 'Gives'}<b>x{count(q.qty)}</b></span></Row>);
  for (const s of item.sold_in) if (s.shop !== item.source) rows.push(<Row key={'s' + s.slug} icon="wiki" name={<>{s.shop}{s.location && <span className="sub">, {s.location}</span>}</>} onClick={go(s.slug)}><span className="kv">Merge shop</span></Row>);
  if (!rows.length) return null;
  return <><h3 className="sec">Ways to get</h3><ul className="rows">{rows}</ul></>;
}
