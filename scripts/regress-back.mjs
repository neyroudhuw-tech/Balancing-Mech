// Back and Forward in a real browser (Chromium through Playwright) against the live APIs: every kind of step the page
// adds to the history, walked back and forward again. Run: node scripts/regress-back.mjs [date].
// Requests to the data sources are made by Node: set NODE_USE_ENV_PROXY=1 where a proxy is needed.
import {createRequire} from 'node:module';
import {server} from './serve.mjs';

const {chromium} = createRequire(import.meta.url)('playwright');
const D = process.argv[2] || new Date(Date.now() - 2 * 864e5).toISOString().slice(0, 10);
const PREV = new Date(Date.parse(D) - 864e5).toISOString().slice(0, 10);
const srv = server().listen(0, '127.0.0.1');
await new Promise(r => srv.once('listening', r));
const BASE = `http://localhost:${srv.address().port}/`;
const browser = await chromium.launch();
let bad = 0;
const check = (name, ok, detail = '') => { if (!ok) bad++; console.log(ok ? 'PASS' : 'FAIL', name, detail ? '· ' + String(detail).slice(0, 300) : ''); };
const ctx = await browser.newContext({viewport: {width: 1366, height: 900}});
await ctx.route(u => !u.href.startsWith(BASE), async route => {
  const req = route.request();
  try {
    const r = await fetch(req.url(), {method: req.method(), headers: Object.fromEntries(Object.entries(req.headers()).filter(([k]) => !/^(host|origin|referer|sec-|cookie)/i.test(k))), body: req.postDataBuffer() || undefined, signal: AbortSignal.timeout(90e3)});
    const body = Buffer.from(await r.arrayBuffer()), h = Object.fromEntries(r.headers);
    delete h['content-encoding']; delete h['content-length']; delete h['transfer-encoding']; h['access-control-allow-origin'] = '*';
    await route.fulfill({status: r.status, headers: h, body});
  } catch (e) { await route.abort('failed'); }
});
const page = await ctx.newPage(), errs = [];
page.on('pageerror', e => errs.push(e.message));
// what is on screen, read from the page itself rather than the address
const seen = () => page.evaluate(() => {
  const m = [...document.querySelectorAll('main, #pgData')].find(x => !x.hidden), a = document.querySelector('#asset');
  return [m.id + (m.id === 'pgData' ? ':' + m.dataset.view : ''),
    m.id === 'pgData' && m.dataset.view === 'overview' ? document.querySelector('#ccTabs [aria-selected=true]')?.dataset.cct : '',
    m.id === 'pgArea' ? document.querySelector('#arIn')?.value : '',
    m.id === 'pgProduct' ? document.querySelector('#prodBody h1, #prodBody h2')?.textContent : '',
    m.id === 'pgProducts' ? document.querySelector('[data-cattab][aria-selected=true]')?.dataset.cattab : '',
    m.id === 'pgInsights' ? document.querySelector('[data-ins][aria-pressed=true], [data-ins][aria-current], [data-ins].on, [data-ins][aria-selected=true]')?.dataset.ins : '',
    a && !a.hidden ? 'asset ' + new URL(location.href).searchParams.get('asset') : '',
    document.body.classList.contains('mapmax') ? 'full screen' : '', document.querySelector('#sbx').hidden ? '' : 'sandbox',
    document.querySelector('#date').value].filter(Boolean).join(' / ');
});
const wait = ms => page.waitForTimeout(ms);
const dayDone = () => page.waitForFunction(() => !document.querySelector('#go').disabled && !document.querySelector('#ccKpis .skel'), null, {timeout: 240e3});
const click = sel => page.evaluate(s => { const e = document.querySelector(s); if (!e) throw new Error('no ' + s); e.click(); }, sel);
const len = () => page.evaluate(() => history.length);

await page.goto(BASE); await dayDone();
if (await page.evaluate(() => document.querySelector('#date').value) !== D) { await page.goto(`${BASE}?p=home&date=${D}`); await dayDone(); }
const steps = [
  ['Home card to Where to build', '[data-hmgo=siting]'],
  ['menu to Your area', '#side a[data-key=area]'],
  ['open a council', '#arBelow [data-ar]'],
  ['a "Battery revenue" button (data-pg-go)', '[data-pg-go=battrev]'],
  ['menu to Data products', '#side a[data-key=data]'],
  ['a catalogue tab', '[data-cattab=datasets]'],
  ['back to the products tab', '[data-cattab=products]'],
  ['open a data product', '#pgProducts [data-prod]'],
  ['menu to Insights', '#side a[data-key=insights]'],
  ['another Insight', '#pgInsights [data-ins=costs], #pgInsights [data-ins=demand]'],
  ['menu to the Command Centre', '#side a[data-key=overview]'],
  ['the Units tab', '#ccTabs [data-cct=units]'],
  ['a station\'s profile', '#rankSec [data-asset]'],
  ['from the profile to the about page', '[data-goabout]'],
  ['menu to Daily settlement', '#side a[data-key=day]'],
  ['the day before', '#prevDay'],
];
const trail = [await seen()];
for (const [name, sel] of steps) {
  const n = await len(); await click(sel); await wait(350); await dayDone(); await wait(100);
  const s = await seen();
  check(`step: ${name}`, await len() === n + 1 && s !== trail.at(-1), s);
  trail.push(s);
}
check('the day before loaded', trail.at(-1).endsWith(PREV));
for (let i = trail.length - 2; i >= 0; i--) { await page.goBack(); await wait(250); await dayDone(); const s = await seen(); check(`Back to: ${trail[i]}`, s === trail[i], s === trail[i] ? '' : s); }
for (let i = 1; i < trail.length; i++) { await page.goForward(); await wait(250); await dayDone(); const s = await seen(); check(`Forward to: ${trail[i]}`, s === trail[i], s === trail[i] ? '' : s); }

// closing a profile goes back to where it was opened, with no step left behind
await click('#asset [data-apclose]'); await wait(300);
await click('#side a[data-key=home]'); await wait(300); await click('#side a[data-key=overview]'); await wait(500);
const h0 = await seen();
await click('#ccIntelBody [data-asset]'); await wait(500); await click('#asset [data-apclose]'); await wait(400);
check('closing a profile shows the page under it', await seen() === h0, await seen());
await page.goBack(); await wait(500); check('then one Back leaves that page', (await seen()).startsWith('pgHome'), await seen());
// full screen: Back leaves it
await click('#side a[data-key=area]'); await wait(900); const a0 = await seen();
await click('#arX [data-z=max]'); await wait(600); check('the map is full screen', /full screen/.test(await seen()), await seen());
await page.goBack(); await wait(600); check('Back leaves full screen, on the same page', await seen() === a0, await seen());
await click('#arX [data-z=max]'); await wait(500); await click('#arX [data-z=max]'); await wait(500);
await page.goBack(); await wait(500); check('closing full screen leaves no empty step', (await seen()).startsWith('pgHome'), await seen());
// the sandbox
await click('#side a[data-key=siting]'); await wait(900); const s0 = await seen();
await page.evaluate(() => [...document.querySelectorAll('.sbxcall button')][0].click()); await wait(500);
check('the sandbox is open', /sandbox/.test(await seen()), await seen());
await page.goBack(); await wait(500); check('Back closes the sandbox', await seen() === s0, await seen());
// filters are not steps
await click('#side a[data-key=day]'); await wait(500); const f0 = await len();
await click('#mapTabs [data-m=offer], #mapTabs button:nth-child(2)'); await wait(300); check('a map filter adds no step', await len() === f0);
// scrolled part-way, away and Back
await page.evaluate(() => { document.documentElement.scrollTop = 1800; }); await wait(400);
const y0 = await page.evaluate(() => scrollY);
await click('#side a[data-key=guide]'); await wait(500); await page.goBack(); await wait(1500);
const y1 = await page.evaluate(() => scrollY); check('Back returns to the same place on the page', Math.abs(y0 - y1) < 60, `${y0} then ${y1}`);
// two quick Backs while a day is loading
await click('#prevDay'); await wait(100); await page.goBack(); await page.goBack(); await wait(600); await dayDone(); await wait(4000);
const q = await page.evaluate(() => [document.querySelector('#date').value, new URL(location.href).searchParams.get('date'), document.querySelector('#kick').textContent]);
check('Back while a day loads keeps the day it went back to', q[0] === q[1], q.join(' '));
// a reload, then Back
await page.reload(); await dayDone(); const r0 = await seen(); await page.goBack(); await wait(700); await dayDone();
check('Back still works after a reload', await seen() !== r0, `${r0} then ${await seen()}`);
check('no page errors', !errs.length, errs.join('; '));
await browser.close(); srv.close();
console.log(bad ? `${bad} failed` : 'All passed'); process.exit(bad ? 1 : 0);
