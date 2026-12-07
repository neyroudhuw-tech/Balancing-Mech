// Builds the period report the app's "Download report (HTML)" button makes, from the command line:
// runs app/index.html in jsdom against the real Elexon API, adds up the period against the same days a year
// earlier, and saves the report and the owners CSV.
//
//   npm run report -- 2026-10-01 2026-12-06 [out-folder]
//
// About 14 MB from Elexon per day, twice (this period and a year earlier); 67 days take 10 to 20 minutes.
import {readFileSync, writeFileSync, mkdirSync} from 'node:fs';
import {join} from 'node:path';
import {JSDOM, VirtualConsole} from 'jsdom';
import {IDBFactory} from 'fake-indexeddb';

const [a, b, out = 'reports'] = process.argv.slice(2);
if (!/^\d{4}-\d\d-\d\d$/.test(a || '') || !/^\d{4}-\d\d-\d\d$/.test(b || '')) {
  console.error('Usage: npm run report -- <from YYYY-MM-DD> <to YYYY-MM-DD> [out-folder]');
  process.exit(1);
}
const html = readFileSync(new URL('../app/index.html', import.meta.url), 'utf8');
const vc = new VirtualConsole();
vc.on('error', m => process.stderr.write('page: ' + String(m).slice(0, 300) + '\n'));
const blobs = [];
const dom = new JSDOM(html, {url: 'http://localhost/', runScripts: 'dangerously', pretendToBeVisual: true, virtualConsole: vc, beforeParse(w) {
  w.ResizeObserver = class { observe() {} disconnect() {} };
  w.indexedDB = new IDBFactory();
  // Node's fetch wants Node's own abort signals
  w.AbortController = AbortController; w.AbortSignal = AbortSignal;
  w.fetch = (u, i) => fetch(u, i);
  w.URL.createObjectURL = blob => { blobs.push(blob); return 'blob:x'; };
  w.URL.revokeObjectURL = () => {};
  w.HTMLAnchorElement.prototype.click = function () {};
}});
const w = dom.window, $ = s => w.document.querySelector(s);
const until = async (f, ms) => { const t = Date.now(); while (!f()) { if (Date.now() - t > ms) throw new Error('timed out'); await new Promise(r => setTimeout(r, 500)); } };
const read = blob => new Promise(r => { const f = new w.FileReader(); f.onload = () => r(f.result); f.readAsText(blob); });

await until(() => $('#ownForm') && !$('#ownGo').disabled && w.document.readyState === 'complete', 60e3);
$('#oFrom').value = a; $('#oTo').value = b; $('#oYoY').checked = true;
$('#ownForm').dispatchEvent(new w.Event('submit', {cancelable: true}));
let last = '';
const tick = setInterval(() => { const s = $('#ownStatus').textContent; if (s !== last) { last = s; console.log(s); } }, 5000);
await new Promise(r => setTimeout(r, 1000));
await until(() => !$('#ownGo').disabled, 4 * 3600e3);
clearInterval(tick);
console.log($('#ownStatus').textContent);

mkdirSync(out, {recursive: true});
$('#ownRepBtn').click();
const page = join(out, `bm-report-${a}-to-${b}.html`);
writeFileSync(page, await read(blobs.at(-1)));
$('#ownCsv').click();
writeFileSync(join(out, `bm-owners-${a}-to-${b}.csv`), await read(blobs.at(-1)));
console.log('Wrote', page);
process.exit(0);
