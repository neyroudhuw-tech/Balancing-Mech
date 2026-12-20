// Visit counting for the Cloudflare copy, with no cookies and nothing added to the page.
// Each page load (the page itself, not its fonts or proxy calls) writes one data point to Workers Analytics Engine
// (dataset bmw_visits, binding VISITS in wrangler.toml):
//   blobs:   [path, country, visitor, kind]   kind is 'person' or 'bot' (from the user agent)
//   doubles: [1]
// "visitor" is the first 16 hex characters of SHA-256(salt | date | IP address | user agent): the same person on the
// same day gives the same value, so unique visitors a day can be counted, but the address is never stored, and with
// the date in it the same person can't be followed from one day to the next. The salt is the Worker secret
// VISIT_SALT; without it, visits are still counted but unique visitors are not.
// Read the counts with `npm run visits` (scripts/visits.mjs).

import {pages, previewDay, withPreview} from './pages.mjs';
import {payHandle, payOn} from './pay.mjs';

const PAGES = new Set(['/', '/index.html']);
export const isBot = ua => !ua || /bot|crawl|spider|slurp|preview|monitor|uptime|curl|wget|python|headless|httpclient|okhttp|go-http|java\//i.test(ua);
const hex = buf => [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');

export async function visitPoint(req, salt, now = new Date()) {
  const day = now.toISOString().slice(0, 10), ip = req.headers.get('cf-connecting-ip') || '', ua = req.headers.get('user-agent') || '';
  const visitor = salt && ip ? hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${salt}|${day}|${ip}|${ua}`))).slice(0, 16) : '';
  return {blobs: [new URL(req.url).pathname, req.cf?.country || '', visitor, isBot(ua) ? 'bot' : 'person'], doubles: [1], indexes: [visitor || 'anon']};
}

// a page load: GET of the page itself that the browser shows as a document
const isPage = p => PAGES.has(p) || /^\/(day|station|league)(\/|$)/.test(p);
export const isPageLoad = (req, res) => req.method === 'GET' && isPage(new URL(req.url).pathname) && res.status === 200 &&
  (req.headers.get('sec-fetch-dest') === 'document' || /text\/html/.test(req.headers.get('accept') || ''));

// Security headers for everything the Worker serves (the page's own CSP is in a meta tag, which can't forbid framing).
// app/_headers sets the same on the files served without the Worker (fonts).
export const SECURITY = {
  'strict-transport-security': 'max-age=31536000',
  'x-content-type-options': 'nosniff',
  'x-frame-options': 'DENY',
  'content-security-policy': "frame-ancestors 'none'; base-uri 'self'; form-action 'self'; object-src 'none'",
  'referrer-policy': 'strict-origin-when-cross-origin',
  'permissions-policy': 'camera=(), microphone=(), geolocation=(), payment=(), usb=()',
  'cross-origin-opener-policy': 'same-origin'
};
function secured(res) {
  const r = new Response(res.body, res);
  // a page's own, stricter CSP (the daily pages) is kept
  for (const [k, v] of Object.entries(SECURITY)) if (!(k === 'content-security-policy' && r.headers.has(k))) r.headers.set(k, v);
  return r;
}

// The Worker's fetch: the page and its files come from app/ (env.ASSETS), everything else goes to the proxy.
// wrangler.toml runs the Worker first only for the page itself, so fonts and the like never reach this code.
export async function route(req, env, ctx, proxyHandle, opts = {}) {
  const path = new URL(req.url).pathname;
  const ip = req.headers.get('cf-connecting-ip') || '';
  const limit = env.PROXY_RL && ip ? async () => (await env.PROXY_RL.limit({key: ip})).success : null;
  // ConstraintIQ Pro: Stripe Checkout and signed keys (worker/pay.mjs), limited like the proxy
  if (path.startsWith('/pay/')) return secured(await payHandle(req, env, {limit, ...opts}));
  if (env.ASSETS && !path.startsWith('/proxy/')) {
    // the daily pages (worker/pages.mjs), else the page and its files from app/, with the dashboard's link preview
    // set to the day it opens on
    let res = await pages(req, env).catch(e => { console.error('pages:', e); return null; }) || await env.ASSETS.fetch(req);
    if (PAGES.has(path) && req.method === 'GET' && res.status === 200 && /text\/html/.test(res.headers.get('content-type') || '')) {
      // the day's link preview, and whether Pro can be bought here (the page offers it only then; no call needed)
      const x = await previewDay(req, env), pay = payOn(env);
      if (x || pay) { const h = new Headers(res.headers); h.delete('content-length'); h.delete('etag'); let t = await res.text(); if (x) t = withPreview(t, x); if (pay) t = t.replace('<meta name="ciq-pay" content="">', '<meta name="ciq-pay" content="on">'); res = new Response(t, {status: 200, headers: h}); }
    }
    if (env.VISITS && isPageLoad(req, res)) {
      const p = visitPoint(req, env.VISIT_SALT).then(d => env.VISITS.writeDataPoint(d)).catch(e => console.error('visits:', e));
      ctx?.waitUntil ? ctx.waitUntil(p) : await p;
    }
    return secured(res);
  }
  // each address may make PROXY_RL's number of proxy calls a minute (wrangler.toml), so nobody can use the proxy as a
  // free relay that gets the sources to block it; without the binding (npm run web) there is no limit
  return secured(await proxyHandle(req, {origins: env.ALLOWED_ORIGINS, limit}));
}
