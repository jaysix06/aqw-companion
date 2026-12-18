import { useCallback, useEffect, useMemo, useRef, useState, type MouseEvent, type ReactNode } from 'react';
import { BOSS_TAB, bossRating, GEAR_SLOTS, RECENT_BOSSES, SLOT_ICON, strategiesFor, useGuides, withRecent, type BossGuide, type ClassGuide } from '../lib/guides';
import { Chevron, CloseX, ComboSlots, Icon, isHeading, ItemIcon, Pop, Prose, Rating, Vines } from '../lib/ui';
import { call, listenTo, openPanel, resizeSelf, setShared, startDrag, useHotkeys, useShared } from '../lib/host';
import { useGear } from '../lib/gear';
import { choicesFor, enhId, useBuilds, type Enhancement } from '../lib/builds';
import { describe, fromMarks, nextIn, resyncShift, short, useTimers, type BossTimer, type TimerDraft } from '../lib/timers';
import { beep, SOUND_ON, SOUND_VOL } from '../lib/sound';
import { useDataStatus } from '../panel/useData';
import { downloadBoth } from '../panel/FirstRun';

type Open = null | 'boss' | 'cls' | 'strat';

/** Drag the window from empty chrome only, never from a control. */
const dragFromChrome = (e: MouseEvent) => { if (e.button === 0 && e.target === e.currentTarget) startDrag(); };

/**
 * Fight time since Start. Started and restarted by button or hotkey. It holds only the start
 * time: the ticking clock lives in <FightRows>, so the rest of the card doesn't redraw 4 times a second.
 */
function useStopwatch() {
  const [startedAt, setStartedAt] = useState<number | null>(null);
  /** Counts each fight start and clock restart (not a re-sync), so warnings sound again. */
  const [fight, setFight] = useState(0);
  const toggle = useCallback(() => { setStartedAt(s => (s == null ? Date.now() : null)); setFight(f => f + 1); }, []);
  const restart = useCallback(() => { setStartedAt(s => (s == null ? s : Date.now())); setFight(f => f + 1); }, []);
  /** Add seconds to the fight clock (negative to take them away). */
  const nudge = useCallback((secs: number) => setStartedAt(s => (s == null ? s : s - secs * 1000)), []);
  return { running: startedAt != null, startedAt, fight, toggle, restart, nudge };
}

/** Seconds into the fight at `now`. */
const elapsedAt = (startedAt: number | null, now: number) => (startedAt == null ? 0 : Math.max(0, (now - startedAt) / 1000));

/** The current time, every quarter second while `on`. */
function useNow(on: boolean) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (!on) return;
    setNow(Date.now());
    const iv = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(iv);
  }, [on]);
  return now;
}

/** "3 marks: first at 8s, every 12s" */
const describeMarks = (r: { first_s: number; every_s: number }, n: number) =>
  `${n} ${n === 1 ? 'mark' : 'marks'}: ${r.every_s > 0 ? `first at ${r.first_s}s, every ${r.every_s}s` : `once, at ${r.first_s}s`}`;

const clock = (elapsed: number) => { const s = Math.floor(elapsed); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };

/** The class to show for a boss when you haven't picked one: your best-rated owned class, else the best-rated one. */
function defaultClass(classes: ClassGuide[], boss: BossGuide | null, owned: Set<string>): ClassGuide | undefined {
  let best: ClassGuide | undefined, top = -1;
  for (const c of classes) {
    const s = (boss ? bossRating(boss, c.key)?.stars ?? 0 : 0) + (owned.has(c.key) ? 10 : 0);
    if (s > top) { top = s; best = c; }
  }
  return best;
}

/** Enhancements a slot's pick needs that you haven't ticked on the panel's Forge tab. */
function lockedIn(slot: string, value: string, enh: Enhancement[], unlocked: Set<string>): string[] {
  const choices = choicesFor(slot, value, enh);
  return choices.some(c => c.needs.every(e => unlocked.has(enhId(e)))) ? [] : (choices[0]?.needs.filter(e => !unlocked.has(enhId(e))).map(e => e.name) ?? []);
}

/** "/join UltraDage-1234" → "ultradage": the room, whatever the instance number. */
const joinKey = (j: string) => j.toLowerCase().replace(/^\s*\/join\s+/, '').replace(/-\d+\s*$/, '').trim();

function GearLine({ slot, value, locked }: { slot: (typeof GEAR_SLOTS)[number]; value: string; locked: string[] }) {
  const tip = locked.length ? `${value}. Not unlocked yet: ${locked.join(', ')} (tick it on the panel's Builds, Forge tab)` : value;
  return <li className="hide-c"><div className="r"><ItemIcon name={SLOT_ICON[slot]} /><span className="nm" title={tip}>{value}</span>
    {locked.length ? <span className="kv locked">Locked</span> : <span className="kv">{slot}</span>}</div></li>;
}

/** The card's close button turns the card off; Settings or the tray's "Boss card" turns it back on. */
const turnOff = () => { call('set_show_card', { on: false }).catch(() => {}); };

/** A hotkey's keys on a button, when it has one. */
const Kbd = ({ k }: { k: string }) => (k ? <kbd className="kc-btn">{k}</kbd> : null);

/**
 * The fight clock and the boss's attack timers: the only part of the card that ticks.
 * `children` (the rows after the timers) are made by the card, so a tick never redraws them.
 */
function FightRows({ timers, startedAt, fight, volume, children }: {
  timers: BossTimer[]; startedAt: number | null; fight: number; volume: number; children: ReactNode;
}) {
  const running = startedAt != null;
  const elapsed = elapsedAt(startedAt, useNow(running));
  // The warning sound: once as an attack's warning starts, a higher pair as it lands. Each attack
  // counts once (by its number in the fight), so a re-sync moving the clock doesn't repeat it.
  const sounded = useRef(new Set<string>());
  useEffect(() => { sounded.current.clear(); }, [fight]);
  useEffect(() => {
    if (!running || volume <= 0) return;
    for (const t of timers) {
      const n = nextIn(t, elapsed);
      if (n == null) continue;
      const first = t.first_s > 0 ? t.first_s : t.every_s;
      const k = t.id + ':' + (t.every_s > 0 ? Math.round((elapsed + n - first) / t.every_s) : 0);
      if (n <= 0.5) { if (!sounded.current.has(k + 'n')) { sounded.current.add(k + 'n'); beep(volume, true); } }
      else if (t.warn_s > 0 && n <= t.warn_s && !sounded.current.has(k + 'w')) { sounded.current.add(k + 'w'); beep(volume); }
    }
  });
  /** In a fight, the attack due soonest, shown big at the top. */
  let next: { t: BossTimer; n: number } | undefined;
  if (running) for (const t of timers) {
    const n = nextIn(t, elapsed);
    if (n != null && (!next || n < next.n)) next = { t, n };
  }
  const nextSoon = !!next && next.n <= next.t.warn_s;
  const label = clock(elapsed);
  return <>
    {next && <div className={'next-up' + (nextSoon ? ' warn' : '')}>
      <span className="nu-k">Next attack</span>
      <span className="nu-n" title={describe(next.t)}>{next.t.name}</span>
      <span className="nu-s" aria-live={nextSoon ? 'assertive' : 'off'}>{next.n < 0.5 ? 'Now' : `${Math.ceil(next.n)}s`}</span>
      <span className="nu-f">Fight time <b>{label}</b></span>
    </div>}
    <ul className="rows" aria-label="Fight">
      {!next && <li className="r tr">
        <ItemIcon name="burst" /><span className="nm">Fight time</span>
        <span className="t">{label}</span>
      </li>}
      {timers.filter(t => t !== next?.t).map(t => {
        const n = running ? nextIn(t, elapsed) : null;
        const soon = n != null && n <= t.warn_s;
        return <li key={t.id} className={'r tr' + (soon ? ' soon' : '') + (running && n == null ? ' past' : '')}>
          <ItemIcon name="doom" /><span className="nm" title={describe(t)}>{t.name}</span>
          {running
            ? <span className="t" aria-live={soon ? 'assertive' : 'off'}>{n == null ? 'Done' : n < 0.5 ? 'Now' : `${Math.ceil(n)}s`}</span>
            : <span className="kv">{short(t)}</span>}
        </li>;
      })}
      {children}
    </ul>
  </>;
}

export function Card() {
  const g = useGuides();
  const d = useDataStatus();
  const [bossKey, setBossKey] = useShared('boss', '');
  const [clsByBoss, setClsByBoss] = useShared<Record<string, string>>('classByBoss', {});
  const [stratBy, setStratBy] = useShared<Record<string, string>>('strategyBy', {});
  const [marked] = useShared<string[]>('ownedClasses', []);
  // The card needs only your classes and your Forge ticks, not every item or weapon.
  const gear = useGear(true);
  const builds = useBuilds(false);
  const owned = useMemo(() => new Set([...marked, ...gear.classKeys]), [marked, gear.classKeys]);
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
  const [gearOpen, setGearOpen] = useState(false);
  const hk = useHotkeys();
  const [soundOn] = useShared(SOUND_ON, true);
  const [volume] = useShared(SOUND_VOL, 70);
  const [recent, setRecent] = useShared<string[]>(RECENT_BOSSES, []);
  /** Recording a timer: the fight times you pressed the mark hotkey at. */
  const [marks, setMarks] = useState<number[]>([]);
  const [zoom] = useShared('cardZoom', 100);
  const [opacity] = useShared('cardOpacity', 100);
  // Card size and see-through, from Settings: the window refits to the zoomed card.
  useEffect(() => { document.getElementById('root')!.style.zoom = String(zoom / 100); }, [zoom]);
  useEffect(() => { document.body.style.opacity = String(opacity / 100); }, [opacity]);
  useEffect(() => { if (!timer.running) setGearOpen(false); }, [timer.running]);
  // A new fight starts a new recording.
  useEffect(() => { if (timer.running) setMarks([]); }, [timer.running]);

  const fightable = useMemo(() => g.bosses.filter(b => b.layout === 'standard'), [g.bosses]);
  const boss = fightable.find(b => b.key === bossKey) ?? fightable[0] ?? null;
  /** Pick a boss and remember it among your recent ones. */
  const pickBoss = (k: string) => { setBossKey(k); setRecent(withRecent(recent, k)); };
  /** Your recent bosses first, then the rest, for the dropdown and the boss hotkey. */
  const recentList = useMemo(() => recent.map(k => fightable.find(b => b.key === k)).filter((b): b is BossGuide => !!b), [recent, fightable]);
  const fallback = useMemo(() => defaultClass(g.classes, boss, owned), [g.classes, boss, owned]);
  const cls = g.classes.find(c => c.key === (boss && clsByBoss[boss.key])) ?? fallback;
  const strategies = useMemo(() => (cls ? strategiesFor(cls, boss, g.combos) : []), [cls, boss, g.combos]);
  const stratKey = `${cls?.key}|${boss?.key}`;
  const strat = strategies.find(s => s.id === stratBy[stratKey]) ?? strategies[0];
  /** Per gear slot, the enhancements it needs that you haven't ticked. */
  const locked = useMemo(() => GEAR_SLOTS.map((slot, i) => {
    const v = strat?.gear?.[i];
    return v ? lockedIn(slot, v, builds.guide.enhancements, builds.unlocked) : [];
  }), [strat, builds.guide.enhancements, builds.unlocked]);

  // Rank classes for the dropdown: yours first, then by this boss's rating.
  const classList = useMemo(() => {
    const stars = (c: ClassGuide) => (boss ? bossRating(boss, c.key)?.stars ?? 0 : 0);
    return [...g.classes].sort((a, b) =>
      Number(owned.has(b.key)) - Number(owned.has(a.key)) || stars(b) - stars(a) || a.name.localeCompare(b.name));
  }, [g.classes, boss, owned]);

  const bossTimers = useMemo(() => (boss ? timers.of(boss.key) : []), [boss, timers.all]); // eslint-disable-line react-hooks/exhaustive-deps
  /** The re-sync hotkey: line the boss timers up with an attack that just landed, or restart the clock when there are none. */
  const resync = () => {
    if (!timer.running) return;
    if (!bossTimers.length) { timer.restart(); setHint('No timers for this boss, so the clock restarted'); return; }
    const d = resyncShift(bossTimers, elapsedAt(timer.startedAt, Date.now()));
    if (d == null) { setHint('No attack is due near now, so nothing moved'); return; }
    timer.nudge(d);
    setHint(Math.abs(d) < 0.5 ? 'Timers were on time' : `Timers moved ${Math.abs(d).toFixed(1)}s ${d > 0 ? 'earlier' : 'later'}`);
  };
  /** The mark hotkey: an attack just landed. */
  const mark = () => {
    if (!timer.running) { setHint('Start the fight first, then press it each time the attack lands'); return; }
    setMarks(m => [...m, elapsedAt(timer.startedAt, Date.now())]);
  };
  /** The boss hotkey: the next of your recent bosses (all of them, when you have fewer than two). */
  const nextBoss = () => {
    const list = recentList.length > 1 ? recentList : fightable;
    if (!list.length) return;
    const b = list[(list.findIndex(x => x.key === boss?.key) + 1) % list.length];
    setBossKey(b.key);
    setHint(`Boss: ${b.name}`);
  };
  const keyRef = useRef({ resync, mark, nextBoss }); keyRef.current = { resync, mark, nextBoss };
  useEffect(() => listenTo<'start' | 'resync' | 'mark' | 'boss'>('hotkey', k => {
    if (k === 'start') timer.toggle();
    else if (k === 'resync') keyRef.current.resync();
    else if (k === 'mark') keyRef.current.mark();
    else keyRef.current.nextBoss();
  }), [timer.toggle]);
  useEffect(() => { if (!hint) return; const t = setTimeout(() => setHint(''), 2500); return () => clearTimeout(t); }, [hint]);

  // A /join copied in the panel for a boss's room switches the card to that boss.
  useEffect(() => {
    if (!lastJoin || lastJoin.at <= seenJoin.current) return;
    seenJoin.current = lastJoin.at;
    const k = joinKey(lastJoin.join);
    const b = fightable.find(x => x.join && joinKey(x.join) === k);
    if (b) { setBossKey(b.key); setRecent(withRecent(recent, b.key)); }
  }, [lastJoin, fightable]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { setHowOpen(false); }, [strat?.id, cls?.key]);

  // The window is sized to the card, including an open dropdown, so nothing is clipped
  // and the transparent margin never blocks clicks meant for the game. Measured once per
  // frame at most, and only sent when the size changed (resizeSelf skips repeats).
  useEffect(() => {
    const root = document.getElementById('root')!;
    let frame = 0;
    const fit = () => {
      frame = 0;
      const box = root.getBoundingClientRect();
      let bottom = box.bottom;
      for (const p of root.querySelectorAll('.pop')) bottom = Math.max(bottom, p.getBoundingClientRect().bottom + 26);
      resizeSelf(Math.ceil(box.width), Math.ceil(bottom));
    };
    const soon = () => { if (!frame) frame = requestAnimationFrame(fit); };
    const ro = new ResizeObserver(soon); ro.observe(root);
    const mo = new MutationObserver(soon); mo.observe(root, { childList: true, subtree: true });
    fit();
    return () => { ro.disconnect(); mo.disconnect(); cancelAnimationFrame(frame); };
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
              {g.busy ? g.step || 'Working' : d.busy ? d.step || 'Working'
                : g.error ?? d.error ?? (g.status?.ready ? 'No boss in the guides has a fight card yet.' : 'Download the guides and the wiki data to fill this card and the panel. Both are saved on this PC.')}
            </span></span></div></li></ul>
            <div className="foot2">
              <button className="btn pri" onClick={() => downloadBoth(g, d)} disabled={g.busy || d.busy || !g.status || !d.status || (!!g.status.ready && !!d.status.ready)}>
                {g.busy || d.busy ? 'Downloading' : g.error || d.error ? 'Try again' : 'Download both'}</button>
              <button className="btn" onClick={openPanel}>Open panel</button>
            </div>
          </div>
          <button className="x-gem" title="Turn the card off (turn it on again in Settings or the tray)" aria-label="Turn the card off" onClick={turnOff}><CloseX /></button>
        </div>
      </aside>
    );
  }

  const rating = bossRating(boss, cls.key);
  const recorded = fromMarks(marks);
  /** Hand the recording to the panel's Timers tab, where you name it and save it. */
  const saveRecording = () => {
    if (!recorded) return;
    setShared<TimerDraft>('timerDraft', { boss_key: boss.key, ...recorded, marks: marks.length, at: Date.now() });
    setGoto({ page: 'bosses', view: BOSS_TAB.timers, at: Date.now() });
    setMarks([]);
    openPanel();
  };
  const firstLine = boss.mechanics?.split('\n').map(l => l.trim()).find(l => l && !isHeading(l));

  return (
    <aside className={'card win' + (compact ? ' compact' : '')} aria-label="Boss card">
      <Vines />
      <div className="win-body" onMouseDown={dragFromChrome}>
        <div className="picker">
          <h1 className="title" onMouseDown={dragFromChrome}>
            <button aria-haspopup="listbox" aria-expanded={open === 'boss'} title="Change boss" onClick={toggle('boss')}>{boss.name}</button>
          </h1>
          <Pop open={open === 'boss'} onClose={close} label="Boss">
            {open === 'boss' && [...recentList, ...fightable.filter(b => !recentList.includes(b))].map((b, i) => (
              <li key={b.key} className={(b.key === boss.key ? 'sel' : '') + (i === recentList.length && i > 0 ? ' gap' : '')}>
                <button className="r" role="option" aria-selected={b.key === boss.key} onClick={() => { pickBoss(b.key); close(); }}>
                  <ItemIcon name="boss" /><span className="nm">{b.name}{b.sub && <span className="sub">, {b.sub}</span>}</span>
                  {i < recentList.length && <span className="kv">Recent</span>}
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
                <ItemIcon name="class" owned={owned.has(cls.key)} /><span className="nm">{cls.name}</span>
                {rating && <Rating n={rating.stars} />}<Chevron />
              </button></li>
              {strat && <li><button className="r" aria-haspopup="listbox" aria-expanded={open === 'strat'} onClick={toggle('strat')}>
                <ItemIcon name={strat.src === 'Your combo' ? 'builds' : 'guide'} /><span className="nm">{strat.name}</span>
                <span className="kv">Strat<b>{strategies.indexOf(strat) + 1}/{strategies.length}</b></span><Chevron />
              </button></li>}
              {/* In a fight the gear folds into one line, so the timers sit higher. */}
              {strat?.gear && timer.running && <li className="hide-c"><button className="r" aria-expanded={gearOpen} onClick={() => setGearOpen(o => !o)}>
                <ItemIcon name="weapon" /><span className="nm"><span className="sub">{strat.gear.filter(Boolean).join(', ')}</span></span>
                <span className="kv">{gearOpen ? 'Hide' : 'Gear'}</span><Chevron /></button></li>}
              {strat?.gear && (!timer.running || gearOpen) && GEAR_SLOTS.map((slot, i) => strat.gear![i] && (
                <GearLine key={slot} slot={slot} value={strat.gear![i]} locked={locked[i]} />))}
            </ul>
            {/* Dropdown rows are only built while the dropdown is open. */}
            <Pop open={open === 'cls'} onClose={close} top={popTop} label="Your class">
              {open === 'cls' && classList.map(c => {
                const r = bossRating(boss, c.key);
                return <li key={c.key} className={c.key === cls.key ? 'sel' : ''}>
                  <button className="r" role="option" aria-selected={c.key === cls.key}
                    onClick={() => { setClsByBoss({ ...clsByBoss, [boss.key]: c.key }); close(); }}>
                    <ItemIcon name="class" owned={owned.has(c.key)} />
                    <span className="nm">{c.name}{r && <span className="sub">, {r.role}</span>}</span>
                    {r && <Rating n={r.stars} />}
                  </button>
                </li>;
              })}
            </Pop>
            <Pop open={open === 'strat'} onClose={close} top={popTop} label="Strategy">
              {open === 'strat' && strategies.map(s => (
                <li key={s.id} className={s.id === strat?.id ? 'sel' : ''}>
                  <button className="r" role="option" aria-selected={s.id === strat?.id}
                    onClick={() => { setStratBy({ ...stratBy, [stratKey]: s.id }); close(); }}>
                    <ItemIcon name={s.src === 'Your combo' ? 'builds' : 'guide'} /><span className="nm">{s.name}</span><span className="kv">{s.src}</span>
                  </button>
                </li>))}
            </Pop>
          </div>

          <FightRows timers={bossTimers} startedAt={timer.startedAt} fight={timer.fight} volume={soundOn ? volume : 0}>
            {(timer.running || recorded) && <li className="hide-c rec"><div className="r"><ItemIcon name="record" />
              {recorded && !timer.running
                ? <><span className="nm">Recorded<span className="line2">{describeMarks(recorded, marks.length)}</span></span>
                    <button className="btn" onClick={saveRecording}>Save</button>
                    <button className="btn icon-btn" aria-label="Discard the recording" title="Discard" onClick={() => setMarks([])}><Icon name="close" /></button></>
                : <><span className="nm">{marks.length ? <>Recording<span className="line2">{describeMarks(recorded!, marks.length)}</span></> : <>Record a timer<span className="line2">Press when the attack lands</span></>}</span>
                    <button className="btn" onClick={mark}>Mark<Kbd k={hk.keys('mark')} /></button></>}
            </div></li>}
            {!bossTimers.length && <li className="hide-c"><div className="r"><ItemIcon name="doom" />
              <span className="nm"><span className="sub">No attack timers for this boss</span></span>
              <button className="btn" onClick={() => { setGoto({ page: 'bosses', view: BOSS_TAB.timers, at: Date.now() }); openPanel(); }}>Add</button></div></li>}
            {hint && <li className="hide-c"><div className="r"><span className="nm"><span className="sub" role="status">{hint}</span></span></div></li>}
            {boss.mechanics && <li className="hide-c">
              <button className="r" aria-expanded={mechOpen} aria-controls="mechSteps" onClick={() => setMechOpen(o => !o)}>
                <ItemIcon name="crystal" />
                <span className="nm">{mechOpen ? 'Mechanics' : firstLine ?? 'Mechanics'}</span>
                {boss.requirement && <span className="kv">{boss.requirement.replace(/^[✔✓]\s*/, '')}</span>}
              </button>
              <div className="steps" id="mechSteps" hidden={!mechOpen}><Prose text={boss.mechanics} /></div>
            </li>}
          </FightRows>

          {timer.running
            ? <div className="foot-fight">
                <button className="btn pri" onClick={resync} disabled={!bossTimers.length}
                  title={bossTimers.length ? 'Press when an attack lands to line the timers up with it' : 'This boss has no attack timers'}>Re-sync<Kbd k={hk.keys('resync')} /></button>
                <button className="btn" onClick={() => { timer.restart(); setHint('Clock restarted'); }} title="Start the fight time again from 0:00">Restart clock</button>
                <button className="btn wide" onClick={timer.toggle} title="Stop the fight timer">Stop fight<Kbd k={hk.keys('start')} /></button>
              </div>
            : <div className="foot1"><button className="btn pri" onClick={timer.toggle}>Start fight<Kbd k={hk.keys('start')} /></button></div>}
        </div>
        <button className="x-gem" title="Turn the card off (turn it on again in Settings or the tray)" aria-label="Turn the card off" onClick={turnOff}><CloseX /></button>
      </div>
    </aside>
  );
}
