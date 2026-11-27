// Runs app/index.html in jsdom against a fake Elexon API, so the page can be checked
// without a network connection or a window. Run with: npm test
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {JSDOM} from 'jsdom';
import {sync} from '../scripts/sync-owners.mjs';

const html = readFileSync(new URL('../app/index.html', import.meta.url), 'utf8').replace(/<link[^>]+fonts[^>]*>/g, '');

// A handful of units covering: a 50/50 JV, a lead-party fallback, an unmapped battery and a 4-way JV
const REF = [
  ['T_SEAB-1', 'SEAB-1', 'Seabank 1', 'CCGT', 'Seabank Power Limited'],
  ['T_PEHE-1', 'PEHE-1', 'Peterhead 1', 'CCGT', 'SSE Thermal Generation'],
  ['T_DIDCB5', 'DIDCB5', 'Didcot B 5', 'CCGT', 'RWE Generation UK plc'],
  ['T_GYAR-1', 'GYAR-1', 'Great Yarmouth', 'CCGT', 'RWE Generation UK plc'],
  ['E_TESLB-1', 'TESLB-1', 'Some BESS', 'OTHER', 'Tesla Motors Limited'],
  ['T_MOWEO-1', 'MOWEO-1', 'Moray East 1', 'WIND', 'Moray Offshore Windfarm East'],
].map(u => ({elexonBmUnit: u[0], nationalGridBmUnit: u[1], bmUnitName: u[2], fuelType: u[3], leadPartyName: u[4],
  transmissionLossFactor: 0.98, gspGroupId: '_N', interconnectorId: null, bmUnitType: 'T'}));
const dayN = D => +D.slice(8, 10);
const OFFER = D => ({'T_SEAB-1': 1e6 * dayN(D), 'T_PEHE-1': 1e5, 'T_DIDCB5': 5e5, 'T_GYAR-1': 2e5, 'E_TESLB-1': 3e4});
const BID = () => ({'T_PEHE-1': -4e5, 'T_DIDCB5': -1e4, 'E_TESLB-1': -2e4, 'T_MOWEO-1': -6e5});

function fakeApi(path, counts) {
  let m;
  if (path.startsWith('/reference/bmunits/all')) return REF;
  if ((m = path.match(/cashflows\/all\/(offer|bid)\/(\d{4}-\d\d-\d\d)/))) {
    counts.cashflows++;
    const src = m[1] === 'offer' ? OFFER(m[2]) : BID(m[2]);
    return Object.entries(src).map(([bmUnit, v]) => ({bmUnit, leadPartyName: 'x', settlementPeriod: 20, totalCashflow: v}));
  }
  if (path.startsWith('/datasets/DISBSAD')) {
    const D = path.match(/from=(\d{4}-\d\d-\d\d)/)[1];
    return [{settlementDate: D, settlementPeriod: 30, assetId: 'IFG-1', partyId: 'Trader A', cost: 1e5, volume: 100, service: 'Energy', soFlag: true}];
  }
  return [];
}

async function openPage() {
  const counts = {cashflows: 0}, errors = [];
  const dom = new JSDOM(html, {url: 'https://example.test/', runScripts: 'dangerously', pretendToBeVisual: true, beforeParse(w) {
    w.ResizeObserver = class { observe() {} disconnect() {} };
    w.URL.createObjectURL = b => { w.__lastBlob = b; return 'blob:x'; };
    w.URL.revokeObjectURL = () => {};
    w.HTMLAnchorElement.prototype.click = function () {};
    w.fetch = async url => ({ok: true, status: 200, json: async () => ({data: fakeApi(url.replace('https://data.elexon.co.uk/bmrs/api/v1', ''), counts)})});
    w.addEventListener('error', e => errors.push(e.message));
  }});
  const w = dom.window, $ = s => w.document.querySelector(s);
  const until = async (f, ms = 5000) => { const t = Date.now(); while (!f()) { if (Date.now() - t > ms) throw new Error('timed out'); await new Promise(r => setTimeout(r, 25)); } };
  await until(() => /Loaded/.test($('#statusText').textContent));
  const text = el => el.textContent.replace(/\s+/g, ' ').trim();
  const blobText = () => new Promise(r => { const f = new w.FileReader(); f.onload = () => r(f.result); f.readAsText(w.__lastBlob); });
  return {w, $, until, text, counts, errors, blobText};
}

test('owner map in the page matches data/owners.csv', () => {
  const r = sync({check: true});
  assert.equal(r.changed, false, 'run npm run owners');
  assert.deepEqual(r.problems, []);
});

test('day view: Owner tab splits joint ventures and keeps unmapped units apart', async () => {
  const {$, text, errors, w, blobText} = await openPage();
  $('#tabs button[data-t=owner]').click();
  const rows = [...w.document.querySelectorAll('#rank tbody tr.click')].map(text);
  assert.match(rows[0], /^1›CK Infrastructure group.*£13\.0m/);          // half of Seabank's £26m on the 26th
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
  assert.deepEqual(errors, []);
});

test('owners over a period: totals reconcile and repeat runs come from the cache', async () => {
  const {$, until, text, counts, w} = await openPage();
  $('#oFrom').value = '2026-11-01'; $('#oTo').value = '2026-11-05';
  const before = counts.cashflows;
  $('#ownForm').dispatchEvent(new w.Event('submit', {cancelable: true}));
  await until(() => !$('#ownGo').disabled);
  assert.equal(counts.cashflows - before, 10);
  const tot = text($('#own tr.tot'));
  // offers: Seabank 1+2+3+4+5 = £15m plus £0.83m a day of others; bids £1.03m a day
  assert.match(tot, /Total, 5 days£14\.0m£19\.1m−£5\.15m/);
  const again = counts.cashflows;
  $('#ownForm').dispatchEvent(new w.Event('submit', {cancelable: true}));
  await until(() => !$('#ownGo').disabled);
  assert.equal(counts.cashflows - again, 0, 'days older than three days should be cached');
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
