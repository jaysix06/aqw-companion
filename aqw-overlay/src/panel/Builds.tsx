import { useMemo, useState, type ReactNode } from 'react';
import {
  bestSetup, choicesFor, columnOf, enhancementsOf, enhId, fallbackFor, MARK, missingFor, SETUP_SLOTS,
  type Builds, type Enhancement, type OwnedWeapon, type Step,
} from '../lib/builds';
import { key, SLOT_ICON, type BossGuide, type ClassGuide, type Guides } from '../lib/guides';
import type { Gear } from '../lib/gear';
import { useShared } from '../lib/host';
import { count, niceDate } from '../lib/data';
import { Count, Icon, ItemIcon, Rating, Row } from '../lib/ui';
import { GuidesEmpty } from './GuidePages';

const Head = ({ children, right }: { children: ReactNode; right?: ReactNode }) =>
  <li className="rows-head"><div className="r"><span className="nm">{children}</span>{right}</div></li>;

const Empty = ({ icon, title, text, action }: { icon: string; title: string; text: string; action?: ReactNode }) =>
  <div className="empty"><div><Icon name={icon} className="big icon" /><h3>{title}</h3><p>{text}</p>{action}</div></div>;

const bonusText = (w: OwnedWeapon) => w.bonus_vs === 'All' ? 'all monsters' : `${w.bonus_vs} monsters`;

/** Whether a checklist line is done: found in your gear or Forge ticks, or ticked by you here. */
export function stepState(s: Step, b: Builds, owned: string[], gear: Gear): 'gear' | 'ticked' | null {
  if (b.done.has(key(s.name))) return 'ticked';
  const col = key(s.column);
  if (col.includes('classes')) return owned.includes(key(s.name)) || gear.haveOf(s.name) != null ? 'gear' : null;
  if (col.includes('enhancement')) {
    const ens = enhancementsOf(s, b.guide.enhancements);
    if (ens.length) return ens.some(e => b.unlocked.has(enhId(e))) ? 'gear' : null;
  }
  return gear.haveOf(s.name) != null ? 'gear' : null;
}

export const buildTabs = (b: Builds, gear: Gear, owned: string[]): [string, number?][] => {
  const left = b.guide.progression.filter(s => s.mark !== 'skip' && !stepState(s, b, owned, gear)).length;
  const unlocked = b.guide.enhancements.filter(e => b.unlocked.has(enhId(e))).length;
  return [['Build'], ['Your weapons', b.weapons?.filter(w => w.bonus_pct).length ?? 0], ['Forge', unlocked], ['Farm next', left], ['Boss picks']];
};

export function BuildsPage(p: {
  g: Guides; b: Builds; gear: Gear; cls: ClassGuide | null; setCls: (k: string) => void; owned: string[];
  query: string; setQuery: (q: string) => void; view: number; setView: (v: number) => void;
  openClass: (k: string) => void; openBoss: (k: string) => void; openItem: (name: string) => void; goSync: () => void;
}) {
  const { g, view } = p;
  if (!g.status?.ready) return <GuidesEmpty g={g} />;
  if (view === 1) return <Weapons {...p} />;
  if (view === 2) return <Forge {...p} />;
  if (view === 3) return <FarmNext {...p} />;
  if (view === 4) return <BossPicks {...p} />;
  return <Build {...p} />;
}

type P = Parameters<typeof BuildsPage>[0];

// ---------------------------------------------------------------- build

function Build({ g, b, gear, cls, setCls, owned, query, setQuery, setView, goSync, openItem }: P) {
  const [modeBy, setModeBy] = useShared<Record<string, string>>('buildMode', {});
  const enh = b.guide.enhancements;
  const q = key(query);

  if (q) {
    const list = g.classes.filter(c => key(c.name).includes(q) || key(c.role ?? '').includes(q));
    return <div className="list scroll"><ul className="rows">
      {list.map(c => <Row key={c.key} icon="class" owned={owned.includes(c.key)} sel={c.key === cls?.key} onClick={() => { setCls(c.key); setQuery(''); }}
        name={c.name}><span className="kv">{c.layout === 'text' ? 'Text only' : c.role}</span></Row>)}
      {!list.length && <Row icon="class" name={<span className="sub">No class matches “{query}”.</span>} />}
    </ul></div>;
  }
  if (!cls) return null;
  const mine = owned.includes(cls.key);
  const hdr = <div className="hdr"><Icon name="class" /><div><h2>{cls.name}</h2>
    <p>{[mine ? 'You own this class' : 'Not owned yet', cls.role].filter(Boolean).join(', ')}. Search above to pick another class.</p></div></div>;
  if (cls.layout === 'text' || !cls.setups.length) return <>{hdr}
    <Empty icon="guide" title="No setups to show" text="The guide's tab for this class has its own layout, so its setups couldn't be read. The Classes tab shows it as written." /></>;

  const chosen = cls.setups.findIndex(s => s.name === modeBy[cls.key]);
  const i = chosen >= 0 ? chosen : bestSetup(cls, enh, b.unlocked);
  const s = cls.setups[i];
  const missing = missingFor(s, enh, b.unlocked);
  const toUnlock = [...new Map(missing.flat().map(e => [enhId(e), e])).values()];
  const best = b.weapons?.find(w => w.bonus_pct && w.bonus_vs === 'All');
  const potions = s.potions.map(n => ({ n, have: gear.haveOf(n.replace(/\s*\([^)]*\)\s*$/, '')) }));

  return <>
    {hdr}
    <div className="modes" role="group" aria-label="Setups from the guide">
      {cls.setups.map((x, j) => {
        const n = new Set(missingFor(x, enh, b.unlocked).flat().map(enhId)).size;
        return <button key={x.name} className="btn" aria-pressed={j === i} title={n ? `Needs ${n} more enhancement${n > 1 ? 's' : ''} unlocked` : 'You can use this now'}
          onClick={() => setModeBy({ ...modeBy, [cls.key]: x.name })}>{x.name.replace(/\*+$/, '')}{n > 0 && <Count n={n} />}</button>;
      })}
    </div>
    <div className="list scroll"><ul className="rows">
      <Head right={toUnlock.length
        ? <button className="btn" onClick={() => setView(2)}>Forge checklist</button>
        : undefined}>{s.name.replace(/\*+$/, '')}<span className="sub">, {toUnlock.length ? `needs ${toUnlock.map(e => e.name).join(', ')}` : 'you can use this now'}</span></Head>
      {SETUP_SLOTS.map((slot, k) => {
        const v = ({ Class: s.class, Weapon: s.weapon, Helm: s.helm, Cape: s.cape })[slot];
        if (!v) return null;
        const miss = missing[k];
        const fb = miss.length ? fallbackFor(cls, slot, enh, b.unlocked) : null;
        const special = choicesFor(slot, v, enh).some(c => c.needs.length);
        return <li key={slot}>
          <div className="r"><ItemIcon name={SLOT_ICON[slot]} owned={special && !miss.length} />
            <span className="nm">{v}<span className="line2">{[
              s.notes[k],
              miss.length ? `Until you unlock it: ${fb ? `${fb.value}, as in ${fb.setup}` : 'nothing in this guide fits'}.` : '',
            ].filter(Boolean).join('. ')}</span></span>
            {miss.length
              ? <button className="btn" title={`Tick ${miss.map(e => e.name).join(' and ')} as unlocked`} onClick={() => b.setUnlocked(miss.map(enhId), true)}>I have it</button>
              : <span className="kv">{slot}</span>}
          </div>
          {slot === 'Weapon' && <WeaponHint gear={gear} best={best} loaded={b.weapons != null} goSync={goSync} openItem={openItem} seeAll={() => setView(1)} />}
        </li>;
      })}
      {potions.length > 0 && <Row icon="potion" owned={gear.synced && potions.every(x => x.have != null)}
        name={<>{s.potions.join(', ')}<span className="line2">{gear.synced
          ? (potions.some(x => x.have != null) ? 'In your gear: ' + potions.filter(x => x.have != null).map(x => `${x.n} x${count(x.have!)}`).join(', ') : 'None of these are in your synced gear.')
          : 'Sync your gear to see how many you have.'}</span></>}><span className="kv">Potions</span></Row>}
    </ul>
    <p className="note">From the Simplified Classes Guide{g.status?.updated ? `, updated ${niceDate(g.status.updated)}` : ''}. The Account Manager doesn't show enhancements, so tick yours on the Forge tab.</p></div>
  </>;
}

function WeaponHint({ gear, best, loaded, goSync, openItem, seeAll }: {
  gear: Gear; best: OwnedWeapon | undefined; loaded: boolean; goSync: () => void; openItem: (n: string) => void; seeAll: () => void;
}) {
  const row = (owned: boolean, name: ReactNode, btn: ReactNode) =>
    <div className="r in-r"><ItemIcon name="weapon" owned={owned} /><span className="nm">{name}</span>{btn}</div>;
  if (!gear.synced) return row(false, <span className="sub">Sync your gear to see which of your weapons to put it on</span>,
    <button className="btn" onClick={goSync}>Sync</button>);
  if (!loaded) return null;
  if (!best) return row(false, <>No weapon with a bonus against all monsters<span className="line2">None of your synced weapons has one in the item data.</span></>,
    <button className="btn" onClick={seeAll}>Your weapons</button>);
  return row(true, <>Put it on {best.name}<span className="line2">+{best.bonus_pct}% damage to {bonusText(best)}, your best{best.bank ? '. It’s in your bank' : ''}</span></>,
    <button className="btn" onClick={() => openItem(best.name)}>Item</button>);
}

// ---------------------------------------------------------------- your weapons

function Weapons({ b, gear, goSync, openItem }: P) {
  const [all, setAll] = useState(false);
  if (!gear.synced) return <Empty icon="weapon" title="No gear synced yet" text="Sync your inventory and bank, and your weapons show here ranked by their damage bonus."
    action={<button className="btn pri" onClick={goSync}>Sync gear</button>} />;
  if (!b.weapons) return null;
  if (!b.weapons.length) return <Empty icon="weapon" title="No weapons found" text="None of your synced items matched a weapon in the item data. If the wiki data isn't downloaded yet, download it in Settings." />;
  const bonus = b.weapons.filter(w => w.bonus_pct);
  const rest = b.weapons.filter(w => !w.bonus_pct);
  const shown = all ? rest : rest.slice(0, 40);
  const row = (w: OwnedWeapon, i: number) => <Row key={i} icon="weapon" owned onClick={() => openItem(w.name)}
    name={<>{w.name}<span className="line2">{[w.kind, w.damage && `${w.damage} damage`, w.bank && 'in the bank'].filter(Boolean).join(', ')}</span></>}>
    {w.bonus_pct ? <span className="kv">{w.bonus_vs === 'All' ? 'All monsters' : w.bonus_vs}<b>+{w.bonus_pct}%</b></span> : null}</Row>;
  return <div className="list scroll"><ul className="rows">
    <Head>With a damage bonus<span className="sub">, {bonus.length ? 'all monsters first' : 'none of yours'}</span></Head>
    {bonus.map(row)}
    {rest.length > 0 && <Head>No damage bonus<span className="sub">, {count(rest.length)}</span></Head>}
    {shown.map(row)}
    {shown.length < rest.length && <li><div className="r"><span className="nm"><span className="sub">{count(rest.length - shown.length)} more</span></span>
      <button className="btn" onClick={() => setAll(true)}>Show all</button></div></li>}
  </ul>
  <p className="note">The item data lists a damage bonus only for weapons, so helms and capes aren't ranked here.</p></div>;
}

// ---------------------------------------------------------------- forge checklist

function Forge({ b }: P) {
  const enh = b.guide.enhancements;
  const bandOf = useMemo(() => {
    const m = new Map<string, string>();
    for (const s of b.guide.progression) for (const e of enhancementsOf(s, enh)) if (!m.has(enhId(e))) m.set(enhId(e), s.band);
    return m;
  }, [b.guide.progression, enh]);
  if (!enh.length) return <Empty icon="crystal" title="No enhancement list" text="The classes guide's Enhancements tab couldn't be read. Update the guides in Settings; if it still fails, its layout has changed." />;
  const groups = [...new Set(enh.map(e => e.group))];
  // The checklist's bands in its order: "Tick up to" one ticks every enhancement the checklist
  // reaches by then, so you don't tick dozens one at a time.
  const bands = [...new Set(b.guide.progression.map(s => s.band))].filter(band => [...bandOf.values()].includes(band));
  const upTo = (i: number) => enh.filter(e => { const band = bandOf.get(enhId(e)); return band != null && bands.indexOf(band) <= i; }).map(enhId);
  const firstGap = bands.findIndex((_, i) => !upTo(i).every(id => b.unlocked.has(id)));
  const reached = firstGap < 0 ? bands.length - 1 : firstGap - 1;
  return <div className="list scroll">
    <p className="note top">The Account Manager doesn't show which enhancements you've unlocked, so tick them here once. The Build tab then shows what you can use now.</p>
    {bands.length > 0 && <div className="modes band-pick" role="group" aria-label="Tick up to a stage"><span className="sub">Tick up to</span>
      {bands.map((band, i) => <button key={band} className="btn" aria-pressed={i <= reached}
        title={`Tick every enhancement the checklist reaches by ${band.toLowerCase()}`} onClick={() => b.setUnlocked(upTo(i), true)}>{band}</button>)}</div>}
    <ul className="rows">
      {groups.map(gr => {
        const list = enh.filter(e => e.group === gr);
        const on = list.filter(e => b.unlocked.has(enhId(e))).length;
        return [
          <Head key={gr} right={<button className="btn" onClick={() => b.setUnlocked(list.map(enhId), on < list.length)}>{on < list.length ? 'Tick all' : 'Clear all'}</button>}>
            {gr}<span className="sub">, {on} of {list.length}</span></Head>,
          ...list.map(e => <ForgeRow key={enhId(e) + gr} e={e} on={b.unlocked.has(enhId(e))} band={bandOf.get(enhId(e))} set={v => b.setUnlocked([enhId(e)], v)} />),
        ];
      })}
    </ul></div>;
}

function ForgeRow({ e, on, band, set }: { e: Enhancement; on: boolean; band?: string; set: (v: boolean) => void }) {
  const icon = e.slot === 'Helm' ? 'helm' : e.slot === 'Cape' ? 'cape' : 'weapon';
  return <li><div className="r"><ItemIcon name={icon} owned={on} />
    <span className="nm">{e.name}<span className="sub">, {e.slot.toLowerCase() || 'enhancement'}</span>
      <span className="line2">{[e.summary, band && `On the checklist at ${band.toLowerCase()}`].filter(Boolean).join('. ')}</span></span>
    <button className="toggle" role="switch" aria-checked={on} aria-label={`${e.name} ${e.slot.toLowerCase()} unlocked`} onClick={() => set(!on)} /></div></li>;
}

// ---------------------------------------------------------------- farm next

function FarmNext({ g, b, gear, owned, setView, openClass, openItem }: P) {
  const [showDone, setShowDone] = useState(false);
  const steps = b.guide.progression.filter(s => s.mark !== 'skip').map(s => ({ s, st: stepState(s, b, owned, gear) }));
  if (!steps.length) return <Empty icon="guide" title="No checklist" text="The classes guide's Progression Checklist tab couldn't be read. Update the guides in Settings; if it still fails, its layout has changed." />;
  const done = steps.filter(x => x.st).length;
  const shown = steps.filter(x => showDone || !x.st);
  const bands = [...new Set(shown.map(x => x.s.band))];
  const lookUp = (s: Step) => {
    if (enhancementsOf(s, b.guide.enhancements).length) return setView(2);
    const c = g.classes.find(c => c.key === key(s.name));
    if (c) return openClass(c.key);
    openItem(s.name);
  };
  return <div className="list scroll"><ul className="rows">
    <Head right={<button className="btn" onClick={() => setShowDone(!showDone)}>{showDone ? 'Hide done' : 'Show done'}</button>}>
      {done} of {steps.length} done<span className="sub">, in the guide's order</span></Head>
    {bands.map(band => [
      <Head key={band}>{band}<span className="sub">, {shown.filter(x => x.s.band === band && !x.st).length} left</span></Head>,
      ...shown.filter(x => x.s.band === band).map(({ s, st }, i) => {
        const c = columnOf(s);
        return <li key={band + i}><div className="r"><ItemIcon name={c.icon} owned={!!st} />
          <span className="nm">{s.name}<span className="line2">{[c.label, MARK[s.mark], st === 'gear' ? 'you have it' : st === 'ticked' ? 'ticked by you' : ''].filter(Boolean).join(', ')}</span></span>
          <button className="btn" onClick={() => lookUp(s)}>Look up</button>
          {st !== 'gear' && <button className="btn" aria-pressed={st === 'ticked'} onClick={() => b.setDone(s.name, st !== 'ticked')}>{st === 'ticked' ? 'Done' : 'Mark done'}</button>}
        </div></li>;
      }),
    ])}
    {!shown.length && <Row icon="star" owned name={<>All done<span className="line2">Every line of the guide's checklist is in your gear or ticked.</span></>} />}
  </ul>
  <p className="note">From the Simplified Classes Guide's Progression Checklist. Lines it says to skip are left out. Things the sync can't see, like quest unlocks, can be marked done by hand.</p></div>;
}

// ---------------------------------------------------------------- boss picks

/** For each role a boss has ratings for, your best rated class. */
export function picksFor(boss: BossGuide, owned: string[]) {
  return boss.ratings.map(r => ({ role: r.role, pick: r.classes.filter(c => c.stars > 0 && owned.includes(key(c.name))).sort((a, b) => b.stars - a.stars)[0] }))
    .filter(x => x.pick);
}

function BossPicks({ g, owned, openBoss, goSync }: P) {
  if (!owned.length) return <Empty icon="class" title="No owned classes yet" text="Sync your gear, or mark the classes you own on the Classes tab. Then this shows your best class for each boss and role."
    action={<button className="btn pri" onClick={goSync}>Sync gear</button>} />;
  const list = g.bosses.filter(x => x.layout === 'standard');
  return <div className="list scroll"><ul className="rows">
    {list.map(boss => {
      const picks = picksFor(boss, owned);
      const top = Math.max(0, ...picks.map(x => x.pick!.stars));
      return <Row key={boss.key} icon="boss" onClick={() => openBoss(boss.key)}
        name={<>{boss.name}{boss.sub && <span className="sub">, {boss.sub}</span>}<span className="line2">{picks.length
          ? picks.map(x => `${x.role}: ${x.pick!.name} (${x.pick!.stars})`).join(', ')
          : 'None of your classes is rated for this boss.'}</span></>}>{top > 0 && <Rating n={top} />}</Row>;
    })}
  </ul>
  <p className="note">From the Simplified Bosses Guide's class ratings, using the classes you own. Open a boss for its full list and group.</p></div>;
}
