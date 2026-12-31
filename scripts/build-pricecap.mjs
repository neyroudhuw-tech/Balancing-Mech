// Builds data/pricecap.csv from Ofgem's price cap model (the "Default tariff cap level" workbook).
//   npm run pricecap -- <default-tariff-cap-level.xlsx> [source URL]
// Ofgem publishes a new workbook with each cap announcement (late February, May, August and November) on
// https://www.ofgem.gov.uk/energy-regulation/domestic-and-non-domestic/energy-pricing-rules/energy-price-cap/energy-price-cap-default-tariff-levels
// Its sheet "1b Historical level tables" gives the GB average cap for every period since 2017, in £ a year at nil
// consumption and at typical consumption, split by cost allowance. The unit rate is (typical − nil) ÷ typical kWh and
// the standing charge is nil ÷ 365. The typical kWh for each period comes from the workbook's Notes sheet.
// These are before the levelisation allowance (from April 2024), so standing charges come out about 1p a day under
// the rates Ofgem quotes to households. Periods before 1 January 2019 (when the cap began) are left out.
import {readFileSync, writeFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {dirname, join} from 'node:path';
import {createRequire} from 'node:module';
const {unzip} = createRequire(import.meta.url)('../europe.js');

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = join(root, 'data/pricecap.csv');
const MON = {jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12};
const PAY = [['Other Payment Method', 'dd'], ['Standard Credit', 'sc'], ['PPM', 'ppm']];
// Cost allowances grouped for the chart: wholesale (incl. capacity market), networks, policy, operating
// (incl. smart meters, industry, payment method, debt), margin (EBIT and headroom) and adjustments.
const GROUP = {DF: 'wholesale', CM: 'wholesale', NC: 'network', PC: 'policy', AA: 'adjustment', OC: 'operating', SMNCC: 'operating',
  IC: 'operating', PAAC: 'operating', PAP: 'operating', CO: 'operating', DRC: 'operating', EBIT: 'margin', HAP: 'margin'};
const GROUPS = ['wholesale', 'network', 'policy', 'operating', 'margin', 'adjustment'];
export const FIELDS = ['period_start', 'period_end', 'payment', 'fuel', 'typical_kwh', 'bill_gbp', 'standing_gbp', 'unit_p_kwh', 'standing_p_day',
  ...GROUPS.map(g => g + '_gbp'), 'vat_gbp', 'source'];

const xmlText = s => s.replace(/<[^>]+>/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
const colNo = ref => [...ref.replace(/\d+/g, '')].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0) - 1;

// Reads every sheet of a workbook into {name: [[cell, ...], ...]} (rows and columns from 0). max: bytes unpacked in all;
// only: just these sheets (some of Ofgem's workbooks are very large)
export function readXlsx(buf, {max, only} = {}) {
  const files = Object.fromEntries(unzip(buf, max).map(f => [f.name, f.data.toString('utf8')]));
  const strings = [...(files['xl/sharedStrings.xml'] || '').matchAll(/<si>([\s\S]*?)<\/si>/g)].map(m => xmlText(m[1].replace(/<rPh[\s\S]*?<\/rPh>/g, '')));
  const rels = Object.fromEntries([...files['xl/_rels/workbook.xml.rels'].matchAll(/<Relationship\b[^>]*>/g)].map(m => [m[0].match(/Id="([^"]+)"/)[1], m[0].match(/Target="([^"]+)"/)[1]]));
  const out = {};
  for (const m of files['xl/workbook.xml'].matchAll(/<sheet\b[^>]*>/g)) {
    const name = xmlText(m[0].match(/name="([^"]+)"/)[1]), rid = m[0].match(/r:id="([^"]+)"/)[1];
    const path = 'xl/' + rels[rid].replace(/^\/?xl\//, ''), xml = files[path];
    if (!xml || only && !only.includes(name)) continue;
    const rows = [];
    for (const c of xml.matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const ref = c[1].match(/r="([A-Z]+)(\d+)"/); if (!ref || !c[2]) continue;
      const t = (c[1].match(/t="([^"]+)"/) || [])[1], v = (c[2].match(/<v>([\s\S]*?)<\/v>/) || [])[1];
      let val;
      if (t === 's') val = strings[+v];
      else if (t === 'inlineStr') val = xmlText((c[2].match(/<is>([\s\S]*?)<\/is>/) || ['', ''])[1]);
      else if (t === 'str' || t === 'e') val = v == null ? null : xmlText(v);
      else if (t === 'b') val = v === '1';
      else val = v == null ? null : Number(v);
      (rows[+ref[2] - 1] ||= [])[colNo(ref[1])] = val;
    }
    out[name] = rows;
  }
  return out;
}

const iso = (y, m, d = 1) => `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
const lastDay = (y, m) => new Date(Date.UTC(y, m, 0)).getUTCDate();
// "Apr 2019 - Sep 2019" → ['2019-04-01', '2019-09-30']
export function period(h) {
  const m = String(h).match(/^\s*([A-Za-z]+)\s+(\d{4})\s*-\s*([A-Za-z]+)\s+(\d{4})\s*$/);
  if (!m) return null;
  const a = MON[m[1].slice(0, 3).toLowerCase()], b = MON[m[3].slice(0, 3).toLowerCase()];
  return a && b ? [iso(+m[2], a), iso(+m[4], b, lastDay(+m[4], b))] : null;
}

// Typical consumption (kWh) by date, from the Notes sheet: [[from, elec, gas], ...]
export function typical(notes) {
  const i = notes.findIndex(r => r?.some(c => typeof c === 'string' && /Typical consumption \(MWh\) effective dates/i.test(c)));
  if (i < 0) throw new Error('Notes sheet: typical consumption table not found');
  const hdr = notes[i + 1], el = notes.slice(i + 2, i + 8).find(r => r?.some(c => /Electricity - Single-Rate/i.test(c || ''))),
    gas = notes.slice(i + 2, i + 8).find(r => r?.some(c => /^Gas$/i.test(String(c || '').trim())));
  if (!hdr || !el || !gas) throw new Error('Notes sheet: typical consumption rows not found');
  const out = [];
  hdr.forEach((h, j) => {
    const m = typeof h === 'string' && h.match(/([A-Za-z]+)\s+(\d{4})/);
    if (m && MON[m[1].slice(0, 3).toLowerCase()] && typeof el[j] === 'number') out.push([iso(+m[2], MON[m[1].slice(0, 3).toLowerCase()]), el[j] * 1000, gas[j] * 1000]);
  });
  if (!out.length) throw new Error('Notes sheet: no typical consumption values');
  return out.sort((a, b) => a[0] < b[0] ? -1 : 1);
}

const r2 = (v, d = 2) => Math.round(v * 10 ** d) / 10 ** d;
export function build(book, source = '') {
  const sh = book['1b Historical level tables'], notes = book['Notes'];
  if (!sh || !notes) throw new Error('not a Default tariff cap level workbook (sheets "1b Historical level tables" and "Notes" not found)');
  const tdcv = typical(notes);
  const kwhAt = (d, fuel) => { let k = null; for (const t of tdcv) if (t[0] <= d) k = fuel === 'elec' ? t[1] : t[2]; return k ?? (fuel === 'elec' ? tdcv[0][1] : tdcv[0][2]); };
  const label = (r, j) => typeof sh[r]?.[j] === 'string' ? sh[r][j].trim() : null;
  const rows = [];
  for (const [name, pay] of PAY) {
    const top = sh.findIndex(r => r?.some(c => typeof c === 'string' && c.trim() === name));
    if (top < 0) throw new Error(`payment block "${name}" not found`);
    const fuelRow = sh.slice(top, top + 6).findIndex(r => r?.some(c => /Electricity: Single-Rate/i.test(c || ''))) + top;
    const elCol = sh[fuelRow].findIndex(c => /Electricity: Single-Rate/i.test(c || '')), gasCol = sh[fuelRow].findIndex(c => /^Gas$/i.test(String(c || '').trim()));
    if (elCol < 0 || gasCol < 0) throw new Error(`${name}: fuel headings not found`);
    for (const [fuel, col] of [['elec', elCol], ['gas', gasCol]]) {
      const block = kind => {
        const h = sh.findIndex((r, i) => i > top && i < top + 60 && label(i, col) === kind);
        if (h < 0) throw new Error(`${name} ${fuel}: "${kind}" table not found`);
        const heads = [];
        for (let j = col + 1; j < col + 40; j++) { const p = period(sh[h][j]); if (p) heads.push([j, p]); else if (typeof sh[h][j] === 'string' && heads.length) break; }
        const data = {};
        for (let i = h + 1; i < h + 25; i++) { const l = label(i, col); if (!l) continue; data[l] = i; if (l === 'Total inc VAT') break; }
        if (!data['Total inc VAT'] || !data['Total_GB average']) throw new Error(`${name} ${fuel} ${kind}: totals not found`);
        return {heads, data};
      };
      const nil = block('Nil consumption'), typ = block('Typical consumption');
      const val = (b, l, j) => { const v = sh[b.data[l]]?.[j]; return typeof v === 'number' ? v : 0; };
      for (const [j, [from, to]] of typ.heads) {
        if (to < '2019-01-01') continue;
        const nj = nil.heads.find(h => h[1][0] === from)?.[0];
        if (nj == null) throw new Error(`${name} ${fuel}: no nil consumption level for ${from}`);
        const start = from < '2019-01-01' ? '2019-01-01' : from, kwh = kwhAt(start, fuel);
        const bill = val(typ, 'Total inc VAT', j), sc = val(nil, 'Total inc VAT', nj);
        const g = Object.fromEntries(GROUPS.map(k => [k, 0]));
        for (const [l, k] of Object.entries(GROUP)) if (typ.data[l]) g[k] += val(typ, l, j);
        rows.push({period_start: start, period_end: to, payment: pay, fuel, typical_kwh: kwh, bill_gbp: r2(bill), standing_gbp: r2(sc),
          unit_p_kwh: r2((bill - sc) / kwh * 100, 3), standing_p_day: r2(sc / 365 * 100, 3),
          ...Object.fromEntries(GROUPS.map(k => [k + '_gbp', r2(g[k])])), vat_gbp: r2(bill - val(typ, 'Total_GB average', j)), source});
      }
    }
  }
  if (!rows.length) throw new Error('no periods found');
  return rows;
}

export const toCsv = rows => [FIELDS.join(','), ...rows.map(r => FIELDS.map(f => /[",\n]/.test(String(r[f])) ? `"${String(r[f]).replace(/"/g, '""')}"` : r[f]).join(','))].join('\n') + '\n';

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const [file, url = ''] = process.argv.slice(2);
  if (!file) { console.error('usage: npm run pricecap -- <default-tariff-cap-level.xlsx> [source URL]'); process.exit(1); }
  const rows = build(readXlsx(readFileSync(file)), url);
  writeFileSync(OUT, toCsv(rows));
  const periods = [...new Set(rows.map(r => r.period_start))];
  console.log(`wrote data/pricecap.csv: ${rows.length} rows, ${periods.length} periods, ${periods[0]} to ${rows.at(-1).period_end}. Now run npm run pricecap:sync`);
}
