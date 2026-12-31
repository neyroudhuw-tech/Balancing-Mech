// Wind farms side by side: what each one's meters read, how much NESO turned it down and what NESO paid, day by day, for
// the Compare wind farms page. windfarms.json on the `snapshots` branch (.github/workflows/snapshot.yml runs this after
// Wind subsidies, whose file gives the contract payments).
//
//   node scripts/windfarms-daily.mjs <windfarms.json> [folder of saved days]
//
// The list of wind farms, their balancing units and the size of their grid connection is data/wind-farms.csv, kept by hand.
// Renewables Obligation certificates per MWh and the day support ends come from data/wind-ro.csv.
// A farm's day is [date, MWh metered, MWh turned down, £ from NESO], and the MWh of its ro_units where it has them.
// Output is Elexon's metered volume by unit (B1610), settled runs only: in the early run (II) a unit whose reading has not
// arrived is published as zero. Even in a settled run a farm's day is left out (null), with the reason in `out`, where
//   'none'  a unit has no reading, or reads exactly zero all day, while it planned 5 MWh or more after NESO's instructions
//   'high'  a half-hour reads more than 1.25 times the grid connection
// Turned down is Elexon's accepted bids (MWh) and bid cashflows (£, above zero when NESO paid), from the saved days.
// A day is kept once it is done; only new days are fetched.
import {readFileSync, writeFileSync, existsSync} from 'node:fs';
import {dirname, join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {warn} from './snapshot-daily.mjs';
import {turnedDown, stationKey} from './cfd-daily.mjs';

export const V = 1, FROM = '2026-10-01', MIN = 5, HIGH = 1.25;
const API = 'https://data.elexon.co.uk/bmrs/api/v1', PROBE = ['T_DRAXX-1', 'T_SGRWO-1'];
const r1 = v => Math.round(v * 10) / 10, shift = (D, n) => new Date(Date.parse(D + 'T12:00Z') + n * 864e5).toISOString().slice(0, 10);

export function csvLine(line) {
  const c = []; let s = '', q = false;
  for (let i = 0; i < line.length; i++) { const x = line[i]; if (q) { if (x === '"') { if (line[i + 1] === '"') { s += x; i++; } else q = false; } else s += x; } else if (x === '"') q = true; else if (x === ',') { c.push(s); s = ''; } else s += x; }
  c.push(s); return c;
}
export function parseCsv(t) {
  const rows = t.replace(/\r/g, '').trim().split('\n').map(csvLine), h = rows.shift(); return rows.map(r => Object.fromEntries(h.map((k, i) => [k, r[i] ?? ''])));
}
// the list, checked: every unit once, every size above zero
export function readFarms(text) {
  const seen = new Set();
  return parseCsv(text).map(r => {
    const units = r.units.split(' ').filter(Boolean), mw = +r.mw;
    if (!r.wind_farm || !units.length || !(mw > 0) || !/^(on|off)shore$/.test(r.kind)) throw new Error(`wind-farms.csv: ${r.wind_farm || 'a row with no name'} is not complete`);
    for (const u of units) { if (seen.has(u)) throw new Error(`wind-farms.csv: ${u} is listed twice`); seen.add(u); }
    // where only some of a farm's units earn certificates, those
    const ru = (r.ro_units || '').split(' ').filter(Boolean); if (ru.some(u => !units.includes(u))) throw new Error(`wind-farms.csv: ${r.wind_farm}'s ro_units are not its units`);
    return {n: r.wind_farm, units, mw, from: r.mw_from, kind: r.kind, ...(ru.length ? {ru} : {})};
  });
}
// the Renewables Obligation, from data/wind-ro.csv: {farm: {r: certificates a MWh, to: the day support ends, to2: the last such day where phases differ}}
export function readRo(text, names) {
  const X = {};
  for (const r of parseCsv(text)) {
    const v = +r.rocs_per_mwh;
    if (!names.includes(r.wind_farm) || X[r.wind_farm]) throw new Error(`wind-ro.csv: ${r.wind_farm} is not in wind-farms.csv, or is listed twice`);
    if (!(v > 0 && v <= 5) || !/^20\d\d-\d\d-\d\d$/.test(r.ends)) throw new Error(`wind-ro.csv: ${r.wind_farm} is not complete`);
    X[r.wind_farm] = {r: v, to: r.ends, ...(r.ends_last && r.ends_last !== r.ends ? {to2: r.ends_last} : {})};
  }
  return X;
}
// one farm's day from its units' readings: {unit: {half-hour: MWh}}, with the units that must be left out
export function farmDay(f, R, bad) {
  if (f.units.some(u => bad.has(u))) return {m: null, why: 'none'};
  const h = {}; let m = 0;
  for (const u of f.units) for (const [sp, v] of Object.entries(R[u] || {})) { h[sp] = (h[sp] || 0) + v; m += v; }
  if (Object.values(h).some(v => v * 2 > f.mw * HIGH)) return {m: null, why: 'high'};
  return {m: r1(m), why: '', ...(f.ru ? {ro: r1(f.ru.reduce((a, u) => a + Object.values(R[u] || {}).reduce((s, v) => s + v, 0), 0))} : {}), pk: Math.max(0, ...Object.values(h)) * 2};
}
// units whose reading is missing or exactly zero all day: a real zero only where little or nothing was planned
export const quiet = (units, R) => units.filter(u => !Object.values(R[u] || {}).some(v => v !== 0));

const jobs = async (list, n, go) => { let i = 0; await Promise.all(Array.from({length: n}, async () => { while (i < list.length) await go(list[i++]); })); };
async function ask(path) {
  for (let i = 0; ; i++) {
    try { const r = await fetch(API + path, {signal: AbortSignal.timeout(90000)}); if (!r.ok) throw new Error(`Elexon answered HTTP ${r.status}`); return await r.json(); }
    catch (e) { if (i >= 3) throw e; await new Promise(f => setTimeout(f, 3000 * 2 ** i)); }
  }
}
const q = us => us.map(u => 'bmUnit=' + encodeURIComponent(u)).join('&'), chunk = (a, n) => Array.from({length: Math.ceil(a.length / n)}, (_, i) => a.slice(i * n, i * n + n));
const meter = (a, b, us) => ask(`/datasets/B1610/stream?settlementDateFrom=${a}&settlementDateTo=${b}&settlementPeriodFrom=1&settlementPeriodTo=50&${q(us)}`);
// days whose meters have reached a settled run
async function settled(a, b) {
  const s = new Set();
  for (let D = a; D <= b; D = shift(D, 28)) for (const r of await meter(D, [shift(D, 27), b].sort()[0], PROBE)) if (r.settlementRunType && r.settlementRunType !== 'II') s.add(r.settlementDate);
  return s;
}
async function readings(days, units) {
  const R = Object.fromEntries(days.map(D => [D, {}])), W = [];
  for (const w of chunk(days, 7)) for (const c of chunk(units, 25)) W.push([w, c]);
  await jobs(W, 6, async ([w, c]) => { for (const r of await meter(w[0], w.at(-1), c)) if (R[r.settlementDate] && r.settlementRunType !== 'II' && r.quantity != null && isFinite(+r.quantity)) (R[r.settlementDate][r.bmUnit] ||= {})[r.settlementPeriod] = +r.quantity; });
  return R;
}
// what some units planned on a day, in MWh
async function planned(D, units) {
  const P = {};
  for (const c of chunk(units, 10)) for (const r of await ask(`/datasets/PN/stream?from=${shift(D, -1)}T22:00Z&to=${shift(D, 1)}T02:00Z&${q(c)}`)) {
    const h = (Date.parse(r.timeTo) - Date.parse(r.timeFrom)) / 36e5; if (r.settlementDate === D && h > 0) P[r.bmUnit] = (P[r.bmUnit] || 0) + (+r.levelFrom + +r.levelTo) / 2 * h;
  }
  return P;
}
async function main(file, dir) {
  const read = f => JSON.parse(readFileSync(f, 'utf8')), F = readFarms(readFileSync(new URL('../data/wind-farms.csv', import.meta.url), 'utf8'));
  const RF = new URL('../data/wind-ro.csv', import.meta.url), RO = existsSync(RF) ? readRo(readFileSync(RF, 'utf8'), F.map(f => f.n)) : {};
  const withRo = L => L.map(({ro, ...f}) => RO[f.n] ? {...f, ro: RO[f.n]} : f);
  const list = JSON.stringify(F), was = existsSync(file) ? read(file) : null, same = was?.v === V && JSON.stringify(was.farms.map(({n, units, mw, from, kind, ru}) => ({n, units, mw, from, kind, ru}))) === list;
  const have = new Set(same ? was.days : []), saved = D => existsSync(join(dir, 'full', D + '.json')), today = new Date().toISOString().slice(0, 10);
  const from = same && was.days.length ? was.days.at(-1) : FROM, ok = await settled(from, shift(today, -10));
  const days = [...ok].filter(D => D >= FROM && !have.has(D) && saved(D)).sort();
  if (!days.length) {
    const L = same ? withRo(was.farms) : null;
    if (L && JSON.stringify(L) !== JSON.stringify(was.farms)) writeFileSync(file, JSON.stringify({...was, farms: L}));
    console.log(`Wind farms: nothing new since ${was?.b}`); return;
  }
  const units = F.flatMap(f => f.units), mine = new Set(units), R = await readings(days, units), out = same ? was.out : [], D0 = F.map((f, i) => same ? was.farms[i].d : []), pk = F.map((f, i) => same ? was.farms[i].pk : 0);
  const lost = units.filter(u => days.every(D => !R[D][u])); if (lost.length) console.log(`No meter readings for: ${lost.join(', ')}`);
  await jobs(days, 4, async D => {
    const down = turnedDown(read(join(dir, 'full', D + '.json')), u => mine.has(u)), z = quiet(units, R[D]), P = z.length ? await planned(D, z) : {};
    const bad = new Set(z.filter(u => P[u] == null ? !R[D][u] : P[u] - (down[u]?.[0] || 0) >= MIN));
    F.forEach((f, i) => { const x = farmDay(f, R[D], bad), d = f.units.reduce((a, u) => down[u] ? [a[0] + down[u][0], a[1] + down[u][1]] : a, [0, 0]); if (x.why) out.push([D, f.n, x.why]); else pk[i] = Math.max(pk[i], r1(x.pk)); D0[i].push([D, x.m, r1(d[0]), Math.round(d[1]), ...(f.ru ? [x.ro ?? null] : [])]); });
  });
  const by = (x, y) => x[0] < y[0] ? -1 : x[0] > y[0] ? 1 : 0, ref = new Map(read(join(dir, 'ref.json')).u.map(r => [r[0], stationKey(r[1] || r[0])]));
  const all = [...have, ...days].sort(), farms = F.map((f, i) => ({...f, k: ref.get(f.units[0]) || null, pk: pk[i], d: D0[i].sort(by)}));
  writeFileSync(file, JSON.stringify({v: V, made: new Date().toISOString().slice(0, 16) + 'Z', a: all[0], b: all.at(-1), days: all, farms: withRo(farms), out: out.sort(by)}));
  const late = (Date.now() - Date.parse(all.at(-1) + 'T12:00Z')) / 864e5; if (late > 45) warn(`Wind farms: the latest settled meter readings are for ${all.at(-1)}`);
  console.log(`Wind farms: ${farms.length}, ${all[0]} to ${all.at(-1)} (${all.length} days, ${days.length} new); ${out.length} farm-days left out`);
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [file, dir] = process.argv.slice(2);
  if (!file) { console.error('Usage: node scripts/windfarms-daily.mjs <windfarms.json> [folder of saved days]'); process.exit(1); }
  main(file, dir || dirname(file)).then(() => process.exit(0), e => { warn(`Wind farms: ${e.message}`); process.exit(1); });
}
