// ConstraintIQ Pro in the Worker (worker/pay.mjs): Stripe Checkout and signed keys, against a fake Stripe
import test from 'node:test';
import assert from 'node:assert/strict';
import {payHandle, payOn, signKey, readKey, form, periodEnd, GRACE} from '../worker/pay.mjs';
import {route} from '../worker/visits.mjs';
import {makePair, writePublic} from '../scripts/licence-keys.mjs';

const {pub, priv} = makePair();
const ENV = {STRIPE_SECRET: 'sk_test_x', LICENCE_PRIV: priv, PRICE_MONTH: 'price_m', PRICE_YEAR: 'price_y'};
const NOW = Date.parse('2026-12-20T12:00:00Z'), END = Math.floor(Date.parse('2027-01-20T12:00:00Z') / 1000);
const post = (path, body, h = {}) => new Request('https://constraintiq.uk' + path, {method: 'POST', headers: {'content-type': 'text/plain', origin: 'https://constraintiq.uk', ...h}, body: JSON.stringify(body)});

function fakeStripe(state = {}) {
  const calls = [];
  const f = async (url, init) => {
    const u = new URL(url), body = new URLSearchParams(init.body || '');
    calls.push({method: init.method, path: u.pathname + u.search, body, auth: init.headers.authorization});
    const ok = o => new Response(JSON.stringify(o), {status: 200});
    const sub = {id: 'sub_1', customer: 'cus_1', status: state.status || 'active', items: {data: [{current_period_end: END}]}};
    if (u.pathname === '/v1/checkout/sessions') return ok({url: 'https://checkout.stripe.com/c/pay/cs_test_123'});
    if (u.pathname.startsWith('/v1/checkout/sessions/')) return ok({id: 'cs_test_1234567890', status: state.session || 'complete', subscription: sub});
    if (u.pathname === '/v1/subscriptions/sub_1') return ok(sub);
    if (u.pathname === '/v1/billing_portal/sessions') return ok({url: 'https://billing.stripe.com/p/session/x'});
    return new Response(JSON.stringify({error: {message: 'No such thing'}}), {status: 404});
  };
  return {f, calls};
}
const call = async (req, env = ENV, stripe = fakeStripe()) => { const r = await payHandle(req, env, {fetcher: stripe.f, now: NOW}); return {status: r.status, j: await r.json(), stripe}; };

test('pay: off until every secret is set, and only for the site itself', async () => {
  assert.equal(payOn({}), false); assert.equal(payOn({...ENV, PRICE_YEAR: ''}), false); assert.equal(payOn(ENV), true);
  assert.equal((await call(post('/pay/checkout', {plan: 'month', waive: true}), {})).j.code, 'OFF');
  assert.equal((await call(post('/pay/checkout', {plan: 'month', waive: true}, {origin: 'https://evil.example'}))).status, 403);
  assert.equal((await payHandle(new Request('https://constraintiq.uk/pay/checkout'), ENV)).status, 405);
  const lim = await payHandle(post('/pay/checkout', {plan: 'month', waive: true}), ENV, {limit: async () => false});
  assert.equal(lim.status, 429);
});

test('pay: checkout needs the waiver and a plan, and keeps the waiver with the subscription', async () => {
  assert.equal((await call(post('/pay/checkout', {plan: 'month'}))).j.code, 'WAIVE');
  assert.equal((await call(post('/pay/checkout', {plan: 'week', waive: true}))).status, 400);
  const {j, stripe} = await call(post('/pay/checkout', {plan: 'year', waive: true}));
  assert.match(j.url, /^https:\/\/checkout\.stripe\.com\//);
  const c = stripe.calls[0];
  assert.equal(c.auth, 'Bearer sk_test_x');
  assert.equal(c.body.get('mode'), 'subscription'); assert.equal(c.body.get('line_items[0][price]'), 'price_y');
  assert.equal(c.body.get('subscription_data[metadata][immediate_start_waiver]'), 'yes');
  assert.equal(c.body.get('success_url'), 'https://constraintiq.uk/?p=pro&session={CHECKOUT_SESSION_ID}');
  assert.equal(form({a: {b: 1, c: null}, d: 'x y'}), 'a%5Bb%5D=1&d=x%20y');
});

test('pay: a paid checkout gives a key the page can check; refresh and the portal take it back', async () => {
  const {j} = await call(post('/pay/claim', {session: 'cs_test_1234567890'}));
  const p = await readKey(j.key, pub);
  assert.deepEqual([p.c, p.s, p.e, p.i], ['cus_1', 'sub_1', END * 1000 + GRACE, NOW]);
  assert.equal(await readKey(j.key, makePair().pub), null, 'another key pair does not accept it');
  assert.equal(await readKey(j.key.replace(/^./, c => c === 'e' ? 'f' : 'e'), pub), null, 'an altered key is refused');
  assert.equal((await call(post('/pay/claim', {session: 'cs_test_1234567890'}), ENV, fakeStripe({session: 'open'}))).j.code, 'UNPAID');
  assert.equal((await call(post('/pay/claim', {session: '../x'}))).status, 400);
  const r = await call(post('/pay/refresh', {key: j.key}));
  assert.equal((await readKey(r.j.key, pub)).s, 'sub_1');
  assert.equal((await call(post('/pay/refresh', {key: j.key}), ENV, fakeStripe({status: 'canceled'}))).j.code, 'ENDED');
  assert.equal((await call(post('/pay/refresh', {key: 'x.y'}))).j.code, 'BADKEY');
  const forged = await signKey({v: 1, p: 'pro', c: 'cus_2', s: 'sub_2', e: 9e15, i: 0}, {LICENCE_PRIV: makePair().priv});
  assert.equal((await call(post('/pay/portal', {key: forged}))).j.code, 'BADKEY');
  const pt = await call(post('/pay/portal', {key: j.key}));
  assert.match(pt.j.url, /^https:\/\/billing\.stripe\.com\//);
  assert.equal(pt.stripe.calls[0].body.get('customer'), 'cus_1');
  assert.equal(periodEnd({current_period_end: 5}), 5000);
});

test('pay: the Worker routes /pay/ and tells the page Pro is on sale only when it is', async () => {
  const html = '<!DOCTYPE html><meta name="ciq-pay" content=""><title>x</title>';
  const env = {...ENV, ASSETS: {fetch: async () => new Response(html, {status: 200, headers: {'content-type': 'text/html'}})}};
  const page = () => new Request('https://constraintiq.uk/', {headers: {accept: 'text/html'}});
  const on = await (await route(page(), env, null, null)).text();
  assert.match(on, /<meta name="ciq-pay" content="on">/);
  const off = await (await route(page(), {ASSETS: env.ASSETS}, null, null)).text();
  assert.match(off, /<meta name="ciq-pay" content="">/);
  const r = await route(post('/pay/checkout', {plan: 'month', waive: true}), {}, null, null);
  assert.equal(r.status, 503); assert.equal(r.headers.get('x-frame-options'), 'DENY');
});

test('pay: the key script writes only the public half into the page', () => {
  const html = "a\n/* LICENCE:BEGIN (x) */\nconst LICENCE_PUB='';\n/* LICENCE:END */\nb";
  const out = writePublic(html, pub);
  assert.ok(out.includes(`const LICENCE_PUB='${pub}';`)); assert.ok(!out.includes(priv));
  assert.throws(() => writePublic('nothing', pub));
});
