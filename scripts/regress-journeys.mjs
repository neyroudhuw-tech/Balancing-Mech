// WP-032: the end-to-end user journeys (A to E, and F, the worked example) in a real browser (Chromium through Playwright) against the live APIs,
// page to page through the controls a user would use. Run: node scripts/regress-journeys.mjs <out folder> [date] [journeys, e.g. A,C].
// Prints one line per step, PASS or FAIL, writes journeys.json and a screenshot at the end of each journey.
// Requests to the data sources are made by Node (page.route): set NODE_USE_ENV_PROXY=1 where a proxy is needed.
import {createRequire} from 'node:module';
import {server} from './serve.mjs';
import {mkdir, writeFile, readFile} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const {chromium, devices} = createRequire(import.meta.url)('playwright');
const OUT = process.argv[2] || 'regress';
const D = process.argv[3] || new Date(Date.now() - 2 * 864e5).toISOString().slice(0, 10);
// only these journeys, so they can run side by side (a folder each); all of them when left out
const ONLY = (process.argv[4] || 'A,B,C,D,E,F').toUpperCase().split(',');
const PREV = new Date(Date.parse(D) - 864e5).toISOString().slice(0, 10), PREV2 = new Date(Date.parse(D) - 2 * 864e5).toISOString().slice(0, 10);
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


const dl = async (page, sel) => { const [d] = await Promise.all([page.waitForEvent('download', {timeout: 60e3}), page.click(sel)]); const f = path.join(OUT, d.suggestedFilename()); await d.saveAs(f); return {name: d.suggestedFilename(), html: await readFile(f, 'utf8')}; };
// the standard report parts (as repAudit checks them): the header and facts box, sources, and a method and limitations heading
const std = h => { const hs = [...h.matchAll(/<h[123][^>]*>([^<]*)/g)].map(m => m[1]); const has = re => hs.some(t => re.test(t));
  return [['brand', h.includes('data-rep="brand"')], ['dates', h.includes('data-rep="dates"')], ['made', h.includes('data-rep="made"')], ['sources', has(/sources|references/i)], ['method', has(/method/i)], ['limits', has(/can.t show|limitations|caveats|data gaps/i)]].filter(([, v]) => !v).map(([k]) => k); };
const shot = (page, n) => page.screenshot({path: path.join(OUT, n + '.png')});
const step = async (j, name, fn) => { try { const r = await fn(); check(`${j}: ${name}`, r?.ok ?? r, r?.d); } catch (e) { check(`${j}: ${name}`, false, e.message.split('\n')[0]); } };

// Journey A: generator research
if (ONLY.includes('A')) {
  const {ctx, page} = await context(), J = 'A';
  await page.goto(`${BASE}?date=${D}`); await dayLoaded(page);
  let k = '', owner = '';
  await step(J, '1-2 the Command Centre names a high-cost generator', async () => { k = await page.getAttribute('#ccIntelBody [data-asset]', 'data-asset'); return {ok: !!k, d: k}; });
  await step(J, '3 its asset profile opens', async () => { await page.click('#ccIntelBody [data-asset]'); await page.waitForSelector('#asset:not([hidden]) #apH'); return {ok: new URL(page.url()).searchParams.get('asset') === k, d: await txt(page, '#apH')}; });
  await step(J, '4 historical activity: the days saved (none yet in a fresh browser, said so)', async () => { await page.waitForFunction(() => /Days saved/.test(document.querySelector('#asset').textContent) && !/Reading the days saved/.test(document.querySelector('#asset').textContent)); const t = await txt(page, '#ap-act + *') + await txt(page, '#asset'); return {ok: /days saved|No days saved/i.test(t), d: (t.match(/(No days saved[^.]*|\d+ days saved[^.]*)\./) || [''])[0]}; });
  await step(J, '5 the owner', async () => { owner = await page.getAttribute('#asset [data-apown]', 'data-apown').catch(() => ''); return {ok: !!owner, d: owner || await txt(page, '.apown')}; });
  await step(J, '8a the profile as a report', async () => { const r = await dl(page, '#asset [data-apact=report]:not([data-fmt])'); return {ok: !std(r.html).length && r.html.includes(k), d: r.name + (std(r.html).length ? ' missing ' + std(r.html) : '')}; });
  await step(J, '6 League tables from the owner', async () => { await page.click('#asset [data-apown]'); await page.waitForTimeout(500); const st = await txt(page, '#ownStatus'); return {ok: new URL(page.url()).searchParams.get('p') === 'owners' && await page.isVisible('#ownSec') && new RegExp(`see where ${owner} ranks`).test(st), d: st}; });
  await step(J, '7 the owner against its competitors (3 days added up)', async () => {
    await page.fill('#oFrom', PREV2); await page.fill('#oTo', D); await page.click('#ownGo');
    await page.waitForSelector('#ownHlRow', {timeout: 300e3}); return {ok: true, d: await txt(page, '#ownHl')}; });
  await step(J, '8b the period report', async () => { const r = await dl(page, '#ownRepBtn'); return {ok: !std(r.html).length, d: r.name}; });
  await shot(page, 'journey-a'); check('A: no page errors', !page.errs.length, page.errs.join(' | ')); await ctx.close();
}

// Journey B: battery investment research
if (ONLY.includes('B')) {
  const {ctx, page} = await context(), J = 'B';
  await page.goto(`${BASE}?p=siting&date=${D}`);
  await step(J, '1-2 Where to build, North Scotland', async () => { await page.waitForSelector('#scrSel', {timeout: 240e3}); await page.selectOption('#scrSel', '_P'); await page.waitForTimeout(400); return {ok: /North Scotland/.test(await txt(page, '#scrOut')), d: (await txt(page, '#scrOut')).slice(0, 120)}; });
  await step(J, '3 its constraints', async () => ({ok: /Paid to turn down/.test(await txt(page, '#scrOut'))}));
  await step(J, '4 batteries and storage nearby', async () => { const t = await txt(page, '#scrOut'); return {ok: /[Bb]atter/.test(t) && /[Ss]torage/.test(t), d: (t.match(/Storage[^.]{0,120}/) || [''])[0]}; });
  await step(J, '5 Battery revenue for the region (last 7 days)', async () => {
    await page.click('#scrOut [data-regbr]'); await page.waitForSelector('#pgBattRev:not([hidden])'); await page.click('[data-brpre="7"]');
    await page.waitForSelector('#brTbl tbody tr', {timeout: 400e3}); const v = await page.inputValue('#brRes [data-brsel=reg]');
    const rows = await page.$$eval('#brTbl tbody tr', a => a.map(x => x.textContent)); return {ok: v === '_P' && rows.length > 0 && rows.every(r => /North Scotland|No battery/.test(r)), d: `${rows.length} batteries in North Scotland`}; });
  await step(J, '6 compare the batteries there', async () => { if (await page.$('[data-brcmptop]')) await page.click('[data-brcmptop]'); else await page.check('#brTbl [data-brcmp]'); await page.waitForSelector('#brCmpT'); return {ok: true, d: (await txt(page, '#brCmpT thead')).slice(0, 160)}; });
  await step(J, '7 save the region', async () => { await page.evaluate(() => document.querySelector('#side [data-pg=siting]').click()); await page.waitForSelector('#scrOut [data-scr=save]'); await page.click('#scrOut [data-scr=save]'); await page.waitForTimeout(300); const n = await page.evaluate(() => JSON.parse(localStorage.getItem('bmw_scrcmp') || '[]').length); return {ok: n === 1, d: `${n} saved`}; });
  await step(J, '8 the screening report', async () => { const r = await dl(page, '#scrOut [data-scr=report]:not([data-fmt])'); return {ok: !std(r.html).length && /North Scotland/.test(r.html) && /per MW a year/.test(r.html), d: r.name}; });
  await shot(page, 'journey-b'); check('B: no page errors', !page.errs.length, page.errs.join(' | ')); await ctx.close();
}

// Journey C: market monitoring
if (ONLY.includes('C')) {
  const {ctx, page} = await context(), J = 'C';
  await page.goto(`${BASE}?p=forecasts`);
  let g = '';
  await step(J, '1-2 48h forecasts: a boundary and its fullest half-hour', async () => { await page.waitForSelector('[data-f48b]', {timeout: 240e3}); g = await page.getAttribute('[data-f48b]', 'data-f48b'); return {ok: !!g, d: await page.evaluate(() => document.querySelector('[data-f48b]').closest('tr').textContent.replace(/\s+/g, ' '))}; });
  await step(J, '3-4 the Live grid, centred on it', async () => { await page.click('[data-f48b]'); await page.waitForTimeout(500); const u = new URL(page.url()).searchParams.get('p'); await page.waitForSelector('#liveBar:not([hidden])', {timeout: 120e3}); return {ok: u === 'live' && await page.isVisible('#map'), d: (await txt(page, '#liveBar')).slice(0, 160)}; });
  await step(J, '5-6 What needs fixing: the market checks', async () => { await page.evaluate(() => document.querySelector('#side [data-pg=evidence]').click()); await page.waitForSelector('#evChk [data-alnew="price|"]', {timeout: 300e3}); return {ok: /Why it can happen|No record/.test(await txt(page, '#evChk')), d: (await txt(page, '#evChk')).slice(0, 160)}; });
  await step(J, '7 save an alert', async () => { await page.click('#evChk [data-alnew="price|"]'); await page.waitForSelector('#alForm'); await page.click('#alForm button[type=submit]'); await page.waitForTimeout(300); const r = await page.evaluate(() => JSON.parse(localStorage.getItem('bmw_alerts') || '{}').rules || []); return {ok: r.length === 1 && r[0].type === 'price', d: r.map(x => x.name).join()}; });
  await shot(page, 'journey-c'); check('C: no page errors', !page.errs.length, page.errs.join(' | ')); await ctx.close();
}

// Journey D: research reporting
if (ONLY.includes('D')) {
  const {ctx, page} = await context(), J = 'D';
  await page.goto(`${BASE}?p=compare&date=${D}`);
  await step(J, '1-2 two dates on Compare days', async () => { await page.waitForSelector('#cmpForm'); await page.fill('#cFrom', PREV); await page.fill('#cTo', D); await page.click('#cmpGo'); await page.waitForFunction(() => document.querySelectorAll('#cmp tbody tr').length === 2 && !document.querySelector('#cmpGo').disabled, null, {timeout: 300e3}); return {ok: true, d: await txt(page, '#cmp tbody')}; });
  await step(J, '3-4 expenditure compared, and where the change came from', async () => {
    await page.click('#cp2Form [data-cp2mode=custom]'); for (const [id, v] of [['cp2a', D], ['cp2b', D], ['cp2c', PREV], ['cp2d', PREV]]) await page.fill('#' + id, v);
    await page.click('#cp2F button[type=submit]'); await page.waitForFunction(() => /Where the change came from/.test(document.querySelector('#cp2Out').textContent), null, {timeout: 300e3});
    return {ok: true, d: ((await txt(page, '#cp2Out')).match(/Balancing Mechanism and trades averaged[^.]*\./) || [''])[0]}; });
  await step(J, '5 a dashboard of the days', async () => { await page.click('#cmpActs [data-cmpdash]'); await page.waitForSelector('#pgBuild:not([hidden])'); await page.waitForTimeout(1500); const n = await page.$$eval('#pgBuild svg', a => a.length); return {ok: new URL(page.url()).searchParams.get('p') === 'builder' && n >= 2, d: `${n} charts drawn`}; });
  let dashHtml = '';
  await step(J, '6a the dashboard report (HTML)', async () => { const r = await dl(page, '#pgBuild [data-bact=report]:not([data-fmt])'); dashHtml = r.html; return {ok: !std(r.html).length && /<svg/.test(r.html), d: r.name}; });
  await step(J, '6b Save as PDF (the browser prints it; "Save as PDF" in the print window)', async () => { await page.click('#pgBuild [data-bact=report][data-fmt=pdf]'); await page.waitForFunction(() => /Save as PDF/.test(document.querySelector('#xpMsg')?.textContent || ''), null, {timeout: 20e3}); return {ok: true, d: await txt(page, '#xpMsg')}; });
  await step(J, '6c the report printed to an A4 PDF, as the desktop app does', async () => { const q = await ctx.newPage(); await q.setContent(dashHtml, {waitUntil: 'load'}); const f = path.join(OUT, 'journey-d.pdf'); const b = await q.pdf({path: f, format: 'A4', printBackground: true}); await q.close(); return {ok: b.length > 10e3 && b.slice(0, 4).toString() === '%PDF', d: `${Math.round(b.length / 1024)} KB`}; });
  await shot(page, 'journey-d'); check('D: no page errors', !page.errs.length, page.errs.join(' | ')); await ctx.close();
}

// Journey E: local intelligence (postcodes.io is not reachable from the test machine, so a council is typed)
if (ONLY.includes('E')) {
  const {ctx, page} = await context(), J = 'E';
  await page.goto(`${BASE}?p=area&date=${D}`);
  await step(J, '1-2 Your area, Highland', async () => { await page.waitForSelector('#arIn'); await page.fill('#arIn', 'Highland'); await page.press('#arIn', 'Enter'); await page.waitForSelector('#arCmp', {timeout: 120e3}); return {ok: new URL(page.url()).searchParams.get('area') === 'Highland'}; });
  await step(J, '3 local generation', async () => ({ok: !!(await page.$('#arGen')), d: (await txt(page, '#arGen')).slice(0, 140)}));
  await step(J, '4 planning activity', async () => ({ok: !!(await page.$('#arPlan tbody tr')), d: (await txt(page, '#arPlan tbody tr')).slice(0, 140)}));
  await step(J, '5 against the wider region', async () => { const t = await txt(page, '#arCmp'); return {ok: /North Scotland/.test(t), d: t.slice(0, 160)}; });
  await step(J, '6 saved', async () => { await page.click('#areaBody [data-ar-act=save]'); await page.waitForTimeout(300); const s = await page.evaluate(() => JSON.parse(localStorage.getItem('bmw_arsave') || '[]').map(x => x.c)); return {ok: s.join() === 'Highland', d: s.join()}; });
  await shot(page, 'journey-e'); check('E: no page errors', !page.errs.length, page.errs.join(' | ')); await ctx.close();
}

// Journey F: the worked example, from Home to the report and the summary on the Pro page, at desktop and phone size. The
// page is served as constraintiq.uk so that it opens on the winter and the 30 days the daily job has saved, as the site does.
if (ONLY.includes('F')) await Promise.all([['desktop', {}], ['phone', devices['iPhone 13']]].map(async ([size, opts]) => {
  const {defaultBrowserType, ...o} = opts, {ctx, page} = await context(o), J = `F (${size})`;
  await ctx.route('https://constraintiq.uk/**', async r => {
    const p = new URL(r.request().url()).pathname;
    if (p === '/visit') return r.fulfill({status: 204});
    if (p.startsWith('/data/')) return viaNode(r);
    try { await r.fulfill({status: 200, body: await readFile(path.join(APP, p === '/' ? 'index.html' : p)), contentType: p.endsWith('.woff2') ? 'font/woff2' : p.endsWith('.png') ? 'image/png' : p.endsWith('.jpg') ? 'image/jpeg' : 'text/html; charset=utf-8'}); } catch (_) { await r.fulfill({status: 404, body: ''}); }
  });
  const REG = 'North Scotland';
  // on step n: its place in the address, its words in the bar, and its part of the page in view above the bar
  const on = async (n, sel) => {
    await page.waitForFunction(([n, sel]) => { const e = document.querySelector(sel), b = document.querySelector('#exBar'); if (!e || !b || b.hidden || !b.textContent.includes(`step ${n} of 5`)) return false; const y = e.getBoundingClientRect().top; return y > -40 && y < b.getBoundingClientRect().top; }, [n, sel], {timeout: 60e3});
    return new URL(page.url()).searchParams.get('ex') === String(n);
  };
  const next = () => page.click('#exGo .exn');
  await page.goto('https://constraintiq.uk/?p=home');
  await step(J, '1 from Home to the region table, the region marked', async () => { await page.click('#hmRoutes [data-ex="1"]'); const ok = await on(1, '#sitStoH'), t = await txt(page, '#sitRegT tr.hlrow'); return {ok: ok && t.startsWith(REG), d: t}; });
  await step(J, '2 the region screened', async () => { await next(); const ok = await on(2, '#sitScr'); return {ok: ok && await page.inputValue('#scrSel') === '_P' && (await txt(page, '#scrOut')).includes('Paid to turn down'), d: (await txt(page, '#scrOut .keys')).slice(0, 120)}; });
  await step(J, '3 only the batteries there', async () => { await next(); await page.waitForSelector('#brTbl tbody tr', {timeout: 60e3}); const ok = await on(3, '#brListH'); const rows = await page.$$eval('#brTbl tbody tr', a => a.map(t => t.textContent)); return {ok: ok && rows.length > 0 && rows.every(t => t.includes(REG)), d: rows.length + ' batteries'}; });
  await step(J, '4 the connection queue there', async () => { await next(); const ok = await on(4, '#sitG2'), t = await txt(page, '#g2Tbl tr.hlrow'); return {ok: ok && t.startsWith(REG), d: t}; });
  await step(J, '5 the report', async () => { await next(); const ok = await on(5, '#scrOut [data-scr=report]:not([data-fmt])'); const r = await dl(page, '#scrOut [data-scr=report]:not([data-fmt])'); return {ok: ok && !std(r.html).length && r.html.includes(REG), d: r.name + (std(r.html).length ? ' missing ' + std(r.html) : '')}; });
  await step(J, '6 what it adds up to, with Pro still coming soon', async () => { await next(); await page.waitForSelector('#pvExSum'); const t = await txt(page, '#pvEx'); return {ok: await page.isHidden('#exBar') && /not a recommendation/.test(t) && /not on sale yet/.test(t) && /coming soon/i.test(await txt(page, '#proBody')) && !/NaN|undefined/.test(t), d: await txt(page, '#pvExSum')}; });
  await step(J, 'links straight to steps 3 and 5 open at the same place', async () => { let ok = true; for (const [n, p, sel] of [[3, 'batteries', '#brListH'], [5, 'siting', '#scrOut [data-scr=report]:not([data-fmt])']]) { await page.goto(`https://constraintiq.uk/?p=${p}&ex=${n}`); ok = await on(n, sel) && ok; } return ok; });
  await step(J, 'no sideways scroll', async () => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await shot(page, `journey-f-${size}`); check(`${J}: no page errors`, !page.errs.length, page.errs.join(' | ')); await ctx.close();
}));

await browser.close(); srv.close();
await writeFile(path.join(OUT, 'journeys.json'), JSON.stringify({date: D, results}, null, 1));
const bad = results.filter(r => !r.ok);
console.log(`${results.length - bad.length} of ${results.length} steps passed`);
process.exit(bad.length ? 1 : 0);
