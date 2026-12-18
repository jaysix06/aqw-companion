import { useEffect, useState } from 'react';
import { call, useShared } from '../lib/host';
import { count } from '../lib/data';
import { ItemIcon } from '../lib/ui';
import type { Guides } from '../lib/guides';
import { dockApi } from '../lib/dock';
import type { useDataStatus } from './useData';

type Data = ReturnType<typeof useDataStatus>;

/** Get whichever of the two downloads is missing: the guides first, then the wiki data. */
export async function downloadBoth(g: Guides, d: Data) {
  if (!g.status?.ready) await g.update();
  if (!d.status?.ready) await d.update();
}

/**
 * The welcome screen in the panel: both downloads with one button, until you've seen it once.
 * Anyone who already has both is never shown it.
 */
export function useFirstRun(g: Guides, d: Data) {
  const [seen, setSeen] = useShared('welcomeSeen', false);
  const [started, setStarted] = useState(false);
  const loaded = g.status != null && d.status != null;
  const both = !!g.status?.ready && !!d.status?.ready;
  useEffect(() => { if (loaded && both && !started && !seen) setSeen(true); }, [loaded, both, started, seen, setSeen]);
  return { show: loaded && !seen && (!both || started), start: () => setStarted(true), done: () => setSeen(true) };
}

function Part({ icon, name, about, ready, busy, step, pct, error, size }: {
  icon: string; name: string; about: string; ready: boolean; busy: boolean; step: string; pct: number; error: string | null; size: string;
}) {
  const status = error ? 'Failed' : ready ? 'Done' : busy ? step || 'Downloading' : size;
  return <li><div className="r fr-part"><ItemIcon name={icon} />
    <div className="nm">
      <div className="fr-head"><b>{name}</b><span className={'kv' + (error ? ' locked' : '')}>{status}</span></div>
      <span className="line2">{error ?? about}</span>
      <div className="bar" role="progressbar" aria-label={name} aria-valuemin={0} aria-valuemax={100} aria-valuenow={busy ? pct : ready ? 100 : 0}>
        <i style={{ width: `${busy ? pct : ready ? 100 : 0}%` }} /></div>
    </div></div></li>;
}

export function FirstRun({ g, d, start, done, goGear }: {
  g: Guides; d: Data; start: () => void; done: () => void; goGear: () => void;
}) {
  const [boot, setBoot] = useState<boolean | null>(null);
  const [card, setCard] = useState<boolean | null>(null);
  useEffect(() => {
    call<boolean>('autostart').then(setBoot).catch(() => {});
    dockApi.status().then(s => setCard(s.show_card)).catch(() => {});
  }, []);
  const busy = g.busy || d.busy;
  const ready = !!g.status?.ready && !!d.status?.ready;
  const failed = !busy && !!(g.error || d.error);
  const go = () => { start(); downloadBoth(g, d); };

  return <div className="first-run">
    <p className="fr-lede">Get the guides and the wiki data once. After that everything works offline.</p>
    <ul className="rows">
      <Part icon="guide" name="Class and boss guides" about="Combos, gear setups and boss mechanics, from two public Google Sheets made by AQW players."
        ready={!!g.status?.ready} busy={g.busy} step={g.step} pct={g.pct} error={g.error} size="Not downloaded" />
      <Part icon="wiki" name="Wiki data" about="Items, quests, maps and where to get things, from AQWikiTools on GitHub."
        ready={!!d.status?.ready} busy={d.busy} step={d.step} pct={d.pct} error={d.error} size="Not downloaded" />
    </ul>
    <label className="check"><input type="checkbox" checked={!!card} disabled={card == null}
      onChange={e => dockApi.showCard(e.target.checked).then(s => setCard(s.show_card)).catch(() => {})} />Show the boss card beside the game (combo, gear and attack timers; F8 starts a fight)</label>
    <label className="check"><input type="checkbox" checked={!!boot} disabled={boot == null}
      onChange={e => call<boolean>('set_autostart', { on: e.target.checked }).then(setBoot).catch(() => {})} />Start AQW Companion when Windows starts</label>
    {ready && <p className="fr-done" role="status">All set: {g.status!.classes} classes, {g.status!.bosses} bosses and {count(d.status!.items)} items are on this PC.
      Next, sync your gear (optional) so the app knows which classes and items you own.</p>}
    <div className="fr-foot">
      {ready ? <>
        <button className="btn" onClick={() => { done(); goGear(); }}>Sync gear</button>
        <button className="btn pri" onClick={done}>Start</button>
      </> : busy ? <button className="btn" disabled>Downloading, keep playing</button> : <>
        <button className="btn" onClick={done}>Later</button>
        <button className="btn pri" onClick={go}>{failed ? 'Try again' : 'Download both'}</button>
      </>}
    </div>
    <p className="fr-note">Update either one later in Settings, Data.</p>
  </div>;
}
