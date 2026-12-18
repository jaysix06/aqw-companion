import { useEffect, useMemo, useRef, useState, type MouseEvent } from 'react';
import { CloseX, Icon, showToast, Toast, Vines } from '../lib/ui';
import { closePanel, startDrag, useShared } from '../lib/host';
import { data, onQuestRead, onWikiLink } from '../lib/data';
import { useDataStatus } from './useData';
import type { WikiOpen } from './Wiki';
import { useGuides } from '../lib/guides';
import { BossesPage, bossTabs, ClassesPage, classTabs } from './GuidePages';
import { SearchPage } from './Search';
import { useFarm } from '../lib/items';
import { useGear } from '../lib/gear';
import { BuildsPage, buildTabs } from './Builds';
import { useBuilds } from '../lib/builds';
import { useTimers } from '../lib/timers';
import { ABOUT_TAB, GEAR_TAB, SettingsPage, SETTINGS_TABS } from './Settings';
import { CHECK_AT_START, checkAtStart } from '../lib/update';
import { FirstRun, useFirstRun } from './FirstRun';

type Page = 'bosses' | 'classes' | 'search' | 'builds' | 'settings';
const PAGES: { id: Page; title: string; icon: string; search: string }[] = [
  { id: 'bosses', title: 'Bosses', icon: 'boss', search: 'Find a boss' },
  { id: 'classes', title: 'Classes', icon: 'class', search: 'Find a class' },
  { id: 'search', title: 'Search', icon: 'wiki', search: 'Search items, quests, maps and shops' },
  { id: 'builds', title: 'Builds', icon: 'builds', search: 'Find a class' },
  { id: 'settings', title: 'Settings', icon: 'cog', search: 'Find a setting, like hotkey or sync' },
];

const SETTINGS_TAB_LIST: [string, number?][] = SETTINGS_TABS.map(t => [t]);

const dragFromChrome = (e: MouseEvent) => { if (e.button === 0 && e.target === e.currentTarget) startDrag(); };

export function Panel() {
  const [page, setPage] = useState<Page>('bosses');
  const [view, setView] = useState(0);
  const [queries, setQueries] = useState<Partial<Record<Page, string>>>({});
  const [searchTabs, setSearchTabs] = useState<[string, number?][]>([['Results'], ['Farming list'], ['Saved pages']]);
  const [wikiLink, setWikiLink] = useState<WikiOpen | null>(null);
  const farm = useFarm();
  const gear = useGear();
  const d = useDataStatus();
  const g = useGuides();
  const b = useBuilds();
  const timers = useTimers();
  const first = useFirstRun(g, d);
  const [marked, setMarked] = useShared<string[]>('ownedClasses', []);
  // Classes you marked by hand, plus the ones in your synced gear.
  const owned = useMemo(() => [...new Set([...marked, ...gear.classKeys])], [marked, gear.classKeys]);
  const [bossKey, setBossKey] = useShared('boss', '');
  const [classKey, setClassKey] = useShared('panelClass', '');
  const boss = g.bosses.find(b => b.key === bossKey) ?? g.bosses.find(b => b.layout === 'standard') ?? null;
  const cls = g.classes.find(c => c.key === classKey) ?? g.classes[0] ?? null;
  const search = useRef<HTMLInputElement>(null);
  const strip = useRef<HTMLDivElement>(null);
  const openClass = (k: string) => { setClassKey(k); setQuery('classes', ''); setPage('classes'); setView(0); };
  const openBoss = (k: string) => { setBossKey(k); setQuery('bosses', ''); setPage('bosses'); setView(0); };
  const openItem = (name: string) => { setQueries(q => ({ ...q, search: name })); setPage('search'); setView(0); };
  const setQuery = (p: Page, v: string) => setQueries(q => ({ ...q, [p]: v }));
  const goGear = () => { setPage('settings'); setView(GEAR_TAB); setQuery('settings', ''); };

  // Tab counts walk the guides and your gear: worked out when those change, not on every keystroke.
  const bossTimerCount = boss ? timers.all.filter(t => t.boss_key === boss.key).length : 0;
  const bTabs = useMemo(() => bossTabs(boss, bossTimerCount), [boss, bossTimerCount]);
  const cTabs = useMemo(() => classTabs(cls, g), [cls, g.bosses, g.combos]); // eslint-disable-line react-hooks/exhaustive-deps
  const buTabs = useMemo(() => buildTabs(b, gear, owned), [b.guide, b.weapons, b.unlocked, b.done, gear.haveOf, owned]); // eslint-disable-line react-hooks/exhaustive-deps
  const tabs: Record<Page, [string, number?][]> = {
    bosses: bTabs,
    classes: cTabs,
    search: searchTabs,
    builds: buTabs,
    settings: SETTINGS_TAB_LIST,
  };
  const meta = PAGES.find(p => p.id === page)!;
  const go = (p: Page) => { setPage(p); setView(0); };
  const step = (d: number) => setView(v => (v + d + tabs[page].length) % tabs[page].length);

  // A wiki address from the game (or the app's start) opens here, on the Search page.
  useEffect(() => {
    const show = (url: string) => data.openLink(url).then(t => {
      if (!t) return;
      setPage('search');
      if (t.query) setQueries(q => ({ ...q, search: t.query! }));
      setWikiLink({ ...t, message: null, at: Date.now() });
    }).catch(() => {});
    data.takeLink().then(u => { if (u) show(u); }).catch(() => {});
    return onWikiLink(url => { data.takeLink().catch(() => {}); show(url); });
  }, []);
  // The quest hotkey read the game's quest window: open that quest, or search for its title.
  useEffect(() => onQuestRead(r => {
    setPage('search');
    if (r.query) setQueries(q => ({ ...q, search: r.query! }));
    setWikiLink({ hit: r.hit, query: r.query, message: r.message, at: Date.now() });
  }), []);
  // The card's "Add timers" opens a page here.
  // The opt-in start-up update check: once, a few seconds in, and only a message if there's one.
  const [checkStart] = useShared(CHECK_AT_START, false);
  const checkedStart = useRef(false);
  useEffect(() => {
    if (!checkStart || checkedStart.current) return;
    checkedStart.current = true;
    const t = setTimeout(() => checkAtStart().then(info => info && showToast(`AQW Companion ${info.version} is out`,
      () => { setPage('settings'); setView(ABOUT_TAB); setQuery('settings', ''); }, 'See it')), 4000);
    return () => clearTimeout(t);
  }, [checkStart]); // eslint-disable-line react-hooks/exhaustive-deps

  const [goto] = useShared<{ page: string; view: number; at: number } | null>('goto', null);
  const seenGoto = useRef(goto?.at ?? 0);
  useEffect(() => {
    if (!goto || goto.at <= seenGoto.current) return;
    seenGoto.current = goto.at;
    const p = goto.page as Page;
    if (PAGES.some(x => x.id === p)) { setPage(p); setView(goto.view ?? 0); setQuery(p, ''); }
  }, [goto]);
  // The picked tab stays in sight when the row is wider than the panel.
  useEffect(() => { strip.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' }); }, [page, view]);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const el = document.activeElement as HTMLElement | null;
      const typing = ['INPUT', 'TEXTAREA', 'SELECT'].includes(el?.tagName ?? '');
      // Esc leaves a text box. Closing is the close button, Alt+F4 or the panel hotkey.
      if (e.key === 'Escape') { if (typing) el!.blur(); return; }
      if (e.ctrlKey && !e.altKey && e.key.toLowerCase() === 'f') { e.preventDefault(); search.current?.focus(); search.current?.select(); return; }
      if (typing || e.ctrlKey || e.altKey || e.metaKey) return;
      if (e.key.toLowerCase() === 'q') step(-1);
      if (e.key.toLowerCase() === 'e') step(1);
    };
    addEventListener('keydown', key);
    return () => removeEventListener('keydown', key);
  });

  if (first.show) return (
    <div className="panel win" role="dialog" aria-labelledby="pTitle">
      <Vines />
      <div className="win-body welcome" onMouseDown={dragFromChrome}>
        <h2 className="title" id="pTitle" onMouseDown={dragFromChrome}>Welcome</h2>
        <FirstRun g={g} d={d} start={first.start} done={first.done} goGear={goGear} />
      </div>
      <button className="x-gem" aria-label="Close" title="Close" onClick={closePanel}><CloseX /></button>
    </div>
  );

  return (
    <div className="panel win" role="dialog" aria-labelledby="pTitle">
      <Vines />
      <div className="win-body" onMouseDown={dragFromChrome}>
        <h2 className="title" id="pTitle" onMouseDown={dragFromChrome}>{meta.title}</h2>
        <nav className="side" aria-label="Sections">
          {PAGES.map(p => <button key={p.id} className={'nav' + (p.id === 'settings' ? ' last' : '')} aria-current={p.id === page ? 'page' : undefined}
            onClick={() => go(p.id)}><Icon name={p.icon} />{p.title}</button>)}
        </nav>

        <div className="p-main">
          <label className="search">
            <svg className="icon" viewBox="0 0 24 24" aria-hidden="true"><circle cx="10" cy="10" r="6.5" fill="none" stroke="#A0A0A0" strokeWidth="2.6" /><path d="M15 15l6 6" stroke="#A0A0A0" strokeWidth="3" strokeLinecap="round" /></svg>
            <input ref={search} placeholder={meta.search} aria-label={meta.search} value={queries[page] ?? ''}
              onChange={e => { setQuery(page, e.target.value); if (page === 'builds') setView(0); }} />
            <span className="hint">Ctrl+F</span>
          </label>
          {/* Typing on Bosses or Classes lists the matches in place of the picked one's tabs. */}
          {!((page === 'bosses' || page === 'classes') && (queries[page] ?? '').trim()) && <div className="tabs" ref={strip} role="tablist" aria-label="Views" title="Q and E switch tabs">
            {tabs[page].map(([n, c], i) =>
              <button key={n} className="tab" role="tab" aria-selected={i === view} onClick={() => setView(i)}>{n}{c != null && <> <span className="n">({c})</span></>}</button>)}
          </div>}
          <section className="p-page">
            {page === 'bosses' && <BossesPage g={g} boss={boss} setBoss={setBossKey} query={queries.bosses ?? ''} setQuery={v => setQuery('bosses', v)} view={view} owned={owned} openClass={openClass} />}
            {page === 'classes' && <ClassesPage g={g} cls={cls} setCls={setClassKey} query={queries.classes ?? ''} setQuery={v => setQuery('classes', v)} view={view} owned={owned} marked={marked} setMarked={setMarked} openBoss={openBoss} />}

            {page === 'search' && <SearchPage query={queries.search ?? ''} setQuery={v => setQuery('search', v)} view={view} setView={setView}
              setTabs={setSearchTabs} d={d} farm={farm} gear={gear} link={wikiLink} />}

            {page === 'builds' && <BuildsPage g={g} b={b} gear={gear} cls={cls} setCls={setClassKey} owned={owned} query={queries.builds ?? ''} setQuery={v => setQuery('builds', v)}
              view={view} setView={setView} openClass={openClass} openBoss={openBoss} openItem={openItem} goSync={goGear} />}

            {page === 'settings' && <SettingsPage view={view} setView={setView} query={queries.settings ?? ''} setQuery={v => setQuery('settings', v)} d={d} g={g} gear={gear} />}
          </section>
        </div>
      </div>
      <Toast />
      <button className="x-gem" aria-label="Close" title="Close" onClick={closePanel}><CloseX /></button>
    </div>
  );
}
