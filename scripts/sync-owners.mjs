// Rebuilds the owner map inside app/index.html from data/owners.csv.
//   npm run owners          rewrite the block
//   npm run owners -- --check   fail if the block is out of date (used by the tests)
import {readFileSync, writeFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {dirname, join} from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const CSV = join(root, 'data/owners.csv');
const HTML = join(root, 'app/index.html');
// \r?\n: on Windows, git checks the page out with CRLF line endings
const BEGIN = /\/\* OWNERS:BEGIN[^*]*\*\/\r?\n/;
const END = '/* OWNERS:END */';

export function parseCsv(text) {
  const rows = []; let row = [], cell = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; }
      else if (c === '"') q = false;
      else cell += c;
    } else if (c === '"') q = true;
    else if (c === ',') { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(cell); cell = '';
      if (row.some(v => v !== '')) rows.push(row);
      row = [];
    } else cell += c;
  }
  row.push(cell); if (row.some(v => v !== '')) rows.push(row);
  const [head, ...body] = rows;
  return body.map(r => Object.fromEntries(head.map((h, i) => [h.trim(), (r[i] ?? '').trim()])));
}

export function buildBlock(records, eol = '\n') {
  const owners = {}, names = {}, viaLead = new Set(), problems = [];
  for (const r of records) {
    const k = r.station_key, share = Number(r.share);
    if (!k || !r.owner_group) { problems.push(`missing key or owner: ${JSON.stringify(r)}`); continue; }
    if (!(share > 0 && share <= 1)) problems.push(`${k}: share ${r.share} is not between 0 and 1`);
    (owners[k] ||= []).push([r.owner_group, share]);
    if (r.station && !names[k]) names[k] = r.station;
    if (/^lead/i.test(r.basis)) viaLead.add(k);
  }
  for (const [k, list] of Object.entries(owners)) {
    const t = list.reduce((a, [, s]) => a + s, 0);
    if (Math.abs(t - 1) > 0.001) problems.push(`${k}: shares add up to ${t.toFixed(3)}, not 1`);
  }
  const js = 'const OWNERS=' + JSON.stringify(owners) + ';' + eol
    + 'for(const [k,v] of Object.entries(' + JSON.stringify(names) + '))if(!NAMES[k])NAMES[k]=v;' + eol
    + 'const OWNER_VIA_LEAD=new Set(' + JSON.stringify([...viaLead].sort()) + ');' + eol;
  return {js, problems, stations: Object.keys(owners).length};
}

export function sync({check = false} = {}) {
  const html = readFileSync(HTML, 'utf8');
  const {js, problems, stations} = buildBlock(parseCsv(readFileSync(CSV, 'utf8')), html.includes('\r\n') ? '\r\n' : '\n');
  const m = html.match(BEGIN); const e = html.indexOf(END);
  if (!m || e < 0) throw new Error('OWNERS:BEGIN / OWNERS:END markers not found in app/index.html');
  const start = m.index + m[0].length;
  const next = html.slice(0, start) + js + html.slice(e);
  return {changed: next !== html, next, problems, stations, write: () => writeFileSync(HTML, next)};
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const check = process.argv.includes('--check');
  const r = sync({check});
  for (const p of r.problems) console.warn('warning:', p);
  if (check) {
    if (r.changed) { console.error('app/index.html is out of date with data/owners.csv: run npm run owners'); process.exit(1); }
    console.log(`owner map up to date (${r.stations} stations)`);
  } else {
    if (r.changed) r.write();
    console.log(`${r.changed ? 'updated' : 'no change to'} app/index.html (${r.stations} stations)`);
  }
}
