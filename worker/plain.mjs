// What each of the site's pages is called and says when it is read without running its script: by a search engine, a link
// preview or an AI tool. The site is one file, so the Worker sets the title, description, preview and address of the page
// a link opens on, and puts a plain copy of that page first in the body (withPage). In a browser that runs the script the
// copy is never shown and is taken out at once.
// Every menu page but the Command Centre, Daily settlement and League tables (which have /day and /league) also has a plain
// address of its own (PLAIN_PAGES), written by scripts/plain-daily.mjs from the page itself,
// so their words and figures are the site's own. The daily pages and the league tables are in pages.mjs.
export const PLAIN_PAGES = {siting: '/where-to-build', evidence: '/what-needs-fixing', batteries: '/battery-revenue', checks: '/how-we-check-figures', guide: '/balancing-and-your-bill', bills: '/bill-outlook', pro: '/pro',
  forecasts: '/48h-forecasts', area: '/your-area', insights: '/insights', case: '/case-study', wind: '/wasted-wind', subsidies: '/wind-subsidies', windfarms: '/compare-wind-farms', limits: '/grid-limits', gaslink: '/gas-link',
  live: '/live-grid', compare: '/compare-days', builder: '/dashboard-builder', alerts: '/alerts', europe: '/europe', data: '/data-products', about: '/about', boards: '/visual-dashboards'};
// a real, dated site report for one place, made by the same job, to read before entering anything
export const EXAMPLE = '/example-site-report';
export const plainKey = path => Object.keys(PLAIN_PAGES).find(k => PLAIN_PAGES[k] === path.replace(/\/$/, '')) || null;

// by menu key: [name in the menu, title, description]. A new page needs a row (the tests check).
export const META = {
  overview: ['Command Centre', "Command Centre: what it cost to balance Britain's grid, day by day", "What NESO paid to balance Great Britain's electricity grid on a day, who was paid, where on the map, and what lined up with it: boundaries, wind forecasts and prices."],
  boards: ['Visual dashboards', "Visual dashboards: energy bills, batteries, wind and grid in charts", 'Five dashboards of charts and maps for Great Britain: household energy bills, battery earnings, the balancing market, wind turned down, and projects in your council.'],
  live: ['Live grid', "Live grid: Britain's power flows, boundaries and NESO's instructions now", "A live map of Great Britain's grid: generation and interconnectors every five minutes, plant NESO has just told to turn up or down, and how close the main boundaries are forecast to come to their limits."],
  day: ['Daily settlement', 'Daily settlement: who NESO paid to turn up and down, by station', "Every payment in Great Britain's Balancing Mechanism on a day: by station, owner group, fuel and half-hour, with prices, volumes and the plant paid to turn down."],
  forecasts: ['48h forecasts', '48h forecasts: demand, wind, solar and margin for Great Britain', "The next 48 hours of demand, wind, solar and spare margin for Great Britain, with tested ranges, how good each forecast has been, and the site's own demand model opened up."],
  siting: ['Where to build', 'Where to build battery storage in Great Britain, region by region', 'Where NESO pays plant to turn down and up, the battery storage built and planned in each of the 14 grid regions, the connection queue, and what batteries earn. For battery and site developers.'],
  batteries: ['Battery revenue', "Battery revenue: what Great Britain's grid batteries earned, per MW", 'What each battery in the Balancing Mechanism earned over the last 30 days, per MW: balancing payments, response and reserve, and an estimate of wholesale trading.'],
  owners: ['League tables', 'League tables: which owners and stations NESO paid most', 'Owner groups and stations ranked by what NESO paid them to turn up and down, with joint ventures split by stake.'],
  area: ['Your area', "Your area: energy projects in every council area", 'Solar, wind, battery and other energy projects built, consented and in planning in each of Great Britain\'s 350 council areas, on a map, with what NESO paid nearby.'],
  insights: ['Insights', 'Insights: findings on GB grid constraint costs and batteries', 'Written findings from Great Britain\'s balancing data: who was paid to turn down in Scotland, what balancing cost over 12 months, what batteries earned and how good the forecasts are.'],
  subsidies: ['Wind subsidies', 'Wind subsidies: what Contracts for Difference paid British wind farms', 'What British wind farms on Contracts for Difference were paid, or paid back, this winter, farm by farm, beside what NESO paid them to generate less, with the farms whose contracts have not started.'],
  bills: ['Bill outlook', 'Bill outlook: a British home\'s electricity bill to 2031/32', 'An illustration of one home\'s electricity bill, year by year and cost by cost: wholesale, networks, grid constraint costs, the Sizewell C levy and other schemes, with sources.'],
  windfarms: ['Compare wind farms', 'Compare wind farms: output, subsidy and turn-down, farm by farm', 'British wind farms side by side for the same dates: size, owner, subsidy, metered output, load factor, and what NESO paid each one to generate less.'],
  limits: ['Grid limits', 'Grid limits: GB transmission boundary limits, day by day', 'How much power NESO said could cross each main boundary of Great Britain\'s transmission grid, such as Scotland to England, day by day, against its usual level.'],
  wind: ['Wasted wind', "Wasted wind: how much of Britain's wind power is turned down, and its CO₂", 'How much wind power is turned down (curtailed) on the Great Britain grid this winter, day by day, and an estimate of the CO₂ of the gas and other plant turned up and down.'],
  evidence: ['What needs fixing', "What needs fixing: six findings on GB grid balancing and constraint costs", 'Six findings on grid constraint costs, gas, high prices and household bills in Great Britain: what was observed, where, how often, what it cost, and what the data can\'t show.'],
  guide: ['Balancing and your bill', 'Balancing and your bill: how GB grid constraint costs reach households', "A plain guide to how the cost of constraints and balancing on Great Britain's grid reaches a household electricity bill, with a calculator, the BSUoS rates and the price cap."],
  gaslink: ['Gas link', "Gas link: how closely Britain's power price follows gas", 'How closely the Great Britain power price has followed the price of gas since 2019, and how the plan to weaken the link is going.'],
  case: ['Case study', "Case study: 64% of Seagreen wind farm's planned power was turned down", 'One real case on Great Britain\'s transmission grid, from start to finish: what happened at Seagreen offshore wind farm over 86 days, what lined up with it, and a test of grid links, flexible demand and batteries.'],
  checks: ['How we check figures', 'How we check figures: from Elexon\'s records to this site', "Follow one figure from Elexon's records to ConstraintIQ and repeat it yourself. What is checked automatically, matched by hand, estimated, missing and corrected."],
  compare: ['Compare days', 'Compare days: balancing payments across days, winters and events', "Set days or two periods side by side: what NESO paid to balance Great Britain's grid, who was paid, and where the change came from."],
  builder: ['Dashboard builder', 'Dashboard builder: your own view of the balancing data', 'Build and share dashboards from ConstraintIQ\'s Great Britain balancing data, with starter boards for traders, battery operators and developers.'],
  alerts: ['Alerts', 'Alerts: watch GB balancing costs, stations and batteries', 'Set up your own checks on Great Britain\'s balancing costs, stations, owner groups, batteries and planning, kept in your browser.'],
  europe: ['Europe', 'Europe: power prices, generation and flows in 45 zones', "One market day across Europe's bidding zones: day-ahead prices, generation by fuel, demand, flows and outages, using your own free ENTSO-E token."],
  data: ['Data products', 'Data products: the balancing data behind every chart', 'Every chart and table on ConstraintIQ as a described data product, with a data catalogue, a dictionary, calculations, sources and how fresh each one is.'],
  about: ['About', 'About ConstraintIQ: who runs it, sources, privacy and terms', 'Who runs ConstraintIQ, a site on GB grid constraint and balancing costs, where its data comes from, what it keeps about visitors, how to ask for a correction, and the terms of use.'],
  pro: ['Pro', 'ConstraintIQ Pro: a forecast of when NESO turns plant down and up', 'A three-day forecast of NESO\'s turn-down and turn-up by GB region and three-hour block, planned for teams running batteries and flexible sites. Coming soon: see a sample and its test results.']
};
// the site's own menu (index.html, #pgTabs), for the pages that have no script; a test checks the two agree
export const MENU = [['Today', ['overview', 'boards', 'live', 'day', 'forecasts']], ['Opportunities', ['siting', 'batteries', 'owners', 'area']],
  ['Explained', ['why', 'insights', 'case', 'wind', 'subsidies', 'windfarms', 'limits', 'evidence', 'guide', 'bills', 'gaslink', 'checks']],
  ['Tools and data', ['compare', 'builder', 'alerts', 'europe', 'data', 'about']]];
const ALIAS = {battrev: 'batteries', products: 'data', product: 'data', gas: 'gaslink', forecast: 'forecasts'};
// what opens the Command Centre when no page is named; the page's own start-up script has the same list
const DAY_KEYS = ['date', 'thr', 'flag', 'map', 'st', 'lens', 'tab'];

// the page a link opens on, by menu key; null for Home and anything the site doesn't have
export function pageOf(url) {
  const q = new URL(url).searchParams, p = q.get('p');
  const k = p ? ALIAS[p] || p : DAY_KEYS.some(x => q.has(x)) ? 'overview' : null;
  return k && Object.hasOwn(META, k) ? k : null;
}

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
// The page's file with its head set to x {title, desc, url, image} and its plain copy x.plain (HTML) first in the body.
// Only the head is searched, not the whole file, and every value goes in through a function, so a £ or $ in it is kept.
// x.day {D, html, slides} is Home's card for the latest day, put where the page says it is loading (the page checks the date,
// hm-day), and the opening flight's views, put in their empty place.
// x.cost {data, line} is what grid constraints cost a home (homecost.json), for Home's card on bills.
const WAIT = /<div class="hmday hmwait">.*?<\/div>/;
export function withPage(html, x) {
  const cut = html.search(/<body[^>]*>/); if (cut < 0) return html;
  const tag = html.slice(cut, html.indexOf('>', cut) + 1);
  let head = html.slice(0, cut);
  const attr = (re, v) => { if (v) head = head.replace(re, (_, a) => a + esc(v) + '"'); };
  if (x.title) head = head.replace(/<title>[^<]*<\/title>/, () => `<title>${esc(x.title)}</title>`);
  attr(/(<meta name="description" content=")[^"]*"/, x.desc);
  attr(/(<meta property="og:title" content=")[^"]*"/, x.ogTitle || x.title);
  attr(/(<meta property="og:description" content=")[^"]*"/, x.ogDesc || x.desc);
  attr(/(<meta property="og:url" content=")[^"]*"/, x.url);
  attr(/(<meta property="og:image" content=")[^"]*"/, x.image);
  attr(/(<meta property="og:image:alt" content=")[^"]*"/, x.alt);
  attr(/(<link rel="canonical" href=")[^"]*"/, x.url);
  let body = html.slice(cut + tag.length);
  if (x.day?.html) {
    const m = WAIT.exec(body);
    if (m) { body = `${body.slice(0, m.index)}<div class="hmday hmsent">${x.day.html}</div>${body.slice(m.index + m[0].length)}`; attr(/(<meta name="hm-day" content=")[^"]*"/, x.day.D); }
    if (x.day.slides) body = body.replace('<div id="hmMap"></div>', () => `<div id="hmMap">${x.day.slides}</div>`);
  }
  if (x.cost) body = body.replace('<p class="lede" id="hmCost" data-cost=""></p>', () => `<p class="lede" id="hmCost" data-cost="${esc(JSON.stringify(x.cost.data))}">${esc(x.cost.line)}</p>`);
  return head + tag + (x.plain ? `\n<article id="plain">${x.plain}</article>` : '') + body;
}
