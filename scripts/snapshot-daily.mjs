// The daily pages' data: runs app/index.html in jsdom against the real Elexon, NESO and Carbon Intensity APIs, loads
// each day the way the dashboard does, and saves the page's own figures for it (daySnap) as days/<date>.json in the
// given folder. Then it adds them up into index.json (one line per day), league.json (this winter and this month)
// and stations/<key>.json, saves each day's battery figures (batt/<date>.json) and what League tables and Battery
// revenue open on (owners.json, and as it stood on each day in owners/; batteries.json) how often each finding held (findings.json) and the latest
// day's card for Home (home.json), and draws a link preview card per day (og/<date>.png) with headless Chrome or Edge.
// It also saves what the dashboard opens on without asking Elexon: each day's source rows (full/<date>.json, the
// page's own packDay), the last LIGHT_DAYS days' totals (light/<date>.json, together in light.json) and the unit list
// (ref.json). carbon.json is the wind turned down and the estimated CO₂ of balancing for each day of the winter, worked
// out from those copies by the page's own wwPack.
// worker/pages.mjs turns these into /day/<date>, /station/<key>, /league, the sitemap and the RSS feed.
//
//   node scripts/snapshot-daily.mjs <folder> [all | date…]
//
// With no dates it redoes the last three days (indicative figures are still being revised) and fills up to
// BACKFILL earlier days missing since FROM. .github/workflows/snapshot.yml runs it each morning and keeps the
// folder on the `snapshots` branch. A day takes about 20 seconds; CHROME names the browser if it isn't found.
import {readFileSync, writeFileSync, mkdirSync, existsSync, readdirSync, rmSync} from 'node:fs';
import {join, resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {execFileSync} from 'node:child_process';
import {tmpdir} from 'node:os';

export const FROM = '2026-10-01', BACKFILL = 100, KEEP_SERIES = 92, TOP = 25, BATT_DAYS = 30, BATT_KEEP = 40, LIGHT_DAYS = 31;
const isDate = d => /^\d{4}-\d\d-\d\d$/.test(d || '');
const shift = (d, n) => { const x = new Date(d + 'T12:00:00Z'); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
const londonToday = () => new Intl.DateTimeFormat('en-CA', {timeZone: 'Europe/London'}).format(new Date());
// file names for station keys (most are letters and digits already)
export const safeKey = k => String(k).replace(/[^A-Za-z0-9_-]/g, '_');
export const winterOf = D => { const y = +D.slice(0, 4); return (+D.slice(5, 7) >= 10 ? y : y - 1) + '-10-01'; };
const isWind = f => /wind/i.test(f || '');

// which days to load: the ones asked for, or the last three plus missing days since FROM (newest first)
export function daysToLoad(have, today, from = FROM, n = BACKFILL) {
  const last = shift(today, -1), redo = [last, shift(last, -1), shift(last, -2)].filter(d => d >= from);
  const miss = [];
  for (let d = shift(last, -3); d >= from && miss.length < n; d = shift(d, -1)) if (!have.has(d)) miss.push(d);
  return [...redo, ...miss];
}

// days since FROM up to yesterday with no snapshot saved (WP-026: missing-period detection)
export function gaps(have, today, from = FROM) {
  const out = [];
  for (let d = from, last = shift(today, -1); d <= last; d = shift(d, 1)) if (!have.has(d)) out.push(d);
  return out;
}
// a GitHub Actions warning annotation, so a problem shows on the run's summary and not only in its log
export const warn = m => console.log(`::warning::${String(m).replace(/\r?\n/g, ' ')}`);

// one line per day for index.json, the sitemap, the RSS feed and the day pages' neighbours
export function headline(s) {
  const top = [...s.st].sort((a, b) => b.off - a.off)[0], gb = s.gasMWh + s.batMWh;
  return {D: s.D, made: s.made, total: s.total, bm: s.bm, trd: s.trd, off: s.off, bid: s.bid, down: s.down, up: s.up,
    gas: gb > 0 ? Math.round(s.gasMWh / gb * 1000) / 1000 : null, ci: s.ci?.avg ?? null,
    wind: s.windMW ?? null, dem: s.demMW ?? null, brief: s.brief?.[0] ? {h: s.brief[0].h, fig: s.brief[0].fig} : null,
    top: top ? {k: top.k, n: top.n, off: top.off} : null, owner: s.owners[0] ? {n: s.owners[0].n, off: s.owners[0].off} : null};
}

// everything the station pages and the league table need, from the day snapshots (oldest first)
export function aggregate(days) {
  days = [...days].sort((a, b) => a.D.localeCompare(b.D));
  const last = days.at(-1)?.D, win = last ? winterOf(last) : null, mon = last ? last.slice(0, 7) : null;
  const st = {}, add = (T, r) => { T.off += r.off; T.bid += r.bid; T.down += Math.max(0, r.bid); T.ov += r.ov; T.oc += r.oc; T.bv += r.bv; T.days++; };
  const blank = () => ({off: 0, bid: 0, down: 0, ov: 0, oc: 0, bv: 0, days: 0});
  const mids = {win: [], mon: []};
  for (const d of days) {
    const inWin = d.D >= win, inMon = d.D.startsWith(mon);
    if (inWin && d.mid != null) mids.win.push(d.mid);
    if (inMon && d.mid != null) mids.mon.push(d.mid);
    for (const r of d.st) {
      const x = st[r.k] || (st[r.k] = {k: r.k, win: blank(), mon: blank(), all: blank(), days: []});
      Object.assign(x, {n: r.n, f: r.f, r: r.r, o: r.o, l: r.l, last: d.D});
      add(x.all, r); if (inWin) add(x.win, r); if (inMon) add(x.mon, r);
      x.days.push([d.D, r.off, r.bid, r.ov, r.bv]);
    }
  }
  const avg = a => a.length ? a.reduce((s, v) => s + v, 0) / a.length : null, L = Object.values(st);
  for (const x of L) x.days = x.days.slice(-KEEP_SERIES);
  const row = (x, P) => ({k: x.k, n: x.n, f: x.f, r: x.r, o: x.o, ...x[P]});
  const nWin = days.filter(d => d.D >= win).length, nMon = days.filter(d => d.D.startsWith(mon)).length, midMon = avg(mids.mon);
  const league = {made: new Date().toISOString().slice(0, 16) + 'Z', last,
    winter: {from: win, to: last, days: nWin,
      down: L.filter(x => isWind(x.f) && x.win.down > 0).sort((a, b) => b.win.down - a.win.down).slice(0, TOP).map(x => row(x, 'win')),
      up: L.filter(x => x.win.off > 0).sort((a, b) => b.win.off - a.win.off).slice(0, TOP).map(x => row(x, 'win'))},
    month: {from: mon && mon + '-01', to: last, days: nMon, mid: midMon && Math.round(midMon * 10) / 10,
      price: L.filter(x => x.mon.ov >= 500 && x.mon.oc > 0).map(x => ({...row(x, 'mon'), price: Math.round(x.mon.oc / x.mon.ov * 10) / 10}))
        .sort((a, b) => b.price - a.price).slice(0, TOP)}};
  const stations = L.filter(x => x.win.off || x.win.bid).sort((a, b) => (b.win.off + Math.abs(b.win.bid)) - (a.win.off + Math.abs(a.win.bid)))
    .map(x => ({k: x.k, n: x.n, f: x.f, r: x.r, o: x.o, off: x.win.off, bid: x.win.bid, down: x.win.down, last: x.last, n_days: x.days.length}));
  return {index: days.map(headline).reverse(), league, stations, each: L, winter: win};
}

// this winter by station, for League tables to open on (page: ownFromSaved); the same sums as the page's own add-up
export function ownersFile(days, made = new Date().toISOString().slice(0, 16) + 'Z') {
  const last = days.map(d => d.D).sort().at(-1); if (!last) return null;
  const a = winterOf(last), use = days.filter(d => d.D >= a && (d.off > 0 || d.bid)).sort((x, y) => x.D.localeCompare(y.D)), have = new Set(use.map(d => d.D));
  if (!use.length) return null;
  const F = {v: 1, made, a, b: use.at(-1).D, off: 0, bid: 0, trd: 0, trdMiss: 0, missing: [], byDay: {}, leads: [], st: []}, li = {}, st = {};
  for (let d = a; d <= F.b; d = shift(d, 1)) if (!have.has(d)) F.missing.push(d);
  for (const d of use) {
    F.off += d.off; F.bid += d.bid; F.trd += d.trd || 0; if (d.trd == null) F.trdMiss++;
    F.byDay[d.D] = [d.off, d.bid, d.trd];
    for (const r of d.st) {
      if (li[r.l] == null) { li[r.l] = F.leads.length; F.leads.push(r.l); }
      const x = st[r.k] || (st[r.k] = [r.k, li[r.l], 0, 0, 0]);
      x[2] += r.off; x[3] += r.bid; x[4] += Math.max(0, r.bid);
    }
  }
  F.st = Object.values(st);
  return F;
}
// the same as it stood at the end of each saved day (owners/<date>.json), so a site report's link opens on the dates it was
// made on: {date: file}. A day Elexon has revised since is added up as it is now.
export function ownersByDay(days, made) {
  return Object.fromEntries(days.map(d => [d.D, ownersFile(days.filter(x => x.D <= d.D), made)]).filter(([D, f]) => f?.b === D));
}
// the last BATT_DAYS days of battery figures up to the latest saved, for Battery revenue to open on (page: brFromSaved)
export function batteriesFile(days, made = new Date().toISOString().slice(0, 16) + 'Z') {
  const b = days.map(d => d.D).sort().at(-1); if (!b) return null;
  const a = shift(b, 1 - BATT_DAYS), use = days.filter(d => d.D >= a).sort((x, y) => x.D.localeCompare(y.D)), have = new Set(use.map(d => d.D)), missing = [];
  for (let d = a; d <= b; d = shift(d, 1)) if (!have.has(d)) missing.push(d);
  return {v: 1, made, a, b, missing, days: use};
}

// A daily record for the findings on What needs fixing: each day's measures, added up from the saved days, and whether the
// finding held that day. 1 and 5 use NESO's own daily costs, which the page loads, so they aren't here.
// The limits were agreed on 26 December 2026 with the days before it in view, so FIND_SET says from when a rule is judged on
// new days. Changing a limit or a rule: change it here and add a row to FIND_LOG; every day is worked out again.
export const FIND_SET = '2026-12-26';
export const FIND_RULES = {
  ns: {n: 2, name: 'North paid down, south paid up', rule: 'More than £100k paid to turn down in Scotland and more than £1m paid to turn up in England and Wales on the same day', down: 1e5, up: 1e6},
  gas: {n: 3, name: 'Gas against batteries', rule: 'Gas turned up more MWh than batteries that day'},
  hi: {n: 4, name: 'High prices', rule: "A station's accepted turn-up averaged five times the day's market price or more", x: 5},
  sc: {n: 6, name: 'Scotland\'s share of turn-down', rule: 'More than half of the money paid to turn down went to stations in Scotland that day'}};
export const FIND_LOG = [{date: FIND_SET, rule: 'all', change: 'First set, with the days from 1 October to 25 December 2026 in view'}];
export const FIND_REGS = ['_P', '_N', '_F', '_G', '_M', '_D', '_B', '_E', '_A', '_K', '_C', '_J', '_H', '_L'];
const isScot = r => r === '_P' || r === '_N';
export function findingDay(d) {
  const zero = () => FIND_REGS.map(() => 0), dn = zero(), up = zero(), gu = zero(), hi = [], noStack = (d.fail || []).includes('stack');
  let dnO = 0, upO = 0;   // paid outside the 14 regions (interconnectors, units with no region)
  for (const r of d.st) {
    const i = FIND_REGS.indexOf(r.r), v = Math.max(0, r.bid), u = Math.max(0, r.off);
    if (i < 0) { dnO += v; upO += u; continue; }
    dn[i] += v; up[i] += u; if (/^Gas/.test(r.f)) gu[i] += u;
  }
  // a price needs the settlement stack and the market price: without either the day is unknown, not quiet
  const priced = !noStack && d.mid > 0;
  if (priced) for (const r of d.st) if (r.off > 0 && r.ov > 0 && r.oc / r.ov / d.mid >= FIND_RULES.hi.x) hi.push([r.k, r.off, Math.round(r.oc / r.ov / d.mid * 10) / 10]);
  hi.sort((a, b) => b[1] - a[1]);
  const sum = (a, f) => a.reduce((s, v, i) => s + (f(FIND_REGS[i]) ? v : 0), 0), scot = sum(dn, isScot), south = sum(up, r => !isScot(r)), all = sum(dn, () => true) + dnO;
  const mix = noStack || d.gasMWh == null || d.batMWh == null ? null : [d.gasMWh, d.batMWh, d.gasGbp, d.batGbp];
  return {D: d.D, off: d.off, dn, dnO, up, upO, gu, mix, hi: priced ? hi : null,
    h: {ns: scot > FIND_RULES.ns.down && south > FIND_RULES.ns.up, gas: mix && mix[0] > mix[1], hi: priced ? hi.length > 0 : null, sc: scot > all / 2}};
}
// how often each finding held: days known, days held and the longest run. A missing day ends a run, because nobody knows
export function findingSums(days, a, b) {
  const by = new Map(days.map(d => [d.D, d])), out = {};
  for (const k of Object.keys(FIND_RULES)) {
    const o = out[k] = {known: 0, held: 0, run: 0, from: null, to: null}; let n = 0, start = null;
    for (let D = a; D <= b; D = shift(D, 1)) {
      const v = by.get(D)?.h[k]; if (v != null) o.known++;
      if (v) { o.held++; if (!n) start = D; if (++n > o.run) Object.assign(o, {run: n, from: start, to: D}); } else n = 0;
    }
  }
  return out;
}
export function findingsFile(days, made = new Date().toISOString().slice(0, 16) + 'Z') {
  const use = [...days].filter(d => d.D >= FROM && (d.off > 0 || d.bid)).sort((x, y) => x.D.localeCompare(y.D)); if (!use.length) return null;
  const b = use.at(-1).D, have = new Set(use.map(d => d.D)), missing = [], rec = use.map(findingDay);
  for (let D = FROM; D <= b; D = shift(D, 1)) if (!have.has(D)) missing.push(D);
  return {v: 1, made, a: FROM, b, missing, set: FIND_SET, rules: FIND_RULES, log: FIND_LOG, regs: FIND_REGS, sums: findingSums(rec, FROM, b), days: rec};
}

// the days Wasted wind opens on (page: wwLoad): this winter so far, from the rows wwPack made
export function carbonFile(rows, m, made = new Date().toISOString().slice(0, 16) + 'Z') {
  const b = rows.map(r => r.D).sort().at(-1); if (!b) return null;
  const a = winterOf(b), days = rows.filter(r => r.D >= a).sort((x, y) => x.D.localeCompare(y.D)), have = new Set(days.map(r => r.D)), missing = [];
  for (let D = a; D <= b; D = shift(D, 1)) if (!have.has(D)) missing.push(D);
  return {v: 1, m, made, a, b, missing, days};
}

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
export const fmtM = v => { const a = Math.abs(v); return (v < 0 ? '−' : '') + (a >= 1e6 ? '£' + (a / 1e6).toFixed(a >= 1e8 ? 0 : a >= 1e7 ? 1 : 2) + 'm' : a >= 1e3 ? '£' + Math.round(a / 1e3) + 'k' : '£' + Math.round(a)); };
export const dayWords = D => new Date(D + 'T12:00:00Z').toLocaleDateString('en-GB', {weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC'});

// a link preview card, as a page for the browser to photograph (1200 × 630): the brand, the coast, x.in and a last line
const cardStat = (n, l) => `<div class="s"><b>${esc(n)}</b><span>${esc(l)}</span></div>`;
function cardFrame(land, fonts, inner, foot) {
  return `<!doctype html><html><head><meta charset="utf-8"><style>
${fonts ? `@font-face{font-family:SG;src:url(${fonts}/spacegrotesk-latin.woff2)}@font-face{font-family:In;src:url(${fonts}/inter-latin.woff2)}` : ''}
html,body{margin:0;width:1200px;height:630px;overflow:hidden}
body{background:linear-gradient(135deg,#06291e 0%,#0a4a35 55%,#00804b 100%);color:#fff;font-family:In,system-ui,sans-serif;position:relative}
.t{position:absolute;left:72px;top:56px;width:760px}
.b{display:flex;align-items:center;gap:14px;font-family:SG,system-ui,sans-serif;font-weight:700;font-size:38px;letter-spacing:-.5px}
.l{width:48px;height:48px;border-radius:13px;background:linear-gradient(135deg,#0a4a35,#00a862);display:grid;place-items:center;box-shadow:0 0 0 2px rgba(255,255,255,.25)}
.d{font-size:26px;opacity:.8;margin:34px 0 4px}
.n{font-family:SG,system-ui,sans-serif;font-weight:700;font-size:112px;line-height:1;letter-spacing:-2px}
.c{font-size:30px;opacity:.88;margin:6px 0 34px}
.g{display:flex;gap:18px}
.s{background:rgba(255,255,255,.09);border:1px solid rgba(255,255,255,.18);border-radius:18px;padding:16px 20px;width:220px}
.s b{display:block;font-family:SG,system-ui,sans-serif;font-size:34px;line-height:1.1}.s span{font-size:19px;opacity:.82}
.h{font-family:SG,system-ui,sans-serif;font-weight:700;font-size:64px;line-height:1.08;letter-spacing:-1px;margin:30px 0 34px}
.u{position:absolute;left:72px;bottom:40px;font-size:22px;opacity:.72}
svg.m{position:absolute;right:56px;top:30px;height:570px}
</style></head><body>
${land ? `<svg class="m" viewBox="0 0 621 1115"><path d="${esc(land)}" fill="rgba(255,255,255,.13)" stroke="rgba(255,255,255,.35)" stroke-width="2"/></svg>` : ''}
<div class="t"><div class="b"><span class="l"><svg viewBox="0 0 16 16" width="26" height="26"><path d="M2 11h3l2-6 2 8 2-4h3" fill="none" stroke="#fff" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg></span>ConstraintIQ</div>
${inner}</div>
<div class="u">${esc(foot)}</div>
</body></html>`;
}
// a day's card
export function cardHtml(s, land, fonts) {
  const top = [...s.st].sort((a, b) => b.off - a.off)[0];
  return cardFrame(land, fonts, `<div class="d">${esc(dayWords(s.D))}</div>
<div class="n">${esc(fmtM(s.total))}</div>
<div class="c">${s.trd == null ? 'net in the Balancing Mechanism' : 'in the Balancing Mechanism and NESO trades'}</div>
<div class="g">${cardStat(fmtM(s.off), 'paid to turn up')}${cardStat(fmtM(s.down), 'paid to turn down in Scotland')}${top ? cardStat(top.n.length > 16 ? top.n.slice(0, 15) + '…' : top.n, `top paid, ${fmtM(top.off)}`) : ''}</div>`,
  `constraintiq.uk/day/${s.D} · indicative, from Elexon and NESO data`);
}
// a page's card (scripts/plain-daily.mjs): its name, its headline and up to three of its figures [[figure, label]…]
export function pageCardHtml({name, h1, keys, path}, land, fonts) {
  return cardFrame(land, fonts, `<div class="d">${esc(name)}</div><div class="h">${esc(h1)}</div>${keys.length ? `<div class="g">${keys.slice(0, 3).map(k => cardStat(...k)).join('')}</div>` : ''}`,
    `constraintiq.uk${path} · from Elexon, NESO and other public data`);
}

export function findBrowser() {
  const c = [process.env.CHROME, '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium', '/usr/bin/chromium-browser',
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files/Google/Chrome/Application/chrome.exe'];
  return c.find(p => p && existsSync(p));
}
export function drawCard(browser, html, out) {
  const dir = join(tmpdir(), 'ciq-card'), f = join(dir, 'card.html');
  mkdirSync(dir, {recursive: true}); writeFileSync(f, html);
  execFileSync(browser, ['--headless=new', '--disable-gpu', '--no-sandbox', '--hide-scrollbars', '--force-device-scale-factor=1',
    `--screenshot=${resolve(out)}`, '--window-size=1200,630', pathToFileURL(f).href], {stdio: 'ignore', timeout: 60e3});
}

async function main(folder, asked) {
  const {JSDOM, VirtualConsole} = await import('jsdom'), {IDBFactory} = await import('fake-indexeddb');
  const dd = join(folder, 'days'), sd = join(folder, 'stations'), od = join(folder, 'og');
  for (const d of [dd, sd, od]) mkdirSync(d, {recursive: true});
  const have = new Set(readdirSync(dd).filter(f => f.endsWith('.json')).map(f => f.slice(0, 10)));
  // the saved days' headlines, for the brief's comparison with the days before
  const hist = new Map([...have].map(D => [D, headline(JSON.parse(readFileSync(join(dd, D + '.json'), 'utf8')))]));
  // oldest first, so each day's brief can compare it with the days saved before it
  // `all` redoes every saved day as well (after the snapshot's contents change)
  const all = asked[0] === 'all', todo = [...new Set(all ? [...have, ...daysToLoad(have, londonToday())] : asked.length ? asked : daysToLoad(have, londonToday()))].sort();
  const html = readFileSync(new URL('../app/index.html', import.meta.url), 'utf8');
  const vc = new VirtualConsole();
  vc.on('error', m => process.stderr.write('page: ' + String(m).slice(0, 200) + '\n'));
  const T = {noProxy: true, keepRaw: true};
  const dom = new JSDOM(html, {url: 'http://localhost/', runScripts: 'dangerously', pretendToBeVisual: true, virtualConsole: vc, beforeParse(w) {
    w.__bmwTest = T;
    w.ResizeObserver = class { observe() {} disconnect() {} };
    w.indexedDB = new IDBFactory();
    w.AbortController = AbortController; w.AbortSignal = AbortSignal;
    w.fetch = (u, i) => fetch(u, i);
  }});
  const w = dom.window, $ = s => w.document.querySelector(s);
  const until = async (f, ms) => { const t = Date.now(); while (!f()) { if (Date.now() - t > ms) throw new Error('timed out'); await new Promise(r => setTimeout(r, 300)); } };
  // the page loads yesterday by itself at start-up: let that finish first
  await until(() => w.document.readyState === 'complete' && T.daySnap && (T.MODEL() || /Could not/.test($('#statusText').textContent)) && !$('#go').disabled, 5 * 60e3);
  // the source rows of the day just loaded, packed for the dashboard; a day with a part missing keeps its earlier copy
  const fd = join(folder, 'full'), first = T.rawDay; mkdirSync(fd, {recursive: true});
  const pack = D => {
    const raw = [T.rawDay, first].find(r => r?.D === D);
    try { if (!raw) throw new Error('its source rows were not kept'); writeFileSync(join(fd, D + '.json'), JSON.stringify(T.packDay(raw))); return true; }
    catch (e) { warn(`${D}: the dashboard's copy was not saved (${e.message})`); return false; }
  };
  const load = async D => {
    $('#date').value = D;
    $('#form').dispatchEvent(new w.Event('submit', {cancelable: true}));
    await new Promise(r => setTimeout(r, 200));
    try { await until(() => !$('#go').disabled, 10 * 60e3); } catch (e) { warn(`${D} timed out`); return null; }
    const M = T.MODEL();
    if (!M || M.D !== D) { warn(`${D} did not load: ${$('#statusText').textContent}`); return null; }
    return M;
  };
  const browser = findBrowser(), land = T.GB?.land, fonts = new URL('../app/fonts', import.meta.url).href;
  if (!browser) console.warn('No Chrome or Edge found (set CHROME): no preview cards this time.');
  let n = 0, home = null;
  for (const D of todo) {
    const t0 = Date.now();
    const M = await load(D);
    if (!M) continue;
    if (M.cfOff <= 0 && !M.trdCost) { console.warn(D, 'has no balancing data yet'); continue; }
    pack(D);
    const s = T.daySnap(M, [...hist.values()].filter(x => x.D < D));
    if (s.fail.length && have.has(D) && !all) { warn(`${D} partly failed (${s.fail.join(', ')}): kept the earlier snapshot`); continue; }
    if (s.fail.length) warn(`${D} saved with parts missing: ${s.fail.join(', ')}`);
    writeFileSync(join(dd, D + '.json'), JSON.stringify(s));
    if (!home || D > home.D) home = {D, html: T.homeDay(M)};
    hist.set(D, headline(s));
    if (browser) try { drawCard(browser, cardHtml(s, land, fonts), join(od, D + '.png')); } catch (e) { console.warn(D, 'card failed:', e.message); }
    n++;
    console.log(`${D}: ${fmtM(s.total)}, ${s.st.length} stations${s.fail.length ? ', missing ' + s.fail.join(', ') : ''} (${((Date.now() - t0) / 1000).toFixed(0)} s)`);
  }
  // earlier days whose page was saved before the dashboard's copies began: the copy alone, BACKFILL at a time
  const noPack = [...have].filter(D => !existsSync(join(fd, D + '.json'))).sort().reverse().slice(0, BACKFILL);
  for (const D of noPack) if (await load(D)) pack(D);
  // day totals and station payments for the comparisons with the days before
  const ld = join(folder, 'light'); mkdirSync(ld, {recursive: true});
  const lHave = () => readdirSync(ld).filter(f => f.endsWith('.json')).map(f => f.slice(0, 10)), ls = new Set(lHave());
  for (let i = LIGHT_DAYS; i >= 1; i--) {
    const D = shift(londonToday(), -i); if (ls.has(D) && i > 3) continue;
    try {
      const made = new Date().toISOString(), c = await T.loadLight(D);
      if (!(c.off > 0) || !c.trdOk) throw new Error('not complete yet');
      writeFileSync(join(ld, D + '.json'), JSON.stringify({made, ...c}));
    } catch (e) { (i > 1 ? warn : console.warn)(`${D}: day totals not saved (${e.message})`); }
  }
  for (const D of lHave()) if (D < shift(londonToday(), -LIGHT_DAYS)) rmSync(join(ld, D + '.json'));
  writeFileSync(join(folder, 'light.json'), JSON.stringify({v: 1, days: lHave().sort().map(D => JSON.parse(readFileSync(join(ld, D + '.json'), 'utf8')))}));
  try { const c = JSON.parse(w.localStorage.getItem('bmw_ref')); if (c.u.length > 1000) writeFileSync(join(folder, 'ref.json'), JSON.stringify({v: 1, made: new Date(c.t).toISOString(), u: c.u})); }
  catch (e) { warn(`the unit list was not saved (${e.message})`); }
  // wind turned down and the CO₂ of balancing, from the days' copies: a row is kept until its copy or the rules change
  try {
    const cf = join(folder, 'carbon.json'), was = existsSync(cf) ? JSON.parse(readFileSync(cf, 'utf8')) : null, rows = new Map(was?.m === T.WW_V ? was.days.map(r => [r.D, r]) : []);
    const ref = await T.loadRef(), last = readdirSync(fd).map(f => f.slice(0, 10)).filter(isDate).sort().at(-1); let k = 0;
    for (const D of readdirSync(fd).map(f => f.slice(0, 10)).filter(D => isDate(D) && last && D >= winterOf(last)).sort()) {
      const p = JSON.parse(readFileSync(join(fd, D + '.json'), 'utf8')); if (rows.get(D)?.made === p.made) continue;
      try { rows.set(D, {...T.wwPack(T.openPack(p, ref)), made: p.made}); k++; } catch (e) { warn(`${D}: wind and CO₂ not worked out (${e.message})`); }
    }
    const F = carbonFile([...rows.values()], T.WW_V); if (F) { writeFileSync(cf, JSON.stringify(F)); console.log(`Wind turned down and CO₂: ${k} days worked out, ${F.days.length} in all`); }
  } catch (e) { warn(`wind turned down and CO₂ not saved (${e.message})`); }
  // battery figures, a day at a time: the last three days again, and any of the last BATT_DAYS not saved yet
  const bd = join(folder, 'batt'); mkdirSync(bd, {recursive: true});
  const bHave = () => readdirSync(bd).filter(f => f.endsWith('.json')).map(f => f.slice(0, 10)), y = shift(londonToday(), -1), bs = new Set(bHave());
  for (let i = BATT_DAYS - 1; i >= 0; i--) {
    const D = shift(y, -i); if (bs.has(D) && i > 2) continue;
    try { writeFileSync(join(bd, D + '.json'), JSON.stringify(await T.battSave(D))); console.log(`${D}: batteries saved`); }
    catch (e) { (i ? warn : console.warn)(`${D}: battery figures not ${bs.has(D) ? 'updated, kept the earlier ones' : 'saved'} (${e.message})`); }
  }
  for (const D of bHave()) if (D < shift(y, -BATT_KEEP)) rmSync(join(bd, D + '.json'));
  const days = readdirSync(dd).filter(f => f.endsWith('.json')).map(f => JSON.parse(readFileSync(join(dd, f), 'utf8')));
  const today = londonToday(), A = aggregate(days), missing = gaps(new Set(days.map(x => x.D)), today);
  // yesterday is often not settled at the early run, so only older gaps are worth a warning
  const old = missing.filter(d => d < shift(today, -1));
  if (old.length) warn(`${old.length} day${old.length > 1 ? 's' : ''} since ${FROM} not saved: ${old.slice(0, 20).join(', ')}${old.length > 20 ? ' …' : ''}`);
  writeFileSync(join(folder, 'index.json'), JSON.stringify(A.index));
  writeFileSync(join(folder, 'league.json'), JSON.stringify(A.league));
  writeFileSync(join(folder, 'stations.json'), JSON.stringify(A.stations));
  const fF = findingsFile(days); if (fF) writeFileSync(join(folder, 'findings.json'), JSON.stringify(fF));
  const oF = ownersFile(days), bF = batteriesFile(bHave().map(D => JSON.parse(readFileSync(join(bd, D + '.json'), 'utf8'))));
  if (oF) writeFileSync(join(folder, 'owners.json'), JSON.stringify(oF));
  const wd = join(folder, 'owners'); rmSync(wd, {recursive: true, force: true}); mkdirSync(wd, {recursive: true});
  for (const [D, f] of Object.entries(ownersByDay(days))) writeFileSync(join(wd, D + '.json'), JSON.stringify(f));
  if (bF) writeFileSync(join(folder, 'batteries.json'), JSON.stringify(bF));
  // the latest day's card for Home (an older day being redone never replaces it) and the views of its opening
  // flight, on the winter so far, which the Worker sends with the page; views that can't be made leave the earlier ones
  const hp = join(folder, 'home.json'), was = existsSync(hp) ? JSON.parse(readFileSync(hp, 'utf8')) : null;
  if (!home || home.D !== A.index[0]?.D) home = was;
  if (home) {
    try { if (!oF || !fF) throw new Error('no saved winter'); home.slides = T.homeSlides(T.homeSaved(oF, fF, bF)); }
    catch (e) { warn(`Home's flight was not updated (${e.message})`); if (was?.slides) home.slides = was.slides; }
    writeFileSync(hp, JSON.stringify(home));
  }
  // NESO's skip rates for the same dates (page: skLoad); one that fails leaves the earlier copy, which the page ignores
  // unless its dates match
  if (bF) try { const s = await T.skFetch(bF.a, bF.b); if (!s.days.length) throw new Error('no days published'); writeFileSync(join(folder, 'skips.json'), JSON.stringify({v: 1, made: new Date().toISOString().slice(0, 16) + 'Z', ...s})); console.log(`Skip rates saved to ${s.days.at(-1)}`); }
  catch (e) { warn(`NESO's skip rates not saved (${e.message})`); }
  rmSync(sd, {recursive: true, force: true}); mkdirSync(sd, {recursive: true});
  for (const x of A.each) if (x.win.off || x.win.bid || x.days.length) writeFileSync(join(sd, safeKey(x.k) + '.json'), JSON.stringify(x));
  console.log(`Saved ${n} of ${todo.length} days; ${days.length} days and ${A.stations.length} stations this winter in ${folder}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [folder, ...dates] = process.argv.slice(2);
  if (!folder || !(dates.length === 1 && dates[0] === 'all') && dates.some(d => !isDate(d))) { console.error('Usage: node scripts/snapshot-daily.mjs <folder> [all | YYYY-MM-DD…]'); process.exit(1); }
  main(folder, dates).then(() => process.exit(0), e => { console.error(e); process.exit(1); });
}
