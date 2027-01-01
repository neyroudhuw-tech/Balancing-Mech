// The plain copies of seven of the site's pages (PLAIN_PAGES in worker/plain.mjs), for search engines, link previews and AI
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
// earlier copy. About a minute; What needs fixing comes last because NESO's cost queries can be slow.
import {readFileSync, writeFileSync, mkdirSync, existsSync} from 'node:fs';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {EXAMPLE, META, PLAIN_PAGES} from '../worker/plain.mjs';
import {warn, findBrowser, drawCard, pageCardHtml} from './snapshot-daily.mjs';

export const PLAIN_V = 1;
const ORIGIN = 'https://constraintiq.uk', RAW = /^https:\/\/raw\.githubusercontent\.com\/neyroudhuw-tech\/balancing-mech\/snapshots\//i;
// each page: its element, what must be there before it is read, what should be (else an earlier copy is kept for up to
// KEEP_DAYS), what to leave out: parts (drop) and whole sections by a heading, its id or first words (cut), and buttons
// whose words are the content (asText)
const KEEP_DAYS = 3;
export const PAGES = {
  siting: {el: '#pgSiting', must: '#sitRegT table', should: ['#c24T table'], drop: '.scrbox,.sbxcall,p:has([data-ex])', cut: ['#sitMapH', '#simSec', '#sitCurt']},
  batteries: {el: '#pgBattRev', must: '#brStreams table', should: ['#brSkipT table'], drop: '#brDl', cut: ['#brCmp', 'Revenue over time'], keys: [0, 3, 4]},
  checks: {el: '#pgChecks', must: '#ckHand', should: ['#ckSet'], asText: '#ckEst button'},
  guide: {el: '#pgGuide', must: '#gSplit table', should: ['#gDay .gbig'], drop: '.ptoc,.garrow,.gtech,#gCalc,#gBillF,#gDay,#gOut', cut: ['Month by month']},
  bills: {el: '#pgBills', must: '#blYears', drop: '.blset', cut: ['#blAsk'], keys: [0, 1, 3]},
  pro: {el: '#pgPro', must: '#pvExBody .excards', drop: '#pvFilm'},
  evidence: {el: '#pgEvidence', must: '#ev2 .evseen', should: ['#ev1 .evseen', '#ev5 .evseen', '#evWatch table'], drop: '#evDl,#evChk,#evG2,.evreg'}
};
// never part of a plain copy: controls, drawings, maps and what the page itself hides
const NEVER = 'svg,canvas,video,script,style,nav,form,button,input,select,textarea,label,dialog,[hidden],.vh,.icbar,.icread,.icdet,.mapbox,.mlegend,.fig-box,.phart,.legend,.pchips,.ctrl,.cctabs,.btnrow,.status,.prog,.kick';
const INLINE = new Set(['A', 'ABBR', 'B', 'BR', 'CODE', 'DFN', 'EM', 'I', 'SMALL', 'SPAN', 'STRONG', 'SUB', 'SUP', 'TIME', 'U', 'WBR']);
const WAITING = /^(Loading|Getting|Working out|Adding up)\b[^.]*…$/;
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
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
    if (n.classList.contains('dq')) return ` (${esc(words(n).toLowerCase())})`;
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
  const c = el.cloneNode(true), h1 = c.querySelector('h1'), lede = c.querySelector('.lede');
  const keys = [...c.querySelector('.keys')?.querySelectorAll('.mfig') || []].map(f => ({l: tidyKey(f.children[0]), v: words(f.children[1]), s: f.children[2] ? words(f.children[2]) : ''}));
  const x = {v: PLAIN_V, made: at.toISOString().slice(0, 16) + 'Z', h1: h1 ? words(h1) : '', lede: lede ? words(lede) : '', keys};
  lede?.remove(); c.querySelector('.keys')?.remove();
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
  const T = {noProxy: true, costs: true, watch: true, c24: true, skips: true, settled: true};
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
    $(`#side [data-key="${k}"]`).click();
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
    const x = {...readPage($(S.el), S), to};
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
