// The plain copies of the site's menu pages (PLAIN_PAGES in worker/plain.mjs), for search engines, link previews and AI
// tools, which don't run the page's script. Opens app/index.html in jsdom at each page, on the figures the daily job has
// just saved in the folder, and writes down what the page says: plain/<page>.json, with a link preview card
// (og/page/<page>.png). So the words and figures are the page's own, and nothing is written twice.
//
// With Where to build it also makes the example site report (plain/example.json, served at /example-site-report): the
// report that page gives for one place (EXREP in the page), as a file of its own.
//
//   node scripts/plain-daily.mjs <folder> [page…]
//
// It also saves what grid constraints cost a home (homecost.json), for Home and the page on rising bills (worker/why.mjs).
//
// .github/workflows/snapshot.yml runs it after the other files are made. A page that doesn't finish loading keeps its
// earlier copy. About two minutes; What needs fixing and Insights come last because NESO's cost queries can be slow.
// The Command Centre, Daily settlement and League tables have plain pages already (pages.mjs: /day and /league).
import {readFileSync, writeFileSync, mkdirSync, existsSync} from 'node:fs';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {EXAMPLE, META, PLAIN_PAGES} from '../worker/plain.mjs';
import {warn, findBrowser, drawCard, pageCardHtml} from './snapshot-daily.mjs';

export const PLAIN_V = 1;
const ORIGIN = 'https://constraintiq.uk', RAW = /^https:\/\/raw\.githubusercontent\.com\/neyroudhuw-tech\/balancing-mech\/snapshots\//i;
// each page: its element, what must be there before it is read, what should be (else an earlier copy is kept for up to
// KEEP_DAYS), what to leave out: parts (drop) and whole sections by a heading, its id or first words (cut), and buttons
// whose words are the content (asText); only takes those parts of a shared page; open, prep and gather are the page's own steps
const KEEP_DAYS = 3;
export const PAGES = {
  siting: {el: '#pgSiting', must: '#sitRegT table', should: ['#c24T table'], drop: '.scrbox,.sbxcall,p:has([data-ex])', cut: ['#sitMapH', '#simSec', '#sitCurt']},
  batteries: {el: '#pgBattRev', must: '#brStreams table', should: ['#brSkipT table'], drop: '#brDl', cut: ['#brCmp', 'Revenue over time'], keys: [0, 3, 4]},
  checks: {el: '#pgChecks', must: '#ckHand', should: ['#ckSet'], asText: '#ckEst button'},
  guide: {el: '#pgGuide', must: '#gSplit table', should: ['#gDay .gbig'], drop: '.ptoc,.garrow,.gtech,#gCalc,#gBillF,#gDay,#gOut', cut: ['Month by month']},
  bills: {el: '#pgBills', must: '#blYears', drop: '.blset', cut: ['#blAsk'], keys: [0, 1, 3]},
  pro: {el: '#pgPro', must: '#pvExBody .excards', drop: '#pvFilm'},
  forecasts: {el: '#pgForecasts', must: '#rngNo', should: ['#fcAcc ~ .scroll table'], drop: '#f48Rec,#rngNo,[data-fold="rng"],#fcAcc ~ .btnrow', cut: ['Forecast against actual'], prep: c => { c.querySelector('.fcrisk')?.remove(); for (const p of c.querySelectorAll('p')) if (/^(Demand loads|Not loaded)/.test(words(p))) p.remove(); }},
  area: {el: '#pgArea', must: '#arSide .mfig', drop: '#arX>:not(:has(#arSide)):not(#arSide),#arSide h2,#arSide>p,#arSaved,.arrank', prep: prepArea},
  case: {el: '#pgCase', must: '#cs1', drop: '#csFilm,.csn,.csnav,#csFix,figcaption,p>[data-asset]'},
  wind: {el: '#pgWind', must: '#wwTabH'},
  subsidies: {el: '#pgSubs', must: '#cfFarm', drop: '.cfk,.cfb,#cfDays', cut: ['Since the first wind contracts']},
  windfarms: {el: '#pgFarms', must: '#wfTab', drop: '[data-wfdrop],thead [data-asset]'},
  limits: {el: '#pgLimits', must: '#lmList', drop: '.lmax'},
  gaslink: {el: '#pgGas', must: '#pgGas table', should: ['#glBal ~ .scroll table']},
  boards: {el: '#pgBoards', must: '#vzTop .kpi', gather: gatherBoards},
  live: {el: '#pgData', only: '#viewPh,#mapSec', must: '#liveBar .lvb li', prep: prepLive},
  compare: {el: '#pgData', only: '#viewPh,#cmpSec', must: '#cmp tbody tr', drop: '#cmpActs,#cmpStatus,#cmpSec .head', open: d => d.querySelector('[data-cmppre="7"]').click(), prep: c => { for (const p of c.querySelectorAll('#cmp2 p')) if (/^This period/.test(words(p))) p.remove(); }},
  builder: {el: '#pgBuild', must: '#pgBuild h1', drop: '#pgBuild p:not(.lede)', cut: ['Ask for tiles', 'Claude API'], prep: (c, T) => add(c, 'Dashboards to start from', Object.entries(T.BLD_TPL).map(([n, t]) => [n, t.map(x => x.title).join('; ')]))},
  alerts: {el: '#pgAlerts', must: '#pgAlerts h1', cut: ['Your alerts', 'History'], prep: (c, T) => add(c, 'What an alert can watch', Object.values(T.AL_TYPES).map(t => [t.n, t.what]))},
  europe: {el: '#pgEurope', must: '#pgEurope h1', drop: '#euKey,#euKeys,#euUmm,#euUmm+p', prep: prepEurope},
  data: {el: '#pgProducts', must: '.pcard', drop: 'p:has(>#specBtn)', prep: prepData},
  about: {el: '#pgAbout', must: '#pgAbout h1', prep: c => { for (const p of c.querySelectorAll('p')) if (/^Further down/.test(words(p))) p.remove(); }},
  evidence: {el: '#pgEvidence', must: '#ev2 .evseen', should: ['#ev1 .evseen', '#ev5 .evseen', '#evWatch table'], drop: '#evDl,#evChk,#evG2,.evreg,p:has([data-regbr])'},
  insights: {el: '#pgInsights', must: '.inspiece', gather: gatherInsights}
};

// ---- what a page needs done to its copy (c) before it is read, where its words are in buttons, charts or menus
// a section of its own: a heading and a list of [name, words, link]
function add(c, h, rows, intro) {
  const d = c.ownerDocument, s = d.createElement('section');
  s.innerHTML = `<h2>${esc(h)}</h2>${intro ? `<p>${esc(intro)}</p>` : ''}<ul>${rows.map(([n, w, u]) => `<li>${u ? `<a href="${esc(u)}">${esc(n)}</a>` : `<b>${esc(n)}</b>`}${w ? `: ${esc(w)}` : ''}</li>`).join('')}</ul>`;
  c.append(s); return s;
}
// every council with a project, where the page's own table stops at the largest
function prepArea(c, T) {
  c.querySelector('.arfigs')?.classList.add('keys');
  for (const h of c.querySelectorAll('#arSide h3')) if (/^Councils with the most/.test(words(h))) h.remove();
  for (const p of c.querySelectorAll('p')) if (/^Projects and the stations NESO paid show/.test(words(p))) p.textContent = words(p).replace(/^[^.]*\. /, '');
  const top = [...c.querySelectorAll('#arBelow h2')].find(h => words(h).startsWith('Councils with the most')), tb = top?.parentElement.querySelector('table tbody'); if (!tb) return;
  const all = T.areaTotals().filter(t => t.a + t.p + t.o + t.c_ > 0).sort((a, b) => b.a + b.p - a.a - a.p);
  const mw = v => v >= 1000 ? (v / 1000).toLocaleString('en-GB', {minimumFractionDigits: 1, maximumFractionDigits: 1}) + ' GW' : Math.round(v) + ' MW';
  tb.innerHTML = all.map(t => `<tr><td><a href="?p=area&amp;area=${encodeURIComponent(t.c)}">${esc(t.c)}</a></td>${[t.o, t.c_, t.a, t.p, t.batt].map(v => `<td class="num">${mw(v)}</td>`).join('')}</tr>`).join('');
  top.textContent = 'Every council, most consented and planned first';
  const p = top.nextElementSibling; p.textContent = words(p).replace(/^Choose one to see its projects\. /, '');
}
// the live map's figures as they were when the copy was made, never called live
function prepLive(c, T) {
  const bar = c.querySelector('#liveBar'), at = words(bar.querySelector('.lvtop .muted')).match(/^(.*?), updated (\d\d:\d\d)/);
  const gen = [...bar.querySelectorAll('.lvrow:not(.muted)>span')].map(x => [words(x).replace(words(x.querySelector('b')), '').trim(), words(x.querySelector('b'))]).filter(x => x[0] !== 'Frequency' && !/^Frequency/.test(x[0]));
  const lim = [...bar.querySelectorAll('.lvb li')].map(x => { const b = words(x.querySelector('b')), t = words(x).slice(b.length).trim(), i = t.indexOf(': '); return [t.slice(0, i), `${b} of its limit. ${t.slice(i + 2)}`]; });
  const warn = [...bar.querySelectorAll('.lvw li')].map(x => [words(x.querySelector('b')), words(x).slice(words(x.querySelector('b')).length).trim()]);
  const note = [...bar.querySelectorAll('.lvmore .muted')].map(words).find(x => /day-ahead forecast/.test(x)) || '';
  const grid = [...c.querySelectorAll('#gridMapLnk')][0]; c.querySelector('#mapSec').replaceWith(grid);
  const when = at ? `${at[2]} on ${at[1]}` : 'the time this copy was made';
  add(c, `What was generating at ${when}`, gen, 'The live page has the latest figures, every five minutes.');
  add(c, 'How full the main boundaries were forecast to be', lim, note);
  if (warn.length) add(c, 'System warnings in the 24 hours before', warn);
}
// with no day loaded, what the page shows and the zones it covers
function prepEurope(c) {
  const z = c.querySelector('#euZone'), h = [...z.querySelectorAll('h3')].map(words).filter(x => !/not available$/.test(x)), names = [...c.querySelectorAll('#euZoneSel option')].map(words);
  z.remove();
  for (const p of c.querySelectorAll('p,div')) if (/^Load a day/.test(words(p))) p.remove();
  for (const p of c.querySelectorAll('p')) if (/^Data: ENTSO-E/.test(words(p))) p.textContent = words(p).replace(/ National sources and credits:.*$/, '');
  add(c, 'One zone in detail', h.map(x => [x]));
  add(c, `The ${names.length} zones`, names.map(x => [x]));
}
function prepData(c) {
  for (const g of c.querySelectorAll('.pcards')) {
    const u = c.ownerDocument.createElement('ul');
    u.innerHTML = [...g.querySelectorAll('.pcard')].map(b => `<li><a href="?p=product&amp;prod=${encodeURIComponent(b.dataset.prod)}">${esc(words(b.querySelector('b')))}</a>: ${esc(words(b.querySelector('.about')))}</li>`).join('');
    g.replaceWith(u);
  }
}
// Insights shows one piece at a time: each is opened in turn. The thought pieces, whose figures don't change, go in whole;
// the rest as their title and summary, with a link. A piece whose data isn't loaded is left out.
// the five boards: each one's figures and the names of its pictures, in words
async function gatherBoards(d, until) {
  const out = d.createElement('div'), h = d.createElement('h1'); h.textContent = 'Visual dashboards'; out.append(h);
  for (const k of ['bill', 'batt', 'market', 'wind', 'area']) {
    d.querySelector(`[data-vzgo="b:${k}"]`).click();
    await until(() => d.querySelector(`[data-vzb="${k}"]`) && !d.querySelector('#vzBody .vzn[role=status]') && !/…/.test(words(d.querySelector('#vzTop .kpis'))), 60e3);
    const top = d.querySelector('#vzTop'), when = words(top.querySelector('.vzd')), t = [...d.querySelectorAll('#vzBody .vzt h2')].map(x => words(x));
    const rows = [...top.querySelectorAll('.kpi')].map(x => [words(x.querySelector('.kl')), words(x.querySelector('.kn'))]).filter(([, v]) => v && v !== '…' && v !== '–');
    add(out, words(top.querySelector('h1')), rows, `${when ? when + '. ' : ''}Charts and maps: ${t.join('; ')}.`);
  }
  return out;
}
async function gatherInsights(d, until) {
  const out = d.querySelector('#pgInsights').cloneNode(true), body = out.querySelector('#insBody'), list = out.querySelector('#filmList'), ul = d.createElement('ul');
  ul.innerHTML = [...list.querySelectorAll('.film')].map(b => `<li><a href="?p=insights&amp;film=${esc(b.dataset.film)}">${esc(words(b.querySelector('b')))}</a>: ${esc(words(b.querySelector('.small')))}</li>`).join('');
  list.replaceWith(ul);
  const now = [], whole = [], ids = [...d.querySelectorAll('#insBody [data-ins]')].map(b => b.dataset.ins);
  for (const id of ids) {
    d.querySelector(`#insBody [data-ins="${id}"]`).click();
    const ready = () => d.querySelector(`#insBody [data-ins="${id}"][aria-selected="true"]`) && d.querySelector('.inspiece .stand');
    if (!ready()) { if (id === 'week') d.querySelector('[data-ins-act="week"]')?.click(); await until(ready, id === 'week' ? 60e3 : 3e3); }
    if (!ready()) continue;
    const a = d.querySelector('.inspiece').cloneNode(true), t = words(a.querySelector('h2')), st = a.querySelector('.stand'); st.querySelector('.small')?.remove();
    if (/thought/i.test(words(a.querySelector('.kick')))) whole.push([a, t]); else now.push([t, words(st), '?p=insights&ins=' + id]);
  }
  body.textContent = '';
  if (now.length) add(body, 'The latest findings', now);
  for (const [a] of whole) {
    for (const h of [...a.querySelectorAll('h3')]) if (/^(Relevant charts|Related pages|Reproduce it)/.test(words(h))) { let n = h.nextElementSibling; h.remove(); while (n && n.tagName !== 'H3') { const x = n.nextElementSibling; n.remove(); n = x; } }
    for (const e of a.querySelectorAll('.frfilm')) e.remove();
    a.querySelector('.keys')?.classList.remove('keys'); // its own figures, not the page's
    const s = d.createElement('section'); s.append(...a.childNodes); body.append(s);
  }
  return out;
}

// never part of a plain copy: controls, drawings, maps and what the page itself hides
const NEVER = 'svg,canvas,video,script,style,nav,form,button,input,select,textarea,label,dialog,[hidden],.vh,.icbar,.icread,.icdet,.mapbox,.mlegend,.fig-box,.phart,.legend,.pchips,.ctrl,.cctabs,.btnrow,.status,.prog,.kick';
const INLINE = new Set(['A', 'ABBR', 'B', 'BR', 'CODE', 'DFN', 'EM', 'I', 'SMALL', 'SPAN', 'STRONG', 'SUB', 'SUP', 'TIME', 'U', 'WBR']);
const WAITING = /^(Loading|Getting|Working out|Adding up)\b[^.]*…$/;
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
// what to press on the live page, which a copy has nothing to press for
const TOLD = /\s*\b(Choose a (test|boundary|zone)|Filter the map|Click a (zone|row))\b[^.]*\.(?=\s|$)/g;
const words = el => el.textContent.replace(/\s+/g, ' ').trim();

// where a link in the page goes in the plain copy: another plain page where there is one, else the site's own page
export function plainHref(h) {
  if (h === EXAMPLE) return h;
  if (/^(https:\/\/|mailto:)/.test(h || '')) return h;
  const q = /^\/?\?/.test(h || '') ? new URLSearchParams(h.slice(h.indexOf('?')).split('#')[0]) : null;
  if (!q) return null;
  const p = q.get('p');
  return Object.hasOwn(PLAIN_PAGES, p) && [...q].length === 1 ? PLAIN_PAGES[p] : '/?' + q;
}

function untold(el) {
  for (const n of el.childNodes) if (n.nodeType === 3) { const t = n.data.replace(TOLD, ''); if (t !== n.data) n.data = t; } else if (n.nodeType === 1) untold(n);
}

// A page's element as plain HTML: headings, paragraphs, lists, tables and links, everything escaped here. The element is
// changed (parts are taken out), so give it a copy.
export function plainOf(root, {drop = '', cut = [], asText = ''} = {}) {
  for (const s of cut) {
    const h = s[0] === '#' ? root.querySelector(s) : [...root.querySelectorAll('h2,h3')].find(x => words(x).startsWith(s)), top = h && (/^H\d$/.test(h.tagName) ? h : h.previousElementSibling); if (!top) continue;
    const lv = +top.tagName[1]; let n = top.nextElementSibling;
    while (n && !(/^H\d$/.test(n.tagName) && +n.tagName[1] <= lv) && !n.matches('section,article')) { const x = n.nextElementSibling; n.remove(); n = x; }
    top.remove();
  }
  if (drop) for (const e of root.querySelectorAll(drop)) e.remove();
  if (asText) for (const e of root.querySelectorAll(asText)) e.replaceWith(root.ownerDocument.createTextNode(words(e)));
  // a name or a column heading that is a button, and bars drawn beside their figures
  for (const b of root.querySelectorAll('td:first-child>button.linkbtn,th button,p button.linkbtn')) if (!/›$/.test(words(b)) && !b.dataset.calc && !(b.parentElement.tagName === 'P' && words(b) === words(b.parentElement))) b.replaceWith(root.ownerDocument.createTextNode(words(b).replace(/ [▲▼]$/, '')));
  for (const g of root.querySelectorAll('.pbars,.arbars,.arrank,.lmstrip')) {
    const u = root.ownerDocument.createElement('ul'), R = g.matches('.pbars') ? [...g.querySelectorAll(':scope>.l')].map(l => [words(l), words(l.nextElementSibling.nextElementSibling)]) : [...g.querySelectorAll(g.matches('.arrank') ? 'li>button' : 'li,button[data-lmg]')].map(x => [...x.children].map(words).filter(Boolean));
    u.innerHTML = R.map(([l, v]) => `<li>${esc(l)}: <b>${esc(v)}</b></li>`).join(''); g.replaceWith(u);
  }
  // a table's "Show all" button says how many rows there are; its hidden rows go, so the copy says so too
  for (const b of root.querySelectorAll('button[data-more]')) {
    const n = b.closest('.btnrow'), all = [...root.querySelectorAll(`[data-more-of="${b.dataset.more}"]`)];
    const p = root.ownerDocument.createElement('p');
    p.className = 'muted'; p.textContent = `The first ${b.dataset.total - all.length} of ${b.dataset.total} ${b.dataset.what}; the rest are on the live page.`;
    if (all.length) n?.before(p);
  }
  for (const e of root.querySelectorAll(NEVER)) e.remove();
  const inline = n => {
    if (n.nodeType === 3) return esc(n.data.replace(/\s+/g, ' '));
    if (n.nodeType !== 1) return '';
    const t = n.tagName, x = [...n.childNodes].map(inline).join('');
    if (t === 'BR') return ' ';
    // a station's code sits beside its name with only a margin between them
    if (n.matches('span.code') && x.trim()) return ` ${x.trim()} `;
    if (n.matches('.dsst')) return `<b>${x}:</b>`;
    if (n.classList.contains('dq')) { const q = esc(words(n).toLowerCase()); return words(n) === words(n.parentElement) || /\b(is|are)\s*$/.test(n.previousSibling?.textContent || '') ? ` ${q}` : ` (${q})`; }
    if (!x.trim()) return x && ' ';
    if (t === 'B' || t === 'STRONG') return `<b>${x}</b>`;
    if (t === 'A') { const h = plainHref(n.getAttribute('href')); return h ? `<a href="${esc(h)}">${x}</a>` : x; }
    return INLINE.has(t) ? x : ` ${x} `;
  };
  // spaces closed up, buttons side by side told apart, a label that repeats the word before it left out, and nothing at all
  // where only separators are left
  const tidy = s => { const x = s.replace(/\s+/g, ' ').replace(/<\/a> ?(?=<a )/g, '</a> · ').replace(/ ([.,;:)])/g, '$1').replace(/(estimate\)?) \(estimated\)/gi, '$1').trim(); return /^[·\s]*$/.test(x) ? '' : x; };
  const isInline = n => n.nodeType === 3 || n.nodeType !== 1 || INLINE.has(n.tagName) && ![...n.querySelectorAll('*')].some(e => !INLINE.has(e.tagName));
  const cell = c => {
    const parts = []; let run = '';
    for (const n of c.childNodes) if (isInline(n)) run += inline(n); else { parts.push(run); run = ''; parts.push(inline(n)); }
    return [...parts, run].map(tidy).filter(Boolean).join('<br>');
  };
  const table = t => {
    const rows = [...t.rows].map(r => ({head: r.parentElement.tagName === 'THEAD', c: [...r.cells].map(c => ({x: cell(c), span: c.colSpan, th: c.tagName === 'TH', n: c.matches('.num,.n')}))}));
    // a column with nothing in it held buttons
    const even = rows.every(r => r.c.length === rows[0].c.length), keep = even && rows.length > 1 ? rows[0].c.map((_, i) => rows.some(r => !r.head && r.c[i].x)) : null;
    const tr = r => `<tr>${r.c.filter((_, i) => !keep || keep[i]).map(c => { const g = c.th ? 'th' : 'td'; return `<${g}${c.span > 1 ? ` colspan="${c.span}"` : ''}${c.n ? ' class="n"' : ''}>${c.x}</${g}>`; }).join('')}</tr>`;
    const h = rows.filter(r => r.head), b = rows.filter(r => !r.head && r.c.some(c => c.x));
    return b.length ? `<div class="scroll"><table>${h.length ? `<thead>${h.map(tr).join('')}</thead>` : ''}<tbody>${b.map(tr).join('')}</tbody></table></div>` : '';
  };
  const block = el => {
    let out = '', run = '';
    const flush = () => { const x = tidy(run); run = ''; if (x && !WAITING.test(x.replace(/<[^>]*>/g, ''))) out += `<p>${x}</p>\n`; };
    for (const n of el.childNodes) {
      if (isInline(n)) { run += inline(n); continue; }
      flush();
      const t = n.tagName;
      if (t === 'H1') continue;
      if (/^H[2-6]$/.test(t)) { const x = [...n.childNodes].map(c => tidy(inline(c))).filter(Boolean).reduce((a, b) => a + (!a ? '' : /[,.:;–-]$/.test(a) || !n.matches('h4') ? ' ' : ', ') + b, ''); if (x) out += `<${t.toLowerCase()}>${x}</${t.toLowerCase()}>\n`; }
      else if (t === 'P' || t === 'FIGCAPTION' || t === 'BLOCKQUOTE') { const x = tidy(inline(n)); if (x && !WAITING.test(x.replace(/<[^>]*>/g, ''))) out += `<p${n.matches('.muted,.small') ? ' class="muted small"' : ''}>${x}</p>\n`; }
      else if (t === 'UL' || t === 'OL') { const li = [...n.children].map(c => [...c.childNodes].every(isInline) ? tidy(inline(c)) : block(c)).filter(Boolean); if (li.length) { const l = t === 'UL' || li.every(x => /^<h\d>\d/.test(x)) ? 'ul' : 'ol'; out += `<${l}>${li.map(x => `<li>${x}</li>`).join('')}</${l}>\n`; } }
      else if (t === 'TABLE') out += table(n);
      else if (t === 'SUMMARY') { const x = tidy(inline(n)); if (x) out += `<h3>${x}</h3>\n`; }
      else if (n.matches('.mfig,.gcard,.kpi')) { const x = [...n.children].map(c => tidy(inline(c))).filter(Boolean).join('. ').replace(/\.\. /g, '. '); if (x) out += `<p>${x}</p>\n`; }
      else out += block(n);
    }
    flush();
    return out;
  };
  // a heading with nothing left under it says nothing
  let html = block(root), was;
  do { was = html; html = html.replace(/<h([2-6])>(?:(?!<\/h\1>).)*<\/h\1>\n(?=(?:<h([2-6])>|$))/g, (m, a, b) => b && +b > +a ? m : ''); } while (html !== was);
  return html;
}

// a figure's name, with its status label in brackets
const tidyKey = e => { const q = e.querySelector('.dq'), t = q ? ` (${words(q).toLowerCase()})` : ''; q?.remove(); return words(e) + t; };
// what a page says: its headline, opening line, first figures and the rest
export function readPage(el, spec, at = new Date()) {
  const c = el.cloneNode(true); untold(c);
  const h1 = c.querySelector('h1'), lede = c.querySelector('.lede');
  const box = c.querySelector('.keys') || c.querySelector('.ph .kpis');
  const keys = [...box?.querySelectorAll('.mfig,.kpi') || []].map(f => ({l: tidyKey(f.children[0]), v: words(f.children[1]), s: f.children[2] ? words(f.children[2]) : ''}));
  const x = {v: PLAIN_V, made: at.toISOString().slice(0, 16) + 'Z', h1: h1 ? words(h1) : '', lede: lede ? words(lede) : '', keys};
  lede?.remove(); box?.remove();
  x.html = '<section>' + plainOf(c, spec).trim() + '</section>';
  return x;
}

// The example site report as a page: the report as it downloads, with what a search engine and a link preview need.
export function examplePage(html, place) {
  const t = `Example battery site report: ${place} | ConstraintIQ`, d = `A real, dated report for battery developers on one place in Great Britain, ${place}: what NESO paid nearby, batteries built and planned, the connection queue, battery revenue and what the data can't show. Free to make for any place.`;
  return html.replace(/<title>[^<]*<\/title>/, () => `<title>${esc(t)}</title><meta name="description" content="${esc(d)}"><link rel="canonical" href="${ORIGIN}${EXAMPLE}"><link rel="icon" href="data:,">
<meta property="og:type" content="article"><meta property="og:title" content="${esc(t)}"><meta property="og:description" content="${esc(d)}"><meta property="og:url" content="${ORIGIN}${EXAMPLE}"><meta property="og:image" content="${ORIGIN}/og/page/siting.png">`);
}

async function main(folder, only) {
  const {JSDOM, VirtualConsole} = await import('jsdom'), {IDBFactory} = await import('fake-indexeddb');
  const list = only.length ? only : Object.keys(PAGES), out = join(folder, 'plain'), cards = join(folder, 'og', 'page');
  mkdirSync(out, {recursive: true}); mkdirSync(cards, {recursive: true});
  const html = readFileSync(new URL('../app/index.html', import.meta.url), 'utf8');
  const local = p => { const f = join(folder, p); return existsSync(f) ? new Response(readFileSync(f), {headers: {'content-type': 'application/json'}}) : new Response('null', {status: 404}); };
  const vc = new VirtualConsole();
  vc.on('error', m => process.stderr.write('page: ' + String(m).slice(0, 200) + '\n'));
  const T = {noProxy: true, costs: true, watch: true, c24: true, skips: true, settled: true, f48: true, ranges: true, cfd: true, farms: true, limits: true, gas: true};
  const dom = new JSDOM(html, {url: `${ORIGIN}/?p=${list[0]}`, runScripts: 'dangerously', pretendToBeVisual: true, virtualConsole: vc, beforeParse(w) {
    w.__bmwTest = T;
    w.ResizeObserver = class { observe() {} disconnect() {} };
    w.indexedDB = new IDBFactory();
    w.AbortController = AbortController; w.AbortSignal = AbortSignal; w.scrollTo = () => {};
    // the site's own saved files, and anything else on the snapshots branch, come from the folder; nothing is sent to the site
    w.fetch = async (u, i) => {
      const x = new URL(u, ORIGIN + '/');
      if (x.origin === ORIGIN) { const m = x.pathname.match(/^\/data\/(day\/)?([\w-]+\.json)$/); return m ? local((m[1] ? 'full/' : '') + m[2]) : new Response('', {status: 404}); }
      if (RAW.test(x.href)) { const p = x.href.replace(RAW, ''); if (existsSync(join(folder, p))) return local(p); }
      return fetch(x.href, i);
    };
  }});
  const w = dom.window, d = w.document, $ = s => d.querySelector(s);
  const until = async (f, ms) => { const t = Date.now(); while (!f()) { if (Date.now() - t > ms) return false; await new Promise(r => setTimeout(r, 200)); } return true; };
  if (!await until(() => d.readyState === 'complete' && T.MODEL?.() && !$('#go').disabled, 5 * 60e3)) throw new Error('the page did not load a day');
  const browser = findBrowser(), land = T.GB?.land, fonts = new URL('../app/fonts', import.meta.url).href, to = T.MODEL().D;
  let n = 0;
  for (const k of list) {
    const S = PAGES[k], f = join(out, k + '.json'), was = existsSync(f) ? JSON.parse(readFileSync(f, 'utf8')) : null;
    $(`#side [data-key="${k}"]`).click(); S.open?.(d);
    const ready = await until(() => $(S.el) && !$(S.el).hidden && $(S.must), 90e3);
    if (!ready) { warn(`${META[k][0]}: the page did not load, so its plain copy was ${was ? 'kept as it was' : 'not made'}`); continue; }
    const short = [];
    await until(() => { short.length = 0; short.push(...(S.should || []).filter(s => !$(s))); return !short.length; }, 150e3);
    if (short.length) {
      const old = was && Date.now() - Date.parse(was.made) > KEEP_DAYS * 864e5;
      warn(`${META[k][0]}: ${short.join(', ')} did not load${was && !old ? ', so the earlier plain copy was kept' : ', so its plain copy leaves it out'}`);
      if (was && !old) continue;
    }
    await new Promise(r => setTimeout(r, 400));
    let el, x;
    try { el = S.gather ? await S.gather(d, until) : $(S.el).cloneNode(true);
      if (S.only) { const box = d.createElement('div'); box.append(...el.querySelectorAll(S.only)); el = box; }
      S.prep?.(el, T);
      x = {...readPage(el, S), to};
    } catch (e) { warn(`${META[k][0]}: its plain copy failed (${e.message})${was ? ', so the earlier one was kept' : ''}`); continue; }
    if (browser) try {
      drawCard(browser, pageCardHtml({name: META[k][0], h1: x.h1, path: PLAIN_PAGES[k], keys: (S.keys || [0, 1, 2]).map(i => x.keys[i]).filter(Boolean).map(q => [q.v, q.l])}, land, fonts), join(cards, k + '.png'));
    } catch (e) { warn(`${META[k][0]}: its preview card failed (${e.message})`); }
    x.card = existsSync(join(cards, k + '.png'));
    writeFileSync(f, JSON.stringify(x)); n++;
    if (k === 'siting') {
      // the report needs the 30 days of battery revenue as well, which this page asks for a moment after it opens
      let R = null; await until(() => { try { R = T.exampleReport(); } catch (e) { process.stderr.write('example report: ' + e.message + '\n'); } return R; }, 60e3);
      if (R) { writeFileSync(join(out, 'example.json'), JSON.stringify({v: PLAIN_V, made: x.made, to, html: examplePage(R, T.EXREP.label)})); console.log(`Example site report: ${(R.length / 1024).toFixed(0)} KB`); }
      else warn(`The example site report was not made: battery revenue did not load${existsSync(join(out, 'example.json')) ? ', so the earlier one was kept' : ''}`);
    }
    console.log(`${META[k][0]}: ${x.html.replace(/<[^>]*>/g, ' ').split(/\s+/).length} words, ${(x.html.length / 1024).toFixed(0)} KB`);
  }
  // a year of NESO's constraint costs for a typical home; What needs fixing has loaded them by now. Without them the earlier file stays
  await until(() => T.COSTS.d || T.COSTS.err, 120e3);
  const hc = T.homeCost(); if (hc) { writeFileSync(join(folder, 'homecost.json'), JSON.stringify(hc)); console.log(`Constraint costs: £${(hc.cons / 1e9).toFixed(2)}bn to ${hc.to}`); } else warn('NESO\'s constraint costs did not load, so the cost per home was kept as it was');
  console.log(`Saved ${n} of ${list.length} plain pages in ${out}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [folder, ...only] = process.argv.slice(2);
  if (!folder || only.some(k => !Object.hasOwn(PAGES, k))) { console.error(`Usage: node scripts/plain-daily.mjs <folder> [${Object.keys(PAGES).join(' | ')}…]`); process.exit(1); }
  main(folder, only).then(() => process.exit(0), e => { console.error(e); process.exit(1); });
}
