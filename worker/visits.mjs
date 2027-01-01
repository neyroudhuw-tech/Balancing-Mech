// Visit counting for the Cloudflare copy, with no cookies and nothing added to the page.
// Each page load (the page itself, not its fonts or proxy calls) writes one data point to Workers Analytics Engine
// (dataset bmw_visits, binding VISITS in wrangler.toml):
//   blobs:   [path, country, visitor, kind]   kind is 'person' or 'bot' (from the user agent)
//   doubles: [1]
// "visitor" is the first 16 hex characters of SHA-256(salt | date | IP address | user agent): the same person on the
// same day gives the same value, so unique visitors a day can be counted, but the address is never stored, and with
// the date in it the same person can't be followed from one day to the next. The salt is the Worker secret
// VISIT_SALT; without it, visits are still counted but unique visitors are not.
// Read the counts with `npm run visits` (scripts/visits.mjs). Whether a visitor is a person or a robot, and the pages they
// open, are counted apart, in visitors.mjs.

import {pages, pageHead} from './pages.mjs';
import {WHY} from './why.mjs';
import {withPage, plainKey} from './plain.mjs';
import {ranged} from './films.mjs';
import {usePoint, loadPage, visitPing, visitorsPage} from './visitors.mjs';
import proxy from '../proxy.js';

const PAGES = new Set(['/', '/index.html']);
export const isBot = ua => !ua || /bot|crawl|spider|slurp|preview|monitor|uptime|curl|wget|python|headless|httpclient|okhttp|go-http|java\//i.test(ua);
const hex = buf => [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');

// the daily code for a visitor; '' without the salt or an address
export async function visitorCode(req, salt, day) {
  const ip = req.headers.get('cf-connecting-ip') || '', ua = req.headers.get('user-agent') || '';
  return salt && ip ? hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${salt}|${day}|${ip}|${ua}`))).slice(0, 16) : '';
}
export async function visitPoint(req, salt, now = new Date()) {
  const ua = req.headers.get('user-agent') || '', visitor = await visitorCode(req, salt, now.toISOString().slice(0, 10));
  return {blobs: [new URL(req.url).pathname, req.cf?.country || '', visitor, isBot(ua) ? 'bot' : 'person'], doubles: [1], indexes: [visitor || 'anon']};
}

// a page load: GET of the page itself that the browser shows as a document (304: it showed the copy it already had)
const isPage = p => PAGES.has(p) || /^\/(day|month|station|league)(\/|$)/.test(p) || p.replace(/\/$/, '') === WHY || !!plainKey(p);
export const isPageLoad = (req, res) => req.method === 'GET' && isPage(new URL(req.url).pathname) && (res.status === 200 || res.status === 304) &&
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

// The https address for a request that came over plain http, else null. Only for requests that came through Cloudflare
// (cf-ray): `wrangler dev` also shows the Worker http://constraintiq.uk, and would otherwise send you to the live site.
export function toHttps(req) {
  const u = new URL(req.url);
  if (u.protocol !== 'http:' || !req.headers.get('cf-ray')) return null;
  u.protocol = 'https:';
  return u.href;
}

// The dashboard, sent again only when it has changed: a browser that already has this version is told so (304) and
// keeps its copy. The version is the file's tag, and also the time of the deploy (CF_VERSION in wrangler.toml), because
// Cloudflare removes the tag from a page it adds its bot script to. The time is matched exactly, not as "or later", so
// going back to an earlier deploy is a change too. Robots always get the whole page: its title, preview and plain copy
// are set to the page the link opens on (withPage), which this version leaves out.
const weak = t => (t || '').trim().replace(/^W\//, '');
async function dashboard(req, env) {
  const ask = new Request(req);
  ask.headers.delete('if-none-match'); ask.headers.delete('if-modified-since');
  const res = await env.ASSETS.fetch(ask);
  if (res.status !== 200 || !/text\/html/.test(res.headers.get('content-type') || '')) return res;
  const h = new Headers(res.headers), tag = weak(h.get('etag')), at = Date.parse(env.CF_VERSION?.timestamp);
  h.delete('content-length');
  if (tag) h.set('etag', 'W/' + tag);
  if (at > 0) h.set('last-modified', new Date(at).toUTCString());
  const tags = req.headers.get('if-none-match'), since = req.headers.get('if-modified-since');
  const same = tags ? !!tag && tags.split(',').some(t => weak(t) === tag) : !!since && since === h.get('last-modified');
  if (same && !isBot(req.headers.get('user-agent'))) {
    await res.body?.cancel();
    return new Response(null, {status: 304, headers: h});
  }
  const x = await pageHead(req, env).catch(e => { console.error('page head:', e); return null; });
  return new Response(x ? withPage(await res.text(), x) : res.body, {status: 200, headers: h});
}

// The Worker's fetch: the page and its files come from app/ (env.ASSETS), everything else goes to the proxy.
// wrangler.toml runs the Worker first only for the page itself and the films, so fonts and the like never reach this code.
export async function route(req, env, ctx, proxyHandle) {
  const path = new URL(req.url).pathname;
  // nothing is served over plain http, where someone on the same network could change the page on its way (a key can
  // be typed into it). 308 keeps the method, the path and the query, so links into a view still open it.
  const https = toHttps(req);
  if (https) return secured(new Response(null, {status: 308, headers: {location: https, 'cache-control': 'max-age=3600'}}));
  // each address has PROXY_RL's number of tries a minute at each of these; without the binding there is no limit
  const who = proxy.visitor(req.headers.get('cf-connecting-ip') || '');
  const limitFor = what => env.PROXY_RL && who ? async () => (await env.PROXY_RL.limit({key: what + who})).success : null;
  // people or robots (worker/visitors.mjs): the page's own count, and the owner's private page
  if (path === '/visit') return secured(await visitPing(req, env, limitFor('visit:')));
  if (path === '/visitors') return secured(await visitorsPage(req, env, limitFor('visitors:')));
  // the films, in the parts a browser asks for (worker/films.mjs)
  if (env.ASSETS && path.startsWith('/films/')) return secured(await ranged(req, await env.ASSETS.fetch(req)));
  if (env.ASSETS && !path.startsWith('/proxy/')) {
    // the plain pages (worker/pages.mjs), else the site's file and the rest of app/, its title, link preview and plain
    // copy set to the page the link opens on
    const res = await pages(req, env).catch(e => { console.error('pages:', e); return null; }) ||
      await (PAGES.has(path) && req.method === 'GET' ? dashboard(req, env) : env.ASSETS.fetch(req));
    if ((env.VISITS || env.USE) && isPageLoad(req, res)) {
      const p = Promise.all([
        env.VISITS && visitPoint(req, env.VISIT_SALT).then(d => env.VISITS.writeDataPoint(d)).catch(e => console.error('visits:', e)),
        env.USE && usePoint(req, env.VISIT_SALT, 'load', loadPage(path)).then(d => env.USE.writeDataPoint(d)).catch(e => console.error('visitors:', e))
      ]);
      ctx?.waitUntil ? ctx.waitUntil(p) : await p;
    }
    return secured(res);
  }
  // each address may make PROXY_RL's number of proxy calls a minute (wrangler.toml), so nobody can use the proxy as a
  // free relay that gets the sources to block it; without the binding (npm run web) there is no limit
  const limit = limitFor('');
  // pages on localhost may use the proxy only when it runs there too: `wrangler dev` has no cf-ray, the live site does
  return secured(await proxyHandle(req, {origins: env.ALLOWED_ORIGINS, limit, who, local: !req.headers.get('cf-ray')}));
}
