// The tested ranges on the 48h forecasts page: how far NESO's and Elexon's published forecasts have missed, turned into
// an 80% range for each forecast, and how often ranges made the same way have held. Kept as ranges.json (what the page
// reads) and ranges-state.json (the misses it is worked out from) on the `snapshots` branch (snapshot.yml runs this).
//
//   node scripts/ranges-daily.mjs <ranges.json> <ranges-state.json> [all]
//
// Forecasts: NESO's national demand (NDF) and Elexon's metered wind, as they stood at 03:00, 09:00, 15:00 and 21:00 UTC
// each day, and Elexon's day-ahead solar. What happened: INDO, metered wind (FUELHH) and Elexon's solar estimate (AGWS).
//
// The rule, the same for the range shown and for every range tested: take the misses already known two days before the
// forecast was made (KNOWN), over the 60 days before that (WINDOW), group them (cellOf), and leave out the lowest tenth
// and the highest tenth. Christmas and bank holidays have a pool of their own, because demand then misses by more: every
// earlier holiday since FROM. Each range is scored on days that were not used to set it.
//
// Each run adds the days that have become complete. With no state, one of another version (V), or `all`, it starts again
// from FROM (about 12,000 small requests, a few minutes).
import {readFileSync, writeFileSync, existsSync} from 'node:fs';
import {pathToFileURL} from 'node:url';

export const V = 1;                               // bump when the rule changes: the record is then rebuilt
export const FROM = '2022-10-15';
export const LO = .1, HI = .9;                    // one miss in ten below the range, one in ten above
export const WINDOW = 60, KNOWN = 2;
export const MIN_DAYS = 30, MIN_HOL = 15;         // fewer days than this behind a range and there is none
export const LEADS = [0, 6, 12, 24, 36, 48];      // hours from publishing to the half-hour
export const HOURS = ['03', '09', '15', '21'];
// how misses are grouped: demand by lead time and three hours of the day (holidays by six); wind by lead time and the
// quarter of past forecasts closest in size; solar by three hours of the day and the third closest in size
export const KINDS = {
  dem: {step: 0, share: 1, least: 0, bands: []},
  wind: {step: 1000, share: 4, least: 100, bands: [5000, 10000, 15000, 20000]},
  sol: {step: 500, share: 3, least: 60, bands: [4000, 8000]}
};
const API = 'https://data.elexon.co.uk/bmrs/api/v1';
export const shift = (d, n) => new Date(Date.parse(d + 'T00:00Z') + n * 864e5).toISOString().slice(0, 10);
export const season = D => Math.floor((+D.slice(5, 7) % 12) / 3);   // 0 winter, 1 spring, 2 summer, 3 autumn
export const leadOf = h => { for (let i = 0; i < LEADS.length - 1; i++) if (h >= LEADS[i] && h < LEADS[i + 1]) return i; return -1; };
export const quant = (s, q) => { const i = (s.length - 1) * q, a = Math.floor(i); return s[a] + (s[Math.min(a + 1, s.length - 1)] - s[a]) * (i - a); };
export const bandOf = (kind, f) => { let i = 0; for (const b of KINDS[kind].bands) if (f >= b) i++; return i; };

// a miss is {D (day), sp, l (lead bucket), f (forecast MW), e (actual - forecast MW), h (holiday)}
export const cellOf = (kind, m) => {
  const b = Math.min(Math.floor((m.sp - 1) / 6), 7);
  return kind === 'dem' ? (m.h ? `h${m.l}.${b >> 1}` : `${m.l}.${b}`) : kind === 'wind' ? `${m.l}` : `${b}`;
};
export const levelOf = (kind, f) => KINDS[kind].step ? Math.round(f / KINDS[kind].step) : 0;
// the misses a range set for day P may use: nothing after P - KNOWN
export function poolFor(kind, misses, P) {
  const to = shift(P, -KNOWN), from = shift(to, -(WINDOW - 1));
  return misses.filter(m => m.D <= to && (m.h && kind === 'dem' || m.D >= from));
}
// (cell, level) → [low, high, days], or null where there are too few days
export function rangeMaker(kind, pool) {
  const K = KINDS[kind], G = new Map(), memo = new Map();
  for (const m of pool) { const c = cellOf(kind, m); (G.get(c) || G.set(c, []).get(c)).push(m); }
  return (cell, level) => {
    const k = cell + '|' + level;
    if (memo.has(k)) return memo.get(k);
    let g = G.get(cell) || [], out = null;
    const days = new Set(g.map(m => m.D)).size;
    if (days >= (cell[0] === 'h' ? MIN_HOL : MIN_DAYS)) {
      if (K.step) { const x = level * K.step; g = [...g].sort((a, b) => Math.abs(a.f - x) - Math.abs(b.f - x) || (a.D < b.D ? -1 : a.D > b.D ? 1 : a.sp - b.sp)).slice(0, Math.max(K.least, Math.ceil(g.length / K.share))); }
      const s = g.map(m => m.e).sort((a, b) => a - b);
      out = [Math.round(quant(s, LO)), Math.round(quant(s, HI)), days];
    }
    memo.set(k, out);
    return out;
  };
}
// add one day's scores to the tally: cell | size band | season → [half-hours, held, below, total width, days]
export function score(kind, rows, range, tally) {
  const seen = new Set();
  for (const m of rows) {
    const c = cellOf(kind, m), r = range(c, levelOf(kind, m.f));
    if (!r) continue;
    const k = `${c}|${bandOf(kind, m.f)}|${season(m.D)}`, t = tally[k] ||= [0, 0, 0, 0, 0];
    t[0]++; if (m.e < r[0]) t[2]++; else if (m.e <= r[1]) t[1]++; t[3] += r[1] - r[0];
    if (!seen.has(k)) { seen.add(k); t[4]++; }
  }
  return tally;
}

/* ---------- what the page reads ---------- */
// today's ranges for every cell and size of forecast, with the days behind each
export function rangesNow(kind, misses, P) {
  const pool = poolFor(kind, misses, P), at = rangeMaker(kind, pool), out = {}, top = {};
  for (const m of pool) { const c = cellOf(kind, m), l = levelOf(kind, m.f); top[c] = Math.max(top[c] ?? 0, l); }
  for (const c of Object.keys(top).sort()) { const a = []; for (let l = 0; l <= top[c]; l++) a.push(at(c, l)); if (a.some(Boolean)) out[c] = a; }
  return out;
}

/* ---------- the state: a published forecast's misses in one row ---------- */
// [published on, day, first half-hour, lead bucket, forecasts, misses]; a gap in the half-hours starts a new row
export function packRows(P, ms) {
  const out = [];
  for (const m of [...ms].sort((a, b) => a.D < b.D ? -1 : a.D > b.D ? 1 : a.sp - b.sp)) {
    const r = out.at(-1), st = m.st || 1;
    if (r && r[1] === m.D && r[3] === m.l && r[2] + r[4].length * st === m.sp && r[6] === st) { r[4].push(m.f); r[5].push(m.e); }
    else out.push([P, m.D, m.sp, m.l, [m.f], [m.e], st]);
  }
  return out;
}
export const openRows = (rows, hol) => rows.flatMap(([, D, sp, l, f, e, st]) => f.map((v, i) => ({D, sp: sp + i * st, l, f: v, e: e[i], h: hol(D)})));

// a holiday for demand: England and Wales bank holidays and 24 December to 1 January, as the page's own day types have it
const HOL_22_23 = ['2022-12-26', '2022-12-27', '2023-01-02', '2023-04-07', '2023-04-10', '2023-05-01', '2023-05-08', '2023-05-29', '2023-08-28', '2023-12-25', '2023-12-26'];
export function holidays(html) {
  const s = new Set([...HOL_22_23, ...(html.match(/const BANKHOL=new Set\(\[([^\]]*)\]/)?.[1].match(/\d{4}-\d\d-\d\d/g) || [])]);
  return D => s.has(D) || D.slice(5) >= '12-24' || D.slice(5) === '01-01';
}

/* ---------- fetching ---------- */
async function get(path) {
  for (let i = 0; ; i++) {
    try {
      const r = await fetch(API + path, {signal: AbortSignal.timeout(45000)});
      if (!r.ok) throw Object.assign(new Error(`HTTP ${r.status} for ${path.split('?')[0]}`), {gone: r.status === 404});
      const j = await r.json(); return Array.isArray(j) ? j : j.data || [];
    } catch (e) { if (e.gone) return []; if (i >= 3) throw e; await new Promise(f => setTimeout(f, 1000 * 2 ** i)); }
  }
}
async function pool(jobs, n = 10) { let i = 0; await Promise.all(Array.from({length: n}, async () => { while (i < jobs.length) await jobs[i++](); })); }
const daysOf = (a, b) => { const o = []; for (let d = a; d <= b; d = shift(d, 1)) o.push(d); return o; };
const spans = (a, b, n) => { const o = []; for (let d = a; d <= b; d = shift(d, n)) o.push([d, shift(d, n - 1) < b ? shift(d, n - 1) : b]); return o; };
const key = (D, sp) => D + '|' + sp;

// what happened from day a to day b
async function outturns(a, b) {
  const dem = new Map(), wind = new Map(), sol = new Map();
  await pool([
    ...spans(a, b, 28).map(([x, y]) => async () => { for (const r of await get(`/demand/outturn?settlementDateFrom=${x}&settlementDateTo=${y}`)) if (r.initialDemandOutturn > 0) dem.set(key(r.settlementDate, r.settlementPeriod), +r.initialDemandOutturn); }),
    ...spans(a, b, 7).map(([x, y]) => async () => { for (const r of await get(`/datasets/FUELHH?settlementDateFrom=${x}&settlementDateTo=${y}&fuelType=WIND`)) if (r.fuelType === 'WIND' && r.generation != null) wind.set(key(r.settlementDate, r.settlementPeriod), +r.generation); }),
    ...spans(a, b, 6).map(([x, y]) => async () => { for (const r of await get(`/generation/actual/per-type/wind-and-solar?from=${x}&to=${shift(y, 1)}`)) if (r.psrType === 'Solar' && r.quantity != null) sol.set(key(r.settlementDate, r.settlementPeriod), +r.quantity); })
  ]);
  return {dem, wind, sol};
}
// the misses of one published forecast: rows [{settlementDate, settlementPeriod, startTime, v}] against what happened
export function missesOf(rows, published, act, hol, st = 1) {
  const p = Date.parse(published), out = [];
  for (const r of rows) {
    const a = act.get(key(r.settlementDate, r.settlementPeriod)), l = leadOf((Date.parse(r.startTime) - p) / 36e5);
    if (a == null || l < 0 || r.v == null || !isFinite(r.v)) continue;
    out.push({D: r.settlementDate, sp: +r.settlementPeriod, l, f: Math.round(r.v), e: Math.round(a - r.v), h: hol(r.settlementDate), st});
  }
  return out;
}
async function forecastsOn(P, act, hol) {
  const latest = rows => rows.reduce((m, r) => r.publishTime > m ? r.publishTime : m, '');
  const dem = [], wind = [];
  await Promise.all(HOURS.map(async h => {
    const at = Date.parse(`${P}T${h}:00Z`), n = await get(`/datasets/NDF?publishDateTimeFrom=${new Date(at - 65 * 6e4).toISOString().slice(0, 16)}Z&publishDateTimeTo=${P}T${h}:00Z`), t = latest(n);
    if (t) dem.push(...packRows(P, missesOf(n.filter(r => r.publishTime === t).map(r => ({...r, v: r.demand > 0 ? +r.demand : null})), t, act.dem, hol)));
    const w = await get(`/forecast/generation/wind/history?publishTime=${P}T${h}:00Z`), u = latest(w);
    if (u) wind.push(...packRows(P, missesOf(w.filter(r => r.publishTime === u).map(r => ({...r, v: r.generation})), u, act.wind, hol, 2)));
  }));
  const s = await get(`/forecast/generation/wind-and-solar/day-ahead?processType=day%20ahead&from=${P}&to=${shift(P, 1)}`);
  // solar has one day-ahead forecast a day, made the evening before, so it has no lead times to split by
  const sol = packRows(P, missesOf(s.filter(r => r.psrType === 'Solar' && r.settlementDate === P && r.quantity > 0).map(r => ({...r, v: +r.quantity})), `${P}T00:00Z`, act.sol, hol).map(m => ({...m, l: 0})));
  const o = (a, b) => a[1] < b[1] ? -1 : a[1] > b[1] ? 1 : a[3] - b[3] || a[2] - b[2];
  return {dem: dem.sort(o), wind: wind.sort(o), sol};
}

/* ---------- the run ---------- */
// score day P (its forecasts' misses) against ranges set from what was known then, and add it to the state
export function addDay(S, P, F, hol) {
  for (const k of Object.keys(KINDS)) {
    const K = S.kinds[k] ||= {rows: [], hold: [], tally: {}};
    const rows = openRows(F[k], hol);
    if (rows.length) {
      const known = openRows([...K.hold, ...K.rows], hol);
      score(k, rows, rangeMaker(k, poolFor(k, known, P)), K.tally);
      K.rows.push(...F[k]);
    }
    // keep what a later range can use: the last WINDOW + KNOWN days, and every holiday's demand
    const old = shift(P, -(WINDOW + KNOWN)), go = K.rows.filter(r => r[1] < old);
    if (k === 'dem') K.hold.push(...go.filter(r => hol(r[1])));
    K.rows = K.rows.filter(r => r[1] >= old);
  }
  S.to = P;
  return S;
}
export function pageFile(S, hol, made) {
  const P = shift(S.to, 1 + KNOWN), out = {v: V, from: S.from, to: S.to, made, window: WINDOW, kinds: {}};
  for (const k of Object.keys(KINDS)) {
    const K = S.kinds[k], ms = openRows([...K.hold, ...K.rows], hol);
    out.kinds[k] = {set: ms.reduce((m, x) => x.D > m && x.D <= shift(P, -KNOWN) ? x.D : m, ''), step: KINDS[k].step, bands: KINDS[k].bands, now: rangesNow(k, ms, P), tally: K.tally};
  }
  return out;
}

async function main(file, stateFile, all) {
  const hol = holidays(readFileSync(new URL('../app/index.html', import.meta.url), 'utf8'));
  let S = null;
  if (!all && existsSync(stateFile)) { try { S = JSON.parse(readFileSync(stateFile, 'utf8')); if (S.v !== V) S = null; } catch { S = null; } }
  S ||= {v: V, from: FROM, to: shift(FROM, -1), kinds: {}};
  // a day's forecasts reach two days ahead, so they can be scored once the day after next is complete
  const today = new Date().toISOString().slice(0, 10), last = shift(today, -3), days = daysOf(shift(S.to, 1), last);
  if (days.length) {
    const act = await outturns(days[0], shift(last, 2)), got = {};
    await pool(days.map(P => async () => { got[P] = await forecastsOn(P, act, hol).catch(e => { console.log(`::warning::forecast ranges: ${P} did not load: ${e.message}`); return null; }); }), 3);
    for (const P of days) { if (!got[P]) break; addDay(S, P, got[P], hol); }   // stop at a day that failed: the next run takes it up
  }
  writeFileSync(stateFile, JSON.stringify(S));
  writeFileSync(file, JSON.stringify(pageFile(S, hol, new Date().toISOString().slice(0, 16) + 'Z')));
  console.log(`Forecast ranges: ${days.length} day${days.length === 1 ? '' : 's'} added, to ${S.to}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [file, state, all] = process.argv.slice(2);
  if (!file || !state) { console.error('Usage: node scripts/ranges-daily.mjs <ranges.json> <ranges-state.json> [all]'); process.exit(1); }
  main(file, state, all === 'all').then(() => process.exit(0), e => { console.error(e); process.exit(1); });
}
