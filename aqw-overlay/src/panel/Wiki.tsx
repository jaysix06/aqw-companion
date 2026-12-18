import { useEffect, useState, type MouseEvent, type ReactNode } from 'react';
import {
  count, data, hitIcon, isWikiUrl, niceDate,
  type Hit, type ItemDetail, type MapCard, type QuestCard, type QuestPage, type SavedPage, type Thing, type WikiPage,
} from '../lib/data';
import { items, SOURCE_ICON, type Source } from '../lib/items';
import { copyText, Icon, ItemIcon, Loading } from '../lib/ui';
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

/** A wiki link to show: a hit to open or words to search for. `at` makes each hand-off new. */
export interface WikiOpen { hit: Hit | null; query: string | null; message: string | null; at: number }

/** The /join for a place as a button that copies it, or "Here" when it's the map you're in. */
export function JoinBtn({ join, here }: { join: string | null | undefined; here?: boolean }) {
  if (here) return <span className="here" title="Same map as the quest">Here</span>;
  if (!join) return null;
  return <button className="btn join" title={`Copy ${join}`} onClick={e => { e.stopPropagation(); copyText(e.currentTarget, join); }}>{join}</button>;
}

const BADGE_CLASS: Record<string, string> = { AC: 'ac', Legend: 'legend', Rare: 'rare', Seasonal: 'season', 'Pseudo rare': 'rare', 'Special offer': 'ac', 'Hard farm': 'farm', Daily: 'daily', Member: 'legend' };
export const Badges = ({ list }: { list: string[] }) => list.length
  ? <span className="badges">{list.map(b => <span key={b} className={'bdg ' + (BADGE_CLASS[b] ?? '')}>{b}</span>)}</span> : null;

/** Live search, the saved-pages list and one open card. Tabs: Results, Saved, and the open card. */
export function Wiki({ query, setQuery, view, setView, setTabs, d, link }: {
  query: string; setQuery: (q: string) => void; view: number; setView: (v: number) => void; setTabs: (t: [string, number?][]) => void; d: Data;
  link: WikiOpen | null;
}) {
  const [hits, setHits] = useState<Hit[]>([]);
  const [saved, setSaved] = useState<SavedPage[]>([]);
  const [open, setOpen] = useState<Hit | null>(null);
  const [back, setBack] = useState<Hit[]>([]);
  /** Why a quest lookup came up empty, shown until the next search. */
  const [note, setNote] = useState<string | null>(null);
  const q = query.trim();

  useEffect(() => {
    if (!d.status?.ready || !q) { setHits([]); return; }
    let live = true;
    // A wiki address typed or pasted in opens what it points to.
    if (isWikiUrl(q)) {
      data.openLink(q).then(t => {
        if (!live || !t) return;
        if (t.hit) { setQuery(''); setBack([]); show(t.hit); } else if (t.query) setQuery(t.query);
      }).catch(() => {});
      return () => { live = false; };
    }
    const t = setTimeout(() => data.search(q).then(h => { if (live) { setHits(h); setView(0); } }).catch(() => {}), 140);
    return () => { live = false; clearTimeout(t); };
  }, [q, d.status?.ready]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (view === 1) data.saved().then(setSaved).catch(() => {}); }, [view, d.status?.saved_pages]);
  useEffect(() => {
    setTabs([[q ? 'Results' : 'Search', q ? hits.length : undefined], ['Saved', d.status?.saved_pages ?? 0], ...(open ? [[tabName(open)] as [string]] : [])]);
  }, [q, hits.length, d.status?.saved_pages, open]); // eslint-disable-line react-hooks/exhaustive-deps
  // A link from the game: open it as a fresh start.
  useEffect(() => {
    if (!link) return;
    setNote(link.message);
    if (link.hit) { setBack([]); show(link.hit); } else if (link.query) setView(0);
  }, [link?.at]); // eslint-disable-line react-hooks/exhaustive-deps

  function show(h: Hit, from?: Hit | null) { if (from) setBack(b => [...b.slice(-20), from]); setOpen(h); setView(2); }
  const follow = (h: Hit) => show(h, open);
  const followSlug = async (slug: string) => {
    const hit = await data.findSlug(slug).catch(() => null);
    show(hit ?? { kind: 'page', id: 0, name: slug.replace(/^\//, '').replace(/-/g, ' '), detail: 'Wiki page', slug }, open);
  };

  if (!d.status) return null;
  if (!d.status.ready) return <DataEmpty d={d} />;

  if (view === 2 && open) return <Article key={open.kind + open.id + open.slug} hit={open} follow={follow} followSlug={followSlug}
    goBack={back.length ? () => { setOpen(back[back.length - 1]); setBack(b => b.slice(0, -1)); } : undefined} onSaved={d.refresh} />;

  if (view === 1) return saved.length
    ? <div className="list scroll"><ul className="rows">{saved.map(p =>
        <Row key={p.slug} icon="wiki" name={p.title} onClick={() => followSlug('/' + p.slug)}><span className="kv">Saved<b>{niceDate(p.saved)}</b></span></Row>)}</ul></div>
    : <div className="empty"><div><Icon name="wiki" className="big icon" /><h3>No pages saved yet</h3><p>Pages you open are saved here, so they work without internet.</p></div></div>;

  const noteBar = note && <p className="read-note" role="status"><Icon name="guide" />{note}<button className="btn" onClick={() => setNote(null)}>OK</button></p>;
  if (!q) return (<>{noteBar}
    <div className="empty"><div><Icon name="wiki" className="big icon" /><h3>Search the wiki</h3>
      <p>Type a quest, item, class, map or merge shop, or paste a wiki link. Or open a quest in the game and press Ctrl+Shift+Q. {count(d.status.items)} items and {count(d.status.quests)} quests are on this PC, updated {niceDate(d.status.updated)}.</p></div></div>
  </>);
  if (isWikiUrl(q)) return <div className="empty"><div><h3>Opening the link</h3></div></div>;
  if (!hits.length) return <>{noteBar}<div className="empty"><div><h3>Nothing matches "{q}"</h3><p>Try fewer or shorter words, like "necro sword".</p></div></div></>;
  return <>{noteBar}<div className="list scroll"><ul className="rows">{hits.map(h =>
    <Row key={h.kind + h.id + h.name} icon={hitIcon(h)} name={h.name} onClick={() => { setBack([]); show(h); setNote(null); }}><span className="kv">{h.detail}</span></Row>)}</ul></div></>;
}

const isQuestPage = (h: Hit) => h.kind === 'quest' && h.detail === 'Quest page';
const tabName = (h: Hit) => isQuestPage(h) ? 'Quests' : h.kind === 'quest' ? 'Quest' : h.kind === 'location' ? 'Map' : h.kind === 'item' || h.kind === 'class' ? 'Item' : 'Page';
const itemHit = (t: { item_id: number | null; name: string; slug: string | null }): Hit | null =>
  t.item_id == null ? null : { kind: 'item', id: t.item_id, name: t.name, detail: 'Item', slug: t.slug ?? '' };
const sameJoin = (a?: string | null, b?: string | null) => !!a && !!b && a.trim().toLowerCase() === b.trim().toLowerCase();

/** The header every card starts with. */
function Head({ icon, name, sub, badges, goBack, children }: { icon: string; name: string; sub?: ReactNode; badges?: string[]; goBack?: () => void; children?: ReactNode }) {
  return <div className="hdr"><Icon name={icon} /><div className="hdr-t"><h2>{name}<Badges list={badges ?? []} /></h2>{sub && <p>{sub}</p>}</div>
    {children}{goBack && <button className="btn" onClick={goBack}>Back</button>}</div>;
}

/** The big "where it is" strip: the map's name and its /join. */
function Where({ label, name, join, onOpen }: { label: string; name: string | null; join: string | null; onOpen?: () => void }) {
  if (!name && !join) return null;
  return <div className="where"><span className="lbl">{label}</span>
    {onOpen ? <button className="nm link" onClick={onOpen}>{name ?? join}</button> : <span className="nm">{name ?? join}</span>}
    <JoinBtn join={join} /></div>;
}

function Article({ hit, follow, followSlug, goBack, onSaved }: {
  hit: Hit; follow: (h: Hit) => void; followSlug: (slug: string) => void; goBack?: () => void; onSaved: () => void;
}) {
  const body = hit.kind === 'quest' && !isQuestPage(hit) ? <QuestView id={hit.id} follow={follow} followSlug={followSlug} goBack={goBack} />
    : isQuestPage(hit) ? <QuestPageView hit={hit} follow={follow} goBack={goBack} />
    : hit.kind === 'location' ? <MapView id={hit.id} followSlug={followSlug} goBack={goBack} />
    : hit.kind === 'item' || hit.kind === 'class' ? <ItemView hit={hit} followSlug={followSlug} goBack={goBack} />
    : <Head icon={hitIcon(hit)} name={hit.name} sub={hit.detail} goBack={goBack} />;
  const plain = hit.kind === 'shop' || hit.kind === 'page';
  return <div className="article scroll">{body}<FullPage slug={hit.slug} startOpen={plain} followSlug={followSlug} onSaved={onSaved} /></div>;
}

// ---------------------------------------------------------------- quest

function QuestView({ id, follow, followSlug, goBack }: { id: number; follow: (h: Hit) => void; followSlug: (slug: string) => void; goBack?: () => void }) {
  const [q, setQ] = useState<QuestCard | null | undefined>(undefined);
  useEffect(() => { data.quest(id).then(setQ).catch(() => setQ(null)); }, [id]);
  if (q === undefined) return <Loading text="Loading the quest." />;
  if (!q) return <p className="note">This quest isn't in the data.</p>;
  const pay = [q.gold && `${count(q.gold)} gold`, q.exp && `${count(q.exp)} XP`].filter(Boolean).join(', ');
  return <>
    <Head icon="guide" name={q.name} badges={q.badges} goBack={goBack}
      sub={<>{q.npc ? <>From {q.npc}, </> : null}<button className="link" onClick={() => followSlug(q.page_slug)}>{q.page}</button></>} />
    <Where label="Location" name={q.map} join={q.join} onOpen={q.map_slug ? () => followSlug(q.map_slug!) : undefined} />
    {q.requirements && <p className="req"><b>Before you start:</b> {q.requirements}</p>}
    {q.needs.length > 0 && <><h3 className="sec">Needs</h3><ul className="rows">
      {q.needs.map(t => <NeedRow key={t.name} t={t} here={q.join} follow={follow} />)}</ul></>}
    {(q.rewards.length > 0 || pay) && <><h3 className="sec">Rewards</h3><ul className="rows">
      {pay && <Row icon="bag" name={pay} />}
      {q.rewards.map(t => <ThingRow key={t.name} t={t} follow={follow}>
        <span className="kv">{t.random ? 'Chance of ' : ''}x<b>{count(t.qty)}</b></span></ThingRow>)}</ul></>}
  </>;
}

const catIcon = (c?: string | null) => !c ? 'bag' : /helm|hood/.test(c) ? 'helm' : /cape/.test(c) ? 'cape'
  : /class|armor/.test(c) ? 'class' : /sword|axe|dagger|staff|wand|mace|polearm|bow|gun|gauntlet|whip|scythe|weapon/.test(c) ? 'weapon' : 'bag';

/** An item row: its name opens the item, with its badges beside it. */
function ThingRow({ t, follow, line2, children }: { t: Thing; follow: (h: Hit) => void; line2?: ReactNode; children?: ReactNode }) {
  const h = itemHit(t);
  const name = <>{t.name}<Badges list={t.badges} /></>;
  return <li><div className="r"><ItemIcon name={catIcon(t.category)} />
    <span className="nm">{h ? <button className="link" onClick={() => follow(h)}>{name}</button> : name}{line2}</span>{children}</div></li>;
}

/** One way to get something, as a line under it. */
interface Way { icon: string; how: string; map: string | null; join: string | null }

/** "Sold for AC" with no shop: the downloaded data never names the shop; the wiki page does. */
const vague = (s: Source) => s.kind === 'shop' && !s.map && !s.slug;

function wayOf(s: Source): Way {
  const how = s.kind === 'merge' ? `Merge at ${s.name}` : s.kind === 'quest' ? `Quest: ${s.name}${s.daily && !/daily/i.test(s.name) ? ' (daily)' : ''}`
    : s.kind === 'drop' ? `Dropped by ${s.name}` : s.kind === 'map' ? (s.map && s.name === s.map ? `Sold or found in ${s.map}` : s.name)
    : s.kind === 'shop' ? `${s.name}, shop not known` : s.name;
  // The map goes after the words, unless they already name it.
  return { icon: SOURCE_ICON[s.kind], how, map: s.map && !how.includes(s.map) ? s.map : null, join: s.join };
}

/** What a quest needs, and where to get it: "Here" when it's the quest's own map. */
function NeedRow({ t, here, follow }: { t: Thing; here: string | null; follow: (h: Hit) => void }) {
  const [src, setSrc] = useState<Source[] | null>(null);
  /** Still checking the wiki page for places the data lacks. */
  const [more, setMore] = useState(false);
  const [all, setAll] = useState(false);
  const byDrop = t.drops.length > 0;
  useEffect(() => {
    if (byDrop || t.item_id == null) return;
    // Until the wiki page is in, leave out a shop the data can't name.
    return items.sourcesInTwo(t.item_id, s => { setSrc(s.wiki === 'later' ? s.sources.filter(x => !vague(x)) : s.sources); setMore(s.wiki === 'later'); }, () => { setSrc([]); setMore(false); });
  }, [t.item_id, byDrop]);

  const ways: Way[] = byDrop ? t.drops.map(p => ({ icon: 'boss', how: `Dropped by ${p.monster}`, map: p.map, join: p.join })) : (src ?? []).map(wayOf);
  // The quest's own map first; each place once.
  const seen = new Set<string>();
  const sorted = [...ways].sort((a, b) => +sameJoin(b.join, here) - +sameJoin(a.join, here))
    .filter(w => { const k = w.how + '|' + (w.join ?? w.map); if (seen.has(k)) return false; seen.add(k); return true; });
  const shown = all ? sorted : sorted.slice(0, 2);
  const loading = !byDrop && t.item_id != null && src === null;

  return <>
    <ThingRow t={t} follow={follow}><span className="kv qty">x<b>{count(t.qty)}</b></span></ThingRow>
    {(loading || (more && !sorted.length)) && <li className="in way"><div className="r"><Loading className="nm" text={loading ? 'Looking up where to get it.' : 'Checking its wiki page.'} /></div></li>}
    {!loading && !more && !sorted.length && <li className="in way"><div className="r"><span className="nm sub">{t.item_id == null ? 'Not in the item data. Check the quest text in game.' : 'No place in the data or on its wiki page.'}</span></div></li>}
    {shown.map((w, i) => {
      const isHere = sameJoin(w.join, here);
      return <li key={i} className="in way"><div className="r"><ItemIcon name={w.icon} />
        <span className="nm">{w.how}{w.map && !isHere && <span className="sub">, {w.map}</span>}</span>
        <JoinBtn join={w.join} here={isHere} /></div></li>;
    })}
    {sorted.length > 2 && <li className="in way"><div className="r"><button className="link more" onClick={() => setAll(!all)}>
      {all ? 'Fewer' : `${sorted.length - 2} more ${sorted.length - 2 === 1 ? 'way' : 'ways'}`}</button></div></li>}
  </>;
}

// ---------------------------------------------------------------- quest page

function QuestPageView({ hit, follow, goBack }: { hit: Hit; follow: (h: Hit) => void; goBack?: () => void }) {
  const [p, setP] = useState<QuestPage | null | undefined>(undefined);
  useEffect(() => { data.questPage(hit.slug).then(setP).catch(() => setP(null)); }, [hit.slug]);
  if (p === undefined) return <Loading text="Loading the quests." />;
  if (!p) return <Head icon="guide" name={hit.name} sub="No quests listed in the data." goBack={goBack} />;
  const maps = [...new Set(p.quests.map(q => q.join).filter(Boolean))];
  return <>
    <Head icon="guide" name={p.name} sub={`${p.quests.length} ${p.quests.length === 1 ? 'quest' : 'quests'}`} goBack={goBack} />
    {maps.length === 1 && <Where label="Location" name={p.quests.find(q => q.join)?.map ?? null} join={maps[0]!} />}
    <ul className="rows">{p.quests.map(q => <li key={q.id}><div className="r"><ItemIcon name="guide" />
      <span className="nm"><button className="link" onClick={() => follow({ kind: 'quest', id: q.id, name: q.name, detail: p.name, slug: p.slug })}>{q.name}<Badges list={q.badges} /></button>
        {maps.length > 1 && q.map && <span className="line2">{q.map}</span>}</span>
      {maps.length > 1 && <JoinBtn join={q.join} />}</div></li>)}</ul>
  </>;
}

// ---------------------------------------------------------------- map

function MapView({ id, followSlug, goBack }: { id: number; followSlug: (slug: string) => void; goBack?: () => void }) {
  const [m, setM] = useState<MapCard | null | undefined>(undefined);
  useEffect(() => { data.map(id).then(setM).catch(() => setM(null)); }, [id]);
  if (m === undefined) return <Loading text="Loading the map." />;
  if (!m) return <p className="note">This map isn't in the data.</p>;
  const list = (title: string, icon: string, links: { name: string; slug: string | null }[]) => links.length > 0 && <>
    <h3 className="sec">{title}</h3><ul className="rows">{links.map(l =>
      <Row key={l.name} icon={icon} name={l.name} onClick={l.slug ? () => followSlug(l.slug!) : undefined} />)}</ul></>;
  return <>
    <Head icon="boss" name={m.name} badges={m.badges} sub={m.room_limit ? `Up to ${m.room_limit} players per room` : undefined} goBack={goBack} />
    <Where label="Join" name={m.name} join={m.join} />
    {m.access.length > 0 && <p className="req"><b>Getting there:</b> {m.access.join('; ')}</p>}
    {list('Quests', 'guide', m.quest_pages)}
    {list('Monsters', 'boss', m.monsters)}
    {list('Shops', 'bag', m.shops)}
  </>;
}

// ---------------------------------------------------------------- item

function ItemView({ hit, followSlug, goBack }: { hit: Hit; followSlug: (slug: string) => void; goBack?: () => void }) {
  const [item, setItem] = useState<ItemDetail | null>(null);
  const [src, setSrc] = useState<Source[] | null>(null);
  /** Still adding places from the wiki page, after the downloaded data's. */
  const [more, setMore] = useState(true);
  useEffect(() => {
    let live = true;
    setSrc(null); setMore(true);
    data.item(hit.id).then(i => live && setItem(i)).catch(() => {});
    const stop = items.sourcesInTwo(hit.id, s => { setSrc(s.sources); setMore(s.wiki === 'later'); }, () => { setSrc([]); setMore(false); });
    return () => { live = false; stop(); };
  }, [hit.id]);
  // Until the wiki page is in, leave out a shop the data can't name.
  const listed = src && (more ? src.filter(s => !vague(s)) : src);
  const facts = item && [item.damage && `Damage ${item.damage}`, item.bonus_pct && `+${item.bonus_pct}% vs ${item.bonus_vs === 'All' ? 'all monsters' : item.bonus_vs}`,
    item.category.replace(/-/g, ' ')].filter(Boolean).join(', ');
  return <>
    <Head icon={hitIcon(hit)} name={item?.name ?? hit.name} badges={item?.tags} sub={facts || hit.detail} goBack={goBack} />
    {item?.description && <p className="lede">{item.description}</p>}
    <h3 className="sec">Where to get it</h3>
    {src === null && <Loading text="Looking up where to get it." />}
    {listed && !listed.length && !more && <p className="note">No place in the data or on its wiki page. It may be rare or retired.</p>}
    {listed && more && <Loading text={listed.length ? 'Checking the wiki page for more places.' : src!.some(vague) ? 'Finding which shop sells it, on its wiki page.' : 'Nothing in the downloaded data. Checking the wiki page.'} />}
    {listed && listed.length > 0 && <ul className="rows">{listed.map((s, i) => {
      const w = wayOf(s);
      const needs = s.needs.slice(0, 4).map(n => `${n.name} x${count(n.qty)}`).join(', ');
      return <li key={i}><div className="r"><ItemIcon name={w.icon} />
        <span className="nm">{s.slug ? <button className="link" onClick={() => followSlug(s.slug!)}>{w.how}</button> : w.how}
          {(w.map || needs) && <span className="line2">{[w.map, needs && `Needs ${needs}${s.needs.length > 4 ? '…' : ''}`].filter(Boolean).join('. ')}</span>}</span>
        <JoinBtn join={w.join} /></div></li>;
    })}</ul>}
    {item?.price && <p className="note">Price: {item.price}</p>}
    {item?.drop_rate && <p className="note">Drop rate: {item.drop_rate}, from the AQWikiTools rate list.</p>}
    {/* Their own section, last: they wait for the places above to finish first. */}
    <Pictures slug={hit.slug} name={item?.name ?? hit.name} start={src !== null && !more} />
  </>;
}

// ---------------------------------------------------------------- pictures

export interface Picture { src: string; label: string | null }

/** The item's pictures on its wiki page: not the little tag icons (AC, Legend) or class
 * skill icons. A Male/Female tab pair names each picture. */
export function picturesOf(html: string): Picture[] {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const small = /\/local--files\/(image-tags|classes-skills)\//;
  const srcs = [...doc.querySelectorAll('img')].map(i => i.getAttribute('src') ?? '')
    .filter(s => (s.startsWith('https://') || s.startsWith('data:image/')) && !small.test(s));
  const unique = [...new Set(srcs)];
  const tabs = [...doc.querySelectorAll('li')].map(l => l.textContent?.trim() ?? '').filter(t => /^(male|female)$/i.test(t));
  return unique.map((src, i) => ({ src, label: tabs.length === unique.length ? tabs[i] : null }));
}

/** The item's pictures, in their own section. The loader holds their place until the
 * pictures have downloaded; it only starts once `start` says the places above are done,
 * so what's already on this PC comes first. */
function Pictures({ slug, name, start }: { slug: string; name: string; start: boolean }) {
  const [pics, setPics] = useState<Picture[] | null>(null);
  /** Pictures that downloaded, and ones that couldn't. */
  const [done, setDone] = useState<Record<string, boolean>>({});
  useEffect(() => {
    setPics(null); setDone({});
    if (!start || !slug) return;
    let live = true;
    data.wiki(slug).then(p => live && setPics(picturesOf(p.html).slice(0, 2))).catch(() => live && setPics([]));
    return () => { live = false; };
  }, [slug, start]);
  const mark = (src: string, ok: boolean) => setDone(d => ({ ...d, [src]: ok }));
  const ready = pics !== null && pics.every(p => p.src in done);
  const good = pics?.filter(p => done[p.src]) ?? [];
  // Nothing to show: no section at all.
  if (pics !== null && (!pics.length || (ready && !good.length))) return null;
  return <section className="pics-sec" aria-busy={!ready}>
    <h3 className="sec">Pictures</h3>
    {!ready && <div className="pics-wait"><Loading text="Loading pictures from the wiki." /></div>}
    {pics && <div className="pics" hidden={!ready}>{pics.filter(p => !ready || done[p.src]).map(p =>
      <figure key={p.src}>
        <img src={p.src} alt={p.label ? `${name}, ${p.label.toLowerCase()}` : name} referrerPolicy="no-referrer"
          onLoad={() => mark(p.src, true)} onError={() => mark(p.src, false)} />
        {p.label && <figcaption>{p.label}</figcaption>}
      </figure>)}</div>}
  </section>;
}

// ---------------------------------------------------------------- the wiki's own page

/** The wiki page as the wiki has it, folded away unless there's nothing better to show. */
function FullPage({ slug, startOpen, followSlug, onSaved }: { slug: string; startOpen: boolean; followSlug: (slug: string) => void; onSaved: () => void }) {
  const [shown, setShown] = useState(startOpen);
  const [page, setPage] = useState<WikiPage | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const load = (refresh: boolean) => {
    setLoading(true); setErr(null);
    data.wiki(slug, refresh).then(p => { setPage(p); onSaved(); }).catch(e => setErr(String(e))).finally(() => setLoading(false));
  };
  useEffect(() => { if (shown && !page) load(false); }, [shown]); // eslint-disable-line react-hooks/exhaustive-deps
  const link = (e: MouseEvent) => {
    const href = (e.target as HTMLElement).closest('a')?.getAttribute('href');
    if (href?.startsWith('#wiki:')) { e.preventDefault(); followSlug(href.slice(6)); }
  };
  if (!slug) return null;
  if (!shown) return <button className="btn full-page" onClick={() => setShown(true)}>Show the full wiki page</button>;
  return <>
    <h3 className="sec">From the AQW Wiki</h3>
    {loading && !page && <Loading text="Loading the wiki page." />}
    {err && !page && <p className="note">{err} <button className="btn" onClick={() => load(true)}>Try again</button></p>}
    {page && <>
      <div className="wiki-html" onClick={link} dangerouslySetInnerHTML={{ __html: page.html }} />
      <p className="note">{page.stale ? "Couldn't reach the wiki, so this is the copy saved " : 'Saved '}{niceDate(page.saved)} from the AQW Wiki, shared under CC BY-SA 3.0.{' '}
        <button className="btn" onClick={() => load(true)} disabled={loading}>{loading ? 'Refreshing' : 'Refresh'}</button></p>
    </>}
  </>;
}
