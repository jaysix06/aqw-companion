// Pixel art for the window and its controls, drawn on square cells with crisp edges.
// Writes public/pixel/:
//   corner-*.svg      the gold corners with the red gem. 3px cells, so the window's 3px gold border
//                     is exactly one cell row: placed at -9px, the arm steps down onto that border.
//   btn-*.svg, key    9-slice frames for CSS border-image: dark outline, bevel, stepped corners.
//                     "-down" swaps the light and dark edges for the pressed look.
//   sunk-*.svg        the same frame lit from below, so it reads as pressed in (toggles, sliders).
//   knob-*.svg        the raised knob of a toggle or slider.
//   panel-calm.svg    the sunken frame of the card's next-attack countdown.
//   panel-warn.svg    the raised red frame of an attack that is about to land.
//   check.svg         the tick in a checkbox.
//   badge*.svg        a round count badge, 9-sliced so it stretches into a pill.
// Run: node tools/make-pixel.cjs
const fs = require('fs'), path = require('path');
const { toPaths } = require('./pixel-svg.cjs');
const OUT = path.resolve(__dirname, '..', 'public', 'pixel');
fs.mkdirSync(OUT, { recursive: true });
const write = (name, w, h, rects, t) => fs.writeFileSync(path.join(OUT, name + '.svg'),
  `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" shape-rendering="crispEdges">${t ? `<g transform="${t}">` : ''}${toPaths(rects)}${t ? '</g>' : ''}</svg>\n`);

// ---- small frames from a character map ----
function draw(name, map, cell, pal) {
  let rects = '';
  map.forEach((row, y) => [...row].forEach((ch, x) => {
    if (pal[ch]) rects += `<rect x="${x * cell}" y="${y * cell}" width="${cell}" height="${cell}" fill="${pal[ch]}"/>`;
  }));
  write(name, map[0].length * cell, map.length * cell, rects);
}
const FRAME = ['.OOO.', 'OLLLO', 'OLFDO', 'ODDDO', '.OOO.'];      // F is the centre that border-image stretches
const OPEN = ['.OOO.', 'OLLLO', 'OL.DO', 'ODDDO', '.OOO.'];       // no centre: the element's own background shows
const KNOB = ['.OOOO.', 'OLLLLO', 'OLFFDO', 'OLFFDO', 'ODDDDO', '.OOOO.'];
const pressed = p => ({ ...p, L: p.D, D: p.L, F: p.Fp });
const gold = { O: '#1E1508', L: '#E8C46A', D: '#8A6320', F: '#2A2012', Fp: '#1E170C' };
const plain = { O: '#0B0B0B', L: '#5C5C5C', D: '#262626', F: '#1D1D1D', Fp: '#161616' };
draw('btn-gold', FRAME, 3, gold); draw('btn-gold-down', FRAME, 3, pressed(gold));
draw('btn-plain', FRAME, 3, plain); draw('btn-plain-down', FRAME, 3, pressed(plain));
draw('key', FRAME, 2, { O: '#050505', L: '#4A4A4A', D: '#1A1A1A', F: '#121212' });
draw('sunk-plain', FRAME, 3, { O: '#0B0B0B', L: '#050505', D: '#3A3A3A', F: '#121212' });
draw('sunk-gold', FRAME, 3, { O: '#1E1508', L: '#2A1D08', D: '#8A6320', F: '#4A3610' });
draw('sunk-track', OPEN, 2, { O: '#0B0B0B', L: '#050505', D: '#3A3A3A' });
draw('knob-off', KNOB, 3, { O: '#0B0B0B', L: '#B8B8B8', D: '#4A4A4A', F: '#8A8A8A' });
draw('knob-on', KNOB, 3, { O: '#1E1508', L: '#F6DE98', D: '#8A6320', F: '#E8B53A' });
draw('panel-calm', OPEN, 3, { O: '#0B0B0B', L: '#050505', D: '#3A3A3A' });
draw('panel-warn', OPEN, 3, { O: '#1E0505', L: '#FF8A7A', D: '#8A1A12' });
// A round count badge (setups' "needs 2 more"): 2px cells, 9-sliced at 4 cells, so the middle
// two columns and rows stretch and a two-digit number gets a pill of the same pixel edge.
const BADGE = [
  '...OOOO...',
  '.OOrrrrOO.',
  '.OrHFFFrO.',
  'OrHFFFFFrO',
  'OrFFFFFFrO',
  'OrFFFFFFrO',
  'OrFFFFFDrO',
  '.OrFFFDrO.',
  '.OOrrrrOO.',
  '...OOOO...',
];
draw('badge', BADGE, 2, { O: '#140404', r: '#8A2A20', H: '#5A1C16', F: '#3A1210', D: '#2A0C0A' });
draw('badge-gold', BADGE, 2, { O: '#1E1508', r: '#B48A3C', H: '#F6DE98', F: '#E8B53A', D: '#C08B2C' });
draw('check', ['......', '.....X', '....XX', 'X..XX.', 'XXXX..', '.XX...'], 2, { X: '#E8B53A' });

// ---- the corners ----
const S = 3, N = 40, B = 2;                         // cell size, cells across, the border's row
const C = { o: '#1E1508', hi: '#F6DE98', g: '#D8A94A', bd: '#B48A3C', sh: '#8A6320', r: '#D3231B', rh: '#FF8A7A', rd: '#6E0B07', w: '#FFF4E0' };
const k = (x, y) => x + ',' + y;
const fill = {};
const set = (x, y, c) => { fill[k(x, y)] = c; fill[k(y, x)] = c; };   // the top arm, mirrored onto the left arm
// The arm tapers in steps until it is only the border row.
const arm = x => x < 18 ? [1, 4] : x < 26 ? [1, 3] : x < 32 ? [B, 3] : x < 37 ? [B, B] : null;
const shade = { 1: C.g, [B]: C.bd, 3: C.bd, 4: C.sh };
for (let x = 0; x < N; x++) { const a = arm(x); if (a) for (let y = a[0]; y <= a[1]; y++) set(x, y, y === a[1] && y > B ? C.sh : shade[y]); }
// A chamfered, bevelled block in the corner.
const inBlock = (x, y) => x >= 1 && y >= 1 && x <= 11 && y <= 11 && x + y >= 4 && x + y <= 20;
for (let x = 0; x < 13; x++) for (let y = 0; y < 13; y++) if (inBlock(x, y)) {
  const top = !inBlock(x, y - 1) || !inBlock(x - 1, y), bot = !inBlock(x, y + 1) || !inBlock(x + 1, y);
  fill[k(x, y)] = top && !bot ? C.hi : bot && !top ? C.sh : C.g;
}
// A faceted red gem with a sparkle.
const R = 3, G = 6;
for (let dx = -R; dx <= R; dx++) for (let dy = -R; dy <= R; dy++) {
  const d = Math.abs(dx) + Math.abs(dy); if (d > R + 1) continue;
  fill[k(G + dx, G + dy)] = d === R + 1 ? C.o : d === R ? (dx + dy < 0 ? C.r : C.rd) : dx + dy < 0 ? C.rh : dx + dy > 0 ? C.rd : C.r;
}
fill[k(G - 1, G - 1)] = C.w;
// Dark outline round it all, except along the border row, which runs on into the window's border.
const solid = new Set(Object.keys(fill));
for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
  if (solid.has(k(x, y)) || y === B || x === B) continue;
  if ([[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]].some(([a, b]) => solid.has(k(x + a, y + b)))) fill[k(x, y)] = C.o;
}
let rects = '';
for (let y = 0; y < N; y++) for (let x = 0; x < N;) {
  const c = fill[k(x, y)]; if (!c) { x++; continue; }
  let e = x; while (fill[k(e + 1, y)] === c) e++;
  rects += `<rect x="${x * S}" y="${y * S}" width="${(e - x + 1) * S}" height="${S}" fill="${c}"/>`; x = e + 1;
}
const W = N * S;
write('corner-tl', W, W, rects);
write('corner-tr', W, W, rects, `translate(${W} 0) scale(-1 1)`);
write('corner-bl', W, W, rects, `translate(0 ${W}) scale(1 -1)`);
write('corner-br', W, W, rects, `translate(${W} ${W}) scale(-1 -1)`);
console.log('wrote', fs.readdirSync(OUT).length, 'files to', OUT);
