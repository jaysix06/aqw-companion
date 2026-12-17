// Runs in Account Manager pages. When a page itself loads your inventory list (its InventoryData
// request), this keeps a copy for the Sync button. It runs on every account.aq.com page because
// the Inventory list can load without the address changing.
//
// When you click Sync and the list comes one page at a time, it asks for the other pages the
// same way the grid does (same address, same headers), one by one with a short pause. It never
// does that on its own, and nothing leaves the page except to the extension.
(() => {
  const wanted = u => {
    try { const x = new URL(u, location.href); return x.origin === location.origin && /InventoryData/i.test(x.pathname); } catch { return false; }
  };
  const keep = (url, body) => {
    if (typeof body === 'string' && body.length < 16e6) window.postMessage({ aqwcInventory: true, url: new URL(url, location.href).href, body }, location.origin);
  };
  const bodyText = b => {
    if (b == null) return null;
    if (typeof b === 'string') return b;
    if (b instanceof URLSearchParams) return b.toString();
    if (b instanceof FormData) return new URLSearchParams([...b].filter(([, v]) => typeof v === 'string')).toString();
    return null;
  };

  /** The grid's last inventory request and its answer: { method, url, headers, body, response }. */
  let last = null;

  const XHR = XMLHttpRequest.prototype;
  const open = XHR.open, send = XHR.send, setHeader = XHR.setRequestHeader;
  XHR.open = function (method, url, ...rest) {
    this.__aqwc = wanted(String(url)) ? { method: String(method || 'GET').toUpperCase(), url: new URL(String(url), location.href).href, headers: {}, body: null } : null;
    return open.call(this, method, url, ...rest);
  };
  XHR.setRequestHeader = function (k, v) {
    if (this.__aqwc) this.__aqwc.headers[k] = v;
    return setHeader.call(this, k, v);
  };
  XHR.send = function (body) {
    const req = this.__aqwc;
    if (req) {
      req.body = bodyText(body);
      this.addEventListener('load', () => {
        try {
          const text = this.responseType === '' || this.responseType === 'text' ? this.responseText : JSON.stringify(this.response);
          if (this.status < 400) { last = { ...req, response: text }; keep(req.url, text); }
        } catch { /* ignore */ }
      });
    }
    return send.call(this, body);
  };

  const fetch0 = window.fetch;
  window.fetch = function (input, init) {
    const p = fetch0.call(this, input, init);
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input?.url;
    if (url && wanted(url)) {
      const headers = {};
      try { new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined)).forEach((v, k) => { headers[k] = v; }); } catch { /* ignore */ }
      const req = { method: String(init?.method ?? (input instanceof Request ? input.method : 'GET')).toUpperCase(), url: new URL(url, location.href).href, headers, body: bodyText(init?.body) };
      p.then(r => (r.ok ? r.clone().text() : null)).then(t => { if (t != null) { last = { ...req, response: t }; keep(url, t); } }).catch(() => {});
    }
    return p;
  };

  // ---- the rest of a paged list ----

  /** How many rows an answer holds and how many the list has in all. */
  const rowsTotal = text => {
    let j;
    try { j = JSON.parse(text); if (typeof j === 'string') j = JSON.parse(j); } catch { return null; }
    if (j && typeof j.d === 'string') { try { j = JSON.parse(j.d); } catch { /* keep j */ } }
    if (Array.isArray(j)) return { n: j.length, total: null };
    if (!j || typeof j !== 'object') return null;
    const arr = ['rows', 'data', 'aaData', 'items', 'Items', 'Data', 'records'].map(k => j[k]).find(Array.isArray) ?? Object.values(j).find(Array.isArray);
    const n = arr ? arr.length : 0;
    // Any number named like a total (total, recordsTotal, TotalCount, intTotal...), here or one level down.
    const nums = [];
    const look = (o, depth) => {
      for (const [k, v] of Object.entries(o)) {
        if (v && typeof v === 'object' && !Array.isArray(v) && depth < 1) look(v, depth + 1);
        else if (/total|count|records|filtered/i.test(k) && v !== '' && Number.isFinite(Number(v))) nums.push({ k, v: Number(v) });
      }
    };
    look(j, 0);
    const filtered = nums.find(x => /filtered/i.test(x.k) && x.v > n);
    const total = filtered ?? nums.filter(x => x.v > n).sort((a, b) => b.v - a.v)[0];
    return { n, total: total ? total.v : null, totalKey: total ? total.k : null, keys: Object.keys(j) };
  };

  /** Read and change the request's paging values, wherever the grid put them. */
  const params = req => {
    const url = new URL(req.url);
    const type = Object.entries(req.headers).find(([k]) => k.toLowerCase() === 'content-type')?.[1] ?? '';
    let form = null, json = null;
    if (req.body) {
      if (/json/i.test(type) || /^\s*\{/.test(req.body)) { try { json = JSON.parse(req.body); } catch { /* not JSON */ } }
      else form = new URLSearchParams(req.body);
    }
    const names = () => [...url.searchParams.keys(), ...(form ? [...form.keys()] : []), ...(json && typeof json === 'object' ? Object.keys(json) : [])];
    const find = name => {
      for (const s of [url.searchParams, form]) if (s) for (const k of s.keys()) if (k.toLowerCase() === name.toLowerCase()) return { s, k };
      if (json && typeof json === 'object') for (const k of Object.keys(json)) if (k.toLowerCase() === name.toLowerCase()) return { s: json, k };
      return null;
    };
    const get = f => Number(f.s instanceof URLSearchParams ? f.s.get(f.k) : f.s[f.k]);
    const set = (f, v) => { if (f.s instanceof URLSearchParams) f.s.set(f.k, String(v)); else f.s[f.k] = typeof f.s[f.k] === 'string' ? String(v) : v; };
    const build = () => ({ url: url.href, body: form ? form.toString() : json ? JSON.stringify(json) : req.body });
    return { find, get, set, build, names };
  };

  // Position and size names grids use: an offset (o), or a page number from 1 (p) or from 0 (p0).
  const PAIRS = [['offset', 'limit', 'o'], ['start', 'length', 'o'], ['skip', 'take', 'o'], ['iDisplayStart', 'iDisplayLength', 'o'],
    ['pageIndex', 'pageSize', 'p0'], ['pageNumber', 'pageSize', 'p'], ['page', 'pageSize', 'p'], ['page', 'limit', 'p'], ['page', 'per_page', 'p'], ['page', 'size', 'p']];
  const pause = ms => new Promise(r => setTimeout(r, ms));

  async function fetchRest() {
    if (!last) return { note: 'none' };
    const info = rowsTotal(last.response);
    if (!info) return { note: 'unreadable' };
    if (!info.total || info.n >= info.total) return { note: 'complete', detail: 'the answer has ' + info.keys.join(', ') };
    const p = params(last);
    let pair = PAIRS.map(([a, b, kind]) => ({ pos: p.find(a), size: p.find(b), kind })).find(x => x.pos && x.size);
    if (!pair) {
      // Otherwise guess by name: a size (size, limit, length, take, per, rows, top) and a position (offset, start, skip, page, index, from).
      const numeric = p.names().map(k => p.find(k)).filter(f => f && Number.isFinite(p.get(f)));
      const size = numeric.find(f => /size|limit|length|take|per|rows|top|count/i.test(f.k) && p.get(f) >= info.n && p.get(f) > 0);
      const pos = numeric.find(f => f !== size && /offset|start|skip|page|index|from/i.test(f.k));
      if (size && pos) pair = { pos, size, kind: /page|index/i.test(pos.k) ? (p.get(pos) === 0 ? 'p0' : 'p') : 'o' };
    }
    if (!pair) return { note: 'unknown-paging', detail: 'its request has ' + (p.names().join(', ') || 'no settings') + '; the answer has ' + info.keys.join(', ') };
    const size = Math.max(p.get(pair.size) || 0, info.n);
    if (!size) return { note: 'unknown-paging', detail: 'no page size' };
    const current = p.get(pair.pos);
    const zeroBased = pair.kind === 'p0' || (pair.kind === 'p' && current === 0);
    const pages = Math.min(Math.ceil(info.total / size), 100);
    const headers = { ...last.headers };
    for (let i = 0; i < pages; i++) {
      const value = pair.kind === 'o' ? i * size : zeroBased ? i : i + 1;
      if (value === current) continue;
      p.set(pair.pos, value);
      p.set(pair.size, size);
      const { url, body } = p.build();
      let text;
      try {
        const r = await fetch0(url, { method: last.method, headers, body: last.method === 'GET' ? undefined : body, credentials: 'same-origin' });
        if (!r.ok) return { note: 'stopped', detail: 'the site answered ' + r.status + ' on page ' + (i + 1) };
        text = await r.text();
      } catch { return { note: 'stopped', detail: 'page ' + (i + 1) + " couldn't load" }; }
      keep(url, text);
      if (!rowsTotal(text)?.n) break;
      await pause(300);
    }
    return { note: 'done', detail: 'paged by ' + pair.pos.k + ' and ' + pair.size.k };
  }

  /** The grid's request, for the saved file: tokens blanked, header values left out. */
  const describe = () => {
    if (!last) return null;
    const hide = t => String(t ?? '').replace(/((?:token|csrf|verification|auth|session)[^=&]*=)[^&]*/gi, '$1(hidden)');
    return { method: last.method, url: hide(last.url), body: last.body ? hide(last.body).slice(0, 4000) : null, headers: Object.keys(last.headers) };
  };

  window.addEventListener('message', async e => {
    if (e.source !== window || e.origin !== location.origin || !e.data || e.data.aqwcGetRest !== true) return;
    let out;
    try { out = await fetchRest(); } catch (err) { out = { note: 'stopped', detail: String(err) }; }
    window.postMessage({ aqwcRestDone: true, note: out.note, detail: out.detail ?? '', request: describe() }, location.origin);
  });
})();
