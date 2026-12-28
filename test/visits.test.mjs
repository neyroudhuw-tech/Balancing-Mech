// Visit counting in the Cloudflare Worker (worker/visits.mjs) and the script that reads it (scripts/visits.mjs)
import test from 'node:test';
import assert from 'node:assert/strict';
import {visitPoint, isPageLoad, isBot, route} from '../worker/visits.mjs';
import {summarise, visits, SQL} from '../scripts/visits.mjs';

const CHROME = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Safari/537.36';
const page = (ip = '203.0.113.7', ua = CHROME, path = '/', h = {}) => {
  const r = new Request('https://balancing-mech.example.workers.dev' + path, {headers: {'cf-connecting-ip': ip, 'user-agent': ua, accept: 'text/html,application/xhtml+xml', 'sec-fetch-dest': 'document', ...h}});
  Object.defineProperty(r, 'cf', {value: {country: 'GB'}});
  return r;
};

test('visits: one data point a page load, with a daily hash and never the address', async () => {
  const d1 = new Date('2026-12-07T10:00:00Z'), d2 = new Date('2026-12-08T10:00:00Z');
  const a = await visitPoint(page(), 'salt', d1), b = await visitPoint(page(), 'salt', d1), c = await visitPoint(page(), 'salt', d2);
  assert.deepEqual(a.blobs.slice(0, 2), ['/', 'GB']);
  assert.match(a.blobs[2], /^[0-9a-f]{16}$/);
  assert.equal(a.blobs[2], b.blobs[2], 'same person, same day');
  assert.notEqual(a.blobs[2], c.blobs[2], 'not followed from day to day');
  assert.notEqual(a.blobs[2], (await visitPoint(page('203.0.113.8'), 'salt', d1)).blobs[2]);
  assert.notEqual(a.blobs[2], (await visitPoint(page(), 'other salt', d1)).blobs[2]);
  assert.ok(!JSON.stringify(a).includes('203.0.113.7'));
  assert.equal(a.blobs[3], 'person');
  // no salt: counted, but nobody is told apart
  assert.equal((await visitPoint(page(), undefined, d1)).blobs[2], '');
  assert.equal(isBot('Googlebot/2.1'), true); assert.equal(isBot('curl/8.4'), true); assert.equal(isBot(''), true); assert.equal(isBot(CHROME), false);
  assert.equal((await visitPoint(page(undefined, 'Mozilla/5.0 (compatible; bingbot/2.0)'), 's', d1)).blobs[3], 'bot');
});

test('visits: the Worker counts page loads only, and the proxy still answers', async () => {
  const written = [], waits = [];
  const env = {VISIT_SALT: 's', ALLOWED_ORIGINS: '', VISITS: {writeDataPoint: d => written.push(d)}, ASSETS: {fetch: async req => new Response(new URL(req.url).pathname === '/missing' ? 'no' : '<!DOCTYPE html>', {status: new URL(req.url).pathname === '/missing' ? 404 : 200})}};
  const ctx = {waitUntil: p => waits.push(p)}, proxied = [];
  const proxy = async (req, o) => { proxied.push([new URL(req.url).pathname, o.origins]); return new Response('{}'); };
  const res = await route(page(), env, ctx, proxy);
  assert.equal(await res.text(), '<!DOCTYPE html>');
  await Promise.all(waits);
  assert.equal(written.length, 1);
  // not page loads: a fetch of the page by script, a font, a missing page, a POST
  await route(page(undefined, undefined, '/', {accept: '*/*', 'sec-fetch-dest': 'empty'}), env, ctx, proxy);
  await route(page(undefined, undefined, '/fonts/inter.woff2', {'sec-fetch-dest': 'font', accept: '*/*'}), env, ctx, proxy);
  await route(page(undefined, undefined, '/missing'), env, ctx, proxy);
  await Promise.all(waits);
  assert.equal(written.length, 1);
  assert.equal(isPageLoad(new Request('https://x.test/', {method: 'POST', headers: {accept: 'text/html'}}), new Response('', {status: 200})), false);
  // the proxy routes skip the assets and the counter
  await route(page(undefined, undefined, '/proxy/ping'), env, ctx, proxy);
  assert.deepEqual(proxied, [['/proxy/ping', '']]);
  assert.equal(written.length, 1);
  // a failing counter never breaks the page
  const bad = {...env, VISITS: {writeDataPoint: () => { throw new Error('quota'); }}}, errs = [], ce = console.error;
  console.error = (...a) => errs.push(a.join(' '));
  try { const r = await route(page(), bad, undefined, proxy); assert.equal(r.status, 200); } finally { console.error = ce; }
  assert.match(errs[0], /visits: Error: quota/);
});

test('visits: a returning browser is sent the page again only when it has changed, and still counts', async () => {
  const written = [];
  let file = '"aaa"', stamp = '2026-12-23T18:38:10.123Z';
  const env = () => ({CF_VERSION: {timestamp: stamp}, VISITS: {writeDataPoint: d => written.push(d)},
    // as Cloudflare's static files: a 304 of their own when asked with their tag, which must not get past the Worker's choice
    ASSETS: {fetch: async r => r.headers.get('if-none-match') ? new Response(null, {status: 304}) : new Response('<!DOCTYPE html>', {headers: {'content-type': 'text/html', etag: file}})}});
  const go = (h, ua) => route(page(undefined, ua, '/', h), env(), undefined, async () => new Response('{}'));
  const first = await go({}), tag = first.headers.get('etag'), at = first.headers.get('last-modified');
  assert.equal(first.status, 200); assert.equal(tag, 'W/"aaa"'); assert.equal(at, 'Wed, 23 Dec 2026 18:38:10 GMT');
  for (const h of [{'if-none-match': tag}, {'if-none-match': '"other", "aaa"'}, {'if-modified-since': at}, {'if-none-match': tag, 'if-modified-since': 'Tue, 01 Dec 2026 00:00:00 GMT'}]) {
    const r = await go(h);
    assert.equal(r.status, 304, JSON.stringify(h)); assert.equal(await r.text(), '');
    assert.equal(r.headers.get('etag'), tag); assert.equal(r.headers.get('x-frame-options'), 'DENY');
  }
  assert.equal(written.length, 5, 'each is a visit');
  // robots get the whole page, whose link preview changes with the day
  assert.equal((await go({'if-none-match': tag}, 'Twitterbot/1.0')).status, 200);
  // a new page, or going back to an earlier deploy: sent again
  file = '"bbb"'; assert.equal((await go({'if-none-match': tag, 'if-modified-since': at})).status, 200);
  stamp = '2026-12-20T09:00:00Z'; assert.equal((await go({'if-modified-since': at})).status, 200);
  // no deploy time (a local copy): the tag still works
  stamp = undefined; const r = await go({'if-none-match': 'W/"bbb"'});
  assert.equal(r.status, 304); assert.equal(r.headers.get('last-modified'), null);
  assert.equal((await go({'if-modified-since': at})).status, 200);
});

test('https: plain http is sent to https before anything is served', async () => {
  const seen = [], env = {ASSETS: {fetch: async r => { seen.push(r.url); return new Response('<!DOCTYPE html>', {headers: {'content-type': 'text/html'}}); }}};
  const go = (url, h = {'cf-ray': 'a1-LHR'}, init = {}) => route(new Request(url, {headers: h, ...init}), env, undefined, async r => { seen.push(r.url); return new Response('{}'); });
  for (const p of ['/', '/?p=siting&date=2026-12-01', '/day/2026-12-01', '/league', '/films/fix.mp4', '/proxy/ping']) {
    const r = await go('http://constraintiq.uk' + p);
    assert.equal(r.status, 308, p);
    assert.equal(r.headers.get('location'), 'https://constraintiq.uk' + p);
  }
  // a proxy call over http is not answered either
  assert.equal((await go('http://constraintiq.uk/proxy/entsoe', {'cf-ray': 'a1-LHR'}, {method: 'POST', body: '{}'})).status, 308);
  assert.deepEqual(seen, [], 'nothing was served or passed on');
  // https is served as before, and so is a local copy (wrangler dev shows http://constraintiq.uk without cf-ray)
  assert.equal((await go('https://constraintiq.uk/')).status, 200);
  assert.equal((await go('http://constraintiq.uk/', {})).status, 200);
});

test('visits: the script adds up people per day and asks Cloudflare with the token', async () => {
  const rows = [{day: '2026-12-07 00:00:00', visitor: 'a', kind: 'person', n: 3}, {day: '2026-12-07 00:00:00', visitor: 'b', kind: 'person', n: 1},
    {day: '2026-12-07 00:00:00', visitor: 'c', kind: 'bot', n: 9}, {day: '2026-12-06 00:00:00', visitor: '', kind: 'person', n: 2}];
  assert.deepEqual(summarise(rows), [{day: '2026-12-06', visits: 2, unique: null, bots: 0}, {day: '2026-12-07', visits: 4, unique: 2, bots: 9}]);
  assert.match(SQL.days(7), /FROM bmw_visits WHERE timestamp > NOW\(\) - INTERVAL '7' DAY/);
  const calls = [];
  const fetch = async (url, init) => { calls.push([url, init.headers.authorization, init.body]); return new Response(JSON.stringify({data: init.body.includes('MINUTE') ? [{visitor: 'a', n: 2}] : init.body.includes('country') ? [{country: 'GB', n: 4}] : rows})); };
  const V = await visits(30, {account: 'acc', token: 'tok', fetch});
  assert.equal(calls.length, 3);
  assert.ok(calls.every(([u, a]) => u === 'https://api.cloudflare.com/client/v4/accounts/acc/analytics_engine/sql' && a === 'Bearer tok'));
  assert.deepEqual(V.now, {visits: 2, people: 1});
  assert.equal(V.days.at(-1).unique, 2);
  await assert.rejects(visits(30, {account: 'acc', token: 'bad', fetch: async () => new Response('{"errors":[{"message":"Authentication error"}]}', {status: 401})}), /HTTP 401.*Authentication error/);
});

test('worker: security headers on the page, and a per-address limit on the proxy', async () => {
  const {SECURITY} = await import('../worker/visits.mjs');
  const proxyMod = (await import('../proxy.js')).default;
  const env = {ASSETS: {fetch: async () => new Response('<!DOCTYPE html>', {status: 200, headers: {'content-type': 'text/html'}})}};
  const res = await route(page(), env, null, proxyMod.handle);
  for (const [k, v] of Object.entries(SECURITY)) assert.equal(res.headers.get(k), v, k);
  assert.match(res.headers.get('content-security-policy'), /frame-ancestors 'none'/);
  assert.equal(await res.text(), '<!DOCTYPE html>');
  // the proxy: the second call from one address in the minute is refused, with CORS so the page can read why
  let left = 1;
  const keys = [];
  const env2 = {PROXY_RL: {limit: async ({key}) => { keys.push(key); return {success: left-- > 0}; }}};
  const call = () => route(new Request('https://balancing-mech.example.workers.dev/proxy/open', {method: 'POST', headers: {'cf-connecting-ip': '203.0.113.9', origin: 'https://balancing-mech.example.workers.dev'}, body: JSON.stringify({src: 'nope'})}), env2, null, proxyMod.handle);
  const r1 = await call(), r2 = await call();
  assert.notEqual(r1.status, 429);
  assert.equal(r2.status, 429);
  assert.equal((await r2.json()).code, 'RATE');
  assert.equal(r2.headers.get('access-control-allow-origin'), 'https://balancing-mech.example.workers.dev');
  assert.equal(r2.headers.get('x-content-type-options'), 'nosniff');
  assert.deepEqual(keys, ['203.0.113.9', '203.0.113.9']);
  // ping is never limited
  const r3 = await route(new Request('https://balancing-mech.example.workers.dev/proxy/ping', {headers: {'cf-connecting-ip': '203.0.113.9'}}), env2, null, proxyMod.handle);
  assert.equal(r3.status, 200);
});

test('app/_headers sets the same security headers for files served without the Worker', async () => {
  const {SECURITY} = await import('../worker/visits.mjs');
  const {readFileSync} = await import('node:fs');
  const txt = readFileSync(new URL('../app/_headers', import.meta.url), 'utf8').toLowerCase();
  for (const [k, v] of Object.entries(SECURITY)) assert.ok(txt.includes(`${k}: ${v}`.toLowerCase()), k);
});

test('films: the Worker answers in the parts a browser asks for, as Safari needs, and does not count them as visits', async () => {
  const file = Uint8Array.from({length: 1000}, (_, i) => i % 256), written = [];
  const env = {VISITS: {writeDataPoint: d => written.push(d)}, ASSETS: {fetch: async req => /missing/.test(req.url) ? new Response('no', {status: 404}) : new Response(file, {headers: {'content-type': 'video/mp4', etag: '"a"'}})}};
  const get = (range, path = '/films/x.mp4', h = {}) => route(page(undefined, undefined, path, {...(range ? {range} : {}), 'sec-fetch-dest': 'video', ...h}), env, {waitUntil() {}}, () => assert.fail('proxy'));
  const bytes = async r => [...new Uint8Array(await r.arrayBuffer())];
  const all = await get();
  assert.equal(all.status, 200); assert.equal(all.headers.get('accept-ranges'), 'bytes'); assert.equal((await bytes(all)).length, 1000);
  for (const [r, a, b] of [['bytes=0-1', 0, 1], ['bytes=100-199', 100, 199], ['bytes=990-', 990, 999], ['bytes=-10', 990, 999], ['bytes=900-5000', 900, 999]]) {
    const x = await get(r);
    assert.equal(x.status, 206, r); assert.equal(x.headers.get('content-range'), `bytes ${a}-${b}/1000`);
    assert.equal(x.headers.get('content-length'), String(b - a + 1)); assert.equal(x.headers.get('content-type'), 'video/mp4');
    assert.equal(x.headers.get('x-frame-options'), 'DENY');
    assert.deepEqual(await bytes(x), [...file.slice(a, b + 1)]);
  }
  const bad = await get('bytes=1000-'); assert.equal(bad.status, 416); assert.equal(bad.headers.get('content-range'), 'bytes */1000');
  for (const r of ['bytes=5-2', 'bytes=0-1,5-6', 'lines=1-2', 'bytes=-']) assert.equal((await get(r)).status, 200, r);
  assert.equal((await get('bytes=0-1', undefined, {'if-range': '"old"'})).status, 200, 'the file has changed since');
  assert.equal((await get('bytes=0-1', undefined, {'if-range': '"a"'})).status, 206);
  assert.equal((await get('bytes=0-1', '/films/missing.mp4')).status, 404);
  // a film whose size is known is passed on as it is read, never held whole, and reading stops at the last byte asked for
  let read = 0, stopped = 0;
  const big = 200 * 1000, stream = () => new ReadableStream({pull(c) { if (read >= big) return c.close(); c.enqueue(Uint8Array.from({length: 1000}, (_, i) => (read + i) % 251)); read += 1000; }, cancel() { stopped++; }}, {highWaterMark: 0});
  env.ASSETS.fetch = async () => new Response(stream(), {headers: {'content-type': 'video/mp4', 'content-length': String(big)}});
  let x = await get('bytes=1500-3499');
  assert.equal(x.status, 206); assert.equal(x.headers.get('content-range'), `bytes 1500-3499/${big}`);
  assert.deepEqual(await bytes(x), Array.from({length: 2000}, (_, i) => (1500 + i) % 251));
  assert.equal(read, 4000); assert.equal(stopped, 1);
  read = 0; x = await get(`bytes=${big}-`); assert.equal(x.status, 416); assert.equal(read, 0); assert.equal(stopped, 2);
  assert.equal(written.length, 0);
  const {readFile} = await import('node:fs/promises');
  assert.match(await readFile(new URL('../wrangler.toml', import.meta.url), 'utf8'), /run_worker_first = \[.*"\/films\/\*"\]/);
});
