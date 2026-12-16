// Writes the projects by council into app/index.html (AREA, between AREAS:BEGIN and AREAS:END) from
// data/area-projects.csv and data/areas-meta.json. Battery sites already in PIPE (Where to build) are written without
// their name, which the page takes from PIPE, so the page does not carry it twice.
//   npm run areas:sync              rewrite the block
//   npm run areas:sync -- --check   fail if the block is out of date (used by the tests)
import {readFileSync, writeFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {dirname, join} from 'node:path';
import {parseCsv} from './sync-owners.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const HTML = join(root, 'app/index.html');
const BEGIN = /\/\* AREAS:BEGIN[^*]*\*\/\r?\n/;
const END = '/* AREAS:END */';
const CODE = {operational: 'o', construction: 'c', consented: 'a', planning: 'p'};

export function buildBlock(records, meta, pipeIds = new Set(), eol = '\n') {
  const rows = [], problems = [], seen = new Set(), A = [...new Set(records.map(r => r.council).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'en-GB'));
  const T = [...new Set(records.map(r => r.technology))].sort(), ai = new Map(A.map((a, i) => [a, i])), ti = new Map(T.map((t, i) => [t, i]));
  for (const r of records) {
    const s = CODE[r.status], lat = +r.lat, lon = +r.lon, mw = +r.mw;
    if (!r.repd_id || seen.has(r.repd_id)) { problems.push(`${r.repd_id || '(no id)'}: missing or listed more than once`); continue; }
    seen.add(r.repd_id);
    if (!s) { problems.push(`${r.repd_id}: unknown status ${r.status}`); continue; }
    if (!r.council) { problems.push(`${r.repd_id}: no council`); continue; }
    if (!(lat >= 49.8 && lat <= 61 && lon >= -8.7 && lon <= 2.7)) { problems.push(`${r.repd_id}: site ${lat}, ${lon} is outside GB`); continue; }
    // [REPD id, site ('' when it is in PIPE), technology (index into T), council (index into A), MW, status, latitude, longitude (3 places), 1 if decided nationally]
    rows.push([+r.repd_id, pipeIds.has(+r.repd_id) ? '' : r.site, ti.get(r.technology), ai.get(r.council), mw, s, +lat.toFixed(3), +lon.toFixed(3), +r.national ? 1 : 0]);
  }
  const js = 'const AREA=' + JSON.stringify({ed: meta.repd || '', built: meta.built || '', A, T, rows}) + ';' + eol;
  return {js, problems, n: rows.length, councils: A.length};
}

export function sync() {
  const html = readFileSync(HTML, 'utf8');
  const meta = JSON.parse(readFileSync(join(root, 'data/areas-meta.json'), 'utf8'));
  const pipeIds = new Set(parseCsv(readFileSync(join(root, 'data/battery-pipeline.csv'), 'utf8')).map(r => +r.repd_id));
  const {js, problems, n, councils} = buildBlock(parseCsv(readFileSync(join(root, 'data/area-projects.csv'), 'utf8')), meta, pipeIds, html.includes('\r\n') ? '\r\n' : '\n');
  const m = html.match(BEGIN), e = html.indexOf(END);
  if (!m || e < 0) throw new Error('AREAS:BEGIN / AREAS:END markers not found in app/index.html');
  const start = m.index + m[0].length, next = html.slice(0, start) + js + html.slice(e);
  return {changed: next !== html, next, problems, n, councils, write: () => writeFileSync(HTML, next)};
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const check = process.argv.includes('--check'), r = sync();
  for (const p of r.problems) console.warn('warning:', p);
  if (check) {
    if (r.changed) { console.error('app/index.html is out of date with data/area-projects.csv: run npm run areas:sync'); process.exit(1); }
    console.log(`projects by council up to date (${r.n} projects, ${r.councils} councils)`);
  } else {
    if (r.changed) r.write();
    console.log(`${r.changed ? 'updated' : 'no change to'} app/index.html (${r.n} projects in ${r.councils} councils)`);
  }
}
