// Writes the battery facts into app/index.html (BATT, between BATTERIES:BEGIN and BATTERIES:END) from data/batteries.csv.
// Only matches marked reviewed or confident go in; probable ones stay in the CSV for checking.
//   npm run batteries:sync              rewrite the block
//   npm run batteries:sync -- --check   fail if the block is out of date (used by the tests)
import {readFileSync, writeFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {dirname, join} from 'node:path';
import {parseCsv} from './sync-owners.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const HTML = join(root, 'app/index.html');
const BEGIN = /\/\* BATTERIES:BEGIN[^*]*\*\/\r?\n/;
const END = '/* BATTERIES:END */';
const OK = new Set(['reviewed', 'confident']);
const num = v => v === '' || v == null ? null : +v;

export function buildBlock(records, meta, eol = '\n') {
  const st = {}, problems = [];
  let probable = 0;
  for (const r of records) {
    if (!r.station_key) { problems.push(`missing station_key: ${JSON.stringify(r)}`); continue; }
    if (st[r.station_key]) { problems.push(`${r.station_key}: listed more than once`); continue; }
    const b = {n: r.name, u: r.bm_units.split(' ').filter(Boolean), lp: r.lead_party, g: r.gsp_group, mw: num(r.export_mw), imw: num(r.import_mw)};
    if (OK.has(r.repd_match)) b.r = {m: r.repd_match, id: r.repd_id, s: r.repd_site.replace(/\s+/g, ' ').trim(), op: r.repd_operator, mw: num(r.repd_mw), st: r.repd_status, ty: r.repd_storage_type, od: r.repd_operational, co: r.county, pc: r.postcode};
    if (OK.has(r.tec_match)) b.t = {m: r.tec_match, id: r.tec_id, p: r.tec_project, c: r.tec_customer, cs: r.tec_connection_site, mw: num(r.tec_mw), st: r.tec_status};
    probable += (r.repd_match === 'probable') + (r.tec_match === 'probable');
    st[r.station_key] = b;
  }
  const js = 'const BATT=' + JSON.stringify(st) + ';' + eol + 'const BATT_META=' + JSON.stringify({...meta, probable}) + ';' + eol;
  return {js, problems, stations: Object.keys(st).length};
}

export function sync() {
  const html = readFileSync(HTML, 'utf8');
  const meta = JSON.parse(readFileSync(join(root, 'data/batteries-meta.json'), 'utf8'));
  const {js, problems, stations} = buildBlock(parseCsv(readFileSync(join(root, 'data/batteries.csv'), 'utf8')), meta, html.includes('\r\n') ? '\r\n' : '\n');
  const m = html.match(BEGIN), e = html.indexOf(END);
  if (!m || e < 0) throw new Error('BATTERIES:BEGIN / BATTERIES:END markers not found in app/index.html');
  const start = m.index + m[0].length, next = html.slice(0, start) + js + html.slice(e);
  return {changed: next !== html, next, problems, stations, write: () => writeFileSync(HTML, next)};
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const check = process.argv.includes('--check'), r = sync();
  for (const p of r.problems) console.warn('warning:', p);
  if (check) {
    if (r.changed) { console.error('app/index.html is out of date with data/batteries.csv: run npm run batteries:sync'); process.exit(1); }
    console.log(`battery facts up to date (${r.stations} stations)`);
  } else {
    if (r.changed) r.write();
    console.log(`${r.changed ? 'updated' : 'no change to'} app/index.html (${r.stations} battery stations)`);
  }
}
