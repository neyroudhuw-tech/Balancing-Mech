// WP-031: drive the controls of the pages in a real browser (Chromium through Playwright) against the live APIs:
// date controls, search, charts, filters, exports, empty states, errors, the phone menu, and the public copy's
// permissions. Run: node scripts/regress-actions.mjs <out folder> [date]. Prints one line per check, PASS or FAIL.
// Requests to the data sources are made by Node (page.route): set NODE_USE_ENV_PROXY=1 where a proxy is needed.
import {createRequire} from 'node:module';
import {server} from './serve.mjs';
import {mkdir, writeFile, readFile} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const {chromium, devices} = createRequire(import.meta.url)('playwright');
const OUT = process.argv[2] || 'regress';
const D = process.argv[3] || new Date(Date.now() - 2 * 864e5).toISOString().slice(0, 10);
const PREV = new Date(Date.parse(D) - 864e5).toISOString().slice(0, 10);
const APP = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'app');
await mkdir(OUT, {recursive: true});
const srv = server().listen(0, '127.0.0.1');
await new Promise(r => srv.once('listening', r));
const BASE = `http://localhost:${srv.address().port}/`;
const browser = await chromium.launch();
const results = [];
const check = (name, ok, detail = '') => { results.push({name, ok: !!ok, detail}); console.log(ok ? 'PASS' : 'FAIL', name, detail ? '· ' + String(detail).slice(0, 200) : ''); };

async function viaNode(route, block) {
  const req = route.request(), u = req.url();
  if (block?.test(u)) return route.fulfill({status: 503, body: 'Service Unavailable'});
  try {
    const r = await fetch(u, {method: req.method(), headers: Object.fromEntries(Object.entries(req.headers()).filter(([k]) => !/^(host|origin|referer|sec-|cookie)/i.test(k))), body: req.postDataBuffer() || undefined, signal: AbortSignal.timeout(90e3)});
    const body = Buffer.from(await r.arrayBuffer()), h = Object.fromEntries(r.headers);
    delete h['content-encoding']; delete h['content-length']; delete h['transfer-encoding']; h['access-control-allow-origin'] = '*';
    await route.fulfill({status: r.status, headers: h, body});
  } catch (e) { await route.abort('failed'); }
}
async function context(opts = {}, block) {
  const ctx = await browser.newContext({viewport: {width: 1366, height: 900}, acceptDownloads: true, ...opts});
  await ctx.route(u => !u.href.startsWith(BASE) && !u.href.startsWith('https://constraintiq.test/'), r => viaNode(r, block));
  // a stand-in for the public site: the same files on a host that is not this computer
  await ctx.route('https://constraintiq.test/**', async r => { const p = new URL(r.request().url()).pathname; try { const f = await readFile(path.join(APP, p === '/' ? 'index.html' : p)); await r.fulfill({status: 200, body: f, contentType: p.endsWith('.woff2') ? 'font/woff2' : p.endsWith('.png') ? 'image/png' : 'text/html; charset=utf-8'}); } catch (_) { await r.fulfill({status: 404, body: ''}); } });
  const page = await ctx.newPage();
  page.errs = [];
  page.on('pageerror', e => page.errs.push(e.message));
  return {ctx, page};
}
const dayLoaded = (page, t = 240e3) => page.waitForFunction(() => /Settlement date/.test(document.querySelector('#ccStatus')?.textContent || '') && !document.querySelector('#ccKpis .skel'), null, {timeout: t});
const txt = (page, sel) => page.evaluate(s => document.querySelector(s)?.textContent.replace(/\s+/g, ' ').trim() || '', sel);

// 1. Data accuracy: the Command Centre's offer figure against Elexon's own cashflows for the day
{
  const {ctx, page} = await context();
  await page.goto(`${BASE}?date=${D}`); await dayLoaded(page);
  const r = await fetch(`https://data.elexon.co.uk/bmrs/api/v1/balancing/settlement/indicative/cashflows/all/offer/${D}`).then(r => r.json());
  // the latest run for each unit and half-hour, as the page takes it
  const best = new Map();
  for (const x of r.data || []) { const k = x.bmUnit + '|' + x.settlementPeriod; const o = best.get(k); if (!o || String(x.createdDateTime) > String(o.createdDateTime)) best.set(k, x); }
  let sum = 0; for (const x of best.values()) sum += +x.totalCashflow || +x.bmUnitApplicableBalancingServicesVolume || 0;
  const kpis = await txt(page, '#ccKpis'), m = kpis.match(/£([\d.]+)m/g) || [];
  check('accuracy: the offer figure matches Elexon\'s cashflows', m.some(v => Math.abs(parseFloat(v.slice(1)) - sum / 1e6) < 0.051), `Elexon £${(sum / 1e6).toFixed(2)}m; page figures ${m.join(', ')}`);

  // 2. Date controls: the day before and back, with the address following
  const lab = d => new Date(d + 'T12:00Z').toLocaleDateString('en-GB', {day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC'});
  await page.click('#prevDay'); await page.waitForFunction(l => document.querySelector('#ccStatus').textContent.includes(l) && !document.querySelector('#ccKpis .skel'), lab(PREV), {timeout: 240e3}).catch(() => {});
  await page.waitForTimeout(500);
  check('date: previous day loads that day', (await page.inputValue('#date')) === PREV && new URL(page.url()).searchParams.get('date') === PREV, page.url());
  await page.click('#nextDay'); await page.waitForFunction(l => document.querySelector('#ccStatus').textContent.includes(l) && !document.querySelector('#ccKpis .skel'), lab(D), {timeout: 240e3}).catch(() => {});
  await page.waitForTimeout(500);
  check('date: next day comes back', (await page.inputValue('#date')) === D && new URL(page.url()).searchParams.get('date') === D && (await txt(page, '#ccStatus')).includes(lab(D)), await txt(page, '#ccStatus'));
  await page.fill('#date', '2015-01-01'); await page.click('#go').catch(() => {}); await page.waitForTimeout(1500);
  check('date: a date before 2016 is not loaded', (await page.inputValue('#date')) !== '2015-01-01' || /2016|not available|before/i.test(await txt(page, '#ccStatus') + await txt(page, '#status')), await txt(page, '#ccStatus'));
  await page.goto(`${BASE}?date=${D}`); await dayLoaded(page);

  // 3. Search: a station by name opens its profile, Escape closes it
  await page.click('#qIn'); await page.keyboard.type('Seabank'); await page.waitForTimeout(600);
  const opts = await page.$$eval('#qList [role=option]', a => a.map(x => x.textContent.trim()));
  check('search: finds Seabank', opts.some(o => /Seabank/i.test(o)), opts.slice(0, 3).join(' | '));
  await page.keyboard.press('Enter'); await page.waitForTimeout(800);
  check('search: Enter opens the asset profile', await page.evaluate(() => !document.querySelector('#asset').hidden && /Seabank/i.test(document.querySelector('#asset').textContent)));
  await page.keyboard.press('Escape'); await page.waitForTimeout(300);
  check('search: Escape closes the profile', await page.evaluate(() => document.querySelector('#asset').hidden));

  // 4. Charts: the readout follows the pointer, a click opens the detail
  await page.goto(`${BASE}?p=day&date=${D}`); await dayLoaded(page);
  const box = await page.evaluate(() => { const s = [...document.querySelectorAll('#pgData svg')].find(e => e.closest('[id]')?.id && e.getBoundingClientRect().width > 300 && e.closest('section')?.offsetParent && e.parentElement.querySelector('.icread,.ichit') !== null || (e.getBoundingClientRect().width > 300 && e.closest('#cols,#cBatt,#cWind,#cPrice'))); if (!s) return null; s.scrollIntoView({block: 'center'}); const r = s.getBoundingClientRect(); return {x: r.x + r.width * 0.5, y: r.y + r.height * 0.5, id: s.closest('[id]').id}; });
  if (box) { await page.mouse.move(box.x, box.y); await page.waitForTimeout(300); }
  const read = await page.evaluate(() => [...document.querySelectorAll('.icread')].map(e => e.textContent.trim()).find(t => t) || '');
  check('chart: the readout shows the values under the pointer', box && read, `${box?.id}: ${read.slice(0, 120)}`);

  // 5. Table search: the station table narrows to what is typed
  await page.evaluate(() => document.querySelector('#rankQ')?.scrollIntoView());
  const before = await page.$$eval('#rank tbody tr', a => a.length);
  if (await page.$('#rankQ')) { await page.fill('#rankQ', 'Seabank'); await page.waitForTimeout(400); }
  const after = await page.$$eval('#rank tbody tr', a => a.map(r => r.textContent));
  check('table: the station table\'s search narrows it', after.length > 0 && after.length < before && after.every(r => /Seabank|SEAB/i.test(r)), `${before} rows → ${after.length}`);

  // 6. Exports: a data product's CSV ends with the source line, and a filter changes the rows
  await page.goto(`${BASE}?p=data&date=${D}`); await page.waitForTimeout(1500);
  await page.evaluate(() => document.querySelector('[data-prod="rank"],[data-prod]')?.click()); await page.waitForTimeout(2500);
  const [dl] = await Promise.all([page.waitForEvent('download', {timeout: 30e3}).catch(() => null), page.click('[data-pact="dl-summary"]').catch(() => {})]);
  const csv = dl ? await readFile(await dl.path(), 'utf8') : '';
  check('export: the summary CSV has a header, rows and ends with the source line', csv && csv.trim().split('\n').length > 5 && /^# Source: ConstraintIQ/m.test(csv.trim().split('\n').at(-1)), dl?.suggestedFilename());
  const sel = await page.$('#pgProduct:not([hidden]) .pfilters select:visible');
  if (sel) {
    const n0 = await txt(page, '#pgProduct');
    const vals = await sel.$$eval('option', o => o.map(x => x.value));
    await sel.selectOption(vals[Math.min(2, vals.length - 1)]); await page.waitForTimeout(1500);
    check('filter: a product filter changes what it shows', (await txt(page, '#pgProduct')) !== n0 || vals.length < 2, vals.slice(0, 3).join(','));
  } else check('filter: a product filter changes what it shows', false, 'no filter found');

  // 7. Empty states: pages that wait for a click say what they need
  for (const [k, re] of [['batteries', /Choose|period|last 30 days|Add up|press/i], ['owners', /Add up|period|choose|saved/i], ['builder', /dashboard|tile|Start from/i], ['alerts', /No alerts yet|rule/i]]) {
    await page.goto(`${BASE}?p=${k}&date=${D}`); await page.waitForTimeout(2500);
    const t = await page.evaluate(() => [...document.querySelectorAll('main:not([hidden]), #pgData')].filter(m => m.offsetParent || m.getClientRects().length).map(m => m.textContent).join(' ').replace(/\s+/g, ' '));
    check(`empty state: ${k} explains what to do`, re.test(t), t.slice(0, 140));
  }
  check('no script errors on the desktop pass', !page.errs.length, page.errs.slice(0, 3).join(' | '));
  await ctx.close();
}

// 8. Errors: with Elexon refusing, the page says what did not load instead of going blank
{
  const {ctx, page} = await context({}, /data\.elexon\.co\.uk/);
  await page.goto(`${BASE}?date=${D}`);
  await page.waitForFunction(() => /did not load|could not|failed/i.test((document.querySelector('#ccStatus')?.textContent || '') + (document.querySelector('#status')?.textContent || '')), null, {timeout: 300e3}).catch(() => {});
  const t = await txt(page, '#ccStatus') + ' ' + await txt(page, '#status');
  check('error: Elexon down is named, not shown as zero', /did not load|could not|failed/i.test(t) && !/£0\.0m/.test(await txt(page, '#ccKpis')), t.slice(0, 200));
  check('error: no script errors when Elexon is down', !page.errs.length, page.errs.slice(0, 3).join(' | '));
  await ctx.close();
}

// 9. Phone: the menu is a drawer that closes after a choice; pages fit the screen
{
  const {ctx, page} = await context({...devices['iPhone 13']});
  await page.goto(`${BASE}?date=${D}`); await page.waitForTimeout(3000);
  await page.click('#menuBtn'); await page.waitForTimeout(400);
  const open = await page.evaluate(() => { const r = document.querySelector('#side').getBoundingClientRect(); return r.left >= -1 && r.right > 100; });
  await page.click('#nvOpp'); await page.click('#side a[data-key="siting"]'); await page.waitForTimeout(1500);
  const closed = await page.evaluate(() => document.querySelector('#side').getBoundingClientRect().right <= 1 || getComputedStyle(document.querySelector('#side')).visibility === 'hidden');
  check('phone: the menu opens as a drawer and closes after choosing a page', open && closed && /p=siting/.test(page.url()), `open ${open}, closed ${closed}`);
  check('phone: Where to build fits the screen', await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
  await page.screenshot({path: path.join(OUT, 'phone-drawer-after.png')});
  await ctx.close();
}

// 10. Permissions: the public copy has no Admin, even by link, and its product downloads are locked
{
  const {ctx, page} = await context();
  await page.goto('https://constraintiq.test/?p=admin'); await page.waitForTimeout(2500);
  check('public: no Admin in the menu', !(await page.$('#side a[data-key="admin"]')));
  check('public: ?p=admin does not open Admin', await page.evaluate(() => document.querySelector('#pgAdmin').hidden));
  await page.goto('https://constraintiq.test/?p=data'); await page.waitForTimeout(1500);
  await page.evaluate(() => document.querySelector('[data-prod]')?.click()); await page.waitForTimeout(1500);
  const [dl] = await Promise.all([page.waitForEvent('download', {timeout: 4000}).catch(() => null), page.click('[data-pact="dl-summary"]').catch(() => {})]);
  check('public: a product download is locked and says how to get access', !dl && /email|access|unlock/i.test(await txt(page, '#pLock')), (await txt(page, '#pLock')).slice(0, 120));
  await ctx.close();
}

await writeFile(path.join(OUT, 'actions.json'), JSON.stringify({D, results}, null, 1));
console.log(`\n${results.filter(r => r.ok).length} of ${results.length} checks passed`);
await browser.close(); srv.close();
