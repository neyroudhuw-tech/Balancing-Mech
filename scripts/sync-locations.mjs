// Rebuilds the station location map inside app/index.html from data/locations.csv.
//   npm run locations              rewrite the block
//   npm run locations -- --check   fail if the block is out of date (used by the tests)
import {readFileSync, writeFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {dirname, join} from 'node:path';
import {parseCsv} from './sync-owners.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const CSV = join(root, 'data/locations.csv');
const HTML = join(root, 'app/index.html');
const BEGIN = /\/\* LOCATIONS:BEGIN[^*]*\*\/\r?\n/;
const END = '/* LOCATIONS:END */';
// Roughly GB plus its offshore wind zones
const BOX = {lat: [49.8, 61], lon: [-8.7, 2.7]};

export function buildBlock(records, eol = '\n') {
  const loc = {}, approx = [], repd = [], names = {}, problems = [];
  for (const r of records) {
    const k = r.station_key, lat = Number(r.lat), lon = Number(r.lon);
    if (!k) { problems.push(`missing station_key: ${JSON.stringify(r)}`); continue; }
    if (loc[k]) { problems.push(`${k}: listed more than once`); continue; }
    if (!(lat >= BOX.lat[0] && lat <= BOX.lat[1] && lon >= BOX.lon[0] && lon <= BOX.lon[1])) { problems.push(`${k}: ${r.lat}, ${r.lon} is outside GB`); continue; }
    if (!['site', 'approximate'].includes(r.basis)) problems.push(`${k}: basis "${r.basis}" should be site or approximate`);
    loc[k] = [+lat.toFixed(4), +lon.toFixed(4)];
    if (r.basis === 'approximate') approx.push(k);
    if (/^REPD /.test(r.source || '')) repd.push(k);
    // used only where Elexon's own unit name is just a code; skip combined names ("A, B and C")
    if (r.name && !r.name.includes(',')) names[k] = r.name.trim();
  }
  const js = 'const LOC=' + JSON.stringify(loc) + ';' + eol
    + 'const LOC_APPROX=new Set(' + JSON.stringify(approx.sort()) + ');' + eol
    + 'const LOC_REPD=new Set(' + JSON.stringify(repd.sort()) + ');' + eol
    + 'const LOC_NAMES=' + JSON.stringify(names) + ';' + eol;
  return {js, problems, stations: Object.keys(loc).length};
}

export function sync({check = false} = {}) {
  const html = readFileSync(HTML, 'utf8');
  const {js, problems, stations} = buildBlock(parseCsv(readFileSync(CSV, 'utf8')), html.includes('\r\n') ? '\r\n' : '\n');
  const m = html.match(BEGIN); const e = html.indexOf(END);
  if (!m || e < 0) throw new Error('LOCATIONS:BEGIN / LOCATIONS:END markers not found in app/index.html');
  const start = m.index + m[0].length;
  const next = html.slice(0, start) + js + html.slice(e);
  return {changed: next !== html, next, problems, stations, write: () => writeFileSync(HTML, next)};
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const check = process.argv.includes('--check');
  const r = sync({check});
  for (const p of r.problems) console.warn('warning:', p);
  if (check) {
    if (r.changed) { console.error('app/index.html is out of date with data/locations.csv: run npm run locations'); process.exit(1); }
    console.log(`location map up to date (${r.stations} stations)`);
  } else {
    if (r.changed) r.write();
    console.log(`${r.changed ? 'updated' : 'no change to'} app/index.html (${r.stations} stations)`);
  }
}
