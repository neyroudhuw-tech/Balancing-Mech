// Runs app/index.html in jsdom against a fake Elexon API, so the page can be checked
// without a network connection or a window. Run with: npm test
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {JSDOM, VirtualConsole} from 'jsdom';
import {IDBFactory} from 'fake-indexeddb';
import {sync} from '../scripts/sync-owners.mjs';
import {sync as syncLocations} from '../scripts/sync-locations.mjs';
import {sync as syncConfig} from '../scripts/sync-config.mjs';
import {sync as syncBatteries} from '../scripts/sync-batteries.mjs';
import {mergeChanges} from '../scripts/admin-write.mjs';

const html = readFileSync(new URL('../app/index.html', import.meta.url), 'utf8');
const API = 'https://data.elexon.co.uk/bmrs/api/v1';

// A handful of units covering: a 50/50 JV, a lead-party fallback, an unmapped battery and a 4-way JV
const REF = [
  ['T_SEAB-1', 'SEAB-1', 'Seabank 1', 'CCGT', 'Seabank Power Limited'],
  ['T_PEHE-1', 'PEHE-1', 'Peterhead 1', 'CCGT', 'SSE Thermal Generation'],
  ['T_DIDCB5', 'DIDCB5', 'Didcot B 5', 'CCGT', 'RWE Generation UK plc'],
  ['T_GYAR-1', 'GYAR-1', 'Great Yarmouth', 'CCGT', 'RWE Generation UK plc'],
  ['E_TESLB-1', 'TESLB-1', 'Some BESS', 'OTHER', 'Tesla Motors Limited'],
  ['T_MOWEO-1', 'MOWEO-1', 'Moray East 1', 'WIND', 'Moray Offshore Windfarm East'],
  ['I_EAD-FRAN1', 'EAD-FRAN1', 'IFA France', '', 'Some Trader', 'FRANCE'],   // reference only: no cashflows
].map(u => ({elexonBmUnit: u[0], nationalGridBmUnit: u[1], bmUnitName: u[2], fuelType: u[3], leadPartyName: u[4],
  transmissionLossFactor: 0.98, gspGroupId: u[5] ? null : '_N', interconnectorId: u[5] || null, bmUnitType: u[5] ? 'I' : 'T'}));
const dayN = D => +D.slice(8, 10);
const OFFER = D => ({'T_SEAB-1': 1e6 * dayN(D), 'T_PEHE-1': 1e5, 'T_DIDCB5': 5e5, 'T_GYAR-1': 2e5, 'E_TESLB-1': 3e4});
const BID = () => ({'T_PEHE-1': -4e5, 'T_DIDCB5': -1e4, 'E_TESLB-1': -2e4, 'T_MOWEO-1': -6e5});

// Live view: one settlement period around "now". Seabank is instructed 100 MW above its plan,
// Moray East 200 MW below; France is importing 1,000 MW and NSL exporting 700 MW.
const NESO_ROWS = [{'Constraint Group': 'SCOTEX', Limit_MW: 5000, Flow_MW: '6000', d: '2026-11-28T23:30:00'}, {'Constraint Group': 'FLOWSTH', Limit_MW: 10000, Flow_MW: '5000'}];
const liveIso = min => new Date(Date.now() + min * 60e3).toISOString().slice(0, 19) + 'Z';
function fakeLive(path, counts) {
  if (path.startsWith('/datasets/FUELINST')) {
    counts.fuelinst = (counts.fuelinst || 0) + 1;
    const t = liveIso(-5);
    return [['WIND', 10000], ['CCGT', 5000], ['NUCLEAR', 4000], ['INTFR', 1000], ['INTNSL', -700]].map(([fuelType, generation]) => ({startTime: t, fuelType, generation}));
  }
  if (path.startsWith('/datasets/BOALF')) {
    const seg = (bmUnit, ngu, level, n) => ({bmUnit, nationalGridBmUnit: ngu, settlementDate: '2026-11-28', settlementPeriodFrom: 20, timeFrom: liveIso(-10), timeTo: liveIso(10), levelFrom: level, levelTo: level, acceptanceNumber: n, acceptanceTime: liveIso(-12), soFlag: n === 2});
    return [seg('T_SEAB-1', 'SEAB-1', 400, 1), seg('T_MOWEO-1', 'MOWEO-1', 0, 2), seg('T_PEHE-1', 'PEHE-1', 250, 3)];
  }
  if (path.startsWith('/datasets/PN')) {
    const pn = (bmUnit, level) => ({bmUnit, timeFrom: liveIso(-30), timeTo: liveIso(30), levelFrom: level, levelTo: level});
    return [pn('T_SEAB-1', 300), pn('T_MOWEO-1', 200), pn('T_PEHE-1', 250)]; // Peterhead's acceptance matches its plan: left off
  }
  if (path.startsWith('/system/frequency')) return [{measurementTime: liveIso(-1), frequency: 50.012}];
  return null;
}
function fakeApi(path, counts) {
  let m;
  const live = fakeLive(path, counts); if (live) return live;
  if (path.startsWith('/reference/bmunits/all')) return REF;
  if ((m = path.match(/cashflows\/all\/(offer|bid)\/(\d{4}-\d\d-\d\d)/))) {
    counts.cashflows++;
    const src = m[1] === 'offer' ? OFFER(m[2]) : BID(m[2]);
    return Object.entries(src).map(([bmUnit, v]) => ({bmUnit, leadPartyName: 'x', settlementPeriod: 20, totalCashflow: v}));
  }
  if ((m = path.match(/demand\/outturn\?settlementDateFrom=(\d{4}-\d\d-\d\d)/))) {
    return Array.from({length: 48}, (_, i) => ({settlementDate: m[1], settlementPeriod: i + 1, initialTransmissionSystemDemandOutturn: 25000}));
  }
  if (path.startsWith('/datasets/DISBSAD')) {
    const D = path.match(/from=(\d{4}-\d\d-\d\d)/)[1];
    return [{settlementDate: D, settlementPeriod: 30, assetId: 'IFG-1', partyId: 'Trader A', cost: 1e5, volume: 100, service: 'Energy', soFlag: true}];
  }
  return [];
}

// opts.status(path) → HTTP status to return; opts.hang(path) → never answer (until aborted);
// opts.idb → an IndexedDB for the page (default: a fresh fake one; false: none, as in some browsers); opts.seed(window) → runs before the page script
// NESO's daily balancing costs, constraint breakdown and BSUoS tariffs, for 400 days to 23 Nov 2026
const COST_DAYS = Array.from({length: 400}, (_, i) => new Date(Date.UTC(2026, 10, 23 - 399 + i)).toISOString().slice(0, 10));
function fakeCosts(url) {
  const u = decodeURIComponent(url);
  if (u.includes('package_show?id=daily-balancing-costs')) return {resources: [{id: 'c25', name: 'Daily Balancing Costs 2025-2026', datastore_active: true}, {id: 'c26', name: 'Daily Balancing Costs 2026-2027', datastore_active: true}]};
  if (u.includes('package_show?id=constraint-breakdown')) return {resources: [{id: 'k26', name: 'Constraint Breakdown 2026-2027', datastore_active: true}]};
  if (u.includes('package_show?id=bsuos-fixed-tariffs')) return {resources: [{id: 't', name: ' Balancing Services Use of System Charges (BSUoS) Tariffs', datastore_active: true}]};
  if (u.includes('SETT_DATE')) { if (/UNION/i.test(u)) return null; const yr = u.includes('"c25"') ? COST_DAYS.filter(d => d < '2026-04-01') : COST_DAYS.filter(d => d >= '2026-04-01'); return {records: yr.map(d => ({d, c0: 10000, c1: 0, c2: 5000, c3: 100000, c4: 0, c5: 0, n: 48}))}; }
  if (u.includes('Thermal')) return {records: COST_DAYS.map(d => ({d, th: 90000, vo: 10000, ine: 0, ll: 0}))};
  if (u.includes('resource_id=t')) return {records: [
    {Publication: 'Draft', 'Fixed Tariff Title': 'Fixed Tariff 8', 'Fixed Tariff Start Date': '2026-10-01', 'Fixed Tariff End Date': '2027-03-31', 'Fixed Tariff_GBP per MWh': 11.93},
    {Publication: 'Final', 'Fixed Tariff Title': 'Fixed Tariff 8', 'Fixed Tariff Start Date': '2026-10-01', 'Fixed Tariff End Date': '2027-03-31', 'Fixed Tariff_GBP per MWh': 12.49},
    {Publication: 'Draft', 'Fixed Tariff Title': 'Fixed Tariff 9', 'Fixed Tariff Start Date': '2027-04-01', 'Fixed Tariff End Date': '2027-09-30', 'Fixed Tariff_GBP per MWh': 21.67}]};
  return null;
}
async function openPage(opts = {}) {
  const counts = {cashflows: 0}, errors = [], logs = [];
  const virtualConsole = new VirtualConsole();
  virtualConsole.on('error', m => logs.push(String(m)));
  virtualConsole.on('jsdomError', e => errors.push(e.message));
  const dom = new JSDOM(html, {url: 'https://example.test/', runScripts: 'dangerously', pretendToBeVisual: true, virtualConsole, beforeParse(w) {
    w.__bmwTest = {timeout: 100, backoff: 0, compare: !!opts.compare, costs: !!opts.costs};
    w.ResizeObserver = class { observe() {} disconnect() {} };
    w.URL.createObjectURL = b => { w.__lastBlob = b; return 'blob:x'; };
    w.URL.revokeObjectURL = () => {};
    w.HTMLAnchorElement.prototype.click = function () {};
    if (opts.idb !== false) w.indexedDB = opts.idb || new IDBFactory();
    w.fetch = (url, init = {}) => {
      if (url.startsWith('https://api.neso.energy/')) {
        counts.neso = (counts.neso || 0) + 1;
        const fc = opts.costs && !opts.costsFail && fakeCosts(url);
        if (fc) return Promise.resolve({ok: true, status: 200, json: async () => ({success: true, result: fc})});
        return Promise.resolve({ok: true, status: 200, json: async () => ({success: true, result: {records: opts.neso || NESO_ROWS}})});
      }
      const path = url.replace(API, '');
        if (opts.costs && path.startsWith('/demand/outturn/daily')) return Promise.resolve({ok: true, status: 200, json: async () => ({data: COST_DAYS.map(D => ({settlementDate: D, demand: 800000}))})});
      if (opts.hang?.(path)) return new Promise((_, rej) => init.signal?.addEventListener('abort', () => rej(new w.DOMException('aborted', 'AbortError'))));
      const status = opts.status?.(path) || 200;
      return Promise.resolve({ok: status < 300, status, json: async () => ({data: status < 300 ? fakeApi(path, counts) : []})});
    };
    w.addEventListener('error', e => errors.push(e.message));
    opts.seed?.(w);
  }});
  const w = dom.window, $ = s => w.document.querySelector(s);
  const until = async (f, ms = 5000) => { const t = Date.now(); while (!f()) { if (Date.now() - t > ms) throw new Error('timed out'); await new Promise(r => setTimeout(r, 25)); } };
  await until(() => /Loaded|Could not load/.test($('#statusText').textContent));
  const text = el => el.textContent.replace(/\s+/g, ' ').trim();
  const blobText = () => new Promise(r => { const f = new w.FileReader(); f.onload = () => r(f.result); f.readAsText(w.__lastBlob); });
  return {w, $, until, text, counts, errors, logs, blobText, T: w.__bmwTest};
}
const runOwners = async (p, a, b) => {
  p.$('#oFrom').value = a; p.$('#oTo').value = b;
  p.$('#ownForm').dispatchEvent(new p.w.Event('submit', {cancelable: true}));
  await p.until(() => !p.$('#ownGo').disabled);
};

test('owner map in the page matches data/owners.csv', () => {
  const r = sync({check: true});
  assert.equal(r.changed, false, 'run npm run owners');
  assert.deepEqual(r.problems, []);
});

test('day view: Owner tab splits joint ventures and keeps unmapped units apart', async () => {
  const {$, text, errors, logs, w, blobText} = await openPage();
  $('#tabs button[data-t=owner]').click();
  const rows = [...w.document.querySelectorAll('#rank tbody tr.click')].map(text);
  // the page opens on yesterday (UK time); CK's share is half of Seabank's £1m × day of month
  const yday = new Date(new Intl.DateTimeFormat('en-CA', {timeZone: 'Europe/London'}).format(new Date()) + 'T12:00:00Z');
  yday.setUTCDate(yday.getUTCDate() - 1);
  const ck = yday.getUTCDate() * 5e5, ckTxt = '£' + (ck / 1e6).toFixed(ck >= 1e7 ? 1 : 2) + 'm';
  assert.ok(rows[0].startsWith('1›CK Infrastructure group') && rows[0].includes(ckTxt), `${rows[0]} should show ${ckTxt}`);
  assert.ok(rows.some(r => /SSE.*Seabank 50%, Peterhead/.test(r)));
  assert.ok(rows.some(r => /RWE.*Didcot B, Great Yarmouth/.test(r)));     // Great Yarmouth by lead party
  assert.match(rows.at(-1), /^›Not mapped/);
  $('#rank tr.click').click();
  assert.equal($('#rank tr.det').hidden, false);
  w.document.querySelector('[data-csv=owners]').click();
  const csv = await blobText();
  assert.match(csv.split('\r\n')[0], /^owner_group,station,station_key,stake,basis/);
  assert.match(csv, /Great Yarmouth,GYAR,1,lead party/);
  assert.match(text($('#subline')), /Largest owner group: CK Infrastructure group/);
  assert.equal($('#alertsBand').hidden, true, 'tray alerts only show in the desktop app');
  assert.doesNotMatch(text($('#statusText')), /failed|Did not load/);
  assert.deepEqual(errors, []);
  assert.deepEqual(logs, []);
});

test('owners over a period: totals reconcile and repeat runs come from the cache (localStorage fallback)', async () => {
  const p = await openPage({idb: false});
  const before = p.counts.cashflows;
  await runOwners(p, '2026-11-01', '2026-11-05');
  assert.equal(p.counts.cashflows - before, 10);
  const tot = p.text(p.$('#own tr.tot'));
  // offers: Seabank 1+2+3+4+5 = £15m plus £0.83m a day of others; bids £1.03m a day
  assert.match(tot, /Total, 5 days£14\.0m£19\.1m−£5\.15m/);
  const again = p.counts.cashflows;
  await runOwners(p, '2026-11-01', '2026-11-05');
  assert.equal(p.counts.cashflows - again, 0, 'days older than three days should be cached');
  assert.ok(p.w.localStorage.getItem('bmw_l2_2026-11-01'), 'cached in localStorage when there is no IndexedDB');
});

test('compare days still works from the cached light pulls', async () => {
  const {$, until, w} = await openPage();
  $('#cFrom').value = '2026-11-01'; $('#cTo').value = '2026-11-03';
  $('#cmpForm').dispatchEvent(new w.Event('submit', {cancelable: true}));
  await until(() => !$('#cmpGo').disabled);
  const rows = [...w.document.querySelectorAll('#cmp tbody tr')];
  assert.equal(rows.length, 3);
  assert.match(rows[0].textContent, /Seabank/);
});

test('location map in the page matches data/locations.csv', () => {
  const r = syncLocations({check: true});
  assert.equal(r.changed, false, 'run npm run locations');
  assert.deepEqual(r.problems, []);
});

/* ---------- map ---------- */

test('day map: stations at their sites, unmapped units at their region, coverage adds up', async () => {
  const {$, w, text} = await openPage();
  $('#mapTabs button[data-m=off]').click();
  const tips = [...w.document.querySelectorAll('#map circle')].map(c => c.getAttribute('data-tip'));
  // offers view: Seabank, Peterhead, Didcot B and Great Yarmouth at their sites, the battery at its region;
  // Moray East has only bids, so it is left off
  assert.equal(tips.length, 5);
  assert.ok(tips.some(t => /^Seabank\nSeabank Power Limited\nOffers £/.test(t)));
  const reg = w.document.querySelector('#map circle.reg');
  assert.match(reg.getAttribute('data-tip'), /^South Scotland: 1 station without a mapped site\nOffers £30k · Bids −£20k · Net £10k/);
  assert.match(text($('#mapList li')), /^Seabank/);
  assert.match(text($('#mapCov')), /^Of the offer payments for .*, \d+% is placed at a station's site, \d+% at its region only\.$/);
  $('#mapTabs button[data-m=bid]').click();
  assert.match(text($('#mapList li')), /^Moray East−£600k/);
  assert.equal($('#mapTabs button[data-m=bid]').getAttribute('aria-selected'), 'true');
  // markers sit inside the drawing
  for (const c of w.document.querySelectorAll('#map circle')) {
    const x = +c.getAttribute('cx'), y = +c.getAttribute('cy');
    assert.ok(x > 0 && x < 621 && y > 0 && y < 1115, `${x},${y} inside the map`);
  }
});

test('profile view colours stations by whether turn up or turn down was larger, and the chips filter them', async () => {
  const {$, w, text} = await openPage();
  assert.equal($('#mapTabs button[data-m=pro]').getAttribute('aria-selected'), 'true', 'profile is the default view');
  const cls = id => w.document.querySelector(`#map circle[data-id="${id}"]`)?.getAttribute('class') || '';
  // Seabank: offers only → turn up larger (blue). Peterhead: £100k up, −£400k down → turn down larger (orange).
  // Moray East: bids only → turn down larger, and shown now because the profile view counts bids too.
  assert.match(cls('st:SEAB'), /c-offer/);
  assert.match(cls('st:PEHE'), /c-bid/);
  assert.match(cls('st:MOWEO'), /c-bid/);
  assert.match(cls('st:DIDCB'), /c-offer/);                     // £500k up vs £10k down
  assert.equal(w.document.querySelectorAll('#map circle').length, 6);
  // chips: counts and totals per profile
  const chips = [...w.document.querySelectorAll('#mapKey .pchip')].map(text);
  assert.equal(chips[0], 'All');
  assert.match(chips[1], /^Turn up larger 4 · £/);              // Seabank, Didcot B, Great Yarmouth, South Scotland region
  assert.match(chips[2], /^Turn down larger 2 · £1\.10m$/);     // Peterhead £0.1m up + £0.4m down, Moray East £0.6m down
  $('#mapKey .pchip[data-f=down]').click();
  assert.deepEqual([...w.document.querySelectorAll('#map circle')].map(c => c.dataset.id).sort(), ['st:MOWEO', 'st:PEHE']);
  assert.match(text($('#mapList li')), /^Moray East£600k/);
  assert.match(text($('#mapList li small')), /^Turn down larger: up £0, down −£600k/);
  assert.equal($('#mapKey .pchip[data-f=down]').getAttribute('aria-pressed'), 'true');
  // the panel says which profile and the split
  w.document.querySelector('#map circle[data-id="st:PEHE"]').dispatchEvent(new w.MouseEvent('click', {bubbles: true}));
  assert.match(text($('#mapPanel')), /Turn down larger Turn up is 20% and turn down 80% of its £500k in offers plus bids\./);
  // showing turn up only drops the selected turn-down station
  $('#mapKey .pchip[data-f=up]').click();
  assert.equal($('#mapPanel').hidden, true);
  assert.ok(!w.document.querySelector('#map circle[data-id="st:PEHE"]'));
  $('#mapKey .pchip[data-f=all]').click();
  assert.equal(w.document.querySelectorAll('#map circle').length, 6);
});

test('the map can fill the window and Escape puts it back', async () => {
  const {$, w} = await openPage();
  const wrap = $('#map').closest('.mapwrap'), btn = $('#map [data-z=max]');
  assert.equal(wrap.classList.contains('max'), false);
  btn.click();
  assert.equal(wrap.classList.contains('max'), true);
  assert.equal(w.document.body.classList.contains('mapmax'), true, 'page behind stops scrolling');
  assert.equal(btn.getAttribute('aria-pressed'), 'true');
  assert.ok(wrap.querySelector('#mapTabs') && wrap.querySelector('#mapKey'), 'tabs and filter come along');
  // with a station open, the first Escape closes the panel and the second leaves full-window
  w.document.querySelector('#map circle[data-id="st:SEAB"]').dispatchEvent(new w.MouseEvent('click', {bubbles: true}));
  $('#mapPanel').dispatchEvent(new w.KeyboardEvent('keydown', {key: 'Escape', bubbles: true, cancelable: true}));
  assert.equal($('#mapPanel').hidden, true);
  assert.equal(wrap.classList.contains('max'), true);
  w.document.dispatchEvent(new w.KeyboardEvent('keydown', {key: 'Escape', bubbles: true, cancelable: true}));
  assert.equal(wrap.classList.contains('max'), false);
  assert.equal(w.document.body.classList.contains('mapmax'), false);
  // the button toggles too
  btn.click(); btn.click();
  assert.equal(wrap.classList.contains('max'), false);
});

test('guide tab: switches pages, works out the balancing charge for a home, and the loaded day per home', async () => {
  const {$, w, text} = await openPage();
  assert.equal($('#pgGuide').hidden, true, 'data page first');
  $('#pgTabs button[data-pg=guide]').click();
  assert.equal($('#pgGuide').hidden, false);
  assert.equal($('#pgData').hidden, true);
  assert.equal($('#pgTabs button[data-pg=guide]').getAttribute('aria-current'), 'page');
  assert.equal(w.localStorage.getItem('bmw_page'), 'guide');
  // calculator: 2,700 kWh at £12.49/MWh = £33.72, £35.41 with VAT
  const tar = $('#gTar'); tar.value = '1'; tar.dispatchEvent(new w.Event('change'));
  assert.match(text($('#gOut')), /^£35.41 a year ?including 5% VAT \(£33\.72 before VAT\), about £2\.95 a month, for 2,700 kWh a year at £12\.49 per MWh \(1\.25p per kWh\)\.$/);
  const kwh = $('#gKwh'); kwh.value = '4000'; kwh.dispatchEvent(new w.Event('input'));
  assert.match(text($('#gOut')), /^£52\.46 a year/);
  assert.equal(w.localStorage.getItem('bmw_kwh'), '4000');
  tar.value = '2'; tar.dispatchEvent(new w.Event('change'));
  assert.match(text($('#gOut')), /This rate is a draft and may change\.$/);
  kwh.value = ''; kwh.dispatchEvent(new w.Event('input'));
  assert.match(text($('#gOut')), /Enter your yearly use in kWh/);
  // the loaded day spread over that day's demand (fake demand: 25,000 MW every half-hour)
  kwh.value = '2700'; kwh.dispatchEvent(new w.Event('input'));
  assert.match(text($('#gDay')), /^On .+, the Balancing Mechanism and NESO trades came to −?£[\d.]+[mk] net\. Spread over the [\d,]+ GWh that went through Great Britain's grid that day, that's about −?£[\d.,]+ per MWh\./);
  assert.match(text($('#gDay')), /for a home using 2,700 kWh a year \(7\.4 kWh a day\), before VAT/);
  // "show me on the map" goes back to the data page in the profile view
  $('#pgGuide [data-goto="#map"]').click();
  assert.equal($('#pgData').hidden, false);
  assert.equal($('#mapTabs button[data-m=pro]').getAttribute('aria-selected'), 'true');
});

test('live view: units moved from plan, interconnector flows and boundaries, refreshing only while open', async () => {
  const {$, w, text, until, counts, T} = await openPage();
  assert.equal(counts.fuelinst || 0, 0, 'nothing live is fetched until the tab is opened');
  $('#mapTabs button[data-m=live]').click();
  try {
  await until(() => /Updated/.test($('#liveBar').textContent));
  const bar = text($('#liveBar'));
  assert.match(bar, /Wind 10\.0 GW ?Gas 5\.0 GW ?Nuclear 4\.0 GW ?Imports 1\.0 GW ?Exports 0\.7 GW ?Frequency 50\.01 Hz/);
  assert.match(bar, /3 units instructed in the last 30 minutes; 2 moved away from plan\./);
  assert.match(bar, /120% Scotland to England, boundary B6: 6\.0 GW against 5\.0 GW/);
  assert.match(bar, /50% North to the Midlands and south, boundary B9/);
  const cls = id => w.document.querySelector(`#map circle[data-id="${id}"]`)?.getAttribute('class') || '';
  assert.match(cls('st:SEAB'), /c-offer/);
  assert.match(cls('st:MOWEO'), /c-bid/);
  assert.equal(cls('st:PEHE'), '', 'a unit back on plan is not drawn');
  assert.match(text($('#mapList li')), /^Moray East200 MW ?Turned down more: up 0 MW, down −200 MW/);
  assert.match(text($('#mapKey')), /Turned up 1 · 100 MW ?Turned down 1 · 200 MW/);
  // arrows: France importing, NSL exporting; boundary B6 over its limit, B9 fine
  assert.equal(w.document.querySelectorAll('#map path.flow.imp').length, 1);
  assert.equal(w.document.querySelectorAll('#map path.flow.exp').length, 1);
  assert.equal(w.document.querySelectorAll('#map path.bnd.over').length, 1);
  assert.equal(w.document.querySelectorAll('#map path.bnd.ok').length, 1);
  assert.match(text($('#map svg .mlabs')), /B6 Scotland 120%/);
  assert.match(text($('#mapCov')), /^Of the megawatts moved away from plan for the 30 minutes to/);
  // the panel compares plan with instruction
  w.document.querySelector('#map circle[data-id="st:MOWEO"]').dispatchEvent(new w.MouseEvent('click', {bubbles: true}));
  assert.match(text($('#mapPanel')), /MOWEO-1 ?system ?200 MW ?0 MW ?−200 MW/);
  // leaving the tab stops the refresh; the period map never shows live
  assert.ok(T.LIVE.timer, 'refreshing while open');
  $('#mapTabs button[data-m=pro]').click();
  assert.equal(T.LIVE.timer, null);
  assert.equal($('#liveBar').hidden, true);
  assert.ok(counts.neso >= 1);
  } finally { if (T.LIVE.timer) $('#mapTabs button[data-m=pro]').click(); }
});

test('live helpers: a level between two points, and the London half-hour NESO uses', async () => {
  const {T} = await openPage();
  const segs = [{timeFrom: '2026-11-28T09:00:00Z', timeTo: '2026-11-28T09:10:00Z', levelFrom: 0, levelTo: 100}];
  assert.equal(T.levelAt(segs, Date.parse('2026-11-28T09:05:00Z')), 50);
  assert.equal(T.levelAt(segs, Date.parse('2026-11-28T09:20:00Z')), 100, 'after the last point, its level holds');
  assert.equal(T.levelAt(segs, Date.parse('2026-11-28T08:50:00Z')), null);
  assert.equal(T.londonSlot(Date.parse('2026-01-15T09:47:00Z')), '2026-01-15T09:30:00');
  assert.equal(T.londonSlot(Date.parse('2026-07-01T09:17:00Z')), '2026-07-01T10:00:00', 'British Summer Time');
});

test('guide tab is remembered between visits', async () => {
  const {$} = await openPage({seed: w => w.localStorage.setItem('bmw_page', 'guide')});
  assert.equal($('#pgGuide').hidden, false);
  assert.equal($('#pgData').hidden, true);
});

/* ---------- admin ---------- */

test('settings in the page match data/config.json', () => {
  const r = syncConfig({check: true});
  assert.equal(r.changed, false, 'run npm run config');
  assert.deepEqual(r.problems, []);
});

test('admin changes merge into the data files in place', () => {
  const ownersCsv = 'station_key,station,owner_group,share,basis,source,note\r\nSEAB,Seabank,SSE,0.5,checked,https://a,\r\nSEAB,Seabank,CKI,0.5,checked,https://b,"JV, 50/50"\r\nROCK,Rocksavage,InterGen,1,checked,https://c,\r\n';
  const locationsCsv = 'station_key,name,lat,lon,basis,source\nSEAB,Seabank,51.5390,-2.6690,site,psd\n';
  const config = {about: 'x', names: {OLD: 'Old name'}, bsuos: [{from: '2026-04-01', r: 1, l: 'a'}], bounds: []};
  const out = mergeChanges({ownersCsv, locationsCsv, config}, {
    owners: {SEAB: {name: 'Seabank', rows: [{owner: 'SSE', share: 0.4, basis: 'checked'}, {owner: 'CKI', share: 0.6, basis: 'checked'}]}, NEWB: {name: 'New battery', rows: [{owner: 'Zenobē', share: 1, basis: 'lead party', source: 'https://z'}]}},
    locations: {SEAB: {del: true}, TESLB: {name: 'Some BESS', lat: 55.12346, lon: -3.5, basis: 'approximate', source: ''}},
    names: {OLD: '', HUMR: 'VPI Immingham'}, bsuos: [{from: '2026-10-01', r: 2, l: 'b'}], bounds: null});
  // Seabank stays first, keeps its sources and the quoted note, and the file keeps CRLF
  assert.equal(out.ownersCsv, 'station_key,station,owner_group,share,basis,source,note\r\nSEAB,Seabank,SSE,0.4,checked,https://a,\r\nSEAB,Seabank,CKI,0.6,checked,https://b,"JV, 50/50"\r\nROCK,Rocksavage,InterGen,1,checked,https://c,\r\nNEWB,New battery,Zenobē,1,lead party,https://z,\r\n');
  assert.equal(out.locationsCsv, 'station_key,name,lat,lon,basis,source\nTESLB,Some BESS,55.1235,-3.5000,approximate,placed in the BM Winners admin page\n');
  const c = JSON.parse(out.config);
  assert.deepEqual(c.names, {HUMR: 'VPI Immingham'});
  assert.deepEqual(c.bsuos, [{from: '2026-10-01', r: 2, l: 'b'}]);
  assert.deepEqual(c.bounds, []);
  assert.equal(out.done.length, 7);
});

const own = (T, k) => JSON.parse(JSON.stringify(T.ownersOf(k, '')));
const openAdmin = async (opts) => {
  const p = await openPage(opts);
  p.$('#pgTabs button[data-pg=admin]').click();
  await p.until(() => p.$('#adKeys').children.length > 0);
  return p;
};
const field = (p, sel, v) => { const el = p.$(sel); el.value = v; el.dispatchEvent(new p.w.Event('input', {bubbles: true})); };
const find = (p, form, k) => { p.$(`form.adfind[data-t=${form}] input[name=k]`).value = k; p.$(`form.adfind[data-t=${form}]`).dispatchEvent(new p.w.Event('submit', {bubbles: true, cancelable: true})); };

test('admin: giving a station an owner applies straight away, is kept, and can be undone', async () => {
  const p = await openAdmin(), {$, w, text, T} = p;
  assert.equal($('#pgAdmin').hidden, false);
  assert.match(text($('#adBar')), /^No local changes/);
  assert.doesNotMatch(text($('#adBar')), /Write to repo/, 'only the source copy of the desktop app writes to the repo');
  // the battery has money but no owner, so it is listed first thing
  assert.match(text($('#adBody')), /Needs an owner.*Some BESS/);
  w.document.querySelector('li.pick[data-k=TESLB]').click();
  assert.match(text($('#adBody .adcard')), /Some BESS TESLB/);
  assert.match(text($('#adBody .adcard')), /Not mapped/);
  field(p, '[data-f=owner][data-i="0"]', 'Battery Co');
  field(p, '[data-f=share][data-i="0"]', '0.6');
  assert.match(text($('#adSum')), /add up to 0\.6/);
  $('[data-act=own-save]').click();
  assert.match(text($('#adBar')), /should add up to 1/);
  assert.equal(T.ownersOf('TESLB', 'Tesla Motors Limited')[0].via, 'none', 'nothing saved yet');
  $('[data-act=row-add]').click();
  field(p, '[data-f=owner][data-i="1"]', 'Fund B');
  field(p, '[data-f=share][data-i="1"]', '0.4');
  $('[data-act=own-save]').click();
  await p.until(() => /1 local change/.test(text($('#adBar'))));
  assert.deepEqual(own(T, 'TESLB', '').map(x => [x.o, x.s]), [['Battery Co', 0.6], ['Fund B', 0.4]]);
  assert.equal(JSON.parse(w.localStorage.getItem('bmw_admin')).owners.TESLB.rows.length, 2);
  // the data tab already shows it
  $('#tabs button[data-t=owner]').click();
  assert.ok([...w.document.querySelectorAll('#rank tbody tr.click')].map(text).some(r => /Battery Co.*Some BESS 60%/.test(r)));
  // export, then undo from the list of changes
  $('[data-act=export]').click();
  const ex = JSON.parse(await p.blobText());
  assert.equal(ex.owners.TESLB.rows[0].owner, 'Battery Co');
  w.document.querySelector('#adBar [data-act=undo][data-k=TESLB]').click();
  await p.until(() => /No local changes/.test(text($('#adBar'))));
  assert.equal(T.ownersOf('TESLB', '')[0].via, 'none');
  assert.equal(w.localStorage.getItem('bmw_admin'), null);
});

test('admin: changes saved earlier apply at start-up, and discard can be restored', async () => {
  const seed = w => w.localStorage.setItem('bmw_admin', JSON.stringify({v: 1, owners: {SEAB: {name: 'Seabank', rows: [{owner: 'Test Group', share: 1, basis: 'checked'}]}}, locations: {}, names: {SEAB: 'Seabank Test'}, bsuos: null, bounds: null}));
  const p = await openAdmin({seed}), {$, w, text, T} = p;
  assert.deepEqual(own(T, 'SEAB', '').map(x => x.o), ['Test Group']);
  assert.match(text($('#adBar')), /2 local changes/);
  $('#pgTabs button[data-pg=data]').click();
  $('#tabs button[data-t=owner]').click();
  assert.match(text(w.document.querySelector('#rank tbody tr.click')), /Test Group.*Seabank Test/);
  $('#pgTabs button[data-pg=admin]').click();
  $('[data-act=discard]').click();
  await p.until(() => /No local changes/.test(text($('#adBar'))));
  assert.deepEqual(own(T, 'SEAB', '').map(x => x.o), ['SSE', 'CK Infrastructure group']);
  assert.ok(!/Test Group/.test(text($('#rank'))));
  $('[data-act=restore]').click();
  await p.until(() => /2 local changes/.test(text($('#adBar'))));
  assert.deepEqual(own(T, 'SEAB', '').map(x => x.o), ['Test Group']);
  // the built-in data underneath is untouched
  assert.deepEqual(JSON.parse(JSON.stringify(T.adminBase().owners.SEAB)), [['SSE', 0.5], ['CK Infrastructure group', 0.5]]);
});

test('admin: placing a station moves it from its region to its site on the map', async () => {
  const p = await openAdmin(), {$, w, text} = p;
  $('#adTabs button[data-ad=locations]').click();
  assert.match(text($('#adBody')), /Needs a location.*Some BESS/);
  find(p, 'locations', 'Some BESS');
  assert.match(text($('#adBody .adcard')), /No location: drawn at its region/);
  field(p, '[data-lf=lat]', '62');
  field(p, '[data-lf=lon]', '-3.6');
  $('[data-act=loc-save]').click();
  assert.match(text($('#adBar')), /outside GB/);
  field(p, '[data-lf=lat]', '55.07');
  assert.ok(w.document.querySelector('#adMap circle.admk'), 'the map shows where it will go');
  $('[data-act=loc-save]').click();
  await p.until(() => /1 local change/.test(text($('#adBar'))));
  $('#pgTabs button[data-pg=data]').click();
  $('#mapTabs button[data-m=off]').click();
  const circles = [...w.document.querySelectorAll('#map circle')];
  assert.ok(circles.some(c => /^Some BESS/.test(c.getAttribute('data-tip'))), 'the battery has its own circle');
  assert.ok(!w.document.querySelector('#map circle.reg'), 'and no region circle is left');
});

test('admin: names, BSUoS rates and boundaries', async () => {
  const p = await openAdmin(), {$, w, text} = p;
  // a name shows everywhere
  $('#adTabs button[data-ad=names]').click();
  $('form.adfind[data-t=names] input[name=k]').value = 'TESLB';
  $('form.adfind[data-t=names] input[name=n]').value = 'Test Battery';
  $('form.adfind[data-t=names]').dispatchEvent(new w.Event('submit', {bubbles: true, cancelable: true}));
  await p.until(() => /1 local change/.test(text($('#adBar'))));
  assert.match(text($('#adBody')), /TESLB ?Test Battery ?changed here/);
  assert.match(text($('#rank')), /Test Battery/);
  // a new rate for October 2026 feeds the guide's calculator
  $('#adTabs button[data-ad=bsuos]').click();
  field(p, '[data-rf=r][data-i="1"]', '-2');
  $('[data-act=rate-save]').click();
  assert.match(text($('#adBar')), /should be above 0/);
  field(p, '[data-rf=r][data-i="1"]', '10');
  $('[data-act=rate-save]').click();
  await p.until(() => /2 local changes/.test(text($('#adBar'))));
  const tar = $('#gTar'); tar.value = '1'; tar.dispatchEvent(new w.Event('change'));
  assert.match(text($('#gOut')), /at £10\.00 per MWh/);
  // boundaries: bad points are refused; NESO's groups are checked against the list
  $('#adTabs button[data-ad=bounds]').click();
  assert.equal(w.document.querySelectorAll('#adBody textarea').length, 6);
  field(p, '[data-gf=pts][data-i="0"]', '57.5');
  $('[data-act=bnd-save]').click();
  assert.match(text($('#adBar')), /at least two points/);
  $('[data-act=neso-check]').click();
  await p.until(() => /NESO publishes/.test(text($('#adBody'))));
  assert.match(text($('#adBody')), /NESO publishes 2 groups for Sat, 28 Nov 2026 \(the latest NESO has published\)/);
  assert.equal([...w.document.querySelectorAll('#adBody td.ok')].length, 2, 'SCOTEX and FLOWSTH found');
});

test('admin: the app opens on the data page even if Admin was open last time', async () => {
  const {$, errors} = await openPage({seed: w => w.localStorage.setItem('bmw_page', 'admin')});
  assert.equal($('#pgAdmin').hidden, true);
  assert.equal($('#pgData').hidden, false);
  assert.deepEqual(errors, []);
});

test('admin: health checks, coverage and caches', async () => {
  const p = await openAdmin(), {$, w, text} = p;
  $('#adTabs button[data-ad=health]').click();
  assert.match(text($('#adBody')), /Everything checks out/);
  assert.match(text($('#adBody')), /of offer payments are mapped to an owner group/);
  await p.until(() => /cached/.test(text($('#adCache'))));
  $('[data-act=cache-days]').click();
  await p.until(() => /Cleared the cached days/.test(text($('#adBar'))));
  assert.match(text($('#adVer')), /Browser copy/);
  assert.equal($('#adLog'), null, 'the error log is a desktop feature');
});

test('map zooms in and out with the buttons and keeps markers the same size on screen', async () => {
  const {$, w} = await openPage();
  const vb = () => $('#map svg').getAttribute('viewBox').split(' ').map(Number);
  const seabank = () => w.document.querySelector('#map circle[data-id="st:SEAB"]');
  assert.deepEqual(vb(), [0, 0, 621, 1115]);
  assert.equal($('#map [data-z=out]').disabled, true, 'cannot zoom out past all of GB');
  const r1 = +seabank().getAttribute('r');
  $('#map [data-z=in]').click(); $('#map [data-z=in]').click();
  await new Promise(r => setTimeout(r, 40));
  const [x, y, vw, vh] = vb();
  assert.ok(Math.abs(vw - 621 / 4) < 0.1 && Math.abs(vh - 1115 / 4) < 0.1, `zoomed 4×: ${vb()}`);
  assert.ok(x >= 0 && y >= 0 && x + vw <= 621.01 && y + vh <= 1115.01, 'view stays on the map');
  // drawn smaller in map units so it doesn't swamp the zoomed view (4^0.75 ≈ 2.83)
  if (seabank()) assert.ok(Math.abs(+seabank().getAttribute('r') - r1 / 4 ** 0.75) < 0.05);
  assert.equal($('#map').classList.contains('zoomed'), true);
  $('#map [data-z=reset]').click();
  assert.deepEqual(vb(), [0, 0, 621, 1115]);
});

test('clicking a station opens its detail panel with turn up, turn down and net', async () => {
  const {$, w, text} = await openPage();
  assert.equal($('#mapPanel').hidden, true);
  w.document.querySelector('#map circle[data-id="st:PEHE"]').dispatchEvent(new w.MouseEvent('click', {bubbles: true}));
  const pn = $('#mapPanel');
  assert.equal(pn.hidden, false);
  const t = text(pn);
  assert.match(t, /^Peterhead/);
  assert.match(t, /Turn up \(offers\)£100k/);
  assert.match(t, /Turn down \(bids\)−£400k/);
  assert.match(t, /Net−£300k/);
  assert.match(t, /Owner group: SSE/);
  assert.match(t, /Location: site, from the Power Station Dictionary/);
  assert.ok(pn.querySelector('table.sub td'), 'unit table');
  assert.equal(w.document.querySelector('#map circle.sel').dataset.id, 'st:PEHE');
  // switching to bids keeps the same station open
  $('#mapTabs button[data-m=bid]').click();
  assert.match(text($('#mapPanel')), /^Peterhead/);
  // the close button shuts it
  pn.querySelector('[data-close]').click();
  assert.equal($('#mapPanel').hidden, true);
  assert.equal(w.document.querySelector('#map circle.sel'), null);
});

test('choosing a name in the list opens it and centres the map on it; regions list their stations', async () => {
  const {$, w, text} = await openPage();
  const li = [...w.document.querySelectorAll('#mapList li[data-id]')].find(l => l.dataset.id === 'reg:_N');
  li.dispatchEvent(new w.KeyboardEvent('keydown', {key: 'Enter', bubbles: true}));
  const t = text($('#mapPanel'));
  assert.match(t, /^South Scotland \(region\)1 station without a mapped site/);
  assert.match(t, /Some BESS£30k−£20k£10k/);
  assert.equal(w.document.querySelector('#mapList li[aria-current]')?.dataset.id, 'reg:_N');
  const [, , vw] = $('#map svg').getAttribute('viewBox').split(' ').map(Number);
  assert.ok(vw <= 621 / 3 + 0.1, 'zoomed in to at least 3×');
  $('#mapPanel').dispatchEvent(new w.KeyboardEvent('keydown', {key: 'Escape', bubbles: true}));
  assert.equal($('#mapPanel').hidden, true);
});

test('placeStations puts interconnectors at their landing point and counts what it cannot place', async () => {
  const {T} = await openPage();
  const P = T.placeStations([
    {key: 'EAD-FRAN', label: 'IFA France', lead: 'Some Trader', off: 1000, bid: -200},
    {key: 'SEAB', label: 'Seabank', lead: 'Seabank Power', off: 5000, bid: 0},
    {key: 'NOWHERE', label: 'Nowhere', lead: 'x', off: 300, bid: 0},
    {key: 'QUIET', label: 'Quiet', lead: 'x', off: 0, bid: 0},
  ]);
  const link = Array.from(P.pts).find(p => p.kind === 'link');
  assert.equal(link.label, 'IFA (FR)');
  assert.deepEqual([link.lat, link.lon], [51.10, 0.97]);
  assert.equal(P.none.n, 1);
  assert.deepEqual({...P.sum.site}, {off: 5000, bid: 0, net: 5000, pro: 5000});
  assert.deepEqual({...P.sum.link}, {off: 1000, bid: 200, net: 800, pro: 1200});
  assert.deepEqual({...P.sum.none}, {off: 300, bid: 0, net: 300, pro: 300});
  const [x, y] = T.mapXY(51.4814, -2.6147);                    // Seabank, near Bristol
  assert.ok(Math.abs(x - 312) < 2 && Math.abs(y - 947) < 2, `${x},${y}`);
});

test('period map shows once owners over a period has run', async () => {
  const p = await openPage();
  assert.equal(p.$('#ownMapWrap').hidden, true);
  await runOwners(p, '2026-11-01', '2026-11-03');
  assert.equal(p.$('#ownMapWrap').hidden, false);
  p.$('#ownMapTabs button[data-m=off]').click();
  assert.ok(p.w.document.querySelectorAll('#ownMap circle').length >= 5);
  assert.match(p.text(p.$('#ownMapList li')), /^Seabank£6\.00m/);   // £1m + £2m + £3m
  assert.match(p.text(p.$('#ownMapCov')), /^Of the offer payments for Sun, 1 Nov 2026 to Tue, 3 Nov 2026,/);
  // period panel: totals and a daily average, no unit detail
  p.w.document.querySelector('#ownMap circle[data-id="st:SEAB"]').dispatchEvent(new p.w.MouseEvent('click', {bubbles: true}));
  const t = p.text(p.$('#ownMapPanel'));
  assert.match(t, /^Seabank/);
  assert.match(t, /Turn up \(offers\)£6\.00m£2\.00m a day/);
  assert.match(t, /Owner group: SSE 50%, CK Infrastructure group 50%/);
  assert.match(t, /Load a single day for this station's units and half-hours/);
});

/* ---------- failures ---------- */

test('failed half-hourly pulls are reported, logged and not cached', async () => {
  // SP 5 offers and SP 6 bids fail for every date
  const p = await openPage({status: path => /stack\/all\/(offer\/[\d-]+\/5|bid\/[\d-]+\/6)$/.test(path) ? 404 : 0});
  const status = p.text(p.$('#statusText'));
  assert.match(status, /^[\d.]+s\. Loaded/);
  assert.match(status, /2 of 100 half-hourly acceptance pulls failed, so volumes, £\/MWh and × market are understated\. Load the day again to retry\./);
  assert.ok(p.logs.some(l => /2 of 100 acceptance \(stack\) pulls failed .*HTTP 404/s.test(l)), 'failure should be logged');
  // loading the same day again fetches it again rather than reusing the partial copy
  const before = p.counts.cashflows;
  p.$('#form').dispatchEvent(new p.w.Event('submit', {cancelable: true}));
  await p.until(() => !p.$('#go').disabled && /Loaded/.test(p.$('#statusText').textContent));
  assert.equal(p.counts.cashflows - before, 2);
});

test('a request that never answers times out instead of hanging the page', async () => {
  const p = await openPage({hang: path => path.startsWith('/forecast/generation/wind')});
  const status = p.text(p.$('#statusText'));
  assert.match(status, /Loaded/);
  assert.match(status, /Did not load: wind forecast\./);
  assert.ok(p.logs.some(l => /wf for .*did not respond within 0\.1s/.test(l)));
});

test('missing trades show as a dash in Compare days, not £0', async () => {
  const p = await openPage({status: path => path.startsWith('/datasets/DISBSAD?from=2026-11-02') ? 404 : 0});
  p.$('#cFrom').value = '2026-11-01'; p.$('#cTo').value = '2026-11-02';
  p.$('#cmpForm').dispatchEvent(new p.w.Event('submit', {cancelable: true}));
  await p.until(() => !p.$('#cmpGo').disabled);
  const cells = [...p.w.document.querySelectorAll('#cmp tbody tr')].map(r => [...r.cells].map(c => c.textContent));
  assert.equal(cells[0][4], '£100k');
  assert.equal(cells[1][4], '–');
  assert.equal(cells[1][5], '–');
});

test('a day that cannot load says so and is logged', async () => {
  const p = await openPage({status: path => /cashflows|stack/.test(path) ? 404 : 0});
  assert.match(p.text(p.$('#statusText')), /Could not load .*: Elexon returned no balancing data/);
  assert.ok(p.logs.some(l => /^loading \d{4}-\d\d-\d\d: Error: Elexon returned no balancing data/.test(l)));
});

/* ---------- morning alert ---------- */

test('morning alert fires above the cost threshold and stays quiet below it', async () => {
  const p = await openPage();
  const check = async () => {
    p.$('#alertStatus').textContent = '';
    p.$('#checkNow').click();
    await p.until(() => /Checked at/.test(p.$('#alertStatus').textContent));
    return p.text(p.$('#alertStatus'));
  };
  p.$('#aCost').value = '1'; p.$('#aX').value = '1000';
  assert.match(await check(), /Top earner Seabank .*Alert sent\./);
  p.$('#aCost').value = '1000';
  assert.match(await check(), /Below your thresholds, so no alert\./);
});

/* ---------- IndexedDB day cache ---------- */

test('day cache uses IndexedDB and moves days cached by earlier versions out of localStorage', async () => {
  const idb = new IDBFactory();
  const old = {D: '2026-11-01', off: 1, bid: 0, trd: 0, trdOk: true, st: {SEAB: [1, 0, 0]}, leads: ['Seabank Power']};
  const p = await openPage({idb, seed: w => w.localStorage.setItem('bmw_l2_2026-11-01', JSON.stringify(old))});
  assert.equal(await p.T.idbReady, true);
  assert.equal(p.w.localStorage.getItem('bmw_l2_2026-11-01'), null, 'old entry removed from localStorage');
  assert.deepEqual(await p.T.dayCache.get('2026-11-01'), old);

  const before = p.counts.cashflows;
  await runOwners(p, '2026-11-01', '2026-11-03');
  assert.equal(p.counts.cashflows - before, 4, 'the migrated day is not fetched again');
  assert.equal((await p.T.dayCache.get('2026-11-03')).D, '2026-11-03');
  assert.equal(Object.keys(p.w.localStorage).filter(k => k.startsWith('bmw_l2_')).length, 0);

  // a second window on the same database reads the days without fetching them
  const q = await openPage({idb});
  const q0 = q.counts.cashflows;
  await runOwners(q, '2026-11-02', '2026-11-03');
  assert.equal(q.counts.cashflows - q0, 0);
});

/* ---------- calculations ---------- */

/* ---------- data products ---------- */

test('menu: a data product for every chart and table, each with schema, preview and downloads', async () => {
  const {$, w, text, errors, T} = await openPage();
  const entries = [...w.document.querySelectorAll('#prodNav [data-prod]')];
  assert.equal(entries.length, T.PRODUCTS.length);
  assert.ok(T.PRODUCTS.length >= 15);
  // each product also has a link under its chart or table on the dashboard
  for (const p of T.PRODUCTS) assert.ok(w.document.querySelector(`#pgData .prodlink [data-prod="${p.id}"]`), `${p.id} link on the dashboard`);
  for (const p of T.PRODUCTS.filter(p => p.group === 'day')) {
    w.document.querySelector(`#prodNav [data-prod="${p.id}"]`).click();
    assert.equal($('#pgProduct').hidden, false);
    assert.equal($('#pgData').hidden, true);
    assert.equal(w.document.querySelector(`#prodNav [data-prod="${p.id}"]`).getAttribute('aria-current'), 'page');
    assert.equal(text($('#prodBody h1')), p.name);
    // every column has a plain-English description
    const schema = [...w.document.querySelectorAll('#prodBody table.schema tbody tr')];
    assert.ok(schema.length > 0, `${p.id} schema`);
    for (const r of schema) assert.ok(text(r.cells[3]).length > 5, `${p.id}: ${text(r.cells[0])} is described`);
    assert.match(text($('#prodBody')), /Download summed-up numbers \(CSV, [\d,]+ rows?\)/);
    assert.match(text($('#prodBody')), /Download full detail \(CSV, [\d,]+ rows?\)/);
    w.document.querySelector('#prodBody [data-pview=detail]').click();
    assert.match(text($('#prodBody')), /Schema: full detail/);
    w.document.querySelector('#prodBody [data-pview=summary]').click();
  }
  assert.deepEqual(errors, []);
  // the dashboard link goes back
  $('#pgTabs button[data-pg=data]').click();
  assert.equal($('#pgData').hidden, false);
  assert.equal($('#pgTabs button[data-pg=data]').getAttribute('aria-current'), 'page');
});

test('data product filters change the chart, the preview and both downloads', async () => {
  const {$, w, text, T, blobText} = await openPage();
  T.openProduct('rank');
  const pick = (k, v) => { const el = $(`#prodBody [data-pf="${k}"]`); el.value = v; el.dispatchEvent(new w.Event('change', {bubbles: true})); };
  const rows = () => [...w.document.querySelectorAll('#prodBody table.ptab:not(.schema) tbody tr')].map(r => text(r.cells[0]));
  assert.deepEqual(rows(), ['Seabank', 'Didcot B', 'Great Yarmouth', 'Peterhead', 'Some BESS', 'Moray East']);
  // owner RWE: its two stations, in the chart, the preview and the downloads
  pick('owner', 'RWE');
  assert.deepEqual(rows(), ['Didcot B', 'Great Yarmouth']);
  assert.match(text($('#prodBody .pactive')), /^Filtered to owner group RWE\. The chart, the preview and both downloads use these filters\.$/);
  assert.deepEqual([...w.document.querySelectorAll('#prodChart .pbars .l')].map(text), ['Didcot B', 'Great Yarmouth']);
  $('#prodBody [data-pact=dl-summary]').click();
  let csv = (await blobText()).split('\r\n');
  assert.equal(csv[0], 'group,key,owner_groups,offers_gbp,bids_gbp,net_gbp,share_of_offers,offer_mwh,avg_offer_price,x_market,system_share,stations,units');
  assert.equal(csv.length, 3);
  assert.match(csv[1], /^Didcot B,DIDCB,RWE,500000,-10000,490000,0\.7143,/);
  $('#prodBody [data-pact=dl-detail]').click();
  csv = (await blobText()).split('\r\n');
  assert.match(csv[0], /^bm_unit,unit_name,station_key,station,fuel,lead_party,region,owner_groups,offers_gbp/);
  assert.deepEqual(csv.slice(1).map(l => l.split(',')[0]), ['T_DIDCB5', 'T_GYAR-1']);
  // add up by owner group: the joint venture is split by stake
  pick('owner', ''); pick('by', 'owner');
  const first = w.document.querySelector('#prodBody table.ptab:not(.schema) tbody tr');
  assert.match(text(first.cells[0]), /CK Infrastructure group|SSE|RWE/);
  assert.equal(text($('#prodBody table.ptab:not(.schema) thead th')), 'Owner group');
  // schema download describes both tables
  $('#prodBody [data-pact=dl-schema]').click();
  const schema = JSON.parse(await blobText());
  assert.equal(schema.product, 'rank');
  assert.ok(schema.tables.summary.columns.every(c => c.description));
  assert.ok(schema.tables.detail.columns.some(c => c.name === 'owner_groups'));
  // clear puts everything back
  $('#prodBody [data-pact=clear]').click();
  assert.match(text($('#prodBody .pactive')), /^No filters/);
});

test('half-hour product: time and fuel filters, with trades left out once filtered by station', async () => {
  const {$, w, text, T} = await openPage();
  T.openProduct('halfhours');
  const pick = (k, v) => { const el = $(`#prodBody [data-pf="${k}"]`); el.value = v; el.dispatchEvent(new w.Event('change', {bubbles: true})); };
  const all = T.pdata().S.length;
  pick('from', '10'); pick('to', '20');
  assert.equal(T.pdata().S.length, 11);
  assert.deepEqual([T.pdata().S[0].sp, T.pdata().S.at(-1).sp], [10, 20]);
  assert.match(text($('#prodBody .pactive')), /^Filtered to half-hours from 04:30 to 09:30/);
  assert.ok(all > 11);
  assert.ok([...$('#prodBody [data-pf=fuel]').options].some(o => o.value === 'Wind'));
  pick('fuel', 'Wind');
  assert.equal($('#prodBody [data-pf=fuel]').value, 'Wind');
  assert.ok(T.pdata().S.every(r => Number.isNaN(r.trades_gbp)), 'trades are not by station');
  assert.ok($('#prodChart.fig-box'), 'there is a chart (jsdom has no layout, so it is drawn only in the app)');
});

test('period products fill once days are compared or a period is added up', async () => {
  const p = await openPage(), {$, w, text, T} = p;
  T.openProduct('compare');
  assert.match(text($('#prodBody')), /Compare some days on the dashboard to fill this product/);
  assert.ok(w.document.querySelectorAll('#prodBody table.schema tbody tr').length > 5, 'the schema shows before any data');
  $('#cFrom').value = '2026-01-05'; $('#cTo').value = '2026-01-07';
  $('#cmpForm').dispatchEvent(new w.Event('submit', {cancelable: true}));
  await p.until(() => /Compared 3 days/.test($('#cmpStatus').textContent));
  assert.equal(T.pdata().D.length, 3);
  assert.equal(T.pdata().S[0].measure, 'Offers');
  T.openProduct('owners');
  await runOwners(p, '2026-01-05', '2026-01-06');
  assert.ok(T.pdata().S.length > 2);
  assert.match(text($('#prodBody')), /Covers ?Mon, 5 Jan 2026 to Tue, 6 Jan 2026 \(2 days\)/);
});

test('the last data product opened is reopened at start-up', async () => {
  const {$, text} = await openPage({seed: w => { w.localStorage.setItem('bmw_page', 'product'); w.localStorage.setItem('bmw_prod', 'trades'); }});
  assert.equal($('#pgProduct').hidden, false);
  assert.equal(text($('#prodBody h1')), 'NESO trades');
  assert.match(text($('#prodBody')), /Download full detail \(CSV, 1 row\)/);
});

/* ---------- batteries ---------- */

test('battery facts in the page match data/batteries.csv, with only reviewed or confident links', () => {
  const r = syncBatteries();
  assert.equal(r.changed, false, 'run npm run batteries:sync');
  assert.deepEqual(r.problems, []);
  const B = JSON.parse(r.next.match(/const BATT=(\{.*?\});\r?\n/)[1]);
  assert.ok(Object.keys(B).length > 100);
  for (const [k, b] of Object.entries(B)) {
    if (b.r) assert.match(b.r.m, /^(reviewed|confident)$/, k);
    if (b.t) assert.match(b.t.m, /^(reviewed|confident)$/, k);
  }
  // every station key is what the page would derive from its units
  for (const [k, b] of Object.entries(B)) assert.ok(b.u.length > 0, k);
});

test('battery data product: every battery without a day, money and filters once a day is loaded', async () => {
  const {$, w, text, T, blobText} = await openPage();
  // the fake day has one battery, TESLB, that the real list does not: add it so the money join can be checked
  T.BATT.TESLB = {n: 'Some BESS', u: ['E_TESLB-1'], lp: 'Tesla Motors Limited', g: '_N', mw: 50, imw: 50,
    r: {m: 'reviewed', id: '1', s: 'Some Farm - Battery Storage', op: 'Some Developer', mw: 49.9, st: 'Operational', ty: 'Stand-alone Storage', od: '01/02/2024', co: 'Dumfries', pc: ''},
    t: {m: 'confident', id: 'x', p: 'Some BESS', c: 'SOME BESS LIMITED', cs: 'Some 132kV Substation', mw: 50, st: 'Built'}};
  T.openProduct('batteries');
  assert.equal(text($('#prodBody h1')), 'Battery stations');
  assert.match(text($('#prodBody .kick')), /reference/);
  const n = Object.keys(T.BATT).length;
  assert.equal(T.pdata().D.length, n);
  assert.match(text($('#prodBody')), new RegExp(`Covers ?${n} battery stations, with money for`));
  const tes = T.pdata().D.find(r => r.station_key === 'TESLB');
  assert.ok(tes.offers_gbp !== 0 || tes.bids_gbp !== 0, 'the loaded day is joined by station key');
  assert.equal(tes.planning_link, 'reviewed');
  // summed up by region, the export MW adds up to the detail
  const sum = a => a.reduce((x, r) => x + r.export_mw, 0);
  assert.ok(Math.abs(sum(T.pdata().S) - sum(T.pdata().D)) < 1e-6);
  // lead party filter narrows both tables and the download
  const pick = (k, v) => { const el = $(`#prodBody [data-pf="${k}"]`); el.value = v; el.dispatchEvent(new w.Event('change', {bubbles: true})); };
  assert.ok([...$('#prodBody [data-pf=lead]').options].some(o => o.value === 'Tesla Motors Limited'));
  pick('lead', 'Tesla Motors Limited');
  assert.ok(T.pdata().D.length < n && T.pdata().D.every(r => r.lead_party === 'Tesla Motors Limited'));
  $('#prodBody [data-pact=dl-detail]').click();
  const csv = (await blobText()).split('\r\n');
  assert.match(csv[0], /^station_key,station,bm_units,lead_party,region,owner_groups,export_mw,import_mw,planning_link,/);
  assert.equal(csv.length - 1, T.pdata().D.length);
  // add up by planning status
  pick('lead', ''); pick('by', 'status');
  assert.ok(T.pdata().S.some(r => r.group === 'Not linked'));
  // the map panel's battery section
  const html = T.battBlock(T.BATT.TESLB);
  assert.match(html, /50 MW out, 50 MW in/);
  assert.match(html, /Some Developer/);
  assert.match(html, /Some 132kV Substation/);
  assert.match(html, /reviewed/);
  assert.match(T.battBlock({n: 'X', u: ['X'], mw: 10}), /Not found in the planning database or the TEC register/);
});

const SOME_BESS = {n: 'Some BESS', u: ['E_TESLB-1'], lp: 'Tesla Motors Limited', g: '_N', mw: 50, imw: 50,
  r: {m: 'reviewed', id: '123', s: 'Some Farm - Battery Storage', op: 'Zenobe Energy Limited', mw: 49.9, st: 'Operational', ty: 'Stand-alone Storage', od: '', co: 'Dumfries', pc: ''}};

test('batteries on the dashboard: totals, batteries vs gas by half-hour, and pay per MW', async () => {
  const {$, text, T} = await openPage();
  assert.match(text($('#battSum')), /No battery had accepted actions/, 'the fake day has no battery from the real list');
  T.BATT.TESLB = SOME_BESS;
  T.renderBatt();
  assert.match(text($('#battSum')), /^On .*, 1 of the \d+ battery stations \(50 MW\) had accepted actions\. They were paid £/);
  assert.match(text($('#battSum')), /gas turned up [\d,]+ MWh/);
  const rows = [...$('#battRank').querySelectorAll('tbody tr')];
  assert.equal(rows.length, 1);
  assert.match(text(rows[0]), /Some BESS.*Zenobe Energy Limited.*50/);
  assert.match(text(rows[0]), / h$/);
  assert.ok($('#cBatt.fig-box'));
  // the half-hour product adds up the same volumes
  T.openProduct('battgas');
  const D = T.pdata().D;
  assert.ok(D.length > 0 && D.every((r, i) => !i || r.sp > D[i - 1].sp), 'one row per half-hour');
  // volumes by half-hour from the units (the fake stack has no volumes, so build a day by hand)
  const M = {rows: [{sp: 1, t: '00:00'}, {sp: 2, t: '00:30'}], units: [
    {station: 'TESLB', fuel: 'Other (incl. batteries)', lead: 'x', offCF: 100, bidCF: -50, offVol: 10, bidVol: -5, offCost: 900, spOffV: {1: 4, 2: 6}},
    {station: 'SEAB', fuel: 'Gas (CCGT)', offVol: 30, offCost: 3600, spOffV: {2: 30}},
    {station: 'MOWEO', fuel: 'Wind', offVol: 99, offCost: 1, spOffV: {1: 99}}]};
  const B = JSON.parse(JSON.stringify(T.battDay(M)));
  assert.deepEqual(B.rows.map(r => [r.b, r.g]), [[4, 0], [6, 30]]);
  assert.deepEqual([B.bat.cost / B.bat.vol, B.gas.cost / B.gas.vol], [90, 120]);
  assert.equal(B.list[0].perMW, 1);
  assert.equal(B.list[0].use, 0.3);
  assert.ok(D.every(r => r.battery_share >= 0 && r.battery_share <= 1 || Number.isNaN(r.battery_share)));
});

test('map: batteries only, in the money views and the live view', async () => {
  const {$, w, T} = await openPage();
  T.BATT.TESLB = SOME_BESS;
  const st = T.MAPS['#map'];
  const all = st.P.pts.length;
  $('#mapKey [data-bat]').click();
  assert.equal($('#mapKey [data-bat]').getAttribute('aria-pressed'), 'true');
  assert.ok(st.P.pts.length >= 1 && st.P.pts.length < all);
  for (const p of st.P.pts) for (const s of p.kind === 'site' ? [p.st] : p.items) assert.ok(T.BATT[s.key], `${s.key} is a battery`);
  assert.match($('#mapCov').textContent, /^Batteries only\. Of the /);
  // the list notes each battery's power; Size by MW sizes and ranks by it
  assert.match($('#mapList').textContent, /50 MW/);
  $('#mapKey [data-bmw]').click();
  assert.equal($('#mapKey [data-bmw]').getAttribute('aria-pressed'), 'true');
  assert.match($('#mapKey').textContent, /Circle area: battery power \(MW out, from Elexon\).*Largest: 50 MW/);
  assert.match($('#mapList li .num').textContent, /^50 MW$/);
  $('#mapKey [data-bmw]').click();
  assert.match($('#mapList li .num').textContent, /£/);
  $('#mapKey [data-bat]').click();
  assert.equal($('#mapKey [data-bmw]'), null, 'Size by MW shows only with Batteries only');
  assert.equal(st.P.pts.length, all);
  assert.equal($('#mapKey [data-bat]').getAttribute('aria-pressed'), 'false');
  assert.ok(w.document.activeElement === $('#mapKey [data-bat]'), 'focus stays on the button');
});

test('admin: batteries get an owner suggestion from the planning database, checked before saving', async () => {
  const p = await openAdmin(), {$, w, text, T} = p;
  assert.equal(T.suggestOwner('Zenobe Energy Limited'), 'Zenobē', 'matches an existing group despite the accent');
  assert.equal(T.suggestOwner('Statera Energy & Dollymans Storage'), 'Statera Energy');
  assert.equal(T.suggestOwner('SSE Renewables'), 'SSE');
  assert.equal(T.suggestOwner('Constantine Energy Storage ltd'), 'Constantine Energy Storage');
  assert.equal(T.suggestOwner('Gresham House Asset Management Limited'), 'Gresham House Asset Management');
  assert.match(text($('#adBody')), /Batteries with a suggested owner/);
  T.BATT.TESLB = SOME_BESS;
  w.document.querySelector('li.pick[data-k=TESLB]').click();
  assert.match(text($('#adBody .adcard')), /Planning database: Zenobe Energy Limited is the operator or developer of Some Farm/);
  $('#adBody [data-act=own-suggest]').click();
  assert.equal($('[data-f=owner][data-i="0"]').value, 'Zenobē');
  assert.match($('[data-f=source][data-i="0"]').value, /Ref ID 123/);
  assert.equal(JSON.parse(JSON.stringify(T.admin().owners)).TESLB, undefined, 'nothing is saved until Save');
});

/* ---------- balancing costs, your bill and the evidence ---------- */

test('balancing costs and your bill: 12 months from NESO, per home, constraints and the early warning', async () => {
  const p = await openPage({costs: true}), {$, w, text, T} = p;
  await p.until(() => /balancing the grid cost/.test(text($('#costBody'))));
  const sum = text($('#costBody .sumline'));
  // 365 days × £115k; constraints £100k a day; demand 800,000 MWh a day
  assert.match(sum, /balancing the grid cost £42\.0m, of which constraints, as NESO categorises them, were £36\.5m \(87%\)/);
  assert.match(sum, /that is £0\.14 per MWh, or about £0 a year for a home using 2,700 kWh/);
  assert.match(text($('#costBody')), /Since Thu, 1 Oct 2026, when the current fixed rate of £12\.49\/MWh began/, 'the final rate wins over the draft');
  assert.match(text($('#costBody')), /below the rate/);
  // (21.67 − 12.49) × 2.7 MWh × 1.05 = £26
  assert.match(text($('#costBody')), /draft rate from Thu, 1 Apr 2027 is £21\.67\/MWh, up from £12\.49\. For a home using 2,700 kWh a year that is about £26 a year more/);
  w.document.querySelector('#costBody [data-crange="30"]').click();
  assert.match(text($('#costBody .sumline')), /cost £3\.45m/);
  assert.equal(w.localStorage.getItem('bmw_crange'), '30');
  // the household figure follows the guide's kWh
  $('#gKwh').value = '27000'; $('#gKwh').dispatchEvent(new w.Event('input', {bubbles: true}));
  assert.match(text($('#costBody .sumline')), /about £4 a year for a home using 27,000 kWh/);
  // and it is a data product
  T.openProduct('costs');
  assert.equal(T.pdata().D.length, 30);
  assert.deepEqual(T.pdata().S.map(r => r.category).at(-1), 'All balancing');
  assert.equal(Math.round(T.pdata().S.find(r => r.category === 'Constraints').share * 100), 87);
});

test('costs do not load in the tests unless asked, and a NESO failure is named', async () => {
  const p = await openPage(), {$, text} = p;
  assert.match(text($('#costBody')), /load from NESO after the first day/);
  // NESO answering with something unexpected: named, logged, and a way to retry
  const q = await openPage({costs: true, costsFail: true});
  await q.until(() => /Could not load/.test(text(q.$('#costBody'))));
  assert.match(text(q.$('#costBody')), /Could not load NESO's balancing costs: .+ Try again/);
  assert.ok(q.logs.some(l => /balancing costs from NESO/.test(l)));
});

test('evidence page: each finding with a number, what it points to and what the data cannot show', async () => {
  const p = await openPage({costs: true}), {$, w, text} = p;
  await p.until(() => /balancing the grid cost/.test(text($('#costBody'))));
  $('#pgTabs button[data-pg=evidence]').click();
  assert.equal($('#pgEvidence').hidden, false);
  assert.equal($('#pgTabs button[data-pg=evidence]').getAttribute('aria-current'), 'page');
  const t = text($('#evBody'));
  assert.match(t, /1\. Constraints are the largest balancing cost ?Constraints cost £36\.5m in the 12 months to Mon, 23 Nov 2026: 87% of all balancing costs/);
  assert.match(t, /Lines running full \(thermal constraints\) were 90%/);
  assert.match(t, /2\. Paying the north to turn down and the south to turn up ?On .*, NESO paid no unit in Scotland to turn down, and £[\d.]+[km]? to stations in England and Wales to turn up/);
  // the fake day has no stack volumes or market index, so findings 3 and 4 are left out rather than shown empty
  assert.doesNotMatch(t, /3\. |4\. High prices/);
  assert.match(t, /5\. What it means for a household/);
  assert.equal(w.document.querySelectorAll('#evBody .evcard').length, 4);
  for (const c of w.document.querySelectorAll('#evBody .evcard')) if (!/can't settle/.test(text(c))) assert.match(text(c), /What it points to.*What the data can't show/s);
  assert.ok(w.document.querySelectorAll('#evMon .pbars .l').length >= 12, 'constraint cost by month');
});

/* ---------- explanations and comparisons ---------- */

test('main figures compare with the day before and the 7-day average', async () => {
  const p = await openPage({compare: true}), {$, w, text, until, T} = p;
  await until(() => /compare with the day before/.test(text($('#figNote'))));
  const D = T.vs().D, prev = new Date(D + 'T12:00:00Z'); prev.setUTCDate(prev.getUTCDate() - 1);
  // offers are Seabank's £1m × day of the month plus £830k from the rest, so the day before is £1m lower (unless it is the 1st)
  const cmp = [...w.document.querySelectorAll('#figs .fig-cmp')].map(text);
  assert.equal(cmp.length, 4, 'offers, bids, BM net and trades');
  assert.match(cmp[0], /^[▲▼] ?(up|down) [\d,]+% vs day before ?[▲▼] ?(up|down) [\d,]+% vs 7-day avg$/);
  if (+D.slice(8) > 1) assert.match(cmp[0], /^▲ ?up/);
  assert.match(cmp[3], /^▲ ?up 0% vs day before/, 'trades are the same every day');
  const tipTxt = w.document.querySelector('#figs .fig-cmp span').getAttribute('data-tip');
  assert.match(tipTxt, /^\w{3}, \d+ \w{3} \d{4}: £[\d.]+m\nThis day: £[\d.]+m\nChange: \+£/);
  assert.match(text($('#figNote')), /^▲ and ▼ compare with the day before \(.+\) and the average of the 7 days before \(.+ to .+\)\.$/);
  // loading another day starts again
  const before = p.counts.cashflows;
  $('#form').dispatchEvent(new w.Event('submit', {cancelable: true}));
  await until(() => !$('#go').disabled && /Loaded/.test($('#statusText').textContent));
  await until(() => /compare with the day before/.test(text($('#figNote'))));
  assert.equal(p.counts.cashflows - before, 0, 'the day and the days before come from memory the second time');
});

test('jargon has plain-English notes on hover and keyboard focus', async () => {
  const {$, w, text} = await openPage();
  const tips = [...w.document.querySelectorAll('#rank thead [data-tip]')].map(x => x.getAttribute('data-tip'));
  assert.ok(tips.some(t => /^× market: how many times/.test(t)));
  assert.ok(tips.some(t => /^System: the share/.test(t)));
  assert.match($('#figs .fig-l .jt').getAttribute('data-tip'), /^Offers:/);
  assert.match(w.document.querySelectorAll('#figs .fig-l .jt')[1].getAttribute('data-tip'), /^Bids:/);
  assert.match(w.document.querySelector('label .jt[data-jt=x]').getAttribute('data-tip'), /^× market:/);
  // the fake API has no market index, so the hint keeps its general wording
  assert.match(text($('#thrHint')), /^Marks stations in orange when their average offer price is at least this many times/);
  // keyboard: focusing a term shows its note, Escape hides it
  const term = w.document.querySelector('#rank thead .jt');
  term.focus();
  assert.equal($('#tip').hidden, false);
  assert.equal($('#tip').textContent, term.getAttribute('data-tip'));
  w.document.dispatchEvent(new w.KeyboardEvent('keydown', {key: 'Escape'}));
  assert.equal($('#tip').hidden, true);
  // the wind label is short enough not to wrap mid-time
  assert.equal(text(w.document.querySelectorAll('#figs .fig-l')[4]), 'Wind vs forecast');
});

test('summaries above the turn-down lists and the north-south chart', async () => {
  const {$, text, T} = await openPage();
  // bids: Peterhead −£400k, Didcot B −£10k, the battery −£20k, Moray East −£600k, all paying NESO back
  assert.equal(text($('#bidSum')), 'NESO paid 0 units £0 to turn down, and 4 units paid NESO £1.03m back, so turn-down brought NESO £1.03m overall.');
  assert.match(text($('.note')), /^Why would a station pay NESO\?/);
  assert.equal(text($('#rgSum')), 'No accepted volume by region for this day.', 'the fake stack has no volumes');
  const R = [{k: '_P', label: 'North Scotland', up: 10, down: 900, upCost: 1e3, downCost: 2e6}, {k: '_J', label: 'South Eastern', up: 300, down: 100, upCost: 3e6, downCost: -1e5}, {k: 'IC', label: 'Interconnectors', up: 400, down: 0, upCost: 4e6, downCost: 0}];
  assert.equal(T.regionSentence(R), 'Most of the turn-down was in North Scotland (90% of the MWh, £2.00m in bids), and most of the turn-up was at the interconnectors (56% of the MWh, £4.00m in offers).');
  R[0].up = 300; R[1].up = 350;   // now no region has half the turn-up: 400 of 1,050 MWh at the interconnectors
  assert.match(T.regionSentence(R), /and the biggest share of the turn-up was at the interconnectors \(38% of the MWh, £4\.00m in offers\)\.$/);
  assert.equal(T.regionSentence([]), 'No accepted volume by region for this day.');
});

test('station table: search, sort by owner and the top three marked', async () => {
  const {$, w, text} = await openPage();
  const names = () => [...w.document.querySelectorAll('#rank tbody tr')].map(r => text(r.cells[1].querySelector('b')));
  assert.equal(w.document.querySelectorAll('#rank .medal').length, 3);
  assert.equal(text($('#rank tbody tr .medal.m1')), '1');
  assert.match(text($('#rank tbody tr')), /Seabank.*SSE 50%, CK Infrastructure group 50%/);
  // sort by owner, from the header: CK/SSE (Seabank), RWE (Didcot B, Great Yarmouth), SSE (Peterhead), then not mapped
  w.document.querySelector('#rank button.sorth[data-sort=owner]').click();
  assert.equal($('#rankSort').value, 'owner');
  assert.equal(w.localStorage.getItem('bmw_rsort'), 'owner');
  assert.deepEqual(names(), ['Didcot B', 'Great Yarmouth', 'Peterhead', 'Seabank', 'Some BESS']);
  assert.equal(w.document.querySelector('#rank th[aria-sort]').textContent.startsWith('Owner'), true);
  // the top-three marker stays with the station whatever the order
  assert.match(text(w.document.querySelectorAll('#rank tbody tr')[3]), /^1Seabank/);
  // search matches owners as well as names, and says when nothing matches
  const q = $('#rankQ'); q.value = 'rwe'; q.dispatchEvent(new w.Event('input'));
  assert.deepEqual(names(), ['Didcot B', 'Great Yarmouth']);
  assert.match(text($('#rankLede')), /2 of 5 stations match "rwe"/);
  q.value = 'nothing here'; q.dispatchEvent(new w.Event('input'));
  assert.match(text($('#rank tbody')), /No station matches "nothing here"/);
  // other tabs hide the controls
  $('#tabs button[data-t=lead]').click();
  assert.equal($('#rankCtl').hidden, true);
  $('#tabs button[data-t=station]').click();
  assert.equal($('#rankCtl').hidden, false);
});

test('stationKey strips the trailing unit number only', async () => {
  const {T} = await openPage();
  const cases = {'SEAB-1': 'SEAB', 'DIDCB5': 'DIDCB', 'CNQPS-4': 'CNQPS', 'KLYN-A-1': 'KLYN-A', 'MOWEO-2': 'MOWEO', 'DRAXX-12': 'DRAXX', 'ABC': 'ABC'};
  for (const [ngu, key] of Object.entries(cases)) assert.equal(T.stationKey(ngu), key, ngu);
});

test('compute skips NESO trade and null-id stack rows, splits system actions and maps links', async () => {
  const {T} = await openPage();
  const D = '2026-11-10';
  const ref = T.buildRef([
    ['T_AAA-1', 'AAA-1', 'Station A', 'CCGT', 'Lead A', 0.98, '_C', null, 'T'],
    ['I_IFG-FRAN1', 'IFG-FRAN1', 'IFA France', 'INTFR', 'Link Co', 1, null, 'FRANCE', 'I'],
  ]);
  const acc = (id, side, sp, volume, originalPrice, soFlag) => ({id, side, settlementPeriod: sp, volume, originalPrice, soFlag, settlementDate: D});
  const raw = {
    stack: [
      acc('T_AAA-1', 'offer', 1, 10, 100, true),   // £1,000 system
      acc('T_AAA-1', 'offer', 2, 5, 80, false),    // £400 energy
      acc('T_AAA-1', 'bid', 3, -4, 30, false),     // −£120
      acc('12345', 'offer', 1, 99, 999, true),     // BSAD line: skipped
      acc(null, 'offer', 1, 99, 999, true),        // null id: skipped
    ],
    cfO: [{bmUnit: 'T_AAA-1', leadPartyName: 'Lead A', settlementPeriod: 2, totalCashflow: 1400}],
    cfB: [{bmUnit: 'T_AAA-1', leadPartyName: 'Lead A', settlementPeriod: 3, totalCashflow: -120}],
    dis: [{settlementDate: D, settlementPeriod: 30, assetId: 'IFG-1', partyId: 'Trader A', cost: 5000, volume: 50},
          {settlementDate: '2026-11-09', settlementPeriod: 48, assetId: 'IFG-1', partyId: 'Trader A', cost: 7777, volume: 1}],
    mid: [], sp: [], fuel: [], wf: [], dem: [], lolp: [], warn: [],
  };
  const M = T.compute(D, raw, ref);
  assert.deepEqual(Array.from(M.units, u => u.id), ['T_AAA-1']);
  assert.equal(M.offCost, 1400);
  assert.equal(M.offVol, 15);
  assert.deepEqual({...M.split}, {offSys: 1000, offEn: 400, bidSys: 0, bidEn: -120});
  assert.equal(M.cfOff, 1400);
  assert.equal(M.cfBid, -120);
  assert.equal(M.trdCost, 5000, 'trades from another settlement date are left out');
  assert.equal(M.links[0].label, 'IFA (FR)');
  assert.equal(M.stations[0].key, 'AAA');
  assert.equal(M.stations[0].region, '_C');
});

test('holdback counts offer half-hours with a zero physical notification', async () => {
  const {T} = await openPage();
  const D = '2026-11-10';
  const u = {spOff: {1: 500, 2: 300, 3: -50}, offCost: 800};
  const pn = [
    {settlementDate: D, settlementPeriod: 1, dataset: 'PN', levelFrom: 0, levelTo: 0},
    {settlementDate: D, settlementPeriod: 1, dataset: 'MELS', levelFrom: 100, levelTo: 120},
    {settlementDate: D, settlementPeriod: 2, dataset: 'PN', levelFrom: 0, levelTo: 50},
  ];
  const h = T.holdback(D, u, pn);
  assert.equal(h.bmOnly, 500);
  assert.equal(h.hh, 1);
  assert.equal(h.hhAll, 2);
  assert.equal(h.mel, 120);
  assert.equal(h.share, 500 / 800);
  assert.equal(T.holdback(D, u, null), null);
});
