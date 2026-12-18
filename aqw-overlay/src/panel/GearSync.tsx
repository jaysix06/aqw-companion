import { useRef, useState } from 'react';
import { count } from '../lib/data';
import { gearApi, syncedAt, type Gear } from '../lib/gear';
import { copyText, Icon, iconFor, Row } from '../lib/ui';

const INVENTORY = 'https://account.aq.com/AQW/Inventory';

/** Settings, Gear sync: send your inventory from the browser extension or a file, and see what came across. */
export function SyncSetup({ gear }: { gear: Gear }) {
  const s = gear.status;
  const file = useRef<HTMLInputElement>(null);
  const [msg, setMsg] = useState<{ text: string; bad?: boolean } | null>(null);
  const [folder, setFolder] = useState<string | null>(null);
  const [forget, setForget] = useState(false);
  const [list, setList] = useState(false);
  if (!s) return null;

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
        {s.synced && <button className="btn" aria-pressed={list} onClick={() => setList(l => !l)}>{list ? 'Hide your items' : 'Show your items'}</button>}
        {s.synced && <button className="btn" onClick={async () => { if (!forget) { setForget(true); return; } await gearApi.clear(); setForget(false); gear.load(); }}
          onBlur={() => setForget(false)}>{forget ? 'Click again to forget' : 'Forget synced gear'}</button>}
      </div>
      {s.reported_total != null && <p className="note warn">The page said it has {count(s.reported_total)} items but only {count(s.total)} came across. Click Sync in the extension again. If items are still missing, set the list to 100 per page, click through every page, then Sync.</p>}
      {msg && <p className={'note' + (msg.bad ? ' err' : '')} role="status">{msg.text}</p>}
      {list && <GearList gear={gear} />}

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
        <Row icon="wiki" name={<>Wiki links from the game<span className="line2">When the game opens an AQW Wiki page, the extension can show it on the Search page here and close that tab. It's off until you tick it in the extension's popup. The game opens links in your default browser, so that's the one that needs the extension.</span></>} />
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

/** Your synced items, with their own filter box. */
function GearList({ gear }: { gear: Gear }) {
  const [query, setQuery] = useState('');
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const list = gear.items.filter(i => words.every(w => i.name.toLowerCase().includes(w) || i.kind.toLowerCase().includes(w)));
  const shown = list.slice(0, 400);
  return <><h3 className="sec">Your items</h3>
    <label className="search small"><input placeholder="Filter by name or type, like helm" aria-label="Filter your items" value={query} onChange={e => setQuery(e.target.value)} /></label>
    {!list.length ? <p className="note">Nothing matches "{query}".</p> : <ul className="rows">
    {shown.map((i, n) => <Row key={n} icon={iconFor(i.kind)} owned name={<>{i.name}<span className="line2">{[i.kind, i.bank && 'in the bank', i.ac && 'AC', i.member && 'member'].filter(Boolean).join(', ')}</span></>}>
      {!/class/i.test(i.kind) && i.count > 1 && <span className="kv">x<b>{count(i.count)}</b></span>}</Row>)}
    {list.length > shown.length && <li className="rows-head"><div className="r"><span className="nm"><span className="line2">{count(list.length - shown.length)} more. Search to narrow the list.</span></span></div></li>}
  </ul>}</>;
}
