// Writes the bill outlook's inputs (BILLS) into app/index.html from data/bills-base.csv, data/bills.csv and data/bills-sources.csv.
//   npm run bills:sync              rewrite the block
//   npm run bills:sync -- --check   fail if the block is out of date (used by the tests)
// data/bills-base.csv comes from Ofgem's workbooks (scripts/build-bills.mjs). data/bills.csv is kept by hand: one row per
// published forecast and case, with its source. The sums are in the page (billRun).
import {readFileSync, writeFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {dirname, join} from 'node:path';
import {parseCsv} from './sync-owners.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const HTML = join(root, 'app/index.html');
const BEGIN = /\/\* BILLS:BEGIN[^*]*\*\/\r?\n/, END = '/* BILLS:END */';
const YEARS = [2026, 2027, 2028, 2029, 2030, 2031, 2032];
export const load = () => ['bills-base', 'bills', 'bills-sources'].map(f => parseCsv(readFileSync(join(root, `data/${f}.csv`), 'utf8')));

export function buildBlock(base, rows, sources, eol = '\n') {
  const problems = [], B = {}, d = {}, src = {}, used = new Set(['ofgem']);
  for (const r of base) {
    const v = [r.q1, r.q2, r.q3, r.q4].map(Number);
    if (!['fixed', 'mwh'].includes(r.part) || v.some((x, i) => r[`q${i + 1}`] === '' || !Number.isFinite(x))) { problems.push(`base ${r.item} ${r.part}: a number is missing`); continue; }
    (B[r.item] ||= {})[r.part === 'fixed' ? 'f' : 'm'] = v;
  }
  for (const s of sources) {
    if (!/^https:\/\//.test(s.url)) problems.push(`source ${s.id}: needs a link`);
    if (!s.licence) problems.push(`source ${s.id}: needs a licence`);
    src[s.id] = [s.name, s.date, s.url, s.licence, s.used_for];
  }
  for (const r of rows) {
    const id = r.key + (r.case ? '|' + r.case : ''), v = YEARS.map(y => r[y] === '' || r[y] == null ? null : Number(r[y]));
    if (d[id]) problems.push(`${id}: listed twice`);
    if (v.some(x => x !== null && !Number.isFinite(x)) || v.every(x => x === null)) problems.push(`${id}: not a number`);
    for (const s of r.source.split(' ')) { used.add(s); if (!src[s]) problems.push(`${id}: no source called "${s}"`); }
    d[id] = v;
  }
  for (const s of Object.keys(src)) if (!used.has(s)) problems.push(`source ${s}: not used`);
  // OBR's levies, with the smaller ones it lists beside these, must come to its published total within rounding
  const L = ['ro', 'cfd', 'cm', 'whd', 'rab'];
  if (d.levy_total) YEARS.slice(0, 6).forEach((y, i) => { const t = L.reduce((a, k) => a + (d['levy_' + k]?.[i] || 0), 0); if (Math.abs(t - d.levy_total[i]) > .45) problems.push(`levies in ${y}: £${t.toFixed(1)}bn against OBR's total of £${d.levy_total[i]}bn`); });
  return {js: 'const BILLS=' + JSON.stringify({base: B, d, src}) + ';' + eol, problems, n: rows.length};
}

export function sync() {
  const html = readFileSync(HTML, 'utf8'), {js, problems, n} = buildBlock(...load(), html.includes('\r\n') ? '\r\n' : '\n');
  const m = html.match(BEGIN), e = html.indexOf(END);
  if (!m || e < 0) throw new Error('BILLS:BEGIN / BILLS:END markers not found in app/index.html');
  const next = html.slice(0, m.index + m[0].length) + js + html.slice(e);
  return {changed: next !== html, problems, n, write: () => writeFileSync(HTML, next)};
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const r = sync();
  for (const p of r.problems) console.warn('warning:', p);
  if (process.argv.includes('--check')) {
    if (r.changed) { console.error('app/index.html is out of date with data/bills*.csv: run npm run bills:sync'); process.exit(1); }
    console.log(`Bill outlook up to date (${r.n} rows)`);
  } else { if (r.changed) r.write(); console.log(`${r.changed ? 'updated' : 'no change to'} app/index.html (${r.n} rows)`); }
}
