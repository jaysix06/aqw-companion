// Sends AQW Wiki pages the game opens to the AQW Companion app instead, and closes the tab.
// Only pages handed to the browser from outside it (the game's links) count: wiki pages you
// open yourself by typing, a bookmark or a link are left alone. Chrome marks the first kind
// "start_page" (older versions: "auto_toplevel").
const FROM_OUTSIDE = new Set(['start_page', 'auto_toplevel']);
const APP = 'http://127.0.0.1:47821';

chrome.webNavigation.onCommitted.addListener(async ({ tabId, frameId, url, transitionType }) => {
  if (frameId !== 0 || !FROM_OUTSIDE.has(transitionType)) return;
  const { code, wikiLinks = true } = await chrome.storage.local.get(['code', 'wikiLinks']);
  if (!wikiLinks || !code) return;
  try {
    const r = await fetch(APP + '/wiki', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-AQWC-Code': code }, body: JSON.stringify({ url }) });
    const j = await r.json();
    // The app shows it: close the tab. Otherwise (app closed, no wiki data) the page stays.
    if (j.ok) await chrome.tabs.remove(tabId);
  } catch { /* the app isn't running */ }
}, { url: [{ hostEquals: 'aqwwiki.wikidot.com' }, { hostEquals: 'www.aqwwiki.wikidot.com' }] });
