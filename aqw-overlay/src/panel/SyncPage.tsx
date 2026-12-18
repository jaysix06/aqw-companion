import { useRef, useState, type ReactNode } from 'react';
import { count } from '../lib/data';
import { gearApi, syncedAt, type Gear } from '../lib/gear';
import { copyText, Icon, ItemIcon } from '../lib/ui';

const INVENTORY = 'https://account.aq.com/AQW/Inventory';

const Row = ({ icon, name, children, owned }: { icon: string; name: ReactNode; children?: ReactNode; owned?: boolean }) =>
  <li><div className="r"><ItemIcon name={icon} owned={owned} /><span className="nm">{name}</span>{children}</div></li>;

/** Our icon for an inventory type ("Sword", "Helm", "Class"...). */
export const kindIcon = (k: string) => /helm/i.test(k) ? 'helm' : /cape/i.test(k) ? 'cape' : /class|armor/i.test(k) ? 'class'
  : /sword|axe|dagger|staff|wand|mace|polearm|bow|gun|gauntlet|whip|scythe/i.test(k) ? 'weapon' : 'bag';

export const syncTabs = (gear: Gear): [string, number?][] => [['Sync'], ['Your gear', gear.status?.total ?? 0]];

export function SyncPage({ gear, view, query }: { gear: Gear; view: number; query: string }) {
  const s = gear.status;
  if (!s) return null;
  if (view === 1) return <GearList gear={gear} query={query} />;
  return <Setup gear={gear} />;
}

function Setup({ gear }: { gear: Gear }) {
  const s = gear.status!;
  const file = useRef<HTMLInputElement>(null);
  const [msg, setMsg] = useState<{ text: string; bad?: boolean } | null>(null);
  const [folder, setFolder] = useState<string | null>(null);
  const [forget, setForget] = useState(false);

  const importFile = async (f: File | undefined) => {
    if (!f) return;
    setMsg(null);
    if (f.size > 16 << 20) { setMsg({ text: 'That file is over 16 MB, too big for an inventory list.', bad: true }); return; }
    try {
      const st = await gearApi.import(await f.text(), f.name);
      setMsg({ text: `Imported ${count(st.total)} items from ${f.name}.` });
      gear.load();
    } catch (e) { setMsg({ text: String(e), bad: true }); }
    if (file.current) file.current.value = '';
  };
  const getExtension = async () => {
    try { setFolder(await gearApi.extensionFolder()); } catch (e) { setMsg({ text: String(e), bad: true }); }
  };

  return (
    <div className="article scroll">
      <div className="hdr"><Icon name="sync" /><div>
        <h2>{s.synced ? `Synced ${syncedAt(s.synced)}` : 'No gear synced yet'}</h2>
        <p>{s.synced
          ? <>{count(s.total)} items, {count(s.bank)} in the bank, from {s.source?.replace(/^File: /, '') ?? 'the Account Manager'}</>
          : 'Sync once and your classes and items show as owned everywhere in the app.'}</p></div>
        {s.synced && <button className="btn" onClick={async () => { if (!forget) { setForget(true); return; } await gearApi.clear(); setForget(false); gear.load(); }}
          onBlur={() => setForget(false)}>{forget ? 'Click again to forget' : 'Forget synced gear'}</button>}
      </div>
      {s.reported_total != null && <p className="note warn">The page said it has {count(s.reported_total)} items but only {count(s.total)} came across. Click Sync in the extension again. If items are still missing, set the list to 100 per page, click through every page, then Sync.</p>}
      {msg && <p className={'note' + (msg.bad ? ' err' : '')} role="status">{msg.text}</p>}

      <h3 className="sec">With the browser extension</h3>
      <ul className="rows">
        <Row icon="sync" name={<>Get the extension<span className="line2">{folder
          ? <>Saved to {folder}. In Chrome or Edge, open the extensions page, turn on Developer mode, click Load unpacked and pick that folder. Already loaded? Click reload on AQW Companion Sync there.</>
          : 'For Chrome or Edge. Saves it to Documents\\AQW Companion\\extension and opens the folder. Get it again after an app update.'}</span></>}>
          <button className="btn" onClick={getExtension}>{folder ? 'Show again' : 'Get extension'}</button></Row>
        <Row icon="cog" name={<>Pairing code<span className="line2">Paste it into the extension once. It only lets the extension talk to this app.</span></>}>
          <span className="code">{s.code}</span>
          <button className="btn" onClick={e => copyText(e.currentTarget, s.code)}>Copy</button>
          <button className="btn" title="Make a new code; the extension will need the new one" onClick={async () => { await gearApi.newCode(); gear.load(); }}>New</button></Row>
        <Row icon="guide" name={<>Then sync<span className="line2">Open your Inventory page, sign in there yourself, wait for your items to show, then click Sync in the extension.</span></>}>
          <button className="btn" onClick={e => copyText(e.currentTarget, INVENTORY)}>Copy page link</button></Row>
        <Row icon="wiki" name={<>Wiki links from the game<span className="line2">When the game opens an AQW Wiki page, the extension shows it on the Wiki page here and closes the tab. The game opens links in your default browser, so that's the one that needs the extension. Turn it off in the extension's popup.</span></>} />
        <Row icon={s.receiver ? 'doom' : 'burst'} name={<>{s.receiver ? "The extension can't reach the app" : 'Ready for the extension'}
          <span className="line2">{s.receiver ?? `Listening on this PC only, at 127.0.0.1:${s.port}. Your inventory is sent only when you click Sync.`}</span></>} />
      </ul>

      <h3 className="sec">From a file</h3>
      <ul className="rows">
        <Row icon="bag" name={<>Import a saved list<span className="line2">A JSON file saved by the extension, or your inventory list saved from the Account Manager.</span></>}>
          <input ref={file} type="file" accept=".json,application/json" hidden onChange={e => importFile(e.target.files?.[0])} />
          <button className="btn" onClick={() => file.current?.click()}>Choose file</button></Row>
      </ul>
      <p className="note">Your login never passes through this app. A sync replaces the last one; your farming list and notes stay as they are.</p>
    </div>
  );
}

function GearList({ gear, query }: { gear: Gear; query: string }) {
  if (!gear.synced) return <div className="empty"><div><Icon name="sync" className="big icon" /><h3>No gear synced yet</h3>
    <p>Use the Sync tab to send your inventory and bank from the Account Manager, or import a saved list.</p></div></div>;
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const list = gear.items.filter(i => words.every(w => i.name.toLowerCase().includes(w) || i.kind.toLowerCase().includes(w)));
  if (!list.length) return <div className="empty"><div><h3>Nothing matches "{query}"</h3><p>Search by item name or type, like "helm".</p></div></div>;
  const shown = list.slice(0, 400);
  return <div className="list scroll"><ul className="rows">
    {shown.map((i, n) => <Row key={n} icon={kindIcon(i.kind)} owned name={<>{i.name}<span className="line2">{[i.kind, i.bank && 'in the bank', i.ac && 'AC', i.member && 'member'].filter(Boolean).join(', ')}</span></>}>
      {!/class/i.test(i.kind) && i.count > 1 && <span className="kv">x<b>{count(i.count)}</b></span>}</Row>)}
    {list.length > shown.length && <li className="rows-head"><div className="r"><span className="nm"><span className="line2">{count(list.length - shown.length)} more. Search to narrow the list.</span></span></div></li>}
  </ul></div>;
}
