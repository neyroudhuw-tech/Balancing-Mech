// The Gas link page's daily figures: how the GB power price moves with the gas price, one row per gas day since
// 1 January 2019, kept as gaslink.csv on the `snapshots` branch (.github/workflows/snapshot.yml runs this).
//
//   node scripts/gaslink-daily.mjs <gaslink.csv> [all]
//
// Sources: Elexon's market index price (APXMIDP) and generation by fuel (FUELHH), and the System Average Price of gas
// (SAP) that ONS publishes from National Gas data. ONS gives the workbook a new name with every release, so its page is
// read for the latest link. A gas day runs from 05:00 to 05:00 London time, so half-hours are put in the gas day they
// fall in. With no file yet, it starts from data/gas-link.csv (the copy the page falls back on). Each run redoes the
// last REDO days and every earlier day still waiting for its gas price; `all` rebuilds the lot (about two minutes).
import {readFileSync, writeFileSync, existsSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {readXlsx} from './build-pricecap.mjs';
import {warn} from './snapshot-daily.mjs';

export const FROM = '2019-01-01', REDO = 7, HEAD = ['date', 'half_hours', 'power_gbp_mwh', 'gas_gbp_mwh', 'below_fuel_54', 'below_fuel_50', 'wind_mw', 'gas_mw', 'generation_mw', 'imports_mw'];
// share of the gas's energy (gross, as gas is priced) a plant turns into power: a very efficient one, and a typical newer one
export const EFF = [0.54, 0.5];
const API = 'https://data.elexon.co.uk/bmrs/api/v1', ONS = 'https://www.ons.gov.uk';
const ONS_PAGE = ONS + '/economy/economicoutputandproductivity/output/datasets/systemaveragepricesapofgas';
const shift = (d, n) => { const x = new Date(d + 'T12:00:00Z'); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
const avg = a => a.length ? a.reduce((x, y) => x + y, 0) / a.length : NaN;

// the gas day a UTC time falls in: the London date five hours earlier
const LON = new Intl.DateTimeFormat('en-GB', {timeZone: 'Europe/London', hour: '2-digit', hourCycle: 'h23'});
export function gasDay(iso) {
  const t = Date.parse(iso), h = new Date(t).getUTCHours(), off = (+LON.format(t) - h + 24) % 24;
  return new Date(t + (off - 5) * 36e5).toISOString().slice(0, 10);
}
// the newest workbook named on the dataset's page
export function onsLink(html) {
  const u = [...html.matchAll(/href="(?:https:\/\/www\.ons\.gov\.uk)?(\/file\?uri=[^"]*systemaveragepricesapofgas[^"]*\.xlsx)"/g)].map(m => m[1].replace(/&amp;/g, '&'));
  return u.length ? ONS + u[0] : null;
}
// {date: £/MWh} from the daily sheet (pence per kWh there; [x] where there is no figure)
export function sapDays(sheets) {
  const rows = sheets[Object.keys(sheets).find(k => /daily/i.test(k))] || [], out = {};
  for (const r of rows) if (r && typeof r[0] === 'number' && r[0] > 40000 && r[1] > 0) out[new Date(Math.round((r[0] - 25569) * 864e5)).toISOString().slice(0, 10)] = Math.round(r[1] * 1e4) / 1e3;
  return out;
}
// one row per gas day from market index rows, FUELHH rows and gas prices
export function gasRows(mid, fuel, sap) {
  const F = new Map(), days = {};
  for (const r of fuel) (F.get(r.startTime) || F.set(r.startTime, {}).get(r.startTime))[r.fuelType] = +r.generation;
  const seen = new Set();
  for (const r of mid) {
    if (r.dataProvider !== 'APXMIDP' || !(r.volume > 0) || seen.has(r.startTime)) continue; seen.add(r.startTime);
    const f = F.get(r.startTime); if (!f) continue;
    const d = days[gasDay(r.startTime)] ||= {p: [], w: [], g: [], a: [], i: []};
    let all = 0, imp = 0;
    for (const [k, v] of Object.entries(f)) if (k.startsWith('INT')) imp += v; else all += k === 'PS' ? Math.max(0, v) : v;
    d.p.push(r.price); d.w.push(f.WIND || 0); d.g.push((f.CCGT || 0) + (f.OCGT || 0)); d.a.push(all); d.i.push(imp);
  }
  return Object.keys(days).sort().map(D => {
    const d = days[D], gas = sap[D] ?? null, n = v => Math.round(v);
    return {date: D, half_hours: d.p.length, power_gbp_mwh: Math.round(avg(d.p) * 100) / 100, gas_gbp_mwh: gas,
      below_fuel_54: gas == null ? null : d.p.filter(p => p < gas / EFF[0]).length, below_fuel_50: gas == null ? null : d.p.filter(p => p < gas / EFF[1]).length,
      wind_mw: n(avg(d.w)), gas_mw: n(avg(d.g)), generation_mw: n(avg(d.a)), imports_mw: n(avg(d.i))};
  });
}
export const toCsv = rows => HEAD.join(',') + '\n' + rows.map(r => HEAD.map(k => r[k] ?? '').join(',')).join('\n') + '\n';
export function fromCsv(text) {
  const L = text.trim().split(/\r?\n/).filter(l => !l.startsWith('#')), h = L.shift().split(',');
  return L.map(l => Object.fromEntries(l.split(',').map((v, i) => [h[i], i ? v === '' ? null : +v : v])));
}
// where to start: REDO days back, or the first day still without a gas price
export function startDay(rows, today) {
  const back = shift(today, -REDO), wait = rows.find(r => r.gas_gbp_mwh == null)?.date, next = rows.length ? shift(rows.at(-1).date, 1) : FROM;
  return [back, wait, next].filter(Boolean).sort()[0];
}

async function get(url, kind = 'json') {
  let last;
  for (let a = 0; a < 4; a++) {
    try {
      const r = await fetch(url, {signal: AbortSignal.timeout(60e3), headers: {'user-agent': 'Mozilla/5.0 (compatible; daily data job)'}});
      if (r.ok) return kind === 'json' ? await r.json() : kind === 'text' ? await r.text() : Buffer.from(await r.arrayBuffer());
      last = new Error(`HTTP ${r.status} for ${url.split('?')[0]}`); if (r.status < 500 && r.status !== 429) break;
    } catch (e) { last = e; }
    await new Promise(r => setTimeout(r, 1500 * (a + 1)));
  }
  throw last;
}
async function main(file, all) {
  const today = new Date().toISOString().slice(0, 10), seed = new URL('../data/gas-link.csv', import.meta.url);
  const old = all ? [] : existsSync(file) ? fromCsv(readFileSync(file, 'utf8')) : existsSync(seed) ? fromCsv(readFileSync(seed, 'utf8')) : [];
  let sap = {};
  try {
    const link = onsLink(await get(ONS_PAGE, 'text')); if (!link) throw new Error('no workbook link on the ONS page');
    sap = sapDays(readXlsx(await get(link, 'buf')));
    if (!Object.keys(sap).length) throw new Error('no daily prices in the ONS workbook');
  } catch (e) { if (all) throw e; warn(`Gas link: the gas price did not load (${e.message}); new days wait for it`); }
  const from = startDay(old, today), spans = [];
  for (let d = shift(from, -1); d <= today; d = shift(d, 7)) spans.push([d, [shift(d, 6), today].sort()[0]]);
  const mid = [], fuel = []; let i = 0;
  await Promise.all(Array.from({length: 5}, async () => { while (i < spans.length) { const [a, b] = spans[i++];
    mid.push(...(await get(`${API}/balancing/pricing/market-index?from=${a}T00:00Z&to=${b}T23:30Z&dataProviders=APXMIDP`)).data);
    fuel.push(...await get(`${API}/datasets/FUELHH/stream?settlementDateFrom=${a}&settlementDateTo=${b}`)); } }));
  const keep = Object.fromEntries(old.map(r => [r.date, r]));
  // the first gas day fetched is only part of a day (it starts at 05:00), so it is left as it was; today is not over
  const fresh = gasRows(mid, fuel, {...Object.fromEntries(old.filter(r => r.gas_gbp_mwh != null).map(r => [r.date, r.gas_gbp_mwh])), ...sap}).filter(r => r.date >= from && r.date >= FROM && r.date < today);
  for (const r of fresh) keep[r.date] = r;
  const rows = Object.values(keep).sort((a, b) => a.date < b.date ? -1 : 1);
  if (rows.length < old.length || !rows.length) throw new Error('fewer days than before: nothing written');
  writeFileSync(file, toCsv(rows));
  const last = rows.filter(r => r.gas_gbp_mwh != null).at(-1)?.date;
  if (last && last < shift(today, -21)) warn(`Gas link: the latest gas price is ${last}`);
  console.log(`Gas link: ${fresh.length} days from ${from}; ${rows.length} in all, gas price to ${last}`);
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [file, all] = process.argv.slice(2);
  if (!file || (all && all !== 'all')) { console.error('Usage: node scripts/gaslink-daily.mjs <gaslink.csv> [all]'); process.exit(1); }
  main(file, !!all).then(() => process.exit(0), e => { warn(`Gas link: ${e.message}`); process.exit(1); });
}
