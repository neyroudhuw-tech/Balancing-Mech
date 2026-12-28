// The ConstraintIQ proxy, for the browser copy of the page.
// ENTSO-E, Energinet, Nord Pool and the keyed national sources send no CORS headers, so a web page can't call them.
// The desktop app calls them from its main process (europe.js). In a browser, the page calls this proxy instead,
// which runs the same allow-listed requests through europe.js. It stores nothing: the page sends the ENTSO-E token
// or a source's key with each request, and the proxy passes it only to that source.
// It runs two ways: `npm run web` (scripts/serve.mjs, on this computer) or as a Cloudflare Worker (worker/index.js,
// wrangler.toml), which also serves the page. Pages on its own address are always allowed.
// Routes (POST, body JSON sent as text/plain so the browser needs no preflight):
//   /proxy/ping                                      -> {ok: true, v}
//   /proxy/entsoe  {params, token}                   -> {texts} | {error, code}
//   /proxy/open    {src, path, q}                    -> {json}  | {error}
//   /proxy/keyed   {src, path, q, key: {field: …}}   -> {json} or {text} | {error, code}
const europe = require('./europe.js');

const V = 1;
const MAX_BODY = 32768;  // a request is a few parameters and a key

// At most `per` requests a minute and `conc` at a time, in turn. Each request waits on its own timer and makes its own
// call: a Worker drops a request's timers and calls when its visitor leaves, so one request must never run another's
// (europe.limiter does, which is fine in the desktop app). For the same reason a place held by a request that vanished
// is given up after LEASE, and one in the queue after STALE.
const LEASE = 90000, STALE = 5000;
function gate(per, conc, queue = 150) {
  const starts = [], busy = new Map(), line = new Map(); let n = 0;
  const tidy = () => {
    const now = Date.now();
    while (starts.length && now - starts[0] > 60000) starts.shift();
    for (const [k, t] of busy) if (now - t > LEASE) busy.delete(k);
    for (const [k, t] of line) if (now - t > STALE) line.delete(k);
  };
  return async fn => {
    tidy();
    if (line.size >= queue) throw Object.assign(new Error('Too many requests are waiting: try again in a minute.'), {code: 'RATE'});
    const id = ++n;
    for (let wait = 25; ; wait = Math.min(250, wait * 1.5)) {
      line.set(id, Date.now()); tidy();
      const free = Math.min(conc - busy.size, per - starts.length);
      if ([...line.keys()].indexOf(id) < free) break;
      await new Promise(f => setTimeout(f, wait));
    }
    line.delete(id); starts.push(Date.now()); busy.set(id, Date.now());
    try { return await fn(); } finally { busy.delete(id); }
  };
}

// Each visitor has their own share, so one can't use up everyone's. ENTSO-E and the keyed sources limit each key, so a
// share is enough; the open sources see only this proxy, so they have an overall limit as well.
const all = {open: gate(120, 6, 600)}, shares = new Map();
function share(who, kind) {
  const now = Date.now();
  if (shares.size > 500) for (const [k, s] of shares) if (now - s.at > 120000) shares.delete(k);
  let s = shares.get(who);
  if (!s) shares.set(who, s = {entsoe: gate(300, 6), open: gate(40, 2), keyed: gate(25, 1)});
  s.at = now;
  return kind === 'open' ? fn => s.open(() => all.open(fn)) : s[kind];
}
// One visitor: an IPv4 address, or the first half of an IPv6 one (a home or a phone has the whole second half to itself).
function visitor(ip) {
  if (!ip.includes(':')) return ip;
  const [a, b] = ip.toLowerCase().split('::'), head = a ? a.split(':') : [], tail = b ? b.split(':') : [];
  const full = b === undefined ? head : [...head, ...Array(Math.max(0, 8 - head.length - tail.length)).fill('0'), ...tail];
  return full.slice(0, 4).map(x => x.replace(/^0+(?=.)/, '')).join(':') + '::/64';
}

// Pages allowed to use the proxy besides its own address: a comma-separated list (ALLOWED_ORIGINS in the Worker,
// BMW_ORIGINS for npm run web), and pages on this computer when the proxy itself runs on it.
const LOCAL = /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/;

function allowed(origin, extra, self, local) {
  if (!origin || origin === self) return true;  // same-origin requests from npm run web, and tools such as curl
  return (!!local && LOCAL.test(origin)) || String(extra || '').split(',').map(s => s.trim()).filter(Boolean).includes(origin);
}

// The body as text, or null once it is over MAX_BODY (read no further).
async function bodyText(req) {
  if (+req.headers.get('content-length') > MAX_BODY) return null;
  if (!req.body) return '';
  const parts = []; let n = 0;
  for (const r = req.body.getReader(); ;) {
    const {done, value} = await r.read();
    if (done) return Buffer.concat(parts).toString('utf8');
    if ((n += value.length) > MAX_BODY) { r.cancel().catch(() => {}); return null; }
    parts.push(value);
  }
}

// limit: an optional async () => boolean, false when this caller has made too many calls (the Worker's per-address limit)
// who: the visitor (visitor(ip)), for their share. local: the proxy runs on this computer, so pages on it may use it
async function handle(req, {origins, fetch = globalThis.fetch, limit = null, who = '', local} = {}) {
  const origin = req.headers.get('origin') || '', self = new URL(req.url).origin, here = local ?? LOCAL.test(self);
  const cors = origin && allowed(origin, origins, self, here) ? {'access-control-allow-origin': origin, vary: 'origin', 'access-control-allow-methods': 'GET, POST, OPTIONS', 'access-control-allow-headers': 'content-type', 'access-control-max-age': '86400'} : {};
  const out = (o, status = 200) => new Response(JSON.stringify(o), {status, headers: {'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...cors}});
  if (!allowed(origin, origins, self, here)) return out({error: 'This page is not allowed to use this proxy.'}, 403);
  if (req.method === 'OPTIONS') return new Response(null, {status: 204, headers: cors});
  const route = new URL(req.url).pathname.replace(/\/+$/, '').split('/').pop();
  if (route === 'ping') return out({ok: true, v: V});
  if (req.method !== 'POST') return out({error: 'Use POST'}, 405);
  if (limit && !(await limit())) return out({error: 'Too many requests from this address: wait a minute and try again.', code: 'RATE'}, 429);
  let b;
  try {
    const t = await bodyText(req);
    if (t === null) return out({error: 'The request is too large.'}, 413);
    b = JSON.parse(t);
  } catch (e) { return out({error: 'The request was not JSON'}, 400); }
  if (!b || typeof b !== 'object') return out({error: 'The request was not JSON'}, 400);
  try {
    if (route === 'entsoe') {
      const tok = String(b.token || '').trim();
      if (tok && !/^[A-Za-z0-9-]{20,64}$/.test(tok)) return out({error: 'That does not look like an ENTSO-E security token.', code: 'BADKEY'});
      return out(await europe.query(b.params, tok, {fetch, limit: share(who, 'entsoe')}));
    }
    if (route === 'open') return out(await europe.openJson(b.src, b.path, b.q, {fetch, limit: share(who, 'open')}));
    if (route === 'keyed') {
      const k = b.key && typeof b.key === 'object' ? b.key : null, src = b.src;
      const keys = {get: s => s === src && k && europe.own(europe.KEYED, s)?.fields.every(f => typeof k[f] === 'string' && k[f]) ? k : null};
      return out(await europe.keyedFetcher(keys, {fetch, limit: share(who, 'keyed')})(src, b.path, b.q || {}));
    }
    return out({error: 'Unknown route'}, 404);
  } catch (e) {
    return out({error: europe.redact(String(e.message || e)).slice(0, 400), code: e.code || ''});
  }
}

module.exports = {handle, allowed, visitor, gate, V};
