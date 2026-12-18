import { Fragment, useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { call, prettyKeys, setHotkey, useHotkeys, useShared, type HotkeyStatus } from '../lib/host';
import { copyText, ItemIcon, Row } from '../lib/ui';
import { count, niceDate } from '../lib/data';
import { useDock } from '../lib/dock';
import { CHECK_AT_START, mb, useUpdate } from '../lib/update';
import { beep, SOUND_ON, SOUND_VOL } from '../lib/sound';
import type { Guides } from '../lib/guides';
import type { useDataStatus } from './useData';
import type { Gear } from '../lib/gear';
import { syncedAt } from '../lib/gear';
import { SyncSetup } from './GearSync';

export const SETTINGS_TABS = ['General', 'Card', 'Hotkeys', 'Gear sync', 'Data', 'About'];
/** The Gear sync tab, which the Builds page and the first-run screen open. */
export const GEAR_TAB = 3;
export const ABOUT_TAB = 5;

function Toggle({ on, label, onChange, disabled }: { on: boolean; label: string; onChange?: (v: boolean) => void; disabled?: boolean }) {
  return <button className="toggle" role="switch" aria-checked={on} aria-label={label} disabled={disabled} onClick={() => onChange?.(!on)} />;
}

/** A percentage slider, saved when you let go. */
function Percent({ value, min, max, label, onChange }: { value: number; min: number; max: number; label: string; onChange: (v: number) => void }) {
  const [v, setV] = useState(value);
  useEffect(() => setV(value), [value]);
  return <><input className="range" type="range" min={min} max={max} step={10} value={v} aria-label={label}
    style={{ '--v': `${(v - min) / (max - min) * 100}%` } as CSSProperties}
    onChange={e => setV(Number(e.target.value))} onPointerUp={() => onChange(v)} onKeyUp={() => onChange(v)} />
    <span className="kv"><b>{v}%</b></span></>;
}

/** One hotkey: click its keys, then press the new ones. */
function HotkeyRow({ h, onSet }: { h: HotkeyStatus; onSet: (list: HotkeyStatus[]) => void }) {
  const [wait, setWait] = useState(false);
  const [err, setErr] = useState('');
  const set = (keys: string | null) => setHotkey(h.id, keys).then(l => { setErr(''); onSet(l); }).catch(e => setErr(String(e).replace(/^Error: /, '')));
  useEffect(() => {
    if (!wait) return;
    // Caught before the panel's own keys (Esc, Q, E) see it.
    const key = (e: KeyboardEvent) => {
      e.preventDefault(); e.stopImmediatePropagation();
      if (['Control', 'Shift', 'Alt', 'Meta'].includes(e.key)) return;
      setWait(false);
      if (e.code === 'Escape' && !e.ctrlKey && !e.altKey) return;
      set([e.ctrlKey && 'Ctrl', e.altKey && 'Alt', e.shiftKey && 'Shift', e.metaKey && 'Super', e.code].filter(Boolean).join('+'));
    };
    addEventListener('keydown', key, true);
    return () => removeEventListener('keydown', key, true);
  }, [wait]); // eslint-disable-line react-hooks/exhaustive-deps
  const note = err || (wait ? 'Press the new keys. Esc cancels.' : !h.ok ? 'Another app has these keys. Pick others.' : '');
  return <Row icon={h.ok ? 'burst' : 'doom'} name={<>{h.action}{note && <span className={'line2' + (err || !h.ok ? ' bad' : '')}>{note}</span>}</>}>
    <button className={'kbd key-btn' + (wait ? ' wait' : '')} title="Change the keys" onClick={() => { setErr(''); setWait(w => !w); }}>{wait ? 'Press keys' : prettyKeys(h.keys)}</button>
    <button className="btn" title="Put back the original keys" onClick={() => set(null)}>Reset</button>
  </Row>;
}

/** A setting and the words the search box finds it by. */
interface Item { tab: number; words: string; row: ReactNode }

export function SettingsPage({ view, setView, query, setQuery, d, g, gear }: {
  view: number; setView: (v: number) => void; query: string; setQuery: (q: string) => void; d: ReturnType<typeof useDataStatus>; g: Guides; gear: Gear;
}) {
  const [compact, setCompact] = useShared('compact', false);
  const [zoom, setZoom] = useShared('cardZoom', 100);
  const [opacity, setOpacity] = useShared('cardOpacity', 100);
  const [soundOn, setSoundOn] = useShared(SOUND_ON, true);
  const [checkStart, setCheckStart] = useShared(CHECK_AT_START, false);
  const [volume, setVolume] = useShared(SOUND_VOL, 70);
  const dock = useDock(true);
  const upd = useUpdate();
  const hk = useHotkeys();
  const [boot, setBoot] = useState<boolean | null>(null);
  const [msg, setMsg] = useState<{ text: string; bad?: boolean } | null>(null);
  const [restore, setRestore] = useState<{ name: string; text: string } | null>(null);
  const file = useRef<HTMLInputElement>(null);
  useEffect(() => { call<boolean>('autostart').then(setBoot).catch(() => {}); }, []);

  const tell = (p: Promise<unknown>, ok?: string) => p.then(() => ok && setMsg({ text: ok })).catch(e => setMsg({ text: String(e), bad: true }));
  const backup = () => call<string>('export_user_data').then(path => setMsg({ text: `Saved to ${path}.` })).catch(e => setMsg({ text: String(e), bad: true }));
  const pick = async (f: File | undefined) => {
    if (file.current) file.current.value = '';
    if (!f) return;
    if (f.size > 32 << 20) { setMsg({ text: 'That file is too big to be a backup.', bad: true }); return; }
    setRestore({ name: f.name, text: await f.text() });
  };
  const st = dock.status;
  const items: Item[] = [
    { tab: 0, words: 'boss card show sidebar timers overlay fight', row: <Row icon="boss" name={<>Show the boss card<span className="line2">A small window beside the game with the boss's combo, gear and attack timers. F8 starts a fight on it.</span></>}>
      <Toggle on={!!st?.show_card} label="Show the boss card" disabled={!st} onChange={v => dock.setShowCard(v)} /></Row> },
    { tab: 0, words: 'close to tray minimize hide quit exit', row: <Row icon="cog" name={<>Close to tray<span className="line2">{st?.close_to_tray
      ? 'The close button hides AQW Companion in the tray, so hotkeys keep working. Quit from the tray icon.'
      : 'The close button quits AQW Companion. Turn this on to keep it running in the tray instead.'}</span></>}>
      <Toggle on={!!st?.close_to_tray} label="Close to tray" disabled={!st} onChange={v => dock.setCloseToTray(v)} /></Row> },
    { tab: 0, words: 'start with windows startup boot login', row: <Row icon="cog" name={<>Start with Windows<span className="line2">Waits in the tray when you sign in.</span></>}>
      <Toggle on={!!boot} label="Start with Windows" disabled={boot == null} onChange={v => tell(call<boolean>('set_autostart', { on: v }).then(setBoot))} /></Row> },
    { tab: 1, words: 'compact card small', row: <Row icon="cog" name="Compact card"><Toggle on={compact} label="Compact card" onChange={setCompact} /></Row> },
    { tab: 1, words: 'dock beside the game window follow', row: <Row icon="cog" name={<>Dock beside the game<span className="line2">{!st?.dock
      ? 'Keeps the card at the game window\'s right edge. The game must be windowed or borderless.'
      : st.following ? <>Following {st.following.title} ({st.following.process}).</>
      : <>Waiting for {st.wanted ?? 'the game'} to open.</>}</span></>}>
      <Toggle on={!!st?.dock} label="Dock beside the game" onChange={v => dock.setDock(v)} /></Row> },
    ...(st?.dock ? [{ tab: 1, words: 'game window dock pick', row: <Row icon="boss" name="Game window">
      <select className="pick" aria-label="Game window" value={st.wanted ? String(dock.list.find(w => w.title === st.wanted)?.id ?? 'kept') : ''}
        onChange={e => dock.setDock(true, e.target.value === '' ? null : dock.list.find(w => String(w.id) === e.target.value))}>
        <option value="">Find it</option>
        {st.wanted && !dock.list.some(w => w.title === st.wanted) && <option value="kept">{st.wanted} (not open)</option>}
        {dock.list.map(w => <option key={w.id} value={String(w.id)}>{w.title.length > 48 ? w.title.slice(0, 47) + '…' : w.title}</option>)}
      </select>
      <button className="btn" onClick={dock.loadList}>Refresh</button></Row> }] : []),
    { tab: 1, words: 'click through pass mouse', row: <Row icon="cog" name={<>Let clicks pass through the card<span className="line2">Undo it here or from the tray icon.</span></>}>
      <Toggle on={!!st?.click_through} label="Let clicks pass through the card" onChange={v => dock.setClickThrough(v)} /></Row> },
    { tab: 1, words: 'sound beep warning attack audio alert', row: <Row icon="sound" name={<>Attack warning sound<span className="line2">Two short beeps when a timer's warning starts, a higher pair when the attack lands.</span></>}>
      <button className="btn" onClick={() => beep(volume)} disabled={!soundOn}>Test</button>
      <Toggle on={soundOn} label="Attack warning sound" onChange={setSoundOn} /></Row> },
    ...(soundOn ? [{ tab: 1, words: 'sound volume loud quiet', row: <Row icon="sound" name="Sound volume"><Percent value={volume} min={10} max={100} label="Sound volume" onChange={v => { setVolume(v); beep(v); }} /></Row> }] : []),
    { tab: 1, words: 'card size zoom scale bigger smaller', row: <Row icon="cog" name="Card size"><Percent value={zoom} min={70} max={150} label="Card size" onChange={setZoom} /></Row> },
    { tab: 1, words: 'card opacity transparent see through', row: <Row icon="cog" name="Card opacity"><Percent value={opacity} min={40} max={100} label="Card opacity" onChange={setOpacity} /></Row> },

    { tab: GEAR_TAB, words: 'gear sync inventory bank extension pairing code import owned items', row: <Row icon="sync" name={<>Gear sync<span className="line2">{gear.status?.synced
      ? <>Synced {syncedAt(gear.status.synced)}, {count(gear.status.total)} items</> : 'No gear synced yet'}</span></>}>
      <button className="btn" onClick={() => { setQuery(''); setView(GEAR_TAB); }}>Open</button></Row> },

    ...hk.list.map(h => ({ tab: 2, words: 'hotkey keys shortcut ' + h.action + ' ' + prettyKeys(h.keys), row: <HotkeyRow h={h} onSet={hk.setList} /> })),

    { tab: 4, words: 'wiki data download update items', row: <Row icon="wiki" name={<>Wiki data{d.status?.ready ? <span className="sub">, {count(d.status.items)} items, updated {niceDate(d.status.updated)}</span> : <span className="sub">, not downloaded</span>}</>}>
      <button className="btn" onClick={d.update} disabled={d.busy}>{d.busy ? d.step || 'Working' : d.status?.ready ? 'Update' : 'Download'}</button></Row> },
    ...(d.error ? [{ tab: 4, words: 'wiki data error', row: <Row icon="doom" name={<span className="sub">{d.error}</span>} /> }] : []),
    { tab: 4, words: 'saved wiki pages offline', row: <Row icon="wiki" name={<>Saved wiki pages<span className="sub">, kept for offline use</span></>}><span className="kv"><b>{count(d.status?.saved_pages ?? 0)}</b></span></Row> },
    { tab: 4, words: 'class boss guides download update', row: <Row icon="guide" name={<>Class and boss guides{g.status?.ready ? <span className="sub">, {g.status.classes} classes and {g.status.bosses} bosses, updated {niceDate(g.status.updated)}</span> : <span className="sub">, not downloaded</span>}</>}>
      <button className="btn" onClick={g.update} disabled={g.busy}>{g.busy ? g.step || 'Working' : g.status?.ready ? 'Update' : 'Download'}</button></Row> },
    ...(g.error ? [{ tab: 4, words: 'guides error', row: <Row icon="doom" name={<span className="sub">{g.error}</span>} /> }] : []),
    ...(g.status?.as_text ? [{ tab: 4, words: 'guide tabs text', row: <Row icon="guide" name={<>{g.status.as_text} guide tabs shown as text<span className="sub">, their layout is their own</span></>} /> }] : []),
    ...(g.status?.sources ?? []).map(s => ({ tab: 4, words: 'guide link feedback ' + s.name, row: <Row icon="guide" name={<>{s.name}<span className="sub">, {s.name.startsWith('Feedback') ? 'report mistakes in the guides here' : 'by AQW players'}</span></>}>
      <button className="btn" onClick={e => copyText(e.currentTarget, s.url)}>Copy link</button></Row> })),
    { tab: 4, words: 'your data backup export import restore notes timers combos', row: restore
      ? <Row icon="doom" name={<>Replace your data with {restore.name}?<span className="line2">Your notes, timers, combos, farming list, picks, ticks and settings now are replaced by the file's.</span></>}>
          <button className="btn pri" onClick={() => { tell(call('import_user_data', { text: restore.text })); setRestore(null); }}>Replace</button>
          <button className="btn" onClick={() => setRestore(null)}>Cancel</button></Row>
      : <Row icon="bag" name={<>Your data<span className="line2">Notes, timers, combos, farming list, owned classes, Forge ticks and settings, in one file.</span></>}>
          <input ref={file} type="file" accept=".json,application/json" hidden onChange={e => pick(e.target.files?.[0])} />
          <button className="btn" onClick={backup}>Back up</button>
          <button className="btn" onClick={() => file.current?.click()}>Restore</button></Row> },

    { tab: 5, words: 'version update check install', row: <Row icon="sync" name={<>AQW Companion {upd.version}<span className="line2">{
      upd.state.step === 'checking' ? 'Checking GitHub for a newer version…'
      : upd.state.step === 'current' ? 'This is the newest version.'
      : upd.state.step === 'found' ? <>Version {upd.state.info.version} is out.{upd.state.info.notes ? <> {upd.state.info.notes}</> : null}</>
      : upd.state.step === 'installing' ? <>Downloading the update, {mb(upd.state.done, upd.state.total)}. The app restarts when it's installed.</>
      : upd.state.step === 'error' ? upd.state.message
      : 'Updates come from the project\'s GitHub releases, only when you check. Installing is always your click.'}</span></>}>
      {upd.state.step === 'found'
        ? <button className="btn pri" onClick={upd.install}>Install and restart</button>
        : <button className="btn" onClick={upd.check} disabled={upd.state.step === 'checking' || upd.state.step === 'installing'}>
            {upd.state.step === 'checking' ? 'Checking' : upd.state.step === 'installing' ? 'Installing' : 'Check for updates'}</button>}</Row> },
    { tab: 5, words: 'update check start automatic', row: <Row icon="sync" name={<>Check for updates when the app starts<span className="line2">Asks GitHub once at start and tells you if there's a newer version. It never installs on its own.</span></>}>
      <Toggle on={checkStart} label="Check for updates when the app starts" onChange={setCheckStart} /></Row> },
    { tab: 5, words: 'data folder log bug report', row: <Row icon="cog" name={<>Data folder and log<span className="line2">Attach the log when you report a bug.</span></>}>
      <button className="btn" onClick={() => tell(call('open_folder', { which: 'data' }))}>Open folder</button>
      <button className="btn" onClick={() => tell(call('open_folder', { which: 'log' }))}>Open log</button></Row> },
    { tab: 5, words: 'credits aqwikitools', row: <Row icon="guide" name={<>AQWikiTools by R41CY<span className="sub">, item, quest and map data (MIT licence)</span></>} /> },
    { tab: 5, words: 'credits wiki', row: <Row icon="guide" name={<>AQW Wiki contributors<span className="sub">, wiki pages and the text behind the data (CC BY-SA 3.0)</span></>} /> },
    { tab: 5, words: 'credits font fondamento', row: <Row icon="guide" name={<>Fondamento by Astigmatic<span className="sub">, title font (SIL Open Font Licence)</span></>} /> },
  ];

  const q = query.trim().toLowerCase();
  const words = q.split(/\s+/).filter(Boolean);
  if (!q && view === GEAR_TAB) return <SyncSetup gear={gear} />;
  const shown = q ? items.filter(i => words.every(w => (SETTINGS_TABS[i.tab] + ' ' + i.words).toLowerCase().includes(w))) : items.filter(i => i.tab === view);
  return <div className="list scroll">
    {msg && <p className={'note top' + (msg.bad ? ' err' : '')} role="status">{msg.text}</p>}
    {shown.length
      ? <ul className="rows">{shown.map((i, n) => <Fragment key={n}>{i.row}</Fragment>)}</ul>
      : <div className="empty"><div><ItemIcon name="cog" /><h3>No setting matches “{query}”</h3><p>Try a word like hotkey, dock, sync or backup.</p></div></div>}
  </div>;
}
