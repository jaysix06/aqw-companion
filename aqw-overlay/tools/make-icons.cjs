// Original pixel-art icon set in the style of AQW's inventory icons:
// 20x20 grid, 1px dark outline, three flat tones lit from the top-left.
// Shapes are described as geometry, rasterised, shaded and outlined here,
// then written as crisp SVGs to mockup/icons/. Run: node tools/make-icons.cjs
const fs = require('fs'), path = require('path');
const { toPaths } = require('./pixel-svg.cjs');
const N = 20, OUT_COLOR = '#1A120A';
const OUT_DIRS = [path.resolve(__dirname, '..', 'public', 'icons'), path.resolve(__dirname, '..', 'mockup', 'icons')];

const P = {
  steel: ['#F2F5F8', '#AEB9C6', '#6B7787'],
  gold: ['#FFE38C', '#EBB02F', '#A66F14'],
  tan: ['#EFCB86', '#C99B4F', '#8A6230'],
  wood: ['#A8743F', '#6E4723', '#432913'],
  red: ['#F06A5A', '#BE2A20', '#73110C'],
  purple: ['#C77AF0', '#8838B8', '#521A78'],
  rim: ['#BDBDBD', '#858585', '#525252'],
  bone: ['#FFFDF4', '#E2D8C2', '#A59A84'],
  parch: ['#FCF0CB', '#E6CD8F', '#AE8C4A'],
  cyan: ['#E2FAFF', '#6FD3F7', '#2479B8'],
  void: ['#2C2C2C', '#151515', '#080808'],
  ink: ['#3A3A3A', '#141414', '#050505'],
  ember: ['#FFB0A6', '#E2382C', '#8E140D'],
};

// ---- shape helpers (tested at pixel centres) ----
const ell = (cx, cy, rx, ry) => (x, y) => ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2 <= 1;
const rect = (x0, y0, w, h) => (x, y) => x >= x0 && x < x0 + w && y >= y0 && y < y0 + h;
const poly = pts => (x, y) => {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xi, yi] = pts[i], [xj, yj] = pts[j];
    if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
};
const ring = (cx, cy, r0, r1, a0, a1) => (x, y) => {
  const d = Math.hypot(x - cx, y - cy); if (d < r0 || d > r1) return false;
  let a = Math.atan2(y - cy, x - cx) * 180 / Math.PI; if (a < 0) a += 360;
  return a0 <= a1 ? a >= a0 && a <= a1 : a >= a0 || a <= a1;
};
const not = (f, g) => (x, y) => f(x, y) && !g(x, y);
const any = (...fs) => (x, y) => fs.some(f => f(x, y));
const mirrorX = pts => pts.map(([x, y]) => [N - x, y]);
const star = (cx, cy, ro, ri) => poly([...Array(10)].map((_, i) => {
  const a = -Math.PI / 2 + i * Math.PI / 5, r = i % 2 ? ri : ro; return [cx + r * Math.cos(a), cy + r * Math.sin(a)];
}));

// ---- renderer ----
function render(spec) {
  const lab = Array.from({ length: N }, () => Array(N).fill(-1));
  const col = Array.from({ length: N }, () => Array(N).fill(null));
  spec.layers.forEach((L, li) => {
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) if (L.shape(x + .5, y + .5)) lab[y][x] = li;
  });
  spec.layers.forEach((L, li) => {
    const px = []; for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) if (lab[y][x] === li) px.push([x, y]);
    if (!px.length) return;
    const xs = px.map(p => p[0]), ys = px.map(p => p[1]);
    const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
    const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, w = Math.max(1, x1 - x0), h = Math.max(1, y1 - y0);
    const pal = L.pal, dark = L.dark ?? 0.3;
    for (const [x, y] of px) {
      const same = (dx, dy) => lab[y + dy]?.[x + dx] === li;
      const v = (x - cx) / w + (y - cy) / h;
      let c = pal[1];
      if (L.flat) c = pal[L.flat];
      else if (!same(0, -1) || !same(-1, 0)) c = pal[0];
      else if (v > dark) c = pal[2];
      col[y][x] = c;
    }
  });
  for (const d of spec.details || []) {               // dark/light strokes on top
    if (d.px) { for (const [x, y] of d.px) if (lab[y]?.[x] >= 0) col[y][x] = d.c; continue; }
    let [x0, y0] = d.from, [x1, y1] = d.to; const dx = Math.abs(x1 - x0), dy = -Math.abs(y1 - y0);
    const sx = x0 < x1 ? 1 : -1, sy = y0 < y1 ? 1 : -1; let e = dx + dy;
    for (;;) { if (lab[y0]?.[x0] >= 0) col[y0][x0] = d.c; if (x0 === x1 && y0 === y1) break;
      const e2 = 2 * e; if (e2 >= dy) { e += dy; x0 += sx; } if (e2 <= dx) { e += dx; y0 += sy; } }
  }
  // 1px outline around everything (4-neighbour), drawn into empty pixels
  const out = col.map(r => r.slice());
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    if (col[y][x]) continue;
    if ([[0, 1], [1, 0], [0, -1], [-1, 0]].some(([a, b]) => col[y + b]?.[x + a])) out[y][x] = OUT_COLOR;
  }
  // internal separation lines between layers that asked for one
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const li = lab[y][x]; if (li < 0 || !spec.layers[li].edge) continue;
    if ([[0, 1], [1, 0], [0, -1], [-1, 0]].some(([a, b]) => { const o = lab[y + b]?.[x + a]; return o !== undefined && o >= 0 && o < li; }))
      out[y][x] = OUT_COLOR;
  }
  return out;
}
function toSVG(grid) {
  let rects = '';
  for (let y = 0; y < N; y++) for (let x = 0; x < N;) {
    const c = grid[y][x]; if (!c) { x++; continue; }
    let w = 1; while (x + w < N && grid[y][x + w] === c) w++;
    rects += `<rect x="${x}" y="${y}" width="${w}" height="1" fill="${c}"/>`; x += w;
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${N} ${N}" width="40" height="40" shape-rendering="crispEdges">${toPaths(rects)}</svg>\n`;
}

// a bold X placed by hand: two 3px-wide arms crossing in the middle, rows 6 to 13
const X_PX = [];
for (let y = 6; y <= 13; y++) for (const c of [y, 19 - y]) for (let x = c - 1; x <= c + 1; x++) if (!X_PX.some(([a, b]) => a === x && b === y)) X_PX.push([x, y]);
const inX = (x, y) => X_PX.some(([a, b]) => a === x && b === y);
const X_SHADOW = X_PX.map(([x, y]) => [x + 1, y + 1]).filter(([x, y]) => !inX(x, y));   // drop shadow, down-right
const X_SHADE = X_PX.filter(([x, y]) => !inX(x + 1, y) && !inX(x, y + 1));                 // the X's own lower-right edge

// ---- the set ----
const I = {
  // tied sack: items and potions
  bag: { layers: [
    { pal: P.tan, shape: ell(10, 12.9, 9, 6.6) },
    { pal: P.tan, shape: poly([[6.8, 4.8], [12.8, 4.8], [14.4, 8.8], [5.8, 8.8]]) },
    { pal: P.tan, shape: ell(9.2, 3.2, 4.4, 2.1), edge: true },
    { pal: P.wood, shape: rect(6.2, 5.8, 7.6, 1.4), flat: 1, edge: true },
  ], details: [{ from: [9, 9], to: [8, 13], c: P.tan[2] }, { px: [[5, 12], [6, 11]], c: P.tan[0] }] },

  // class: silver chestplate on a coloured disc with a gray rim
  class: { layers: [
    { pal: P.rim, shape: ell(10, 11.8, 8.8, 7.9) },
    { pal: P.void, shape: ell(10, 12, 7.2, 6.4), edge: true },
    { pal: P.steel, shape: any(ell(3.9, 7.4, 3.4, 2.9), ell(16.1, 7.4, 3.4, 2.9)), edge: true },
    { pal: P.steel, shape: poly([[5.6, 3.8], [14.4, 3.8], [15.2, 13.8], [10, 18.6], [4.8, 13.8]]), edge: true },
    { pal: P.void, shape: poly([[8, 3.8], [12, 3.8], [10, 7]]), flat: 1 },
  ], details: [{ from: [10, 8], to: [10, 15], c: P.steel[2] }, { from: [7, 11], to: [13, 11], c: P.steel[2] }] },

  // sword, tip at the top-left
  weapon: { layers: [
    { pal: P.steel, shape: poly([[1.6, 1.6], [5.4, 2.6], [13.4, 10.6], [10.6, 13.4], [2.6, 5.4]]) },
    { pal: P.gold, shape: poly([[8.8, 15.4], [15.4, 8.8], [16.8, 10.2], [10.2, 16.8]]), edge: true },
    { pal: P.wood, shape: poly([[13.2, 14.6], [14.6, 13.2], [17.6, 16.2], [16.2, 17.6]]) },
    { pal: P.gold, shape: ell(18, 18, 1.5, 1.5) },
  ], details: [{ from: [3, 3], to: [10, 10], c: P.steel[0] }] },

  // horned helm
  helm: { layers: [
    { pal: P.bone, shape: any(poly([[5.6, 8.8], [2, 5.6], [1, 1.2], [3.6, 3.8], [7.2, 6.6]]), poly(mirrorX([[5.6, 8.8], [2, 5.6], [1, 1.2], [3.6, 3.8], [7.2, 6.6]])) ) },
    { pal: P.steel, shape: any(ell(10, 10.4, 6.6, 6.4), rect(3.4, 10, 13.2, 8)), edge: true },
    { pal: P.gold, shape: any(rect(5, 9.4, 10, 1.6), rect(9.2, 9.4, 1.6, 8.6)), flat: 1 },
    { pal: P.ink, shape: any(rect(6, 11.2, 3, 5.4), rect(11, 11.2, 3, 5.4)), flat: 1 },
  ] },

  // draped cape
  cape: { layers: [
    { pal: P.red, shape: poly([[5.2, 3.6], [14.8, 3.6], [17.8, 17.4], [14.2, 15.6], [11, 18], [8, 15.8], [4.6, 17.6], [2.6, 10]]) },
    { pal: P.red, shape: rect(4.6, 2.2, 10.8, 2.2), edge: true, dark: 0.1 },
    { pal: P.gold, shape: ell(10, 3.4, 1.7, 1.5), edge: true },
  ], details: [{ from: [8, 6], to: [6, 15], c: P.red[2] }, { from: [12, 6], to: [14, 14], c: P.red[2] }, { from: [10, 6], to: [10, 16], c: P.red[0] }] },

  // scroll: strategies and guides
  guide: { layers: [
    { pal: P.parch, shape: rect(4.6, 3.6, 10.8, 12.8) },
    { pal: P.parch, shape: any(ell(10, 3.2, 7, 1.7), ell(10, 16.8, 7, 1.7)), edge: true, dark: 0.15 },
  ], details: [{ from: [7, 7], to: [13, 7], c: P.parch[2] }, { from: [7, 9], to: [13, 9], c: P.parch[2] }, { from: [7, 11], to: [13, 11], c: P.parch[2] }, { from: [7, 13], to: [11, 13], c: P.parch[2] }] },

  // book: wiki
  wiki: { layers: [
    { pal: P.bone, shape: poly([[4.4, 15.6], [16.4, 14.4], [16.6, 16.6], [4.8, 18]]) },
    { pal: P.purple, shape: poly([[2.8, 3.6], [15.2, 2.2], [16.6, 14.6], [4.4, 16.2]]), edge: true },
    { pal: P.gold, shape: poly([[2.8, 3.6], [6, 3.2], [7.2, 15.8], [4.4, 16.2]]), edge: true },
    { pal: P.gold, shape: ell(11.4, 8.8, 2.4, 2.4), edge: true },
  ] },

  // horned demon skull: bosses
  boss: { layers: [
    { pal: P.ember, shape: any(poly([[5, 6], [1.4, 3.4], [1.2, 0.8], [4, 2.4], [7, 4.4]]), poly(mirrorX([[5, 6], [1.4, 3.4], [1.2, 0.8], [4, 2.4], [7, 4.4]]))) },
    { pal: P.bone, shape: any(ell(10, 9, 6.6, 6), rect(6.6, 11, 6.8, 5.6)), edge: true },
    { pal: P.ink, shape: any(ell(7.6, 9.4, 1.8, 2), ell(12.4, 9.4, 1.8, 2), poly([[10, 11.4], [11, 13.2], [9, 13.2]])), flat: 1 },
  ], details: [{ px: [[7, 9], [12, 9]], c: '#FF4A3A' }, { from: [8, 15], to: [8, 16], c: P.bone[2] }, { from: [10, 15], to: [10, 16], c: P.bone[2] }, { from: [12, 15], to: [12, 16], c: P.bone[2] }] },

  // anvil: builds and enhancements
  builds: { layers: [
    { pal: P.steel, shape: poly([[1.6, 6.4], [14.6, 6.4], [18.4, 7.6], [14.6, 9.8], [12.6, 9.8], [12.6, 12.4], [15.4, 15.6], [4.6, 15.6], [7.4, 12.4], [7.4, 9.8], [3.2, 8.8]]) },
    { pal: P.wood, shape: rect(3.6, 15.6, 12.8, 2.6), edge: true },
  ], details: [{ from: [3, 7], to: [14, 7], c: P.steel[0] }] },

  // two arrows: sync
  sync: { layers: [
    { pal: P.gold, shape: any(ring(10, 10, 4.2, 7.8, 200, 330), poly([[12.4, 7.4], [19.8, 7.4], [16.1, 12.8]])) },
    { pal: P.gold, shape: any(ring(10, 10, 4.2, 7.8, 20, 150), poly([[0.2, 12.6], [7.6, 12.6], [3.9, 7.2]])) },
  ] },

  // energy orb: timed boss attack
  burst: { layers: [
    { pal: P.cyan, shape: poly([[10, 0.6], [12.4, 7.6], [19.4, 10], [12.4, 12.4], [10, 19.4], [7.6, 12.4], [0.6, 10], [7.6, 7.6]]), dark: 0.2 },
    { pal: ['#FFFFFF', '#E2FAFF', '#9EE4FA'], shape: ell(10, 10, 3.4, 3.4), edge: false },
  ] },

  // crystal: crystal mechanic
  crystal: { layers: [
    { pal: P.cyan, shape: poly([[10, 1.2], [16, 7.6], [10, 18.8], [4, 7.6]]) },
  ], details: [{ from: [5, 7], to: [15, 7], c: P.cyan[2] }, { from: [10, 2], to: [10, 17], c: P.cyan[0] }, { from: [7, 8], to: [10, 17], c: P.cyan[2] }] },

  // plain skull: deadly attack
  doom: { layers: [
    { pal: P.bone, shape: any(ell(10, 8.6, 7, 6.6), rect(6.4, 11, 7.2, 6)), dark: 0.35 },
    { pal: P.ink, shape: any(ell(7.4, 9, 2, 2.2), ell(12.6, 9, 2, 2.2), poly([[10, 11.4], [11.1, 13.4], [8.9, 13.4]])), flat: 1 },
  ], details: [{ from: [8, 15], to: [8, 16], c: P.bone[2] }, { from: [10, 15], to: [10, 16], c: P.bone[2] }, { from: [12, 15], to: [12, 16], c: P.bone[2] }] },

  // shield: invulnerable
  shield: { layers: [
    { pal: P.steel, shape: poly([[2.4, 2.6], [17.6, 2.6], [17.6, 9.2], [10, 18.6], [2.4, 9.2]]) },
    { pal: P.red, shape: poly([[4.6, 4.6], [15.4, 4.6], [15.4, 9], [10, 15.8], [4.6, 9]]), edge: true },
    { pal: P.gold, shape: ell(10, 8.8, 2.2, 2.2), edge: true },
  ] },

  // cog: settings
  cog: { layers: [
    { pal: P.steel, shape: not((x, y) => {
      const d = Math.hypot(x - 10, y - 10); let a = Math.atan2(y - 10, x - 10) * 180 / Math.PI + 360;
      return d <= 6.4 || (d <= 8.8 && (a % 45) < 20);
    }, ell(10, 10, 2.6, 2.6)) },
  ] },

  // close: white X on a red disc with a gold rim, the window's close button
  close: { layers: [
    { pal: P.gold, shape: ell(10, 10, 9, 9), dark: 0.2 },
    { pal: P.red, shape: ell(10, 10, 7.4, 7.4), edge: true, dark: 0.25 },
  ], details: [{ px: X_SHADOW, c: '#3A0806' }, { px: X_PX, c: '#FFFFFF' }, { px: X_SHADE, c: '#D3DAE3' }] },

  // gold star: owned badge and ratings
  star: { layers: [{ pal: P.gold, shape: star(10, 10.8, 9.4, 3.9), dark: 0.25 }] },

  // speaker with two sound waves: the attack warning sound
  sound: { layers: [
    { pal: P.steel, shape: any(rect(2, 7, 4.2, 6), poly([[5.6, 7.2], [11, 2.4], [11, 17.6], [5.6, 12.8]])) },
    { pal: P.gold, shape: any(ring(10.6, 10, 3.6, 5.2, 300, 60), ring(10.6, 10, 6.6, 8.2, 305, 55)), flat: 1 },
  ] },

  // glowing red dot: recording a boss's timers
  record: { layers: [
    { pal: P.rim, shape: ell(10, 10, 8.6, 8.6), dark: 0.2 },
    { pal: P.ember, shape: ell(10, 10, 6.2, 6.2), edge: true, dark: 0.15 },
  ], details: [{ px: [[7, 7], [8, 7], [7, 8]], c: '#FFE4DE' }] },

  // globe: open a page in your web browser
  link: { layers: [
    { pal: P.cyan, shape: ell(10, 10, 8.6, 8.6), dark: 0.2 },
  ], details: [{ from: [10, 2], to: [10, 18], c: P.cyan[2] }, { from: [2, 10], to: [18, 10], c: P.cyan[2] },
    { from: [4, 6], to: [16, 6], c: P.cyan[2] }, { from: [4, 14], to: [16, 14], c: P.cyan[2] },
    { from: [7, 3], to: [6, 10], c: P.cyan[2] }, { from: [6, 10], to: [7, 17], c: P.cyan[2] },
    { from: [13, 3], to: [14, 10], c: P.cyan[2] }, { from: [14, 10], to: [13, 17], c: P.cyan[2] }] },

  // flask: consumables (kept for later screens)
  potion: { layers: [
    { pal: P.red, shape: any(ell(10, 13, 6.4, 5.4), rect(8.4, 5, 3.2, 4)) },
    { pal: P.wood, shape: rect(8, 2, 4, 2.8), edge: true },
  ], details: [{ px: [[7, 11], [7, 12], [8, 10]], c: '#FFD2CC' }] },
};

for (const dir of OUT_DIRS) {
  fs.mkdirSync(dir, { recursive: true });
  for (const [name, spec] of Object.entries(I)) fs.writeFileSync(path.join(dir, name + '.svg'), toSVG(render(spec)));
}
console.log('wrote', Object.keys(I).length, 'icons to', OUT_DIRS.join(' and '));

// ---- app icon: the boss skull on a dark tile with a bronze rim, 1024px PNG for `tauri icon` ----
{
  const zlib = require('zlib');
  const S = 1024, scale = 40, off = (S - N * scale) / 2, R = 190, rim = 30;
  const grid = render(I.boss);
  const hex = h => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
  const raw = Buffer.alloc((S * 4 + 1) * S);
  const inRound = (x, y, inset) => {
    const a = inset, b = S - 1 - inset, r = R - inset;
    const cx = Math.min(Math.max(x, a + r), b - r), cy = Math.min(Math.max(y, a + r), b - r);
    return x >= a && x <= b && y >= a && y <= b && Math.hypot(x - cx, y - cy) <= r;
  };
  for (let y = 0; y < S; y++) {
    raw[y * (S * 4 + 1)] = 0;
    for (let x = 0; x < S; x++) {
      let c = null;
      if (inRound(x, y, 0)) c = inRound(x, y, rim) ? hex('#2E2F30') : (inRound(x, y, 8) ? hex(y < S / 2 ? '#C99A45' : '#8A6428') : hex('#1E1508'));
      const gx = Math.floor((x - off) / scale), gy = Math.floor((y - off) / scale);
      if (gx >= 0 && gx < N && gy >= 0 && gy < N && grid[gy][gx]) c = hex(grid[gy][gx]);
      const o = y * (S * 4 + 1) + 1 + x * 4;
      if (c) { raw[o] = c[0]; raw[o + 1] = c[1]; raw[o + 2] = c[2]; raw[o + 3] = 255; }
    }
  }
  const chunk = (t, d) => { const b = Buffer.alloc(8 + d.length + 4); b.writeUInt32BE(d.length, 0); b.write(t, 4); d.copy(b, 8);
    b.writeUInt32BE(zlib.crc32(Buffer.concat([Buffer.from(t), d])) >>> 0, 8 + d.length); return b; };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(S, 0); ihdr.writeUInt32BE(S, 4); ihdr[8] = 8; ihdr[9] = 6;
  const png = Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
  const dest = path.resolve(__dirname, '..', 'src-tauri', 'app-icon.png');
  fs.mkdirSync(path.dirname(dest), { recursive: true }); fs.writeFileSync(dest, png);
  console.log('wrote', dest);
}
