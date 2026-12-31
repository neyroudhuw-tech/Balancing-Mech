// Builds data/bills-base.csv: what a household electricity bill is made of this financial year, cost by cost, from
// Ofgem's price cap workbooks (single-rate meter, direct debit, average of Great Britain's 14 regions, before VAT).
//   npm run bills -- <default-tariff-cap-level.xlsx> <annex 2 wholesale.xlsx> <annex 3 network electricity.xlsx> <annex 4 policy.xlsx> [year]
// Ofgem publishes them with each cap announcement, on the "Energy price cap (default tariff) levels" and "Energy price
// cap (default tariff) policy" pages. Each cost gets a yearly amount per customer (fixed) and an amount per MWh used,
// for the four quarters of the financial year. A quarter an annex does not cover yet takes the quarter before, and the
// result must add up to the cap's own total, or this stops. Then run npm run bills:sync.
import {readFileSync, writeFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {dirname, join} from 'node:path';
import {readXlsx, typical} from './build-pricecap.mjs';

const OUT = join(dirname(fileURLToPath(import.meta.url)), '..', 'data/bills-base.csv');
export const BASE_HEAD = ['item', 'part', 'unit', 'q1', 'q2', 'q3', 'q4', 'from'];
const num = v => typeof v === 'number' ? v : 0, txt = v => typeof v === 'string' ? v.trim() : '';
const mean = a => a.reduce((s, x) => s + x, 0) / a.length;
const MON = {jan: 1, apr: 4, jul: 7, oct: 10};
// "July 2026 - September 2026" or "Jul 2026 - Sept 2026" → '2026-7'
const start = h => { const m = txt(h).match(/^([A-Za-z]{3})[a-z]*\s+(\d{4})\s*[-–]/); return m && MON[m[1].toLowerCase()] ? `${m[2]}-${MON[m[1].toLowerCase()]}` : null; };

// the column of each quarter in a sheet: the row of period headings holding all of them, or as many as there are
function columns(sheet, want) {
  let best = [];
  for (const r of sheet.slice(0, 40)) { if (!r) continue; const c = want.map(q => r.findIndex(h => start(h) === q)); if (c.filter(x => x >= 0).length > best.filter(x => x >= 0).length) best = c; }
  if (!best.length || best[0] < 0) throw new Error('no column for ' + want[0]);
  return best;
}
// the average of the 14 regions, from the first row with these headings on
function regions(sheet, cols, from) {
  return cols.map(c => c < 0 ? NaN : mean(Array.from({length: 14}, (_, i) => num(sheet[from + i]?.[c]))));
}
const fill = a => a.map((v, i) => Number.isFinite(v) ? v : a.slice(0, i).reverse().find(Number.isFinite));

export function build(cap, fuel, net, pol, year) {
  const want = [`${year}-4`, `${year}-7`, `${year}-10`, `${year + 1}-1`], out = [];
  const add = (item, part, v, from) => out.push([item, part, part === 'fixed' ? 'GBP a year' : 'GBP per MWh', ...v.map(x => +x.toFixed(4)), from]);
  // the cap itself: every allowance at nil and at typical use
  const sh = cap['1b Historical level tables'], tdcv = typical(cap.Notes), top = sh.findIndex(r => r?.some(c => txt(c) === 'Other Payment Method'));
  const kwh = want.map(q => { const [y, m] = q.split('-'), d = `${y}-${m.padStart(2, '0')}-01`; return tdcv.filter(t => t[0] <= d).at(-1)[1]; });
  const table = kind => {
    const h = sh.findIndex((r, i) => i > top && r?.some(c => txt(c) === kind)), col = sh[h].findIndex(c => txt(c) === kind), cols = want.map(q => sh[h].findIndex((x, j) => j > col && j < col + 31 && start(x) === q));
    if (cols.some(c => c < 0)) throw new Error('the cap level workbook does not cover ' + want.join(', '));
    const o = {}; for (let i = h + 1; i < h + 20; i++) { const l = txt(sh[i]?.[col]); if (l) o[l] = cols.map(c => num(sh[i][c])); if (l === 'Total_GB average') break; }
    return o;
  };
  const nil = table('Nil consumption'), typ = table('Typical consumption'), per = l => typ[l].map((v, i) => (v - nil[l][i]) / kwh[i] * 1e3);
  const sum = (ls, f) => want.map((_, i) => ls.reduce((s, l) => s + f(l)[i], 0));
  // wholesale: fuel, the timing allowance and Contracts for Difference (annex 2)
  const a1 = fuel['1a Wholesale allowance'], c1 = columns(a1, want), rowOf = (s, re, from = 0) => s.findIndex((r, i) => i >= from && r?.some(c => re.test(txt(c))));
  const rows = a1.map((r, i) => txt(r?.[1]) === 'Electricity' && /Single-Rate/.test(txt(r[2])) ? i : -1).filter(i => i >= 0);
  const each = i => regions(a1, c1, i).map((v, q) => v / kwh[q] * 1e3);
  const F = each(rows[0]), B = each(rows[1]), C = each(rows[2]), src2 = 'Ofgem cap, annex 2';
  add('wholesale', 'mwh', F, src2); add('timing', 'mwh', B, src2); add('cfd', 'mwh', C, src2);
  if (per('DF').some((v, i) => Math.abs(v - F[i] - B[i] - C[i]) > .05)) throw new Error('wholesale parts do not add up to the cap');
  add('cm', 'mwh', per('CM'), 'Ofgem cap level');
  // the price behind the fuel allowance, at the transmission system
  const b1 = fuel['1b Direct Fuel Cost Component'], ix = rowOf(b1, /^£\/MWh at transmission system$/), cb = columns(b1, want);
  add('index', 'mwh', cb.map(c => num(b1[ix][c])), src2);
  // networks (annex 3): the yearly part and the part by use
  const N = (name, nilToo) => { const s = net[name], c = columns(s, want), f = rowOf(s, /^Eastern$/), g = f + 14; const a = nilToo ? fill(regions(s, c, f)) : [0, 0, 0, 0], b = fill(regions(s, c, nilToo ? g : f)); return [a, b]; };
  const fix = v => v.map((x, i) => x || v[i - 1] || v[i - 2]); // a quarter not published yet is blank or zero
  for (const [item, name, n] of [['transmission', '2a TNUoS', 1], ['distribution', '2b DUoS', 1], ['balancing', '2c BSUoS', 0]]) {
    let [a, b] = N(name, n); if (n) a = fix(a); b = fix(b);
    if (n) add(item, 'fixed', a, 'Ofgem cap, annex 3');
    add(item, 'mwh', b.map((v, i) => (v - a[i]) / kwh[i] * 1e3), 'Ofgem cap, annex 3');
  }
  // policy costs (annex 4)
  const p1 = pol['1a Policy Cost Allowance'], cp = columns(p1, want), el = p1.findIndex(r => txt(r?.[1]).startsWith('Electricity - Single-Rate') && txt(r[2]) === 'RO');
  const line = (re, unit) => { for (let i = el; i < el + 10; i++) if (re.test(txt(p1[i]?.[2])) && txt(p1[i][3]) === unit) return fix(cp.map(c => c < 0 ? 0 : num(p1[i][c]))); throw new Error('policy line not found: ' + re); };
  const M = '£/MWh supplied', src4 = 'Ofgem cap, annex 4';
  add('ro', 'mwh', line(/^RO/, M), src4); add('fit', 'mwh', line(/^FiT/i, M), src4); add('whd', 'fixed', line(/^WHD/, '£/customer'), src4); add('whd', 'mwh', line(/^WHD/, M), src4);
  add('scot', 'mwh', line(/^AAHEDC/, M), src4); add('ncc', 'mwh', line(/^NCC/, M), src4); add('rab', 'mwh', line(/^nRAB/, M), src4);
  // the supplier's own costs and margin
  const OP = ['OC', 'SMNCC', 'IC', 'PAAC', 'PAP', 'CO', 'DRC'], MA = ['EBIT', 'HAP'];
  for (const [item, L] of [['supplier', OP], ['margin', MA]]) { add(item, 'fixed', sum(L, l => nil[l]), 'Ofgem cap level'); add(item, 'mwh', sum(L, per), 'Ofgem cap level'); }
  // it must come back to the cap's own total, within 10p
  want.forEach((q, i) => {
    const t = out.filter(r => r[0] !== 'index').reduce((s, r) => s + (r[1] === 'fixed' ? r[3 + i] : r[3 + i] * kwh[i] / 1e3), 0);
    if (Math.abs(t - typ['Total_GB average'][i]) > .1) throw new Error(`${q}: the parts add up to £${t.toFixed(2)}, the cap says £${typ['Total_GB average'][i].toFixed(2)}`);
  });
  return out;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const [a, b, c, d, y = '2026'] = process.argv.slice(2);
  if (!d) { console.error('usage: npm run bills -- <cap level.xlsx> <annex 2.xlsx> <annex 3.xlsx> <annex 4.xlsx> [year]'); process.exit(1); }
  const read = (f, only) => readXlsx(readFileSync(f), {max: 4e8, only});
  const rows = build(read(a, ['1b Historical level tables', 'Notes']), read(b, ['1a Wholesale allowance', '1b Direct Fuel Cost Component']), read(c, ['2a TNUoS', '2b DUoS', '2c BSUoS']), read(d, ['1a Policy Cost Allowance']), +y);
  writeFileSync(OUT, [BASE_HEAD, ...rows].map(r => r.map(v => /[",]/.test(v) ? `"${v}"` : v).join(',')).join('\n') + '\n');
  console.log(`wrote data/bills-base.csv: ${rows.length} rows for ${y}/${+y - 1999}. Now run npm run bills:sync`);
}
