// Writes the case study's half-hours into app/index.html (CASE, between CASE:BEGIN and CASE:END) from
// data/case-seagreen.csv and data/case-meta.json.
//   npm run case:sync              rewrite the block
//   npm run case:sync -- --check   fail if the block is out of date (used by the tests)
import {readFileSync, writeFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {dirname, join} from 'node:path';
import {parseCsv} from './sync-owners.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const HTML = join(root, 'app/index.html');
const BEGIN = /\/\* CASE:BEGIN[^*]*\*\/\r?\n/;
const END = '/* CASE:END */';
export const BOUNDS = ['ssen_s', 'sse_sp2', 'scotex'], TIGHT = 0.95;
// a whole number as three base-36 characters; '---' where there is none
const c3 = v => v == null ? '---' : Math.round(v).toString(36).padStart(3, '0');

export function buildBlock(records, meta, eol = '\n') {
  const problems = [], num = v => v === '' || v == null ? null : +v, n = {}, S = {w: '', s: '', p: '', f: '', l: ''}, paid = [0, 0];
  const B = BOUNDS.map(() => ({n: 0, t: 0, sg: 0, sgt: 0, sc: 0, sct: 0}));
  for (const r of records) {
    const w = num(r.scot_wind_down_mwh), s = num(r.seagreen_down_mwh), p = num(r.seagreen_plan_mwh);
    if (!(w >= 0) || !(s >= 0) || !(p >= 0) || s > w + 0.02) { problems.push(`${r.date} ${r.sp}: a figure is missing or does not fit`); continue; }
    n[r.date] = (n[r.date] || 0) + 1; if (+r.sp !== n[r.date]) problems.push(`${r.date}: half-hour ${r.sp} is out of order`);
    // MW averaged over the half-hour
    S.w += c3(w * 2); S.s += c3(s * 2); S.p += c3(p * 2); S.f += c3(num(r.sse_sp2_flow_mw)); S.l += c3(num(r.sse_sp2_limit_mw));
    paid[0] += +r.scot_wind_paid_gbp; paid[1] += +r.seagreen_paid_gbp;
    BOUNDS.forEach((b, i) => { const f = num(r[b + '_flow_mw']), l = num(r[b + '_limit_mw']), o = B[i]; if (f == null || !(l > 0)) return;
      o.n++; o.sg += s; o.sc += w; if (f >= TIGHT * l) { o.t++; o.sgt += s; o.sct += w; } });
  }
  const js = 'const CASE=' + JSON.stringify({a: meta.from, b: meta.to, built: meta.built, units: meta.units, n: Object.values(n), paid: paid.map(Math.round), gas: [meta.gas_up_mwh, meta.gas_up_gbp],
    bn: B.map(o => [o.n, o.t, ...[o.sg, o.sgt, o.sc, o.sct].map(Math.round)]), ...S}) + ';' + eol;
  return {js, problems, n: Object.keys(n).length};
}

export function sync() {
  const html = readFileSync(HTML, 'utf8');
  const meta = JSON.parse(readFileSync(join(root, 'data/case-meta.json'), 'utf8'));
  const {js, problems, n} = buildBlock(parseCsv(readFileSync(join(root, 'data/case-seagreen.csv'), 'utf8')), meta, html.includes('\r\n') ? '\r\n' : '\n');
  const m = html.match(BEGIN), e = html.indexOf(END);
  if (!m || e < 0) throw new Error('CASE:BEGIN / CASE:END markers not found in app/index.html');
  const start = m.index + m[0].length, next = html.slice(0, start) + js + html.slice(e);
  return {changed: next !== html, next, problems, n, write: () => writeFileSync(HTML, next)};
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const check = process.argv.includes('--check'), r = sync();
  for (const p of r.problems) console.warn('warning:', p);
  if (check) { if (r.changed) { console.error('The case study is out of date: run npm run case:sync'); process.exit(1); } console.log('The case study matches its data'); }
  else { if (r.changed) r.write(); console.log(`${r.changed ? 'Wrote' : 'No change:'} ${r.n} days`); }
}
