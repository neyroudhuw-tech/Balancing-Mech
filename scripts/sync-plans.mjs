// Writes NESO's local plans into app/index.html (PLANS, between PLANS:BEGIN and PLANS:END) from data/local-plans.csv,
// data/local-plans-shapes.json and data/local-plans-meta.json.
//   npm run plans:sync              rewrite the block
//   npm run plans:sync -- --check   fail if the block is out of date (used by the tests)
import {readFileSync, writeFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {dirname, join} from 'node:path';
import {parseCsv} from './sync-owners.mjs';
import {pathOf} from './sync-shapes.mjs';
import {MEASURES, POINTS, DNO} from './build-plans.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const HTML = join(root, 'app/index.html');
const BEGIN = /\/\* PLANS:BEGIN[^*]*\*\/\r?\n/;
const END = '/* PLANS:END */';

export function buildBlock(records, shapes, meta, eol = '\n') {
  const rows = [], problems = [], regions = new Set(Object.values(DNO)), seen = new Set();
  for (const r of records) {
    // [2025, 2030, 2035, then 2050 in Holistic Transition, Electric Engagement and Hydrogen Evolution] for each measure
    const v = Object.keys(MEASURES).map(m => POINTS.map(([p]) => r[`${m}_${p}`] === '' ? NaN : +r[`${m}_${p}`]));
    if (!r.area || !r.name || !regions.has(r.region) || v.flat().some(x => !(x >= 0))) { problems.push(`${r.area || r.name}: a missing name, region or figure`); continue; }
    if (seen.has(r.region + r.name)) problems.push(`${r.name}: twice in ${r.region}`);
    seen.add(r.region + r.name);
    if (!shapes[r.area]?.length) { problems.push(`${r.area}: no shape`); continue; }
    rows.push([r.area, r.name, r.region, pathOf(shapes[r.area]), v]);
  }
  for (const g of regions) if (!rows.some(r => r[2] === g)) problems.push(`${g}: no local areas`);
  const js = 'const PLANS=' + JSON.stringify({ed: meta.plan || '', built: meta.built || '', M: Object.keys(MEASURES), rows}) + ';' + eol;
  return {js, problems, n: rows.length};
}

export function sync() {
  const html = readFileSync(HTML, 'utf8'), read = f => readFileSync(join(root, 'data', f), 'utf8');
  const {js, problems, n} = buildBlock(parseCsv(read('local-plans.csv')), JSON.parse(read('local-plans-shapes.json')), JSON.parse(read('local-plans-meta.json')), html.includes('\r\n') ? '\r\n' : '\n');
  const m = html.match(BEGIN), e = html.indexOf(END);
  if (!m || e < 0) throw new Error('PLANS:BEGIN / PLANS:END markers not found in app/index.html');
  const start = m.index + m[0].length, next = html.slice(0, start) + js + html.slice(e);
  return {changed: next !== html, next, problems, n, size: js.length, write: () => writeFileSync(HTML, next)};
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const check = process.argv.includes('--check'), r = sync();
  for (const p of r.problems) console.warn('warning:', p);
  if (check) {
    if (r.changed) { console.error('app/index.html is out of date with data/local-plans.csv: run npm run plans:sync'); process.exit(1); }
    console.log(`local plans up to date (${r.n} areas)`);
  } else {
    if (r.changed) r.write();
    console.log(`${r.changed ? 'updated' : 'no change to'} app/index.html (${r.n} areas, ${(r.size / 1024).toFixed(0)} KB)`);
  }
}
