// WP-033: performance and accessibility in a real browser (Chromium through Playwright), against the live APIs.
// Run: node scripts/regress-a11y.mjs <out folder> [date] [parts, e.g. axe-phone,keys]. Parts: axe-desktop, axe-dark,
// axe-tablet, axe-phone, perf, slow, failed, reload, keys (with the charts); all of them when left out, and side by
// side (a folder each) when given apart; run perf on its own, since it measures time.
// Serves app/ itself on localhost, like regress-pages.mjs.
// Checks: axe-core (WCAG 2.2 A and AA rules) on every menu page on a desktop, a tablet and a phone and in the dark
// theme; overflow on a tablet; load time, long tasks, memory and DOM size over repeated navigation; a long period;
// slow and failed APIs; reload and a new session from the saved state; the keyboard (skip link, Tab order, visible
// focus, Escape); chart text size and contrast. Writes results.json and summary.md to the folder.
import {createRequire} from 'node:module';
import {server} from './serve.mjs';
import {mkdir, readFile, writeFile} from 'node:fs/promises';
import path from 'node:path';

const req = createRequire(import.meta.url);
const {chromium, devices} = req('playwright'); // installed on this computer, not a dependency of the app
const AXE = req.resolve('axe-core/axe.min.js'); // devDependency

const OUT = process.argv[2] || 'regress-a11y';
const D = process.argv[3] || new Date(Date.now() - 2 * 864e5).toISOString().slice(0, 10);
const ONLY = (process.argv[4] || '').split(',').filter(Boolean), part = k => !ONLY.length || ONLY.includes(k);
const PAGES = ['home', 'overview', 'boards', 'live', 'day', 'forecasts', 'evidence', 'gaslink', 'wind', 'subsidies', 'windfarms', 'limits', 'case', 'checks', 'siting', 'area', 'batteries', 'owners', 'europe', 'insights', 'guide', 'bills', 'compare', 'builder', 'alerts', 'data', 'pro', 'about', 'admin'];
const SLOW = ['europe', 'forecasts', 'insights', 'live'];
await mkdir(OUT, {recursive: true});
const srv = server().listen(0, '127.0.0.1');
await new Promise(r => srv.once('listening', r));
const BASE = `http://localhost:${srv.address().port}/`;
const browser = await chromium.launch();
const R = {date: D, axe: {}, tablet: {}, perf: {}, slow: {}, failed: {}, reload: {}, session: {}, keyboard: {}, charts: {}};
const log = (...a) => console.log(...a);

async function viaNode(route, delay = 0, fail = null) {
  const q = route.request();
  if (fail && fail.test(q.url())) return route.fulfill({status: 503, body: 'Service Unavailable', headers: {'access-control-allow-origin': '*'}});
  if (delay) await new Promise(r => setTimeout(r, delay));
  try {
    const r = await fetch(q.url(), {method: q.method(), headers: Object.fromEntries(Object.entries(q.headers()).filter(([k]) => !/^(host|origin|referer|sec-|cookie)/i.test(k))), body: q.postDataBuffer() || undefined, signal: AbortSignal.timeout(90e3)});
    const body = Buffer.from(await r.arrayBuffer());
    const h = Object.fromEntries(r.headers);
    delete h['content-encoding']; delete h['content-length']; delete h['transfer-encoding'];
    h['access-control-allow-origin'] = '*';
    await route.fulfill({status: r.status, headers: h, body});
  } catch (e) { await route.abort('failed').catch(() => {}); }
}
async function context(opts = {}, route = {}) {
  const ctx = await browser.newContext({viewport: {width: 1366, height: 900}, serviceWorkers: 'block', ...opts});
  await ctx.route(u => !u.href.startsWith(BASE), r => viaNode(r, route.delay, route.fail));
  await ctx.addInitScript(() => {
    window.__lt = [];
    try { new PerformanceObserver(l => { for (const e of l.getEntries()) window.__lt.push(Math.round(e.duration)); }).observe({type: 'longtask', buffered: true}); } catch {}
  });
  return ctx;
}
const dayDone = page => page.waitForFunction(() => /Settlement date/.test(document.querySelector('#ccStatus')?.textContent || ''), null, {timeout: 240e3});
async function openKey(page, key) {
  const r = await page.evaluate(k => {
    const a = document.querySelector(`#side a[data-key="${k}"]`);
    if (!a) return 'no menu link';
    if (window.innerWidth < 900) document.querySelector('#menuBtn')?.click();
    a.click(); return '';
  }, key);
  await page.waitForTimeout(SLOW.includes(key) ? 7000 : 2500);
  return r;
}
async function axeRun(page) {
  if (!(await page.evaluate(() => !!window.axe))) await page.evaluate(await readFile(AXE, 'utf8'));   // not a script tag: the page's own policy refuses it
  return page.evaluate(async () => {
    const r = await axe.run(document, {runOnly: {type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice']}, resultTypes: ['violations']});
    return r.violations.map(v => ({id: v.id, impact: v.impact, n: v.nodes.length, nodes: v.nodes.slice(0, 3).map(n => n.target.join(' ') + ' :: ' + (n.failureSummary || '').split('\n').slice(1, 2).join(''))}));
  });
}

// 1. axe on every page: desktop light, desktop dark, tablet, phone; overflow on the tablet
for (const [vp, opts] of [['desktop', {}], ['dark', {colorScheme: 'dark'}], ['tablet', {...devices['iPad (gen 7)']}], ['phone', {...devices['iPhone 13']}]]) {
  if (!part('axe-' + vp)) continue;
  const ctx = await context(opts);
  const page = await ctx.newPage();
  const errs = [];
  page.on('pageerror', e => errs.push(e.message));
  if (vp === 'dark') await page.addInitScript(() => localStorage.setItem('bmw_theme', 'dark'));
  const t0 = Date.now();
  await page.goto(`${BASE}?date=${D}`);
  await dayDone(page).catch(() => errs.push('day did not load in 4 minutes'));
  if (vp === 'desktop') R.perf.dayLoadMs = Date.now() - t0;
  R.axe[vp] = {};
  for (const key of (vp === 'desktop' || vp === 'phone' ? PAGES : ['home', 'overview', 'day', 'siting', 'batteries', 'forecasts', 'data', 'guide'])) {
    await openKey(page, key);
    R.axe[vp][key] = await axeRun(page);
    if (vp === 'tablet') R.tablet[key] = await page.evaluate(() => ({overflowX: document.documentElement.scrollWidth - innerWidth, wide: [...document.querySelectorAll('main:not([hidden]) *,#pgData:not([hidden]) *')].filter(e => { const b = e.getBoundingClientRect(); return b.width && b.right > innerWidth + 2 && getComputedStyle(e).position !== 'fixed' && !e.closest('.scroll,.fig-box,.mapbox,[hidden]'); }).slice(0, 3).map(e => e.tagName + (e.id ? '#' + e.id : '') + '.' + [...e.classList].join('.'))}));
    log(vp, key, R.axe[vp][key].map(v => `${v.impact}:${v.id}(${v.n})`).join(' ') || 'clean');
  }
  R.axe[vp]._errors = errs;
  await ctx.close();
}

// 2. Performance: long tasks on the first load, then repeated navigation (memory, DOM nodes, listeners), a long period
if (part('perf')) {
  const ctx = await context();
  const page = await ctx.newPage();
  const cdp = await ctx.newCDPSession(page);
  await page.goto(`${BASE}?date=${D}`);
  await dayDone(page);
  await page.waitForTimeout(3000);
  R.perf.firstLoad = await page.evaluate(() => ({longTasks: window.__lt.length, longestMs: Math.max(0, ...window.__lt), over1s: window.__lt.filter(x => x > 1000).length, nodes: document.getElementsByTagName('*').length, htmlKB: Math.round(document.documentElement.outerHTML.length / 1024)}));
  const heap = async () => { await cdp.send('HeapProfiler.collectGarbage'); const m = await cdp.send('Performance.getMetrics').catch(async () => { await cdp.send('Performance.enable'); return cdp.send('Performance.getMetrics'); }); const g = k => m.metrics.find(x => x.name === k)?.value; return {heapMB: +(g('JSHeapUsedSize') / 2 ** 20).toFixed(1), nodes: g('Nodes'), listeners: g('JSEventListeners')}; };
  await cdp.send('Performance.enable');
  const keys = ['overview', 'day', 'siting', 'batteries', 'owners', 'area', 'data', 'guide', 'bills', 'compare', 'builder', 'alerts', 'evidence', 'home'];
  R.perf.rounds = [await heap()];
  for (let round = 1; round <= 5; round++) {
    for (const k of keys) { await page.evaluate(k => document.querySelector(`#side a[data-key="${k}"]`).click(), k); await page.waitForTimeout(400); }
    R.perf.rounds.push(await heap());
    log('round', round, JSON.stringify(R.perf.rounds.at(-1)));
  }
  // Back through history: every step should show a page
  const backs = [];
  for (let i = 0; i < 6; i++) { await page.goBack(); await page.waitForTimeout(500); backs.push(await page.evaluate(() => new URL(location.href).searchParams.get('p') || 'overview')); }
  R.perf.back = backs;
  // a long period: Compare days, last 30 days (each day about 7 MB of cashflows)
  await page.evaluate(() => document.querySelector('#side a[data-key="compare"]').click());
  await page.waitForTimeout(1000);
  const lt0 = await page.evaluate(() => window.__lt.length);
  const c0 = Date.now();
  await page.evaluate(() => document.querySelector('[data-cmppre="30"]').click());
  await page.waitForFunction(() => document.querySelectorAll('#cmp tbody tr').length >= 25 && !/Loading|Adding/i.test(document.querySelector('#cmpStatus')?.textContent || ''), null, {timeout: 600e3}).catch(() => {});
  R.perf.compare30 = await page.evaluate(lt0 => ({ms: 0, rows: document.querySelectorAll('#cmp tbody tr').length, status: document.querySelector('#cmpStatus')?.textContent.trim().slice(0, 200), longTasks: window.__lt.length - lt0, longestMs: Math.max(0, ...window.__lt.slice(lt0))}), lt0);
  R.perf.compare30.ms = Date.now() - c0;
  R.perf.after = await heap();
  log('compare30', JSON.stringify(R.perf.compare30));
  await ctx.close();
}

// 3. Slow APIs (every outside request held 4 s): the page answers input while it waits, and says it is loading
if (part('slow')) {
  const ctx = await context({}, {delay: 4000});
  const page = await ctx.newPage();
  const t0 = Date.now();
  await page.goto(`${BASE}?date=${D}`);
  await page.waitForTimeout(3000);
  const busy = await page.evaluate(() => document.querySelector('#statusText')?.textContent.trim());
  const r0 = Date.now();
  await page.evaluate(() => document.querySelector('#side a[data-key="guide"]').click());
  const respondMs = Date.now() - r0;
  const guide = await page.evaluate(() => !document.querySelector('#pgGuide').hidden);
  await page.evaluate(() => document.querySelector('#side a[data-key="overview"]').click());
  await dayDone(page).catch(() => {});
  R.slow = {statusWhileWaiting: busy, menuRespondMs: respondMs, guideOpened: guide, dayLoadMs: Date.now() - t0, kpisBusyGone: await page.evaluate(() => document.querySelector('#ccKpis')?.getAttribute('aria-busy') !== 'true')};
  log('slow', JSON.stringify(R.slow));
  await ctx.close();
}

// 4. Failed APIs: Elexon answers 503 to everything; then only NESO fails
for (const [name, re] of [['elexon', /data\.elexon\.co\.uk/], ['neso', /api\.neso\.energy/]]) {
  if (!part('failed')) continue;
  const ctx = await context({}, {fail: re});
  const page = await ctx.newPage();
  const errs = [];
  page.on('pageerror', e => errs.push(e.message));
  await page.goto(`${BASE}?date=${D}`);
  await page.waitForTimeout(name === 'elexon' ? 45000 : 5000);
  if (name === 'neso') await dayDone(page).catch(() => {});
  R.failed[name] = await page.evaluate(() => ({status: document.querySelector('#statusText')?.textContent.trim().slice(0, 240), ccStatus: document.querySelector('#ccStatus')?.textContent.trim().slice(0, 300), zero: /£0\.0m/.test(document.querySelector('#ccKpis')?.textContent || '')}));
  R.failed[name].pageErrors = errs;
  log('failed', name, JSON.stringify(R.failed[name]));
  await ctx.close();
}

// 5. Reload and a new session from the saved state (localStorage and IndexedDB)
if (part('reload')) {
  const ctx = await context();
  const page = await ctx.newPage();
  await page.goto(`${BASE}?date=${D}`);
  await dayDone(page);
  await openKey(page, 'day');   // the lens sits on Daily settlement
  await page.selectOption('#sideLens', 'assets').catch(() => {});
  await openKey(page, 'siting');
  const before = await page.evaluate(() => ({url: location.search, shown: [...document.querySelectorAll('main,[role=main]')].find(m => !m.hidden)?.id, lens: document.querySelector('#sideLens').value}));
  await page.reload();
  await page.waitForTimeout(6000);
  const after = await page.evaluate(() => ({url: location.search, shown: [...document.querySelectorAll('main,[role=main]')].find(m => !m.hidden)?.id, lens: document.querySelector('#sideLens').value}));
  R.reload = {before, after, same: before.shown === after.shown && before.lens === after.lens};
  const state = await ctx.storageState({indexedDB: true});
  await ctx.close();
  const ctx2 = await context({storageState: state});
  const p2 = await ctx2.newPage();
  await p2.goto(BASE);
  await p2.waitForTimeout(6000);
  R.session = await p2.evaluate(() => ({url: location.search, shown: [...document.querySelectorAll('main,[role=main]')].find(m => !m.hidden)?.id, lens: document.querySelector('#sideLens').value, date: document.querySelector('#date')?.value}));
  R.session.restored = R.session.shown === before.shown && R.session.lens === before.lens;
  log('reload', JSON.stringify(R.reload), 'session', JSON.stringify(R.session));
  await ctx2.close();
}

// 6. Keyboard: skip link, Tab order and visible focus, charts, the map list, Escape
if (part('keys')) {
  const ctx = await context();
  const page = await ctx.newPage();
  await page.goto(`${BASE}?date=${D}`);
  await dayDone(page);
  await page.keyboard.press('Tab');
  const first = await page.evaluate(() => ({id: document.activeElement.id, text: document.activeElement.textContent.trim(), visible: document.activeElement.getBoundingClientRect().top >= 0}));
  await page.keyboard.press('Enter');
  const skipTo = await page.evaluate(() => document.activeElement.id);
  const stops = [];
  for (let i = 0; i < 60; i++) {
    await page.keyboard.press('Tab');
    stops.push(await page.evaluate(() => {
      const e = document.activeElement, s = getComputedStyle(e), b = e.getBoundingClientRect();
      const ring = (s.outlineStyle !== 'none' && parseFloat(s.outlineWidth) > 0) || /rgb/.test(s.boxShadow);
      return {el: e.tagName.toLowerCase() + (e.id ? '#' + e.id : '') + (e.className && typeof e.className === 'string' ? '.' + e.className.split(' ')[0] : ''), name: (e.getAttribute('aria-label') || e.textContent || '').trim().slice(0, 40), ring, onScreen: b.width > 0 && b.height > 0};
    }));
  }
  // a chart: focus it, arrow keys move the readout, Enter opens the detail, Escape closes it
  const chart = await page.evaluate(() => { const c = document.querySelector('#pgData .fig-box.ic'); if (!c) return null; c.focus(); return c.id; });
  let chartKeys = null;
  if (chart) {
    await page.keyboard.press('ArrowRight'); await page.keyboard.press('ArrowRight');
    const read = await page.evaluate(id => !document.querySelector(`#${id} .icread`)?.hidden, chart);
    await page.keyboard.press('Enter'); await page.waitForTimeout(300);
    const det = await page.evaluate(id => !!document.querySelector(`#${id}`).parentElement.querySelector('.icdet:not([hidden])'), chart);
    await page.keyboard.press('Escape'); await page.waitForTimeout(200);
    const closed = await page.evaluate(id => !document.querySelector(`#${id}`).parentElement.querySelector('.icdet:not([hidden])'), chart);
    chartKeys = {chart, readout: read, detail: det, escapeCloses: closed};
  }
  // an asset profile: open from the keyboard, Escape gives focus back
  const asset = await page.evaluate(() => { const b = document.querySelector('#pgData [data-asset]'); if (!b) return null; b.focus(); return b.dataset.asset; });
  let assetKeys = null;
  if (asset) {
    await page.keyboard.press('Enter'); await page.waitForTimeout(800);
    const open = await page.evaluate(() => !document.querySelector('#asset').hidden && document.querySelector('#asset').contains(document.activeElement));
    await page.keyboard.press('Escape'); await page.waitForTimeout(300);
    const back = await page.evaluate(k => document.querySelector('#asset').hidden && document.activeElement?.dataset?.asset === k, asset);
    assetKeys = {asset, focusInside: open, escapeReturnsFocus: back};
  }
  R.keyboard = {first, skipTo, stops, noRing: stops.filter(s => !s.ring).map(s => s.el), offScreen: stops.filter(s => !s.onScreen).map(s => s.el), chartKeys, assetKeys};
  log('keyboard', JSON.stringify({first, skipTo, noRing: R.keyboard.noRing, chartKeys, assetKeys}));

  // 7. Chart readability: SVG text size and contrast against its card, light and dark
  for (const theme of ['light', 'dark']) {
    await page.evaluate(t => { localStorage.setItem('bmw_theme', t); document.documentElement.dataset.theme = t; }, theme);
    for (const key of ['day', 'forecasts', 'batteries']) {
      await openKey(page, key);
      R.charts[theme + ':' + key] = await page.evaluate(() => {
        const lum = c => { const m = c.match(/[\d.]+/g); if (!m) return null; const [r, g, b] = m.slice(0, 3).map(x => { x /= 255; return x <= .03928 ? x / 12.92 : ((x + .055) / 1.055) ** 2.4; }); return .2126 * r + .7152 * g + .0722 * b; };
        const bgOf = e => { for (let n = e; n; n = n.parentElement) { const c = getComputedStyle(n).backgroundColor; if (c && !/rgba\(0, 0, 0, 0\)|transparent/.test(c)) return c; } return 'rgb(255,255,255)'; };
        const out = {texts: 0, small: 0, minPx: 99, lowContrast: 0, minRatio: 99, examples: []};
        for (const t of document.querySelectorAll('main:not([hidden]) .fig-box svg text, #pgData:not([hidden]) .fig-box svg text')) {
          const b = t.getBoundingClientRect(); if (!b.width) continue;
          if (t.closest('[hidden]')) continue;
          const s = getComputedStyle(t), px = parseFloat(s.fontSize) * (t.ownerSVGElement.getBoundingClientRect().width / (t.ownerSVGElement.viewBox.baseVal.width || t.ownerSVGElement.getBoundingClientRect().width));
          out.texts++; out.minPx = Math.min(out.minPx, +px.toFixed(1)); if (px < 10) out.small++;
          const a = lum(s.fill), c = lum(bgOf(t.ownerSVGElement)); if (a == null || c == null) continue;
          const ratio = (Math.max(a, c) + .05) / (Math.min(a, c) + .05);
          out.minRatio = Math.min(out.minRatio, +ratio.toFixed(2));
          if (ratio < 4.5) { out.lowContrast++; if (out.examples.length < 3) out.examples.push(`${t.textContent.slice(0, 20)} ${s.fill} on ${bgOf(t.ownerSVGElement)} ${ratio.toFixed(2)}`); }
        }
        return out;
      });
      log('charts', theme, key, JSON.stringify(R.charts[theme + ':' + key]));
    }
  }
  await ctx.close();
}

await browser.close(); srv.close();
await writeFile(path.join(OUT, 'results.json'), JSON.stringify(R, null, 1));
// summary
const lines = [`# Performance and accessibility (WP-033), ${D}`, ''];
for (const [vp, pages] of Object.entries(R.axe)) {
  const all = {};
  for (const [k, vs] of Object.entries(pages)) if (k !== '_errors') for (const v of vs) { all[v.id] ??= {impact: v.impact, pages: []}; all[v.id].pages.push(`${k} (${v.n})`); }
  lines.push(`## axe, ${vp}: ${Object.keys(all).length ? Object.keys(all).length + ' rules broken' : 'no violations'}`);
  for (const [id, v] of Object.entries(all)) lines.push(`- ${v.impact} ${id}: ${v.pages.join(', ')}`);
  if (pages._errors?.length) lines.push(`- page errors: ${pages._errors.join('; ')}`);
  lines.push('');
}
lines.push('## Tablet overflow', ...Object.entries(R.tablet).map(([k, v]) => `- ${k}: ${v.overflowX > 0 ? `${v.overflowX}px too wide (${v.wide.join(', ')})` : 'fits'}`), '');
lines.push('## Performance', '```', JSON.stringify(R.perf, null, 1), '```', '', '## Slow APIs', '```', JSON.stringify(R.slow, null, 1), '```', '', '## Failed APIs', '```', JSON.stringify(R.failed, null, 1), '```', '');
lines.push('## Reload and session', '```', JSON.stringify({reload: R.reload, session: R.session}, null, 1), '```', '');
lines.push('## Keyboard', '```', JSON.stringify({...R.keyboard, stops: (R.keyboard.stops || []).map(s => `${s.el} ${s.name}${s.ring ? '' : ' (NO RING)'}`)}, null, 1), '```', '', '## Charts', '```', JSON.stringify(R.charts, null, 1), '```');
await writeFile(path.join(OUT, 'summary.md'), lines.join('\n'));
log('written', OUT);
