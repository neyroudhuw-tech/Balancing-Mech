// Who is using the site: people or robots. Two parts:
//   POST /visit      the page says it was opened ('open') or used ('act': a tap, click, key press or scroll by hand)
//   GET /visitors    the owner's page of counts, behind the secret VISITORS_KEY (HTTP Basic: any name, the key as password)
// Counts go to Workers Analytics Engine (dataset bmw_use, binding USE), apart from bmw_visits, which `npm run visits`
// reads. One data point per event; keep the order, new fields go on the end:
//   blobs:   [day (UTC), event, visitor, page, country, device, source site, kind]
//            event is 'load' (counted by the Worker), 'open' or 'act'; visitor is visits.mjs's daily code
//            kind is 'bot' (says so), 'auto' (a browser driven by a program), 'host' (a hosting company's network) or 'browser'
//   doubles: [1, seconds since 1970]
// No address, no browser name, no full link, nothing typed or searched for, and nothing kept in the visitor's browser.
import {CSS, esc, dayWords} from './pages.mjs';
import {WHY} from './why.mjs';
import {visitorCode, isBot} from './visits.mjs';
import {META, PLAIN_PAGES, plainKey} from './plain.mjs';

// the pages the site may name (the menu's keys): anything else is refused, so no free text can get into the counts
export const USE_PAGES = {home: 'Home', overview: 'Command Centre', boards: 'Visual dashboards', live: 'Live grid', day: 'Daily settlement', forecasts: '48h forecasts', evidence: 'What needs fixing',
  siting: 'Where to build', batteries: 'Battery revenue', owners: 'League tables', bills: 'Bill outlook', gaslink: 'Gas link', case: 'Case study', wind: 'Wasted wind', subsidies: 'Wind subsidies', windfarms: 'Compare wind farms', limits: 'Grid limits', checks: 'How we check figures', europe: 'Europe', insights: 'Insights', compare: 'Compare days',
  area: 'Your area', builder: 'Dashboard builder', alerts: 'Alerts', data: 'Data products', guide: 'Balancing and your bill', about: 'Privacy, terms and sources', pro: 'ConstraintIQ Pro'};
// the plain pages, which run no script and so can't say they were used
const PLAIN = {'plain-day': 'Page for one day', 'plain-month': 'Page for one month', 'plain-station': 'Page for one station', 'plain-why': 'Why are energy bills rising?', 'plain-league': 'League tables (plain page)',
  ...Object.fromEntries(Object.keys(PLAIN_PAGES).map(k => ['plain-' + k, META[k][0] + ' (plain page)']))};
const MAX_BODY = 200;

// Networks that rent out servers. Cloudflare, Akamai and Fastly are left out: Apple's Private Relay sends people through them.
const HOSTS = /amazon|aws|google|microsoft|azure|ovh|hetzner|digital ?ocean|linode|contabo|vultr|choopa|constant company|alibaba|tencent|huawei cloud|oracle|leaseweb|m247|scaleway|hostinger|ionos|datacamp|hosting|colocrossing|data ?cent(er|re)/i;
export const deviceOf = ua => /ipad|tablet|android(?!.*mobile)/i.test(ua) ? 'Tablet' : /mobi|iphone/i.test(ua) ? 'Phone' : 'Computer';
// the site a visitor came from: its name only, never the page or the search
export function sourceOf(req) {
  try {
    const r = new URL(req.headers.get('referer') || ''), here = new URL(req.url).hostname.replace(/^www\./, '');
    const h = r.hostname.toLowerCase().replace(/^www\./, '');
    return /^https?:$/.test(r.protocol) && h !== here ? h.slice(0, 80) : '';
  } catch (e) { return ''; }
}

export async function usePoint(req, salt, event, page, auto = false, now = new Date()) {
  const ua = req.headers.get('user-agent') || '', visitor = await visitorCode(req, salt, now.toISOString().slice(0, 10));
  const kind = isBot(ua) ? 'bot' : auto ? 'auto' : HOSTS.test(req.cf?.asOrganization || '') ? 'host' : 'browser';
  return {blobs: [now.toISOString().slice(0, 10), event, visitor, page, req.cf?.country || '', deviceOf(ua), event === 'load' ? sourceOf(req) : '', kind],
    doubles: [1, Math.floor(now / 1000)], indexes: [visitor || 'anon']};
}
// the page a load is for
export const loadPage = path => { const m = path.match(/^\/(day|month|station|league)(\/|$)/); const k = m ? m[1] : path.replace(/\/$/, '') === WHY ? 'why' : plainKey(path); return k ? 'plain-' + k : 'site'; };

// POST /visit {e, p, a}: only from this site's own page, small, and with a page the site has
export async function visitPing(req, env, limit) {
  const no = status => new Response(null, {status, headers: {'cache-control': 'no-store'}});
  if (req.method !== 'POST') return no(405);
  if (req.headers.get('origin') !== new URL(req.url).origin) return no(403);
  if (+req.headers.get('content-length') > MAX_BODY) return no(413);
  if (limit && !(await limit())) return no(429);
  let b;
  try { const t = await req.text(); if (t.length > MAX_BODY) return no(413); b = JSON.parse(t); } catch (e) { return no(400); }
  if (!b || !['open', 'act'].includes(b.e) || !Object.hasOwn(USE_PAGES, b.p)) return no(400);
  // counting must never show up as a fault on the page
  try { env.USE?.writeDataPoint(await usePoint(req, env.VISIT_SALT, b.e, b.p, b.a === 1)); } catch (e) { console.error('visit:', e); }
  return no(204);
}

// ---- the owner's page ----
const enc = t => new TextEncoder().encode(t);
export const KEY_MIN = 16;
// compared as fingerprints, every byte of them, so the time taken says nothing about the key
export async function keyOk(req, key) {
  const m = (req.headers.get('authorization') || '').match(/^Basic ([A-Za-z0-9+/=]+)$/i);
  if (!m || !key) return false;
  let given;
  try { given = new TextDecoder().decode(Uint8Array.from(atob(m[1]), c => c.charCodeAt(0))); } catch (e) { return false; }
  given = given.slice(given.indexOf(':') + 1);
  const [a, b] = (await Promise.all([given, key].map(t => crypto.subtle.digest('SHA-256', enc(t))))).map(x => new Uint8Array(x));
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a[i] ^ b[i];
  return d === 0;
}

export const RANGES = [1, 7, 30, 90], ROWS_MAX = 10000;
// days is one of RANGES, never text from the address. APPROX_MAX: Cloudflare refuses MAX on these datasets
export const useSql = (days, dataset = 'bmw_use') => `SELECT blob1 AS day, blob2 AS event, blob3 AS visitor, blob4 AS page, blob5 AS country, blob6 AS device, blob7 AS source, blob8 AS kind, COUNT(*) AS n, APPROX_MAX(double2) AS last
FROM events.analyticsEngine.${dataset} WHERE timestamp > NOW() - INTERVAL '${days + 1}' DAY
GROUP BY blob1, blob2, blob3, blob4, blob5, blob6, blob7, blob8 LIMIT ${ROWS_MAX}`;

export const lastDays = (n, now = new Date()) => Array.from({length: n}, (_, i) => new Date(now - i * 864e5).toISOString().slice(0, 10));

// Each visitor on each day is one of:
//   person   the page ran and someone tapped, clicked, typed or scrolled by hand, not from a hosting company's network
//   unsure   the page ran but nobody touched it; or it was used from a hosting company's network; or only plain pages were read
//   bot      says it is a robot, is driven by a program, or fetched the site without ever running it
export function classify(v) {
  if (v.kinds.has('bot') || v.kinds.has('auto')) return 'bot';
  if (v.act) return v.kinds.has('host') ? 'unsure' : 'person';
  if (v.open) return v.kinds.has('host') ? 'bot' : 'unsure';
  return v.site || v.kinds.has('host') ? 'bot' : 'unsure';
}
export function summariseUse(rows, days, {mine = {}, now = new Date()} = {}) {
  const V = new Map(), want = new Set(days), t5 = now / 1000 - 1800;
  let anon = 0;
  for (const r of rows) {
    if (!want.has(r.day)) continue;
    if (!r.visitor) { anon += +r.n; continue; }
    const id = r.day + '|' + r.visitor;
    if (!V.has(id)) V.set(id, {day: r.day, mine: mine[r.day] === r.visitor, kinds: new Set(), pages: new Set(), source: '', last: 0});
    const v = V.get(id);
    v.kinds.add(r.kind); v.country = r.country; v.device = r.device; v.last = Math.max(v.last, +r.last || 0);
    if (r.source) v.source = r.source;
    if (r.event === 'load') { if (r.page === 'site') v.site = true; else v.pages.add(r.page); }
    if (r.event === 'open') { v.open = true; v.pages.add(r.page); }
    if (r.event === 'act') v.act = true;
  }
  const none = () => ({person: 0, unsure: 0, bot: 0}), byDay = Object.fromEntries(days.map(d => [d, none()])), T = none();
  const tally = {pages: {}, sources: {}, countries: {}, devices: {}}, add = (o, k) => { o[k] = (o[k] || 0) + 1; };
  let now30 = 0, own = 0;
  for (const v of V.values()) {
    if (v.mine) { own++; continue; }
    const c = classify(v);
    byDay[v.day][c]++; T[c]++;
    if (c !== 'person') continue;
    if (v.last >= t5) now30++;
    for (const p of v.pages) add(tally.pages, p);
    add(tally.sources, v.source); add(tally.countries, v.country); add(tally.devices, v.device);
  }
  const top = o => Object.entries(o).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  return {T, byDay, now30, own, anon, full: rows.length >= ROWS_MAX, pages: top(tally.pages), sources: top(tally.sources), countries: top(tally.countries), devices: top(tally.devices)};
}

// The simpler count from before this page (bmw_visits, visits.mjs): page loads, told apart only by what the browser says
// it is. Shown apart, up to the day the split began, until the store has let go of it (about 90 days).
export const SPLIT_DAY = '2026-12-25';
export const oldSql = (day, dataset = 'bmw_visits') => `SELECT ${day} AS day, blob2 AS country, blob3 AS visitor, blob4 AS kind, COUNT(*) AS n
FROM events.analyticsEngine.${dataset} WHERE timestamp > NOW() - INTERVAL '91' DAY
GROUP BY ${day}, blob2, blob3, blob4 LIMIT ${ROWS_MAX}`;
export function summariseOld(rows, mine = {}) {
  const D = {}, C = {}, seen = new Set();
  let own = 0;
  for (const r of rows) {
    const day = String(r.day).slice(0, 10), n = +r.n || 0;
    if (day > SPLIT_DAY) continue;
    const d = D[day] ||= {day, browsers: 0, robots: 0, loads: 0}, id = `${day}|${r.visitor}`, first = !seen.has(id);
    seen.add(id);
    if (r.visitor && mine[day] === r.visitor) { if (first) own++; continue; }
    d.loads += n;
    // no visitor code (VISIT_SALT was not set yet): loads were counted but browsers could not be, which is not zero
    if (!r.visitor) { d.noCode = true; continue; }
    if (!first) continue;
    if (r.kind === 'bot') d.robots++;
    else { d.browsers++; C[r.country] = (C[r.country] || 0) + 1; }
  }
  return {days: Object.values(D).sort((a, b) => b.day.localeCompare(a.day)), countries: Object.entries(C).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])), own, full: rows.length >= ROWS_MAX};
}
// null when there is nothing left to show; {err} when it did not load, which never stops the rest of the page
async function oldCounts(req, env, now) {
  if (now - Date.parse(SPLIT_DAY) > 91 * 864e5) return null;
  let err;
  // the date is asked for in two ways, in case this kind of dataset takes only one of them
  for (const day of ['toDate(timestamp)', 'toStartOfDay(timestamp)']) {
    try {
      const {data} = await env.ANALYTICS_SQL.query({query: oldSql(day, env.VISITS_DATASET)});
      const days = [...new Set(data.map(r => String(r.day).slice(0, 10)))];
      if (days.some(d => !/^\d{4}-\d\d-\d\d$/.test(d))) throw new Error('the days came back in a form this page does not know');
      return summariseOld(data, Object.fromEntries(await Promise.all(days.map(async d => [d, await visitorCode(req, env.VISIT_SALT, d)]))));
    } catch (e) { err = e; console.error('visitors, earlier:', e); }
  }
  return {err: String(err?.message || err).slice(0, 300)};
}

const country = c => { try { return c && c !== 'T1' ? new Intl.DisplayNames('en-GB', {type: 'region'}).of(c) : c ? 'Tor network' : 'Not known'; } catch (e) { return c; } };
const VCSS = `.fig em{font-style:normal;font-size:13px;opacity:.85;display:block}.stack{display:flex;height:14px;border-radius:4px;overflow:hidden;background:#eef2f0;min-width:120px}
.stack i{display:block}.p{background:#00804b}.u{background:#c98a00}.b{background:#8a9691}.key span{display:inline-flex;align-items:center;gap:6px;margin-right:16px}.key i{width:12px;height:12px;border-radius:3px}
.two{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,400px),1fr));gap:14px;margin:0 0 14px}.two section{margin:0}.nav a[aria-current]{font-weight:700;text-decoration:none}`;
const html = (body, status = 200, extra = {}) => new Response(`<!doctype html><html lang="en-GB"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow"><title>Visitors · ConstraintIQ</title><style>${CSS}${VCSS}</style></head><body>${body}</body></html>`,
  {status, headers: {'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'x-robots-tag': 'noindex, nofollow', ...extra}});
const head = inner => `<header><div class="wrap"><a class="brand" href="/">ConstraintIQ</a><div class="kick">Private page</div>${inner}</div></header>`;
const plain = (h, t, status, extra) => html(`${head(`<h1>${esc(h)}</h1>`)}<main><div class="wrap"><section><p>${esc(t)}</p></section></div></main>`, status, extra);

// the earlier days, never called people: that count can't tell
export function oldHtml(O) {
  if (!O) return '';
  const h = `<section id="before"><h2>Before ${esc(dayWords(SPLIT_DAY).replace(/^\w+, /, ''))} <span class="muted small">(rough)</span></h2>`;
  if (O.err) return `${h}<p>The earlier counts did not load: ${esc(O.err)}</p></section>`;
  if (!O.days.length) return `${h}<p class="muted">Nothing was counted in the last 90 days.</p></section>`;
  const num = v => v.toLocaleString('en-GB');
  return `${h}<p>An older, simpler count. It only knows a robot that says it is one, so <b>"Browsers" is people and hidden robots together</b>. It can't show whether anybody used the site.</p>
${O.full ? '<p><b>Too much to count in full</b>, so these figures are too low.</p>' : ''}
<div class="scroll"><table><thead><tr><th>Day</th><th class="n">Browsers</th><th class="n">Robots that say so</th><th class="n hide-sm">Page loads</th></tr></thead><tbody>
${O.days.map(d => `<tr><td>${esc(dayWords(d.day))}</td><td class="n"><b>${d.noCode && !d.browsers ? 'not counted' : num(d.browsers)}</b></td><td class="n">${d.noCode && !d.robots ? 'not counted' : num(d.robots)}</td><td class="n hide-sm">${num(d.loads)}</td></tr>`).join('')}</tbody></table></div>
${O.countries.length ? `<p class="small"><b>Where the browsers were:</b> ${O.countries.slice(0, 12).map(([k, v]) => `${esc(country(k))} ${num(v)}`).join(', ')}${O.countries.length > 12 ? ` and ${O.countries.length - 12} more` : ''}.</p>` : ''}
<p class="small muted">Each browser is counted once a day. ${esc(dayWords(SPLIT_DAY).replace(/^\w+, /, ''))} is in both counts, because the newer one began that evening. Your own visits are left out only where this browser and this connection were the same that day${O.own ? ` (${num(O.own)} left out)` : ''}. The site's own automatic checks are in here too.</p></section>`;
}

export function visitorsHtml(S, days, now = new Date(), old = null) {
  const n = days.length, count = (v, one, many = one + 's') => `${v.toLocaleString('en-GB')} ${v === 1 ? one : many}`;
  const span = n === 1 ? 'today so far' : `over the last ${n} days`, max = Math.max(1, ...Object.values(S.byDay).map(d => d.person + d.unsure + d.bot));
  const table = (title, h, rows, label, note = '') => `<section><h2>${title}</h2>${note}${rows.length ? `<div class="scroll"><table><thead><tr><th>${h}</th><th class="n">Real people</th></tr></thead><tbody>${rows.slice(0, 25).map(([k, v]) => `<tr><td>${esc(label(k))}</td><td class="n">${v.toLocaleString('en-GB')}</td></tr>`).join('')}</tbody></table></div>` : '<p class="muted">None yet.</p>'}</section>`;
  const fig = (v, l, m) => `<div class="fig"><b>${v.toLocaleString('en-GB')}</b><span>${l}</span><em>${m}</em></div>`;
  return `${head(`<h1>${count(S.T.person, 'real person', 'real people')} ${span}</h1><p class="sub">Each person is counted once a day, so somebody who comes back on another day counts again. Days run midnight to midnight UTC.</p>
<div class="figs">${fig(S.T.person, 'Real people', 'opened the site and used it')}${fig(S.T.unsure, 'Not sure', 'opened it, no sign of use')}${fig(S.T.bot, 'Likely robots', 'say so, or never ran the page')}${fig(S.now30, 'In the last 30 minutes', 'real people')}</div>
<div class="nav">${RANGES.map(r => `<a href="/visitors?days=${r}"${r === n ? ' aria-current="page"' : ''}>${r === 1 ? 'Today' : `${r} days`}</a>`).join('')}</div>`)}
<main><div class="wrap">
${S.full ? '<section><p><b>Too much to count in full.</b> The store sent back as many rows as it is asked for, so these figures are too low. Choose fewer days.</p></section>' : ''}
${S.anon ? `<section><p><b>${count(S.anon, 'event')} could not be given to a visitor</b> and ${S.anon === 1 ? 'is' : 'are'} left out, because the secret VISIT_SALT is not set in Cloudflare.</p></section>` : ''}
<section><h2>Day by day</h2><p class="small key"><span><i class="p"></i>Real people</span><span><i class="u"></i>Not sure</span><span><i class="b"></i>Likely robots</span></p>
<div class="scroll"><table><thead><tr><th>Day</th><th class="hide-sm">Split</th><th class="n">People</th><th class="n">Not sure</th><th class="n">Robots</th></tr></thead><tbody>
${days.filter(d => d >= SPLIT_DAY).map(d => { const x = S.byDay[d], w = v => `width:${(v / max * 100).toFixed(1)}%`; return `<tr><td>${esc(dayWords(d))}</td><td class="hide-sm"><div class="stack" aria-hidden="true"><i class="p" style="${w(x.person)}"></i><i class="u" style="${w(x.unsure)}"></i><i class="b" style="${w(x.bot)}"></i></div></td><td class="n"><b>${x.person}</b></td><td class="n">${x.unsure}</td><td class="n">${x.bot}</td></tr>`; }).join('')}</tbody></table></div></section>
<div class="two">${table('Pages they opened', 'Page', S.pages, k => USE_PAGES[k] || PLAIN[k] || k)}
${table('Where they came from', 'Site', S.sources, k => k || 'Typed in, saved, or not said')}
${table('Countries', 'Country', S.countries, country)}
${table('Devices', 'Device', S.devices, k => k)}</div>
${oldHtml(old)}
<section><h2>How to read this</h2><ul>
<li><b>Real people</b> opened the site in an ordinary browser and tapped, clicked, typed or scrolled. That is strong evidence, not proof: a clever robot can copy it.</li>
<li><b>Not sure</b> covers people who looked and left without touching anything, people who only read a plain page (one day, one station, the plain league table), and use through a hosting company's network, such as some work VPNs.</li>
<li><b>Likely robots</b> say they are one, are driven by a program, or fetched the site without running it. A person who blocks scripts lands here too.</li>
<li><b>Two people can count as one</b> if they share an internet connection and have the same browser, such as in one office. One person on a phone and a laptop counts as two.</li>
<li><b>You are left out</b> while you use this browser on this connection${S.own ? ` (${count(S.own, 'day')} left out here)` : ''}. Your other devices are counted.</li>
<li>It can't show names, employers or what anyone typed: none of that is recorded. Counts are kept for about three months. This split into people and robots began on ${esc(dayWords(SPLIT_DAY).replace(/^\w+, /, ''))}.</li>
</ul><p class="small muted">Read ${esc(now.toISOString().slice(0, 16).replace('T', ' '))} UTC. New visits can take a few minutes to appear.</p></section></div></main>`;
}

const VISITORS_CSP = "default-src 'none'; style-src 'unsafe-inline'; font-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'";
export async function visitorsPage(req, env, limit, now = new Date()) {
  const res = await answer();
  res.headers.set('content-security-policy', VISITORS_CSP);
  return res;
  async function answer() {
    if (!['GET', 'HEAD'].includes(req.method)) return plain('Not allowed', 'This page can only be read.', 405);
    const key = env.VISITORS_KEY;
    // closed until the owner sets a key long enough not to be guessed
    if (!key || key.length < KEY_MIN) return plain('Not switched on', `This page opens once the secret VISITORS_KEY, of ${KEY_MIN} characters or more, is set in Cloudflare.`, 404);
    if (limit && !(await limit())) return plain('Too many tries', 'Wait a minute, then try again.', 429, {'retry-after': '60'});
    if (!(await keyOk(req, key))) return plain('Password needed', 'This page is for the owner of the site.', 401, {'www-authenticate': 'Basic realm="ConstraintIQ visitors", charset="UTF-8"'});
    const want = +new URL(req.url).searchParams.get('days'), days = lastDays(RANGES.includes(want) ? want : 7, now);
    let rows, old;
    try {
      if (!env.ANALYTICS_SQL) throw new Error('the ANALYTICS_SQL binding is missing');
      let answer;
      [answer, old] = await Promise.all([env.ANALYTICS_SQL.query({query: useSql(days.length, env.USE_DATASET)}), oldCounts(req, env, now)]);
      rows = answer.data;
      if (!Array.isArray(rows)) throw new Error('the answer had no rows in it');
    } catch (e) {
      console.error('visitors:', e);
      return plain('The counts did not load', `Cloudflare's store did not answer: ${String(e?.message || e).slice(0, 300)}. Visits are still being counted. Try again in a few minutes.`, 502);
    }
    // the owner's own visits: this browser on this connection, worked out for each day and never stored
    const mine = Object.fromEntries(await Promise.all(days.map(async d => [d, await visitorCode(req, env.VISIT_SALT, d)])));
    return html(visitorsHtml(summariseUse(rows, days, {mine, now}), days, now, old));
  }
}
