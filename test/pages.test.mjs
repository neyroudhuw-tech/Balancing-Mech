// The daily pages: the snapshot job's sums (scripts/snapshot-daily.mjs) and the Worker's pages (worker/pages.mjs)
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {JSDOM} from 'jsdom';
import {aggregate, carbonFile, findingsFile, ownersByDay, ownersFile, FIND_LOG, FIND_SET, daysToLoad, headline, cardHtml, pageCardHtml, safeKey, winterOf} from '../scripts/snapshot-daily.mjs';
import {PAGES, plainOf, plainHref, readPage} from '../scripts/plain-daily.mjs';
import {route} from '../worker/visits.mjs';
import {dayPage} from '../worker/pages.mjs';
import {WHY, whyParts, capsOn, balancing, billAt} from '../worker/why.mjs';
import {build as buildWhy} from '../scripts/sync-why.mjs';
import {META, PLAIN_PAGES, pageOf, plainKey, withPage} from '../worker/plain.mjs';

const st = (k, n, f, off, bid, extra = {}) => ({k, n, f, r: '_P', o: 'Owner ' + k, l: 'Lead ' + k, off, bid, ov: off / 100, oc: off, bv: Math.abs(bid) / 50, ...extra});
const day = (D, sts, extra = {}) => ({v: 1, D, made: D + 'T08:00Z', finding: `NESO paid on ${D}`, sub: 'Biggest earner: <Seabank>.', off: sts.reduce((a, s) => a + s.off, 0), bid: sts.reduce((a, s) => a + s.bid, 0),
  bm: 1e6, trd: 2e5, total: 1.2e6, offMWh: 9000, mid: 100, sbp: {v: 180, t: '17:30'}, demGWh: 800, perMWh: 1.5, down: 3e5, downN: 4, up: 9e5,
  gasMWh: 800, batMWh: 200, gasGbp: 8e4, batGbp: 2e4, ci: {avg: 120, lo: {v: 60, t: '03:00'}, hi: {v: 180, t: '17:00'}}, windMW: 8000, demMW: 30000,
  brief: [{k: 'spread', h: 'Gap between flagged turn-up and turn-down', fig: '£150/MWh', t: 'Turn-up <b>averaged</b> £100/MWh.'}], owners: [{n: 'SSE', off: 5e5, net: 4e5}], st: sts, fail: [], ...extra});
const DAYS = [
  day('2026-11-30', [st('SEAB', 'Seabank', 'Gas (CCGT)', 4e5, 0), st('MOWEO', 'Moray East', 'Wind', 0, 3e5)], {mid: 90}),
  day('2026-12-01', [st('SEAB', 'Seabank', 'Gas (CCGT)', 5e5, 0), st('MOWEO', 'Moray East', 'Wind', 0, 2e5), st('DAMC', 'Damhead Creek', 'Gas (CCGT)', 1e5, -1e4, {ov: 100, oc: 1e5})]),
  day('2026-12-02', [st('SEAB', 'Seabank', 'Gas (CCGT)', 2e5, 0), st('MOWEO', 'Moray East', 'Wind', 0, -5e4), st('A/B', 'Odd <name>', 'Wind', 0, 1e5)])
];

test('pages: which days the job loads', () => {
  assert.deepEqual(daysToLoad(new Set(), '2026-10-05', '2026-10-01', 30), ['2026-10-04', '2026-10-03', '2026-10-02', '2026-10-01']);
  const have = new Set(['2026-12-10', '2026-12-12']);
  const t = daysToLoad(have, '2026-12-18', '2026-12-08', 3);
  assert.deepEqual(t, ['2026-12-17', '2026-12-16', '2026-12-15', '2026-12-14', '2026-12-13', '2026-12-11']);
  assert.equal(winterOf('2027-02-01'), '2026-10-01');
  assert.equal(winterOf('2026-10-01'), '2026-10-01');
  assert.equal(safeKey('A/B'), 'A_B');
});

test('pages: the job adds up the winter, the month and each station', () => {
  const A = aggregate(DAYS);
  assert.equal(A.index[0].D, '2026-12-02', 'newest first');
  assert.equal(A.index.length, 3);
  assert.equal(A.index[0].top.n, 'Seabank');
  assert.equal(headline(DAYS[1]).gas, 0.8);
  const L = A.league;
  assert.equal(L.winter.from, '2026-10-01');
  assert.equal(L.winter.days, 3);
  // turn-down counts only days the bids came to more than zero, and only wind
  assert.deepEqual(L.winter.down.map(r => [r.k, r.down]), [['MOWEO', 5e5], ['A/B', 1e5]]);
  assert.deepEqual(L.winter.up.map(r => [r.k, r.off]), [['SEAB', 1.1e6], ['DAMC', 1e5]]);
  // the month is December only; 500 MWh or more
  assert.equal(L.month.from, '2026-12-01');
  assert.equal(L.month.days, 2);
  assert.deepEqual(L.month.price.map(r => r.k), ['SEAB']);
  assert.equal(L.month.price[0].price, 100);
  const sea = A.each.find(x => x.k === 'SEAB');
  assert.equal(sea.days.length, 3);
  assert.deepEqual(sea.days[0], ['2026-11-30', 4e5, 0, 4e3, 0]);
  assert.ok(A.stations.some(x => x.k === 'MOWEO'));
});

// WP: findings record. How often each finding on What needs fixing held, from the saved days
test('findings record: each day measured by the rules, a missing or unpriced day never counted as a quiet one, and the same file every time', () => {
  const wind = b => st('MOWEO', 'Moray East', 'Wind', 0, b), eng = (o, x = {}) => st('SEAB', 'Seabank', 'Gas (CCGT)', o, 0, {r: '_L', ...x});
  const D = [
    day('2026-10-30', [wind(150e3), eng(2e6)]),                                               // over both limits
    day('2026-10-31', [wind(150e3), eng(2e6), st('LEAF', 'Leaf', 'Wind', 0, 200e3, {r: '_J'})]), // over both, but Scotland under half
    day('2026-11-01', [wind(100e3), eng(2e6)]),                                               // exactly £100k is not more than it
    // 2 November is missing
    day('2026-11-03', [wind(150e3), eng(2e6, {ov: 100, oc: 5e4})], {gasMWh: 10, batMWh: 90}),  // £500/MWh against £100: five times
    day('2026-11-04', [wind(150e3), eng(2e6)], {mid: null, fail: ['stack']}),                  // no prices or volumes
    day('2026-11-05', [wind(150e3), eng(9e5)])];
  const F = findingsFile(D, 'T');
  assert.equal(F.a, '2026-10-01'); assert.equal(F.b, '2026-11-05'); assert.equal(F.set, FIND_SET); assert.deepEqual(F.log, FIND_LOG);
  assert.equal(F.days.length, 6); assert.equal(F.missing.length, 30); assert.ok(F.missing.includes('2026-11-02')); assert.equal(F.days.find(x => x.D === '2026-11-02'), undefined);
  assert.deepEqual(F.days.map(x => x.h.ns), [true, true, false, true, true, false]);
  assert.deepEqual(F.days.map(x => x.h.gas), [true, true, true, false, null, true]);
  assert.deepEqual(F.days.map(x => x.h.hi), [false, false, false, true, null, false]);
  assert.deepEqual(F.days.map(x => x.h.sc), [true, false, true, true, true, true]);
  // the run across the change of month stops at the day that didn't hold, and the missing day ends one too
  assert.deepEqual(F.sums.ns, {known: 6, held: 4, run: 2, from: '2026-10-30', to: '2026-10-31'});
  assert.deepEqual(F.sums.gas, {known: 5, held: 4, run: 3, from: '2026-10-30', to: '2026-11-01'});
  assert.deepEqual(F.sums.hi, {known: 5, held: 1, run: 1, from: '2026-11-03', to: '2026-11-03'});
  assert.deepEqual(F.sums.sc, {known: 6, held: 5, run: 3, from: '2026-11-03', to: '2026-11-05'});
  // the day's money by region, gas apart, and the station over the price rule
  const n = F.days[3]; assert.equal(n.dn[F.regs.indexOf('_P')], 150e3); assert.equal(n.up[F.regs.indexOf('_L')], 2e6); assert.equal(n.gu[F.regs.indexOf('_L')], 2e6); assert.deepEqual(n.hi, [['SEAB', 2e6, 5]]);
  assert.equal(F.days[4].hi, null); assert.equal(F.days[4].mix, null);
  // the days in any order give the same file, and a day saved again with revised figures replaces what it said
  assert.deepEqual(findingsFile([...D].reverse(), 'T'), F);
  const R = findingsFile(D.map(x => x.D === '2026-11-01' ? day(x.D, [wind(100001), eng(2e6)]) : x), 'T');
  assert.deepEqual(R.sums.ns, {known: 6, held: 5, run: 3, from: '2026-10-30', to: '2026-11-01'});
  assert.equal(findingsFile([]), null);
});

test('pages: each saved day has the winter up to it, and the last one is the winter so far', () => {
  const light = d => ({D: d.D, off: d.off, bid: d.bid, trd: d.trd, st: d.st}), L = DAYS.slice(1).map(light), F = ownersByDay(L, 'T');
  assert.deepEqual(Object.keys(F), ['2026-12-01', '2026-12-02']);
  assert.deepEqual(F['2026-12-02'], ownersFile(L, 'T'), 'the latest is the file the pages open on');
  assert.deepEqual(F['2026-12-01'], ownersFile(L.slice(0, 1), 'T')); assert.equal(F['2026-12-01'].b, '2026-12-01');
  assert.deepEqual(ownersByDay([], 'T'), {});
});

test('pages: the preview card escapes names', () => {
  const h = cardHtml(day('2026-12-02', [st('X', '<script>', 'Wind', 9e6, 0)]), 'M0 0L1 1', '');
  assert.ok(!h.includes('<script>'));
  assert.match(h, /£1\.20m/);
  assert.match(h, /constraintiq\.uk\/day\/2026-12-02/);
});

// a fake snapshots branch and the Worker around it
const A = aggregate(DAYS), files = {'/index.json': A.index, '/league.json': A.league, '/stations.json': A.stations, '/owners.json': {v: 1}, '/owners/2026-12-01.json': {v: 1, b: '2026-12-01'}, '/findings.json': findingsFile(DAYS, 'T'), '/carbon.json': carbonFile([{D: '2026-12-02', n: 1}, {D: '2026-11-30', n: 2}, {D: '2026-09-30', n: 3}], 1, 'T')};
for (const d of DAYS) files[`/days/${d.D}.json`] = d;
for (const x of A.each) files[`/stations/${safeKey(x.k)}.json`] = x;
files['/settled.csv'] = 'date,indicative,ii,sf,r1,r2,r3,rf,df\n2026-12-01,1000000,900000,1040000,,,,,\n2026-12-02,,900000,,,,,,\n';
// one of the plain copies is saved, the others not yet
files['/plain/siting.json'] = {v: 1, made: '2026-12-03T08:00Z', to: '2026-12-02', h1: 'Where a battery <could> go', lede: 'Region by region.', keys: [{l: 'Paid to turn down', v: '£62.7m', s: 'a year $1'}], card: true, html: '<section><h2>By region</h2><p>North Scotland: £49m.</p></section>'};
const SITE_FILE_WHOLE = readFileSync(new URL('../app/index.html', import.meta.url), 'utf8'), SITE_FILE = SITE_FILE_WHOLE.replace(/<body[^]*/, m => m.slice(0, m.indexOf('>') + 1) + '<main>the app</main></body></html>');
const PNG = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
async function get(path, h = {}) {
  const real = globalThis.fetch, seen = [];
  globalThis.fetch = async (u, o) => {
    u = String(u); seen.push(u);
    assert.deepEqual(o?.cf?.cacheTtlByStatus, {'200-299': 600, '404': 30, '500-599': 0}, 'a missing file is kept only briefly');
    if (!u.startsWith('https://snap.test/')) throw new Error('unexpected fetch ' + u);
    const p = u.slice('https://snap.test'.length);
    if (p === '/og/2026-12-02.png' || p === '/og/page/siting.png') return new Response(PNG);
    return files[p] ? new Response(typeof files[p] === 'string' ? files[p] : JSON.stringify(files[p])) : new Response('404', {status: 404});
  };
  try {
    const env = {SNAP_URL: 'https://snap.test', ASSETS: {fetch: async req => {
      const p = new URL(req.url).pathname;
      if (p === '/' || p === '/index.html') return new Response(SITE_FILE, {headers: {'content-type': 'text/html'}});
      if (p === '/og.png') return new Response('default card', {headers: {'content-type': 'image/png'}});
      return new Response('missing', {status: 404});
    }}};
    const res = await route(new Request('https://constraintiq.uk' + path, {headers: {accept: 'text/html', ...h}}), env, null, async () => new Response('proxy'));
    return {res, seen, text: res.headers.get('content-type')?.startsWith('image') ? null : await res.text()};
  } finally { globalThis.fetch = real; }
}

test('pages: a day page carries its figures, its card and the credits', async () => {
  const {res, text} = await get('/day/2026-12-01');
  assert.equal(res.status, 200);
  assert.match(res.headers.get('content-security-policy'), /default-src 'none'/);
  assert.equal(res.headers.get('x-frame-options'), 'DENY');
  assert.match(text, /<title>Tue, 1 Dec 2026: £1\.20m to balance Great Britain&#39;s grid/);
  assert.match(text, /og:image" content="https:\/\/constraintiq\.uk\/og\/day\/2026-12-01\.png"/);
  assert.match(text, /href="\/station\/SEAB">Seabank<\/a>/);
  assert.match(text, /Biggest earner: &lt;Seabank&gt;/);
  assert.match(text, /href="\/day\/2026-11-30">‹/);
  assert.match(text, /href="\/day\/2026-12-02">/);
  assert.match(text, /Contains BMRS data © Elexon Limited/);
  assert.match(text, /<a href="\/\?p=about">Who runs ConstraintIQ, sources and corrections<\/a>/);
  assert.match(text, /"@type":"Dataset"/);
  assert.match(text, /<h2>The day in brief<\/h2>/);
  assert.match(text, /<b class="bf">£150\/MWh<\/b><div><b>Gap between flagged turn-up and turn-down\.<\/b> Turn-up &lt;b&gt;averaged/);
  assert.ok(text.indexOf('The day in brief') < text.indexOf('Who got paid to turn up'), 'the brief first');
  assert.match(text, /href="\/\?date=2026-12-01"/);
  assert.ok(!/<script>(?!.*ld\+json)/.test(text.replace(/<script type="application\/ld\+json">[^<]*<\/script>/, '')), 'no scripts but the data description');
});

test('pages: the latest day, a missing day, stations, the league, sitemap, RSS and robots', async () => {
  let r = await get('/day/');
  assert.equal(r.res.status, 302);
  assert.equal(r.res.headers.get('location'), 'https://constraintiq.uk/day/2026-12-02');
  r = await get('/day/2026-01-05');
  assert.equal(r.res.status, 404);
  assert.equal(r.res.headers.get('x-robots-tag'), 'noindex');
  assert.equal(r.res.headers.get('cache-control'), 'public, max-age=30');
  r = await get('/station/A_B');
  assert.equal(r.res.status, 200);
  assert.match(r.text, /<h1>Odd &lt;name&gt;<\/h1>/);
  r = await get('/station/NOPE');
  assert.equal(r.res.status, 404);
  r = await get('/league');
  assert.match(r.text, /Wind farms paid most to turn down/);
  assert.ok(r.text.indexOf('Moray East') < r.text.indexOf('Odd &lt;name&gt;'), 'ranked');
  r = await get('/sitemap.xml');
  assert.match(r.res.headers.get('content-type'), /xml/);
  assert.match(r.text, /<loc>https:\/\/constraintiq\.uk\/day\/2026-11-30<\/loc>/);
  for (const a of ['why-are-energy-bills-rising', 'month/2026-12', 'month/2026-11']) assert.ok(r.text.includes(`<loc>https://constraintiq.uk/${a}</loc>`), a);
  // a station paid on fewer than 10 days stays open to read, but out of the sitemap and the results
  assert.ok(!r.text.includes('/station/')); assert.equal((await get('/station/SEAB')).res.headers.get('x-robots-tag'), 'noindex, follow');
  const keep = [files['/stations.json'], files['/stations/SEAB.json']];
  files['/stations.json'] = keep[0].map(s => s.k === 'SEAB' ? {...s, n_days: 10} : s); files['/stations/SEAB.json'] = {...keep[1], days: Array.from({length: 10}, (_, i) => [`2026-12-${String(i + 1).padStart(2, '0')}`, ...keep[1].days[0].slice(1)])};
  assert.deepEqual((await get('/sitemap.xml')).text.match(/station\/\w+/g), ['station/SEAB']); assert.equal((await get('/station/SEAB')).res.headers.get('x-robots-tag'), null);
  [files['/stations.json'], files['/stations/SEAB.json']] = keep;
  r = await get('/rss.xml');
  assert.equal((r.text.match(/<item>/g) || []).length, 3);
  assert.match(r.text, /Gap between flagged turn-up and turn-down: £150\/MWh\./);
  assert.equal((await get('/feed.xml')).text, r.text, '/feed.xml is the same feed');
  r = await get('/data/index.json');
  const idx = JSON.parse(r.text);
  assert.equal(idx[0].D, '2026-12-02');
  assert.equal(idx[0].wind, 8000);
  assert.equal(idx[0].dem, 30000);
  r = await get('/data/owners.json');
  assert.equal(JSON.parse(r.text).v, 1); assert.match(r.res.headers.get('content-type'), /json/); assert.match(r.res.headers.get('cache-control'), /max-age=600/);
  // the winter as it stood on a day, for a link that carries its dates
  r = await get('/data/owners/2026-12-01.json');
  assert.equal(JSON.parse(r.text).b, '2026-12-01'); assert.match(r.res.headers.get('content-type'), /json/);
  assert.equal((await get('/data/owners/2026-09-20.json')).res.status, 404);
  for (const f of ['owners/latest', 'owners/..%2Findex', 'owners/2026-12-01x']) assert.notEqual((await get(`/data/${f}.json`)).res.headers.get('cache-control'), 'public, max-age=600', f);
  r = await get('/data/findings.json');
  assert.deepEqual(JSON.parse(r.text).sums.gas, {known: 3, held: 3, run: 3, from: '2026-11-30', to: '2026-12-02'});
  // wind turned down and CO₂: this winter only, in order, with the days not saved named
  r = await get('/data/carbon.json'); const cf = JSON.parse(r.text);
  assert.deepEqual(cf.days.map(d => d.D), ['2026-11-30', '2026-12-02']); assert.equal(cf.a, '2026-10-01'); assert.ok(cf.missing.includes('2026-12-01')); assert.equal(cf.missing.length, 61);
  r = await get('/data/batteries.json');
  assert.equal(r.res.status, 404, 'not saved yet'); assert.match(r.res.headers.get('cache-control'), /max-age=30/);
  // what the dashboard opens on; nothing else under /data/day/ reaches the branch
  for (const f of ['skips', 'light', 'ref', 'day/2026-12-02']) assert.equal((await get(`/data/${f}.json`)).res.status, 404, f);
  for (const f of ['day/latest', 'day/..%2Findex', 'day/2026-12-02x']) assert.notEqual((await get(`/data/${f}.json`)).text, 'null', f);
  r = await get('/robots.txt');
  assert.match(r.text, /Sitemap: https:\/\/constraintiq\.uk\/sitemap\.xml/);
  r = await get('/.well-known/security.txt');
  assert.match(r.text, /^Contact: mailto:enquiries@constraintiq\.uk\nExpires: \d{4}-\d\d-\d\dT00:00:00Z\n/);
  // it must not go out of date unnoticed: check the address still works, then move SECURITY_TXT_ENDS on
  assert.ok(Date.parse(r.text.match(/Expires: (\S+)/)[1]) > Date.now() + 14 * 864e5, 'security.txt is about to expire');
});

// what constraints cost, as the daily job saves it: £16 a MWh, so £40 for 2,500 kWh
const COST = {v: 1, from: '2025-12-23', to: '2026-12-22', days: 365, cons: 3.6e9, consMWh: 225e6, fy: {from: '2026-04-01', to: '2026-12-22', days: 266, cons: 2.8e9, consMWh: 1.5e8}, was: {from: '2025-04-01', to: '2025-12-22', days: 266, cons: 1.5e9, consMWh: 1.5e8}, months: [['2026-11', 4e8, 4.7e8, 30], ['2026-12', 278e6, 278e6, 22]]};
const words = h => new JSDOM(h).window.document.body.textContent.replace(/\s+/g, ' '), why = (q = '', D = '2027-01-01', c = COST) => { const x = whyParts(c, new URLSearchParams(q), D); return words(x.head + x.body); };

test('why are bills rising: the cap, its biggest part and the grid\'s share, as worked by hand', () => {
  const C = capsOn('2027-01-01'), t = why();
  assert.equal(C.now.from, '2027-01-01'); assert.equal(C.was.from, '2026-10-01');
  // 32.69p × 2,500 + 53.77p × 365 = £1,013.51; the same from the unit rates, for any use
  assert.ok(Math.abs(billAt(C.now, 2500, 0) - 1013.51) < .2);
  assert.match(t, /Mostly because the price of the energy itself went up\. That was 91% of the change/); assert.match(t, /rose by about £443 a year, and £404 of that/);
  assert.match(t, /No, not this time\. The daily standing charge went from 53\.9p to 53\.8p/);
  assert.match(t, /£3\.60 billion in the 12 months to 22 December 2026\. Shared out by electricity used, a typical home's share is about £40\./);
  // the two stretches are sums of money: a cost per home over part of a year would read as a year's
  assert.match(t, /From 1 April to 22 December 2026 they came to £2\.80 billion, against £1\.50 billion over the same dates a year before/);
  // (13.74 + 12.49) ÷ 2 × 2.5 and (33.07 + 28.75) ÷ 2 × 2.5
  const B = balancing('2027-01-01', 2500); assert.ok(Math.abs(B.year - 32.7875) < 1e-9); assert.ok(Math.abs(B.next.year - 77.275) < 1e-9);
  assert.match(t, /about £33 this year \(April to March\), for constraints and everything else it covers\. .* NESO's published rates put it at about £77/);
  // £40 was spent and £33 is collected, so £40 is never put as part of the bill; where bills collect more, it doesn't say they fall short
  assert.match(t, /a typical home's share of the last 12 months is about £40, and today's bills collect only part of it\./); assert.match(t, /That is less than the £40 share of constraints alone, so the rest falls on later bills/);
  assert.match(t, /That is money spent, not a part of the £2,166 bill: today's bills collect only some of it/); assert.doesNotMatch(t, /£40 of a typical|adds to bills too/);
  assert.doesNotMatch(why('', '2027-01-01', {...COST, cons: 9e8}), /only part of it|only some of it|less than the/);
  assert.match(t, /Are grid constraints the main reason bills went up\? ?No\./);
});

test('why are bills rising: your own use, a form answer that is not a number, no saved cost, and other days', () => {
  assert.match(why('elec=5000&gas=0'), /£80 ?your share/); assert.match(why('elec=5000&gas=0'), /£66 ?of this year's bill/);
  for (const q of ['elec=abc', 'elec=-1', 'elec=1e9', 'elec=&gas=', 'gas=%3Cscript%3E']) { const x = whyParts(COST, new URLSearchParams(q), '2027-01-01'); assert.doesNotMatch(x.head + x.body, /NaN|undefined|Infinity|<script>/, q); }
  for (const c of [null, {v: 2}, {v: 1, cons: 1}]) { const t = why('', '2027-01-01', c); assert.match(t, /91% of the change/); assert.doesNotMatch(t, /NaN|undefined|£0 |Infinity/); }
  // the page before, after and long after the caps and rates it holds: it says what it knows, never a blank sum
  for (const D of ['2026-04-10', '2026-07-10', '2026-10-10', '2027-04-02', '2027-11-01', '2029-06-01']) assert.doesNotMatch(why('', D), /NaN|undefined|Infinity|null/, D);
  assert.doesNotMatch(why('', '2026-10-10'), /Middle East/, 'a note belongs to its own cap');
});

test('why are bills rising: on the site, with its own policy for the form, and its figures in step with the data', async () => {
  files['/homecost.json'] = COST;
  for (const p of [WHY, WHY + '/', WHY + '?elec=3000&gas=0']) {
    const {res, text} = await get(p); assert.equal(res.status, 200, p); assert.match(res.headers.get('content-security-policy'), /form-action 'self'/);
    assert.doesNotMatch(text, /<script(?! type="application\/ld\+json")/); assert.match(text, /rel="canonical" href="https:\/\/constraintiq\.uk\/why-are-energy-bills-rising"/); assert.match(text, /<title>Why are my energy bills going up\?/);
  }
  const top = (await get(WHY)).text.match(/<nav class="menu"[\s\S]*?<\/nav>/)[0];   // the way back to the site
  for (const x of ['href="/?p=overview"', 'href="/?p=guide"', 'href="/?p=about"', 'aria-current="page">Why are energy bills rising?']) assert.ok(top.includes(x), x);
  assert.doesNotMatch((await get('/day/2026-12-01')).text, /<nav class="menu"/);
  const home = (await get('/')).text; assert.doesNotMatch(home, /undefined|NaN/); assert.equal((await get('/data/homecost.json')).res.status, 200);
  delete files['/homecost.json']; assert.equal((await get(WHY)).res.status, 200, 'the page stands without the saved cost');
  assert.match((await get('/day/2026-12-01')).res.headers.get('content-security-policy'), /form-action 'none'/);
  assert.equal(readFileSync(new URL('../worker/bill-data.mjs', import.meta.url), 'utf8'), buildWhy(), 'run npm run why:sync');
});

test('pages: a month adds up its days, and the day and station pages say it in plain English', async () => {
  let r = await get('/month/2026-12'), t = words(r.text); assert.equal(r.res.status, 200);
  // two days of £1.2m each; 30,000 MW × 24 h × 2 = 1.44 TWh, so £2.4m ÷ 1.44m MWh × 2.5 MWh × 2/365 = £0.02
  assert.match(t, /December 2026: £2\.40m to balance Britain's grid/); assert.match(t, /2 of 31 days/); assert.match(t, /About £0\.02 for a typical home/);
  assert.match(r.text, /href="\/month\/2026-11">/); assert.match(r.text, /href="\/day\/2026-12-01">/);
  for (const p of ['/month/2026-09', '/month/2026-13', '/month/x']) assert.equal((await get(p)).res.status, 404, p);
  r = await get('/day/2026-12-01'); t = words(r.text);
  // £1.50/MWh × 2,500 kWh ÷ 365 days = 1.0p
  assert.match(t, /The day in plain English ?Keeping Great Britain's electricity supply and demand matched cost £1\.20m on .*, about 1\.0p for a typical home/); assert.match(r.text, /href="\/month\/2026-12">/);
  r = await get('/station/SEAB'); assert.match(words(r.text), /In plain English ?Since .*, Seabank has been paid £1\.10m to make more power than it had planned\./); assert.match(words(r.text), /Money received isn't profit/);
});

test('pages: preview cards, and the dashboard previews the day it opens on', async () => {
  let r = await get('/og/day/2026-12-02.png');
  assert.equal(r.res.headers.get('content-type'), 'image/png');
  assert.deepEqual(new Uint8Array(await r.res.arrayBuffer()), PNG);
  r = await get('/og/day/2026-11-30.png');
  assert.equal(await r.res.text(), 'default card', 'no card yet: the site card');
  r = await get('/?date=2026-11-30');
  assert.match(r.text, /og:image" content="https:\/\/constraintiq\.uk\/og\/day\/2026-11-30\.png"/);
  assert.match(r.text, /og:title" content="Mon, 30 Nov 2026: £1\.20m/);
  r = await get('/');
  assert.match(r.text, /og:image" content="https:\/\/constraintiq\.uk\/og\.png"/, "Home: the site's own card");
  assert.match(r.text, /og:title" content="Wed, 2 Dec 2026: /, 'with the latest day in words');
  assert.doesNotThrow(() => dayPage(DAYS[0], []));
  // settled or not, said on the day's page, and only of the whole system
  r = await get('/day/2026-12-01');
  assert.match(r.text, /In its first bill \(SF\), the Balancing Mechanism's net cost for the whole system was <b>£1\.04m<\/b>, against <b>£1\.00m<\/b>/);
  assert.match(r.text, /every station and owner figure on this page is still indicative/);
  r = await get('/day/2026-12-02');
  assert.match(r.text, /there is no settled total here for this day yet/);
});

// the head and plain copy the Worker sends with a link, as a reader that runs no script gets them
const seen = html => { const d = new JSDOM(html).window.document, c = s => d.querySelector(s)?.getAttribute('content');
  return {title: d.title, desc: c('meta[name="description"]'), canon: d.querySelector('link[rel=canonical]')?.href, og: c('meta[property="og:title"]'), img: c('meta[property="og:image"]'), url: c('meta[property="og:url"]'), plain: d.querySelector('#plain'), h1: d.querySelector('#plain h1')?.textContent, first: d.body.firstElementChild?.id}; };

test('plain pages: a link to a page says what that page is, with its own words first', async () => {
  let x = seen((await get('/?p=siting')).text);
  assert.equal(x.title, 'Where to build battery storage in Great Britain, region by region · ConstraintIQ');
  assert.equal(x.og, x.title); assert.equal(x.desc, META.siting[2]);
  assert.equal(x.canon, 'https://constraintiq.uk/where-to-build'); assert.equal(x.url, x.canon);
  assert.equal(x.img, 'https://constraintiq.uk/og/page/siting.png');
  assert.equal(x.first, 'plain'); assert.equal(x.h1, 'Where a battery <could> go');
  assert.match(x.plain.textContent, /£62\.7m.*a year \$1.*North Scotland: £49m/s);
  // no saved copy yet: the page still says what it is
  x = seen((await get('/?p=pro')).text);
  assert.match(x.title, /^ConstraintIQ Pro: /); assert.match(x.plain.textContent, /Coming soon/);
  // the league tables and a day carry their own plain pages; the old names still work
  x = seen((await get('/?p=owners')).text);
  assert.equal(x.canon, 'https://constraintiq.uk/league'); assert.match(x.plain.textContent, /Moray East/);
  x = seen((await get('/?p=day&date=2026-12-01')).text);
  assert.equal(x.canon, 'https://constraintiq.uk/day/2026-12-01'); assert.match(x.title, /^Tue, 1 Dec 2026/); assert.match(x.plain.textContent, /Damhead Creek/);
  x = seen((await get('/?date=2026-11-30')).text);
  assert.equal(x.canon, 'https://constraintiq.uk/day/2026-11-30'); assert.match(x.img, /day\/2026-11-30\.png$/);
  x = seen((await get('/?p=battrev')).text); assert.equal(x.canon, 'https://constraintiq.uk/battery-revenue');
  // the old links to every other page still open it, and say its plain address
  for (const k of ['forecasts', 'area', 'insights', 'case', 'europe', 'about']) { x = seen((await get('/?p=' + k)).text); assert.equal(x.canon, 'https://constraintiq.uk' + PLAIN_PAGES[k], k); assert.ok(x.plain, k); }
  x = seen((await get('/?p=products')).text); assert.equal(x.canon, 'https://constraintiq.uk/data-products');
  x = seen((await get('/?p=area&area=Leeds')).text); assert.equal(x.canon, 'https://constraintiq.uk/your-area');
  // Home carries the latest day's card where the file says it is loading, once the daily job has saved one
  const wait = '<div class="hmday hmwait"><p>Loading the latest day…</p></div>', file = '<head><meta name="hm-day" content=""></head><body>' + wait + '<main>the app</main></body>';
  assert.equal(withPage(file, {day: {D: '2026-12-02', html: '<p>£1 $&</p>'}}), '<head><meta name="hm-day" content="2026-12-02"></head><body><div class="hmday hmsent"><p>£1 $&</p></div><main>the app</main></body>');
  assert.equal(withPage(file, {day: null}), file);
  assert.equal((SITE_FILE_WHOLE.match(/<div class="hmday hmwait">.*?<\/div>/g) || []).length, 1); assert.ok(SITE_FILE_WHOLE.indexOf('<meta name="hm-day" content="">') < SITE_FILE_WHOLE.indexOf('<script>'));
  // Home, and a page the site doesn't have, are Home: its own words are in the file, so no copy is added
  for (const p of ['/', '/?p=home', '/?p=nothing']) { x = seen((await get(p)).text); assert.match(x.title, /^ConstraintIQ \| /, p); assert.equal(x.canon, 'https://constraintiq.uk/', p); assert.equal(x.plain, null, p); assert.equal(x.img, 'https://constraintiq.uk/og.png', p); assert.match(x.og, /^Wed, 2 Dec 2026: /, p); }
});

test('plain pages: every menu page has an address of its own, in the sitemap and every footer', async () => {
  // the Command Centre, Daily settlement and League tables have theirs already: /day and /league
  assert.deepEqual(Object.keys(META).filter(k => !PLAIN_PAGES[k]).sort(), ['day', 'overview', 'owners']);
  assert.equal(new Set(Object.values(PLAIN_PAGES)).size, Object.keys(PLAIN_PAGES).length);
  assert.match((await get('/your-area/')).text, /rel="canonical" href="https:\/\/constraintiq\.uk\/your-area"/);
  const map = (await get('/sitemap.xml')).text;
  for (const [k, p] of Object.entries(PLAIN_PAGES)) {
    assert.ok(map.includes(`<loc>https://constraintiq.uk${p}</loc>`), p); assert.equal(plainKey(p), k); assert.equal(plainKey(p + '/'), k);
    const {res, text} = await get(p);
    assert.equal(res.status, 200, p); assert.match(res.headers.get('content-security-policy'), /default-src 'none'/, p);
    assert.doesNotMatch(text, /<script(?! type="application\/ld\+json")/, p);
    const x = seen(text); assert.equal(x.canon, 'https://constraintiq.uk' + p); assert.match(x.title, new RegExp('^' + META[k][1].slice(0, 12).replace(/[?.]/g, '\\$&')), p);
    assert.ok(text.includes(`href="/?p=${k}"`), 'a way to the live page');
    for (const q of Object.values(PLAIN_PAGES)) assert.ok(text.includes(`<a href="${q}">`), `${p} links to ${q}`);
  }
  // a saved copy: escaped, dated, kept 10 minutes; one not made yet is asked for again soon
  let r = await get('/where-to-build');
  assert.match(r.text, /Where a battery &lt;could&gt; go/); assert.match(r.text, /Figures saved 2026-12-03 08:00 UTC, with days to/); assert.match(r.res.headers.get('cache-control'), /max-age=600/);
  r = await get('/pro'); assert.match(r.res.headers.get('cache-control'), /max-age=30/);
  r = await get('/og/page/siting.png'); assert.deepEqual(new Uint8Array(await r.res.arrayBuffer()), PNG);
  r = await get('/og/page/pro.png'); assert.equal(await r.res.text(), 'default card');
  // the example site report: a link to Where to build until it is made, then the report as it is, with the pages' own policy
  assert.ok(map.includes('<loc>https://constraintiq.uk/example-site-report</loc>')); assert.match((await get('/where-to-build')).text, /<a href="\/example-site-report">/);
  r = await get('/example-site-report'); assert.equal(r.res.status, 200); assert.match(r.text, /being made/); assert.match(r.res.headers.get('cache-control'), /max-age=30/);
  files['/plain/example.json'] = {v: 1, html: '<!DOCTYPE html><title>Example</title><h1>Site screen</h1>'};
  r = await get('/example-site-report/'); assert.match(r.text, /<h1>Site screen<\/h1>/); assert.match(r.res.headers.get('content-security-policy'), /default-src 'none'/); assert.match(r.res.headers.get('cache-control'), /max-age=600/);
  delete files['/plain/example.json'];
  for (const p of ['/og/page/nothing.png', '/og/page/constructor.png']) assert.notEqual((await get(p)).res.status, 200, p);
});

test('sitemap: every menu page is listed once, by the address it gives as its own, and nothing private is', async () => {
  const locs = [...new JSDOM((await get('/sitemap.xml')).text, {contentType: 'text/xml'}).window.document.querySelectorAll('loc')].map(x => x.textContent);
  assert.equal(new Set(locs).size, locs.length, 'no address twice');
  const own = []; for (const k of Object.keys(META)) own.push(seen((await get('/?p=' + k)).text).canon);
  for (const c of own) assert.ok(locs.includes(c), c);
  assert.deepEqual(locs.filter(l => l.includes('?')).sort(), own.filter(c => c.includes('?')).sort());
  assert.ok(locs.includes('https://constraintiq.uk/wind-subsidies') && locs.includes('https://constraintiq.uk/case-study'));
  assert.ok(!locs.some(l => /admin|visitors|proxy|\/data\//.test(l)));
});

test('plain pages: every page in the menu has a title and description of its own', () => {
  const html = readFileSync(new URL('../app/index.html', import.meta.url), 'utf8'), d = new JSDOM(html.replace(/<script[^]*?<\/script>/g, '')).window.document;
  const keys = [...d.querySelectorAll('#side a[data-key]')].map(a => a.dataset.key).filter(k => k !== 'home' && k !== 'admin');
  assert.ok(keys.length > 15); assert.deepEqual([...keys].sort(), Object.keys(META).sort(), 'one row per menu page');
  assert.deepEqual(Object.keys(PAGES).sort(), Object.keys(PLAIN_PAGES).sort());
  for (const [k, [name, title, desc]] of Object.entries(META)) {
    assert.equal(name, d.querySelector(`#side a[data-key="${k}"] .nt`).textContent.trim(), `${k}: the menu's own name`);
    assert.ok(title.length <= 75 && desc.length >= 70 && desc.length <= 220, `${k}: ${title.length}, ${desc.length}`);
    assert.doesNotMatch(title + desc, /[—]|because/, k);
    // the page's script keeps this title only where it starts with the page's name
    assert.ok(title.startsWith(name) || title.startsWith(`ConstraintIQ ${name}:`), `${k}: starts with the page's name`);
    // a site's own grid connection is a constraint too, so say which grid
    if (/constraint/i.test(title.replace(/ConstraintIQ/g, ''))) assert.match(title, /\bGB\b|Britain/, `${k}: says whose constraints`);
  }
  assert.equal(new Set(Object.values(META).map(m => m[1])).size, Object.keys(META).length); assert.equal(new Set(Object.values(META).map(m => m[2])).size, Object.keys(META).length);
  // the page's own title is what its script calls Home
  assert.equal(html.match(/const HOME_TITLE='([^']+)'/)[1], d.title);
  assert.equal(pageOf('https://x/?p=products'), 'data'); assert.equal(pageOf('https://x/?tab=units'), 'overview'); assert.equal(pageOf('https://x/?p=constructor'), null); assert.equal(pageOf('https://x/?utm=1'), null);
  // only the head is changed, and a file with no body comes back as it was
  const h = '<head><title>a</title><meta property="og:title" content="b"></head><body class="x"><p content="b">£1 <title>c</title></p></body>';
  assert.equal(withPage(h, {title: 'T $& "q"', plain: '<p>$1</p>'}), '<head><title>T $&amp; &quot;q&quot;</title><meta property="og:title" content="T $&amp; &quot;q&quot;"></head><body class="x">\n<article id="plain"><p>$1</p></article><p content="b">£1 <title>c</title></p></body>');
  assert.equal(withPage('nothing', {title: 'x'}), 'nothing');
});

test('plain pages: a page read as plain HTML keeps its words, tables and links, and nothing else', () => {
  const el = h => new JSDOM(`<main>${h}</main>`).window.document.querySelector('main');
  const one = (h, o) => plainOf(el(h), o).replace(/\n/g, '');
  assert.equal(one('<h2>A &lt;b&gt;</h2><p>One <b>two</b><script>x()</script><button>Go</button></p>'), '<h2>A &lt;b&gt;</h2><p>One <b>two</b></p>');
  assert.equal(one('<h2>Gone</h2><svg><text>drawn</text></svg><h2>Kept</h2><p>x</p>'), '<h2>Kept</h2><p>x</p>', 'a heading with nothing under it says nothing');
  assert.equal(one('<h2>Kept</h2><p>x</p><h2 id="c">Cut</h2><p>y</p><h3>z</h3><p>z</p><h2>Also kept</h2><p>w</p>', {cut: ['#c']}), '<h2>Kept</h2><p>x</p><h2>Also kept</h2><p>w</p>');
  assert.equal(one('<h2>Over time, a year</h2><p>y</p><h2>Kept</h2><p>w</p>', {cut: ['Over time']}), '<h2>Kept</h2><p>w</p>');
  // a table: a column of buttons goes, the first rows are said to be the first, a code stands apart from its name
  const t = one(`<div><table><thead><tr><th>Station</th><th class="num">Money</th><th></th></tr></thead><tbody><tr><td><b>Seabank</b><span class="code">SEAB</span></td><td class="num">£1</td><td><button>See</button></td></tr><tr hidden data-more-of="k"><td>Other</td><td>£2</td><td></td></tr></tbody></table></div><div class="btnrow"><button data-more="k" data-total="2" data-what="stations">Show all</button></div>`);
  assert.equal(t, '<div class="scroll"><table><thead><tr><th>Station</th><th class="n">Money</th></tr></thead><tbody><tr><td><b>Seabank</b> SEAB</td><td class="n">£1</td></tr></tbody></table></div><p class="muted small">The first 1 of 2 stations; the rest are on the live page.</p>');
  assert.match(one('<table id="e"><tr><td><button>AGWS</button>, <button>DGWS</button></td></tr></table>', {asText: '#e button'}), /<td>AGWS, DGWS<\/td>/);
  // numbered headings are not numbered twice, and a label that repeats its word is left out
  assert.equal(one('<ol><li><h3>1. First</h3><p>x</p></li></ol>'), '<ul><li><h3>1. First</h3><p>x</p></li></ul>');
  assert.equal(one('<p>Wholesale (estimate) <span class="dq">ESTIMATED</span></p><p>·</p>'), '<p>Wholesale (estimate)</p>');
  assert.equal(one('<p>£5 <span class="dq">INDICATIVE</span></p>'), '<p>£5 (indicative)</p>');
  assert.equal(one('<p class="small muted">Loading 30 days…</p><p>x</p>'), '<p>x</p>');
  // links: to a plain page where there is one, never a script address
  assert.equal(plainHref('?p=siting'), '/where-to-build'); assert.equal(plainHref('?p=siting&ex=1'), '/?p=siting&ex=1'); assert.equal(plainHref('https://a.uk/x'), 'https://a.uk/x');
  assert.equal(plainHref('javascript:alert(1)'), null); assert.equal(plainHref('#part'), null); assert.equal(plainHref(null), null);
  assert.equal(one('<p><a href="javascript:x">go</a> <a href="?p=pro">Pro</a></p>'), '<p>go <a href="/pro">Pro</a></p>');
  assert.equal(one('<div><a href="?p=pro">Register</a><a href="?p=siting">Ask</a></div>'), '<p><a href="/pro">Register</a> · <a href="/where-to-build">Ask</a></p>', 'two buttons side by side stay apart');
  const r = readPage(el('<h1>Title</h1><p class="lede">Lede.</p><div class="keys"><div class="mfig"><div>Paid</div><div>£1m</div><div>a day</div></div></div><h2>A</h2><p>x</p>'), {}, new Date('2026-12-27T08:00:00Z'));
  assert.deepEqual(r, {v: 1, made: '2026-12-27T08:00Z', h1: 'Title', lede: 'Lede.', keys: [{l: 'Paid', v: '£1m', s: 'a day'}], html: '<section><h2>A</h2>\n<p>x</p></section>'});
  // names and headings that are buttons keep their words; one that only leads elsewhere goes
  assert.match(one('<table><thead><tr><th><button>Name ▼</button></th><th>MW</th></tr></thead><tbody><tr><td><button class="linkbtn">Keith</button></td><td>5</td></tr></tbody></table>'), /<th>Name<\/th>.*<td>Keith<\/td><td>5<\/td>/);
  assert.equal(one('<p>From <button class="linkbtn">Elexon</button>.</p><p>x <button class="linkbtn">Go ›</button><button class="linkbtn" data-calc="a">How</button></p><p><button class="linkbtn">See more</button></p>'), '<p>From Elexon.</p><p>x</p>');
  assert.equal(one('<div class="pbars"><span class="l">2 GW</span><span class="t"></span><span class="v">58%</span></div>'), '<ul><li>2 GW: <b>58%</b></li></ul>');
  assert.equal(one('<p>Payments are <span class="dq">INDICATIVE</span>.</p>'), '<p>Payments are indicative.</p>');
  // what to press on the live page is left out, and figures in the opening are the page's own
  const o = readPage(el('<div class="ph"><h1>T</h1><p class="lede">All of it. Filter the map, zoom in, and click one.</p><div class="kpis"><div class="kpi"><div>Paid</div><div>£2m</div></div></div></div><p>Replayed. Choose a test, or move the sliders.</p>'), {});
  assert.equal(o.lede, 'All of it.'); assert.deepEqual(o.keys, [{l: 'Paid', v: '£2m', s: ''}]); assert.equal(o.html, '<section><p>Replayed.</p></section>');
  assert.ok(!pageCardHtml({name: 'N', h1: '<script>x', keys: [['£1', 'paid']], path: '/pro'}, 'M0 0', '').includes('<script>'));
});
