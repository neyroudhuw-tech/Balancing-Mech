// ConstraintIQ Pro: Stripe Checkout and signed keys, with no database and nothing about the customer kept here.
//
//   POST /pay/checkout  {plan: 'month'|'year', waive: true}   → {url}   a Stripe Checkout page for the subscription
//   POST /pay/claim     {session: 'cs_…'}                      → {key}   after Checkout: a key for the paid session
//   POST /pay/refresh   {key}                                  → {key}   a new key while the subscription is active
//   POST /pay/portal    {key}                                  → {url}   Stripe's own page to manage or cancel it
//
// A key is base64url(JSON payload) + '.' + base64url(Ed25519 signature). The payload is
//   {v: 1, p: 'pro', c: Stripe customer id, s: Stripe subscription id, e: expiry (ms), i: issued (ms)}
// and expires a few days after the subscription's current period ends (GRACE), so a renewal shows up at the next
// refresh. The page checks the signature itself with the public key it carries (LICENCE_PUB), so a free visitor's
// page makes no call here, and a Pro page calls only to refresh a key near its expiry.
//
// Secrets (npx wrangler secret put …, never in the repo): STRIPE_SECRET (sk_test_… or sk_live_…), LICENCE_PRIV
// (the Ed25519 private key as base64 PKCS#8, from scripts/licence-keys.mjs). Variables: PRICE_MONTH and PRICE_YEAR
// (Stripe price ids). Without all four, every route answers 503 and the page doesn't offer Pro (payOn).

export const GRACE = 3 * 864e5;
const STRIPE = 'https://api.stripe.com/v1';
const b64u = buf => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64u = s => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - s.length % 4) % 4)), c => c.charCodeAt(0));
const unb64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));

export const payOn = env => !!(env?.STRIPE_SECRET && env?.LICENCE_PRIV && env?.PRICE_MONTH && env?.PRICE_YEAR);

let privCache = null;
async function privKey(env) {
  if (privCache?.src !== env.LICENCE_PRIV) privCache = {src: env.LICENCE_PRIV, key: await crypto.subtle.importKey('pkcs8', unb64(env.LICENCE_PRIV), {name: 'Ed25519'}, false, ['sign'])};
  return privCache.key;
}
export async function signKey(payload, env) {
  const body = b64u(new TextEncoder().encode(JSON.stringify(payload)));
  return body + '.' + b64u(await crypto.subtle.sign({name: 'Ed25519'}, await privKey(env), new TextEncoder().encode(body)));
}
// checks a key against a public key (base64 SPKI); the payload if it is genuine, else null (expiry is the caller's)
export async function readKey(key, pubB64) {
  try {
    const [body, sig] = String(key || '').trim().split('.');
    if (!body || !sig || !pubB64) return null;
    const pub = await crypto.subtle.importKey('spki', unb64(pubB64), {name: 'Ed25519'}, false, ['verify']);
    if (!await crypto.subtle.verify({name: 'Ed25519'}, pub, unb64u(sig), new TextEncoder().encode(body))) return null;
    const p = JSON.parse(new TextDecoder().decode(unb64u(body)));
    return p && p.v === 1 && p.p === 'pro' ? p : null;
  } catch (e) { return null; }
}
// the public half of LICENCE_PRIV (base64 SPKI), worked out once
let pubCache = null;
async function pubOf(env) {
  if (pubCache?.src === env.LICENCE_PRIV) return pubCache.pub;
  const jwk = await crypto.subtle.exportKey('jwk', await crypto.subtle.importKey('pkcs8', unb64(env.LICENCE_PRIV), {name: 'Ed25519'}, true, ['sign']));
  const pub = await crypto.subtle.importKey('jwk', {kty: 'OKP', crv: 'Ed25519', x: jwk.x}, {name: 'Ed25519'}, true, ['verify']);
  pubCache = {src: env.LICENCE_PRIV, pub: btoa(String.fromCharCode(...new Uint8Array(await crypto.subtle.exportKey('spki', pub))))};
  return pubCache.pub;
}

// Stripe's API: form-encoded requests, JSON answers
export function form(obj, pre = '') {
  const out = [];
  for (const [k, v] of Object.entries(obj)) {
    const key = pre ? `${pre}[${k}]` : k;
    if (v == null) continue;
    if (typeof v === 'object') out.push(form(v, key)); else out.push(encodeURIComponent(key) + '=' + encodeURIComponent(v));
  }
  return out.filter(Boolean).join('&');
}
async function stripe(env, fetcher, method, path, body) {
  const r = await fetcher(STRIPE + path, {method, headers: {authorization: 'Bearer ' + env.STRIPE_SECRET, 'content-type': 'application/x-www-form-urlencoded'}, body: body ? form(body) : undefined});
  const j = await r.json().catch(() => ({}));
  if (!r.ok) { const e = new Error(j?.error?.message || `Stripe answered ${r.status}`); e.status = r.status >= 500 ? 502 : 400; throw e; }
  return j;
}
// when the paid-for period ends (newer Stripe API versions keep it on the subscription's item)
export const periodEnd = sub => (sub?.items?.data?.[0]?.current_period_end ?? sub?.current_period_end ?? 0) * 1000;
const LIVE = new Set(['active', 'trialing', 'past_due']);
const keyFor = (sub, env, now) => signKey({v: 1, p: 'pro', c: typeof sub.customer === 'string' ? sub.customer : sub.customer?.id, s: sub.id, e: periodEnd(sub) + GRACE, i: now}, env);

const json = (o, status = 200) => new Response(JSON.stringify(o), {status, headers: {'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store'}});

export async function payHandle(req, env, {fetcher = fetch, now = Date.now(), limit = null} = {}) {
  const u = new URL(req.url), path = u.pathname;
  if (req.method !== 'POST') return json({error: 'Use POST.'}, 405);
  if (!payOn(env)) return json({error: 'Pro is not open yet.', code: 'OFF'}, 503);
  // same-site only: the page itself calls these
  const origin = req.headers.get('origin');
  if (origin && origin !== u.origin) return json({error: 'Not allowed from another site.'}, 403);
  if (limit && !await limit()) return json({error: 'Too many requests: wait a minute and try again.', code: 'RATE'}, 429);
  let q;
  try { q = JSON.parse(await req.text() || '{}'); } catch (e) { return json({error: 'Not JSON.'}, 400); }
  try {
    if (path === '/pay/checkout') {
      const price = q.plan === 'year' ? env.PRICE_YEAR : q.plan === 'month' ? env.PRICE_MONTH : null;
      if (!price) return json({error: 'Choose monthly or yearly.'}, 400);
      if (q.waive !== true) return json({error: 'Please tick the box to start Pro straight away.', code: 'WAIVE'}, 400);
      const s = await stripe(env, fetcher, 'POST', '/checkout/sessions', {
        mode: 'subscription', 'line_items[0][price]': price, 'line_items[0][quantity]': 1, allow_promotion_codes: 'true',
        success_url: `${u.origin}/?p=pro&session={CHECKOUT_SESSION_ID}`, cancel_url: `${u.origin}/?p=pro`,
        // the buyer's request to start at once, and that they lose the 14-day cancellation right once it starts
        // (Consumer Contracts Regulations 2013, reg. 37), kept with the subscription in Stripe
        subscription_data: {metadata: {immediate_start_waiver: 'yes', waiver_at: new Date(now).toISOString(), terms: `${u.origin}/?p=about#terms`}}
      });
      return json({url: s.url});
    }
    if (path === '/pay/claim') {
      if (!/^cs_[A-Za-z0-9_]{10,200}$/.test(q.session || '')) return json({error: 'Not a checkout session.'}, 400);
      const s = await stripe(env, fetcher, 'GET', `/checkout/sessions/${q.session}?expand[]=subscription`);
      const sub = s.subscription;
      if (s.status !== 'complete' || !sub || typeof sub !== 'object' || !LIVE.has(sub.status)) return json({error: 'That checkout has not been paid.', code: 'UNPAID'}, 402);
      return json({key: await keyFor(sub, env, now)});
    }
    if (path === '/pay/refresh' || path === '/pay/portal') {
      const p = await readKey(q.key, await pubOf(env));
      if (!p) return json({error: 'That key is not valid.', code: 'BADKEY'}, 400);
      if (path === '/pay/portal') {
        const s = await stripe(env, fetcher, 'POST', '/billing_portal/sessions', {customer: p.c, return_url: `${u.origin}/?p=pro`});
        return json({url: s.url});
      }
      const sub = await stripe(env, fetcher, 'GET', `/subscriptions/${encodeURIComponent(p.s)}`);
      if (!LIVE.has(sub.status)) return json({error: 'The subscription has ended.', code: 'ENDED'}, 402);
      return json({key: await keyFor(sub, env, now)});
    }
    return json({error: 'Not found.'}, 404);
  } catch (e) {
    console.error('pay:', e.message);
    return json({error: e.status === 400 ? e.message : 'Stripe could not be reached: try again in a minute.'}, e.status || 502);
  }
}
