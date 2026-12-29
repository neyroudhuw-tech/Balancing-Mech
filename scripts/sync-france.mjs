// Writes the figures behind the thought pieces on Insights into app/index.html (FRA, between FRANCE:BEGIN and FRANCE:END)
// from data/france.csv and data/france-meta.json.
//   npm run france:sync              rewrite the block
//   npm run france:sync -- --check   fail if the block is out of date (used by the tests)
import {readFileSync, writeFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {dirname, join} from 'node:path';
import {parseCsv} from './sync-owners.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..'), HTML = join(root, 'app/index.html');
const BEGIN = /\/\* FRANCE:BEGIN[^*]*\*\/\r?\n/, END = '/* FRANCE:END */';
// a half-hour counts as turned up or down from ON MWh (100 MW); DAY is the one shown hour by hour
export const ON = 50, DAY = '2026-10-27';
const mid = a => { const s = [...a].sort((x, y) => x - y), n = s.length; return n ? (s[(n - 1) >> 1] + s[n >> 1]) / 2 : NaN; };

export function buildBlock(records, meta, eol = '\n') {
  const problems = [], by = new Map(), one = [];
  const box = () => ({n: 0, mwh: 0, val: 0, gas: 0, gbp: 0, wind: 0, gasOn: 0, price: 0, P: [], G: []}), B = {out: box(), in: box(), tog: box()}, togDays = new Set();
  for (const r of records) {
    const f = +r.france_mw, p = +r.price_gbp, g = +r.gas_south_mwh, c = +r.gas_south_gbp, w = +r.scot_wind_down_mwh;
    if (r.price_gbp === '' || ![f, p, g, c, w].every(Number.isFinite) || g < 0 || w < 0) { problems.push(`${r.date} ${r.sp}: a figure is missing or does not fit`); continue; }
    const d = by.get(r.date) || by.set(r.date, {n: 0, out: 0, in: 0, gas: 0, gbp: 0, wind: 0, p: 0, lo: Infinity, nOut: 0, nTog: 0}).get(r.date), tog = f < 0 && g >= ON && w >= ON;
    d.n++; if (+r.sp !== d.n) problems.push(`${r.date}: half-hour ${r.sp} is out of order`);
    if (f < 0) { d.out -= f / 2; d.nOut++; } else d.in += f / 2;
    d.gas += g; d.gbp += c; d.wind += w; d.p += p; d.lo = Math.min(d.lo, p); if (tog) { d.nTog++; togDays.add(r.date); }
    for (const k of [f < 0 ? 'out' : 'in', ...(tog ? ['tog'] : [])]) { const o = B[k], e = Math.abs(f) / 2; o.n++; o.mwh += e; o.val += e * p; o.gas += g; o.gbp += c; o.wind += w; o.price += p; o.P.push(p); if (g >= ON) { o.gasOn++; o.G.push(c / g); } }
    if (r.date === DAY) one.push([f, p, Math.round(g * 2), Math.round(w * 2), Math.round(c)]);
  }
  if (!one.length) problems.push(`${DAY} is not in the data`);
  const S = {}; for (const [k, o] of Object.entries(B)) S[k] = {n: o.n, mwh: Math.round(o.mwh), sold: +(o.val / o.mwh).toFixed(2), gas: Math.round(o.gas), paid: +(o.gbp / o.gas).toFixed(2), wind: Math.round(o.wind), gasOn: o.gasOn, price: +(o.price / o.n).toFixed(2), midPrice: +mid(o.P).toFixed(2), midPaid: +mid(o.G).toFixed(2)};
  S.tog.days = togDays.size;
  const days = [...by].map(([D, d]) => [D, d.out, d.in, d.gas, d.gbp, d.wind, +(d.p / d.n).toFixed(2), d.lo, d.nOut, d.nTog, d.n].map(v => typeof v === 'number' && Math.abs(v) > 999 ? Math.round(v) : v));
  return {js: 'const FRA=' + JSON.stringify({...meta, n: records.length, s: S, days, day: {D: DAY, h: one}}) + ';' + eol, problems, n: by.size};
}

export function sync() {
  const html = readFileSync(HTML, 'utf8'), meta = JSON.parse(readFileSync(join(root, 'data/france-meta.json'), 'utf8'));
  const {js, problems, n} = buildBlock(parseCsv(readFileSync(join(root, 'data/france.csv'), 'utf8')), meta, html.includes('\r\n') ? '\r\n' : '\n');
  const m = html.match(BEGIN), e = html.indexOf(END);
  if (!m || e < 0) throw new Error('FRANCE:BEGIN / FRANCE:END markers not found in app/index.html');
  const next = html.slice(0, m.index + m[0].length) + js + html.slice(e);
  return {changed: next !== html, next, problems, n, write: () => writeFileSync(HTML, next)};
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const r = sync();
  for (const p of r.problems) console.warn('warning:', p);
  if (process.argv.includes('--check')) { if (r.changed) { console.error('The thought pieces are out of date: run npm run france:sync'); process.exit(1); } console.log('The thought pieces match their data'); }
  else { if (r.changed) r.write(); console.log(`${r.changed ? 'Wrote' : 'No change:'} ${r.n} days`); }
}
