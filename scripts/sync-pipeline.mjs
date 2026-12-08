// Writes the battery pipeline into app/index.html (PIPE, between PIPELINE:BEGIN and PIPELINE:END) from
// data/battery-pipeline.csv and data/pipeline-meta.json.
//   npm run pipeline:sync              rewrite the block
//   npm run pipeline:sync -- --check   fail if the block is out of date (used by the tests)
import {readFileSync, writeFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {dirname, join} from 'node:path';
import {parseCsv} from './sync-owners.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const HTML = join(root, 'app/index.html');
const BEGIN = /\/\* PIPELINE:BEGIN[^*]*\*\/\r?\n/;
const END = '/* PIPELINE:END */';
// status codes in the page: o operating, c under construction, a consented (awaiting construction), p in planning
const CODE = {operational: 'o', construction: 'c', consented: 'a', planning: 'p'};

export function buildBlock(records, meta, eol = '\n') {
  const rows = [], problems = [], seen = new Set(), ops = [], opIx = new Map();
  const op = n => { if (!opIx.has(n)) { opIx.set(n, ops.length); ops.push(n); } return opIx.get(n); };
  for (const r of records) {
    const s = CODE[r.status], lat = +r.lat, lon = +r.lon, mw = +r.mw;
    if (!r.repd_id || seen.has(r.repd_id)) { problems.push(`${r.repd_id || '(no id)'}: missing or listed more than once`); continue; }
    seen.add(r.repd_id);
    if (!s) { problems.push(`${r.repd_id}: unknown status ${r.status}`); continue; }
    if (!(lat >= 49.8 && lat <= 61 && lon >= -8.7 && lon <= 2.7)) { problems.push(`${r.repd_id}: site ${lat}, ${lon} is outside GB`); continue; }
    // [REPD id, site, operator (index into ops), MW, status, latitude, longitude (3 places, about 100 m), co-located REPD id or 0]
    rows.push([+r.repd_id, r.site, op(r.operator), mw, s, +lat.toFixed(3), +lon.toFixed(3), +r.colocated_with > 0 ? +r.colocated_with : 0]);
  }
  const js = 'const PIPE=' + JSON.stringify({ed: meta.repd || '', built: meta.built || '', ops, rows}) + ';' + eol;
  return {js, problems, n: rows.length};
}

export function sync() {
  const html = readFileSync(HTML, 'utf8');
  const meta = JSON.parse(readFileSync(join(root, 'data/pipeline-meta.json'), 'utf8'));
  const {js, problems, n} = buildBlock(parseCsv(readFileSync(join(root, 'data/battery-pipeline.csv'), 'utf8')), meta, html.includes('\r\n') ? '\r\n' : '\n');
  const m = html.match(BEGIN), e = html.indexOf(END);
  if (!m || e < 0) throw new Error('PIPELINE:BEGIN / PIPELINE:END markers not found in app/index.html');
  const start = m.index + m[0].length, next = html.slice(0, start) + js + html.slice(e);
  return {changed: next !== html, next, problems, n, write: () => writeFileSync(HTML, next)};
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const check = process.argv.includes('--check'), r = sync();
  for (const p of r.problems) console.warn('warning:', p);
  if (check) {
    if (r.changed) { console.error('app/index.html is out of date with data/battery-pipeline.csv: run npm run pipeline:sync'); process.exit(1); }
    console.log(`battery pipeline up to date (${r.n} projects)`);
  } else {
    if (r.changed) r.write();
    console.log(`${r.changed ? 'updated' : 'no change to'} app/index.html (${r.n} battery projects)`);
  }
}
