import { useEffect, useState } from 'react';
import { count, data, hitIcon, isWikiUrl, niceDate, type Hit, type ItemDetail, type SavedPage } from '../lib/data';
import { items, type Farm, type ItemSources, type ItemTree, type Tracked } from '../lib/items';
import { Icon, iconFor, Row } from '../lib/ui';
import { useHotkeys } from '../lib/host';
import type { Gear } from '../lib/gear';
import type { useDataStatus } from './useData';
import { Article, Badges, DataEmpty, FullPage, itemHit, Pictures, tabName, type WikiOpen } from './Wiki';
import { FarmList, Materials, Sources, type Open } from './Items';

type Data = ReturnType<typeof useDataStatus>;

/** The filter chips over the results. */
const KINDS = ['Items', 'Quests', 'Maps', 'Shops', 'Pages'] as const;
type Kind = (typeof KINDS)[number];
const kindOf = (h: Hit): Kind => h.kind === 'item' || h.kind === 'class' ? 'Items' : h.kind === 'quest' ? 'Quests'
  : h.kind === 'location' ? 'Maps' : h.kind === 'shop' ? 'Shops' : 'Pages';
const isItem = (h: Hit) => h.kind === 'item' || h.kind === 'class';

/** Something open: a search hit, and for an item how many of it something else needs. */
interface Card { hit: Hit; need?: number; forItem?: string }

/**
 * One search for everything: items, quests, maps, shops and wiki pages, plus your farming
 * list and the pages saved for offline use. An opened item has its own tabs (ways to get it,
 * its merge materials, its wiki page); anything else opens as its wiki card. Back steps back
 * through what you opened, then to the list you opened it from.
 */
export function SearchPage({ query, setQuery, view, setView, setTabs, d, farm, gear, link }: {
  query: string; setQuery: (q: string) => void; view: number; setView: (v: number) => void;
  setTabs: (t: [string, number?][]) => void; d: Data; farm: Farm; gear: Gear; link: WikiOpen | null;
}) {
  const hk = useHotkeys();
  const [hits, setHits] = useState<Hit[]>([]);
  const [kind, setKind] = useState<Kind | null>(null);
  const [saved, setSaved] = useState<SavedPage[]>([]);
  const [open, setOpen] = useState<Card | null>(null);
  const [back, setBack] = useState<Card[]>([]);
  /** The list view to go back to when Back has nothing else to step through. */
  const [from, setFrom] = useState(0);
  /** Why a quest lookup came up empty, shown until the next search. */
  const [note, setNote] = useState<string | null>(null);
  // The open item's parts, loaded here because its tabs show their counts.
  const [item, setItem] = useState<ItemDetail | null>(null);
  const [src, setSrc] = useState<ItemSources | null>(null);
  const [tree, setTree] = useState<ItemTree | null>(null);
  const q = query.trim();

  const have = (name: string, t?: Tracked) => gear.haveOf(name) ?? t?.have ?? null;

  useEffect(() => {
    if (!d.status?.ready || !q) { setHits([]); return; }
    let live = true;
    // A wiki address typed or pasted in opens what it points to.
    if (isWikiUrl(q)) {
      data.openLink(q).then(t => {
        if (!live || !t) return;
        if (t.hit) { setQuery(''); show({ hit: t.hit }, false); } else if (t.query) setQuery(t.query);
      }).catch(() => {});
      return () => { live = false; };
    }
    const t = setTimeout(() => data.search(q).then(h => {
      if (!live) return;
      setHits(h); setKind(null);
      setOpen(null); setBack([]); setView(0);
    }).catch(() => {}), 140);
    return () => { live = false; clearTimeout(t); };
  }, [q, d.status?.ready]); // eslint-disable-line react-hooks/exhaustive-deps

  // A link from the game, or the quest hotkey: open it as a fresh start.
  useEffect(() => {
    if (!link) return;
    setNote(link.message);
    if (link.hit) show({ hit: link.hit }, false); else { setOpen(null); setView(0); }
  }, [link?.at]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    setItem(null); setSrc(null); setTree(null);
    if (!open || !isItem(open.hit)) return;
    let live = true;
    const id = open.hit.id;
    data.item(id).then(i => live && setItem(i)).catch(() => {});
    items.tree(id).then(t => live && setTree(t)).catch(() => {});
    items.sources(id).then(s => live && setSrc(s)).catch(() => live && setSrc({ sources: [], wiki: 'missing' }));
    return () => { live = false; };
  }, [open]);

  const hasTree = !!tree?.tree.children.length;
  const names: string[] = !open ? ['Results', 'Farming list', 'Saved pages']
    : isItem(open.hit) ? ['Ways to get', ...(hasTree ? ['Materials'] : []), 'Wiki page'] : [tabName(open.hit)];
  const tab = names[Math.min(view, names.length - 1)];
  useEffect(() => {
    if (!open) setTabs([['Results', q ? hits.length : undefined], ['Farming list', farm.list.length], ['Saved pages', d.status?.saved_pages ?? 0]]);
    else if (isItem(open.hit)) setTabs([['Ways to get', src?.sources.length], ...(hasTree ? [['Materials'] as [string]] : []), ['Wiki page']]);
    else setTabs([[tabName(open.hit)]]);
  }, [open, q, hits.length, farm.list.length, d.status?.saved_pages, src, hasTree]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (tab === 'Saved pages') data.saved().then(setSaved).catch(() => {}); }, [tab, d.status?.saved_pages]);

  /** Open a card. From another card, Back returns to that one; from a list, to the list. */
  function show(c: Card, keepBack = true) {
    if (keepBack && open) setBack(b => [...b.slice(-20), open]);
    else { setBack([]); if (!open) setFrom(view); }
    setOpen(c); setView(0);
  }
  const goBack = () => {
    if (back.length) { setOpen(back[back.length - 1]); setBack(b => b.slice(0, -1)); setView(0); }
    else { setOpen(null); setView(from); }
  };
  const follow = (h: Hit) => show({ hit: h });
  const followSlug = async (slug: string) => {
    const hit = await data.findSlug(slug).catch(() => null);
    show({ hit: hit ?? { kind: 'page', id: 0, name: slug.replace(/^\//, '').replace(/-/g, ' '), detail: 'Wiki page', slug } });
  };
  const openItem = (o: Open, keepBack = true) => show({ hit: { kind: 'item', id: o.id, name: o.name, detail: 'Item', slug: '' }, need: o.need, forItem: o.forItem }, keepBack);

  if (!d.status) return null;
  if (!d.status.ready) return <DataEmpty d={d} />;

  if (open && !isItem(open.hit)) return <Article key={open.hit.kind + open.hit.id + open.hit.slug} hit={open.hit} follow={follow} followSlug={followSlug} goBack={goBack} onSaved={d.refresh} />;

  if (open) {
    const slug = item?.slug ?? open.hit.slug;
    const tracked = item ? farm.bySlug(item.slug) : undefined;
    const facts = item && [item.damage && `Damage ${item.damage}`, item.bonus_pct && `+${item.bonus_pct}% vs ${item.bonus_vs === 'All' ? 'all monsters' : item.bonus_vs}`,
      item.category.replace(/-/g, ' ')].filter(Boolean).join(', ');
    const track = () => item && (tracked
      ? farm.untrack(item.slug)
      : farm.track([{ slug: item.slug, item_id: item.id, name: item.name, target: open.need ?? 1, have: 0, for_item: open.forItem ?? null }]));
    return (
      <div className="article scroll">
        <div className="hdr"><Icon name={iconFor(item?.category)} /><div className="hdr-t"><h2>{item?.name ?? open.hit.name}<Badges list={item?.tags ?? []} /></h2>
          <p>{tracked ? <>Farming list: {count(tracked.have)} of {count(tracked.target)}{tracked.for_item ? `, for ${tracked.for_item}` : ''}</>
            : open.need ? <>{count(open.need)} needed{open.forItem ? ` for ${open.forItem}` : ''}</> : facts}</p></div>
          <button className="btn" aria-pressed={!!tracked} onClick={track} disabled={!item}>{tracked ? 'On farming list' : 'Add to farming list'}</button>
          <button className="btn" onClick={goBack}>Back</button>
        </div>
        {tab === 'Ways to get' && <>
          {item?.description && <p className="lede">{item.description}</p>}
          <Sources src={src} item={item} have={have} openItem={o => openItem({ ...o, forItem: item?.name })} />
          {item?.price && <p className="note">Price: {item.price}</p>}
        </>}
        {tab === 'Materials' && tree && <Materials tree={tree} farm={farm} have={have} openItem={o => openItem(o)} />}
        {tab === 'Wiki page' && <>
          <Pictures slug={slug} name={item?.name ?? open.hit.name} start={!!slug} />
          <FullPage key={slug} slug={slug} startOpen followSlug={followSlug} onSaved={d.refresh} />
        </>}
      </div>
    );
  }

  if (tab === 'Farming list') return <FarmList farm={farm} gear={gear} have={have}
    openItem={t => { const h = itemHit({ item_id: t.item_id, name: t.name, slug: t.slug }); if (h) show({ hit: h, need: t.target, forItem: t.for_item ?? undefined }, false); }} />;

  if (tab === 'Saved pages') return saved.length
    ? <div className="list scroll"><ul className="rows">{saved.map(p =>
        <Row key={p.slug} icon="wiki" name={p.title} onClick={() => followSlug('/' + p.slug)}><span className="kv">Saved<b>{niceDate(p.saved)}</b></span></Row>)}</ul></div>
    : <div className="empty"><div><Icon name="wiki" className="big icon" /><h3>No pages saved yet</h3><p>Wiki pages you open are saved here, so they work without internet.</p></div></div>;

  const noteBar = note && <p className="read-note" role="status"><Icon name="guide" />{note}<button className="btn" onClick={() => setNote(null)}>OK</button></p>;
  if (!q) return <>{noteBar}
    <div className="empty"><div><Icon name="wiki" className="big icon" /><h3>Search items, quests, maps and shops</h3>
      <p>Type a name or paste a wiki link. Or open a quest in the game and press {hk.keys('quest') || 'the quest hotkey'}. {count(d.status.items)} items and {count(d.status.quests)} quests are on this PC, updated {niceDate(d.status.updated)}.</p></div></div>
  </>;
  if (isWikiUrl(q)) return <div className="empty"><div><h3>Opening the link</h3></div></div>;
  if (!hits.length) return <>{noteBar}<div className="empty"><div><h3>Nothing matches "{q}"</h3><p>Try fewer or shorter words, like "void aura".</p></div></div></>;

  const counts = KINDS.map(k => [k, hits.filter(h => kindOf(h) === k).length] as const).filter(([, n]) => n > 0);
  const shown = kind ? hits.filter(h => kindOf(h) === kind) : hits;
  return <>{noteBar}
    {counts.length > 1 && <div className="chips" role="group" aria-label="Show">
      <button className="btn chip" aria-pressed={kind == null} onClick={() => setKind(null)}>All ({hits.length})</button>
      {counts.map(([k, n]) => <button key={k} className="btn chip" aria-pressed={kind === k} onClick={() => setKind(k)}>{k} ({n})</button>)}
    </div>}
    <div className="list scroll"><ul className="rows">{shown.map(h =>
      <Row key={h.kind + h.id + h.name} icon={hitIcon(h)} owned={isItem(h) && gear.haveOf(h.name) != null} name={h.name}
        onClick={() => { show({ hit: h }, false); setNote(null); }}><span className="kv">{h.detail}</span></Row>)}</ul></div>
  </>;
}
