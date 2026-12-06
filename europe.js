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

// Reads the files in a ZIP archive (stored or deflated), from its central directory.
function unzip(buf) {
  let e = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--) if (buf.readUInt32LE(i) === 0x06054b50) { e = i; break; }
  if (e < 0) throw new Error('Not a ZIP file');
  const count = buf.readUInt16LE(e + 10);
  let p = buf.readUInt32LE(e + 16);
  const files = [];
  for (let n = 0; n < count; n++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) throw new Error('Damaged ZIP file');
    const method = buf.readUInt16LE(p + 10), size = buf.readUInt32LE(p + 20), nameLen = buf.readUInt16LE(p + 28),
      extra = buf.readUInt16LE(p + 30), comment = buf.readUInt16LE(p + 32), local = buf.readUInt32LE(p + 42);
    const name = buf.toString('utf8', p + 46, p + 46 + nameLen);
    const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28), raw = buf.subarray(start, start + size);
    if (!name.endsWith('/')) files.push({name, data: method === 8 ? zlib.inflateRawSync(raw) : method === 0 ? raw : (() => { throw new Error(`ZIP method ${method} not supported`); })()});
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
        const r = await fetch(`${BASE}?securityToken=${encodeURIComponent(token)}&${qs}`, {signal: ac.signal});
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
  const o = OPEN[src];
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
        const r = await fetch(url, {signal: ac.signal, headers: {accept: 'application/json'}});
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

module.exports = {query, unzip, limiter, checkParams, tokenStore, BASE, openUrl, openJson, OPEN};
