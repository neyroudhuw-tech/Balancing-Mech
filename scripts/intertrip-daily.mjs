// What NESO's intertrip service (Constraint Management Intertrip Service, CMIS) was doing, beside how much was turned
// down in Scotland: one row per settlement day since 1 April 2022, kept as intertrip.json on the `snapshots` branch
// (.github/workflows/snapshot.yml runs this). What needs fixing compares the days with units armed and similar days
// without (`watchPairs` in the page); nothing here says what the service caused.
//
//   node scripts/intertrip-daily.mjs <intertrip.json> [all]
//
// Sources: NESO's arming records (one file a financial year, each with its own columns; paid a month in arrears, so the
// days stop at the end of the latest month NESO has published); NESO's day-ahead forecast of the Scotland to England
// boundary (from 2023); Elexon's bid payments and accepted volumes for units in Scotland, its wind forecast published by
// 09:00 the day before, and its demand outturn. A day already in the file is not fetched again; `all` redoes them (about
// 8,500 requests, 10 minutes).
import {readFileSync, writeFileSync, existsSync} from 'node:fs';
import {pathToFileURL} from 'node:url';

export const V = 1, FROM = '2022-04-01';
const API = 'https://data.elexon.co.uk/bmrs/api/v1', NESO = 'https://api.neso.energy/api/3/action';
const PKG = 'constraint-management-intertrip-service-information-cmis', BOUND = '38a18ec1-9e40-465d-93fb-301e80fd1352';
// one day in the file, in this order
export const COLS = ['date', 'armed_min', 'cost_gbp', 'units', 'down_gbp', 'down_mwh', 'wind_fc_mw', 'demand_mw', 'tight_half_hours'];
export const TIGHT = 0.95; // of the boundary's limit, as the page's own rule (BRIEF_TIGHT)
const shift = (d, n) => { const x = new Date(d + 'T12:00:00Z'); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
const daysOf = (a, b) => { const o = []; for (let d = a; d <= b; d = shift(d, 1)) o.push(d); return o; };

// NESO's records whatever the year's columns: [{u, a, b, cost, e}] with GB local times; e is the boundary, 'B6' for
// Scotland to England. The first two files have no boundary column: only Scottish units had contracts then.
export function readArming(rows, scottish) {
  if (!rows.length) return [];
  const K = Object.keys(rows[0]), col = (re, what) => { const k = K.find(x => re.test(x)); if (!k && what) throw new Error(`NESO's arming records have no ${what} column: ${K.join(', ')}`); return k; };
  const u = col(/^BMU/i, 'unit'), a = col(/^Arming.*time/i, 'arming time'), b = col(/^Disarming.*time/i, 'disarming time'), c = col(/^Cost/i, 'cost'), e = col(/\bB6\b/);
  return rows.map(r => ({u: String(r[u]).trim(), a: String(r[a]).slice(0, 16), b: String(r[b]).slice(0, 16), cost: +r[c] || 0, e: e ? String(r[e]).trim() : scottish(String(r[u]).trim()) ? 'B6' : ''}));
}
// {date: {min: minutes with any unit armed, cost, units}} for the Scotland to England boundary; a cost is split by time
export function armedDays(arms) {
  const T = s => Date.parse(s + 'Z'), out = {};
  for (const r of arms) {
    if (r.e !== 'B6') continue;
    const a = T(r.a), b = T(r.b);
    if (!(b > a)) continue;
    for (let t = a; t < b;) {
      const D = new Date(t).toISOString().slice(0, 10), end = Math.min(b, Date.parse(shift(D, 1) + 'T00:00Z')), o = out[D] ||= {sp: [], cost: 0, units: new Set()};
      o.sp.push([t, end]); o.cost += r.cost * (end - t) / (b - a); o.units.add(r.u); t = end;
    }
  }
  for (const o of Object.values(out)) {
    let min = 0, to = 0;
    for (const [a, b] of o.sp.sort((x, y) => x[0] - y[0])) { if (b > to) { min += b - Math.max(a, to); to = b; } }
    o.min = Math.round(min / 6e4); o.cost = Math.round(o.cost); o.units = o.units.size; delete o.sp;
  }
  return out;
}
// the last day of the latest month with a record: NESO publishes a month at a time
export const recordsTo = arms => { const d = arms.reduce((m, r) => r.a > m ? r.a : m, '').slice(0, 7); return d ? shift(shift(d + '-28', 4).slice(0, 7) + '-01', -1) : ''; };
// £ NESO paid to turn stations in Scotland down: each station's bids over the day, where they came to more than zero
export function paidDown(rows, keyOf, scot) {
  const st = {};
  for (const r of rows) { if (!r.totalCashflow || !r.bmUnit) continue; const k = keyOf(r); if (scot(k)) st[k] = (st[k] || 0) + r.totalCashflow; }
  return Math.round(Object.values(st).reduce((a, v) => a + Math.max(0, v), 0));
}
// MWh turned down: Elexon gives four versions of a unit's half-hour, and the fullest one is the volume accepted
export function mwhDown(rows, D) {
  const v = {};
  for (const r of rows) { if (r.settlementDate !== D) continue; const k = r.bmUnit + '|' + r.settlementPeriod, x = +r.totalVolumeAccepted; if (x < (v[k] ?? 0)) v[k] = x; }
  return Math.round(-Object.values(v).reduce((a, x) => a + x, 0));
}
const avg = a => a.length ? Math.round(a.reduce((x, y) => x + y, 0) / a.length) : null;

/* ---------- fetching ---------- */
async function ask(url, pick) {
  for (let i = 0; ; i++) {
    try {
      const r = await fetch(url, {signal: AbortSignal.timeout(60000)});
      if (!r.ok) throw new Error(`HTTP ${r.status} for ${url.split('?')[0]}`);
      return pick(await r.json());
    } catch (e) { if (i >= 3) throw e; await new Promise(f => setTimeout(f, 1000 * 2 ** i)); }
  }
}
const get = path => ask(API + path, j => Array.isArray(j) ? j : j.data || []);
const sql = q => ask(`${NESO}/datastore_search_sql?sql=${encodeURIComponent(q)}`, j => j.result.records);
async function pool(jobs, n) { let i = 0; await Promise.all(Array.from({length: n}, async () => { while (i < jobs.length) await jobs[i++](); })); }

// the page's own view of which stations are in Scotland, and which of their units are wind farms
async function scotland() {
  const {JSDOM, VirtualConsole} = await import('jsdom'), {IDBFactory} = await import('fake-indexeddb'), T = {noProxy: true};
  const dom = new JSDOM(readFileSync(new URL('../app/index.html', import.meta.url), 'utf8'), {url: 'http://localhost/', runScripts: 'dangerously', pretendToBeVisual: true, virtualConsole: new VirtualConsole(), beforeParse(w) {
    w.__bmwTest = T; w.ResizeObserver = class { observe() {} disconnect() {} };
    w.indexedDB = new IDBFactory(); w.AbortController = AbortController; w.AbortSignal = AbortSignal;
    w.fetch = (u, i) => /\/reference\/bmunits\/all/.test(String(u)) ? fetch(u, i) : Promise.resolve(new Response('[]', {status: 404}));
  }});
  const t0 = Date.now();
  while (!T.loadRef) { if (Date.now() - t0 > 60e3) throw new Error('the page did not start'); await new Promise(r => setTimeout(r, 200)); }
  const ref = await T.loadRef(), info = T.keyInfo(), scot = k => ['_N', '_P'].includes(info[k]?.reg) && !info[k].ic, keyOf = r => T.stationKey(ref.by[r.bmUnit]?.ngu || r.bmUnit.replace(/^[A-Z0-9]_+/, ''));
  const all = Object.entries(ref.by).filter(([id, r]) => scot(T.stationKey(r.ngu)));
  const out = {scot, keyOf, key: T.stationKey, units: all.map(([id]) => id), wind: all.filter(([, r]) => r.fuel === 'WIND').map(([id]) => id)};
  dom.window.close();
  return out;
}
const chunks = (a, n) => Array.from({length: Math.ceil(a.length / n)}, (_, i) => a.slice(i * n, i * n + n));
const byUnit = async (path, units) => (await Promise.all(chunks(units, 240).map(c => get(`${path}?${c.map(u => 'bmUnit=' + encodeURIComponent(u)).join('&')}`)))).flat();

async function main(file, all) {
  const S = await scotland();
  const P = await ask(`${NESO}/package_show?id=${PKG}`, j => j.result), years = P.resources.filter(r => /arming/i.test(r.name) && r.datastore_active !== false);
  const arms = (await Promise.all(years.map(r => sql(`SELECT * FROM "${r.id}" ORDER BY "_id" LIMIT 30000`)))).flatMap(rows => readArming(rows, u => S.scot(S.key(u))));
  const to = recordsTo(arms), A = armedDays(arms);
  let old = {};
  if (!all && existsSync(file)) { try { const j = JSON.parse(readFileSync(file, 'utf8')); if (j.v === V) old = Object.fromEntries(j.days.map(d => [d[0], d])); } catch { /* starts again */ } }
  const days = daysOf(FROM, to), need = days.filter(D => !old[D] || old[D].slice(4, 8).some(v => v == null)), got = {};
  console.log(`Intertrip: ${arms.length} records to ${to}; ${need.length} days to fetch; ${S.units.length} units in Scotland, ${S.wind.length} of them wind`);
  // records and cost by financial year, for the Scotland to England boundary
  const spend = {}; let n = 0;
  for (const r of arms) if (r.e === 'B6') { const y = +r.a.slice(0, 4) - (r.a.slice(5, 7) < '04' ? 1 : 0), o = spend[y] ||= [0, 0]; o[0]++; o[1] += r.cost; }
  // the boundary: half-hours forecast at TIGHT of its limit or more, for days with a full set
  const near = {};
  for (let y = 2023; y <= +to.slice(0, 4); y++) {
    const rows = await sql(`SELECT "Date_ Time GMT_BST" AS t, "Limit_MW" AS l, "Flow_MW" AS f FROM "${BOUND}" WHERE "Constraint Group" = 'SCOTEX' AND "Date_ Time GMT_BST" >= '${y}-01-01T00:00:00' AND "Date_ Time GMT_BST" < '${y + 1}-01-01T00:00:00' LIMIT 32000`);
    for (const r of rows) { if (!(+r.l > 0) || r.f == null) continue; const o = near[r.t.slice(0, 10)] ||= [0, 0]; o[0]++; if (+r.f / +r.l >= TIGHT) o[1]++; }
  }
  const save = () => {
    const rows = days.map(D => { const a = A[D], g = got[D] || old[D]?.slice(4, 8) || [null, null, null, null], b = near[D]; return [D, a?.min || 0, a?.cost || 0, a?.units || 0, ...g, b && b[0] >= 44 ? b[1] : null]; });
    writeFileSync(file, JSON.stringify({v: V, made: new Date().toISOString().slice(0, 16) + 'Z', from: FROM, to, src: String(P.metadata_modified || '').slice(0, 10), cols: COLS, years: Object.entries(spend).map(([y, [n, c]]) => [+y, n, Math.round(c)]), days: rows}));
    return rows;
  };
  if (need.length) {
    const dem = {};
    await pool(chunks(daysOf(need[0], need.at(-1)), 28).map(c => async () => { for (const r of await get(`/demand/outturn?settlementDateFrom=${c[0]}&settlementDateTo=${c.at(-1)}`)) if (r.initialDemandOutturn > 0) (dem[r.settlementDate] ||= []).push(+r.initialDemandOutturn); }), 6);
    await pool(need.map(D => async () => {
      try {
        const [cf, vol, wf] = await Promise.all([byUnit(`/balancing/settlement/indicative/cashflows/all/bid/${D}`, S.units), byUnit(`/balancing/settlement/indicative/volumes/all/bid/${D}`, S.wind), get(`/forecast/generation/wind/history?publishTime=${shift(D, -1)}T09:00Z`)]);
        const w = wf.filter(r => r.settlementDate === D && r.generation != null).map(r => +r.generation);
        got[D] = [paidDown(cf, S.keyOf, S.scot), mwhDown(vol, D), w.length >= 20 ? avg(w) : null, (dem[D] || []).length >= 44 ? avg(dem[D]) : null];
      } catch (e) { console.log(`::warning::intertrip: ${D} did not load: ${e.message}`); }
      if (++n % 100 === 0) { save(); console.log(`  ${n} of ${need.length}`); } // a run cut short goes on from here next time
    }), 10);
  }
  const rows = save();
  console.log(`Intertrip: ${rows.length} days, ${rows.filter(r => r[1] > 0).length} with units armed, ${rows.filter(r => r.slice(4, 8).some(v => v == null)).length} with a figure missing`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const file = process.argv[2];
  if (!file) { console.error('Usage: node scripts/intertrip-daily.mjs <intertrip.json> [all]'); process.exit(1); }
  main(file, process.argv[3] === 'all').then(() => process.exit(0), e => { console.error(e); process.exit(1); });
}
