// Makes public/fonts/Fondamento-Regular.woff2 from the full font in tools/fonts/ (Latin-1 only, so it is small).
// Needs the subset-font package, which the app does not depend on: run it from a folder where it is installed:
//   npm i subset-font@2 && node <this file> tools/fonts/Fondamento-Regular.ttf public/fonts/Fondamento-Regular.woff2
import subsetFont from 'subset-font';
import fs from 'fs';
const [src, dest] = process.argv.slice(2);
// Latin-1 plus common punctuation: boss, class and page names in titles.
let text = '';
for (let c = 0x20; c <= 0x7e; c++) text += String.fromCharCode(c);
for (let c = 0xa0; c <= 0xff; c++) text += String.fromCharCode(c);
text += '‘’“”–—…•★';
const out = await subsetFont(fs.readFileSync(src), text, { targetFormat: 'woff2' });
fs.writeFileSync(dest, out);
console.log(fs.statSync(src).size, '->', out.length);
