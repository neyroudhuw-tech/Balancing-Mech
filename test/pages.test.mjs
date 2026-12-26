// The daily pages: the snapshot job's sums (scripts/snapshot-daily.mjs) and the Worker's pages (worker/pages.mjs)
import test from 'node:test';
import assert from 'node:assert/strict';
import {aggregate, findingsFile, FIND_LOG, FIND_SET, daysToLoad, headline, cardHtml, safeKey, winterOf} from '../scripts/snapshot-daily.mjs';
import {route} from '../worker/visits.mjs';
import {dayPage, withPreview} from '../worker/pages.mjs';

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

test('pages: the preview card escapes names', () => {
  const h = cardHtml(day('2026-12-02', [st('X', '<script>', 'Wind', 9e6, 0)]), 'M0 0L1 1', '');
  assert.ok(!h.includes('<script>'));
  assert.match(h, /£1\.20m/);
  assert.match(h, /constraintiq\.uk\/day\/2026-12-02/);
});

// a fake snapshots branch and the Worker around it
const A = aggregate(DAYS), files = {'/index.json': A.index, '/league.json': A.league, '/stations.json': A.stations, '/owners.json': {v: 1}, '/findings.json': findingsFile(DAYS, 'T')};
for (const d of DAYS) files[`/days/${d.D}.json`] = d;
for (const x of A.each) files[`/stations/${safeKey(x.k)}.json`] = x;
const PNG = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
async function get(path, h = {}) {
  const real = globalThis.fetch, seen = [];
  globalThis.fetch = async (u, o) => {
    u = String(u); seen.push(u);
    assert.deepEqual(o?.cf?.cacheTtlByStatus, {'200-299': 600, '404': 30, '500-599': 0}, 'a missing file is kept only briefly');
    if (!u.startsWith('https://snap.test/')) throw new Error('unexpected fetch ' + u);
    const p = u.slice('https://snap.test'.length);
    if (p === '/og/2026-12-02.png') return new Response(PNG);
    return files[p] ? new Response(JSON.stringify(files[p])) : new Response('404', {status: 404});
  };
  try {
    const env = {SNAP_URL: 'https://snap.test', ASSETS: {fetch: async req => {
      const p = new URL(req.url).pathname;
      if (p === '/' || p === '/index.html') return new Response('<!DOCTYPE html><meta property="og:title" content="ConstraintIQ: x"><meta property="og:description" content="d"><meta property="og:image" content="https://constraintiq.uk/og.png">', {headers: {'content-type': 'text/html; charset=utf-8'}});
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
  assert.match(r.text, /<loc>https:\/\/constraintiq\.uk\/station\/A_B<\/loc>/);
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
  r = await get('/data/findings.json');
  assert.deepEqual(JSON.parse(r.text).sums.gas, {known: 3, held: 3, run: 3, from: '2026-11-30', to: '2026-12-02'});
  r = await get('/data/batteries.json');
  assert.equal(r.res.status, 404, 'not saved yet'); assert.match(r.res.headers.get('cache-control'), /max-age=30/);
  // what the dashboard opens on; nothing else under /data/day/ reaches the branch
  for (const f of ['light', 'ref', 'day/2026-12-02']) assert.equal((await get(`/data/${f}.json`)).res.status, 404, f);
  for (const f of ['day/latest', 'day/..%2Findex', 'day/2026-12-02x']) assert.notEqual((await get(`/data/${f}.json`)).text, 'null', f);
  r = await get('/robots.txt');
  assert.match(r.text, /Sitemap: https:\/\/constraintiq\.uk\/sitemap\.xml/);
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
  assert.match(r.text, /og\/day\/2026-12-02\.png/, 'the latest day');
  // nothing saved: the page as it is
  assert.equal(withPreview('<meta property="og:title" content="x">', null), '<meta property="og:title" content="x">');
  assert.doesNotThrow(() => dayPage(DAYS[0], []));
});
