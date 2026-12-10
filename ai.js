// The Claude API for the dashboard builder's AI help (no Electron imports, so the tests load it).
// The user's own API key is kept by main.js in <userData>\ai.json with europe.keyStore (encrypted with safeStorage where
// Windows allows) and is only ever sent to api.anthropic.com. The page sends the request body; this module checks it
// against what the builder uses (the model, the fields, the sizes), adds the key and the headers, and returns
// {json} or {error, code} (NOKEY, BADKEY). It never logs or returns the key.
// Raw HTTP (fetch) rather than the Anthropic SDK: the page has no build step and the browser copy makes the same call itself.

const HOST = 'https://api.anthropic.com/v1/messages';
const VERSION = '2026-10-21';
// fallbacks: 'default' lets the API rerun a declined request on a fallback model (server-side refusal fallback)
const BETA = 'server-side-fallback-2026-07-01';
const MODELS = ['claude-opus-5-5'];
const SOURCES = {claude: {fields: ['key']}};
const MAX_BODY = 600000;

const bad = m => Object.assign(new Error(m), {final: true});

// the request body, rebuilt from the fields the builder sends; anything else is refused
function cleanBody(b) {
  if (!b || typeof b !== 'object') throw bad('The request was not an object');
  for (const k of Object.keys(b)) if (!['model', 'max_tokens', 'system', 'messages', 'output_config', 'fallbacks'].includes(k)) throw bad(`Field ${k} is not allowed`);
  if (!MODELS.includes(b.model)) throw bad(`Model ${b.model} is not allowed`);
  const max = Math.round(+b.max_tokens);
  if (!(max >= 1 && max <= 16000)) throw bad('max_tokens must be 1 to 16000');
  if (typeof b.system !== 'string' || b.system.length > 20000) throw bad('system must be text of 20,000 characters or fewer');
  if (!Array.isArray(b.messages) || !b.messages.length || b.messages.length > 4) throw bad('messages must be 1 to 4 messages');
  const messages = b.messages.map(m => {
    if (!m || !['user', 'assistant'].includes(m.role) || typeof m.content !== 'string') throw bad('Each message must be a user or assistant message of text');
    return {role: m.role, content: m.content};
  });
  if (messages[0].role !== 'user') throw bad('The first message must be from the user');
  const out = {model: b.model, max_tokens: max, system: b.system, messages};
  if (b.output_config != null) {
    const o = b.output_config, oc = {};
    if (typeof o !== 'object') throw bad('output_config must be an object');
    for (const k of Object.keys(o)) if (!['effort', 'format'].includes(k)) throw bad(`output_config.${k} is not allowed`);
    if (o.effort != null) { if (!['low', 'medium', 'high'].includes(o.effort)) throw bad('effort must be low, medium or high'); oc.effort = o.effort; }
    if (o.format != null) {
      if (o.format.type !== 'json_schema' || typeof o.format.schema !== 'object' || Object.keys(o.format).some(k => !['type', 'schema'].includes(k))) throw bad('format must be a JSON schema');
      oc.format = {type: 'json_schema', schema: o.format.schema};
    }
    out.output_config = oc;
  }
  if (b.fallbacks != null) { if (b.fallbacks !== 'default') throw bad('fallbacks must be "default"'); out.fallbacks = 'default'; }
  if (JSON.stringify(out).length > MAX_BODY) throw bad('The request is too large');
  return out;
}

// Returns a function (body) => {json} | throws {code}; retries rate limits and overloads twice.
function claudeFetcher(keys, {fetch = globalThis.fetch, timeout = 180000, limit, wait = ms => new Promise(f => setTimeout(f, ms))} = {}) {
  const err = (m, code) => Object.assign(new Error(m), {code, final: true});
  return async body => {
    const clean = cleanBody(body), k = keys.get('claude');
    if (!k) throw err('No Claude API key saved', 'NOKEY');
    const run = async () => {
      let last;
      for (let a = 0; a < 3; a++) {
        const ac = new AbortController(), timer = setTimeout(() => ac.abort(), timeout);
        try {
          const r = await fetch(HOST, {method: 'POST', signal: ac.signal, body: JSON.stringify(clean),
            headers: {'content-type': 'application/json', 'x-api-key': k.key, 'anthropic-version': VERSION, 'anthropic-beta': BETA}});
          let j = null;
          try { j = await r.json(); } catch (e) { j = null; }
          if (r.status === 401 || r.status === 403) throw err('The Claude API did not accept the key.', 'BADKEY');
          if (r.status === 429 || r.status >= 500) { last = new Error(`HTTP ${r.status} from the Claude API`); await wait(2000 * (a + 1)); continue; }
          if (!r.ok) throw err(j?.error?.message ? `Claude API: ${String(j.error.message).slice(0, 300)}` : `HTTP ${r.status} from the Claude API`);
          return {json: j};
        } catch (e) {
          last = ac.signal.aborted ? new Error(`The Claude API did not respond within ${timeout / 1000}s`) : e;
          if (e.final) throw e;
        } finally { clearTimeout(timer); }
      }
      throw last;
    };
    return limit ? limit(run) : run();
  };
}

module.exports = {HOST, VERSION, BETA, MODELS, SOURCES, cleanBody, claudeFetcher};
