// Rebuilds the price cap block (CAP) inside app/index.html from data/pricecap.csv.
//   npm run pricecap:sync              rewrite the block
//   npm run pricecap:sync -- --check   fail if the block is out of date (used by the tests)
// data/pricecap.csv comes from Ofgem's price cap model: see scripts/build-pricecap.mjs.
import {readFileSync, writeFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {dirname, join} from 'node:path';
import {parseCsv} from './sync-owners.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const CSV = join(root, 'data/pricecap.csv');
const HTML = join(root, 'app/index.html');
const BEGIN = /\/\* PRICECAP:BEGIN[^*]*\*\/\r?\n/;
const END = '/* PRICECAP:END */';
const DATE = /^\d{4}-\d\d-\d\d$/;
const NUM = ['typical_kwh', 'bill_gbp', 'standing_gbp', 'unit_p_kwh', 'standing_p_day', 'wholesale_gbp', 'network_gbp', 'policy_gbp', 'operating_gbp', 'margin_gbp', 'adjustment_gbp', 'vat_gbp'];

export function buildBlock(records, eol = '\n') {
  const problems = [], rows = [], seen = new Set(), srcs = new Set();
  for (const r of records) {
    const id = `${r.period_start} ${r.payment} ${r.fuel}`;
    if (!DATE.test(r.period_start) || !DATE.test(r.period_end) || r.period_end < r.period_start) { problems.push(`${id}: bad dates`); continue; }
    if (!['dd', 'sc', 'ppm'].includes(r.payment)) { problems.push(`${id}: payment must be dd, sc or ppm`); continue; }
    if (!['elec', 'gas'].includes(r.fuel)) { problems.push(`${id}: fuel must be elec or gas`); continue; }
    if (seen.has(id)) problems.push(`${id}: duplicate`);
    seen.add(id);
    const v = NUM.map(k => Number(r[k]));
    if (v.some(x => !Number.isFinite(x))) { problems.push(`${id}: a number is missing`); continue; }
    if (!(v[3] > 0 && v[4] > 0)) problems.push(`${id}: unit rate and standing charge should be above 0`);
    const parts = v.slice(5).reduce((a, b) => a + b, 0);
    if (Math.abs(parts - v[1]) > 1) problems.push(`${id}: parts add to £${parts.toFixed(2)}, bill is £${v[1]}`);
    if (r.source) srcs.add(r.source);
    rows.push([r.period_start, r.period_end, r.payment, r.fuel, ...v]);
  }
  rows.sort((a, b) => a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0);
  if (!rows.length) problems.push('no rows');
  return {js: 'const CAP=' + JSON.stringify({src: [...srcs], rows}) + ';' + eol, problems, n: rows.length,
    last: rows.length ? rows.at(-1)[1] : ''};
}

export function sync() {
  const html = readFileSync(HTML, 'utf8');
  const {js, problems, n, last} = buildBlock(parseCsv(readFileSync(CSV, 'utf8')), html.includes('\r\n') ? '\r\n' : '\n');
  const m = html.match(BEGIN), e = html.indexOf(END);
  if (!m || e < 0) throw new Error('PRICECAP:BEGIN / PRICECAP:END markers not found in app/index.html');
  const next = html.slice(0, m.index + m[0].length) + js + html.slice(e);
  return {changed: next !== html, problems, n, last, write: () => writeFileSync(HTML, next)};
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const r = sync();
  for (const p of r.problems) console.warn('warning:', p);
  if (process.argv.includes('--check')) {
    if (r.changed) { console.error('app/index.html is out of date with data/pricecap.csv: run npm run pricecap:sync'); process.exit(1); }
    console.log(`Price cap up to date (${r.n} rows, to ${r.last})`);
  } else { if (r.changed) r.write(); console.log(`${r.changed ? 'updated' : 'no change to'} app/index.html (${r.n} rows, to ${r.last})`); }
}
