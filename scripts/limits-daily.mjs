// How much room NESO said each main boundary had, day by day, beside what is usual for it: limits.json on the `snapshots`
// branch, for the Grid limits page (.github/workflows/snapshot.yml runs this after the intertrip service's file).
//
//   node scripts/limits-daily.mjs <limits.json>
//
// From NESO's day-ahead limits and forecast flows. NESO's flows leave out its own balancing actions from 22 April 2024, and
// three of the boundaries got their present names a day earlier, so the file starts there. NESO publishes on working days,
// and some days never arrive: a day it did not publish is not in the file, and is never a zero. The wind turned down in
// Scotland comes from intertrip.json and carbon.json in the same folder. Nothing here says why a limit was low.
import {readFileSync, writeFileSync, existsSync} from 'node:fs';
import {dirname, join} from 'node:path';
import {pathToFileURL} from 'node:url';

export const V = 1, FROM = '2024-04-21';
const NESO = 'https://api.neso.energy/api/3/action', RES = '38a18ec1-9e40-465d-93fb-301e80fd1352';
// a day counts with this many half-hours of limits; what is usual needs this many counted days in the ones before it
export const MIN_HH = 40, BACK = 365, MIN_DAYS = 300;
// one day of a boundary: date, half-hours with a limit, and then (blank where the day doesn't count, or nothing is usual
// yet) the average limit, the usual one, the average forecast flow, MWh forecast over the limit, MWh that would have been
// over the usual limit too, and half-hours forecast at 95% of the limit or more
export const COLS = ['date', 'half_hours', 'limit_mw', 'usual_mw', 'flow_mw', 'over_mwh', 'over_anyway_mwh', 'tight_half_hours'];
export const TIGHT = 0.95;
const shift = (d, n) => { const x = new Date(d + 'T12:00:00Z'); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
const mid = a => { const s = [...a].sort((x, y) => x - y), n = s.length; return n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2; };
const avg = a => a.reduce((x, y) => x + y, 0) / a.length;

// NESO's stand-ins for "no limit given": zero, 9,999 and 99,999 on any boundary, and exactly 10,000 on all but B9, whose
// real limits run through that figure
export const noLimit = (g, l) => !(l > 0) || l === 9999 || l >= 99999 || (l === 10000 && g !== 'FLOWSTH');

// {boundary: Map(date → [[limit, flow]…])} from NESO's file. Twice since 2024 a whole day was published twice: the later one counts.
export function readLimits(csv, groups) {
  const lines = csv.replace(/^\uFEFF/, '').split(/\r?\n/), head = lines[0].split(',').map(s => s.trim());
  const at = n => { const i = head.indexOf(n); if (i < 0) throw new Error(`NESO's file has no ${n} column: ${lines[0]}`); return i; };
  const G = at('Constraint Group'), T = at('Date_ Time GMT_BST'), L = at('Limit_MW'), F = at('Flow_MW'), out = Object.fromEntries(groups.map(g => [g, new Map()]));
  for (const s of lines.slice(1)) {
    const c = s.split(','), D = String(c[T] || '').slice(0, 10);
    if (!out[c[G]] || D < FROM || !/^\d{4}-\d\d-\d\d$/.test(D)) continue;
    const m = out[c[G]]; if (!m.has(D)) m.set(D, []);
    m.get(D).push([c[T].slice(11, 16), c[L] === '' ? NaN : +c[L], c[F] === '' ? NaN : +c[F]]);
  }
  for (const m of Object.values(out)) for (const [D, r] of m) m.set(D, (r.length > 50 ? [...new Map(r.map(x => [x[0], x])).values()] : r).map(x => x.slice(1)));
  return out;
}
// one boundary's days, oldest first; the usual limit is the middle one of the daily averages in the year before the day
export function boundDays(g, days) {
  const day = new Map(), r0 = v => Math.round(v);
  for (const D of [...days.keys()].sort()) { const r = days.get(D).filter(([l]) => !noLimit(g, l)); day.set(D, {r, avg: r.length >= MIN_HH ? avg(r.map(x => x[0])) : null}); }
  return [...day].map(([D, {r, avg: a}]) => {
    const back = []; for (let i = 1; i <= BACK; i++) { const v = day.get(shift(D, -i))?.avg; if (v != null) back.push(v); }
    const u = back.length >= MIN_DAYS ? mid(back) : null, fl = r.filter(x => isFinite(x[1]));
    if (a == null) return [D, r.length];
    if (u == null) return [D, r.length, r0(a)];
    if (fl.length < MIN_HH) return [D, r.length, r0(a), r0(u)];
    const over = lim => fl.reduce((s, [l, f]) => s + Math.max(0, f - (lim ?? l)) / 2, 0);
    // over the usual limit too, never more than was over the day's own
    const both = fl.reduce((s, [l, f]) => s + Math.max(0, f - Math.max(l, u)) / 2, 0);
    return [D, r.length, r0(a), r0(u), r0(avg(fl.map(x => x[1]))), r0(over()), r0(both), fl.filter(([l, f]) => f / l >= TIGHT).length];
  });
}
// [date, MWh of wind turned down in Scotland, wind forecast the day before, demand] (the last two only where the intertrip file has the day)
export function turnedDown(inter, carbon) {
  const o = new Map();
  for (const d of carbon?.days || []) if (d.D >= FROM && isFinite(d.s)) o.set(d.D, [d.D, Math.round(d.s)]);
  const i = Object.fromEntries((inter?.cols || []).map((c, n) => [c, n]));
  for (const d of inter?.days || []) if (d[0] >= FROM && d[i.down_mwh] != null) o.set(d[0], [d[0], d[i.down_mwh], d[i.wind_fc_mw], d[i.demand_mw]]);
  return [...o.values()].sort((a, b) => a[0].localeCompare(b[0]));
}

async function ask(url, pick) {
  for (let i = 0; ; i++) {
    try { const r = await fetch(url, {signal: AbortSignal.timeout(120000)}); if (!r.ok) throw new Error(`HTTP ${r.status} for ${url.split('?')[0]}`); return await pick(r); }
    catch (e) { if (i >= 3) throw e; await new Promise(f => setTimeout(f, 1000 * 2 ** i)); }
  }
}
async function main(file) {
  const read = f => { try { return JSON.parse(readFileSync(f, 'utf8')); } catch { return null; } }, dir = dirname(file);
  const groups = JSON.parse(readFileSync(new URL('../data/config.json', import.meta.url), 'utf8')).bounds.map(b => b.g);
  const R = await ask(`${NESO}/resource_show?id=${RES}`, async r => (await r.json()).result), was = existsSync(file) ? read(file) : null;
  let b;
  if (was?.v === V && was.src === R.last_modified && groups.every(g => was.b[g])) b = was.b; // NESO has published nothing since
  else {
    const L = readLimits(await ask(R.url, r => r.text()), groups);
    b = Object.fromEntries(groups.map(g => [g, boundDays(g, L[g])]));
    for (const g of groups) if (!b[g].length) console.log(`::warning::limits: NESO's file has no days for ${g}; it may have a new name`);
  }
  const all = groups.flatMap(g => b[g].map(r => r[0])).sort();
  if (!all.length) throw new Error('no limits could be read');
  const days = turnedDown(read(join(dir, 'intertrip.json')), read(join(dir, 'carbon.json')));
  writeFileSync(file, JSON.stringify({v: V, made: new Date().toISOString().slice(0, 16) + 'Z', src: R.last_modified, from: FROM, to: all.at(-1), cols: COLS, b, days}));
  console.log(`Limits: ${groups.length} boundaries to ${all.at(-1)} (NESO's file of ${R.last_modified}), ${days.length} days of turn-down`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (!process.argv[2]) { console.error('Usage: node scripts/limits-daily.mjs <limits.json>'); process.exit(1); }
  main(process.argv[2]).then(() => process.exit(0), e => { console.error(e); process.exit(1); });
}
