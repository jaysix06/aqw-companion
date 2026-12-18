import { useEffect, useMemo, useRef, useState, type MouseEvent, type ReactNode } from 'react';
import { CloseX, copyText, Icon, ItemIcon, Vines } from '../lib/ui';
import { hideSelf, hotkeyStatus, startDrag, useShared, type HotkeyStatus } from '../lib/host';
import { count, data, niceDate, onQuestRead, onWikiLink } from '../lib/data';
import { useDataStatus } from './useData';
import { Wiki, type WikiOpen } from './Wiki';
import { useGuides } from '../lib/guides';
import { BossesPage, bossTabs, ClassesPage, classTabs } from './GuidePages';
import { ItemsPage } from './Items';
import { useFarm } from '../lib/items';
import { useGear } from '../lib/gear';
import { SyncPage, syncTabs } from './SyncPage';
import { BuildsPage, buildTabs } from './Builds';
import { useBuilds } from '../lib/builds';
import { useTimers } from '../lib/timers';
import { useDock } from '../lib/dock';
import { mb, useUpdate } from '../lib/update';

type Page = 'bosses' | 'classes' | 'items' | 'wiki' | 'builds' | 'sync' | 'settings';
const PAGES: { id: Page; title: string; icon: string; search: string }[] = [
  { id: 'bosses', title: 'Bosses', icon: 'boss', search: 'Boss Name' },
  { id: 'classes', title: 'Classes', icon: 'class', search: 'Class Name' },
  { id: 'items', title: 'Items', icon: 'bag', search: 'Item Name' },
  { id: 'wiki', title: 'Wiki', icon: 'wiki', search: 'Search the wiki' },
  { id: 'builds', title: 'Builds', icon: 'builds', search: 'Class Name' },
  { id: 'sync', title: 'Sync', icon: 'sync', search: 'Item Name' },
  { id: 'settings', title: 'Settings', icon: 'cog', search: 'Setting' },
];

const dragFromChrome = (e: MouseEvent) => { if (e.button === 0 && e.target === e.currentTarget) startDrag(); };
const Row = ({ icon, owned, name, children }: { icon: string; owned?: boolean; name: ReactNode; children?: ReactNode }) =>
  <div className="r"><ItemIcon name={icon} owned={owned} /><span className="nm">{name}</span>{children}</div>;

function Toggle({ on, label, onChange, disabled }: { on: boolean; label: string; onChange?: (v: boolean) => void; disabled?: boolean }) {
  return <button className="toggle" role="switch" aria-checked={on} aria-label={label} disabled={disabled} onClick={() => onChange?.(!on)} />;
}

export function Panel() {
  const [page, setPage] = useState<Page>('bosses');
  const [view, setView] = useState(0);
  const [compact, setCompact] = useShared('compact', false);
  const [keys, setKeys] = useState<HotkeyStatus[]>([]);
  const [queries, setQueries] = useState<Partial<Record<Page, string>>>({});
  const [wikiTabs, setWikiTabs] = useState<[string, number?][]>([['Search'], ['Saved', 0]]);
  const [wikiLink, setWikiLink] = useState<WikiOpen | null>(null);
  const [itemTabs, setItemTabs] = useState<[string, number?][]>([['Farming list', 0], ['Search']]);
  const farm = useFarm();
  const gear = useGear();
  const d = useDataStatus();
  const g = useGuides();
  const b = useBuilds();
  const timers = useTimers();
  const dock = useDock(page === 'settings');
  const upd = useUpdate();
  const [marked, setMarked] = useShared<string[]>('ownedClasses', []);
  // Classes you marked by hand, plus the ones in your synced gear.
  const owned = useMemo(() => [...new Set([...marked, ...gear.classKeys])], [marked, gear.classKeys]);
  const [bossKey, setBossKey] = useShared('boss', '');
  const [classKey, setClassKey] = useShared('panelClass', '');
  const boss = g.bosses.find(b => b.key === bossKey) ?? g.bosses.find(b => b.layout === 'standard') ?? null;
  const cls = g.classes.find(c => c.key === classKey) ?? g.classes[0] ?? null;
  const openClass = (k: string) => { setClassKey(k); setPage('classes'); setView(1); };
  const openBoss = (k: string) => { setBossKey(k); setPage('bosses'); setView(1); };
  const openItem = (name: string) => { setQueries(q => ({ ...q, items: name })); setPage('items'); setView(1); };
  const setQuery = (p: Page, v: string) => setQueries(q => ({ ...q, [p]: v }));

  const tabs: Record<Page, [string, number?][]> = {
    bosses: bossTabs(boss, g.bosses.length, boss ? timers.of(boss.key).length : 0),
    classes: classTabs(cls, g.classes.length, g),
    items: itemTabs,
    wiki: wikiTabs,
    builds: buildTabs(b, gear, owned),
    sync: syncTabs(gear),
    settings: [['Overlay'], ['Hotkeys'], ['Data']],
  };
  const meta = PAGES.find(p => p.id === page)!;
  const go = (p: Page) => { setPage(p); setView(0); };
  const step = (d: number) => setView(v => (v + d + tabs[page].length) % tabs[page].length);

  useEffect(() => { hotkeyStatus().then(setKeys).catch(() => {}); }, []);
  // A wiki address from the game (or the app's start) opens here, on the Wiki page.
  useEffect(() => {
    const show = (url: string) => data.openLink(url).then(t => {
      if (!t) return;
      setPage('wiki');
      if (t.query) setQueries(q => ({ ...q, wiki: t.query! }));
      setWikiLink({ ...t, message: null, at: Date.now() });
    }).catch(() => {});
    data.takeLink().then(u => { if (u) show(u); }).catch(() => {});
    return onWikiLink(url => { data.takeLink().catch(() => {}); show(url); });
  }, []);
  // Ctrl+Shift+Q read the game's quest window: open that quest, or search for its title.
  useEffect(() => onQuestRead(r => {
    setPage('wiki');
    if (r.query) setQueries(q => ({ ...q, wiki: r.query! }));
    setWikiLink({ hit: r.hit, query: r.query, message: r.message, at: Date.now() });
  }), []);
  // The card's "Add timers" opens a page here.
  const [goto] = useShared<{ page: Page; view: number; at: number } | null>('goto', null);
  const seenGoto = useRef(goto?.at ?? 0);
  useEffect(() => {
    if (!goto || goto.at <= seenGoto.current) return;
    seenGoto.current = goto.at;
    setPage(goto.page); setView(goto.view);
  }, [goto]);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { hideSelf(); return; }
      const typing = ['INPUT', 'TEXTAREA', 'SELECT'].includes((document.activeElement as HTMLElement | null)?.tagName ?? '');
      if (typing || e.ctrlKey || e.altKey || e.metaKey) return;
      if (e.key.toLowerCase() === 'q') step(-1);
      if (e.key.toLowerCase() === 'e') step(1);
    };
    addEventListener('keydown', key);
    return () => removeEventListener('keydown', key);
  });

  return (
    <div className="panel win" role="dialog" aria-labelledby="pTitle">
      <Vines />
      <div className="win-body" onMouseDown={dragFromChrome}>
        <h2 className="title" id="pTitle" onMouseDown={dragFromChrome}>{meta.title}</h2>
        <label className="search p-search">
          <input placeholder={meta.search} aria-label="Search" value={queries[page] ?? ''} onChange={e => { setQueries({ ...queries, [page]: e.target.value }); if (page === 'bosses' || page === 'classes' || page === 'builds') setView(0); if (page === 'sync') setView(1); }} />
          <svg className="icon" viewBox="0 0 24 24" aria-hidden="true"><circle cx="10" cy="10" r="6.5" fill="none" stroke="#A0A0A0" strokeWidth="2.6" /><path d="M15 15l6 6" stroke="#A0A0A0" strokeWidth="3" strokeLinecap="round" /></svg>
        </label>
        <div className="tabs">
          <button className="key" aria-label="Previous tab" title="Previous tab (Q)" onClick={() => step(-1)}>Q</button>
          <div className="strip" role="tablist" aria-label="Views">
            {tabs[page].map(([n, c], i) =>
              <button key={n} className="tab" role="tab" aria-selected={i === view} onClick={() => setView(i)}>{n}{c != null && <> <span className="n">({c})</span></>}</button>)}
          </div>
          <button className="key" aria-label="Next tab" title="Next tab (E)" onClick={() => step(1)}>E</button>
        </div>
        <nav className="side" role="tablist" aria-orientation="vertical" aria-label="Sections">
          {PAGES.map(p => <button key={p.id} className="sq" role="tab" aria-selected={p.id === page} title={p.title} aria-label={p.title} onClick={() => go(p.id)}><Icon name={p.icon} /></button>)}
        </nav>

        <div className="p-body">
          <section className="p-page">
            {page === 'bosses' && <BossesPage g={g} boss={boss} setBoss={setBossKey} query={queries.bosses ?? ''} view={view} owned={owned} openClass={openClass} />}
            {page === 'classes' && <ClassesPage g={g} cls={cls} setCls={setClassKey} query={queries.classes ?? ''} view={view} owned={owned} marked={marked} setMarked={setMarked} openBoss={openBoss} />}

            {page === 'items' && <ItemsPage query={queries.items ?? ''} view={view} setView={setView} setTabs={setItemTabs} d={d} farm={farm} gear={gear} />}

            {page === 'wiki' && <Wiki query={queries.wiki ?? ''} setQuery={v => setQuery('wiki', v)} view={view} setView={setView} setTabs={setWikiTabs} d={d} link={wikiLink} />}

            {page === 'builds' && <BuildsPage g={g} b={b} gear={gear} cls={cls} setCls={setClassKey} owned={owned} query={queries.builds ?? ''} setQuery={v => setQuery('builds', v)}
              view={view} setView={setView} openClass={openClass} openBoss={openBoss} openItem={openItem} goSync={() => go('sync')} />}

            {page === 'sync' && <SyncPage gear={gear} view={view} query={queries.sync ?? ''} />}

            {page === 'settings' && <div className="list scroll"><ul className="rows">
              {view === 0 && <>
                <li><Row icon="cog" name="Compact card"><Toggle on={compact} label="Compact card" onChange={setCompact} /></Row></li>
                <li><Row icon="cog" name={<>Dock beside the game<span className="line2">{!dock.status?.dock
                  ? 'The card sits at the game window\'s right edge and follows it when it moves. The game needs to be windowed or borderless.'
                  : dock.status.following ? <>Following {dock.status.following.title} ({dock.status.following.process}).</>
                  : <>Waiting for {dock.status.wanted ?? 'the game'} to open. Start the game, or pick its window below.</>}</span></>}>
                  <Toggle on={!!dock.status?.dock} label="Dock beside the game" onChange={v => dock.setDock(v)} /></Row></li>
                {dock.status?.dock && <li><div className="r"><ItemIcon name="boss" /><span className="nm">Game window<span className="line2">Picked for you when left on Find it. Only its title, program and position are read.</span></span>
                  <select className="pick" aria-label="Game window" value={dock.status.wanted ? String(dock.list.find(w => w.title === dock.status!.wanted)?.id ?? 'kept') : ''}
                    onChange={e => dock.setDock(true, e.target.value === '' ? null : dock.list.find(w => String(w.id) === e.target.value))}>
                    <option value="">Find it</option>
                    {dock.status.wanted && !dock.list.some(w => w.title === dock.status!.wanted) && <option value="kept">{dock.status.wanted} (not open)</option>}
                    {dock.list.map(w => <option key={w.id} value={String(w.id)}>{w.title.length > 48 ? w.title.slice(0, 47) + '…' : w.title}</option>)}
                  </select>
                  <button className="btn" onClick={dock.loadList}>Refresh</button></div></li>}
                <li><Row icon="cog" name={<>Let clicks pass through the card<span className="line2">For a card over a maximized game. The card ignores the mouse until you turn this off here or from the tray icon.</span></>}>
                  <Toggle on={!!dock.status?.click_through} label="Let clicks pass through the card" onChange={v => dock.setClickThrough(v)} /></Row></li>
              </>}
              {view === 2 && <>
                <li><Row icon="sync" name={<>AQW Companion {upd.version}<span className="line2">{
                  upd.state.step === 'checking' ? 'Checking GitHub for a newer version…'
                  : upd.state.step === 'current' ? 'This is the newest version.'
                  : upd.state.step === 'found' ? <>Version {upd.state.info.version} is out.{upd.state.info.notes ? <> {upd.state.info.notes}</> : null}</>
                  : upd.state.step === 'installing' ? <>Downloading the update, {mb(upd.state.done, upd.state.total)}. The app restarts when it's installed.</>
                  : upd.state.step === 'error' ? upd.state.message
                  : 'Updates come from the project\'s GitHub releases, only when you check.'}</span></>}>
                  {upd.state.step === 'found'
                    ? <button className="btn pri" onClick={upd.install}>Install and restart</button>
                    : <button className="btn" onClick={upd.check} disabled={upd.state.step === 'checking' || upd.state.step === 'installing'}>
                        {upd.state.step === 'checking' ? 'Checking' : upd.state.step === 'installing' ? 'Installing' : 'Check for updates'}</button>}</Row></li>
                <li><Row icon="wiki" name={<>Wiki data{d.status?.ready && <span className="sub">, {count(d.status.items)} items, updated {niceDate(d.status.updated)}</span>}{!d.status?.ready && <span className="sub">, not downloaded</span>}</>}>
                  <button className="btn" onClick={d.update} disabled={d.busy}>{d.busy ? d.step || 'Working' : d.status?.ready ? 'Update' : 'Download'}</button></Row></li>
                {d.error && <li><Row icon="doom" name={<span className="sub">{d.error}</span>} /></li>}
                <li><Row icon="wiki" name={<>Saved wiki pages<span className="sub">, kept for offline use</span></>}><span className="kv"><b>{count(d.status?.saved_pages ?? 0)}</b></span></Row></li>
                <li><Row icon="guide" name={<>Class and boss guides{g.status?.ready ? <span className="sub">, {g.status.classes} classes and {g.status.bosses} bosses, updated {niceDate(g.status.updated)}</span> : <span className="sub">, not downloaded</span>}</>}>
                  <button className="btn" onClick={g.update} disabled={g.busy}>{g.busy ? g.step || 'Working' : g.status?.ready ? 'Update' : 'Download'}</button></Row></li>
                {g.error && <li><Row icon="doom" name={<span className="sub">{g.error}</span>} /></li>}
                {!!g.status?.as_text && <li><Row icon="guide" name={<>{g.status.as_text} guide tabs shown as text<span className="sub">, their layout is their own</span></>} /></li>}
                {g.status?.sources.map(s => <li key={s.url}><Row icon="guide" name={<>{s.name}<span className="sub">, {s.name.startsWith('Feedback') ? 'report mistakes in the guides here' : 'by AQW players, read on your PC for personal use'}</span></>}>
                  <button className="btn" onClick={e => copyText(e.currentTarget, s.url)}>Copy link</button></Row></li>)}
                <li><Row icon="guide" name={<>AQWikiTools by R41CY<span className="sub">, item, quest and map data (MIT licence)</span></>} /></li>
                <li><Row icon="guide" name={<>AQW Wiki contributors<span className="sub">, wiki pages and the text behind the data (CC BY-SA 3.0)</span></>} /></li>
                <li><Row icon="guide" name={<>Fondamento by Astigmatic<span className="sub">, title font (SIL Open Font Licence)</span></>} /></li>
              </>}
              {view === 1 && keys.map(k => <li key={k.keys}><Row icon={k.ok ? 'burst' : 'doom'} name={<>{k.action}{!k.ok && <span className="sub">, taken by another app</span>}</>}><span className="kbd">{k.keys}</span></Row></li>)}
            </ul></div>}
          </section>
        </div>

        <div className="p-foot">
          <div className="pill"><Icon name="class" /><span>{owned.length} <span className="u">{owned.length === 1 ? 'class' : 'classes'} owned</span></span></div>
          <div className="pill"><Icon name="wiki" /><span>{d.status?.ready ? <>{count(d.status.items)} <span className="u">items offline</span></> : <>No <span className="u">wiki data yet</span></>}</span></div>
        </div>
        <div className="p-spaces"><button className="plus" aria-label="Sync gear" title="Sync gear" onClick={() => go('sync')}>
          <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 2v12M2 8h12" stroke="#fff" strokeWidth="2.6" strokeLinecap="round" /></svg></button>
          <span>{gear.synced ? <><b>{count(gear.status?.total ?? 0)}</b> <span className="m">items synced</span></> : <span className="m">No gear synced</span>}</span></div>
      </div>
      <button className="x-gem" aria-label="Close panel" title="Close (Esc)" onClick={hideSelf}><CloseX /></button>
    </div>
  );
}
