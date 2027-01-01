// What Elexon settled for each day, run by run: the whole system's net Balancing Mechanism cashflow, kept as settled.csv
// on the `snapshots` branch (.github/workflows/snapshot.yml runs this).
//
//   node scripts/settled-daily.mjs <settled.csv> [all]
//
// Source: Elexon's Open Settlement Data, one zip a year (SSD_<year>.zip, System Period Data), refreshed each day and filed
// by the month a run was made. Elexon's own list of these files puts them under the BMRS data licence. The figure is
// Total System BM Cashflow: offers plus bids for every unit, above zero when NESO paid. NESO's trades are not in it, and
// nothing by station or company is read or kept.
// Beside it is the early figure this site uses (`indicative`: Elexon's indicative cashflows, offers plus bids), read once
// a day has been settled, for days since IND_FROM. With no file yet it starts from data/settled.csv, the copy the page
// falls back on. `all` reads every year again.
import {readFileSync, writeFileSync, existsSync} from 'node:fs';
import {createRequire} from 'node:module';
import {pathToFileURL} from 'node:url';
import {warn} from './snapshot-daily.mjs';
const {unzip} = createRequire(import.meta.url)('../europe.js');

export const RUNS = ['ii', 'sf', 'r1', 'r2', 'r3', 'rf', 'df'], HEAD = ['date', 'indicative', ...RUNS], FIRST = 2020, IND_FROM = '2026-01-01', IND_MAX = 40;
const API = 'https://data.elexon.co.uk/bmrs/api/v1', FILE = y => `https://www.elexon.co.uk/open-data/SSD_${y}.zip`;
const COLS = {d: 'Settlement_Date', t: 'Settlement_Run_Type', n: 'SAA_Run_Number', made: 'Flow_Run_Date', sp: 'Settlement_Period', v: 'Total_System_BM_Cashflow'};

// settlement half-hours in a London day: 48, or 46 and 50 when the clocks change
const HR = new Intl.DateTimeFormat('en-GB', {timeZone: 'Europe/London', hour: '2-digit', hourCycle: 'h23'});
const off = D => +HR.format(new Date(D + 'T00:00:00Z'));
export const halfHours = D => { const x = new Date(D + 'T00:00:00Z'); x.setUTCDate(x.getUTCDate() + 1); return 48 - 2 * (off(x.toISOString().slice(0, 10)) - off(D)); };

// one monthly file's rows, added to R: {date: {run: {key, sp: {half-hour: £}}}}. A run made again (a higher run number, or
// the same number sent later) replaces the earlier one whole, half-hour by half-hour never mixed.
export function readMonth(text, R = {}, odd = new Set()) {
  const L = text.replace(/^\uFEFF/, '').split(/\r?\n/), h = L[0].split(','), at = {};
  for (const [k, c] of Object.entries(COLS)) { at[k] = h.indexOf(c); if (at[k] < 0) throw new Error(`the settlement file has no column ${c}`); }
  for (let i = 1; i < L.length; i++) {
    if (!L[i]) continue;
    const c = L[i].split(','), d = c[at.d], t = (c[at.t] || '').toLowerCase(), v = c[at.v] === '' ? NaN : +c[at.v];
    if (c.length !== h.length || !/^\d{8}$/.test(d) || !/^\d{8}$/.test(c[at.made])) throw new Error('the settlement file could not be read');
    if (!RUNS.includes(t)) { odd.add(c[at.t]); continue; }
    if (!isFinite(v)) continue;
    const D = `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6)}`, key = String(+c[at.n]).padStart(4, '0') + c[at.made], x = (R[D] ||= {});
    if (!x[t] || key > x[t].key) x[t] = {key, sp: {}};
    if (key === x[t].key) x[t].sp[+c[at.sp]] = v;
  }
  return R;
}
// day totals to the pound: only a run with every half-hour counts
export function totals(R, short = []) {
  const out = {};
  for (const [D, x] of Object.entries(R)) for (const [t, r] of Object.entries(x)) {
    const S = Object.values(r.sp); if (S.length !== halfHours(D)) { short.push(`${D} ${t.toUpperCase()}`); continue; }
    (out[D] ||= {})[t] = Math.round(S.reduce((a, b) => a + b, 0));
  }
  return out;
}
export function fromCsv(text) {
  const note = {}, rows = new Map();
  for (const l of text.split(/\r?\n/)) {
    if (l[0] === '#') { const m = l.match(/^# (\d{4}) (.+)$/); if (m) note[m[1]] = m[2]; continue; }
    const c = l.split(','); if (!/^\d{4}-\d\d-\d\d$/.test(c[0])) continue;
    const r = {}; HEAD.slice(1).forEach((k, i) => { if (c[i + 1]) r[k] = +c[i + 1]; }); rows.set(c[0], r);
  }
  return {note, rows};
}
export const toCsv = ({note, rows}) => HEAD.join(',') + '\n' + [...rows.keys()].sort().map(D => [D, ...HEAD.slice(1).map(k => rows.get(D)[k] ?? '')].join(',')).join('\n') + '\n'
  + Object.keys(note).sort().map(y => `# ${y} ${note[y]}\n`).join('');
// the files to look at: this year's, and last year's too in January and February, when it can still change
export const years = (today, all) => { const y = +today.slice(0, 4), from = all ? FIRST : +today.slice(5, 7) < 3 ? y - 1 : y; return Array.from({length: y - from + 1}, (_, i) => from + i); };
// Which files are there. Elexon answers 403, not 404, for a file that does not exist (checked 1 January 2027 with names it
// never used), so a refusal alone cannot tell a missing file from a closed door. Only this year's file may be missing, and
// only if it has never been read and last year's still opens: nothing is settled in the first days of a year. After January
// it is a fault (`late`), reported once the earlier years are saved. Any other file refused stops the job.
export async function filesOn(Y, note, today, head) {
  const seen = {}, y0 = +today.slice(0, 4); let out = null, late = false;
  for (const y of Y) {
    const r = await head(y); if (r.ok) { seen[y] = r.headers.get('last-modified') || ''; continue; }
    if (y !== y0 || note[y] || !seen[y - 1]) throw new Error(`Elexon refused the settlement file for ${y} (HTTP ${r.status})`);
    out = y; late = today.slice(5, 7) !== '01';
  }
  return {seen, out, late};
}

const pause = n => new Promise(r => setTimeout(r, n));
async function ask(url, opt = {}, pass = [404]) {
  let last;
  for (let a = 0; a < 4; a++) {
    try {
      const r = await fetch(url, {signal: AbortSignal.timeout(180e3), headers: {'user-agent': 'Mozilla/5.0 (compatible; daily data job)'}, ...opt});
      if (r.ok || pass.includes(r.status)) return r;
      last = new Error(`HTTP ${r.status} for ${url.split('?')[0]}`); if (r.status < 500 && r.status !== 429) break;
    } catch (e) { last = e; }
    await pause(1500 * (a + 1));
  }
  throw last;
}
// this site's early figure for a day, or null where Elexon has none
async function early(D) {
  let v = 0;
  for (const side of ['offer', 'bid']) {
    const r = await ask(`${API}/balancing/settlement/indicative/cashflows/all/${side}/${D}`), L = r.ok ? (await r.json()).data : [];
    if (!L?.length) return null;
    for (const x of L) v += +x.totalCashflow || 0;
  }
  return Math.round(v);
}
async function main() {
  const [file, all] = process.argv.slice(2);
  if (!file || (all && all !== 'all')) { console.error('Usage: node scripts/settled-daily.mjs <settled.csv> [all]'); process.exit(1); }
  const base = new URL('../data/settled.csv', import.meta.url), S = fromCsv(existsSync(file) ? readFileSync(file, 'utf8') : existsSync(base) ? readFileSync(base, 'utf8') : '');
  const today = new Date().toISOString().slice(0, 10);
  const {seen, out, late} = await filesOn(years(today, all || !S.rows.size), S.note, today, y => ask(FILE(y), {method: 'HEAD'}, [403, 404]));
  if (out && !late) warn(`Settled totals: Elexon has no file for ${out} yet. Earlier years are still read.`);
  // all of them or none: a later year's run replaces an earlier year's, so they are read together and in order
  if (all || Object.keys(seen).some(y => !seen[y] || S.note[y] !== seen[y])) {
    const R = {}, odd = new Set(), short = [];
    for (const y of Object.keys(seen).sort()) {
      const r = await ask(FILE(y)), files = unzip(Buffer.from(await r.arrayBuffer())).filter(f => /SSD_\d{6}\.csv$/.test(f.name)).sort((a, b) => a.name < b.name ? -1 : 1);
      if (!files.length) throw new Error(`the settlement file for ${y} is empty`);
      for (const f of files) readMonth(f.data.toString('utf8'), R, odd);
    }
    for (const [D, x] of Object.entries(totals(R, short))) S.rows.set(D, {...S.rows.get(D), ...x});
    if (odd.size) warn(`Settled totals: run types this job does not know, left out: ${[...odd].join(', ')}.`);
    if (short.length) warn(`Settled totals: ${short.length} runs left out because half-hours are missing: ${short.slice(0, 8).join(', ')}.`);
    Object.assign(S.note, seen);
  } else console.log('Settled totals: Elexon has nothing new.');
  let n = 0;
  for (const [D, r] of [...S.rows].sort((a, b) => a[0] < b[0] ? 1 : -1)) {
    if (D < IND_FROM || n >= IND_MAX) break;
    if (r.sf == null || r.indicative != null) continue;
    n++; try { const v = await early(D); if (v != null) r.indicative = v; } catch (e) { warn(`Settled totals: the early figure for ${D} did not load: ${e.message}`); }
  }
  const text = toCsv(S); if (S.rows.size < 100) throw new Error('too few days to save');
  writeFileSync(file, text);
  const last = [...S.rows].filter(([, r]) => r.sf != null).map(x => x[0]).sort().at(-1);
  console.log(`Settled totals: ${S.rows.size} days, first bill run to ${last}, ${n} early figures read.`);
  if (late) throw new Error(`Elexon still has no settlement file for ${out}, or refuses it. The earlier years were saved.`);
}
if (import.meta.url === pathToFileURL(process.argv[1] || '').href) await main();
