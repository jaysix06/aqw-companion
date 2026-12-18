import { useEffect, useSyncExternalStore, type MouseEvent as ReactMouseEvent, type ReactNode } from 'react';
import { setShared } from './host';

export const Icon = ({ name, className = 'icon' }: { name: string; className?: string }) =>
  <img className={className} src={`/icons/${name}.svg`} alt="" draggable={false} />;

export const ItemIcon = ({ name, owned }: { name: string; owned?: boolean }) =>
  <span className="ic"><Icon name={name} />{owned && <Icon name="star" className="badge icon" />}</span>;

const WEAPON = /sword|axe|dagger|knife|staff|wand|mace|hammer|polearm|spear|bow|gun|rifle|pistol|gauntlet|claw|whip|scythe|weapon/i;
/** Our icon for an item's category or inventory type ("Sword", "helms", "Class"...). */
export const iconFor = (c?: string | null) => !c ? 'bag' : /helm|hood/i.test(c) ? 'helm' : /cape/i.test(c) ? 'cape'
  : /class|armor/i.test(c) ? 'class' : WEAPON.test(c) ? 'weapon' : 'bag';

/**
 * One list row: an icon, a name and whatever sits on the right. `onClick` makes the whole
 * row a button; `open` makes only the name a link, so buttons can sit beside it.
 */
export function Row({ icon, owned, name, children, onClick, open, sel, expanded, indent, depth = 0 }: {
  icon: string; owned?: boolean; name: ReactNode; children?: ReactNode; onClick?: () => void; open?: () => void;
  sel?: boolean; expanded?: boolean; indent?: boolean; depth?: number;
}) {
  const cls = [sel && 'sel', (indent || depth > 0) && 'in'].filter(Boolean).join(' ') || undefined;
  const pad = depth > 1 ? { paddingLeft: 10 + depth * 24 } : undefined;
  const inner = <><ItemIcon name={icon} owned={owned} />
    {open ? <button className="nm link" onClick={open}>{name}</button> : <span className="nm">{name}</span>}{children}</>;
  return <li className={cls} onContextMenu={copyName}>{onClick
    ? <button className="r" onClick={onClick} aria-expanded={expanded} style={pad}>{inner}</button>
    : <div className="r" style={pad}>{inner}</div>}</li>;
}

/** Right-click a row: copy its name (the first line, without the grey detail). */
function copyName(e: ReactMouseEvent<HTMLElement>) {
  const nm = e.currentTarget.querySelector('.nm');
  const text = nm?.firstChild?.nodeType === Node.TEXT_NODE ? nm.firstChild.textContent?.trim() : nm?.firstElementChild ? '' : nm?.textContent?.trim();
  if (!text) return;
  e.preventDefault();
  navigator.clipboard.writeText(text).then(() => showToast(`Copied ${text}`)).catch(() => {});
}

/** A number in a pixel circle badge, centred on its cap height (styles.css .lockn). */
export const Count = ({ n, gold, title }: { n: number; gold?: boolean; title?: string }) =>
  <span className={'lockn' + (gold ? ' gold' : '')} title={title}><b>{n}</b></span>;

/** Rating shown like the game's level column: a number plus one star, blue for 5. */
export const Rating = ({ n }: { n: number }) =>
  <span className="stars" aria-label={`Rated ${n} of 5`}><b className={n === 5 ? 'blue' : ''}>{n}</b><Icon name="star" /></span>;

export const Chevron = () =>
  <svg className="chev icon" viewBox="0 0 16 16" aria-hidden="true"><path d="M2 5l6 6 6-6z" fill="#C9C9C9" /></svg>;

/** The close button's pixel icon: a white X on a red disc with a gold rim. */
export const CloseX = () => <Icon name="close" className="icon" />;

/** The gold pixel corners with the red gems (public/pixel, made by tools/make-pixel.cjs). */
export const Vines = () => (
  <>
    {(['tl', 'tr', 'bl', 'br'] as const).map(c => <img key={c} className={'corner ' + c} src={`/pixel/corner-${c}.svg`} alt="" draggable={false} />)}
  </>
);

/** Plain dark dropdown list, closes on outside click or Escape. */
export function Pop({ open, onClose, top, children, label }: { open: boolean; onClose: () => void; top?: number; children: ReactNode; label: string }) {
  useEffect(() => {
    if (!open) return;
    const click = () => onClose();
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    const t = setTimeout(() => document.addEventListener('click', click));
    document.addEventListener('keydown', key);
    return () => { clearTimeout(t); document.removeEventListener('click', click); document.removeEventListener('keydown', key); };
  }, [open, onClose]);
  if (!open) return null;
  return <div className="pop" style={top != null ? { top } : undefined} onClick={e => e.stopPropagation()}>
    <ul className="rows scroll" role="listbox" aria-label={label}>{children}</ul>
  </div>;
}

/** Something is on its way: three gold pixels stepping in turn, and what's being fetched. */
export function Loading({ text, className }: { text: string; className?: string }) {
  return <p className={'loading' + (className ? ' ' + className : '')} role="status"><span className="px" aria-hidden="true"><i /><i /><i /></span>{text}</p>;
}

/** Copy text to the clipboard and briefly show "Copied" on the button. */
export function copyText(btn: HTMLButtonElement, text: string) {
  navigator.clipboard?.writeText(text).catch(() => {});
  // A /join copied from the app tells the card which room you're heading to (see Card).
  if (/^\/join\s+\S/i.test(text)) setShared('lastJoin', { join: text, at: Date.now() });
  const was = btn.textContent; btn.textContent = 'Copied';
  setTimeout(() => { btn.textContent = was; }, 1200);
}

/** "[3]" or "[5-4]" in guide text, drawn as skill keys. */
function withKeys(line: string): ReactNode[] {
  const out: ReactNode[] = [];
  let last = 0, n = 0;
  for (const m of line.matchAll(/\[([1-6](?:\s*[-–>,/]\s*[1-6])*)\]/g)) {
    out.push(line.slice(last, m.index));
    for (const part of m[1].split(/([1-6])/).filter(Boolean)) {
      out.push(/[1-6]/.test(part) ? <kbd className="kc" key={n++}>{part}</kbd> : part.trim());
    }
    last = m.index! + m[0].length;
  }
  out.push(line.slice(last));
  return out;
}

/** An all-caps line in guide text, read as a small heading. */
export const isHeading = (l: string) => l.length < 40 && /[A-Z]{2}/.test(l) && l === l.toUpperCase() && /^[A-Z0-9 '&()/+.-]+:?$/.test(l);

/** Guide text as written: blank lines split paragraphs, "- " lines are lists, an
 *  all-caps line is a small heading, and skill numbers in brackets are keys. */
export function Prose({ text }: { text: string }) {
  const blocks: ReactNode[] = [];
  text.split(/\n\s*\n/).forEach((block, b) => {
    let list: string[] = [], para: string[] = [];
    const flush = () => {
      if (para.length) blocks.push(<p key={`${b}p${blocks.length}`}>{para.flatMap((l, i) => [...(i ? [<br key={'br' + i} />] : []), ...withKeys(l)])}</p>);
      if (list.length) blocks.push(<ul key={`${b}u${blocks.length}`}>{list.map((l, i) => <li key={i}>{withKeys(l)}</li>)}</ul>);
      para = []; list = [];
    };
    for (const raw of block.split('\n')) {
      const l = raw.trim();
      if (!l) continue;
      if (isHeading(l)) { flush(); blocks.push(<h4 key={`${b}h${blocks.length}`}>{l.replace(/:$/, '')}</h4>); continue; }
      const item = l.match(/^[-•]\s*(.*)$/);
      if (item) { if (para.length) flush(); list.push(item[1]); }
      else { if (list.length) flush(); para.push(l); }
    }
    flush();
  });
  return <div className="guide-text">{blocks}</div>;
}

/** Skill keys as slots; a group of several keys is a step you only take sometimes. */
export function ComboSlots({ combo, repeat, title, onMouseDown }: { combo: number[][]; repeat?: boolean; title?: string; onMouseDown?: (e: ReactMouseEvent) => void }) {
  const label = 'Skill combo: ' + combo.map(g => (g.length > 1 ? `optionally ${g.join(' ')}` : g[0])).join(', then ') + (repeat ? ', repeat' : '');
  return (
    <div className="combo" role="img" aria-label={label} title={title} onMouseDown={onMouseDown}>
      {combo.map((g, i) => g.length > 1
        ? <div className="opt" key={i}><div className="grp">{g.map((n, j) => <div className="slot" key={j}>{n}</div>)}</div><span className="lab">optional</span></div>
        : <div className="slot" key={i}>{g[0]}</div>)}
      {repeat && <svg className="rep icon" viewBox="0 0 24 24" aria-hidden="true">
        <path d="M12 4a8 8 0 1 1-7.4 5" fill="none" stroke="#1a1a1a" strokeWidth="5" strokeLinecap="round" />
        <path d="M12 4a8 8 0 1 1-7.4 5" fill="none" stroke="#E8B53A" strokeWidth="2.6" strokeLinecap="round" />
        <path d="M1 11.5h8L5 5z" fill="#E8B53A" stroke="#1a1a1a" strokeWidth="1.2" strokeLinejoin="round" />
      </svg>}
    </div>
  );
}

// ---------------------------------------------------------------- the panel's toast

/** A short message at the bottom of the panel, with Undo when something was just deleted. */
interface ToastMsg { text: string; undo?: () => void; label: string }
let toast: ToastMsg | null = null;
let toastTimer = 0;
const toastSubs = new Set<() => void>();
const setToast = (t: ToastMsg | null) => { toast = t; toastSubs.forEach(f => f()); };

/** Show a message; with `undo`, a button (Undo, unless `label` says otherwise) for a few seconds. */
export function showToast(text: string, undo?: () => void, label = 'Undo') {
  clearTimeout(toastTimer);
  setToast({ text, undo, label });
  toastTimer = window.setTimeout(() => setToast(null), undo ? 7000 : 2500);
}

export function Toast() {
  const t = useSyncExternalStore(f => { toastSubs.add(f); return () => { toastSubs.delete(f); }; }, () => toast);
  if (!t) return null;
  return <div className="toast" role="status"><span>{t.text}</span>
    {t.undo && <button className="btn" onClick={() => { clearTimeout(toastTimer); setToast(null); t.undo!(); }}>{t.label}</button>}</div>;
}
