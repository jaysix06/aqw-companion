// Shared by make-icons.cjs and make-pixel.cjs: pixel art written as one <path> per colour
// instead of one <rect> per run of pixels. Same picture, a third of the bytes.
// Colours are grouped only when no two differently coloured rectangles overlap (so paint order
// can't matter); otherwise only neighbouring rectangles of one colour are joined.

const RECT = /<rect x="([\d.]+)" y="([\d.]+)" width="([\d.]+)" height="([\d.]+)" fill="([^"]+)"\/>/g;

function toPaths(rects) {
  const list = [...rects.matchAll(RECT)].map(m => ({ x: +m[1], y: +m[2], w: +m[3], h: +m[4], fill: m[5] }));
  if (!list.length) return rects;
  const overlap = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
  let mixed = false;
  for (let i = 0; i < list.length && !mixed; i++) {
    for (let j = i + 1; j < list.length; j++) if (list[i].fill !== list[j].fill && overlap(list[i], list[j])) { mixed = true; break; }
  }
  const groups = [];
  for (const r of list) {
    const g = mixed ? (groups.at(-1)?.fill === r.fill ? groups.at(-1) : null) : groups.find(x => x.fill === r.fill);
    if (g) g.rects.push(r); else groups.push({ fill: r.fill, rects: [r] });
  }
  return groups.map(g => `<path fill="${g.fill}" d="${g.rects.map(r => `M${r.x} ${r.y}h${r.w}v${r.h}h-${r.w}z`).join('')}"/>`).join('');
}

module.exports = { toPaths };
