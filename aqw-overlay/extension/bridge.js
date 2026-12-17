// Holds what capture.js copied, until you click Sync in the extension's popup.
const VERSION = chrome.runtime.getManifest().version;
const captured = [];
let restDone = null;
window.addEventListener('message', e => {
  const d = e.data;
  if (e.source !== window || e.origin !== location.origin || !d) return;
  if (d.aqwcRestDone === true && restDone) { restDone(d); return; }
  if (d.aqwcInventory !== true || typeof d.url !== 'string' || typeof d.body !== 'string') return;
  if (captured.some(c => c.url === d.url && c.body === d.body)) return;
  captured.push({ url: d.url, body: d.body });
  if (captured.length > 150) captured.shift();
});

chrome.runtime.onMessage.addListener((msg, _sender, reply) => {
  if (!msg || msg.type !== 'aqwc-get') return;
  // Without "all", or before the page has loaded its list, just hand over what we have.
  if (!msg.all || !captured.length) { reply({ pages: captured, note: '', version: VERSION }); return; }
  // Otherwise ask the page for any pages it hasn't loaded, then hand over everything.
  const timer = setTimeout(() => { restDone = null; reply({ pages: captured, note: 'stopped', detail: 'it took too long', version: VERSION }); }, 180000);
  restDone = d => { clearTimeout(timer); restDone = null; reply({ pages: captured, note: d.note, detail: d.detail, request: d.request, version: VERSION }); };
  window.postMessage({ aqwcGetRest: true }, location.origin);
  return true; // reply comes later
});
