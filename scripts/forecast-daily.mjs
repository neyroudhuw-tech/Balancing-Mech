// The daily track record for the Forecasts page: runs app/index.html in jsdom against the real APIs, forecasts tomorrow's
// national demand with the dashboard's model, and scores earlier days once Elexon has published them.
//
//   node scripts/forecast-daily.mjs <forecasts.csv>
//
// Run after noon UTC, so NESO's day-ahead forecast for tomorrow (published by noon) is out and both start level.
// .github/workflows/forecast.yml runs it each day and keeps the file on the `forecasts` branch, which the page reads.
// Columns: date, sp, model, ours_mw, neso_mw, actual_mw, made_at, corr_mw (NESO's forecast, corrected; added in v3, on v5's inputs since v5). A day's forecast is never rewritten; NESO's figure
// becomes the one published by noon the day before (what the page tests against) and the actual is added once complete.
import {readFileSync, writeFileSync, existsSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {JSDOM, VirtualConsole} from 'jsdom';
import {IDBFactory} from 'fake-indexeddb';

const HEAD = ['date', 'sp', 'model', 'ours_mw', 'neso_mw', 'actual_mw', 'made_at', 'corr_mw'];

// rows keyed by date and half-hour
export function readTrack(text) {
  const out = new Map(), L = (text || '').trim().split(/\r?\n/), h = (L.shift() || '').split(',');
  for (const l of L) {
    const c = l.split(','), r = Object.fromEntries(h.map((k, i) => [k, c[i] ?? '']));
    if (r.date && +r.sp) out.set(`${r.date}|${+r.sp}`, r);
  }
  return out;
}
export function writeTrack(rows) {
  const L = [...rows.values()].sort((a, b) => a.date.localeCompare(b.date) || a.sp - b.sp);
  return [HEAD.join(','), ...L.map(r => HEAD.map(k => r[k] ?? '').join(','))].join('\n') + '\n';
}
const mw = v => (v > 0 && isFinite(v) ? String(Math.round(v)) : '');

// fold one run into the record: tomorrow's forecast (if not already made), and NESO's and the actual for earlier days
export function update(rows, {tom, ours, corr, model, made, fc, act}) {
  if (ours) for (let sp = 1; sp <= 50; sp++) {
    const k = `${tom}|${sp}`;
    if (rows.has(k) || !(ours[sp] > 0)) continue;
    rows.set(k, {date: tom, sp: String(sp), model, ours_mw: mw(ours[sp]), neso_mw: mw(fc[tom]?.[sp]), actual_mw: '', made_at: made, corr_mw: mw(corr?.[sp])});
  }
  for (const r of rows.values()) {
    // tomorrow's NESO figure only fills a blank (a run that could not reach NESO); earlier days take the noon-before one
    if (r.date === tom && !r.neso_mw && fc[tom]?.[+r.sp] > 0) r.neso_mw = mw(fc[tom][+r.sp]);
    if (r.date >= tom) continue;
    const a = act[r.date], f = fc[r.date];
    if (f?.[+r.sp] > 0) r.neso_mw = mw(f[+r.sp]);
    if (a && a.length === 49 && !r.actual_mw) r.actual_mw = mw(a[+r.sp]);
  }
  return rows;
}

async function main(file) {
  const html = readFileSync(new URL('../app/index.html', import.meta.url), 'utf8');
  const vc = new VirtualConsole();
  vc.on('error', m => process.stderr.write('page: ' + String(m).slice(0, 200) + '\n'));
  // only what the forecast needs; the page's own day load is answered with nothing
  const need = /api\.neso\.energy|\/demand\/outturn|\/forecast\/demand|\/datasets\/NDF|\/generation\/actual\/per-type\/wind-and-solar|\/forecast\/generation\/wind-and-solar|open-meteo\.com/;
  const T = {demand: true, lab: true, noProxy: true};
  const dom = new JSDOM(html, {url: 'http://localhost/', runScripts: 'dangerously', pretendToBeVisual: true, virtualConsole: vc, beforeParse(w) {
    w.__bmwTest = T;
    w.ResizeObserver = class { observe() {} disconnect() {} };
    w.indexedDB = new IDBFactory();
    w.AbortController = AbortController; w.AbortSignal = AbortSignal;
    w.fetch = (u, i) => need.test(String(u)) ? fetch(u, i) : Promise.resolve(new Response('[]', {status: 404}));
  }});
  const w = dom.window;
  const until = async (f, ms) => { const t = Date.now(); while (!f()) { if (Date.now() - t > ms) throw new Error('timed out'); await new Promise(r => setTimeout(r, 500)); } };
  await until(() => w.document.readyState === 'complete' && T.loadDemand, 60e3);
  T.loadDemand();
  await until(() => T.DEM.act && !T.DEM.busy || T.DEM.err, 20 * 60e3);
  if (T.DEM.err) throw new Error('demand did not load: ' + T.DEM.err);
  const D = T.DEM, tom = T.shift(T.londonToday(), 1), model = 'v' + T.demVer();
  const ours = D.fwx ? T.demPredict(tom, D.wx, tom) : null, corr = D.fwx && D.fc[tom] ? T.demCorr(tom, tom) : null;
  // WP-026: problems show as warnings on the run's summary, not only in its log
  const warn = m => console.log(`::warning::${m}`);
  if (T.DEM.fail.length) warn('Did not load: ' + T.DEM.fail.join(', '));
  if (!ours || !ours.some(v => v > 0)) warn(`No forecast for ${tom} (no weather forecast)`);
  if (!D.fc[tom]?.some(v => v > 0)) warn(`NESO's day-ahead forecast for ${tom} did not load: neso_mw and corr_mw are blank for it`);
  const rows = update(readTrack(existsSync(file) ? readFileSync(file, 'utf8') : ''), {tom, ours, corr, model, made: new Date().toISOString().slice(0, 16) + 'Z', fc: D.fc, act: D.act});
  writeFileSync(file, writeTrack(rows));
  const days = new Set([...rows.values()].map(r => r.date));
  console.log(`Forecast ${tom} with model ${model}; ${days.size} days in ${file}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const file = process.argv[2];
  if (!file) { console.error('Usage: node scripts/forecast-daily.mjs <forecasts.csv>'); process.exit(1); }
  main(file).then(() => process.exit(0), e => { console.error(e); process.exit(1); });
}
