import { useCallback, useEffect, useMemo, useRef, useState, type MouseEvent } from 'react';
import { bossRating, GEAR_SLOTS, SLOT_ICON, strategiesFor, useGuides, type BossGuide, type ClassGuide } from '../lib/guides';
import { Chevron, CloseX, ComboSlots, ItemIcon, Pop, Prose, Rating, Vines } from '../lib/ui';
import { hideSelf, onHotkey, openPanel, resizeSelf, startDrag, useShared } from '../lib/host';
import { useGear } from '../lib/gear';
import { choicesFor, enhId, useBuilds } from '../lib/builds';
import { describe, nextIn, resyncShift, short, useTimers } from '../lib/timers';

type Open = null | 'boss' | 'cls' | 'strat';

/** Drag the window from empty chrome only, never from a control. */
const dragFromChrome = (e: MouseEvent) => { if (e.button === 0 && e.target === e.currentTarget) startDrag(); };

/** Fight time since Start. Started and restarted by button or hotkey. */
function useStopwatch() {
  const [startedAt, setStartedAt] = useState<number | null>(null);
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (startedAt == null) return;
    const iv = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(iv);
  }, [startedAt]);
  const toggle = useCallback(() => setStartedAt(s => (s == null ? Date.now() : null)), []);
  const restart = useCallback(() => setStartedAt(s => (s == null ? s : Date.now())), []);
  /** Add seconds to the fight clock (negative to take them away). */
  const nudge = useCallback((secs: number) => setStartedAt(s => (s == null ? s : s - secs * 1000)), []);
  const elapsed = startedAt == null ? 0 : Math.max(0, (now - startedAt) / 1000);
  const secs = Math.floor(elapsed);
  return { running: startedAt != null, elapsed, label: `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')}`, toggle, restart, nudge };
}

/** The class to show for a boss when you haven't picked one: your best-rated owned class, else the best-rated one. */
function defaultClass(classes: ClassGuide[], boss: BossGuide | null, owned: string[]): ClassGuide | undefined {
  const score = (c: ClassGuide) => (boss ? bossRating(boss, c.key)?.stars ?? 0 : 0) + (owned.includes(c.key) ? 10 : 0);
  return [...classes].sort((a, b) => score(b) - score(a))[0];
}

/** "/join UltraDage-1234" → "ultradage": the room, whatever the instance number. */
const joinKey = (j: string) => j.toLowerCase().replace(/^\s*\/join\s+/, '').replace(/-\d+\s*$/, '').trim();

const isHeadingLine = (l: string) => /^[A-Z0-9 '&()/+.-]+:?$/.test(l);

function GearLine({ slot, value, locked }: { slot: (typeof GEAR_SLOTS)[number]; value: string; locked: string[] }) {
  const tip = locked.length ? `${value}. Not unlocked yet: ${locked.join(', ')} (tick it on the panel's Builds, Forge tab)` : value;
  return <li className="hide-c"><div className="r"><ItemIcon name={SLOT_ICON[slot]} /><span className="nm" title={tip}>{value}</span>
    {locked.length ? <span className="kv locked">Locked</span> : <span className="kv">{slot}</span>}</div></li>;
}

export function Card() {
  const g = useGuides();
  const [bossKey, setBossKey] = useShared('boss', '');
  const [clsByBoss, setClsByBoss] = useShared<Record<string, string>>('classByBoss', {});
  const [stratBy, setStratBy] = useShared<Record<string, string>>('strategyBy', {});
  const [marked] = useShared<string[]>('ownedClasses', []);
  const gear = useGear();
  const builds = useBuilds();
  const owned = useMemo(() => [...new Set([...marked, ...gear.classKeys])], [marked, gear.classKeys]);
  const [compact] = useShared('compact', false);
  const [open, setOpen] = useState<Open>(null);
  const [popTop, setPopTop] = useState(0);
  const [mechOpen, setMechOpen] = useState(false);
  const [howOpen, setHowOpen] = useState(false);
  const timer = useStopwatch();
  const timers = useTimers();
  const [lastJoin] = useShared<{ join: string; at: number } | null>('lastJoin', null);
  const seenJoin = useRef(lastJoin?.at ?? 0);
  const [, setGoto] = useShared<{ page: string; view: number; at: number } | null>('goto', null);
  const [hint, setHint] = useState('');

  const fightable = useMemo(() => g.bosses.filter(b => b.layout === 'standard'), [g.bosses]);
  const boss = fightable.find(b => b.key === bossKey) ?? fightable[0] ?? null;
  const cls = g.classes.find(c => c.key === (boss && clsByBoss[boss.key])) ?? defaultClass(g.classes, boss, owned);
  const strategies = useMemo(() => (cls ? strategiesFor(cls, boss, g.combos) : []), [cls, boss, g.combos]);
  const stratKey = `${cls?.key}|${boss?.key}`;
  const strat = strategies.find(s => s.id === stratBy[stratKey]) ?? strategies[0];

  /** Enhancements this slot needs that you haven't ticked on the panel's Forge tab. */
  const lockedIn = (slot: string, value: string) => {
    const choices = choicesFor(slot, value, builds.guide.enhancements);
    return choices.some(c => c.needs.every(e => builds.unlocked.has(enhId(e)))) ? [] : (choices[0]?.needs.filter(e => !builds.unlocked.has(enhId(e))).map(e => e.name) ?? []);
  };

  // Rank classes for the dropdown: yours first, then by this boss's rating.
  const classList = useMemo(() => {
    const rated = (c: ClassGuide) => (boss ? bossRating(boss, c.key) : null);
    return [...g.classes].sort((a, b) =>
      Number(owned.includes(b.key)) - Number(owned.includes(a.key)) || (rated(b)?.stars ?? 0) - (rated(a)?.stars ?? 0) || a.name.localeCompare(b.name));
  }, [g.classes, boss, owned]);

  const bossTimers = boss ? timers.of(boss.key) : [];
  /** Ctrl+Shift+R: line the boss timers up with an attack that just landed, or restart the clock when there are none. */
  const resync = () => {
    if (!timer.running) return;
    if (!bossTimers.length) { timer.restart(); return; }
    const d = resyncShift(bossTimers, timer.elapsed);
    if (d == null) { setHint('No attack is due near now, so nothing moved'); return; }
    timer.nudge(d);
    setHint(Math.abs(d) < 0.5 ? 'Timers were on time' : `Timers moved ${Math.abs(d).toFixed(1)}s ${d > 0 ? 'earlier' : 'later'}`);
  };
  const resyncRef = useRef(resync); resyncRef.current = resync;
  useEffect(() => onHotkey(k => (k === 'start' ? timer.toggle() : resyncRef.current())), [timer.toggle]);
  useEffect(() => { if (!hint) return; const t = setTimeout(() => setHint(''), 2500); return () => clearTimeout(t); }, [hint]);

  // A /join copied in the panel for a boss's room switches the card to that boss.
  useEffect(() => {
    if (!lastJoin || lastJoin.at <= seenJoin.current) return;
    seenJoin.current = lastJoin.at;
    const k = joinKey(lastJoin.join);
    const b = fightable.find(x => x.join && joinKey(x.join) === k);
    if (b) setBossKey(b.key);
  }, [lastJoin, fightable]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { setHowOpen(false); }, [strat?.id, cls?.key]);

  // The window is sized to the card, including an open dropdown, so nothing is clipped
  // and the transparent margin never blocks clicks meant for the game.
  useEffect(() => {
    const root = document.getElementById('root')!;
    const fit = () => {
      const bottoms = [root.getBoundingClientRect().bottom, ...[...root.querySelectorAll('.pop')].map(p => p.getBoundingClientRect().bottom + 26)];
      resizeSelf(Math.ceil(root.getBoundingClientRect().width), Math.ceil(Math.max(...bottoms)));
    };
    const ro = new ResizeObserver(fit); ro.observe(root);
    const mo = new MutationObserver(fit); mo.observe(root, { childList: true, subtree: true });
    fit();
    return () => { ro.disconnect(); mo.disconnect(); };
  }, []);

  const toggle = (which: Open) => (e: MouseEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    const li = e.currentTarget.closest('li');
    if (li) setPopTop(li.offsetTop + e.currentTarget.offsetHeight + 4);
    setOpen(o => (o === which ? null : which));
  };
  const close = useCallback(() => setOpen(null), []);

  if (!g.status?.ready || !boss || !cls) {
    return (
      <aside className={'card win' + (compact ? ' compact' : '')} aria-label="Boss card">
        <Vines />
        <div className="win-body" onMouseDown={dragFromChrome}>
          <h1 className="title" onMouseDown={dragFromChrome}>AQW Companion</h1>
          <div className="stack">
            <ul className="rows"><li><div className="r"><ItemIcon name="guide" /><span className="nm"><span className="sub">
              {g.busy ? g.step || 'Working' : g.error ?? 'Download the class and boss guides to fill this card. About 20 MB from Google Sheets.'}
            </span></span></div></li></ul>
            <div className="foot2">
              <button className="btn pri" onClick={g.update} disabled={g.busy || !g.status}>{g.busy ? 'Downloading' : g.error ? 'Try again' : 'Download guides'}</button>
              <button className="btn" onClick={openPanel}>Open panel</button>
            </div>
          </div>
          <button className="x-gem" title="Hide card (open it again from the tray)" aria-label="Hide card" onClick={hideSelf}><CloseX /></button>
        </div>
      </aside>
    );
  }

  const mine = (k: string) => owned.includes(k);
  const rating = bossRating(boss, cls.key);
  const firstLine = boss.mechanics?.split('\n').map(l => l.trim()).find(l => l && !isHeadingLine(l));

  return (
    <aside className={'card win' + (compact ? ' compact' : '')} aria-label="Boss card">
      <Vines />
      <div className="win-body" onMouseDown={dragFromChrome}>
        <div className="picker">
          <h1 className="title" onMouseDown={dragFromChrome}>
            <button aria-haspopup="listbox" aria-expanded={open === 'boss'} title="Change boss" onClick={toggle('boss')}>{boss.name}</button>
          </h1>
          <Pop open={open === 'boss'} onClose={close} label="Boss">
            {fightable.map(b => (
              <li key={b.key} className={b.key === boss.key ? 'sel' : ''}>
                <button className="r" role="option" aria-selected={b.key === boss.key} onClick={() => { setBossKey(b.key); close(); }}>
                  <ItemIcon name="boss" /><span className="nm">{b.name}{b.sub && <span className="sub">, {b.sub}</span>}</span>
                </button>
              </li>))}
          </Pop>
        </div>

        <div className="stack">
          {strat?.combo?.length
            ? <ComboSlots combo={strat.combo} repeat={strat.repeat} title={strat.text ?? undefined} onMouseDown={dragFromChrome} />
            : strat?.text && <button className={'howto' + (howOpen ? ' open' : '')} aria-expanded={howOpen} title={howOpen ? 'Show less' : 'Show all of it'} onClick={() => setHowOpen(o => !o)}>
              <Prose text={strat.text} /></button>}
          {strat?.combo?.length && strat.text ? <p className="combo-note">{strat.text}</p> : null}

          <div className="picker">
            <ul className="rows" aria-label="Class, strategy and gear">
              <li><button className="r" aria-haspopup="listbox" aria-expanded={open === 'cls'} onClick={toggle('cls')}>
                <ItemIcon name="class" owned={mine(cls.key)} /><span className="nm">{cls.name}</span>
                {rating && <Rating n={rating.stars} />}<Chevron />
              </button></li>
              {strat && <li><button className="r" aria-haspopup="listbox" aria-expanded={open === 'strat'} onClick={toggle('strat')}>
                <ItemIcon name={strat.src === 'Your combo' ? 'builds' : 'guide'} /><span className="nm">{strat.name}</span>
                <span className="kv">Strat<b>{strategies.indexOf(strat) + 1}/{strategies.length}</b></span><Chevron />
              </button></li>}
              {strat?.gear && GEAR_SLOTS.map((slot, i) => strat.gear![i] && (
                <GearLine key={slot} slot={slot} value={strat.gear![i]} locked={lockedIn(slot, strat.gear![i])} />))}
            </ul>
            <Pop open={open === 'cls'} onClose={close} top={popTop} label="Your class">
              {classList.map(c => {
                const r = bossRating(boss, c.key);
                return <li key={c.key} className={c.key === cls.key ? 'sel' : ''}>
                  <button className="r" role="option" aria-selected={c.key === cls.key}
                    onClick={() => { setClsByBoss({ ...clsByBoss, [boss.key]: c.key }); close(); }}>
                    <ItemIcon name="class" owned={mine(c.key)} />
                    <span className="nm">{c.name}{r && <span className="sub">, {r.role}</span>}</span>
                    {r && <Rating n={r.stars} />}
                  </button>
                </li>;
              })}
            </Pop>
            <Pop open={open === 'strat'} onClose={close} top={popTop} label="Strategy">
              {strategies.map(s => (
                <li key={s.id} className={s.id === strat?.id ? 'sel' : ''}>
                  <button className="r" role="option" aria-selected={s.id === strat?.id}
                    onClick={() => { setStratBy({ ...stratBy, [stratKey]: s.id }); close(); }}>
                    <ItemIcon name={s.src === 'Your combo' ? 'builds' : 'guide'} /><span className="nm">{s.name}</span><span className="kv">{s.src}</span>
                  </button>
                </li>))}
            </Pop>
          </div>

          <ul className="rows" aria-label="Fight">
            <li className="r tr">
              <ItemIcon name="burst" /><span className="nm">Fight time</span>
              <span className="t">{timer.label}</span>
            </li>
            {bossTimers.map(t => {
              const n = timer.running ? nextIn(t, timer.elapsed) : null;
              const soon = n != null && n <= t.warn_s;
              return <li key={t.id} className={'r tr' + (soon ? ' soon' : '') + (timer.running && n == null ? ' past' : '')}>
                <ItemIcon name="doom" /><span className="nm" title={describe(t)}>{t.name}</span>
                {timer.running
                  ? <span className="t" aria-live={soon ? 'assertive' : 'off'}>{n == null ? 'Done' : n < 0.5 ? 'Now' : `${Math.ceil(n)}s`}</span>
                  : <span className="kv">{short(t)}</span>}
              </li>;
            })}
            {!bossTimers.length && <li className="hide-c"><div className="r"><ItemIcon name="doom" />
              <span className="nm"><span className="sub">No attack timers for this boss</span></span>
              <button className="btn" onClick={() => { setGoto({ page: 'bosses', view: 4, at: Date.now() }); openPanel(); }}>Add</button></div></li>}
            {hint && <li className="hide-c"><div className="r"><span className="nm"><span className="sub" role="status">{hint}</span></span></div></li>}
            {boss.mechanics && <li className="hide-c">
              <button className="r" aria-expanded={mechOpen} aria-controls="mechSteps" onClick={() => setMechOpen(o => !o)}>
                <ItemIcon name="crystal" />
                <span className="nm">{mechOpen ? 'Mechanics' : firstLine ?? 'Mechanics'}</span>
                {boss.requirement && <span className="kv">{boss.requirement.replace(/^[✔✓]\s*/, '')}</span>}
              </button>
              <div className="steps" id="mechSteps" hidden={!mechOpen}><Prose text={boss.mechanics} /></div>
            </li>}
          </ul>

          <div className="foot2">
            <button className="btn pri" onClick={timer.toggle} title="Ctrl+Shift+S">{timer.running ? 'Stop' : 'Start fight'}</button>
            <button className="btn" onClick={resync} disabled={!timer.running}
              title={bossTimers.length ? 'Press when an attack lands to line the timers up with it (Ctrl+Shift+R)' : 'Restart the fight time (Ctrl+Shift+R)'}>{bossTimers.length ? 'Re-sync' : 'Restart'}</button>
          </div>
        </div>
        <button className="x-gem" title="Hide card (open it again from the tray)" aria-label="Hide card" onClick={hideSelf}><CloseX /></button>
      </div>
    </aside>
  );
}
