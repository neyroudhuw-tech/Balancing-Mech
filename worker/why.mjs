// "Why are my energy bills rising?" (/why-are-energy-bills-rising): a plain page for households, written for the words people
// search for. Every figure is worked out here from Ofgem's price cap and NESO's balancing rates (bill-data.mjs) and from what
// NESO says constraints cost (homecost.json, saved by the daily job), so a new cap or a new day changes the words too.
// It runs no script: the calculator is a form that asks for the page again with the two figures in its address.
import {CAPS, BSUOS} from './bill-data.mjs';
export const WHY = '/why-are-energy-bills-rising';
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
const date = (D, o = {day: 'numeric', month: 'long', year: 'numeric'}) => new Date(D + 'T12:00:00Z').toLocaleDateString('en-GB', {...o, timeZone: 'UTC'});
const gbp = v => '£' + Math.round(Math.abs(v)).toLocaleString('en-GB'), n0 = v => Math.round(v).toLocaleString('en-GB');
const bn = v => v >= 1e9 ? `£${(v / 1e9).toFixed(2)} billion` : `£${n0(v / 1e6)} million`;
const pct = v => Math.round(Math.abs(v) * 100) + '%', p1 = v => v.toFixed(1) + 'p';
export const londonDay = (now = new Date()) => now.toLocaleDateString('en-CA', {timeZone: 'Europe/London'});

// the cap in force on a day and the one before it; after the last one held, the last one
export function capsOn(D) { let i = CAPS.findIndex(c => c.from <= D && c.to >= D); if (i < 1) i = CAPS.length - 1; return {now: CAPS[i], was: CAPS[i - 1], stale: CAPS[i].to < D}; }
// Ofgem's typical electricity use in the cap in force
export const typical = D => capsOn(D).now.elec.kwh;
// the balancing charge for a home's electricity, a year at the rate on a day, before VAT; NaN where no rate is held
const rateOn = D => BSUOS.findLast(r => r.from <= D);
export function balancing(D, kwh = typical(D)) {
  const now = rateOn(D), next = BSUOS.find(r => r.from > D), i = next ? BSUOS.indexOf(next) : -1, pair = i >= 0 && next.from.slice(5) === '04-01' && BSUOS[i + 1] ? [next, BSUOS[i + 1]] : null;
  // a year from April is half at each of its two rates, as is the year the day falls in
  const y = +D.slice(0, 4) - (D.slice(5) < '04-01'), own = [`${y}-04-01`, `${y}-10-01`].map(f => BSUOS.find(r => r.from === f)), avg = a => kwh / 1000 * (a[0].r + a[1].r) / 2;
  return {rate: now?.r, year: own.every(Boolean) ? avg(own) : now ? kwh / 1000 * now.r : NaN, next: pair ? {from: next.from, year: avg(pair)} : null};
}
// a home's share of what NESO spent on constraints, over the days in the file: its electricity × cost ÷ demand
export const share = (x, kwh) => x && x.consMWh > 0 ? x.cons / x.consMWh * kwh / 1000 : NaN;
export const okCost = c => c?.v === 1 && c.cons > 0 && c.consMWh > 0 && /^\d{4}-\d\d-\d\d$/.test(c.to) ? c : null;
// Home's sentence, put in the page as it is sent (withPage)
export const homeCostLine = (c, D = londonDay()) => okCost(c) ? `Grid constraints cost ${bn(c.cons)} in the 12 months to ${date(c.to)}: about ${gbp(share(c, typical(D)))} for a typical home's electricity.` : '';

// What is known about one cap that the workbook doesn't say. Add a row with each new cap; without one the page leaves it out.
const NOTES = {'2027-01-01': {head: [1723, 2166], why: 'Energy UK, which represents energy companies, puts the rise in gas prices down to the conflict in the Middle East (<a href="https://www.energy-uk.org.uk/wp-content/uploads/2026/11/Energy-UK-presentation-price-cap-January-2027.pdf">its breakdown of the cap</a>).'}};
const PARTS = [['wholesale', 'The energy itself (wholesale)'], ['network', 'Pipes, wires and balancing'], ['policy', 'Government schemes'], ['supplier', 'Supplier costs and profit'], ['vat', 'VAT']];
const both = (c, k) => c.elec[k] + c.gas[k];
// a year's bill at a cap, for a home's own use; no gas use means no gas standing charge
export const billAt = (c, e, g) => (e > 0 ? (c.elec.unit * e + c.elec.sc * 365) / 100 : 0) + (g > 0 ? (c.gas.unit * g + c.gas.sc * 365) / 100 : 0);
const use = (q, k, d) => { const t = q.get(k); if (t == null || t.trim() === '') return d; const v = Number(t); return Number.isFinite(v) && v >= 0 && v <= 100000 ? Math.round(v) : NaN; };

export function whyParts(cost, q = new URLSearchParams(), D = londonDay()) {
  const c = okCost(cost), {now, was, stale} = capsOn(D), note = NOTES[now.from], T = both(now, 'bill'), T0 = both(was, 'bill'), d = T - T0, up = d > 0, flat = Math.abs(d / T0) < .01;
  const same = now.elec.kwh === was.elec.kwh && now.gas.kwh === was.gas.kwh, ch = PARTS.map(([k, l]) => ({k, l, a: both(was, k), b: both(now, k)})).map(x => ({...x, d: x.b - x.a}));
  const top = [...ch].sort((a, b) => (b.d - a.d) * (up ? 1 : -1))[0], ws = ch[0], nw = ch[1], sh = top.d / d, kwh = now.elec.kwh, B = balancing(D, kwh), home = share(c, kwh);
  const level = note ? note.head[1] : Math.round(T), m = date(now.from, {month: 'long', year: 'numeric'}), dir = flat ? 'barely changed' : up ? 'rose' : 'fell';
  const title = `Why are my energy bills ${flat || !up ? 'so high' : 'going up'}? ${m} price cap explained`;
  const lead = {wholesale: 'the price of the energy itself', network: 'the cost of pipes, wires and balancing', policy: 'government schemes', supplier: 'supplier costs', vat: 'VAT'}[top.k];
  const desc = `Ofgem's price cap ${dir} ${flat ? '' : pct(d / T0) + ' '}on ${date(now.from)}${flat ? '' : `, mostly because of ${lead}`}. What changed, what grid constraints add to a British home's bill, and a calculator for your own.`;
  const fig = (v, l) => `<div class="fig"><b>${v}</b><span>${l}</span></div>`;
  const head = `<div class="kick">Your energy bill, explained</div><h1>Why are my energy bills ${flat || !up ? 'so high' : 'rising'}?</h1>
<p class="sub">${flat ? `The price cap barely changed on ${date(now.from)}.` : `${up ? 'Mostly because' : 'They fell in the latest price cap, mostly because'} ${lead} went ${up ? 'up' : 'down'}. ${top.k === 'wholesale' ? `That was ${pct(sh)} of the change in Ofgem's price cap on ${date(now.from)}.` : ''}`}${c ? ` Running out of room on the electricity grid adds to bills too: about ${gbp(home)} a year for a typical home.` : ''}</p>
<div class="figs">${fig(gbp(level), `a year: a typical home's gas and electricity at the price cap from ${date(now.from)}`)}${fig(`${up ? '+' : '−'}${gbp(note ? note.head[1] - note.head[0] : d)}`, `a year, against the cap before (${up ? 'up' : 'down'} ${pct(d / T0)})`)}${c ? fig(gbp(home), `a typical home's share of grid constraint costs, 12 months to ${date(c.to)}`) : ''}${fig(gbp(B.year), 'of a typical bill this year (April to March) pays to balance the grid, constraints included')}</div>
<div class="nav"><a class="btn" href="#yours">Work out your own</a><a href="#grid">What the grid adds</a><a href="#next">What happens next</a></div>`;
  const big = Math.max(...ch.map(x => Math.abs(x.d)), 1), chg = v => Math.abs(v) < .5 ? 'no change' : `${v > 0 ? '+' : '−'}${gbp(v)}`;
  const changed = `<section id="changed"><h2>What changed on ${esc(date(now.from))}?</h2>
<p>Ofgem's price cap limits what suppliers can charge for each unit of gas and electricity on a standard tariff. ${flat ? 'It barely moved this time.' : `For a typical home it ${dir} by about ${gbp(d)} a year, and ${gbp(top.d)} of that was ${lead}.`} ${Math.abs(nw.d) < 5 ? 'The part that pays for the pipes, wires and balancing the grid hardly moved.' : ''}</p>
<div class="scroll"><table><thead><tr><th>What the bill pays for</th><th class="n">Before</th><th class="n">Now</th><th class="n">Change</th><th class="hide-sm" style="width:28%"></th></tr></thead><tbody>${ch.map(x => `<tr><td>${x.l}</td><td class="n">${gbp(x.a)}</td><td class="n">${gbp(x.b)}</td><td class="n"><b>${chg(x.d)}</b></td><td class="hide-sm"><i class="wb" style="width:${(Math.abs(x.d) / big * 100).toFixed(0)}%"></i></td></tr>`).join('')}
<tr><td><b>Total a year</b></td><td class="n"><b>${gbp(T0)}</b></td><td class="n"><b>${gbp(T)}</b></td><td class="n"><b>${chg(d)}</b></td><td class="hide-sm"></td></tr></tbody></table></div>
<p class="muted small">Direct Debit, gas and electricity, ${n0(kwh)} kWh of electricity and ${n0(now.gas.kwh)} kWh of gas a year${same ? '' : `; the earlier cap used ${n0(was.elec.kwh)} and ${n0(was.gas.kwh)}, so the two are not like for like`}. ${note ? `Ofgem's headline of ${gbp(level)} includes a small adjustment between payment methods that its breakdown leaves out.` : ''}</p>
${top.k === 'wholesale' && up ? `<h3>Why did wholesale energy go up?</h3><p>Gas got dearer. ${note?.why || ''} Gas heats most homes, and it also feeds into electricity: gas power stations are often the last ones needed to meet demand, so the electricity price tends to follow the gas price. <a href="/?p=gaslink">See how closely the two move</a>.</p>` : ''}
<h3>Is it the standing charge?</h3><p>${Math.abs(now.elec.sc - was.elec.sc) + Math.abs(now.gas.sc - was.gas.sc) < 2 ? 'No, not this time.' : 'Partly.'} The daily standing charge went from ${p1(was.elec.sc)} to ${p1(now.elec.sc)} for electricity and from ${p1(was.gas.sc)} to ${p1(now.gas.sc)} for gas. The price of each unit went from ${p1(was.elec.unit)} to ${p1(now.elec.unit)} for electricity and from ${p1(was.gas.unit)} to ${p1(now.gas.unit)} for gas.</p></section>`;
  const M = (c?.months || []).filter((x, i, a) => x[3] >= 25 || i === a.length - 1 && x[3] >= 7).slice(-12), mm = Math.max(1, ...M.map(x => x[1]));
  const grid = `<section id="grid"><h2>How much does the electricity grid add to my bill?</h2>
<p>A lot of Britain's wind power is made in Scotland, and much of the demand is in England. When the lines between them are full, the National Energy System Operator (NESO) pays for less power on one side, often from wind farms, and more on the other, often from gas power stations. These are called <b>constraint costs</b>.</p>
${c ? `<p><b>They came to ${bn(c.cons)} in the 12 months to ${date(c.to)}. Shared out by electricity used, that is about ${gbp(home)} for a typical home.</b>${c.fy && c.was ? ` From ${date(c.fy.from, {day: 'numeric', month: 'long'})} to ${date(c.fy.to, {day: 'numeric', month: 'long'})} ${c.fy.to.slice(0, 4)} they came to ${bn(c.fy.cons)}, against ${bn(c.was.cons)} over the same dates a year before.` : ''}</p>
${M.length > 3 ? `<h3>Constraint costs by month</h3><div class="mbars" role="img" aria-label="${esc(M.map(x => `${date(x[0] + '-01', {month: 'long', year: 'numeric'})} £${n0(x[1] / 1e6)}m`).join(', '))}">${M.map(x => `<span><b>${n0(x[1] / 1e6)}</b><i style="height:${(x[1] / mm * 110).toFixed(0)}px"></i><em>${date(x[0] + '-01', {month: 'short'})}</em></span>`).join('')}</div><p class="muted small">£ million, all of Great Britain, as NESO first published it. ${M.at(-1)[3] < 28 ? `${date(M.at(-1)[0] + '-01', {month: 'long'})} has ${M.at(-1)[3]} days so far.` : ''}</p>` : ''}` : ''}
<h3>Do I pay that straight away?</h3><p>No. NESO recovers the cost of balancing the grid, constraints included, through a charge that is fixed in advance and sits in the price of each unit of electricity, not in the standing charge. For a typical home it is about <b>${gbp(B.year)}</b> this year (April to March).${B.next ? ` NESO's published rates put it at about <b>${gbp(B.next.year)}</b> for the year from ${date(B.next.from)}.` : ''}</p>
<p><a href="/?p=guide">Balancing and your bill, in full</a> · <a href="/league">Who was paid most this winter</a> · <a href="/day/">What the grid cost on the latest day</a></p></section>`;
  const e = use(q, 'elec', kwh), g = use(q, 'gas', now.gas.kwh), ok = Number.isFinite(e) && Number.isFinite(g) && e + g > 0, mine = ok && [billAt(was, e, g), billAt(now, e, g)], mb = ok && balancing(D, e), asked = q.has('elec') || q.has('gas');
  const yours = `<section id="yours"><h2>What does it mean for my home?</h2>
<form class="cf" action="${WHY}#yours" method="get"><label>Electricity a year, kWh<input type="number" name="elec" min="0" max="100000" step="1" inputmode="numeric" value="${Number.isFinite(e) ? e : kwh}"></label><label>Gas a year, kWh (0 if you have none)<input type="number" name="gas" min="0" max="100000" step="1" inputmode="numeric" value="${Number.isFinite(g) ? g : now.gas.kwh}"></label><button>Work it out</button></form>
${ok ? `<div class="res"><div><b>${gbp(mine[1])}</b><span>a year at the cap from ${date(now.from)}</span></div><div><b>${mine[1] >= mine[0] ? '+' : '−'}${gbp(mine[1] - mine[0])}</b><span>a year, against the cap before</span></div>${e > 0 && Number.isFinite(mb.year) ? `<div><b>${gbp(mb.year)}</b><span>of this year's bill (April to March) pays to balance the grid${mb.next ? `; about ${gbp(mb.next.year)} from ${date(mb.next.from, {month: 'long', year: 'numeric'})}` : ''}</span></div>` : ''}${c && e > 0 ? `<div><b>${gbp(share(c, e))}</b><span>your share of the last 12 months' constraint costs</span></div>` : ''}</div>` : `<p><b>Enter your use in kWh, from 0 to 100,000, for at least one of the two.</b></p>`}
<p class="muted small">${asked ? 'For the use you entered' : 'For a typical home'}, paying by Direct Debit at Ofgem's average rates for Great Britain. Rates vary by region, and a fixed tariff has its own. Your yearly use is on your bill. What you enter isn't kept.</p></section>`;
  const next = `<section id="next"><h2>What happens next?</h2><ul>
<li>${stale ? `The last price cap held here ran to ${date(now.to)}; the newer one is on its way.` : `This price cap runs to ${date(now.to)}. Ofgem sets a new one every three months.`}</li>
${B.next ? `<li>The balancing charge ${B.next.year > B.year ? 'goes up' : 'goes down'} on ${date(B.next.from)}, from about ${gbp(B.year)} to about ${gbp(B.next.year)} a year for a typical home.${B.next.from === '2027-04-01' ? ' That includes making up a shortfall from this year. The government has <a href="https://www.neso.energy/document/392031/download">asked NESO</a> to seek to spread it over five years, so this may change.' : ''}</li>` : ''}
<li>More lines between Scotland and England should bring constraint costs down, but building them costs money too. <a href="/?p=bills">See an illustration of an electricity bill to 2031/32, cost by cost</a>.</li></ul></section>`;
  const qa = [['Are wind farms paid to switch off?', `Yes, when more power is being made than the lines can carry away. NESO also pays other power stations to make up the difference. <a href="/?p=wind">How much wind power is turned down</a>.`],
    ['Are grid constraints the main reason bills went up?', flat || top.k === 'network' ? 'Look at the table above: it shows how much each part of the bill changed.' : `No. In this price cap the biggest change was ${lead}. ${c ? `Constraints cost about ${gbp(home)} a year for a typical home, beside a bill of ${gbp(level)}.` : ''}`],
    ['Does this cover Northern Ireland?', 'No. Northern Ireland has its own electricity market and no price cap from Ofgem. Everything here is for England, Scotland and Wales.']];
  const body = `<style>h3{font:600 17px/1.3 "Space Grotesk",system-ui,sans-serif;margin:20px 0 4px}.wb{display:block;height:12px;border-radius:3px;background:var(--bid);min-width:2px}.mbars{display:flex;gap:4px;align-items:flex-end;margin:14px 0 4px}.mbars span{flex:1;min-width:0;text-align:center;font-size:12px}.mbars b,.mbars em{display:block;font-style:normal}.mbars i{display:block;background:var(--bid);border-radius:3px 3px 0 0;margin:2px 0 4px}
.cf{display:flex;flex-wrap:wrap;gap:14px;align-items:flex-end;margin:12px 0}.cf label{font-size:14px;color:var(--ink2)}.cf input{display:block;margin-top:4px;font:600 18px Inter,system-ui,sans-serif;padding:10px 12px;border:1px solid #7d8b84;border-radius:10px;width:190px;max-width:100%;color:var(--ink);background:#fff}.cf button{font:600 16px Inter,system-ui,sans-serif;background:#007a47;color:#fff;border:0;border-radius:10px;padding:13px 18px;cursor:pointer}
.res{display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:10px;margin:14px 0}.res div{background:#eafaf2;border-radius:12px;padding:12px 14px}.res b{display:block;font:600 26px "Space Grotesk",system-ui,sans-serif;color:#0a4a35}.res span{font-size:14px;color:var(--ink2)}</style>
${changed}${grid}${yours}${next}<section id="questions"><h2>Common questions</h2>${qa.map(([a, b]) => `<h3>${a}</h3><p>${b}</p>`).join('')}</section>
<section id="sources"><h2>Where these figures come from</h2><ul class="small"><li>The bill and its parts: Ofgem's <a href="https://www.ofgem.gov.uk/energy-regulation/domestic-and-non-domestic/energy-pricing-rules/energy-price-cap/energy-price-cap-default-tariff-levels">price cap workbook</a>, Direct Debit, Great Britain average.</li>
<li>Constraint costs: NESO's <a href="https://www.neso.energy/data-portal/daily-balancing-costs-balancing-services-use-system">daily balancing costs</a>, published a few days behind. A home's share is its electricity × the cost ÷ all the electricity used, from Elexon's demand data. It is an estimate of what was spent, not a line on your bill.</li>
<li>The balancing charge: NESO's published rates (<a href="https://www.neso.energy/document/375086/download">2026/27</a>, <a href="https://www.neso.energy/document/392011/download">2027/28</a>), half a year at each, before VAT.</li></ul></section>`;
  const ld = {'@context': 'https://schema.org', '@type': 'Article', headline: `Why are my energy bills ${flat || !up ? 'so high' : 'rising'}?`, description: desc, url: 'https://constraintiq.uk' + WHY, inLanguage: 'en-GB', datePublished: '2027-01-01',
    dateModified: [now.from, c?.made?.slice(0, 10) || '', '2027-01-01'].sort().at(-1), author: {'@type': 'Organization', name: 'ConstraintIQ', url: 'https://constraintiq.uk'}, publisher: {'@type': 'Organization', name: 'ConstraintIQ', url: 'https://constraintiq.uk'}};
  return {title: `${title} · ConstraintIQ`, desc, path: WHY, head, body, ld};
}
