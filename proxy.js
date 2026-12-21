// The BM Winners proxy, for the browser copy of the page.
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
const lim = {entsoe: europe.limiter(300, 6), open: europe.limiter(120, 4), keyed: europe.limiter(25, 1)};
// Pages allowed to use the proxy: the GitHub Pages copy and anything on this computer. Others can be added
// with a comma-separated list (ALLOWED_ORIGINS in the Worker, BMW_ORIGINS for npm run web).
const DEFAULT_ORIGINS = ['https://neyroudhuw-tech.github.io'];
const LOCAL = /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/;

function allowed(origin, extra, self) {
  if (!origin || origin === self) return true;  // same-origin requests from npm run web, and tools such as curl
  const list = DEFAULT_ORIGINS.concat(String(extra || '').split(',').map(s => s.trim()).filter(Boolean));
  return LOCAL.test(origin) || list.includes(origin);
}

// limit: an optional async () => boolean, false when this caller has made too many calls (the Worker's per-address limit)
async function handle(req, {origins, fetch = globalThis.fetch, limit = null} = {}) {
  const origin = req.headers.get('origin') || '', self = new URL(req.url).origin;
  const cors = origin && allowed(origin, origins, self) ? {'access-control-allow-origin': origin, vary: 'origin', 'access-control-allow-methods': 'GET, POST, OPTIONS', 'access-control-allow-headers': 'content-type', 'access-control-max-age': '86400'} : {};
  const out = (o, status = 200) => new Response(JSON.stringify(o), {status, headers: {'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...cors}});
  if (!allowed(origin, origins, self)) return out({error: 'This page is not allowed to use this proxy.'}, 403);
  if (req.method === 'OPTIONS') return new Response(null, {status: 204, headers: cors});
  const route = new URL(req.url).pathname.replace(/\/+$/, '').split('/').pop();
  if (route === 'ping') return out({ok: true, v: V});
  if (req.method !== 'POST') return out({error: 'Use POST'}, 405);
  if (limit && !(await limit())) return out({error: 'Too many requests from this address: wait a minute and try again.', code: 'RATE'}, 429);
  let b;
  try { b = JSON.parse(await req.text()); } catch (e) { return out({error: 'The request was not JSON'}, 400); }
  try {
    if (route === 'entsoe') {
      const tok = String(b.token || '').trim();
      if (tok && !/^[A-Za-z0-9-]{20,64}$/.test(tok)) return out({error: 'That does not look like an ENTSO-E security token.', code: 'BADKEY'});
      return out(await europe.query(b.params, tok, {fetch, limit: lim.entsoe}));
    }
    if (route === 'open') return out(await europe.openJson(b.src, b.path, b.q, {fetch, limit: lim.open}));
    if (route === 'keyed') {
      const k = b.key && typeof b.key === 'object' ? b.key : null, src = b.src;
      const keys = {get: s => s === src && k && europe.KEYED[s]?.fields.every(f => typeof k[f] === 'string' && k[f]) ? k : null};
      return out(await europe.keyedFetcher(keys, {fetch, limit: lim.keyed})(src, b.path, b.q || {}));
    }
    return out({error: 'Unknown route'}, 404);
  } catch (e) {
    return out({error: europe.redact(String(e.message || e)).slice(0, 400), code: e.code || ''});
  }
}

module.exports = {handle, allowed, V};
