// Writes local substation headroom into app/index.html (HEADROOM, between HEADROOM:BEGIN and HEADROOM:END) from
// data/headroom.csv and data/headroom-meta.json.
//   npm run headroom:sync              rewrite the block
//   npm run headroom:sync -- --check   fail if the block is out of date (used by the tests)
import {readFileSync, writeFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {dirname, join} from 'node:path';
import {parseCsv} from './sync-owners.mjs';
import {DNO} from './build-plans.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const HTML = join(root, 'app/index.html');
const BEGIN = /\/\* HEADROOM:BEGIN[^*]*\*\/\r?\n/;
const END = '/* HEADROOM:END */';

export function buildBlock(records, meta, eol = '\n') {
  const rows = [], problems = [], regions = new Set(Object.values(DNO)), seen = new Set(), gsps = [], at = {};
  const num = v => v === '' ? null : +v;
  for (const r of records) {
    const bad = !r.id || !r.name || !regions.has(r.region) || !'gbp'.includes(r.type) || [r.gen_mw, r.dem_mva].some(v => v !== '' && !(+v >= 0)) || [r.gen_status, r.dem_status].some(s => !['r', 'l', 'n', 'G', 'A', ''].includes(s));
    if (bad) { problems.push(`${r.id || r.name}: a missing name, region or figure`); continue; }
    if (seen.has(r.id)) { problems.push(`${r.id}: listed twice`); continue; }
    seen.add(r.id);
    if (!(+r.lat > 49.8 && +r.lat < 61 && +r.lon > -8.7 && +r.lon < 2.7)) { problems.push(`${r.id}: not in Great Britain`); continue; }
    if (r.gsp && at[r.gsp] === undefined) { at[r.gsp] = gsps.length; gsps.push(r.gsp); }
    rows.push([r.id, r.name, r.region, r.type, +r.kv, +r.lat, +r.lon, r.gsp ? at[r.gsp] : -1, num(r.gen_mw), r.gen_status, r.gen_why, num(r.dem_mva), r.dem_status, r.dem_why]);
  }
  for (const g of Object.keys(meta.storage || {})) if (!regions.has(g)) problems.push(`${g}: not a region`);
  const js = 'const HEADROOM=' + JSON.stringify({built: meta.built || '', ed: meta.ed || {}, storage: meta.storage || {}, gsps, rows}) + ';' + eol;
  return {js, problems, n: rows.length};
}

export function sync() {
  const html = readFileSync(HTML, 'utf8'), read = f => readFileSync(join(root, 'data', f), 'utf8');
  const {js, problems, n} = buildBlock(parseCsv(read('headroom.csv')), JSON.parse(read('headroom-meta.json')), html.includes('\r\n') ? '\r\n' : '\n');
  const m = html.match(BEGIN), e = html.indexOf(END);
  if (!m || e < 0) throw new Error('HEADROOM:BEGIN / HEADROOM:END markers not found in app/index.html');
  const start = m.index + m[0].length, next = html.slice(0, start) + js + html.slice(e);
  return {changed: next !== html, next, problems, n, size: js.length, write: () => writeFileSync(HTML, next)};
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const check = process.argv.includes('--check'), r = sync();
  for (const p of r.problems) console.warn('warning:', p);
  if (check) {
    if (r.changed) { console.error('app/index.html is out of date with data/headroom.csv: run npm run headroom:sync'); process.exit(1); }
    console.log(`substation headroom up to date (${r.n} substations)`);
  } else {
    if (r.changed) r.write();
    console.log(`${r.changed ? 'updated' : 'no change to'} app/index.html (${r.n} substations, ${(r.size / 1024).toFixed(0)} KB)`);
  }
}
