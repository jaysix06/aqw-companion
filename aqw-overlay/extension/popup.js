const APP = 'http://127.0.0.1:47821';
const INVENTORY = 'https://account.aq.com/AQW/Inventory';
const $ = id => document.getElementById(id);
// The browser rereads files from disk each time the popup opens, but runs the page scripts and the
// manifest from when the extension was last reloaded. A different version on disk means it wasn't.
const LOADED = chrome.runtime.getManifest().version;
const NOT_RELOADED = 'The extension was updated but your browser is still running the old one. Open chrome://extensions, click reload on AQW Companion Sync, then press F5 on your Inventory page.';
const say = (text, kind = '') => { $('msg').textContent = text; $('msg').className = kind; };

async function ping(code) {
  try {
    const r = await fetch(APP + '/ping', { headers: { 'X-AQWC-Code': code } });
    const j = await r.json();
    say(j.ok ? 'Connected to the app.' : j.message, j.ok ? 'ok' : 'bad');
  } catch { say("Can't reach the app. Start AQW Companion, then try again.", 'bad'); }
}

/** What your Account Manager tabs have loaded, from any window (some browsers open this popup in its own window). */
async function captured(all = false) {
  const tabs = await chrome.tabs.query({ url: 'https://account.aq.com/*' });
  if (!tabs.length) throw Error('Open your Inventory page on account.aq.com first. Click "Open Inventory page" and sign in there.');
  // The tab you're looking at first, then the most recently used.
  tabs.sort((x, y) => Number(y.active) - Number(x.active) || (y.lastAccessed ?? 0) - (x.lastAccessed ?? 0));
  let reached = false;
  for (const t of tabs) {
    try {
      const res = await chrome.tabs.sendMessage(t.id, { type: 'aqwc-get', all });
      reached = true;
      if (res && res.version !== LOADED) throw Error('stale');
      if (res && res.pages.length) return res;
    } catch (e) {
      if (e.message === 'stale') throw Error('Press F5 on your Inventory page so it uses the updated extension, wait for your items to show, then click Sync.');
      /* the extension isn't in that tab yet */
    }
  }
  throw Error(reached
    ? "Your Inventory page hasn't loaded its list yet. Go to Inventory, wait for your items to show, then click Sync."
    : 'Reload your Inventory page (press F5) so the extension can see it, wait for your items to show, then click Sync.');
}

$('sync').onclick = async () => {
  const code = $('code').value.trim();
  if (!code) { say("Paste the pairing code from the app's Sync page.", 'bad'); $('code').focus(); return; }
  await chrome.storage.local.set({ code });
  $('sync').disabled = true; say('Getting every page of your inventory…');
  try {
    const { pages, note, detail } = await captured(true);
    say('Sending to the app…');
    let r;
    try {
      r = await fetch(APP + '/sync', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-AQWC-Code': code }, body: JSON.stringify({ pages }) });
    } catch { throw Error("Can't reach the app. Start AQW Companion, then click Sync again."); }
    const j = await r.json();
    if (!j.ok || !j.missing) { say(j.message, j.ok ? 'ok' : 'bad'); }
    else {
      const why = note === 'unknown-paging' ? "It couldn't tell how this page asks for more items"
        : note === 'stopped' ? 'Fetching the other pages stopped'
        : note === 'complete' ? "It couldn't find how many items the list has" : 'The other pages came back empty';
      say(j.message + ' ' + why + (detail ? ' (' + detail + ')' : '') + '. To get it fixed, click "Save list as a file". Until then, set the list to 100 per page, click through every page, and Sync again.', 'bad');
    }
  } catch (e) { say(e.message, 'bad'); }
  $('sync').disabled = false;
};

$('open').onclick = () => chrome.tabs.create({ url: INVENTORY });

$('raw').onclick = async e => {
  e.preventDefault();
  try {
    const { pages, note, detail, request } = await captured(true);
    const url = URL.createObjectURL(new Blob([JSON.stringify({ saved: new Date().toISOString(), extension: chrome.runtime.getManifest().version, note, detail, request, pages })], { type: 'application/json' }));
    const a = Object.assign(document.createElement('a'), { href: url, download: 'aqw-inventory.json' });
    a.click(); setTimeout(() => URL.revokeObjectURL(url), 5000);
    say('Saved as aqw-inventory.json in your Downloads folder.', 'ok');
  } catch (err) { say(err.message, 'bad'); }
};

// The pairing code is kept as you type it, so wiki links work before your first Sync.
$('code').oninput = () => { const code = $('code').value.trim(); if (code) chrome.storage.local.set({ code }); };
$('wiki').onchange = () => chrome.storage.local.set({ wikiLinks: $('wiki').checked });
chrome.storage.local.get('wikiLinks').then(({ wikiLinks = false }) => { $('wiki').checked = wikiLinks; });

fetch(chrome.runtime.getURL('manifest.json')).then(r => r.json()).catch(() => ({ version: LOADED })).then(({ version }) => {
  if (version !== LOADED) { say(NOT_RELOADED, 'bad'); $('sync').disabled = true; $('raw').disabled = true; return; }
  chrome.storage.local.get('code').then(({ code }) => { if (code) { $('code').value = code; ping(code); } });
});
