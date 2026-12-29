// Builds the data behind the thought pieces on Insights (power sent to France, £50m days): data/france.csv, one row per
// half-hour, and data/france-meta.json. The dates are fixed, so this is run again only to change them (then npm run
// france:sync):
//
//   npm run france -- 2026-10-01 2026-12-26
//
// Sources: Elexon's metered flow on the three cables to France (IFA, IFA2, ElecLink); the site's saved days for the market
// price, gas turned up in southern England and Scottish wind turned down; NESO's daily balancing costs since April 2017.
import {writeFileSync} from 'node:fs';

const [a, b] = process.argv.slice(2), D8 = /^\d{4}-\d\d-\d\d$/;
if (!D8.test(a || '') || !D8.test(b || '')) { console.error('Usage: npm run france -- <from YYYY-MM-DD> <to YYYY-MM-DD>'); process.exit(1); }
const EX = 'https://data.elexon.co.uk/bmrs/api/v1', NESO = 'https://api.neso.energy/api/3/action/', SNAP = 'https://raw.githubusercontent.com/neyroudhuw-tech/Balancing-Mech/snapshots/';
export const LINKS = ['INTFR', 'INTIFA2', 'INTELEC'], SOUTH = ['_A', '_C', '_J', '_H', '_L'], SCOT = ['_P', '_N'];
const shift = (d, n) => { const x = new Date(d + 'T12:00Z'); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
const yearBefore = d => +d.slice(0, 4) - 1 + d.slice(4), wait = ms => new Promise(r => setTimeout(r, ms)), r2 = v => +v.toFixed(2);
async function get(url, text) {
  for (let i = 0; ; i++) {
    try { const r = await fetch(url, {signal: AbortSignal.timeout(90e3)}); if (!r.ok) throw new Error('HTTP ' + r.status); return text ? await r.text() : await r.json(); }
    catch (e) { if (i > 3) throw new Error(`${e.message}: ${url.slice(0, 140)}`); await wait(1500 * (i + 1)); }
  }
}
async function pool(jobs, n) { const out = []; let i = 0; await Promise.all(Array.from({length: n}, async () => { while (i < jobs.length) { const k = i++; out[k] = await jobs[k](); } })); return out; }
const days = (x, y) => { const o = []; for (let d = x; d <= y; d = shift(d, 1)) o.push(d); return o; };

// 1. flows: a year and more, so the year and the same days a year earlier can be given
const first = yearBefore(a), jobs = [];
for (let d = first; d <= b; d = shift(d, 7)) for (const f of LINKS) jobs.push(() => get(`${EX}/datasets/FUELHH/stream?settlementDateFrom=${d}&settlementDateTo=${shift(d, 6) < b ? shift(d, 6) : b}&fuelType=${f}`));
const flow = {};
for (const rows of await pool(jobs, 8)) for (const x of rows) { const h = (flow[x.settlementDate] ||= {}); (h[x.settlementPeriod] ||= {})[x.fuelType] = x.generation; }
const net = (d, s) => { const v = flow[d]?.[s]; if (!v || LINKS.some(l => !Number.isFinite(v[l]))) throw new Error(`no flow for ${d} half-hour ${s}`); return LINKS.reduce((t, l) => t + v[l], 0); };
const flows = (x, y) => { const o = {in: 0, out: 0, n: 0, nOut: 0}; for (const d of days(x, y)) for (const s of Object.keys(flow[d])) { const v = net(d, s); o.n++; if (v < 0) { o.nOut++; o.out -= v / 2; } else o.in += v / 2; } return {...o, in: Math.round(o.in), out: Math.round(o.out)}; };

// 2. the saved days
const ref = (await get(SNAP + 'ref.json')).u, by = {};
for (const u of ref) if (u[6] && u[5]) { const m = (by[u[5]] ||= {}); m[u[6]] = (m[u[6]] || 0) + 1; }
const unit = Object.fromEntries(ref.map(u => [u[0], [u[3], u[6] || Object.entries(by[u[5]] || {}).sort((p, q) => q[1] - p[1])[0]?.[0]]]));
const out = [['date', 'sp', 'france_mw', 'price_gbp', 'gas_south_mwh', 'gas_south_gbp', 'scot_wind_down_mwh'].join(',')];
for (const p of await pool(days(a, b).map(d => () => get(`${SNAP}full/${d}.json`)), 6)) {
  const n = Object.keys(flow[p.D]).length, h = Array.from({length: n + 1}, () => ({g: 0, c: 0, w: 0, p: null}));
  for (const [offer, , id, v] of p.stack) {
    const [fuel, reg] = unit[id] || [];
    for (let i = 0; i < v.length; i += 3) {
      const r = h[v[i]]; if (!r) continue;
      if (offer && (fuel === 'CCGT' || fuel === 'OCGT') && SOUTH.includes(reg)) { r.g += v[i + 1]; r.c += v[i + 2]; }
      if (!offer && fuel === 'WIND' && SCOT.includes(reg)) r.w += Math.abs(v[i + 1]);
    }
  }
  for (const [, s, who, vol, price] of p.t.mid.r) if (who === 'APXMIDP' && vol > 0 && h[s]) h[s].p = price;
  for (let s = 1; s <= n; s++) out.push([p.D, s, net(p.D, s), h[s].p ?? '', r2(h[s].g), r2(h[s].c), r2(h[s].w)].join(','));
}

// 3. NESO's daily balancing cost, added up from its half-hours
const res = (await get(NESO + 'package_show?id=daily-balancing-costs-balancing-services-use-of-system')).result.resources.filter(r => /^Daily Balancing Costs \d{4}-\d{4}$/.test(r.name)), cost = {}, cons = {};
for (const t of await pool(res.map(r => () => get(r.url, true)), 5)) {
  const [head, ...rows] = t.replace(/^\uFEFF/, '').trim().split(/\r?\n/).map(l => l.split(',')), ic = head.indexOf('Constraints');
  for (const r of rows) { let d = r[0].slice(0, 10); if (d.includes('/')) d = d.split('/').reverse().join('-'); cost[d] = (cost[d] || 0) + r.slice(2).reduce((x, v) => x + (+v || 0), 0); cons[d] = (cons[d] || 0) + (+r[ic] || 0); }
}
const cd = Object.keys(cost).sort(), last = cd.at(-1) < b ? cd.at(-1) : b, mean = L => L.reduce((x, d) => x + cost[d], 0) / L.length, mid = L => L.map(d => cost[d]).sort((x, y) => x - y)[L.length >> 1];
const years = []; for (let y = +a.slice(0, 4); y >= 2017; y--) { const L = cd.filter(d => d >= y + a.slice(4) && d <= y + last.slice(4)); years.unshift([y, L.length, Math.round(mean(L)), Math.round(mid(L))]); }
const top = cd.filter(d => cost[d] >= 50e6 && d <= b).map(d => [d, Math.round(cost[d]), Math.round(cons[d])]);
const meta = {from: a, to: b, built: new Date().toISOString().slice(0, 10), year: {from: shift(yearBefore(b), 1), to: b, ...flows(shift(yearBefore(b), 1), b)}, before: {from: first, to: yearBefore(b), ...flows(first, yearBefore(b))},
  months: [...new Set(days(first, b).map(d => d.slice(0, 7)))].map(m => { const L = days(first, b).filter(d => d.startsWith(m)), f = flows(L[0], L.at(-1)); return [m, f.in, f.out]; }), costs: {from: cd[0], to: last, years, top}};
writeFileSync(new URL('../data/france.csv', import.meta.url), out.join('\n') + '\n');
writeFileSync(new URL('../data/france-meta.json', import.meta.url), JSON.stringify(meta, null, 1) + '\n');
console.log(out.length - 1, 'half-hours;', JSON.stringify(meta));
