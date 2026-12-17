import { useEffect, useMemo, useState, type ReactNode } from 'react';
import {
  bossRating, classRatingFor, GEAR_SLOTS, guides, key, parseCombo, SLOT_ICON,
  type BossGuide, type ClassGuide, type Guides, type UserCombo,
} from '../lib/guides';
import { ComboSlots, copyText, Icon, ItemIcon, Prose, Rating } from '../lib/ui';
import { describe, timersApi, useTimers, type BossTimer } from '../lib/timers';

const Row = ({ icon, owned, name, children, onClick, sel, expanded, indent }: {
  icon: string; owned?: boolean; name: ReactNode; children?: ReactNode; onClick?: () => void; sel?: boolean; expanded?: boolean; indent?: boolean;
}) => (
  <li className={[sel && 'sel', indent && 'in'].filter(Boolean).join(' ')}>{onClick
    ? <button className="r" onClick={onClick} aria-expanded={expanded}><ItemIcon name={icon} owned={owned} /><span className="nm">{name}</span>{children}</button>
    : <div className="r"><ItemIcon name={icon} owned={owned} /><span className="nm">{name}</span>{children}</div>}</li>
);

const matches = (q: string, ...names: (string | null | undefined)[]) => {
  const k = key(q);
  return !k || names.some(n => n && key(n).includes(k));
};

export function GuidesEmpty({ g }: { g: Guides }) {
  return (
    <div className="empty"><div>
      <Icon name="guide" className="big icon" />
      <h3>{g.busy ? g.step || 'Working' : 'Download the guides'}</h3>
      <p>{g.busy
        ? 'This takes under a minute. The card and panel fill in when it finishes.'
        : "Combos, enhancement setups, boss groups and mechanics come from two public Google Sheets made by AQW players. About 20 MB, saved on this PC; nothing is sent anywhere."}</p>
      {g.error && <p className="err" role="alert">{g.error}</p>}
      <button className="btn pri" onClick={g.update} disabled={g.busy}>{g.busy ? 'Downloading' : g.error ? 'Try again' : 'Download guides'}</button>
    </div></div>
  );
}

const Warn = ({ list }: { list: string[] }) => list.length ? <p className="note">{list.join(' ')}</p> : null;

// ---------------------------------------------------------------- bosses

export const bossTabs = (b: BossGuide | null, total: number, timers = 0): [string, number?][] => [
  ['Bosses', total],
  ['Classes', b ? b.ratings.reduce((n, r) => n + r.classes.length, 0) : 0],
  ['Group'], ['Mechanics'], ['Timers', timers], ['Notes'],
];

export function BossesPage({ g, boss, setBoss, query, view, owned, openClass }: {
  g: Guides; boss: BossGuide | null; setBoss: (k: string) => void; query: string; view: number;
  owned: string[]; openClass: (k: string) => void;
}) {
  if (!g.status?.ready) return <GuidesEmpty g={g} />;
  if (!boss) return null;
  const list = g.bosses.filter(b => matches(query, b.name, b.sub, b.tab));
  const sub = [...new Set([boss.sub, boss.requirement, ...boss.tags].filter(Boolean))].join(', ');
  return <>
    <div className="hdr"><Icon name="boss" /><div><h2>{boss.name}</h2>{sub && <p>{sub}</p>}</div>
      {boss.join && <button className="btn" onClick={e => copyText(e.currentTarget, boss.join!)}>Copy /join</button>}</div>

    {view === 0 && <div className="list scroll"><ul className="rows">
      {list.map(b => <Row key={b.key} icon="boss" sel={b.key === boss.key} onClick={() => setBoss(b.key)}
        name={<>{b.name}{b.sub && <span className="sub">, {b.sub}</span>}</>}>
        <span className="kv">{b.layout === 'text' ? 'Text only' : b.requirement?.replace(/^[✔✓]\s*/, '')}</span></Row>)}
      {!list.length && <Row icon="boss" name={<span className="sub">No boss matches “{query}”.</span>} />}
    </ul></div>}

    {view === 1 && (boss.ratings.length ? <div className="list scroll"><ul className="rows">
      {boss.ratings.flatMap(r => r.classes.map(c => ({ ...c, role: r.role, k: key(c.name) })))
        .sort((a, b) => Number(owned.includes(b.k)) - Number(owned.includes(a.k)) || b.stars - a.stars)
        .map((c, i) => {
          const known = g.classes.some(x => x.key === c.k);
          return <Row key={i} icon="class" owned={owned.includes(c.k)} name={c.name} onClick={known ? () => openClass(c.k) : undefined}>
            <span className="kv">{c.role}</span>{c.stars > 0 && <Rating n={c.stars} />}</Row>;
        })}
    </ul></div> : <TextOnly b={boss} />)}

    {view === 2 && (boss.best_group.length ? <div className="list scroll"><ul className="rows">
      <li><div className="r rows-head"><span className="nm">{boss.group_label ?? 'Best group'}</span></div></li>
      {boss.best_group.map((m, i) => <Row key={i} icon="class" owned={owned.includes(key(m.class))} onClick={() => openClass(key(m.class))}
        name={<>{m.class}<span className="line2">{m.weapon ? `${m.class_enh} class, ${m.weapon} weapon, ${m.helm} helm, ${m.cape} cape` : m.raw.replace(/\n/g, ', ')}</span></>} />)}
      {boss.recommended.length > 0 && <li><div className="r rows-head"><span className="nm">Recommended group</span></div></li>}
      {boss.recommended.map((m, i) => <Row key={'r' + i} icon={/\//.test(m) ? 'guide' : 'class'} owned={owned.includes(key(m))} name={m} />)}
    </ul></div> : <TextOnly b={boss} />)}

    {view === 3 && <div className="prose scroll">{boss.mechanics ? <Prose text={boss.mechanics} /> : boss.text ? <Prose text={boss.text} /> : <p>No mechanics written for this boss yet.</p>}
      <Warn list={boss.warnings} /></div>}

    {view === 4 && <BossTimers boss={boss} />}
    {view === 5 && <BossNote bossKey={boss.key} />}
  </>;
}

const TextOnly = ({ b }: { b: BossGuide }) =>
  <div className="prose scroll">{b.text ? <><Prose text={b.text} /><Warn list={b.warnings} /></> : <p>The guide has nothing here for this boss.</p>}</div>;

const blankTimer = (bossKey: string): BossTimer => ({ id: 0, boss_key: bossKey, name: '', first_s: 0, every_s: 0, warn_s: 3 });

/** Your countdowns for this boss, shown on the card while the fight timer runs. */
function BossTimers({ boss }: { boss: BossGuide }) {
  const t = useTimers();
  const mine = t.of(boss.key);
  const [edit, setEdit] = useState<BossTimer | null>(null);
  const [msg, setMsg] = useState('');
  useEffect(() => { setEdit(null); setMsg(''); }, [boss.key]);
  const set = (patch: Partial<BossTimer>) => { setEdit(e => (e ? { ...e, ...patch } : e)); setMsg(''); };
  const num = (v: string) => (v.trim() === '' ? 0 : Number(v));
  const save = async () => {
    if (!edit) return;
    try { await timersApi.save(edit); t.load(); setEdit(null); setMsg('Saved. It shows on the card for this boss.'); } catch (e) { setMsg(String(e)); }
  };
  const remove = async (id: number) => { try { await timersApi.remove(id); t.load(); setEdit(null); setMsg('Deleted.'); } catch (e) { setMsg(String(e)); } };

  if (edit) return <div className="form scroll">
    <label className="field"><span>Name</span><input value={edit.name} maxLength={40} placeholder="Beam, Crystals, Truth" onChange={e => set({ name: e.target.value })} /></label>
    <div className="field-row">
      <label className="field"><span>First comes at</span><input type="number" min={0} max={3600} step={0.5} value={edit.first_s || ''} placeholder="0" onChange={e => set({ first_s: num(e.target.value) })} />
        <small>Seconds after you start the fight timer.</small></label>
      <label className="field"><span>Then every</span><input type="number" min={0} max={3600} step={0.5} value={edit.every_s || ''} placeholder="0" onChange={e => set({ every_s: num(e.target.value) })} />
        <small>Seconds. Leave at 0 if it comes once.</small></label>
      <label className="field"><span>Warn me</span><input type="number" min={0} max={30} step={1} value={edit.warn_s} onChange={e => set({ warn_s: num(e.target.value) })} />
        <small>Seconds before.</small></label>
    </div>
    <div className="form-actions">
      <span className="msg" role="status">{msg}</span>
      {edit.id > 0 && <button className="btn" onClick={() => remove(edit.id)}>Delete</button>}
      <button className="btn" onClick={() => setEdit(null)}>Cancel</button>
      <button className="btn pri" onClick={save} disabled={!edit.name.trim()}>Save timer</button>
    </div>
  </div>;

  return <div className="list scroll"><ul className="rows">
    {mine.map(x => <Row key={x.id} icon="burst" onClick={() => { setEdit(x); setMsg(''); }}
      name={<>{x.name}<span className="line2">{describe(x)}{x.warn_s > 0 ? `, warns ${x.warn_s}s before` : ''}</span></>} />)}
    <Row icon="burst" onClick={() => { setEdit(blankTimer(boss.key)); setMsg(''); }} name={mine.length ? 'New timer' : <>New timer<span className="sub">, for an attack that comes on a schedule</span></>} />
    {msg && <li><div className="r"><span className="nm"><span className="sub" role="status">{msg}</span></span></div></li>}
  </ul>
  <p className="note">The guides give few fixed timings: most attacks come at an HP mark or after a message. Time one fight, then enter what you saw. On the card, start the fight with Ctrl+Shift+S, and press Ctrl+Shift+R when an attack lands to re-sync.</p></div>;
}

function BossNote({ bossKey }: { bossKey: string }) {
  const [note, setNote] = useState('');
  const [saved, setSaved] = useState('');
  const [msg, setMsg] = useState('');
  useEffect(() => { guides.bossNote(bossKey).then(n => { setNote(n); setSaved(n); }).catch(() => {}); setMsg(''); }, [bossKey]);
  const save = () => guides.saveBossNote(bossKey, note).then(() => { setSaved(note); setMsg('Saved'); }).catch(e => setMsg(String(e)));
  return <div className="form scroll">
    <label className="field"><span>Your notes for this boss</span>
      <textarea rows={9} value={note} placeholder="Taunt order, who brings what, anything the guide leaves out." onChange={e => { setNote(e.target.value); setMsg(''); }} /></label>
    <div className="form-actions"><span className="msg" role="status">{msg || (note !== saved ? 'Not saved yet' : '')}</span>
      <button className="btn pri" onClick={save} disabled={note === saved}>Save note</button></div>
  </div>;
}

// ---------------------------------------------------------------- classes

export const classTabs = (c: ClassGuide | null, total: number, g: Guides): [string, number?][] => [
  ['Classes', total],
  ['Setups', c?.setups.length ?? 0],
  ['How to use'],
  ['Bosses', c ? g.bosses.filter(b => b.layout === 'standard' && (bossRating(b, c.key) || classRatingFor(c, b) != null)).length : 0],
  ['Your combos', c ? g.combos.filter(x => x.class_key === c.key).length : 0],
];

export function ClassesPage({ g, cls, setCls, query, view, owned, marked, setMarked, openBoss }: {
  g: Guides; cls: ClassGuide | null; setCls: (k: string) => void; query: string; view: number;
  owned: string[]; marked: string[]; setMarked: (v: string[]) => void; openBoss: (k: string) => void;
}) {
  const [openSetup, setOpenSetup] = useState(0);
  useEffect(() => setOpenSetup(0), [cls?.key]);
  const bossRows = useMemo(() => cls ? g.bosses.filter(b => b.layout === 'standard').map(b => {
    const r = bossRating(b, cls.key), own = classRatingFor(cls, b);
    return { b, role: r?.role ?? (own != null ? 'Classes guide' : ''), stars: r?.stars ?? own ?? -1 };
  }).filter(x => x.stars >= 0).sort((a, b) => b.stars - a.stars) : [], [g.bosses, cls]);

  if (!g.status?.ready) return <GuidesEmpty g={g} />;
  if (!cls) return null;
  const mine = owned.includes(cls.key);
  const synced = mine && !marked.includes(cls.key);
  const list = g.classes.filter(c => matches(query, c.name, c.role));
  const sub = [cls.role, ...cls.tags].filter(Boolean).join(', ');
  const stars = cls.ratings.map(r => `${r.name} ${r.stars}`).join(', ');

  return <>
    <div className="hdr"><Icon name="class" /><div><h2>{cls.name}</h2><p>{[sub, stars].filter(Boolean).join('. ')}</p></div>
      <button className={'btn' + (mine ? ' pri' : '')} aria-pressed={mine} disabled={synced}
        title={synced ? 'In your synced gear' : 'Your owned classes come first on the card'}
        onClick={() => setMarked(mine ? marked.filter(k => k !== cls.key) : [...marked, cls.key])}>{synced ? 'Owned, synced' : mine ? 'Owned' : 'Mark owned'}</button></div>

    {view === 0 && <div className="list scroll"><ul className="rows">
      {list.map(c => <Row key={c.key} icon="class" owned={owned.includes(c.key)} sel={c.key === cls.key} onClick={() => setCls(c.key)}
        name={c.name}><span className="kv">{c.layout === 'text' ? 'Text only' : c.role}</span></Row>)}
      {!list.length && <Row icon="class" name={<span className="sub">No class matches “{query}”.</span>} />}
    </ul></div>}

    {view === 1 && (cls.layout === 'text' ? <ClassText c={cls} /> : <div className="list scroll"><ul className="rows">
      {cls.setups.map((s, i) => <SetupRow key={i} s={s} open={i === openSetup} toggle={() => setOpenSetup(i === openSetup ? -1 : i)} />)}
      {cls.options.length > 0 && <li><div className="r rows-head"><span className="nm">Enhancement choices</span></div></li>}
      {cls.options.flatMap(o => o.picks.map((p, i) => (
        <Row key={o.slot + i} icon={SLOT_ICON[(o.slot === 'Consumable' ? 'Potions' : o.slot) as (typeof GEAR_SLOTS)[number]] ?? 'guide'}
          name={<>{p.name}{p.notes.length > 0 && <span className="line2">{p.notes.join(', ')}</span>}</>}><span className="kv">{o.slot}</span></Row>)))}
    </ul></div>)}

    {view === 2 && (cls.layout === 'text' ? <ClassText c={cls} /> : <div className="prose scroll">
      {cls.blurb && <p className="lede">{cls.blurb}</p>}
      {cls.how_to && <Prose text={cls.how_to} />}
      {cls.tips && <Prose text={cls.tips} />}
      {cls.considerations && <><h4>Considerations</h4><Prose text={cls.considerations} /></>}
      {cls.footnote && <p className="note">{cls.footnote}</p>}
      {!cls.how_to && !cls.tips && <p>The guide has no notes on using this class yet.</p>}
      {cls.skills.length > 0 && <table className="skills"><thead><tr><th>Skill</th><th>Type</th><th>Damage</th><th>Power</th><th>Cooldown</th></tr></thead>
        <tbody>{cls.skills.map(s => <tr key={s.name}><td>{s.name}</td><td>{s.kind}</td><td>{s.damage}</td><td>{s.power}</td><td>{s.cooldown}</td></tr>)}</tbody></table>}
    </div>)}

    {view === 3 && <div className="list scroll"><ul className="rows">
      {bossRows.map(({ b, role, stars }) => <Row key={b.key} icon="boss" onClick={() => openBoss(b.key)}
        name={<>{b.name}{b.sub && <span className="sub">, {b.sub}</span>}</>}><span className="kv">{role}</span>{stars > 0 && <Rating n={stars} />}</Row>)}
      {!bossRows.length && <Row icon="boss" name={<span className="sub">Neither guide rates this class for an ultra boss.</span>} />}
    </ul></div>}

    {view === 4 && <Combos g={g} cls={cls} />}
  </>;
}

const ClassText = ({ c }: { c: ClassGuide }) => <div className="prose scroll"><Prose text={c.text ?? ''} /><Warn list={c.warnings} /></div>;

function SetupRow({ s, open, toggle }: { s: ClassGuide['setups'][number]; open: boolean; toggle: () => void }) {
  const gear = [s.class, s.weapon, s.helm, s.cape, s.potions.join(', ')];
  return <>
    <Row icon="guide" name={s.name.replace(/\*+$/, '')} onClick={toggle} expanded={open} sel={open}>
      {!open && <span className="kv">{[s.weapon, s.helm, s.cape].filter(Boolean).join(', ')}</span>}</Row>
    {open && GEAR_SLOTS.map((slot, i) => gear[i] && (
      <Row key={slot} indent icon={SLOT_ICON[slot]} name={<>{gear[i]}{s.notes[i] && <span className="line2">{s.notes[i]}</span>}</>}><span className="kv">{slot}</span></Row>))}
  </>;
}

// ---------------------------------------------------------------- your combos

const blank = (classKey: string): Omit<UserCombo, 'updated'> => ({ id: 0, class_key: classKey, boss_key: null, name: '', keys: '', repeat: false, note: '' });

function Combos({ g, cls }: { g: Guides; cls: ClassGuide }) {
  const mine = g.combos.filter(c => c.class_key === cls.key);
  const [edit, setEdit] = useState<Omit<UserCombo, 'updated'> | null>(null);
  const [msg, setMsg] = useState('');
  useEffect(() => { setEdit(null); setMsg(''); }, [cls.key]);
  const preview = edit ? parseCombo(edit.keys) : [];
  const set = (patch: Partial<UserCombo>) => { setEdit(e => (e ? { ...e, ...patch } : e)); setMsg(''); };
  const save = async () => {
    if (!edit) return;
    try { await guides.saveCombo(edit); g.loadCombos(); setEdit(null); setMsg('Saved. It shows in the card’s strategy list.'); } catch (e) { setMsg(String(e)); }
  };
  const remove = async (id: number) => { try { await guides.deleteCombo(id); g.loadCombos(); setEdit(null); setMsg('Deleted.'); } catch (e) { setMsg(String(e)); } };

  if (edit) return <div className="form scroll">
    <label className="field"><span>Name</span><input value={edit.name} maxLength={60} placeholder="Opener, Burst phase, From Reddit" onChange={e => set({ name: e.target.value })} /></label>
    <label className="field"><span>Skill keys, in order</span><input value={edit.keys} maxLength={120} placeholder="2 3 (4 3 5) 3" onChange={e => set({ keys: e.target.value })} />
      <small>Spaces between steps. Put a step you only take sometimes in brackets.</small></label>
    {preview.length > 0 && <ComboSlots combo={preview} repeat={edit.repeat} />}
    <div className="field row"><span>Repeats</span><button className="toggle" role="switch" aria-checked={edit.repeat} aria-label="Repeats" onClick={() => set({ repeat: !edit.repeat })} /></div>
    <label className="field"><span>Boss</span><select value={edit.boss_key ?? ''} onChange={e => set({ boss_key: e.target.value || null })}>
      <option value="">Any boss</option>
      {g.bosses.filter(b => b.layout === 'standard').map(b => <option key={b.key} value={b.key}>{b.name}{b.sub ? `, ${b.sub}` : ''}</option>)}
    </select></label>
    <label className="field"><span>Note</span><textarea rows={3} value={edit.note} placeholder="When to use it, where it came from." onChange={e => set({ note: e.target.value })} /></label>
    <div className="form-actions">
      <span className="msg" role="status">{msg}</span>
      {edit.id > 0 && <button className="btn" onClick={() => remove(edit.id)}>Delete</button>}
      <button className="btn" onClick={() => setEdit(null)}>Cancel</button>
      <button className="btn pri" onClick={save} disabled={!edit.name.trim()}>Save combo</button>
    </div>
  </div>;

  return <div className="list scroll"><ul className="rows">
    {mine.map(c => <Row key={c.id} icon="builds" onClick={() => setEdit(c)}
      name={<>{c.name}<span className="sub">, {c.keys || 'no keys'}{c.repeat ? ', repeats' : ''}</span></>}>
      <span className="kv">{c.boss_key ? g.bosses.find(b => b.key === c.boss_key)?.name ?? 'One boss' : 'Any boss'}</span></Row>)}
    <Row icon="builds" onClick={() => { setEdit(blank(cls.key)); setMsg(''); }} name={mine.length ? 'New combo' : <>New combo<span className="sub">, your own or one from Reddit, kept when the guides update</span></>} />
    {msg && <li><div className="r"><span className="nm"><span className="sub" role="status">{msg}</span></span></div></li>}
  </ul></div>;
}
