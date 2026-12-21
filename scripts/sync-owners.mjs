// Rebuilds the owner map inside app/index.html from data/owners.csv.
//   npm run owners          rewrite the block
//   npm run owners -- --check   fail if the block is out of date (used by the tests)
import {readFileSync, writeFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {dirname, join} from 'node:path';
import {readLog, checkLog} from './owner-log.mjs';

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

// effective_from / effective_to (YYYY-MM-DD, either may be blank) date a stake: a row with neither is the ownership
// as recorded, with no date. Shares must add to 1 on every date a dated row starts or ends, and among undated rows.
const ISO = /^\d{4}-\d\d-\d\d$/;
// log: data/owners-changes.csv rows (WP-025). The page gets each row's source and note (OWNER_REF, in the same order
// as OWNERS), the change history (OWNER_LOG) and the edition (OWNER_ED: the latest change's date and the row count).
export function buildBlock(records, eol = '\n', log = []) {
  const owners = {}, names = {}, viaLead = new Set(), src = {}, ref = {}, rowsBy = {}, problems = [];
  for (const r of records) {
    const k = r.station_key, share = Number(r.share), from = r.effective_from || '', to = r.effective_to || '';
    if (!k || !r.owner_group) { problems.push(`missing key or owner: ${JSON.stringify(r)}`); continue; }
    if (!(share > 0 && share <= 1)) problems.push(`${k}: share ${r.share} is not between 0 and 1`);
    for (const [n, d] of [['effective_from', from], ['effective_to', to]]) if (d && !ISO.test(d)) problems.push(`${k}: ${n} ${d} is not YYYY-MM-DD`);
    if (from && to && from > to) problems.push(`${k}: effective_from ${from} is after effective_to ${to}`);
    (owners[k] ||= []).push(from || to ? [r.owner_group, share, from, to] : [r.owner_group, share]);
    (ref[k] ||= []).push([r.source || '', r.note || '']);
    (rowsBy[k] ||= []).push({share, from, to});
    if (r.station && !names[k]) names[k] = r.station;
    if (/^lead/i.test(r.basis)) viaLead.add(k);
    if (r.source && /^https?:\/\//.test(r.source) && !src[k]) src[k] = r.source;
  }
  for (const [k, list] of Object.entries(rowsBy)) {
    const dated = list.filter(x => x.from || x.to), plain = list.filter(x => !x.from && !x.to);
    const check = (L, when) => { const t = L.reduce((a, x) => a + x.share, 0); if (Math.abs(t - 1) > 0.001) problems.push(`${k}: shares add up to ${t.toFixed(3)}${when}, not 1`); };
    if (!dated.length) { check(plain, ''); continue; }
    if (plain.length) problems.push(`${k}: mixes dated and undated rows; date them all`);
    const days = [...new Set(dated.flatMap(x => [x.from, x.to]).filter(Boolean))].sort();
    for (const d of days) check(dated.filter(x => (!x.from || x.from <= d) && (!x.to || d <= x.to)), ` on ${d}`);
  }
  const js = 'const OWNERS=' + JSON.stringify(owners) + ';' + eol
    + 'for(const [k,v] of Object.entries(' + JSON.stringify(names) + '))if(!NAMES[k])NAMES[k]=v;' + eol
    + 'const OWNER_VIA_LEAD=new Set(' + JSON.stringify([...viaLead].sort()) + ');' + eol
    + 'const OWNER_SRC=' + JSON.stringify(src) + ';' + eol
    + 'const OWNER_REF=' + JSON.stringify(ref) + ';' + eol
    + 'const OWNER_LOG=' + JSON.stringify(log.map(e => [e.date, e.change, e.station_key, e.owner_group, e.effective_from || '', Number(e.share), e.basis, e.source, e.effective_to || '', e.by, e.reason])) + ';' + eol
    + 'const OWNER_ED=' + JSON.stringify({d: log.length ? log[log.length - 1].date : '', rows: records.length, changes: log.length}) + ';' + eol;
  return {js, problems, stations: Object.keys(owners).length};
}

export function sync({check = false} = {}) {
  const html = readFileSync(HTML, 'utf8');
  const records = parseCsv(readFileSync(CSV, 'utf8')), log = readLog();
  const {js, problems, stations} = buildBlock(records, html.includes('\r\n') ? '\r\n' : '\n', log);
  problems.push(...checkLog(log, records).problems);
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
