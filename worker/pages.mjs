// The daily pages: plain HTML that search engines and link previews can read, from the snapshots the daily job
// (scripts/snapshot-daily.mjs, .github/workflows/snapshot.yml) keeps on the `snapshots` branch.
//   /day/                 the latest day          /day/<date>      one day
//   /station/<key>        one station this winter  /league          the league tables
//   /why-are-energy-bills-rising, for households (why.mjs)      /month/<yyyy-mm>, a month's days added up
//   /where-to-build and the other plain copies of the site's pages (PLAIN_PAGES in plain.mjs, plain-daily.mjs)
//   /example-site-report, a real site report for one place (EXAMPLE), made by the same job
//   /sitemap.xml, /rss.xml, /robots.txt, /og/day/<date>.png and /og/page/<page>.png (link preview cards)
// and what the site's own file says about the page a link opens on: its title, preview and plain copy (pageHead).
// The snapshots are fetched from GitHub and cached at the edge for 10 minutes. Nothing here is stored.
import {WHY, whyParts, okCost, homeCostLine, balancing, typical, londonDay} from './why.mjs';
import {EXAMPLE, MENU, META, PLAIN_PAGES, plainKey, pageOf} from './plain.mjs';
const SNAP = 'https://raw.githubusercontent.com/neyroudhuw-tech/Balancing-Mech/snapshots';
export const SITE = 'https://constraintiq.uk';
const isDate = d => /^\d{4}-\d\d-\d\d$/.test(d || '');
export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
export const fmtM = v => { const a = Math.abs(v || 0); return (v < 0 ? '−' : '') + (a >= 1e6 ? '£' + (a / 1e6).toFixed(a >= 1e8 ? 0 : a >= 1e7 ? 1 : 2) + 'm' : a >= 1e3 ? '£' + Math.round(a / 1e3) + 'k' : '£' + Math.round(a)); };
const fmtN = (v, d = 0) => (v ?? 0).toLocaleString('en-GB', {maximumFractionDigits: d, minimumFractionDigits: d});
const pct = v => v == null || !isFinite(v) ? '–' : Math.round(v * 100) + '%';
export const dayWords = (D, long) => new Date(D + 'T12:00:00Z').toLocaleDateString('en-GB', {weekday: long ? 'long' : 'short', day: 'numeric', month: long ? 'long' : 'short', year: 'numeric', timeZone: 'UTC'});
const GSP = {_A: 'Eastern', _B: 'East Midlands', _C: 'London', _D: 'Merseyside and North Wales', _E: 'West Midlands', _F: 'Northern', _G: 'North West', _H: 'Southern', _J: 'South Eastern', _K: 'South Wales', _L: 'South Western', _M: 'Yorkshire', _N: 'South Scotland', _P: 'North Scotland'};
export const stationKey = k => String(k).replace(/[^A-Za-z0-9_-]/g, '_');
const stHref = k => `/station/${encodeURIComponent(stationKey(k))}`;
const YEAR = () => new Date().getUTCFullYear();

// where the snapshots come from (SNAP_URL in tests and previews)
// a saved file is kept at the edge for 10 minutes; a missing one only 30 seconds, so a day appears soon after the job saves it
export const SNAP_TTL = {'200-299': 600, '404': 30, '500-599': 0};
const base = env => (env?.SNAP_URL || SNAP).replace(/\/$/, '');
async function snap(env, path, type = 'json') {
  const r = await fetch(base(env) + path, {cf: {cacheEverything: true, cacheTtlByStatus: SNAP_TTL}});
  if (!r.ok) return null;
  return type === 'json' ? r.json() : r;
}

export const CSS = `:root{color-scheme:light;--ink:#14201b;--ink2:#4d5c55;--line:#dde5e1;--canvas:#f3f6f4;--green:#00804b;--offer:#2f7ed8;--bid:#e0712c}
*{box-sizing:border-box}body{margin:0;background:var(--canvas);color:var(--ink);font:16px/1.55 Inter,system-ui,-apple-system,"Segoe UI",sans-serif}
@font-face{font-family:Inter;src:url(/fonts/inter-latin.woff2) format("woff2");font-weight:100 900;font-display:swap}
@font-face{font-family:"Space Grotesk";src:url(/fonts/spacegrotesk-latin.woff2) format("woff2");font-weight:300 700;font-display:swap}
a{color:#0a6b42}header{background:linear-gradient(135deg,#06291e,#0a4a35 60%,#00804b);color:#fff;padding:22px max(4vw,16px) 34px}
header a{color:#fff}.brand{display:flex;align-items:center;gap:10px;font:700 20px "Space Grotesk",system-ui,sans-serif;text-decoration:none}
.logo{width:30px;height:30px;border-radius:8px;background:linear-gradient(135deg,#0a4a35,#00a862);display:grid;place-items:center;box-shadow:0 0 0 1px rgba(255,255,255,.3)}
.wrap{max-width:1040px;margin:0 auto}h1,h2{font-family:"Space Grotesk",system-ui,sans-serif;font-weight:600;letter-spacing:-.01em;line-height:1.2}
header h1{font-size:clamp(26px,4vw,40px);margin:26px 0 8px}.kick{opacity:.8;font-size:14px;margin-top:22px}.sub{opacity:.88;max-width:70ch;margin:0}
.figs{display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:10px;margin-top:24px}
.fig{background:rgba(255,255,255,.08);border:1px solid rgba(255,255,255,.16);border-radius:14px;padding:12px 14px}
.fig b{display:block;font:600 26px "Space Grotesk",system-ui,sans-serif}.fig span{display:block;margin-top:2px;font-size:13px;line-height:1.4;opacity:.85}
main{padding:20px max(4vw,16px) 40px}section{background:#fff;border:1px solid var(--line);border-radius:18px;padding:clamp(16px,2.5vw,30px);margin:0 0 14px}
h2{font-size:22px;margin:0 0 8px}p{margin:.5em 0}.muted{color:var(--ink2)}.small{font-size:14px}
table{width:100%;border-collapse:collapse;font-size:14.5px}th,td{text-align:left;padding:7px 8px;border-bottom:1px solid var(--line);vertical-align:top}
th{font-size:12.5px;text-transform:uppercase;letter-spacing:.05em;color:var(--ink2)}td.n,th.n{text-align:right;white-space:nowrap}
.scroll{overflow-x:auto}.nav{display:flex;flex-wrap:wrap;gap:8px 18px;margin:18px 0 0;font-size:14.5px}
.top{display:flex;align-items:center;gap:8px;justify-content:space-between;position:relative}.top .home{margin-left:auto}
.top .home,.top summary{padding:10px 12px;border-radius:10px;font-weight:600;font-size:15px;text-decoration:none;cursor:pointer}.top summary{border:1px solid rgba(255,255,255,.5);list-style:none}.top summary::-webkit-details-marker{display:none}
.top .home:hover,.top summary:hover{background:rgba(255,255,255,.12)}.top :focus-visible{outline:3px solid #fff;outline-offset:2px}
.menu{position:absolute;z-index:5;top:calc(100% + 8px);right:0;left:0;background:#fff;color:var(--ink);border-radius:16px;box-shadow:0 18px 50px rgba(0,0,0,.3);padding:18px 20px;display:grid;grid-template-columns:repeat(auto-fit,minmax(190px,1fr));gap:10px 24px}
.menu b{display:block;font-size:13px;color:var(--ink2);margin-bottom:2px}.menu a{display:block;color:#0a6b42;padding:8px 0;font-size:15px}.menu a[aria-current]{color:var(--ink);font-weight:600;text-decoration:none}.top .menu :focus-visible{outline-color:#00804b}
.btn{display:inline-block;background:#fff;color:#0a4a35;font-weight:600;border-radius:10px;padding:9px 14px;text-decoration:none}
.brief{list-style:none;margin:0;padding:0;display:grid;gap:14px}.brief li{display:grid;grid-template-columns:8em minmax(0,1fr);gap:14px}.brief .bf{font:600 21px/1.25 "Space Grotesk",system-ui,sans-serif;color:#0a4a35}
@media(max-width:640px){.brief li{grid-template-columns:1fr;gap:2px}}
.bar{display:flex;align-items:flex-end;gap:2px;height:120px;margin:12px 0 4px}.bar i{flex:1;background:var(--offer);min-width:2px;border-radius:2px 2px 0 0}.bar i.d{background:var(--bid)}
footer{padding:10px max(4vw,16px) 40px;font-size:13px;color:var(--ink2)}footer .wrap{max-width:1040px}
@media(max-width:640px){.hide-sm{display:none}td,th{padding:6px 5px}}`;

// the site's menu for a page with no script: Home, and every page under the menu's own headings, each opening in the site itself
const menuHtml = `<a class="home" href="/">Home</a><details><summary>Menu</summary><nav class="menu" aria-label="Every page">${MENU.map(([t, ks]) => `<div><b>${t}</b>${ks.map(k => k === 'why' ? `<a href="${WHY}" aria-current="page">Why are energy bills rising?</a>` : `<a href="/?p=${k}">${esc(META[k][0])}</a>`).join('')}</div>`).join('')}</nav></details>`;
function shell({title, desc, path, image, head = '', body, ld}) {
  const url = SITE + path, img = image || SITE + '/og.png';
  return `<!doctype html><html lang="en-GB"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)}</title><meta name="description" content="${esc(desc)}"><link rel="canonical" href="${esc(url)}">
<meta name="theme-color" content="#0a4a35"><meta property="og:type" content="article"><meta property="og:site_name" content="ConstraintIQ">
<meta property="og:title" content="${esc(title)}"><meta property="og:description" content="${esc(desc)}"><meta property="og:url" content="${esc(url)}">
<meta property="og:image" content="${esc(img)}"><meta property="og:image:width" content="1200"><meta property="og:image:height" content="630">
<meta name="twitter:card" content="summary_large_image"><link rel="alternate" type="application/rss+xml" title="ConstraintIQ: each day in balancing" href="/rss.xml">
${ld ? `<script type="application/ld+json">${JSON.stringify(ld).replace(/</g, '\\u003c')}</script>` : ''}<style>${CSS}</style></head><body>
<header><div class="wrap">${path === WHY ? '<div class="top">' : ''}<a class="brand" href="/"><span class="logo"><svg viewBox="0 0 16 16" width="17" height="17" aria-hidden="true"><path d="M2 11h3l2-6 2 8 2-4h3" fill="none" stroke="#fff" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg></span>ConstraintIQ</a>${path === WHY ? menuHtml + '</div>' : ''}${head}</div></header>
<main><div class="wrap">${body}</div></main>
<footer><div class="wrap"><p>Money figures are Elexon's early, indicative ones unless marked settled. Cashflow is not profit. A wind farm's bid often reflects the subsidy it gives up, and the Balancing Mechanism does not label constraint actions. <a href="/how-we-check-figures">How we check figures</a>. <a href="/?p=about">Who runs ConstraintIQ, sources and corrections</a>. Information only, not advice: <a href="/?p=about">terms of use and disclaimer</a>.</p>
<p>Contains BMRS data © Elexon Limited copyright and database right ${YEAR()}. Used under <a href="https://www.elexon.co.uk/bsc/operations-settlement/bsc-central-services/balancing-mechanism-reporting-agent/copyright-licence-bmrs-data/">Elexon's BMRS data licence</a>. Supported by National Energy SO Open Data. Carbon intensity from the Carbon Intensity API (CC BY 4.0). Not affiliated with or endorsed by any of them.</p>
<p>Source: ConstraintIQ (constraintiq.uk), from public data. <a href="${WHY}">Why are energy bills rising?</a> · <a href="/day/">Latest day</a> · <a href="/league">League tables</a> · ${Object.entries(PLAIN_PAGES).map(([k, h]) => `<a href="${h}">${esc(META[k][0])}</a>`).join(' · ')} · <a href="/rss.xml">RSS</a></p></div></footer></body></html>`;
}
const page = (html, status = 200, extra = {}) => new Response(html, {status, headers: {'content-type': 'text/html; charset=utf-8', 'cache-control': 'public, max-age=600', ...extra}});
const notFound = what => page(shell({title: 'Not found · ConstraintIQ', desc: what, path: '/', body: `<section><h2>Not found</h2><p>${esc(what)}</p><p><a href="/day/">The latest day</a> · <a href="/league">League tables</a> · <a href="/">The dashboard</a></p></section>`}), 404, {'x-robots-tag': 'noindex', 'cache-control': 'public, max-age=30'});

// what Elexon settled for a day, whole system, from settled.csv (settled-daily.mjs): {run, v}, the latest run companies are
// billed on, or null. RUNS_N is what each run is called on the site.
const RUNS_N = {sf: 'first bill', r1: 'first update', r2: 'second update', r3: 'third update', rf: 'final run', df: 'run after the final one'};
export function settledOf(csv, D) {
  const L = String(csv || '').split(/\r?\n/), h = L[0].split(','), c = L.find(l => l.startsWith(D + ','))?.split(',');
  if (h[0] !== 'date' || !c) return null;
  const run = Object.keys(RUNS_N).filter(k => h.includes(k) && c[h.indexOf(k)] && isFinite(+c[h.indexOf(k)])).at(-1);
  return run ? {run, v: +c[h.indexOf(run)]} : null;
}
const settledBit = (s, x) => `<section id="settled"><h2>Indicative or settled?</h2><p>${x ? `Elexon has since settled this day. In its ${RUNS_N[x.run]} (${x.run.toUpperCase()}), the Balancing Mechanism's net cost for the whole system was <b>${esc(fmtM(x.v))}</b>, against <b>${esc(fmtM(s.bm))}</b> in the early figures used here.` : `Every figure on this page is Elexon's early, indicative one. It settles a day about three weeks later; there is no settled total here for this day yet.`}</p><p class="muted small">${x ? 'Only that total is settled. It leaves out NESO\'s trades, and every station and owner figure on this page is still indicative.' : 'When there is one it covers the whole system only: station and owner figures stay indicative.'} <a href="/how-we-check-figures">How close the two are</a>.</p></section>`;

const stRow = (r, i, cols) => `<tr><td class="n">${i + 1}</td><td><a href="${stHref(r.k)}">${esc(r.n)}</a><div class="small muted">${esc([r.f, GSP[r.r]].filter(Boolean).join(' · '))}</div></td><td class="hide-sm">${esc(r.o)}</td>${cols(r)}</tr>`;

// The day, and a station's winter, in words for someone with a bill and no background in energy. What was paid, never why.
const plainBox = (h, p) => `<section id="plain-english"><h2>${h}</h2><p>${p}</p><p class="small"><a href="${WHY}">Why are energy bills rising, and how much of it is the grid?</a></p></section>`;
const pence = v => v >= 100 ? '£' + (v / 100).toFixed(2) : v.toFixed(1) + 'p';
export function dayPlain(s) {
  const kwh = typical(s.D), wind = s.st.filter(r => r.bid > 0 && (r.r === '_N' || r.r === '_P')), all = wind.reduce((a, r) => a + r.bid, 0), w = wind.filter(r => /wind/i.test(r.f || '')).reduce((a, r) => a + r.bid, 0);
  return plainBox('The day in plain English', `Keeping Great Britain's electricity supply and demand matched ${s.total > 0 ? `cost <b>${esc(fmtM(s.total))}</b>` : `brought in <b>${esc(fmtM(-s.total))}</b>`} on ${esc(dayWords(s.D, true))}${s.perMWh > 0 ? `, about <b>${pence(s.perMWh * kwh / 365 / 10)}</b> for a typical home's electricity that day` : ''}. The National Energy System Operator (NESO) paid power stations and batteries ${esc(fmtM(s.off))} to make more power than they had planned.${s.down >= 1e3 ? ` It paid ${esc(fmtM(s.down))} to generators in Scotland${all > 0 && w / all >= .9 ? ', almost all of them wind farms,' : ''} to make less.` : ''} You don't pay for one day directly: the costs go into a charge on everyone's electricity that is fixed months ahead.`);
}

// one day: dayParts is what the page says, dayPage the whole page
export const dayPage = (s, idx, settled) => shell(dayParts(s, idx, settled));
export function dayParts(s, idx, settled = null) {
  const i = idx.findIndex(x => x.D === s.D), newer = i > 0 ? idx[i - 1] : null, older = i >= 0 ? idx[i + 1] : null;
  const top = [...s.st].sort((a, b) => b.off - a.off).slice(0, 15), down = s.st.filter(r => r.bid > 0).sort((a, b) => b.bid - a.bid).slice(0, 10);
  const gb = s.gasMWh + s.batMWh, t0 = top[0];
  const title = `${dayWords(s.D)}: ${fmtM(s.total)} to balance Great Britain's grid · ConstraintIQ`;
  const desc = `On ${dayWords(s.D, true)} NESO paid ${fmtM(s.off)} to turn plant up${t0 ? `, most to ${t0.n} (${fmtM(t0.off)})` : ''}, and ${fmtM(s.down)} to turn plant down in Scotland. Balancing Mechanism net ${fmtM(s.bm)}${s.trd != null ? `, NESO trades ${fmtM(s.trd)}` : ''}. Indicative settlement.`;
  const fig = (n, l) => `<div class="fig"><b>${esc(n)}</b><span>${esc(l)}</span></div>`;
  const head = `<div class="kick">${esc(dayWords(s.D, true))} · settlement day</div><h1>${esc(s.finding)}</h1><p class="sub">${esc(s.sub)}</p>
<div class="figs">${fig(fmtM(s.total), s.trd != null ? 'Balancing Mechanism and NESO trades' : 'Balancing Mechanism net')}${fig(fmtM(s.off), `paid to turn up (${fmtN(s.offMWh)} MWh)`)}${fig(fmtM(s.bid), s.bid < 0 ? 'turn-down, net paid back to NESO' : 'turn-down, net paid by NESO')}${fig(fmtM(s.down), `paid to turn down in Scotland (${s.downN} units)`)}${s.ci ? fig(s.ci.avg + ' g', 'CO₂ per kWh, day average') : ''}</div>
<div class="nav"><a class="btn" href="/?date=${s.D}">Open this day in the dashboard</a>${older ? `<a href="/day/${older.D}">‹ ${esc(dayWords(older.D))}</a>` : ''}${newer ? `<a href="/day/${newer.D}">${esc(dayWords(newer.D))} ›</a>` : ''}<a href="/month/${s.D.slice(0, 7)}">${esc(monthWords(s.D.slice(0, 7)))}</a><a href="/league">League tables</a></div>`;
  const brief = s.brief?.length ? `<section id="brief"><h2>The day in brief</h2><p class="muted small">Worked out from the settlement data and NESO's forecasts: what lines up, not why.</p><ol class="brief">${s.brief.map(b => `<li><b class="bf">${esc(b.fig)}</b><div><b>${esc(b.h)}.</b> ${esc(b.t)}</div></li>`).join('')}</ol></section>` : '';
  const body = dayPlain(s) + brief + settledBit(s, settled) + `<section><h2>Who got paid to turn up</h2><p class="muted small">The 15 stations paid most in offers, by station. ${s.mid != null ? `The market index averaged £${fmtN(s.mid)}/MWh; ` : ''}${s.sbp ? `the system buy price peaked at £${fmtN(s.sbp.v)}/MWh at ${esc(s.sbp.t)}.` : ''}</p>
<div class="scroll"><table><thead><tr><th class="n">#</th><th>Station</th><th class="hide-sm">Owner group</th><th class="n">Paid to turn up</th><th class="n hide-sm">MWh</th><th class="n">£/MWh</th></tr></thead><tbody>
${top.map((r, i) => stRow(r, i, r => `<td class="n"><b>${fmtM(r.off)}</b></td><td class="n hide-sm">${fmtN(r.ov)}</td><td class="n">${r.ov > 0 ? '£' + fmtN(r.oc / r.ov) : '–'}</td>`)).join('')}</tbody></table></div></section>
${down.length ? `<section><h2>Paid to turn down</h2><p class="muted small">Stations NESO paid to reduce output. Turn-down paid in Scotland came to ${fmtM(s.down)}; turn-up in England and Wales to ${fmtM(s.up)}.</p>
<div class="scroll"><table><thead><tr><th class="n">#</th><th>Station</th><th class="hide-sm">Owner group</th><th class="n">Paid to turn down</th><th class="n hide-sm">MWh</th></tr></thead><tbody>
${down.map((r, i) => stRow(r, i, r => `<td class="n"><b>${fmtM(r.bid)}</b></td><td class="n hide-sm">${fmtN(r.bv)}</td>`)).join('')}</tbody></table></div></section>` : ''}
${s.owners.length ? `<section><h2>Owner groups</h2><p class="muted small">Offers by owner group, joint ventures split by stake.</p><div class="scroll"><table><thead><tr><th>Owner group</th><th class="n">Paid to turn up</th><th class="n">Net of bids</th></tr></thead><tbody>
${s.owners.map(o => `<tr><td>${esc(o.n)}</td><td class="n">${fmtM(o.off)}</td><td class="n">${fmtM(o.net)}</td></tr>`).join('')}</tbody></table></div></section>` : ''}
<section><h2>Gas and batteries, carbon and households</h2><ul>
${gb > 0 ? `<li>Of the ${fmtN(gb)} MWh of turn-up taken from gas and batteries, gas provided ${pct(s.gasMWh / gb)} (${fmtM(s.gasGbp)}) and batteries ${pct(s.batMWh / gb)} (${fmtM(s.batGbp)}).</li>` : ''}
${s.ci ? `<li>Carbon intensity averaged ${s.ci.avg} g CO₂ per kWh, from ${s.ci.lo.v} at ${esc(s.ci.lo.t)} to ${s.ci.hi.v} at ${esc(s.ci.hi.t)}.</li>` : ''}
${s.perMWh != null ? `<li>Spread over the ${fmtN(s.demGWh)} GWh that went through the grid, that is about £${s.perMWh.toFixed(2)} per MWh: about ${(s.perMWh * typical(s.D) / 365 / 10).toFixed(1)}p for that day for a home using ${fmtN(typical(s.D))} kWh a year, before VAT.</li>` : ''}</ul>
${s.fail?.length ? `<p class="small muted">Not loaded for this day: ${esc(s.fail.join(', '))}. Figures that depend on them may be low.</p>` : ''}<p class="small muted">Saved ${esc(s.made.replace('T', ' ').replace('Z', ' UTC'))}.</p></section>`;
  const ld = {'@context': 'https://schema.org', '@type': 'Dataset', name: `GB Balancing Mechanism payments, ${dayWords(s.D, true)}`, description: desc, url: `${SITE}/day/${s.D}`, temporalCoverage: s.D, spatialCoverage: 'Great Britain',
    creator: {'@type': 'Organization', name: 'ConstraintIQ', url: SITE}, isBasedOn: 'https://data.elexon.co.uk/bmrs/api/v1', isAccessibleForFree: true};
  return {title, desc, path: `/day/${s.D}`, image: `${SITE}/og/day/${s.D}.png`, head, body, ld};
}

// one station this winter
export function stationPage(x, winter) {
  const W = x.win, series = x.days.slice(-60), mx = Math.max(1, ...series.map(d => Math.max(Math.abs(d[1]), Math.abs(d[2]))));
  const title = `${x.n}: Balancing Mechanism payments this winter · ConstraintIQ`;
  const desc = `${x.n} (${[x.f, GSP[x.r]].filter(Boolean).join(', ')}${x.o ? `; ${x.o}` : ''}) since ${dayWords(winter, true)}: paid ${fmtM(W.off)} to turn up and ${fmtM(W.down)} to turn down. Indicative settlement.`;
  const fig = (n, l) => `<div class="fig"><b>${esc(n)}</b><span>${esc(l)}</span></div>`;
  const head = `<div class="kick">Station · ${esc([x.f, GSP[x.r]].filter(Boolean).join(' · '))}</div><h1>${esc(x.n)}</h1><p class="sub">${esc(x.o ? `Owner group: ${x.o}. ` : '')}${esc(x.l ? `Lead party: ${x.l}. ` : '')}Station code ${esc(x.k)}.</p>
<div class="figs">${fig(fmtM(W.off), `paid to turn up since ${dayWords(winter)}`)}${fig(fmtM(W.down), 'paid to turn down (days NESO paid)')}${fig(fmtM(W.off + W.bid), 'net of bids')}${fig(W.ov > 0 ? '£' + fmtN(W.oc / W.ov) : '–', `per MWh turned up (${fmtN(W.ov)} MWh)`)}</div>
<div class="nav"><a class="btn" href="/?st=st%3A${encodeURIComponent(x.k)}">See it on the dashboard's map</a><a href="/league">League tables</a><a href="/day/">Latest day</a></div>`;
  const B = balancing(londonDay()), did = [W.off >= 1 ? `<b>${esc(fmtM(W.off))}</b> to make more power than it had planned` : '', W.down >= 1 ? `<b>${esc(fmtM(W.down))}</b> to make less` : ''].filter(Boolean);
  const body = plainBox('In plain English', `${did.length ? `Since ${esc(dayWords(winter, true))}, ${esc(x.n)} has been paid ${did.join(' and ')}.` : `${esc(x.n)} has not been paid by NESO since ${esc(dayWords(winter, true))}.`} The payments come from the National Energy System Operator (NESO), which keeps electricity supply and demand matched. They are paid for through electricity bills, by a charge of about £${Math.round(B.year)} this year for a typical home. Money received isn't profit: a power station still has to buy its fuel.`) + `<section><h2>Day by day</h2><p class="muted small">Offers (blue, up) and bids (orange, down) for the last ${series.length} days with any. Hover a bar for its day.</p>
<div class="bar" role="img" aria-label="Daily offers and bids">${series.map(d => `<i title="${esc(dayWords(d[0]))}: offers ${fmtM(d[1])}, bids ${fmtM(d[2])}" style="height:${Math.max(1, Math.abs(d[1]) / mx * 100)}%"></i>`).join('')}</div>
<div class="scroll"><table><thead><tr><th>Day</th><th class="n">Paid to turn up</th><th class="n">Bids</th><th class="n hide-sm">MWh up</th><th class="n hide-sm">MWh down</th></tr></thead><tbody>
${[...x.days].reverse().slice(0, 40).map(d => `<tr><td><a href="/day/${d[0]}">${esc(dayWords(d[0]))}</a></td><td class="n">${fmtM(d[1])}</td><td class="n">${fmtM(d[2])}</td><td class="n hide-sm">${fmtN(d[3])}</td><td class="n hide-sm">${fmtN(d[4])}</td></tr>`).join('')}</tbody></table></div></section>`;
  return shell({title, desc, path: stHref(x.k), head, body});
}
// A station paid on only a few days has too little on its page for a search engine: it stays open to read, out of the results
export const THIN = 10;

// a month: its days added up, with a way into each
export const monthWords = m => new Date(m + '-15T12:00:00Z').toLocaleDateString('en-GB', {month: 'long', year: 'numeric', timeZone: 'UTC'});
export const monthsOf = idx => [...new Set(idx.map(x => x.D.slice(0, 7)))];
export function monthPage(m, idx) {
  const ds = idx.filter(x => x.D.startsWith(m)), ms = monthsOf(idx), i = ms.indexOf(m), sum = f => ds.reduce((a, x) => a + (f(x) || 0), 0), n = ds.length, len = new Date(Date.UTC(+m.slice(0, 4), +m.slice(5), 0)).getUTCDate();
  const tot = sum(x => x.total), off = sum(x => x.off), down = sum(x => x.down), hi = ds.reduce((a, x) => x.total > a.total ? x : a), lo = ds.reduce((a, x) => x.total < a.total ? x : a), name = monthWords(m), part = n < len;
  // the average demand gives each day's electricity: the clocks' 23 and 25-hour days are taken as 24
  const dd = ds.filter(x => x.dem > 0), use = dd.reduce((a, x) => a + x.dem * 24, 0), kwh = typical(ds[0].D), home = use > 0 ? dd.reduce((a, x) => a + x.total, 0) / use * kwh / 1000 * n / 365 : NaN;
  const title = `${name}: what it cost to balance Britain's electricity grid · ConstraintIQ`;
  const desc = `Balancing Great Britain's grid cost ${fmtM(tot)} over ${part ? `the first ${n} days saved for` : 'the'} ${n === len ? `${n} days of ` : ''}${name}. The dearest day was ${dayWords(hi.D)} at ${fmtM(hi.total)}. Every day, with what was paid to turn power up and down.`;
  const fig = (v, l) => `<div class="fig"><b>${esc(v)}</b><span>${esc(l)}</span></div>`, mx = Math.max(1, ...ds.map(x => x.total));
  const head = `<div class="kick">${part ? `${n} of ${len} days` : 'Month'}</div><h1>${esc(name)}: ${esc(fmtM(tot))} to balance Britain's grid</h1><p class="sub">${Number.isFinite(home) ? `About £${home.toFixed(2)} for a typical home's electricity over ${n} days. ` : ''}The dearest day was ${esc(dayWords(hi.D, true))}.</p>
<div class="figs">${fig(fmtM(tot), 'Balancing Mechanism and NESO trades')}${fig(fmtM(tot / n), 'a day, on average')}${fig(fmtM(off), 'paid to turn power up')}${fig(fmtM(down), 'paid to turn power down in Scotland')}</div>
<div class="nav">${ms[i + 1] ? `<a href="/month/${ms[i + 1]}">‹ ${esc(monthWords(ms[i + 1]))}</a>` : ''}${ms[i - 1] ? `<a href="/month/${ms[i - 1]}">${esc(monthWords(ms[i - 1]))} ›</a>` : ''}<a href="${WHY}">Why are energy bills rising?</a><a href="/league">League tables</a></div>`;
  const body = `<section><h2>Day by day</h2><div class="bar" role="img" aria-label="${esc(`Cost each day. Highest ${fmtM(hi.total)} on ${dayWords(hi.D)}, lowest ${fmtM(lo.total)} on ${dayWords(lo.D)}`)}">${[...ds].reverse().map(x => `<i title="${esc(`${dayWords(x.D)}: ${fmtM(x.total)}`)}" style="height:${Math.max(1, x.total / mx * 100).toFixed(0)}%"></i>`).join('')}</div>
<div class="scroll"><table><thead><tr><th>Day</th><th class="n">Cost</th><th class="n">Paid to turn up</th><th class="n hide-sm">Paid to turn down in Scotland</th><th class="hide-sm">Paid most to turn up</th></tr></thead><tbody>${ds.map(x => `<tr><td><a href="/day/${x.D}">${esc(dayWords(x.D))}</a></td><td class="n"><b>${esc(fmtM(x.total))}</b></td><td class="n">${esc(fmtM(x.off))}</td><td class="n hide-sm">${esc(fmtM(x.down))}</td><td class="hide-sm">${x.top ? `<a href="${stHref(x.top.k)}">${esc(x.top.n)}</a>, ${esc(fmtM(x.top.off))}` : '–'}</td></tr>`).join('')}</tbody></table></div>${part ? `<p class="small muted">${n} of the month's ${len} days are saved so far.</p>` : ''}</section>`;
  return shell({title, desc, path: '/month/' + m, head, body});
}

// a plain copy of one of the site's pages (scripts/plain-daily.mjs); without a saved copy, what the page is and a link to it
export const plainPage = (k, x) => shell(plainParts(k, x));
export function plainParts(k, x) {
  const [name, title, desc] = META[k], head = `<div class="kick">${esc(name)}</div><h1>${esc(x?.h1 || title)}</h1>${x?.lede ? `<p class="sub">${esc(x.lede)}</p>` : `<p class="sub">${esc(desc)}</p>`}
${x?.keys?.length ? `<div class="figs">${x.keys.map(f => `<div class="fig"><b>${esc(f.v)}</b><span>${esc(f.l)}${f.s ? `. ${esc(f.s)}` : ''}</span></div>`).join('')}</div>` : ''}
<div class="nav"><a class="btn" href="/?p=${k}">Open the ${x ? 'live ' : ''}page${x && k === 'siting' ? ', with its map and controls' : ''}</a>${k === 'siting' ? '<a href="/?p=siting&amp;ex=1">Follow a worked example</a>' : ''}${k === 'siting' || k === 'pro' ? `<a href="${EXAMPLE}">See an example site report</a><a href="/?p=siting&amp;compare=example">Compare three example sites</a>` : ''}</div>`;
  const body = x ? x.html + `<p class="small muted">Figures saved ${esc(x.made.replace('T', ' ').replace('Z', ' UTC'))}${x.to ? `, with days to ${esc(dayWords(x.to))}` : ''}.</p>` : '';
  return {title: `${title} · ConstraintIQ`, desc, path: PLAIN_PAGES[k], image: x?.card ? `${SITE}/og/page/${k}.png` : undefined, head, body};
}

// where the example site report goes until the daily job has made one
const exampleWait = () => shell({title: 'Example site report · ConstraintIQ', desc: 'A real, dated site report for one place in Great Britain, made with the free pages of ConstraintIQ.', path: EXAMPLE,
  head: '<div class="kick">Where to build</div><h1>The example site report is being made</h1><p class="sub">It is made each day from the latest figures. Please try again soon.</p><div class="nav"><a class="btn" href="/?p=siting">Open Where to build</a></div>', body: ''});

// the league tables
export const leaguePage = L => shell(leagueParts(L));
export function leagueParts(L) {
  const w = L.winter, m = L.month;
  const title = `Who NESO paid most to balance the GB grid: winter ${w.from.slice(0, 4)}/${String(+w.from.slice(0, 4) + 1).slice(2)} · ConstraintIQ`;
  const desc = `The wind farms paid most to turn down since ${dayWords(w.from, true)}, the stations paid most to turn up, and the highest prices per MWh this month, from the Balancing Mechanism. Indicative settlement.`;
  const head = `<div class="kick">League tables · ${w.days} days to ${esc(dayWords(w.to, true))}</div><h1>Who the Balancing Mechanism paid most this winter</h1><p class="sub">Added up from each day's indicative settlement since ${esc(dayWords(w.from, true))}. Updated each morning.</p>`;
  const tbl = (rows, cols, hd) => `<div class="scroll"><table><thead><tr><th class="n">#</th><th>Station</th><th class="hide-sm">Owner group</th>${hd}</tr></thead><tbody>${rows.map((r, i) => stRow(r, i, cols)).join('')}</tbody></table></div>`;
  const body = `<section id="down"><h2>Wind farms paid most to turn down</h2><p class="muted small">Bids NESO paid (days the station's bids came to more than zero), ${esc(dayWords(w.from))} to ${esc(dayWords(w.to))}. The payments don't record a reason; a wind farm's bid price often reflects the subsidy it gives up.</p>
${tbl(w.down, r => `<td class="n"><b>${fmtM(r.down)}</b></td><td class="n hide-sm">${fmtN(r.bv)}</td>`, '<th class="n">Paid to turn down</th><th class="n hide-sm">MWh</th>')}</section>
<section id="up"><h2>Stations paid most to turn up</h2><p class="muted small">Offers, ${esc(dayWords(w.from))} to ${esc(dayWords(w.to))}.</p>
${tbl(w.up, r => `<td class="n"><b>${fmtM(r.off)}</b></td><td class="n hide-sm">${fmtN(r.ov)}</td><td class="n">${r.ov > 0 ? '£' + fmtN(r.oc / r.ov) : '–'}</td>`, '<th class="n">Paid to turn up</th><th class="n hide-sm">MWh</th><th class="n">£/MWh</th>')}</section>
<section id="price"><h2>Highest price per MWh this month</h2><p class="muted small">Stations with 500 MWh or more accepted up, ${esc(dayWords(m.from))} to ${esc(dayWords(m.to))}${m.mid ? `, against a market index averaging £${fmtN(m.mid)}/MWh` : ''}. A high price can reflect a short run, a remote site or a plant's costs.</p>
${tbl(m.price, r => `<td class="n"><b>£${fmtN(r.price)}</b></td><td class="n hide-sm">${m.mid ? (r.price / m.mid).toFixed(1) + '×' : '–'}</td><td class="n">${fmtM(r.oc)}</td>`, '<th class="n">£/MWh</th><th class="n hide-sm">× market</th><th class="n">Paid</th>')}</section>`;
  return {title, desc, path: '/league', head, body};
}

// Every menu page is listed by the address it gives as its own (pageHead): a plain address, /league for the league tables, else
// ?p=. So a new page is listed once it has its row in META. Those have no date: nothing records when their words last changed.
export function sitemap(idx, stations) {
  const u = (p, d) => `<url><loc>${esc(SITE + p)}</loc>${d ? `<lastmod>${d}</lastmod>` : ''}</url>`;
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${u('/', idx[0]?.D)}${u(WHY)}${[...Object.values(PLAIN_PAGES), EXAMPLE].map(p => u(p, idx[0]?.D)).join('')}${u('/league', idx[0]?.D)}${u('/grid-map')}${u('/wind-week')}${Object.keys(META).filter(k => k !== 'owners' && !Object.hasOwn(PLAIN_PAGES, k)).map(k => u('/?p=' + k)).join('')}${monthsOf(idx).map(m => u('/month/' + m, idx.find(x => x.D.startsWith(m)).made?.slice(0, 10))).join('')}${idx.map(x => u('/day/' + x.D, x.made?.slice(0, 10))).join('')}${stations.filter(s => !(s.n_days < THIN)).map(s => u(stHref(s.k), s.last)).join('')}</urlset>`;
}
export function rss(idx) {
  const item = x => `<item><title>${esc(`${dayWords(x.D)}: ${fmtM(x.total)} to balance the grid`)}</title><link>${SITE}/day/${x.D}</link><guid>${SITE}/day/${x.D}</guid><pubDate>${new Date(x.made || x.D).toUTCString()}</pubDate><description>${esc(`NESO paid ${fmtM(x.off)} to turn plant up${x.top ? `, most to ${x.top.n} (${fmtM(x.top.off)})` : ''}, and ${fmtM(x.down)} to turn plant down in Scotland.${x.brief ? ` ${x.brief.h}: ${x.brief.fig}.` : ''} Indicative settlement.`)}</description></item>`;
  return `<?xml version="1.0" encoding="UTF-8"?>\n<rss version="2.0"><channel><title>ConstraintIQ: each day in balancing</title><link>${SITE}/</link><description>Who Great Britain's grid paid to balance it each day, from Elexon and NESO data.</description><language>en-gb</language>${idx.slice(0, 30).map(item).join('')}</channel></rss>`;
}

// security.txt counts as out of date after this: check the address still works, then move it on
export const SECURITY_TXT_ENDS = '2027-12-01';
const PAGE_CSP = "default-src 'none'; style-src 'unsafe-inline'; font-src 'self'; img-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'";

// the routes; null when the path isn't one of these
export async function pages(req, env) {
  const u = new URL(req.url);
  let p = u.pathname;
  if (req.method !== 'GET' && req.method !== 'HEAD') return null;
  const csp = r => { r.headers.set('content-security-policy', PAGE_CSP); return r; };
  if (p === '/robots.txt') return new Response(`User-agent: *\nAllow: /\nDisallow: /proxy/\nSitemap: ${SITE}/sitemap.xml\n`, {headers: {'content-type': 'text/plain; charset=utf-8'}});
  // where to report a security fault (RFC 9116); it asks for a new date at least once a year
  if (p === '/.well-known/security.txt') return new Response(`Contact: mailto:enquiries@constraintiq.uk\nExpires: ${SECURITY_TXT_ENDS}T00:00:00Z\nPreferred-Languages: en\nCanonical: ${SITE}/.well-known/security.txt\n`, {headers: {'content-type': 'text/plain; charset=utf-8', 'cache-control': 'public, max-age=86400'}});
  // the saved days' headlines, for the dashboard's brief
  if (p === '/data/index.json') {
    const idx = await snap(env, '/index.json');
    return new Response(JSON.stringify(idx || []), {headers: {'content-type': 'application/json; charset=utf-8', 'cache-control': 'public, max-age=600'}});
  }
  // this winter by station and the last 30 days by battery, already added up, for League tables and Battery revenue
  // how often each finding held, the wind turned down and the CO₂ of balancing, and what the dashboard opens on: a day's source rows, the last month's day totals and the unit list
  // (and the winter as it stood on a day, for a site report's link: owners/<date>)
  const sv = p.match(/^\/data\/(owners\/\d{4}-\d\d-\d\d|owners|homecost|batteries|skips|findings|carbon|home|light|ref|day\/(\d{4}-\d\d-\d\d))\.json$/);
  if (sv) {
    const r = await snap(env, sv[2] ? `/full/${sv[2]}.json` : `/${sv[1]}.json`, 'raw');
    return new Response(r ? r.body : 'null', {status: r ? 200 : 404, headers: {'content-type': 'application/json; charset=utf-8', 'cache-control': `public, max-age=${r ? 600 : 30}`}});
  }
  if (p === '/day' || p === '/day/') {
    const idx = await snap(env, '/index.json');
    return idx?.length ? Response.redirect(`${u.origin}/day/${idx[0].D}`, 302) : notFound('No days have been saved yet.');
  }
  if (p.replace(/\/$/, '') === WHY) {
    const r = page(shell(whyParts(await snap(env, '/homecost.json').catch(() => null), u.searchParams)));
    r.headers.set('content-security-policy', PAGE_CSP.replace("form-action 'none'", "form-action 'self'"));
    return r;
  }
  let m = p.match(/^\/month\/(\d{4}-\d\d)\/?$/);
  if (m) {
    const idx = await snap(env, '/index.json') || [];
    return csp(idx.some(x => x.D.startsWith(m[1])) ? page(monthPage(m[1], idx)) : notFound(`No days are saved for ${m[1]}: they start in October 2026.`));
  }
  m = p.match(/^\/day\/(\d{4}-\d\d-\d\d)\/?$/);
  if (m) {
    const [s, idx, st] = await Promise.all([snap(env, `/days/${m[1]}.json`), snap(env, '/index.json'), snap(env, '/settled.csv', 'raw').then(r => r ? r.text() : '').catch(() => '')]);
    return csp(s ? page(dayPage(s, idx || [], settledOf(st, m[1]))) : notFound(`No page for ${m[1]} yet: days are saved each morning from 1 October 2026.`));
  }
  m = p.match(/^\/og\/day\/(\d{4}-\d\d-\d\d)\.png$/);
  if (m) {
    const r = await snap(env, `/og/${m[1]}.png`, 'raw');
    if (r) return new Response(r.body, {headers: {'content-type': 'image/png', 'cache-control': 'public, max-age=3600'}});
    return env?.ASSETS ? env.ASSETS.fetch(new Request(new URL('/og.png', u.origin))) : Response.redirect(`${u.origin}/og.png`, 302);
  }
  m = p.match(/^\/station\/([A-Za-z0-9_-]+)\/?$/);
  if (m) {
    const [x, L] = await Promise.all([snap(env, `/stations/${m[1]}.json`), snap(env, '/league.json')]);
    return csp(x ? page(stationPage(x, L?.winter?.from || x.days[0]?.[0]), 200, x.days.length < THIN ? {'x-robots-tag': 'noindex, follow'} : {}) : notFound('No station by that code has been paid this winter.'));
  }
  m = p.match(/^\/og\/page\/([a-z]+)\.png$/);
  if (m && Object.hasOwn(PLAIN_PAGES, m[1])) {
    const r = await snap(env, `/og/page/${m[1]}.png`, 'raw');
    if (r) return new Response(r.body, {headers: {'content-type': 'image/png', 'cache-control': 'public, max-age=3600'}});
    return env?.ASSETS ? env.ASSETS.fetch(new Request(new URL('/og.png', u.origin))) : Response.redirect(`${u.origin}/og.png`, 302);
  }
  const pk = plainKey(p);
  if (pk) {
    const x = await snap(env, `/plain/${pk}.json`);
    return csp(page(plainPage(pk, x), 200, x ? {} : {'cache-control': 'public, max-age=30'}));
  }
  if (p.replace(/\/$/, '') === EXAMPLE) {
    const x = await snap(env, '/plain/example.json');
    return csp(page(x?.html || exampleWait(), 200, x?.html ? {} : {'cache-control': 'public, max-age=30'}));
  }
  if (p === '/league' || p === '/league/') {
    const L = await snap(env, '/league.json');
    return csp(L ? page(leaguePage(L)) : notFound('The league tables have not been made yet.'));
  }
  if (p === '/feed.xml') p = '/rss.xml';
  if (p === '/sitemap.xml' || p === '/rss.xml') {
    const [idx, st] = await Promise.all([snap(env, '/index.json'), p === '/sitemap.xml' ? snap(env, '/stations.json') : null]);
    return new Response(p === '/rss.xml' ? rss(idx || []) : sitemap(idx || [], st || []), {headers: {'content-type': p === '/rss.xml' ? 'application/rss+xml; charset=utf-8' : 'application/xml; charset=utf-8', 'cache-control': 'public, max-age=600'}});
  }
  return null;
}

// What the site's own file says about the page a link opens on, for withPage: null when nothing is known, so the file goes
// out as it is. A day's link carries that day's plain page, and Home the site's own card with the latest day's words and
// figures (home.json).
export async function pageHead(req, env) {
  const D = new URL(req.url).searchParams.get('date'), k = pageOf(req.url);
  const plain = x => x.head + x.body, get = path => snap(env, path).catch(() => null);
  if (k === 'overview' || k === 'day' || !k) {
    const [ix, home, hc] = await Promise.all([get('/index.json'), k ? null : get('/home.json'), k ? null : get('/homecost.json')]), idx = ix || [], x = (isDate(D) && idx.find(d => d.D === D)) || idx[0];
    const og = x && {ogTitle: `${dayWords(x.D)}: ${fmtM(x.total)} to balance Great Britain's grid`, image: `${SITE}/og/day/${x.D}.png`,
      ogDesc: `NESO paid ${fmtM(x.off)} to turn plant up${x.top ? `, most to ${x.top.n}` : ''}, and ${fmtM(x.down)} to turn plant down in Scotland. ConstraintIQ: see where Britain's grid runs out of room.`};
    if (!k) { const day = isDate(home?.D) && home.html ? home : null; const cost = okCost(hc) && {data: hc, line: homeCostLine(hc)}; return og || day || cost ? {...og, image: `${SITE}/og.png`, day, cost} : null; }
    const s = x && await get(`/days/${x.D}.json`), P = s && dayParts(s, idx), [, title, desc] = META[k];
    // a link to one saved day is that day's page; without a date it is always the latest day
    return P && D === x.D ? {title: P.title, desc: P.desc, url: SITE + P.path, plain: plain(P), ...og}
      : {title: `${title} · ConstraintIQ`, desc, url: `${SITE}/?p=${k}`, plain: P ? plain(P) : stub(k), ...og};
  }
  const [name, title, desc] = META[k], base = {title: `${title} · ConstraintIQ`, desc, alt: `ConstraintIQ: ${name}`};
  if (k === 'owners') { const L = await get('/league.json'); if (L) { const P = leagueParts(L); return {...base, url: SITE + P.path, plain: plain(P)}; } }
  if (Object.hasOwn(PLAIN_PAGES, k)) { const P = plainParts(k, await get(`/plain/${k}.json`)); return {...base, url: SITE + P.path, plain: plain(P), image: P.image}; }
  return {...base, url: `${SITE}/?p=${k}`, plain: stub(k)};
}
// a page with no plain copy: what it is, and the pages that have one
const stub = k => `<h1>${esc(META[k][1])}</h1><p>${esc(META[k][2])}</p><p>This page works from live data and needs a browser that runs its script. These can be read without it: <a href="${WHY}">why energy bills are rising</a>, <a href="/day/">the latest day</a>, <a href="/league">league tables</a>, ${Object.entries(PLAIN_PAGES).map(([p, h]) => `<a href="${h}">${esc(META[p][0])}</a>`).join(', ')}.</p>`;
