// People or robots: the page's own count and the owner's private page (worker/visitors.mjs)
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {route, visitorCode} from '../worker/visits.mjs';
import {oldSql, summariseOld, oldHtml, SPLIT_DAY, USE_PAGES, usePoint, sourceOf, deviceOf, classify, summariseUse, useSql, lastDays, keyOk, visitorsPage} from '../worker/visitors.mjs';

const CHROME = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Safari/537.36';
const PHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Safari/604.1';
const ORIGIN = 'https://constraintiq.uk', KEY = 'a-long-test-key-0123';
const ask = (path, {method = 'GET', body, h = {}, org = 'British Telecommunications', ip = '203.0.113.7'} = {}) => {
  const r = new Request(ORIGIN + path, {method, body, headers: {'cf-connecting-ip': ip, 'user-agent': CHROME, accept: 'text/html', 'sec-fetch-dest': 'document', ...h}});
  Object.defineProperty(r, 'cf', {value: {country: 'GB', asOrganization: org}});
  return r;
};
const ping = (b, o = {}) => ask('/visit', {method: 'POST', body: typeof b === 'string' ? b : JSON.stringify(b), ...o, h: {origin: ORIGIN, ...o.h}});
const basic = (k, name = 'me') => ({authorization: 'Basic ' + Buffer.from(`${name}:${k}`).toString('base64')});
const setup = (more = {}) => {
  const use = [], visits = [], env = {VISIT_SALT: 's', USE: {writeDataPoint: d => use.push(d)}, VISITS: {writeDataPoint: d => visits.push(d)}, ASSETS: {fetch: async () => new Response('<!DOCTYPE html>', {headers: {'content-type': 'text/html'}})}, ...more};
  return {use, visits, env, go: r => route(r, env, undefined, async () => new Response('proxy'))};
};

test('visitors: a load, a page opened and a page used are counted, with no address, link or browser name', async () => {
  const {use, visits, go} = setup();
  await go(ask('/?p=area&area=Leeds', {h: {referer: 'https://www.google.com/search?q=private+words'}}));
  assert.equal((await go(ping({e: 'open', p: 'area'}))).status, 204);
  assert.equal((await go(ping({e: 'act', p: 'area'}))).status, 204);
  assert.equal(visits.length, 1, 'the older count is unchanged');
  assert.deepEqual(use.map(d => [d.blobs[1], ...d.blobs.slice(3)]), [['load', 'site', 'GB', 'Computer', 'google.com', 'browser'], ['open', 'area', 'GB', 'Computer', '', 'browser'], ['act', 'area', 'GB', 'Computer', '', 'browser']]);
  assert.equal(new Set(use.map(d => d.blobs[2])).size, 1, 'one visitor');
  const all = JSON.stringify(use);
  for (const no of ['203.0.113.7', 'private', 'search', 'Leeds', 'Mozilla', 'British']) assert.ok(!all.includes(no), no);
  // a link from the site to itself is not a source; phones and robots are told apart
  assert.equal(sourceOf(ask('/', {h: {referer: 'https://www.constraintiq.uk/?p=live'}})), '');
  assert.equal(deviceOf(PHONE), 'Phone'); assert.equal(deviceOf(CHROME), 'Computer'); assert.equal(deviceOf('Mozilla/5.0 (Linux; Android 16; SM-X200)'), 'Tablet');
  const kind = async (o, auto) => (await usePoint(ask('/', o), 's', 'open', 'home', auto)).blobs[7];
  assert.equal(await kind({h: {'user-agent': 'Googlebot/2.1'}}), 'bot'); assert.equal(await kind({}, true), 'auto');
  assert.equal(await kind({org: 'Amazon.com, Inc.'}), 'host'); assert.equal(await kind({org: 'Cloudflare, Inc.'}), 'browser', 'Private Relay is people');
});

test('visitors: the count takes only small, known messages from the site itself', async () => {
  const {use, env, go} = setup(), status = async r => (await go(r)).status;
  assert.equal(await status(ask('/visit')), 405);
  assert.equal(await status(ping({e: 'open', p: 'home'}, {h: {origin: 'https://elsewhere.test'}})), 403);
  assert.equal(await status(ask('/visit', {method: 'POST', body: '{"e":"open","p":"home"}'})), 403);
  for (const b of ['no', 'null', '[]', {e: 'load', p: 'home'}, {e: 'open', p: 'my secret'}, {e: 'open', p: 'constructor'}, {e: 'open', p: '__proto__'}, {e: 'open'}]) assert.equal(await status(ping(b)), 400, JSON.stringify(b));
  assert.equal(await status(ping({e: 'open', p: 'home', x: 'y'.repeat(300)})), 413);
  assert.equal(use.length, 0);
  env.PROXY_RL = {limit: async ({key}) => ({success: !key.startsWith('visit:')})};
  assert.equal(await status(ping({e: 'open', p: 'home'})), 429);
  // a failing store never shows on the page
  delete env.PROXY_RL; env.USE = {writeDataPoint: () => { throw new Error('quota'); }};
  const ce = console.error; console.error = () => {};
  try { assert.equal(await status(ping({e: 'open', p: 'home'})), 204); assert.equal(await status(ask('/')), 200); } finally { console.error = ce; }
});

test('visitors: every page in the menu can be counted, and nothing else', async () => {
  const page = await readFile(new URL('../app/index.html', import.meta.url), 'utf8');
  const keys = [...new Set([...page.matchAll(/data-key="([a-z0-9-]+)"/g)].map(m => m[1]))].filter(k => k !== 'admin').sort();
  assert.deepEqual(Object.keys(USE_PAGES).sort(), keys);
});

const row = (day, visitor, event, page, o = {}) => ({day, visitor, event, page, country: 'GB', device: 'Computer', source: '', kind: 'browser', n: 1, last: 0, ...o});
test('visitors: people, not sure and likely robots', () => {
  const c = o => classify({kinds: new Set(['browser']), ...o});
  assert.equal(c({site: true, open: true, act: true}), 'person');
  assert.equal(c({site: true, open: true}), 'unsure');
  assert.equal(c({site: true}), 'bot', 'fetched the site and never ran it');
  assert.equal(c({}), 'unsure', 'plain pages run no script, so they cannot say');
  assert.equal(c({kinds: new Set(['auto']), open: true, act: true}), 'bot');
  assert.equal(c({kinds: new Set(['bot']), open: true, act: true}), 'bot');
  assert.equal(c({kinds: new Set(['host']), open: true}), 'bot');
  assert.equal(c({kinds: new Set(['host']), open: true, act: true}), 'unsure');
  const now = new Date('2026-12-25T18:00:00Z'), days = lastDays(2, now), at = now / 1000 - 60;
  assert.deepEqual(days, ['2026-12-25', '2026-12-24']);
  const S = summariseUse([
    row(days[0], 'a', 'load', 'site', {source: 'google.com'}), row(days[0], 'a', 'open', 'home'), row(days[0], 'a', 'open', 'live', {n: 3}), row(days[0], 'a', 'act', 'home', {last: at}),
    row(days[1], 'b', 'load', 'site'), row(days[1], 'c', 'open', 'home'), row(days[0], 'me', 'act', 'home', {last: at}), row(days[1], '', 'load', 'site', {n: 4}), row('2026-12-01', 'z', 'act', 'home')
  ], days, {mine: {[days[0]]: 'me'}, now});
  assert.deepEqual(S.T, {person: 1, unsure: 1, bot: 1}); assert.deepEqual(S.byDay[days[0]], {person: 1, unsure: 0, bot: 0});
  assert.deepEqual([S.now30, S.own, S.anon, S.full], [1, 1, 4, false]);
  assert.deepEqual(S.pages, [['home', 1], ['live', 1]]); assert.deepEqual(S.sources, [['google.com', 1]]);
});

test('visitors: the private page stays shut without the key, and asks only for what it should', async () => {
  const asked = [], day = new Date().toISOString().slice(0, 10), nasty = '<img src=x onerror=alert(1)>';
  const {env, use, visits, go} = setup({ANALYTICS_SQL: {query: async q => { asked.push(q.query); if (/\b(MAX|MIN|DISTINCT)\b/i.test(q.query)) throw new Error('not supported on sampled datasets'); if (q.query.includes('bmw_visits')) return {data: []}; return {data: [row(day, 'a', 'open', 'home', {source: nasty}), row(day, 'a', 'act', 'home'), row(day, await visitorCode(ask('/'), 's', day), 'act', 'live')]}; }}});
  // no key, or a short one: shut, whatever is typed
  for (const k of [undefined, 'short']) { env.VISITORS_KEY = k; assert.equal((await go(ask('/visitors', {h: basic(k || '')}))).status, 404); }
  env.VISITORS_KEY = KEY;
  for (const h of [{}, basic('wrong'), basic(''), basic(KEY + 'x'), {authorization: 'Basic %%%'}, {authorization: 'Bearer ' + KEY}]) {
    const r = await go(ask('/visitors?key=' + KEY, {h})), t = await r.text();
    assert.equal(r.status, 401); assert.match(r.headers.get('www-authenticate'), /^Basic /); assert.ok(!t.includes(KEY) && !/Real people/.test(t));
  }
  assert.equal(asked.length, 0, 'nothing is read before the key is right');
  const r = await go(ask('/visitors?days=30%20OR%201', {h: basic(KEY)})), t = await r.text();
  assert.equal(r.status, 200); assert.match(t, /<h1>1 real person over the last 7 days<\/h1>/);
  assert.ok(!t.includes(nasty) && t.includes('&lt;img')); assert.ok(!t.includes(KEY)); assert.doesNotMatch(t, /<script/);
  assert.match(t, /You are left out[^]*1 day left out here/); assert.match(t, /<td>Home<\/td><td class="n">1</); assert.match(t, /United Kingdom/);
  assert.equal(asked[0], useSql(7)); assert.match(r.headers.get('cache-control'), /no-store/); assert.match(r.headers.get('x-robots-tag'), /noindex/);
  assert.match(r.headers.get('content-security-policy'), /default-src 'none'/); assert.equal(r.headers.get('x-frame-options'), 'DENY');
  assert.equal(use.length + visits.length, 0, 'looking at the counts is not a visit');
  assert.equal(await keyOk(ask('/', {h: basic('a:b:c-0123456789xyz')}), 'a:b:c-0123456789xyz'), true, 'a key may hold colons');
  // wrong keys are held back, and a store that fails says so
  env.PROXY_RL = {limit: async () => ({success: false})};
  assert.equal((await go(ask('/visitors', {h: basic(KEY)}))).status, 429);
  delete env.PROXY_RL; env.ANALYTICS_SQL = {query: async () => { throw new Error('not on this plan'); }};
  const ce = console.error; console.error = () => {};
  try { const b = await go(ask('/visitors', {h: basic(KEY)})); assert.equal(b.status, 502); assert.match(await b.text(), /not on this plan/); } finally { console.error = ce; }
});

test('visitors: the earlier count is shown apart, as browsers and never as people', async () => {
  const o = (day, visitor, kind = 'person', n = 1, country = 'GB') => ({day, visitor, kind, n, country});
  const O = summariseOld([o('2026-12-24T00:00:00Z', 'a', 'person', 3), o('2026-12-24', 'a', 'person', 1, 'IE'), o('2026-12-24', 'b', 'bot', 5), o('2026-12-24', 'me'), o('2026-12-20', '', 'person', 2), o('2026-12-26', 'z')], {'2026-12-24': 'me'});
  assert.deepEqual(O.days, [{day: '2026-12-24', browsers: 1, robots: 1, loads: 9}, {day: '2026-12-20', browsers: 0, robots: 0, loads: 2, noCode: true}]);
  assert.deepEqual([O.own, O.countries], [1, [['GB', 1]]]);
  assert.match(oldHtml(O), /rough/); assert.match(oldHtml(O), /not counted/, 'an unknown is not a zero'); assert.doesNotMatch(oldHtml(O), /real pe/i); assert.equal(oldHtml(null), '');
  // through the page: the date asked for a second way when the first is refused, and a failure keeps the rest
  const now = new Date(SPLIT_DAY + 'T22:00:00Z'), H = basic(KEY), nasty = '<b onclick=x>';
  const go = async (old, at = now) => {
    const asked = [], ce = console.error; console.error = () => {};
    try {
      const r = await visitorsPage(ask('/visitors', {h: H}), {VISITORS_KEY: KEY, VISIT_SALT: 's', ANALYTICS_SQL: {query: async ({query}) => { asked.push(query); return query.includes('bmw_visits') ? old(query) : {data: []}; }}}, null, at);
      return {status: r.status, t: await r.text(), asked};
    } finally { console.error = ce; }
  };
  const a = await go(q => { if (q.includes('toDate(')) throw new Error('no toDate'); return {data: [o('2026-12-24', 'a', 'person', 1, nasty)]}; });
  assert.equal(a.status, 200); assert.match(a.t, /Before 25 Dec 2026/); assert.ok(!a.t.includes(nasty)); assert.deepEqual(a.asked.slice(1), [oldSql('toDate(timestamp)'), oldSql('toStartOfDay(timestamp)')]);
  const b = await go(() => { throw new Error('store asleep'); });
  assert.equal(b.status, 200); assert.match(b.t, /earlier counts did not load: store asleep/); assert.match(b.t, /Day by day/); assert.equal((b.t.match(/class="stack"/g) || []).length, 1, 'no row of zeros for a day before the split began');
  // gone once the store has let go of it
  const c = await go(() => ({data: []}), new Date('2027-04-10T12:00:00Z'));
  assert.equal(c.asked.length, 1); assert.doesNotMatch(c.t, /id="before"/);
});
