// WP-031: open every page of the menu in a real browser (Chromium through Playwright), on a desktop and a phone
// screen, and record what each page did: load errors, failed requests, overflow, headings, charts, tables, buttons.
// Run: node scripts/regress-pages.mjs <out folder> [date]. Serves app/ itself on localhost (Admin shows there).
// Requests to the data sources are made by Node (page.route), so they go through this computer's own network
// settings and certificate checks; set NODE_USE_ENV_PROXY=1 where a proxy is needed.
import {createRequire} from 'node:module';
import {server} from './serve.mjs';
import {mkdir, writeFile} from 'node:fs/promises';
import path from 'node:path';

// Playwright is not a dependency of the app: use the copy installed on this computer
const {chromium, devices} = createRequire(import.meta.url)('playwright');

const OUT = process.argv[2] || 'regress';
const D = process.argv[3] || new Date(Date.now() - 2 * 864e5).toISOString().slice(0, 10);
const PAGES = ['home', 'overview', 'boards', 'live', 'day', 'forecasts', 'evidence', 'gaslink', 'wind', 'subsidies', 'windfarms', 'limits', 'case', 'checks', 'siting', 'area', 'batteries', 'owners', 'europe', 'insights', 'guide', 'bills', 'compare', 'builder', 'alerts', 'data', 'pro', 'about', 'admin'];
await mkdir(OUT, {recursive: true});
const srv = server().listen(0, '127.0.0.1');
await new Promise(r => srv.once('listening', r));
const BASE = `http://localhost:${srv.address().port}/`;
const browser = await chromium.launch();
const report = [];

async function viaNode(route) {
  const req = route.request();
  try {
    const r = await fetch(req.url(), {method: req.method(), headers: Object.fromEntries(Object.entries(req.headers()).filter(([k]) => !/^(host|origin|referer|sec-|cookie)/i.test(k))), body: req.postDataBuffer() || undefined, signal: AbortSignal.timeout(90e3)});
    const body = Buffer.from(await r.arrayBuffer());
    const h = Object.fromEntries(r.headers);
    delete h['content-encoding']; delete h['content-length']; delete h['transfer-encoding'];
    h['access-control-allow-origin'] = '*';
    await route.fulfill({status: r.status, headers: h, body});
  } catch (e) { await route.abort('failed'); }
}

for (const [vp, ctxOpts] of [['desktop', {viewport: {width: 1366, height: 900}}], ['phone', {...devices['iPhone 13']}]]) {
  const ctx = await browser.newContext({...ctxOpts, serviceWorkers: 'block'});
  await ctx.route(u => !u.href.startsWith(BASE), viaNode);
  const page = await ctx.newPage();
  let errs = [], fails = [];
  page.on('pageerror', e => errs.push('pageerror: ' + e.message));
  page.on('console', m => { if (m.type() === 'error') errs.push('console: ' + m.text().slice(0, 300)); });
  page.on('response', r => { if (r.status() >= 400) fails.push(`${r.status()} ${r.url().slice(0, 160)}`); });
  page.on('requestfailed', r => fails.push(`failed ${r.url().slice(0, 160)}: ${r.failure()?.errorText}`));
  const t0 = Date.now();
  await page.goto(`${BASE}?date=${D}`, {waitUntil: 'load'});
  // the day loads once; then every page is reached through the menu, as a visitor would
  await page.waitForFunction(() => /Settlement date/.test(document.querySelector('#ccStatus')?.textContent || ''), null, {timeout: 240e3}).catch(() => errs.push('the day did not finish loading in 4 minutes'));
  const dayMs = Date.now() - t0;
  for (const key of PAGES) {
    errs = []; fails = [];
    const s0 = Date.now();
    const open = await page.evaluate(k => {
      const a = document.querySelector(`#side a[data-key="${k}"]`);
      if (!a) return 'no menu link';
      if (getComputedStyle(document.querySelector('#side')).visibility === 'hidden' || window.innerWidth < 900) document.querySelector('#menuBtn')?.click();
      a.click(); return '';
    }, key);
    await page.waitForTimeout(key === 'europe' || key === 'forecasts' || key === 'insights' ? 8000 : 3000);
    const info = await page.evaluate(() => {
      const main = [...document.querySelectorAll('main')].filter(m => !m.hidden);
      const vis = el => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
      const root = main[0] || document.body;
      const wide = [...root.querySelectorAll('*')].filter(e => { const r = e.getBoundingClientRect(); return r.right > innerWidth + 2 && r.width > 0 && !e.closest('.scroll,.icwrap,svg,pre,table,.mapbox,.tabs,[class*=scroll]') && getComputedStyle(e).position !== 'fixed'; }).slice(0, 5).map(e => `${e.tagName.toLowerCase()}${e.id ? '#' + e.id : ''}.${[...e.classList].join('.')}`);
      return {url: location.search, title: document.title, mains: main.map(m => m.id), h1: [...document.querySelectorAll('h1')].filter(vis).length,
        overflowX: document.documentElement.scrollWidth > innerWidth + 1, wide,
        charts: [...root.querySelectorAll('svg')].filter(vis).length, tables: [...root.querySelectorAll('table')].filter(vis).length,
        buttons: [...root.querySelectorAll('button')].filter(vis).length, unnamed: [...root.querySelectorAll('button,a,input,select')].filter(e => vis(e) && !(e.getAttribute('aria-label') || e.textContent.trim() || e.title || e.labels?.length || e.getAttribute('aria-labelledby') || e.placeholder)).length,
        didNot: (root.textContent.match(/did not load[^.]*\./g) || []).slice(0, 5),
        text: root.textContent.replace(/\s+/g, ' ').trim().slice(0, 240)};
    });
    await page.screenshot({path: path.join(OUT, `${vp}-${key}.png`), fullPage: false});
    report.push({vp, key, open, ms: Date.now() - s0, ...info, errs: [...new Set(errs)], fails: [...new Set(fails)]});
    const bad = [info.h1 !== 1 && `${info.h1} visible h1`, info.overflowX && 'wider than the screen', info.unnamed && `${info.unnamed} unnamed controls`, open].filter(Boolean);
    report.at(-1).bad = bad;
    console.log(bad.length ? 'FAIL' : 'PASS', vp, key, bad.join('; '), info.overflowX ? 'OVERFLOW ' + info.wide.join(' ') : '', errs.length ? 'ERR ' + errs.length : '', fails.length ? 'FAIL ' + fails.length : '');
  }
  report.push({vp, key: '_day', ms: dayMs});
  await ctx.close();
}
await writeFile(path.join(OUT, 'report.json'), JSON.stringify({D, report}, null, 1));
const pages = report.filter(r => r.key !== '_day');
console.log(`\n${pages.filter(r => !r.bad.length).length} of ${pages.length} page checks passed; script errors and failed requests are listed per page in report.json`);
await browser.close(); srv.close();
