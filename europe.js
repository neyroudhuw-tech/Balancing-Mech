// ENTSO-E Transparency Platform, called from the main process.
// The platform needs a personal security token and sends no CORS headers, so the page can't call it itself.
// The page asks for a query by its parameters (bmw.europe.query); this module checks them against a short list,
// adds the token, keeps under the platform's rate limit and unpacks the ZIP files some document types come in.
// It has no Electron imports, so the tests can load it directly.
const zlib = require('zlib');

const BASE = 'https://web-api.tp.entsoe.eu/api';
// Document types the app uses: A44 day-ahead prices, A65 load, A73 generation per unit, A75 generation per type,
// A11 physical flows, A85 imbalance prices, A86 imbalance volumes, A80 generation unit unavailability
const DOCS = new Set(['A44', 'A65', 'A73', 'A75', 'A11', 'A85', 'A86', 'A80']);
const KEYS = new Set(['documentType', 'processType', 'businessType', 'in_Domain', 'out_Domain', 'outBiddingZone_Domain', 'biddingZone_Domain',
  'controlArea_Domain', 'periodStart', 'periodEnd', 'contract_MarketAgreement.type', 'docStatus']);

function checkParams(p) {
  if (!p || typeof p !== 'object') throw new Error('No query given');
  const out = new URLSearchParams();
  for (const [k, v] of Object.entries(p)) {
    if (!KEYS.has(k)) throw new Error(`Parameter ${k} is not allowed`);
    if (!/^[A-Za-z0-9-]{1,20}$/.test(String(v))) throw new Error(`Bad value for ${k}`);
    out.set(k, String(v));
  }
  if (!DOCS.has(p.documentType)) throw new Error(`Document type ${p.documentType} is not allowed`);
  if (!/^\d{12}$/.test(p.periodStart || '') || !/^\d{12}$/.test(p.periodEnd || '')) throw new Error('periodStart and periodEnd must be yyyyMMddHHmm');
  return out;
}

// A lookup that only finds what a table lists itself, never what every object inherits ("constructor").
const own = (table, k) => typeof k === 'string' && Object.hasOwn(table, k) ? table[k] : undefined;

// fetch for a request that carries a key or runs in the proxy: a redirect is followed only within the same https
// address, so neither a key nor the proxy can be sent on to another host. ('error' is not offered by Workers.)
async function stay(fetch, url, init) {
  for (let hop = 0; hop < 4; hop++) {
    const r = await fetch(url, {...init, redirect: 'manual'});
    if (![301, 302, 303, 307, 308].includes(r.status) && r.type !== 'opaqueredirect') return r;
    const to = r.headers?.get('location');
    if (!to || new URL(to, url).origin !== new URL(url).origin) break;
    url = new URL(to, url).href;
  }
  throw Object.assign(new Error(`${new URL(url).host} sent the request on to another address, so it was stopped`), {final: true, code: 'REDIRECT'});
}

// Reads the files in a ZIP archive (stored or deflated), from its central directory. max: bytes unpacked in all.
function unzip(buf, max = 80e6) {
  let e = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--) if (buf.readUInt32LE(i) === 0x06054b50) { e = i; break; }
  if (e < 0) throw new Error('Not a ZIP file');
  const count = buf.readUInt16LE(e + 10);
  let p = buf.readUInt32LE(e + 16);
  const files = []; let left = max;
  const inflate = raw => { try { return zlib.inflateRawSync(raw, {maxOutputLength: Math.max(1, left)}); } catch (e) { throw e.code === 'ERR_BUFFER_TOO_LARGE' ? new Error('ZIP file too large') : e; } };
  for (let n = 0; n < count; n++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) throw new Error('Damaged ZIP file');
    const method = buf.readUInt16LE(p + 10), size = buf.readUInt32LE(p + 20), nameLen = buf.readUInt16LE(p + 28),
      extra = buf.readUInt16LE(p + 30), comment = buf.readUInt16LE(p + 32), local = buf.readUInt32LE(p + 42);
    const name = buf.toString('utf8', p + 46, p + 46 + nameLen);
    const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28), raw = buf.subarray(start, start + size);
    if (!name.endsWith('/')) {
      const data = method === 8 ? inflate(raw) : method === 0 ? raw : (() => { throw new Error(`ZIP method ${method} not supported`); })();
      if ((left -= data.length) < 0) throw new Error('ZIP file too large');
      files.push({name, data});
    }
    p += 46 + nameLen + extra + comment;
  }
  return files;
}

// At most `per` requests a minute and `conc` at a time. ENTSO-E allows 400 a minute per token and blocks
// the token for 10 minutes beyond that, so this stays well under.
function limiter(per = 300, conc = 6) {
  const times = [], queue = []; let running = 0;
  const pump = () => {
    while (queue.length && running < conc) {
      const now = Date.now();
      while (times.length && now - times[0] > 60000) times.shift();
      if (times.length >= per) { setTimeout(pump, 60000 - (now - times[0]) + 5); return; }
      times.push(now); running++;
      const {fn, ok, ko} = queue.shift();
      fn().then(ok, ko).finally(() => { running--; pump(); });
    }
  };
  return fn => new Promise((ok, ko) => { queue.push({fn, ok, ko}); pump(); });
}

// Returns {texts: [xml, …]}: one for a plain answer, one per file for a ZIP. "No matching data" comes back as no texts.
async function query(params, token, {fetch = globalThis.fetch, timeout = 60000, limit} = {}) {
  if (!token) { const e = new Error('No ENTSO-E security token is set'); e.code = 'NOKEY'; throw e; }
  const qs = checkParams(params);
  const run = async () => {
    let last;
    for (let a = 0; a < 3; a++) {
      const ac = new AbortController(), timer = setTimeout(() => ac.abort(), timeout);
      try {
        const r = await stay(fetch, `${BASE}?securityToken=${encodeURIComponent(token)}&${qs}`, {signal: ac.signal});
        const buf = Buffer.from(await r.arrayBuffer());
        const isZip = buf.length > 4 && buf.readUInt32LE(0) === 0x04034b50;
        const texts = isZip ? unzip(buf).map(f => f.data.toString('utf8')) : [buf.toString('utf8')];
        const ack = !isZip && /Acknowledgement_MarketDocument/.test(texts[0]) ? texts[0] : '';
        const reason = ack && ((ack.match(/<text>([^<]*)<\/text>/) || [])[1] || '').trim();
        if (ack && /No matching data found/i.test(reason)) return {texts: []};
        if (r.status === 401) { const e = new Error('ENTSO-E did not accept the security token (HTTP 401). Check it on the Europe page.'); e.code = 'BADKEY'; throw e; }
        if (r.status === 429 || r.status >= 500) { last = new Error(`HTTP ${r.status} from ENTSO-E`); await new Promise(f => setTimeout(f, 1500 * (a + 1))); continue; }
        if (!r.ok || ack) throw new Error(`ENTSO-E: ${reason || 'HTTP ' + r.status}`.slice(0, 300));
        return {texts};
      } catch (e) {
        last = ac.signal.aborted ? new Error(`ENTSO-E did not respond within ${timeout / 1000}s`) : e;
        if (e.code || /^ENTSO-E: /.test(e.message)) throw e;
      } finally { clearTimeout(timer); }
    }
    throw last;
  };
  return limit ? limit(run) : run();
}

// The token is kept in the settings folder, encrypted with Windows' own protection (safeStorage) where available.
function tokenStore(fs, file, safe) {
  const enc = () => !!safe?.isEncryptionAvailable?.();
  return {
    get() {
      try {
        const o = JSON.parse(fs.readFileSync(file, 'utf8'));
        if (o.enc) return enc() ? safe.decryptString(Buffer.from(o.enc, 'base64')) : '';
        return o.plain || '';
      } catch (e) { if (e.code !== 'ENOENT') throw e; return ''; }
    },
    set(tok) {
      tok = String(tok || '').trim();
      if (!tok) { try { fs.unlinkSync(file); } catch (e) { if (e.code !== 'ENOENT') throw e; } return; }
      if (!/^[A-Za-z0-9-]{20,64}$/.test(tok)) throw new Error('That does not look like an ENTSO-E security token (letters, numbers and dashes).');
      const o = enc() ? {enc: safe.encryptString(tok).toString('base64')} : {plain: tok};
      fs.writeFileSync(file + '.tmp', JSON.stringify(o)); fs.renameSync(file + '.tmp', file);
    },
    encrypted: enc
  };
}

// Open sources with no key that send no CORS headers, so the main process fetches them for the page.
// Only these hosts, paths and parameters are allowed.
const OPEN = {
  energinet: {base: 'https://api.energidataservice.dk/dataset/', paths: ['PowerSystemRightNow', 'ImbalancePrice'], keys: ['start', 'end', 'filter', 'sort', 'limit', 'offset']},
  umm: {base: 'https://ummapi.nordpoolgroup.com/', paths: ['messages'], keys: ['MessageTypes', 'Areas', 'EventStartDate', 'EventStopDate', 'Status', 'Limit', 'Skip', 'IncludeOutdated']}
};
function openUrl(src, path, q = {}) {
  const o = own(OPEN, src);
  if (!o) throw new Error(`Source ${src} is not allowed`);
  if (!o.paths.includes(path)) throw new Error(`Path ${path} is not allowed for ${src}`);
  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(q || {})) {
    if (!o.keys.includes(k)) throw new Error(`Parameter ${k} is not allowed for ${src}`);
    for (const x of Array.isArray(v) ? v : [v]) {
      if (/[\r\n]/.test(String(x)) || String(x).length > 300) throw new Error(`Bad value for ${k}`);
      qs.append(k, String(x));
    }
  }
  return o.base + path + (qs.toString() ? '?' + qs : '');
}
async function openJson(src, path, q, {fetch = globalThis.fetch, timeout = 60000, limit} = {}) {
  const url = openUrl(src, path, q);
  const run = async () => {
    let last;
    for (let a = 0; a < 3; a++) {
      const ac = new AbortController(), timer = setTimeout(() => ac.abort(), timeout);
      try {
        const r = await stay(fetch, url, {signal: ac.signal, headers: {accept: 'application/json'}});
        if (r.status === 429 || r.status >= 500) { last = new Error(`HTTP ${r.status} from ${src}`); await new Promise(f => setTimeout(f, 1000 * (a + 1))); continue; }
        if (!r.ok) throw Object.assign(new Error(`HTTP ${r.status} from ${src}`), {final: true});
        return {json: await r.json()};
      } catch (e) {
        last = ac.signal.aborted ? new Error(`${src} did not respond within ${timeout / 1000}s`) : e;
        if (e.final) throw e;
      } finally { clearTimeout(timer); }
    }
    throw last;
  };
  return limit ? limit(run) : run();
}

// Sources that need the user's own free key or login (phase 3). Each key is kept in <userData>\keys.json,
// encrypted with safeStorage where available, and only ever sent to its own source.
//   fingrid: Fingrid Open Data (Finland), header x-api-key, JSON
//   tennet:  TenneT (Netherlands) publications API, header apikey, CSV
//   ntp:     Netztransparenz.de (the four German TSOs), OAuth2 client credentials, semicolon CSV
const STAMP = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d$/;
const KEYED = {
  fingrid: {fields: ['key'], base: 'https://data.fingrid.fi/api/', paths: ['data'], keys: ['datasets', 'startTime', 'endTime', 'pageSize', 'sortBy', 'sortOrder'], as: 'json'},
  tennet: {fields: ['key'], base: 'https://api.tennet.eu/publications/v1/', paths: ['settlement-prices', 'balance-delta-high-res', 'balance-delta-high-res/latest', 'settled-imbalance-volumes', 'frequency-restoration-reserve-activations'], keys: ['date_from', 'date_to'], as: 'text'},
  // paths take /{from}/{to} in UTC (yyyy-MM-ddTHH:mm:ss), given as q.from and q.to
  ntp: {fields: ['id', 'secret'], base: 'https://ds.netztransparenz.de/api/v1/data/', paths: ['redispatch', 'NrvSaldo/NRVSaldo/Betrieblich'], keys: ['from', 'to'], as: 'text', token: 'https://identity.netztransparenz.de/users/connect/token'}
};
const KEYVAL = /^[A-Za-z0-9._~+\/=-]{8,200}$/;

// srcs: which sources and fields the store keeps (the Europe sources by default; ai.js passes its own)
function keyStore(fs, file, safe, srcs = KEYED) {
  const enc = () => !!safe?.isEncryptionAvailable?.();
  const read = () => { try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { if (e.code !== 'ENOENT') throw e; return {}; } };
  const open = v => v?.enc ? (enc() ? safe.decryptString(Buffer.from(v.enc, 'base64')) : '') : (v?.plain || '');
  return {
    // {fingrid: {key: '...'}, ...}, or null when a source has no complete set
    get(src) { const o = read()[src]; if (!o || !srcs[src]) return null; const out = {}; for (const f of srcs[src].fields) { out[f] = open(o[f]); if (!out[f]) return null; } return out; },
    set(src, vals) {
      if (!srcs[src]) throw new Error(`Unknown source ${src}`);
      const all = read();
      if (!vals) delete all[src];
      else {
        const o = {};
        for (const f of srcs[src].fields) {
          const v = String(vals[f] || '').trim();
          if (!KEYVAL.test(v)) throw new Error('That does not look like a key: letters, numbers and - . _ ~ + / = only, 8 to 200 characters.');
          o[f] = enc() ? {enc: safe.encryptString(v).toString('base64')} : {plain: v};
        }
        all[src] = o;
      }
      fs.writeFileSync(file + '.tmp', JSON.stringify(all)); fs.renameSync(file + '.tmp', file);
    },
    status() { const o = {}; for (const s of Object.keys(srcs)) o[s] = !!this.get(s); o.encrypted = enc(); return o; }
  };
}

function keyedUrl(src, path, q = {}) {
  const o = own(KEYED, src);
  if (!o) throw new Error(`Source ${src} is not allowed`);
  if (!o.paths.includes(path)) throw new Error(`Path ${path} is not allowed for ${src}`);
  for (const k of Object.keys(q || {})) if (!o.keys.includes(k)) throw new Error(`Parameter ${k} is not allowed for ${src}`);
  for (const v of Object.values(q || {})) if (/[\r\n]/.test(String(v)) || String(v).length > 300) throw new Error('Bad parameter value');
  if (src === 'ntp') {
    if (!STAMP.test(q.from || '') || !STAMP.test(q.to || '')) throw new Error('from and to must be yyyy-MM-ddTHH:mm:ss');
    return o.base + path + '/' + q.from + '/' + q.to;
  }
  const qs = new URLSearchParams(q || {}).toString();
  return o.base + path + (qs ? '?' + qs : '');
}

// Returns a function (src, path, q) => {json} or {text}. Netztransparenz tokens are cached until a minute before expiry.
function keyedFetcher(keys, {fetch = globalThis.fetch, timeout = 60000, limit} = {}) {
  let ntpTok = null;
  const err = (m, code) => Object.assign(new Error(m), {code, final: true});
  const ntpToken = async k => {
    if (ntpTok && ntpTok.k === k.id && Date.now() < ntpTok.until) return ntpTok.t;
    const r = await stay(fetch, KEYED.ntp.token, {method: 'POST', headers: {'content-type': 'application/x-www-form-urlencoded'},
      body: new URLSearchParams({grant_type: 'client_credentials', client_id: k.id, client_secret: k.secret}).toString()});
    if (r.status === 400 || r.status === 401) throw err('Netztransparenz did not accept the client ID and secret.', 'BADKEY');
    if (!r.ok) throw new Error(`HTTP ${r.status} from Netztransparenz sign-in`);
    const j = await r.json();
    ntpTok = {k: k.id, t: j.access_token, until: Date.now() + ((+j.expires_in || 3600) - 60) * 1000};
    return ntpTok.t;
  };
  return async (src, path, q) => {
    const url = keyedUrl(src, path, q), o = KEYED[src], k = keys.get(src);
    if (!k) throw err(`No key saved for ${src}`, 'NOKEY');
    const run = async () => {
      let last;
      for (let a = 0; a < 3; a++) {
        const ac = new AbortController(), timer = setTimeout(() => ac.abort(), timeout);
        try {
          const headers = {accept: o.as === 'json' ? 'application/json' : 'text/csv'};
          if (src === 'fingrid') headers['x-api-key'] = k.key;
          if (src === 'tennet') headers.apikey = k.key;
          if (src === 'ntp') headers.authorization = 'Bearer ' + await ntpToken(k);
          const r = await stay(fetch, url, {signal: ac.signal, headers});
          if (r.status === 401 || r.status === 403) { if (src === 'ntp') ntpTok = null; throw err(`${src} did not accept the key (HTTP ${r.status}).`, 'BADKEY'); }
          if (r.status === 404 || r.status === 204) return o.as === 'json' ? {json: {data: []}} : {text: ''};
          if (r.status === 429 || r.status >= 500) { last = new Error(`HTTP ${r.status} from ${src}`); await new Promise(f => setTimeout(f, 2000 * (a + 1))); continue; }
          if (!r.ok) throw err(`HTTP ${r.status} from ${src}`);
          return o.as === 'json' ? {json: await r.json()} : {text: await r.text()};
        } catch (e) {
          last = ac.signal.aborted ? new Error(`${src} did not respond within ${timeout / 1000}s`) : e;
          if (e.final) throw e;
        } finally { clearTimeout(timer); }
      }
      throw last;
    };
    return limit ? limit(run) : run();
  };
}

// Secrets never reach a log or an error shown on the page (WP-027): the ENTSO-E token in a query string, Claude keys,
// bearer tokens and key=value / "key": "value" pairs with a long value are replaced. The page has the same rule (redact).
function redact(s) {
  return String(s)
    .replace(/(securityToken=)[^&\s"']+/gi, '$1[removed]')
    .replace(/sk-ant-[A-Za-z0-9_-]+/g, 'sk-ant-[removed]')
    .replace(/\b(Bearer)\s+[A-Za-z0-9._~+\/=-]+/gi, '$1 [removed]')
    .replace(/((?:x-api-key|apikey|api_key|client_secret|access_token|token|key)["']?\s*[:=]\s*["']?)[A-Za-z0-9._~+\/=-]{8,}/gi, '$1[removed]');
}

module.exports = {own, stay, redact, query, unzip, limiter, checkParams, tokenStore, BASE, openUrl, openJson, OPEN, KEYED, keyStore, keyedUrl, keyedFetcher};
