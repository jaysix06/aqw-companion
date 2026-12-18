// Pixel-art window frame, drawn like the icons: 1 art pixel = 2 CSS pixels, dark outline,
// gold lit from the top-left. Writes mockup/frame/ (the old mockup's frame):
//   rim.svg      a 9-slice for CSS border-image: stepped round corners, banded gold rim, dark body
//   corner-*.svg the gold ornaments on the four corners (the close button sits on the top-right one)
// Run: node tools/make-frame.cjs
const fs = require('fs'), path = require('path');
const OUT = [path.resolve(__dirname, '..', 'mockup', 'frame')];   // the app itself uses tools/make-pixel.cjs
const PX = 2;                                    // CSS pixels per art pixel
const C = {
  out: '#1E1508',                                // outline
  hi: '#F6DE98', gold: '#D8A94A', mid: '#B48A3C', lo: '#7A5823', deep: '#5A3F17',
  body: '#2E2F30', bodyHi: '#393A3B',
};

function svg(grid) {
  const h = grid.length, w = grid[0].length;
  let rects = '';
  for (let y = 0; y < h; y++) for (let x = 0; x < w;) {
    const c = grid[y][x]; if (!c) { x++; continue; }
    let n = 1; while (x + n < w && grid[y][x + n] === c) n++;
    rects += `<rect x="${x * PX}" y="${y * PX}" width="${n * PX}" height="${PX}" fill="${c}"/>`; x += n;
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w * PX}" height="${h * PX}" viewBox="0 0 ${w * PX} ${h * PX}" shape-rendering="crispEdges">${rects}</svg>\n`;
}

// ---- rim: a 9-slice. Corner R art px; the middle row and column are the straight edges. ----
// Bands from the outside in: outline, light, gold, shadow, outline, then the body.
const R = 14, SIZE = 2 * R + 1;
function rim() {
  const g = Array.from({ length: SIZE }, () => Array(SIZE).fill(null));
  for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) {
    // distance in from the outer edge, measured to the nearest corner circle or straight edge
    const cx = Math.min(Math.max(x + .5, R), SIZE - R), cy = Math.min(Math.max(y + .5, R), SIZE - R);
    const dx = x + .5 - cx, dy = y + .5 - cy, d = Math.hypot(dx, dy);
    const depth = R - d;                         // 0 at the outer edge
    if (depth < 0) continue;
    const k = Math.floor(depth);
    // which way this pixel faces: top-left lit, bottom-right in shadow
    const light = d > 0.01 ? -(dx + dy) / d : 0;
    const lit = light > 0.35, shade = light < -0.35;
    let c;
    if (k === 0) c = C.out;
    else if (k === 1) c = lit ? C.hi : shade ? C.mid : C.gold;
    else if (k === 2) c = lit ? C.gold : shade ? C.lo : C.mid;
    else if (k === 3) c = lit ? C.mid : C.deep;
    else if (k === 4) c = C.out;
    else if (k === 5) c = lit ? C.bodyHi : C.body;   // a faint inner bevel
    else c = C.body;
    g[y][x] = c;
  }
  return g;
}

// ---- corner ornaments: drawn from simple shapes in "corner space" ----
// u runs along the top or bottom edge away from the corner, v along the side edge, both in art px.
// The window's corner sits at (O, O): ornaments overhang the window by O art px. The rim band runs
// from O to O + 5, so its middle line is at O + 2.5.
const O = 3, MID = O + 2.5;
const poly = pts => (x, y) => { let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) { const [xi, yi] = pts[i], [xj, yj] = pts[j];
    if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) inside = !inside; }
  return inside; };
const ell = (cx, cy, r) => (x, y) => Math.hypot(x - cx, y - cy) <= r;
const any = (...fs) => (x, y) => fs.some(f => f(x, y));
const diamond = (cx, cy, r) => (x, y) => Math.abs(x - cx) + Math.abs(y - cy) <= r;
/** An L-shaped bracket over the corner: a band from v0 to v1 along both edges, out to `len`, ending in a point. */
const bracket = (len, v0, v1) => {
  const m = (v0 + v1) / 2, bar = poly([[v0, v0], [len, v0], [len + (v1 - v0) / 2, m], [len, v1], [v0, v1]]);
  return any(bar, (u, v) => bar(v, u));
};
const RED = ['#FF8A7A', '#BE2A20', '#73110C'], GOLD = [C.hi, C.gold, C.lo];
const SUNK = [C.deep, C.mid, C.gold];     // a groove: shadow on the top-left, light on the bottom-right

/** Render layers (later ones on top) into a w x h grid, the corner at the given side. */
function ornament(w, h, corner, layers, sparkle) {
  const toU = (x, y) => [corner.includes('r') ? w - x : x, corner.includes('b') ? h - y : y];
  const lab = Array.from({ length: h }, () => Array(w).fill(-1));
  layers.forEach((L, li) => { for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (L.shape(...toU(x + .5, y + .5))) lab[y][x] = li; });
  // a layer drawn over a lower one gets a dark line where they meet
  const rimmed = lab.map((r, y) => r.map((li, x) => li >= 0 && !!layers[li].edge &&
    [[0, 1], [1, 0], [0, -1], [-1, 0]].some(([a, b]) => { const o = lab[y + b]?.[x + a]; return o >= 0 && o < li; })));
  const g = Array.from({ length: h }, () => Array(w).fill(null));
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const li = lab[y][x]; if (li < 0) continue;
    if (rimmed[y][x]) { g[y][x] = C.out; continue; }
    // inside this layer's own outline, or under a higher layer
    const same = (a, b) => { const o = lab[y + b]?.[x + a] ?? -1; return o > li || (o === li && !rimmed[y + b][x + a]); };
    const pal = layers[li].pal;
    g[y][x] = !same(0, -1) || !same(-1, 0) ? pal[0] : !same(0, 1) || !same(1, 0) ? pal[2] : pal[1];
  }
  if (sparkle) {                                    // a white glint on the top layer's top-left-most pixel
    const top = layers.length - 1; let best = null;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++)
      if (lab[y][x] === top && !rimmed[y][x] && (!best || x + y < best[0] + best[1] || (x + y === best[0] + best[1] && x < best[0]))) best = [x, y];
    if (best) g[best[1]][best[0]] = '#FFFFFF';
  }
  const out = g.map(r => r.slice());
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++)
    if (!g[y][x] && [[0, 1], [1, 0], [0, -1], [-1, 0]].some(([a, b]) => g[y + b]?.[x + a])) out[y][x] = C.out;
  return out;
}

// Each corner: a thick gold bracket overhanging the rim by 2 art px each side, with an inset panel
// and a red gem at the corner. The rim runs from O to O + 5, so the bracket runs from O - 2 to O + 7.
const B0 = O - 2, B1 = O + 7, GEM = (B0 + B1) / 2;
const corner = (w, len, gem) => c => ornament(w, w, c, [
  { pal: GOLD, shape: bracket(len, B0, B1) },
  // the groove runs along the arms; with a gem, the corner square stays solid to hold it
  { pal: SUNK, shape: gem ? (u, v) => bracket(len - 2, B0 + 2, B1 - 2)(u, v) && (u > B1 + 1 || v > B1 + 1) : bracket(len - 2, B0 + 2, B1 - 2), edge: true },
  ...(gem ? [{ pal: RED, shape: diamond(GEM, GEM, gem), edge: true }] : []),
], !!gem);
// top-left: the full bracket with its gem
const TL = corner(26, 19, 3.6);
// top-right: the close button sits on the corner, so a longer bracket with no gem of its own
const TR = corner(36, 29, 0);
// bottom corners: the same bracket as the top-left
const BOTTOM = TL;

const files = {
  'rim.svg': svg(rim()),
  'corner-tl.svg': svg(TL('tl')),
  'corner-tr.svg': svg(TR('tr')),
  'corner-bl.svg': svg(BOTTOM('bl')),
  'corner-br.svg': svg(BOTTOM('br')),
};
for (const dir of OUT) {
  fs.mkdirSync(dir, { recursive: true });
  for (const [name, text] of Object.entries(files)) fs.writeFileSync(path.join(dir, name), text);
}
console.log('wrote', Object.keys(files).join(', '), 'to', OUT.join(' and '));
console.log('rim slice:', R * PX, 'px');
