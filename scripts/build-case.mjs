// Builds data/case-seagreen.csv, the half-hours behind the case study page: every MWh of Scottish wind NESO had turned
// down, what it paid, the same for Seagreen, what Seagreen planned to generate, and NESO's day-ahead boundary forecasts.
// The case is a fixed period, so this is run again only to change it (then npm run case:sync):
//
//   npm run case -- 2026-10-01 2026-12-25
//
// Sources: Elexon's indicative accepted bid volumes and cashflows, Elexon's physical notifications, NESO's day-ahead
// constraint flows and limits; and what gas was paid to turn up, from the site's own daily record. About a minute.
import {readFileSync, writeFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {JSDOM, VirtualConsole} from 'jsdom';
import {IDBFactory} from 'fake-indexeddb';

const EX = 'https://data.elexon.co.uk/bmrs/api/v1', NESO = 'https://api.neso.energy/api/3/action/datastore_search_sql?sql=';
const KEY = 'SGRWO', BN = ['SSEN_S', 'SSE_SP2', 'SCOTEX'];
const [a, b] = process.argv.slice(2);
if (!/^\d{4}-\d\d-\d\d$/.test(a || '') || !/^\d{4}-\d\d-\d\d$/.test(b || '')) { console.error('Usage: npm run case -- <from YYYY-MM-DD> <to YYYY-MM-DD>'); process.exit(1); }
const root = new URL('..', import.meta.url), wait = ms => new Promise(r => setTimeout(r, ms));
async function json(url) {
  for (let i = 0; ; i++) {
    try { const r = await fetch(url, {signal: AbortSignal.timeout(90e3)}); if (!r.ok) throw new Error('HTTP ' + r.status); return await r.json(); }
    catch (e) { if (i > 4) throw new Error(`${e.message}: ${url.slice(0, 120)}`); await wait(1500 * (i + 1)); }
  }
}

// which units are Scottish wind farms: the page's own rules (its regions and fuels), so the case matches the site
const vc = new VirtualConsole(), dom = new JSDOM(readFileSync(new URL('app/index.html', root), 'utf8'), {url: 'http://localhost/', runScripts: 'dangerously', virtualConsole: vc, beforeParse(w) {
  w.ResizeObserver = class { observe() {} disconnect() {} }; w.indexedDB = new IDBFactory(); w.AbortController = AbortController; w.AbortSignal = AbortSignal;
  w.__bmwTest = {}; w.fetch = (u, i) => String(u).includes('/reference/bmunits') ? fetch(u, i) : Promise.reject(new Error('not needed'));
}});
const T = dom.window.__bmwTest;
await T.loadRef();
const st = Object.keys(T.keyInfo()).map(key => ({key, down: 1})), units = ['_P', '_N'].flatMap(g => T.simUnits({st}, g));
const ref = await json(EX + '/reference/bmunits/all'), sgr = new Set(ref.filter(r => T.stationKey(r.nationalGridBmUnit || '') === KEY).map(r => r.elexonBmUnit));
console.log(units.length, 'Scottish wind units,', [...sgr].join(' '));
if (!sgr.size || ![...sgr].every(u => units.includes(u))) throw new Error('Seagreen is not among them');

const days = []; for (let d = a; d <= b; d = T.shift(d, 1)) days.push(d);
const chunks = []; for (let i = 0; i < units.length; i += 40) chunks.push(units.slice(i, i + 40));
const n2 = v => +v.toFixed(2), out = {};
async function day(D) {
  const n = T.spCount(D), rows = Array.from({length: n + 1}, () => ({w: 0, p: 0, sw: 0, sp: 0, pn: 0, b: {}})), vol = {}, cf = {};
  const [pn, bnd] = await Promise.all([Promise.all([...sgr].map(u => json(`${EX}/balancing/physical?bmUnit=${u}&dataset=PN&from=${T.shift(D, -1)}T22:30Z&to=${D}T23:59Z`))),
    json(NESO + encodeURIComponent(T.bndSql(D))), ...chunks.map(async c => {
      const q = c.map(u => 'bmUnit=' + encodeURIComponent(u)).join('&'), at = s => `${EX}/balancing/settlement/indicative/${s}/all/bid/${D}?${q}`;
      const [V, C] = (await Promise.all([json(at('volumes')), json(at('cashflows'))])).map(x => x.data || x);
      for (const r of V) if (r.settlementDate === D) { const k = r.bmUnit + '|' + r.settlementPeriod, v = +r.totalVolumeAccepted; if (v < (vol[k] ?? 0)) vol[k] = v; }
      for (const r of C) if (r.settlementDate === D) { const k = r.bmUnit + '|' + r.settlementPeriod; if (!cf[k] || r.createdDateTime > cf[k].t) cf[k] = {t: r.createdDateTime, v: +r.totalCashflow || 0}; }
    })]);
  for (const [k, v] of Object.entries(vol)) {
    if (!(v < -0.01)) continue; const [u, s] = k.split('|'), r = rows[+s], c = cf[k]?.v || 0;
    r.w -= v; r.p += c; if (sgr.has(u)) { r.sw -= v; r.sp += c; }
  }
  // average planned MW over the half-hour x 0.5 h
  for (const L of pn) for (const r of (L.data || L)) if (r.settlementDate === D && r.dataset === 'PN') {
    const h = (new Date(r.timeTo) - new Date(r.timeFrom)) / 36e5; rows[r.settlementPeriod].pn += (r.levelFrom + r.levelTo) / 2 * h;
  }
  const B = T.bndDay(bnd.result.records) || {};
  // NESO's times are clock times, so on the day the clocks go back the hour from 01:00 comes once and later ones move on
  for (const g of BN) for (const [s, v] of Object.entries(B[g] || {})) { const k = n === 50 && +s > 4 ? +s + 2 : +s; if (rows[k]) rows[k].b[g] = v; }
  out[D] = rows;
}
let i = 0; await Promise.all(Array.from({length: 4}, async () => { while (i < days.length) { const D = days[i++]; await day(D); process.stdout.write('.'); } }));
// gas turned up on the same days, from the daily record (mix: gas MWh, battery MWh, gas GBP, battery GBP)
const rec = (await json('https://constraintiq.uk/data/findings.json')).days.filter(d => d.D >= a && d.D <= b && d.mix);
if (rec.length !== days.length) throw new Error(`the daily record has ${rec.length} of ${days.length} days`);
const gas = [0, 2].map(k => Math.round(rec.reduce((t, d) => t + d.mix[k], 0)));
const head = ['date', 'sp', 'scot_wind_down_mwh', 'scot_wind_paid_gbp', 'seagreen_down_mwh', 'seagreen_paid_gbp', 'seagreen_plan_mwh', ...BN.flatMap(g => [g.toLowerCase() + '_flow_mw', g.toLowerCase() + '_limit_mw'])];
const csv = [head.join(',')];
for (const D of days) out[D].forEach((r, s) => { if (s) csv.push([D, s, n2(r.w), n2(r.p), n2(r.sw), n2(r.sp), n2(r.pn), ...BN.flatMap(g => r.b[g] || ['', ''])].join(',')); });
writeFileSync(fileURLToPath(new URL('data/case-seagreen.csv', root)), csv.join('\n') + '\n');
writeFileSync(fileURLToPath(new URL('data/case-meta.json', root)), JSON.stringify({from: a, to: b, built: new Date().toISOString().slice(0, 10), units: units.length, seagreen: [...sgr].sort(), gas_up_mwh: gas[0], gas_up_gbp: gas[1]}, null, 1) + '\n');
console.log('\nWrote', csv.length - 1, 'half-hours');
process.exit(0);
