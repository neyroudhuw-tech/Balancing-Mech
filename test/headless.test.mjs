// Runs app/index.html in jsdom against a fake Elexon API, so the page can be checked
// without a network connection or a window. Run with: npm test
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync, readdirSync} from 'node:fs';
import {JSDOM, VirtualConsole} from 'jsdom';
import {IDBFactory} from 'fake-indexeddb';
import {sync} from '../scripts/sync-owners.mjs';
import {sync as syncLocations} from '../scripts/sync-locations.mjs';
import {sync as syncConfig} from '../scripts/sync-config.mjs';
import {sync as syncBatteries} from '../scripts/sync-batteries.mjs';
import {sync as syncPipeline} from '../scripts/sync-pipeline.mjs';
import {sync as syncAreas} from '../scripts/sync-areas.mjs';
import {areaRows, councilName} from '../scripts/build-areas.mjs';
import {sync as syncShapes} from '../scripts/sync-shapes.mjs';
import {proj} from '../scripts/build-shapes.mjs';
import {bngToLatLon} from '../scripts/build-batteries.mjs';
import {pipelineRows} from '../scripts/build-pipeline.mjs';
import {sync as syncTec} from '../scripts/sync-tec.mjs';
import {queueRows, techOf, windowOf} from '../scripts/build-tec.mjs';
import {sync as syncPlans} from '../scripts/sync-plans.mjs';
import {sync as syncCase} from '../scripts/sync-case.mjs';
import {sync as syncBills} from '../scripts/sync-bills.mjs';
import {sync as syncFrance} from '../scripts/sync-france.mjs';
import {planRows, areaName, MEASURES} from '../scripts/build-plans.mjs';
import {sync as syncHeadroom} from '../scripts/sync-headroom.mjs';
import {statusOf, ssenWhy, ssenRows, npgRows, withIds, ecrTotals, cleanName} from '../scripts/build-headroom.mjs';
import {mergeChanges} from '../scripts/admin-write.mjs';
import {pageOf} from '../worker/plain.mjs';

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
  generationCapacity: {'T_SEAB-1': 1234, 'T_PEHE-1': 1180, 'T_DIDCB5': 735, 'T_GYAR-1': 420, 'E_TESLB-1': 5, 'T_MOWEO-1': 950}[u[0]] ?? null,
  transmissionLossFactor: 0.98, gspGroupId: u[5] ? null : '_N', interconnectorId: u[5] || null, bmUnitType: u[5] ? 'I' : 'T'}));
// the made-up money grows with the day of the month. Where yesterday was the 1st it carries on from the month before, so the
// tests that look at yesterday don't fail on the 2nd of every month
const YDAY = new Date(Date.parse(new Intl.DateTimeFormat('en-CA', {timeZone: 'Europe/London'}).format(new Date()) + 'T12:00Z') - 864e5).toISOString().slice(0, 10);
const dayN = D => D === YDAY && D.endsWith('-01') ? 32 : +D.slice(8, 10);
// the fake day's money as the page writes it: one decimal from £10m, two below
const fakeM = v => '£' + v.toFixed(v >= 10 ? 1 : 2).replace('.', '\\.') + 'm';
const OFFER = D => ({'T_SEAB-1': 1e6 * dayN(D), 'T_PEHE-1': 1e5, 'T_DIDCB5': 5e5, 'T_GYAR-1': 2e5, 'E_TESLB-1': 3e4});
const BID = () => ({'T_PEHE-1': -4e5, 'T_DIDCB5': -1e4, 'E_TESLB-1': -2e4, 'T_MOWEO-1': -6e5});

// Live view: one settlement period around "now". Seabank is instructed 100 MW above its plan,
// Moray East 200 MW below; France is importing 1,000 MW and NSL exporting 700 MW.
const NESO_ROWS = [{'Constraint Group': 'SCOTEX', Limit_MW: 5000, Flow_MW: '6000', d: '2026-11-28T23:30:00'}, {'Constraint Group': 'FLOWSTH', Limit_MW: 10000, Flow_MW: '5000'}];
const liveIso = min => new Date(Date.now() + min * 60e3).toISOString().slice(0, 19) + 'Z';
// a published warning keeps its publish time: fixed once for the run, so asking again gives the same warning
const WARN_AT = liveIso(-90);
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
  if (path.startsWith('/datasets/SYSWARN?publishDateTimeFrom=' + new Date(Date.now() - 864e5).getUTCFullYear()) && /T\d\d:\d\dZ&/.test(path) && !/T00:00Z&publishDateTimeTo=\d{4}-\d\d-\d\dT23:59Z$/.test(path))
    return [{publishTime: WARN_AT, warningType: 'ELECTRICITY MARGIN NOTICE', warningText: 'A margin notice for the evening peak.'}];
  return null;
}
// Demand and weather for the demand section: temperature follows the season and the hour; demand rises as it gets colder,
// has a daytime hump and is lower at weekends (settlement periods treated as UTC half-hours, close enough for the fakes)
const fakeTemp = (D, h) => { const doy = (Date.parse(D + 'T12:00Z') - Date.parse(D.slice(0, 4) + '-01-01T12:00Z')) / 864e5; return 10 - 6 * Math.cos(2 * Math.PI * (doy - 15) / 365) + 3 * Math.sin(2 * Math.PI * (h - 9) / 24); };
let NDF_NULL = false;
const fakeDemand = (D, sp) => { const d = new Date(D + 'T12:00Z').getUTCDay(); return Math.round(26000 + 7000 * Math.sin(Math.PI * sp / 49) - 500 * fakeTemp(D, (sp - 1) / 2) - (d === 0 || d === 6 ? 3000 : 0)); };
function fakeMeteo(url) {
  if (!url.includes('open-meteo.com/')) return null;
  const q = new URL(url).searchParams, day = k => new Date(Date.now() + k * 864e5).toISOString().slice(0, 10);
  const [a, b] = q.get('start_date') ? [q.get('start_date'), q.get('end_date')] : [day(-q.get('past_days')), day(+q.get('forecast_days') - 1)];
  const suf = (q.get('hourly') || '').includes('_previous_day1') ? '_previous_day1' : '', time = [], T = [], R = [], V = [];
  for (let D = a; D <= b; D = new Date(Date.parse(D + 'T12:00Z') + 864e5).toISOString().slice(0, 10))
    for (let h = 0; h < 24; h++) { time.push(`${D}T${String(h).padStart(2, '0')}:00`); T.push(fakeTemp(D, h)); R.push(h > 7 && h < 17 ? 200 : 0); V.push(8); }
  return Array.from({length: 7}, () => ({hourly: {time, ['temperature_2m' + suf]: T, ['shortwave_radiation' + suf]: R, ['wind_speed_100m' + suf]: V}}));
}
let SOLAR_GAP = [];
// the 48-hour forecasts test switches on Elexon's wind forecast and margin forecast (the day load asks for them too)
let WINDFC = false;
// battery revenue: extra cashflows by unit ({offer: {unit: £}, bid: {…}}), set by the test that needs them
let BR_CF = null;
const brDay = (from) => new Date(Date.parse(from) + 864e5).toISOString().slice(0, 10);   // from = the day before, 22:00
let METER = null;
function fakeApi(path, counts) {
  let m;
  // planned output for Coalburn 1: charging at 100 MW in half-hours 1 to 8, exporting 100 MW in 30 to 37
  if (BR_CF && (m = path.match(/^\/datasets\/PN\/stream\?from=([^&]+)&to=[^&]+&(.*)$/))) {
    counts.pn = (counts.pn || 0) + 1;
    const D = brDay(m[1]), t0 = Date.parse(D + 'T00:00Z'), out = [];
    for (const u of new URLSearchParams(m[2]).getAll('bmUnit')) if (u === 'T_COALB-1')
      for (let sp = 1; sp <= 48; sp++) { const lv = sp <= 8 ? -100 : sp >= 30 && sp <= 37 ? 100 : 0; out.push({dataset: 'PN', settlementDate: D, settlementPeriod: sp, timeFrom: new Date(t0 + (sp - 1) * 18e5).toISOString(), timeTo: new Date(t0 + sp * 18e5).toISOString(), levelFrom: lv, levelTo: lv, bmUnit: u}); }
    return out;
  }
  // planned output against the meter (METER: unit → its plan in MW, its metered MWh a half-hour, and optionally the offers and
  // bids accepted in half-hour 20). Days up to 20 before today are settled (SF); later ones are the early run
  if (METER && (m = path.match(/^\/datasets\/B1610\/stream\?settlementDateFrom=([\d-]+)&settlementDateTo=([\d-]+)&settlementPeriodFrom=1&settlementPeriodTo=50&(.*)$/))) {
    const out = [], last = new Date(Date.now() - 20 * 864e5).toISOString().slice(0, 10);
    for (let D = m[1]; D <= m[2]; D = new Date(Date.parse(D + 'T12:00Z') + 864e5).toISOString().slice(0, 10))
      for (const u of new URLSearchParams(m[3]).getAll('bmUnit')) { const x = METER[u] || (/DRAXX|SGRWO/.test(u) ? {met: 5} : null);
        if (x?.met != null) for (let sp = 1; sp <= 48; sp++) out.push({bmUnit: u, settlementDate: D, settlementPeriod: sp, settlementRunType: D > last ? 'II' : 'SF', quantity: D > last ? 0 : typeof x.met === 'function' ? x.met(sp) : x.met}); }
    return out;
  }
  if (METER && (m = path.match(/^\/datasets\/PN\/stream\?from=([\d-]+)T22:00Z&to=([\d-]+)T02:00Z&(.*)$/))) {
    const out = [];
    for (let t = Date.parse(m[1] + 'T00:00Z'); t <= Date.parse(m[2] + 'T00:00Z'); t += 864e5) for (const u of new URLSearchParams(m[3]).getAll('bmUnit')) if (METER[u]?.mw != null)
      for (let sp = 1; sp <= 48; sp++) { const a = t + (sp - 1) * 18e5, v = typeof METER[u].mw === 'function' ? METER[u].mw(sp) : METER[u].mw, D = new Date(t).toISOString().slice(0, 10);
        // two pieces a half-hour, as Elexon sends a ramp
        for (const [i, n] of [[0, 10], [10, 30]]) out.push({bmUnit: u, settlementDate: D, settlementPeriod: sp, timeFrom: new Date(a + i * 6e4).toISOString(), timeTo: new Date(a + n * 6e4).toISOString(), levelFrom: v, levelTo: v}); }
    return out;
  }
  if (METER && (m = path.match(/indicative\/volumes\/all\/(offer|bid)\/([\d-]+)\?(.*)$/))) return new URLSearchParams(m[3]).getAll('bmUnit').filter(u => METER[u]?.[m[1]])
    .flatMap(u => [['Original', METER[u][m[1]]], ['Tagged', METER[u][m[1]] / 2], ['Repriced', 0]].map(([dataType, v]) => ({bmUnit: u, settlementDate: m[2], settlementPeriod: 20, dataType, totalVolumeAccepted: v})));
  // market index (only for the battery revenue tests: the day load asks too): £40 while charging, £140 while exporting (half-hour 31 had no trades), £80 otherwise
  if (BR_CF && (m = path.match(/^\/balancing\/pricing\/market-index\?from=([^&]+)/))) {
    const D = brDay(m[1]);
    return Array.from({length: 48}, (_, i) => i + 1).map(sp => ({dataProvider: 'APXMIDP', settlementDate: D, settlementPeriod: sp, price: sp === 31 ? 0 : sp <= 8 ? 40 : sp >= 30 && sp <= 37 ? 140 : 80, volume: sp === 31 ? 0 : 100}));
  }
  const live = fakeLive(path, counts); if (live) return live;
  // turn-down by unit and half-hour for the battery what-if: 40 MWh in half-hours 10 to 30; NESO paid £60/MWh up to 19, was paid £20/MWh after
  // (not while the battery revenue test runs: it asks the same question for its own units)
  if (!BR_CF && (m = path.match(/indicative\/(volumes|cashflows)\/all\/bid\/(\d{4}-\d\d-\d\d)\?(.*bmUnit=.*)$/))) {
    const units = [...new URLSearchParams(m[3]).getAll('bmUnit')], out = [];
    for (const u of units) for (let sp = 10; sp <= 30; sp++) {
      if (m[1] === 'volumes') out.push({settlementDate: m[2], settlementPeriod: sp, bmUnit: u, dataType: 'Original', totalVolumeAccepted: 0}, {settlementDate: m[2], settlementPeriod: sp, bmUnit: u, dataType: 'Tagged', totalVolumeAccepted: -40});
      else out.push({settlementDate: m[2], settlementPeriod: sp, bmUnit: u, createdDateTime: '2026-12-02T10:00:00Z', totalCashflow: sp < 20 ? 2400 : -800});
    }
    return out;
  }
  if (path.startsWith('/reference/bmunits/all')) return REF;
  if ((m = path.match(/cashflows\/all\/(offer|bid)\/(\d{4}-\d\d-\d\d)/))) {
    counts.cashflows++;
    const src = {...(m[1] === 'offer' ? OFFER(m[2]) : BID(m[2])), ...(BR_CF?.[m[1]] || {})};
    return Object.entries(src).map(([bmUnit, v]) => ({bmUnit, leadPartyName: 'x', settlementPeriod: 20, createdDateTime: '2026-11-29T01:00:00Z', totalCashflow: v}));
  }
  if ((m = path.match(/demand\/outturn\?settlementDateFrom=(\d{4}-\d\d-\d\d)&settlementDateTo=(\d{4}-\d\d-\d\d)/))) {
    const out = [];
    for (let D = m[1]; D <= m[2]; D = new Date(Date.parse(D + 'T12:00Z') + 864e5).toISOString().slice(0, 10))
      for (let sp = 1; sp <= 48; sp++) out.push({settlementDate: D, settlementPeriod: sp, initialTransmissionSystemDemandOutturn: 25000, initialDemandOutturn: fakeDemand(D, sp)});
    return out;
  }
  // NESO's day-ahead forecast: the day after the publish time, 500 MW high (NDF_NULL: national demand null, as Elexon's
  // history endpoint has given it since 18 Dec 2026, with the NDF dataset still carrying it)
  if ((m = path.match(/^\/forecast\/demand\/day-ahead\/history\?publishTime=(\d{4}-\d\d-\d\d)/))) {
    const D = new Date(Date.parse(m[1] + 'T12:00Z') + 864e5).toISOString().slice(0, 10);
    return Array.from({length: 48}, (_, i) => ({publishTime: path.split('publishTime=')[1], settlementDate: D, settlementPeriod: i + 1, transmissionSystemDemand: 25000, nationalDemand: NDF_NULL ? null : fakeDemand(D, i + 1) + 500}));
  }
  if ((m = path.match(/^\/datasets\/NDF\?publishDateTimeFrom=([\dT:Z-]+)&publishDateTimeTo=(\d{4}-\d\d-\d\d)T(\d\d:\d\d)Z/))) {
    const D = new Date(Date.parse(m[2] + 'T12:00Z') + 864e5).toISOString().slice(0, 10);
    const rows = pt => Array.from({length: 48}, (_, i) => ({dataset: 'NDF', publishTime: pt, settlementDate: D, settlementPeriod: i + 1, demand: fakeDemand(D, i + 1) + 500 + (pt.endsWith('43:00Z') ? 0 : 99)}));
    return [...rows(m[2] + 'T11:13:00Z'), ...rows(m[2] + 'T11:43:00Z')];
  }
  // generation by fuel: gas and wind swap at midday; France importing, NSL exporting; pumping before 03:00
  if ((m = path.match(/^\/datasets\/FUELHH\?settlementDateFrom=(\d{4}-\d\d-\d\d)&settlementDateTo=(\d{4}-\d\d-\d\d)/))) {
    const out = [];
    for (let D = m[1]; D <= m[2]; D = new Date(Date.parse(D + 'T12:00Z') + 864e5).toISOString().slice(0, 10))
      out.push(...Array.from({length: 48}, (_, i) => i + 1).flatMap(sp => [['CCGT', sp <= 24 ? 10000 : 4000], ['WIND', sp <= 24 ? 3000 : 9000], ['NUCLEAR', 4000], ['INTFR', 1000], ['INTNSL', -500], ['PS', sp < 6 ? -200 : 300]]
        .map(([fuelType, generation]) => ({settlementDate: D, settlementPeriod: sp, fuelType, generation}))));
    return out;
  }
  // Elexon's wind forecast: 5,000 MW every half-hour for 48 hours from the publish time (December, so UTC is UK time)
  if (WINDFC && (m = path.match(/^\/forecast\/generation\/wind\/history\?publishTime=([^&]+)/))) {
    const P = Date.parse(m[1]), out = [];
    for (let t = Math.ceil(P / 18e5) * 18e5; t < P + 48 * 36e5; t += 18e5) {
      const d = new Date(t), D = d.toISOString().slice(0, 10);
      out.push({publishTime: new Date(P).toISOString().slice(0, 19) + 'Z', startTime: d.toISOString().slice(0, 19) + 'Z', settlementDate: D, settlementPeriod: d.getUTCHours() * 2 + (d.getUTCMinutes() >= 30 ? 1 : 0) + 1, generation: 5000});
    }
    return out;
  }
  // NESO's de-rated margin forecast: 4,000 MW at the shortest lead time (2,500 MW in the fifth half-hour), 9,999 MW at a longer one
  if (WINDFC && (m = path.match(/^\/forecast\/system\/loss-of-load\?from=([^&]+)&to=([^&]+)/))) {
    const out = []; let i = 0;
    for (let t = Math.floor(Date.parse(m[1]) / 18e5) * 18e5; t < Date.parse(m[2]); t += 18e5, i++) {
      const d = new Date(t), D = d.toISOString().slice(0, 10), sp = d.getUTCHours() * 2 + (d.getUTCMinutes() >= 30 ? 1 : 0) + 1;
      out.push({settlementDate: D, settlementPeriod: sp, forecastHorizon: 8, deratedMargin: 9999, lossOfLoadProbability: 0}, {settlementDate: D, settlementPeriod: sp, forecastHorizon: 1, deratedMargin: i === 4 ? 2500 : 4000, lossOfLoadProbability: 0});
    }
    return out;
  }
  if ((m = path.match(/^\/(generation\/actual\/per-type|forecast\/generation)\/wind-and-solar.*from=(\d{4}-\d\d-\d\d)&to=(\d{4}-\d\d-\d\d)/))) {
    const out = [], fc = m[1] !== 'generation/actual/per-type';
    for (let D = m[2]; D <= m[3]; D = new Date(Date.parse(D + 'T12:00Z') + 864e5).toISOString().slice(0, 10)) {
      if (SOLAR_GAP.includes(D)) continue;
      for (let i = 0; i < 11; i++) out.push({settlementDate: D, settlementPeriod: 20 + i, psrType: 'Solar', quantity: fc ? 550 : 500});
      for (let sp = 1; sp <= 48; sp++) out.push({settlementDate: D, settlementPeriod: sp, psrType: 'Wind Onshore', quantity: fc ? 2200 : 2000}, {settlementDate: D, settlementPeriod: sp, psrType: 'Wind Offshore', quantity: fc ? 5400 : 6000});
    }
    return out;
  }
  if (path.startsWith('/datasets/DISBSAD')) {
    const D = path.match(/from=(\d{4}-\d\d-\d\d)/)[1];
    return [{settlementDate: D, settlementPeriod: 30, assetId: 'IFG-1', partyId: 'Trader A', cost: 1e5, volume: 100, service: 'Energy', soFlag: true}];
  }
  return [];
}

// opts.status(path) → HTTP status to return; opts.hang(path) → never answer (until aborted);
// opts.now → the page's clock (a date, for what depends on the day it is read); opts.idb → an IndexedDB for the page (default: a fresh fake one; false: none, as in some browsers); opts.seed(window) → runs before the page script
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
  const dom = new JSDOM(opts.html || html, {url: opts.url || 'https://example.test/', runScripts: 'dangerously', pretendToBeVisual: true, virtualConsole, beforeParse(w) {
    w.__bmwTest = {saved: !!opts.saved, gas: !!opts.gas, timeout: 100, backoff: 0, playStep: 20, compare: !!opts.compare, costs: !!opts.costs, europe: !!opts.europe, tariffs: !!opts.tariffs, demand: !!opts.demand, lab: !!opts.lab, f48: !!opts.f48, ranges: !!opts.ranges, watch: !!opts.watch, limits: !!opts.limits, cfd: !!opts.cfd, farms: !!opts.farms, chk: !!opts.chk, c24: !!opts.c24, settled: !!opts.settled, skips: !!opts.skips, demDays: opts.demDays, demFc: opts.demFc};
    if (opts.now) { const at = Date.parse(opts.now); w.Date = class extends Date { constructor(...a) { if (a.length) super(...a); else super(at); } static now() { return at; } }; }
    if (opts.bmw) w.bmw = opts.bmw(w);
    w.ResizeObserver = class { observe() {} disconnect() {} };
    // WebCrypto and text encoding, as browsers have them (Pro keys are checked with Ed25519)
    Object.defineProperty(w, 'crypto', {value: globalThis.crypto, configurable: true}); w.TextEncoder = TextEncoder; w.TextDecoder = TextDecoder;
    w.URL.createObjectURL = b => { w.__lastBlob = b; return 'blob:x'; };
    w.URL.revokeObjectURL = () => {};
    // downloads go nowhere; the menu's links (real links the page handles itself) are clicked as in a browser
    w.HTMLAnchorElement.prototype.click = function () { if (this.closest('#side') || this.dataset.ex) this.dispatchEvent(new w.MouseEvent('click', {bubbles: true, cancelable: true})); };
    if (opts.idb !== false) w.indexedDB = opts.idb || new IDBFactory();
    w.fetch = (url, init = {}) => {
      if (url.startsWith('https://api.neso.energy/')) {
        counts.neso = (counts.neso || 0) + 1;
        // NESO's embedded solar and wind forecasts: a yearly archive per year, each day's latest by noon the day before
        if (url.includes('package_show?id=embedded-wind-and-solar-forecasts')) {
          if (opts.noEmb) return Promise.resolve({ok: false, status: 503, json: async () => ({})});
          const y = new Date().getUTCFullYear();
          return Promise.resolve({ok: true, status: 200, json: async () => ({success: true, result: {resources: [{id: 'emb' + (y - 1), name: `Embedded Solar and Wind Forecast Archive ${y - 1}`}, {id: 'emb' + y, name: `Embedded Solar and Wind Forecast Archive ${y}`}, {id: 'x', name: 'Embedded Definition'}]}})});
        }
        if (decodeURIComponent(url).includes('EMBEDDED_WIND_FORECAST')) {
          const u = decodeURIComponent(url), y = (u.match(/FROM "emb(\d{4})"/) || [])[1], from = (u.match(/>= '(\d{4}-\d\d-\d\d)'/) || [])[1], records = [];
          const end = new Date(Date.now() + 864e5).toISOString().slice(0, 10);
          if (y && from) for (let D = from; D <= end; D = new Date(Date.parse(D + 'T12:00Z') + 864e5).toISOString().slice(0, 10))
            if (D.startsWith(y)) for (let sp = 1; sp <= 48; sp++) records.push({d: D + 'T00:00:00', sp, w: 1000, s: sp > 16 && sp < 34 ? 2000 : 0});
          // the current file, asked for one day the archives don't hold yet: tomorrow on 31 December
          const day = !y && (u.match(/= '(\d{4}-\d\d-\d\d)'/) || [])[1];
          if (day) for (let sp = 1; sp <= 48; sp++) records.push({d: day + 'T00:00:00', sp, w: 1000, s: sp > 16 && sp < 34 ? 2000 : 0});
          return Promise.resolve({ok: true, status: 200, json: async () => ({success: true, result: {records}})});
        }
        // NESO's record of its day-ahead forecasts (09:30 the day before): 400 MW high, to yesterday
        if (url.includes('08e41551-80f8-4e28-a416-ea473a695db9')) {
          if (opts.noNesoHist) return Promise.resolve({ok: false, status: 503, json: async () => ({})});
          const from = decodeURIComponent(url).match(/>= '(\d{4}-\d\d-\d\d)'/)[1], records = [];
          for (let D = from; D < new Date().toISOString().slice(0, 10); D = new Date(Date.parse(D + 'T12:00Z') + 864e5).toISOString().slice(0, 10))
            for (let sp = 1; sp <= 48; sp++) records.push({Date: D + 'T00:00:00', Settlement_Period: sp, Demand_Forecast: fakeDemand(D, sp) + 400});
          return Promise.resolve({ok: true, status: 200, json: async () => ({success: true, result: {records}})});
        }
        // NESO's response and reserve results by unit: per day, Coalburn 1 £100 of MW × £/MW/h in response (4-hour blocks),
        // Coalburn 2 £200 in quick reserve (half-hours), and an aggregated unit outside the list £50 in response
        if (opts.battrev) {
          const u = decodeURIComponent(url);
          if (u.includes('package_show?id=eac-auction-results')) return Promise.resolve({ok: true, status: 200, json: async () => ({success: true, result: {resources: [{id: 'rr', name: 'NESO Response-Reserve Results By Unit', datastore_active: true}, {id: 'rr23', name: 'NESO Response-Reserve Results By Unit FY2023 (Archive)', datastore_active: true}, {id: 'bo', name: 'NESO Response-Reserve Buy Orders', datastore_active: true}]}})});
          if (u.includes('"auctionUnit"')) {
            if (opts.battrev === 'fail' || (opts.battrev === 'noprod' && u.includes('"auctionProduct"'))) return Promise.resolve({ok: false, status: 503, json: async () => ({})});
            (counts.auction = counts.auction || []).push(u);
            const from = u.match(/>='(\d{4}-\d\d-\d\d)'/)[1], to = u.match(/<'(\d{4}-\d\d-\d\d)'/)[1], records = [];
            if (u.includes('FROM "rr"')) for (let D = from; D < to; D = new Date(Date.parse(D + 'T12:00Z') + 864e5).toISOString().slice(0, 10))
              records.push({u: 'COALB-1', s: 'Response', d: D + 'T00:00:00', v: '100', n: '-20', p: 'Trader', ...(u.includes('"auctionProduct"') ? {pr: 'Dynamic Containment LF'} : {})}, {u: 'COALB-2', s: 'Quick Reserve', d: D, v: 200, p: 'Trader'}, {u: 'AG-XYZ01', s: 'Response', d: D, v: 50, p: 'Aggregator Ltd'});
            return Promise.resolve({ok: true, status: 200, json: async () => ({success: true, result: {records}})});
          }
        }
        // NESO's skip rates: Coalburn's battery units, a unit under the same station code that is not the battery, and a unit
        // outside the list; November 2026 and a year before, and one of the two days asked for ('fail' refuses them)
        if (opts.skips) {
          const u = decodeURIComponent(url), ans = result => Promise.resolve({ok: true, status: 200, json: async () => ({success: true, result})});
          if (/skip-rates|skipped_volume_MWh/.test(u) && opts.skips === 'fail') return Promise.resolve({ok: false, status: 503, json: async () => ({})});
          if (u.includes('package_show?id=skip-rates')) return ans({resources: [['sk5', 'Stage 5 PSA Skip Rate by Technology'], ['dsf', 'Stage 5 DSF Technology-Specific Skip Rate'], ['skbm', 'Skip Rate - In Merit All Balancing Mechanism - December 2026'], ['sku', 'Skip Rate - In Merit Post System Action - December 2026']].map(([id, name]) => ({id, name, datastore_active: true}))});
          const rec = (keys, L) => ans({records: L.map(x => Object.fromEntries(keys.map((k, i) => [k, String(x[i])])))});
          if (u.includes('FROM "sk5"')) {
            (counts.skips = counts.skips || []).push(u);
            if (u.includes('date_trunc')) return rec(['m', 'f', 's', 'sk', 'im'], [['2025-11-01', 'BATTERY', 'Offer', 40, 100], ['2025-11-01', 'BATTERY', 'Bid', 30, 100], ['2026-11-01', 'BATTERY', 'Offer', 60, 100], ['2026-11-01', 'BATTERY', 'Bid', 50, 100], ['2026-11-01', 'CCGT', 'Offer', 20, 100]]);
            return rec(['d', 'f', 's', 'sk', 'im'], [['2026-12-01', 'BATTERY', 'Offer', 700, 1000], ['2026-12-01', 'BATTERY', 'Bid', 50, 200], ['2026-12-01', 'CCGT', 'Offer', 25, 100]]);
          }
          if (u.includes('FROM "sku"')) { counts.skips.push(u); return rec(['u', 's', 'sk', 'im'], [['COALB-1', 'Offer', 300, 400], ['COALB-2', 'Offer', 100, 400], ['COALB-1', 'Bid', 50, 200], ['COALB-9', 'Offer', 290, 290], ['AG-XYZ01', 'Offer', 10, 10]]); }
        }
        // NESO's day-ahead boundary forecasts for the loaded day: SCOTEX above its limit in the first 24 half-hours
        if (decodeURIComponent(url).includes(' AS bt')) {
          if (opts.noBounds) return Promise.resolve({ok: false, status: 503, json: async () => ({})});
          const D = decodeURIComponent(url).match(/>= '(\d{4}-\d\d-\d\d)'/)[1], records = [];
          for (let i = 0; i < (opts.noForecast ? 0 : 48); i++) {
            const t = `${D}T${String(i >> 1).padStart(2, '0')}:${i % 2 ? '30' : '00'}:00`;
            records.push({bg: 'SCOTEX', bt: t, bl: 5000, bf: String(i < 24 ? 5600 : 3000)}, {bg: 'FLOWSTH', bt: t, bl: 10000, bf: '4000'});
          }
          return Promise.resolve({ok: true, status: 200, json: async () => ({success: true, result: {records}})});
        }
        // NESO's 24-month forecasts: two runs, £100m a month in the first and £110m in the second, and a dip in one week's limit
        if (opts.c24 && /resource_id=(28b85d3f|3c359e33)/.test(url)) {
          const lim = url.includes('3c359e33');
          if (opts.c24 === 'fail' || (opts.c24 === 'nolim' && lim)) return Promise.resolve({ok: false, status: 503, json: async () => ({})});
          const M = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'], nm = i => `${M[i % 12]}-${26 + Math.floor(i / 12)}`;
          const records = lim ? Array.from({length: 53}, (_, i) => ({YEAR: String(i ? 2027 : 2026), 'Week No': String(i || 53), SCOTEX: i === 20 ? 3300 : 5000, SEIMPPR2: 6000, FLOWSTH: ''}))
            : [[9, 100], [10, 110]].flatMap(([run, c]) => Array.from({length: 24}, (_, i) => ({'Model Month': nm(run), 'Forecast Month': nm(run + 1 + i), 'Forecast Constraint Cost': String(i === 11 ? c * 2 : c), 'Forecast Constraint Volume': '-500'})));
          return Promise.resolve({ok: true, status: 200, json: async () => ({success: true, result: {records}})});
        }
        const fc = opts.costs && !opts.costsFail && fakeCosts(url);
        if (fc) return Promise.resolve({ok: true, status: 200, json: async () => ({success: true, result: fc})});
        return Promise.resolve({ok: true, status: 200, json: async () => ({success: true, result: {records: opts.neso || NESO_ROWS}})});
      }
      if (opts.proxy && url.includes('/proxy/')) return opts.proxy(url, init);
      if (url.startsWith('https://api.anthropic.com/')) { counts.claude = (counts.claude || 0) + 1; return opts.claude ? opts.claude(url, init) : Promise.resolve({ok: false, status: 404, json: async () => ({})}); }
      if (url.startsWith('https://api.carbonintensity.org.uk/')) {
        if (opts.noCarbon) return Promise.resolve({ok: false, status: 503, json: async () => ({})});
        const D = url.match(/(\d{4}-\d\d-\d\d)/)[1], t0 = Date.parse(D + 'T00:00Z');
        return Promise.resolve({ok: true, status: 200, json: async () => ({data: Array.from({length: 48}, (_, i) => ({from: new Date(t0 + i * 18e5).toISOString().slice(0, 16) + 'Z', intensity: {forecast: 0, actual: 200 - i}}))})});
      }
      if (!url.startsWith(API)) {
        counts.open = (counts.open || 0) + 1;
        const tx = opts.text?.(url);
        if (tx != null) return Promise.resolve({ok: true, status: 200, text: async () => tx});
        const j = opts.open?.(url);
        return Promise.resolve(j ? {ok: true, status: 200, json: async () => j} : {ok: false, status: 404, json: async () => ({})});
      }
      const path = url.replace(API, '');
        if (opts.costs && path.startsWith('/demand/outturn/daily')) return Promise.resolve({ok: true, status: 200, json: async () => ({data: COST_DAYS.map(D => ({settlementDate: D, demand: 800000}))})});
      if (opts.hang?.(path)) return new Promise((_, rej) => init.signal?.addEventListener('abort', () => rej(new w.DOMException('aborted', 'AbortError'))));
      const status = opts.status?.(path) || 200;
      return Promise.resolve({ok: status < 300, status, json: async () => ({data: status < 300 ? fakeApi(path, counts) : []})});
    };
    if (opts.wrapFetch) w.fetch = opts.wrapFetch(w.fetch);
    w.addEventListener('error', e => errors.push(e.message));
    opts.seed?.(w);
  }});
  const w = dom.window, $ = s => w.document.querySelector(s);
  const until = async (f, ms = 5000) => { const t = Date.now(); while (!f()) { if (Date.now() - t > ms) throw new Error('timed out'); await new Promise(r => setTimeout(r, 25)); } };
  if (opts.wait !== false) try { await until(() => /Loaded|Could not load/.test($('#statusText').textContent)); } catch (e) { throw new Error('page did not load: ' + $('#statusText').textContent.slice(0, 200) + ' | ' + errors.slice(0, 2).join(' | ')); }
  const text = el => el.textContent.replace(/\s+/g, ' ').trim();
  const blobText = () => new Promise(r => { const f = new w.FileReader(); f.onload = () => r(f.result); f.readAsText(w.__lastBlob); });
  return {w, $, until, text, counts, errors, logs, blobText, T: w.__bmwTest};
}
const runOwners = async (p, a, b) => {
  p.$('#oFrom').value = a; p.$('#oTo').value = b;
  p.$('#ownForm').dispatchEvent(new p.w.Event('submit', {cancelable: true}));
  await p.until(() => !p.$('#ownGo').disabled);
};

test('the page is ConstraintIQ, with a link preview card and web wording', async () => {
  assert.match(html, /<title>ConstraintIQ \| GB Grid Constraint Costs and Your Energy Bill<\/title>/);
  const desc = html.match(/<meta name="description" content="([^"]+)"/)[1];
  assert.match(desc, /constraints on Great Britain&#8217;s transmission grid cost/);
  assert.ok(html.includes(`<meta property="og:description" content="${desc}">`), 'the link preview says the same');
  assert.doesNotMatch(html.slice(0, html.indexOf('<body')), /who got paid/i, 'wider than who got paid');
  for (const k of ['og:title', 'og:description', 'og:url', 'og:image']) assert.match(html, new RegExp(`<meta property="${k}" content="[^"]+">`), k);
  assert.match(html, /<meta property="og:image" content="https:\/\/constraintiq\.uk\/og\.png">/);
  const png = readFileSync(new URL('../app/og.png', import.meta.url));
  assert.equal(png.subarray(1, 4).toString(), 'PNG');
  assert.equal(png.readUInt32BE(16), 1200);
  assert.equal(png.readUInt32BE(20), 630);
  // a web copy says "in this browser", never "on this computer", where visitors can see it
  const {w, T} = await openPage();
  const here = [...w.document.querySelectorAll('[data-here]')].map(e => e.textContent);
  assert.ok(here.length >= 2 && here.every(t => t === 'in this browser'), here.join(' | '));
  assert.match(T.STAMP, /^Source: ConstraintIQ \(constraintiq\.uk\)/);
});

test('a link opens the same view, and the address follows the page', async () => {
  const D = (() => { const d = new Date(Date.now() - 3 * 864e5); return d.toISOString().slice(0, 10); })();
  const {$, w, T, text, until} = await openPage({url: `https://example.test/?date=${D}&map=off&st=st%3ASEAB&thr=7`});
  await until(() => T.MODEL()?.D === D, 3000);
  assert.equal($('#date').value, D);
  assert.equal($('#thr').value, '7');
  assert.equal($('#mapTabs button[data-m=off]').getAttribute('aria-selected'), 'true');
  assert.equal(T.MAPS['#map'].sel, 'st:SEAB');
  assert.equal($('#mapPanel').hidden, false);
  assert.match(text($('#mapPanel')), /^Seabank/);
  const q = () => Object.fromEntries(new w.URLSearchParams(w.location.search));
  assert.deepEqual(q(), {date: D, flag: '7', map: 'off', st: 'st:SEAB'});
  assert.equal(w.localStorage.getItem('bmw_mapm'), 'off', 'the link becomes what this browser remembers');
  // the address follows the page and what is chosen on it
  $('#side [data-pg=area]').click();
  w.document.querySelector('#arMap path[data-ar="Highland"]').dispatchEvent(new w.MouseEvent('click', {bubbles: true}));
  assert.deepEqual(q(), {p: 'area', date: D, area: 'Highland'});
  $('#side [data-pg=europe]').click();
  assert.equal(q().p, 'europe');
  assert.ok(q().zone);
  // a council link opens that council
  const b = await openPage({url: 'https://example.test/?p=area&area=Argyll+and+Bute'});
  assert.equal(b.T.AR.c, 'Argyll and Bute');
  assert.equal(b.$('#pgArea').hidden, false);
  // nonsense is ignored
  const c = await openPage({url: 'https://example.test/?p=nope&date=1999-01-01&map=zzz&area=Atlantis'});
  assert.equal(c.$('#pgData').hidden, false);
  assert.notEqual(c.$('#date').value, '1999-01-01');
});

test('a link or a saved choice naming something every object inherits is ignored, and never stops the page', async () => {
  const words = ['constructor', 'toString', '__proto__', 'hasOwnProperty'];
  for (const q of ['lens=W', 'map=W', 'p=europe&zone=W', 'p=area&area=W', 'p=siting&region=W', 'p=siting&view=headroom&measure=W&local=W', 'p=siting&view=plan&measure=W&local=W', 'p=W', 'asset=W', 'p=product&prod=W&owner=W']) {
    const {w, T, errors} = await openPage({url: `https://example.test/?${q.replaceAll('W', 'constructor')}`});
    assert.deepEqual(errors, [], q);
    for (const k of ['bmw_lens', 'bmw_mapm', 'bmw_euzone', 'bmw_area', 'bmw_scr']) assert.notEqual(w.localStorage.getItem(k), 'constructor', `${q} is not remembered as ${k}`);
    w.close();
  }
  // a browser that already remembers one from an earlier link opens as usual
  const {w, T, errors} = await openPage({seed: w => { for (const k of ['bmw_lens', 'bmw_mapm', 'bmw_euzone', 'bmw_area', 'bmw_scr', 'bmw_brreg', 'bmw_arm']) w.localStorage.setItem(k, 'constructor'); }});
  assert.deepEqual(errors, []);
  for (const t of [T.GSP, T.EUZ, T.BATT, T.OWNERS]) if (t) for (const x of words) assert.equal(t[x], undefined, x);
  w.close();
});

test('downloads: words a spreadsheet would run as a formula stay words, and figures are unchanged', async () => {
  const {w, T, blobText} = await openPage();
  for (const x of ['=1+1', '+cmd', '-2+3', '@SUM(A1)', '\t=1']) assert.equal(T.csvSafe(x), "'" + x);
  for (const x of ['-5', '+3.2%', '-1,234.5', '-1e-7', 'Drax', '2026-11-20', '', '(-3)']) assert.equal(T.csvSafe(x), x);
  T.csv('x.csv', [['name', 'gbp'], ['=HYPERLINK("https://example.test")', -5.25]]);
  assert.match(await blobText(), /^name,gbp\r\n"'=HYPERLINK\(""https:\/\/example\.test""\)",-5\.25\r\n/);
  w.close();
});

test('on the public site the data products show a sample and lock their downloads', async () => {
  const {$, w, T, text, until} = await openPage({url: 'https://constraintiq.example/', seed: w => { w.__bmwTest.publicWeb = true; }});
  await until(() => T.MODEL(), 3000);
  assert.equal(T.DL_LOCK, true);
  T.openProduct('rank');
  const pr = $('#prodBody');
  assert.ok(pr.querySelectorAll('.ptab tbody tr').length > 0, 'the sample rows are there');
  assert.match(text(pr), /A sample: the downloads have every row, by arrangement/);
  for (const k of ['dl-summary', 'dl-detail', 'dl-schema', 'dl-python']) assert.ok(pr.querySelector(`[data-pact=${k}]`).classList.contains('locked'), k);
  w.__lastBlob = null;
  pr.querySelector('[data-pact=dl-python]').click();
  assert.equal(w.__lastBlob, null, 'nothing is downloaded');
  const box = $('#pLock');
  assert.ok(box, 'the note opens');
  assert.match(text(box), /Downloads are by arrangement/);
  const a = box.querySelector('a[href^="mailto:"]');
  assert.match(a.getAttribute('href'), /^mailto:enquiries@constraintiq\.uk\?subject=Access%20to%20data%20product%3A%20/);
  assert.match(decodeURIComponent(a.getAttribute('href')), /Station rankings|"[^"]+" data product/);
  box.querySelector('[data-pact=lock-close]').click();
  assert.equal($('#pLock'), null);
  pr.querySelector('[data-pact=unlock]').click();
  assert.ok($('#pLock'), 'Unlock downloads opens it too');
  // a copy on this computer keeps the downloads
  const local = await openPage();
  assert.equal(local.T.DL_LOCK, false);
});

test('battery downloads: free on the public site for the last 30 days, locked for dates further back', async () => {
  BR_CF = {offer: {'T_COALB-1': 2e4}, bid: {'T_COALB-1': -5e3}};
  try {
    const {$, w, T, text, blobText, until, errors} = await openPage({url: 'https://constraintiq.example/', battrev: true, skips: true, seed: w => { w.__bmwTest.publicWeb = true; }});
    const D = w.document, day = n => new Date(Date.now() - n * 864e5).toISOString().slice(0, 10);
    // the fake figures are for fixed days in December 2026, so the period they are read as is set here
    T.showPage('battrev'); await T.loadBr('2026-12-01', '2026-12-02'); await until(() => T.SK.X);
    const as = (a, b) => { Object.assign(T.BR.X, {a, b}); Object.assign(T.SK.X, {a, b}); T.SK.key = a + '|' + b; T.renderBr(); };
    as(day(29), day(1));
    const dl = k => D.querySelector(`#brDl [data-brdl="${k}"]`);
    assert.match(text($('#brDl')), /Free for the last 30 days, with no sign-up/);
    dl('battrev|summary').click(); assert.match(await blobText(), /^station,station_key[^]*COALB/);
    dl('battrev|detail').click(); assert.match(await blobText(), /^date,station,station_key[^]*COALB/);
    T.openProduct('battrev');
    const pr = $('#prodBody');
    assert.equal(pr.querySelectorAll('.locked,#pLock,[data-pact=unlock]').length, 0);
    for (const k of ['summary', 'detail', 'schema', 'python']) { w.__lastBlob = null; pr.querySelector(`[data-pact=dl-${k}]`).click(); assert.ok(w.__lastBlob, k); }
    // the monthly history since December 2024 is not in the free file: only the months the dates fall in
    as('2026-11-20', '2026-12-02'); assert.ok(T.SK.X.months.some(o => o.m < '2026-11')); Object.assign(T.SK.X, {made: 'x'}); Object.assign(T.BR.X, {made: 'x'});
    T.openProduct('skips'); pr.querySelector('[data-pact=dl-detail]').click();
    const rows = (await blobText()).split('\n').filter(l => /^\d{4}-\d\d/.test(l));
    assert.ok(rows.length && rows.every(l => /^2026-1[12]/.test(l)), rows.join('|'));
    delete T.SK.X.made; delete T.BR.X.made;
    // further back, or longer: locked, said plainly on both pages, with the way back to 30 days
    for (const [a, b] of [[day(60), day(31)], [day(31), day(1)]]) {
      T.showPage('battrev'); as(a, b);
      assert.equal(D.querySelectorAll('#brDl [data-brdl]').length, 0);
      assert.match(text($('#brDl')), /These dates are locked for download.*free to download for the last 30 days/);
      assert.ok($('#brDl [data-br30]'));
      for (const id of ['battrev', 'battrevgrp', 'skips']) {
        T.openProduct(id); w.__lastBlob = null;
        for (const k of ['summary', 'detail', 'schema', 'python']) pr.querySelector(`[data-pact=dl-${k}]`).click();
        assert.equal(w.__lastBlob, null, id); assert.match(text($('#pLock')), /These dates are locked/); assert.ok($('#pLock [data-br30]'));
      }
    }
    // the other battery-related products are as they were
    T.openProduct('batteries'); assert.ok(pr.querySelector('[data-pact=dl-summary].locked')); assert.match(text(pr), /Unlock downloads/);
    // the way back loads the last 30 days
    T.openProduct('battrev'); $('#pLock [data-br30]').click();
    // wait for the dates, not for BR.busy: on a quick machine the load is over between two looks
    await until(() => T.BR.a === T.shift(T.londonToday(), -30) && T.BR.b === T.shift(T.londonToday(), -1));
    assert.equal(T.BR.a, T.shift(T.londonToday(), -30)); assert.equal(T.BR.b, T.shift(T.londonToday(), -1));
    await until(() => !T.BR.busy, 20000);
    assert.deepEqual(errors, []);
    // a copy on this computer is never locked and doesn't talk about free days
    const l = await openPage({battrev: true, skips: true}); l.T.showPage('battrev'); await l.T.loadBr('2026-11-01', '2026-11-02');
    assert.ok(l.$('#brDl [data-brdl]')); assert.doesNotMatch(l.text(l.$('#brDl')), /Free for|locked/);
  } finally { BR_CF = null; }
});

test('lenses put their sections first, add headline figures and fold the notes', async () => {
  const {$, w, T, text, until} = await openPage({url: 'https://example.test/?p=overview'});
  await until(() => T.MODEL(), 3000);
  const order = () => [...w.document.querySelectorAll('#pgData > section.band')].map(e => e.id);
  const base = order();
  assert.equal(base[0], 'hero');
  assert.equal($('#lensFigs').hidden, true, 'Everything adds no figures');
  for (const k of ['trade', 'assets', 'policy', 'home']) {
    { const sl = $('#sideLens'); sl.value = k; sl.dispatchEvent(new w.Event('change')); }
    assert.equal($('#sideLens').value, k);
    const o = order(), L = T.LENSES[k];
    assert.deepEqual(o.slice(1, 1 + L.order.length), [...L.order], `${k} puts its sections first`);
    assert.deepEqual([...o].sort(), [...base].sort(), `${k} hides nothing`);
    const figs = $('#lensFigs').querySelectorAll('.fig');
    assert.equal(figs.length, 4, k);
    assert.doesNotMatch(text($('#lensFigs')), /NaN|undefined|Infinity/, k);
    for (const b of $('#lensFigs').querySelectorAll('[data-goto]')) assert.ok(w.document.querySelector(b.dataset.goto), b.dataset.goto);
    assert.equal(new w.URLSearchParams(w.location.search).get('lens'), k);
    assert.equal(w.localStorage.getItem('bmw_lens'), k);
    assert.equal($('#pgData').classList.contains('lens-dense'), !!L.dense);
  }
  // figures come from the day
  const F = T.lensFigs(T.MODEL(), 'policy');
  assert.match(F[0][1], /^£/);
  // Trading folds the notes behind a button
  { const sl = $('#sideLens'); sl.value = 'trade'; sl.dispatchEvent(new w.Event('change')); }
  const why = $('#mixSec p.why'), btn = why.previousElementSibling;
  assert.ok(btn.classList.contains('whyt'));
  btn.click();
  assert.ok(why.classList.contains('open'));
  assert.equal(btn.getAttribute('aria-expanded'), 'true');
  // the go-deeper links open their pages
  $('#lensFigs [data-pg-go=forecasts]').click();
  assert.equal($('#pgForecasts').hidden, false);
  // back to everything: the usual order
  $('#side [data-pg=data]').click();
  { const sl = $('#sideLens'); sl.value = 'all'; sl.dispatchEvent(new w.Event('change')); }
  assert.deepEqual(order(), base);
  assert.equal(new w.URLSearchParams(w.location.search).get('lens'), null);
  // a link opens a lens
  const b = await openPage({url: 'https://example.test/?lens=home', seed: w => w.localStorage.setItem('bmw_page', 'guide')});
  await b.until(() => b.T.MODEL(), 3000);
  assert.equal(b.T.lens(), 'home');
  assert.equal(b.$('#pgData').hidden, false, 'a link with no page is the dashboard');
  assert.equal(b.$('#lensFigs').hidden, false);
});

test('the day snapshot for the daily pages, and charts as images with a citation', async () => {
  const {$, w, T, until} = await openPage();
  await until(() => T.MODEL(), 3000);
  const M = T.MODEL(), s = T.daySnap(M);
  assert.equal(s.D, M.D);
  assert.equal(s.off, Math.round(M.cfOff));
  assert.equal(s.total, Math.round(M.cfOff + M.cfBid + (M.trdOk ? M.trdCost : 0)));
  assert.ok(s.st.length > 3);
  for (const r of s.st) for (const k of ['k', 'n', 'f', 'r', 'o', 'off', 'bid', 'ov', 'oc', 'bv']) assert.ok(r[k] !== undefined, k);
  assert.ok(s.st.some(r => r.k === 'SEAB' && r.n === 'Seabank'));
  assert.match(s.finding, /NESO paid/);
  assert.deepEqual(JSON.parse(JSON.stringify(s)), JSON.parse(JSON.stringify(s)), 'plain data');
  assert.doesNotMatch(JSON.stringify(s), /NaN|undefined|Infinity/);
  // the brief: from the fake API's day the boundary forecasts load, but nothing is flagged, so no line yet
  assert.ok(M.bnd && M.bnd.SCOTEX[1][0] === 5600);
  assert.equal(JSON.stringify(s.brief), JSON.stringify(T.dayBrief(M, [])));
  assert.equal($('#brief').hidden, s.brief.length === 0);
  // a day built by hand: flagged turn-up at £100 and turn-down at −£50 all day, SCOTEX over its limit in the morning
  const rows = [], bnd = {SCOTEX: {}, FLOWSTH: {}};
  for (let sp = 1; sp <= 48; sp++) {
    const am = sp <= 24;
    rows.push({sp, t: `${String((sp - 1) >> 1).padStart(2, '0')}:${sp % 2 ? '00' : '30'}`, off: am ? 1e5 : 3e4, offSys: am ? 1e5 : 1e4, offV: am ? 1000 : 300, offSysV: am ? 1000 : 100,
      bid: am ? 5e4 : 0, bidSys: am ? 5e4 : 0, bidSysV: am ? -1000 : 0, mid: 50, wind: am ? 9000 : 6000, wf: am ? 10000 : 6000, dem: 25000, margin: sp === 35 ? 1800 : 5000});
    bnd.SCOTEX[sp] = [am ? 5600 : 3000, 5000]; bnd.FLOWSTH[sp] = [4000, 10000];
  }
  const X = {D: '2026-12-10', rows, bnd, cfOff: 3e6, cfBid: 1.2e6, trdOk: true, trdCost: 1e5};
  const B = T.dayBrief(X, []);
  assert.deepEqual([...B.map(b => b.k)], ['spread', 'bound', 'tight']);
  for (const b of B) assert.doesNotMatch(b.t + b.fig + b.h, /NaN|undefined|Infinity|skipped/i);
  assert.equal(B[0].fig, '£150/MWh');
  assert.match(B[0].t, /averaged £100\/MWh \(26,400 MWh\); flagged turn-down averaged −£50\/MWh \(24,000 MWh\); a bid price below zero means NESO paid/);
  assert.equal(B[1].fig, '94%');
  assert.match(B[1].t, /Scotland to England, boundary B6 \(SCOTEX\) at 95% of its limit or more in 24 of 48 half-hours \(highest 112%, at 00:00\)/);
  assert.match(B[1].t, /doesn't say which boundary each action was for/);
  // two boundaries tight in exactly the same half-hours are named together
  const Y = {...X, bnd: {...bnd, SSE_SP2: Object.fromEntries(Object.entries(bnd.SCOTEX).map(([k, v]) => [k, [v[0] * 2, v[1] * 2]]))}};
  const Yb = T.dayBrief(Y, []).find(b => b.k === 'bound');
  assert.equal(Yb.h, 'Flagged money while N Scotland and B6 Scotland were forecast near their limits');
  assert.match(Yb.t, /Scotland to England, boundary B6 \(SCOTEX\) was forecast near the limit in the same half-hours, so the data can't tell them apart/);
  assert.equal(B[2].fig, '−500 MW');
  assert.match(B[2].t, /below the forecast published at 09:00 the day before, on average \(largest miss 1,000 MW, at 00:00\)/);
  assert.match(B[2].t, /lowest de-rated margin was 1,800 MW, at 17:00/);
  assert.match(B[2].t, /In no half-hour did the average accepted offer reach 5× the market index/);
  X.rows[29].off = 9e4; X.rows[29].offV = 300;
  assert.match(T.dayBrief(X, [])[2].t, /In 1 half-hour the average accepted offer was 5× the market index or more \(14:30\)/);
  // against earlier days: 20 saved days at £1m, ten of them with the same wind and demand at £2m
  const hist = [];
  for (let i = 1; i <= 20; i++) { const D = new Date(Date.parse(X.D + 'T12:00Z') - i * 864e5).toISOString().slice(0, 10); hist.push({D, total: i <= 10 ? 2e6 : 1e6, wind: i <= 10 ? 7500 : 16000, dem: i <= 10 ? 25000 : 34000}); }
  const H = T.dayBrief(X, hist).find(b => b.k === 'hist');
  assert.equal(H.fig, '+187%');
  assert.match(H.t, /£4\.30m \(Balancing Mechanism and NESO trades\) is 187% above the median of the 20 days saved in the 30 before it \(£1\.50m\)/);
  assert.match(H.t, /five earlier days with the closest average wind and demand \(9 Dec, .+\) had a median of £2\.00m/);
  assert.equal(T.dayBrief(X, hist.slice(0, 5)).find(b => b.k === 'hist'), undefined, 'too few days to compare');
  assert.ok(!T.dayBrief({...X, bnd: null}, []).some(b => b.k === 'bound'));
  assert.deepEqual(JSON.parse(JSON.stringify(T.bndDay([{bg: 'SCOTEX', bt: '2026-12-01T23:30:00', bl: 5000, bf: '6000'}]))), {SCOTEX: {48: [6000, 5000]}});
  // the daily pages are linked only on the Worker's copies
  assert.equal($('#dayPg').hidden, true);
  assert.equal($('#leagueLnk').hidden, true);
  const live = await openPage({url: 'https://constraintiq.uk/'});
  await live.until(() => live.T.MODEL(), 3000);
  assert.equal(live.$('#leagueLnk').hidden, false);
  assert.equal(live.$('#dayPg').getAttribute('href'), '/day/' + live.T.MODEL().D);
  // every interactive chart offers an image and a citation
  sized($('#cIc')); T.MDRAW.cIc();
  const el = $('#cIc');
  const box = el.previousElementSibling?.querySelector('[data-iccite]') ? el : null;
  assert.ok(box, 'a chart with the buttons');
  const c = T.chartCite(box);
  assert.match(c, /^ConstraintIQ, "Net interconnector flow", \w{3}, \d+ \w{3} 20\d\d\. /);
  assert.match(c, /Elexon BMRS and NESO data\. https:\/\/example\.test\//);
  const S = T.chartSvg(box);
  if (S) assert.match(S.svg, /^<svg[^>]+xmlns="http:\/\/www\.w3\.org\/2000\/svg"/);
  assert.ok(el);
});

test('the day says so when NESO\'s boundary forecasts fail', async () => {
  const {$, T, text, until} = await openPage({noBounds: true});
  await until(() => T.MODEL(), 3000);
  assert.equal(T.MODEL().bnd, null);
  assert.ok(T.daySnap(T.MODEL()).fail.includes('boundary forecasts'));
  assert.equal(T.bndState(T.MODEL()), 'fail');
  assert.match(text($('#homeBody .hmday')), /Tightest boundaryDid not load/i);
});

test('a day NESO published no boundary forecast for says that, not that no boundary was near its limit', async () => {
  const {$, T, text, until} = await openPage({noForecast: true});
  await until(() => T.MODEL() && $('#homeBody .hmday dd'), 3000);
  const M = T.MODEL();
  assert.equal(T.bndState(M), 'none');
  assert.match(text($('#homeBody .hmday')), /Tightest boundaryNo forecast published/i);
  assert.doesNotMatch(text($('#homeBody')), /near its limit/);
  assert.ok(!T.dayBrief(M, []).some(b => b.k === 'bound'));
  if (!$('#brief').hidden) assert.match(text($('#brief')), /NESO published no boundary forecast for this day/);
  const A = T.siteAssess(T.siting(T.sitSource()), '_N');
  assert.equal(A.Q[1].status, 'partial'); assert.match(A.Q[1].why, /NESO published no forecast for the loaded day/);
  assert.equal(T.bndState({bnd: {SCOTEX: {1: [1, 5]}}}), 'ok');
});

test('names: each page has one name, in the menu, on Home, in search, in the tab and in the Next link; Home lists the menu\'s groups', async () => {
  const {$, w, text, T} = await openPage(), doc = w.document;
  doc.querySelector('#side a[data-key=home]').click();
  const menu = [...doc.querySelectorAll('#pgTabs nav[aria-labelledby]')].filter(n => n.id !== 'nvAdminN')
    .map(n => [text($('#' + n.getAttribute('aria-labelledby'))), [...n.querySelectorAll('a[data-key]')].map(a => [a.dataset.key, text(a.querySelector('.nt'))])]);
  // Home: the same groups, in the same order, with the same pages and names, and the menu's own icon for each
  const home = [...doc.querySelectorAll('#homeBody .hmways article')].map(a => [text(a.querySelector('h3')), [...a.querySelectorAll('li [data-hmgo]')].map(b => [b.dataset.hmgo, text(b)])]);
  assert.deepEqual(home, menu);
  const NM = Object.fromEntries(menu.flatMap(g => g[1])), use = e => e.querySelector('use')?.getAttribute('href');
  for (const k of Object.keys(NM)) assert.equal(use($(`#homeBody .hmways [data-hmgo=${k}]`)), use($(`#side a[data-key=${k}]`)), k);
  // the menu: a drawn icon for every page, none twice, no initials left; collapsed, the title still gives the name
  const links = [...doc.querySelectorAll('#side a[data-key]')], icons = links.map(use);
  assert.equal(new Set(icons).size, links.length); assert.ok(icons.every(h => h && $(h)));
  for (const a of links) {
    assert.equal(text(a.querySelector('.ni')), '', a.dataset.key); assert.equal(a.querySelector('.ni').getAttribute('aria-hidden'), 'true');
    assert.ok(a.title.includes(text(a.querySelector('.nt'))), a.dataset.key);
  }
  // search, the tab and the Next link; every way in on Home's routes uses the name too
  const found = Object.fromEntries(T.qIndex().filter(e => e.c === 'page').map(e => [e.id, e.t]));
  for (const [k, n] of Object.entries(NM)) assert.equal(found[k], n, k);
  for (const a of doc.querySelectorAll('#hmRoutes a[data-hmgo][href^="?p="]')) assert.equal(text(a), NM[a.dataset.hmgo]);
  for (const [k, n] of Object.entries(NM)) {
    $(`#side a[data-key=${k}]`).click();
    assert.equal(doc.title, `${n} · ConstraintIQ`, k);
    const nx = $('#nextPg a[data-next]'); assert.equal(text(nx.querySelector('b')).replace(/\s*›$/, ''), NM[nx.dataset.next], `the Next link after ${n}`);
  }
  // no other name for a page in a link to it
  assert.doesNotMatch(html, /What needs fixing: the evidence|\['forecasts','Forecasts'\]|Guide: balancing and your bill/);
});

test('home: a first visit opens on what the site does and the day as five questions, fetching nothing more', async () => {
  const p = await openPage({seed: w => Object.defineProperty(w.navigator, 'clipboard', {configurable: true, value: {writeText: async t => { w.__copied = t; }}})}), {$, w, text, T, errors} = p;
  assert.equal(T.PAGE(), 'home');
  assert.equal($('#pgHome').hidden, false); assert.equal($('#pgData').hidden, true);
  // the Command Centre's grid layout must not show the dashboard on another page
  assert.ok([...w.document.querySelectorAll('style')].some(s => s.textContent.includes('#pgData[hidden]{display:none!important}')));
  assert.equal(w.document.title, 'ConstraintIQ | GB Grid Constraint Costs and Your Energy Bill');
  assert.match(text($('#pgHome h1')), /^See where Britain's grid runs out of room\.$/);
  assert.equal([...w.document.querySelectorAll('h1')].filter(h => !h.closest('[hidden]')).length, 1);
  const qs = [...w.document.querySelectorAll('#homeBody .hmq .q')].map(x => text(x));
  assert.deepEqual(qs, ['What happened', 'What lined up', 'Who was paid', 'Where', "What's next"]);
  assert.match(text($('#homeBody .hmq')), /paid to turn plant up across Great Britain; .*stations took/);
  assert.doesNotMatch(text($('#homeBody .hmq')), /–/);
  assert.doesNotMatch(text($('#homeBody')), /skip/i);
  assert.match(text($('#homeBody .hmday')), /to balance the grid/);
  assert.match(text($('#homeBody .hmday')), /(Latest settled day|Settlement day): /);
  assert.equal(w.document.querySelectorAll('#homeBody .hmq .hmhow').length, 5, 'every finding says how it is worked out');
  assert.ok(w.document.querySelectorAll('#homeBody .hmq [data-ccj]').length >= 4, 'and links to its chart');
  assert.match(text($('#homeBody')), /Connection queue dated 2031 to 2035.*GW/);
  // nothing beyond the day's own requests
  // copy the brief
  $('#homeBody [data-hmact=copy]').click();
  await new Promise(r => setTimeout(r, 0));
  assert.match(w.__copied, /^ConstraintIQ: the daily brief.*\nWhat happened: /s);
  assert.match(w.__copied, /Source: ConstraintIQ/);
  // every page listed by subject, and each card's heading, has its own icon from the page's sprite, hidden from screen readers
  const li = [...w.document.querySelectorAll('#homeBody .hmways li button')], ic = [...w.document.querySelectorAll('#homeBody .hmways .hmi')];
  assert.equal(li.length, 26); assert.equal(ic.length, 31);
  assert.ok(li.every(b => b.querySelector('.hmi') && text(b)), 'an icon beside the words, never instead of them');
  const ids = ic.map(i => i.querySelector('use').getAttribute('href'));
  assert.equal(new Set(ids).size, 31, 'no icon used twice'); assert.ok(ids.every(h => $(h)), 'and each is drawn');
  assert.ok(ic.every(i => i.getAttribute('aria-hidden') === 'true'));
  assert.doesNotMatch(text($('#homeBody .hmways')), /–|\)\)/, 'no empty figure or doubled brackets');
  // four routes by who is reading, as links that open the same page in a new tab
  const roles = [...w.document.querySelectorAll('#hmRoutes article')], to = roles.map(a => [...a.querySelectorAll('a[data-hmgo]')].map(x => x.dataset.hmgo));
  assert.deepEqual(roles.map(a => text(a.querySelector('h3'))), ['Battery and site developers', 'Policy and regulation', 'Traders and analysts', 'Councils and households']);
  assert.deepEqual(to, [['siting', 'batteries'], ['evidence', 'case', 'cost'], ['overview', 'forecasts', 'data'], ['area', 'guide', 'wind']]);
  const menu = new Set([...w.document.querySelectorAll('#side [data-key]')].map(a => a.dataset.key));
  assert.deepEqual([...w.document.querySelectorAll('#hmRoutes a:not([data-hmgo])')].map(a => [text(a), a.getAttribute('href')]), [['Compare three sites', '?p=siting&compare=example'], ['Worked example', '?p=siting&ex=1']]);
  for (const a of w.document.querySelectorAll('#hmRoutes a[data-hmgo]')) { const q = new URLSearchParams(a.getAttribute('href').slice(1)); assert.ok(a.dataset.hmgo === 'cost' ? q.get('tab') === 'cost' : q.get('p') === a.dataset.hmgo && menu.has(q.get('p')), a.textContent); }
  // the day's controls belong to the pages that use them
  assert.ok(w.document.body.classList.contains('nodate'));
  $('#hmRoutes [data-hmgo=cost]').dispatchEvent(new w.MouseEvent('click', {bubbles: true, cancelable: true}));
  assert.equal(T.PAGE(), 'data'); assert.equal(T.DVIEW(), 'overview'); assert.ok(!w.document.body.classList.contains('nodate'));
  $('#side a[data-key=home]').click();
  // the main pages by subject, and back to Home from the menu
  $('#homeBody .hmways [data-hmgo=batteries]').click();
  assert.equal(T.PAGE(), 'battrev');
  $('#side a[data-key=home]').click();
  assert.equal(T.PAGE(), 'home');
  $('#homeBody .hmsteps [data-ex="4"]').click();
  assert.equal(T.PAGE(), 'siting');
  $('#side a[data-key=home]').click();
  $('#homeBody .hmways [data-hmgo=overview]').click();
  assert.equal(T.PAGE(), 'data'); assert.equal(T.DVIEW(), 'overview');
  // every plain visit opens on Home, whatever page was open last time; a link with a date opens the dashboard
  for (const [url, last] of [['https://example.test/', 'guide'], ['https://example.test/', 'data'], ['https://example.test/?utm_source=x', 'battrev']]) {
    const r = await openPage({url, seed: w => w.localStorage.setItem('bmw_page', last)});
    assert.equal(r.T.PAGE(), 'home', `${url} after ${last}`);
    // a refresh keeps the page: the address names it, and opening that address opens the page
    r.$('#side a[data-key=guide]').click();
    const again = await openPage({url: r.w.location.href, seed: w => w.localStorage.setItem('bmw_page', 'home')});
    assert.equal(again.T.PAGE(), 'guide');
    r.$('#side a[data-key=overview]').click();
    const cc = await openPage({url: r.w.location.href, seed: w => w.localStorage.setItem('bmw_page', 'guide')});
    assert.equal(cc.T.PAGE(), 'data'); assert.equal(cc.T.DVIEW(), 'overview');
  }
  const d = await openPage({url: 'https://example.test/?date=2026-11-20'});
  assert.equal(d.T.PAGE(), 'data');
  assert.deepEqual(errors, []);
});

test('the menu is Home, then four groups that open one at a time and Admin, with real links for every page', async () => {
  const {w, T} = await openPage(), {MENU, META} = await import('../worker/plain.mjs');
  const groups = [...w.document.querySelectorAll('#pgTabs nav[aria-labelledby]')].map(n => [w.document.getElementById(n.getAttribute('aria-labelledby')).textContent, n.querySelectorAll('a[data-key]').length]);
  assert.deepEqual(groups, [['Today', 5], ['Opportunities', 4], ['Explained', 11], ['Tools and data', 6], ['Administration', 1]]);
  // every group in order, with its pages in order
  const keys = id => [...w.document.querySelectorAll(`nav[aria-labelledby=${id}] a[data-key]`)].map(a => a.dataset.key);
  assert.deepEqual(keys('nvToday'), ['overview', 'boards', 'live', 'day', 'forecasts']);
  assert.deepEqual(keys('nvOpp'), ['siting', 'batteries', 'owners', 'area']);
  assert.deepEqual(keys('nvExp'), ['insights', 'case', 'wind', 'subsidies', 'windfarms', 'limits', 'evidence', 'guide', 'bills', 'gaslink', 'checks']);
  assert.deepEqual(keys('nvTools'), ['compare', 'builder', 'alerts', 'europe', 'data', 'about']);
  // a heading is a button that opens its pages; one group is open at a time, and none on Home
  const click = q => w.document.querySelector(q).click();
  const open = () => { const h = [...w.document.querySelectorAll('#pgTabs button.sidehd')];
    for (const b of h) assert.equal(w.document.getElementById(b.getAttribute('aria-controls')).hidden, b.getAttribute('aria-expanded') !== 'true', b.id);
    return h.filter(b => b.getAttribute('aria-expanded') === 'true').map(b => b.id); };
  const marked = () => [...w.document.querySelectorAll('#pgTabs .sidehd.on')].map(e => e.id);
  click('#side a[data-key=home]'); assert.deepEqual(open(), []); assert.deepEqual(marked(), []);
  click('#nvTools'); assert.deepEqual(open(), ['nvTools']); assert.equal(w.document.querySelector('#pgHome').hidden, false, 'a heading opens no page');
  click('#nvExp'); assert.deepEqual(open(), ['nvExp']);
  click('#nvExp'); assert.deepEqual(open(), []);
  // going to a page opens and marks its group, and only that one
  click('#navAlerts'); assert.equal(w.document.querySelector('#pgAlerts').hidden, false); assert.deepEqual(open(), ['nvTools']);
  click('#side a[data-key=siting]'); assert.deepEqual(open(), ['nvOpp']); assert.deepEqual(marked(), ['nvOpp']);
  click('#side a[data-key=compare]'); assert.deepEqual(open(), ['nvTools']); assert.deepEqual(marked(), ['nvTools']);
  click('#side a[data-key=home]'); assert.deepEqual(open(), []); assert.deepEqual(marked(), []);
  // the lens sits on the page it rearranges, not in the menu
  assert.equal(w.document.querySelector('#side #sideLens'), null); assert.ok(w.document.querySelector('#hero #sideLens'));
  assert.equal(w.document.querySelector('#pgTabs nav:first-child a[data-key]').dataset.key, 'home');
  // one league tables item; the live pulse is a status, not a link; alerts are also a bell in the header; Pro sits in the footer strip
  assert.equal([...w.document.querySelectorAll('#side a')].filter(a => /League tables/.test(a.textContent)).length, 1);
  assert.equal(w.document.querySelector('#pulse').tagName, 'DIV'); assert.equal(w.document.querySelector('#pulse').getAttribute('role'), 'status');
  assert.ok(w.document.querySelector('header #alertsBtn')); assert.equal(w.document.querySelector('#side #alertsBtn'), null);
  assert.deepEqual([...w.document.querySelectorAll('#aboutNav [data-key], #aboutNav button')].map(e => e.dataset.key || e.id), ['pro']);
  const hrefs = [...w.document.querySelectorAll('#side a[data-key]')].map(a => a.getAttribute('href'));
  for (const k of ['home', 'overview', 'boards', 'live', 'day', 'forecasts', 'case', 'wind', 'subsidies', 'windfarms', 'limits', 'evidence', 'gaslink', 'checks', 'siting', 'area', 'batteries', 'owners', 'europe', 'insights', 'guide', 'bills', 'compare', 'builder', 'data', 'pro', 'about', 'admin']) assert.ok(hrefs.includes('?p=' + k), k);
  // why bills are rising is a page of its own: first in Explained, a plain link, on Home's list and in search by the same name
  const why = w.document.querySelector('#nvExpN a'), nm = 'Why are energy bills rising?', hm = w.document.querySelector('#homeBody .hmways a[data-why]');
  assert.ok(why.matches('[data-why]')); assert.equal(why.querySelector('.nt').textContent, nm); assert.match(why.href, /\/why-are-energy-bills-rising$/);
  assert.equal(hm.textContent.trim(), nm); assert.equal(hm.href, why.href); assert.equal(T.qIndex().find(e => e.id === 'why').t, nm);
  // the menu on that page (worker/plain.mjs) is this menu: same headings, pages, order and names
  const mine = [...w.document.querySelectorAll('#pgTabs button.sidehd')].filter(h => h.id !== 'nvAdmin').map(h => [h.textContent.trim(), [...w.document.querySelectorAll(`#${h.id}N a`)].map(a => a.dataset.key || 'why')]);
  assert.deepEqual(MENU, mine); for (const [, ks] of MENU) for (const k of ks) if (k !== 'why') assert.equal(META[k][0], w.document.querySelector(`#side [data-key=${k}] .nt`).textContent.trim());
  // every page the app can show is in the menu once (no page orphaned)
  assert.equal(new Set(hrefs).size, hrefs.length);
});

test('charts: a line of the day\'s figures above the main charts, and 16:00 to 19:00 shaded on the half-hourly forecasts', async () => {
  const {$, w, T, text, until, errors, logs} = await openPage();
  await until(() => T.MODEL(), 3000);
  const line = id => { const p = $(`p.numline[data-for="${id}"]`); return p ? text(p) : ''; };
  // the fake day has no money or prices: give its half-hours some, as the cost-by-half-hour test does
  T.MODEL().rows.forEach((r, i) => { r.off = 1000 * (i + 1); r.sbp = 60 + i; r.mid = 50; r.wf = 2800; r.margin = 5000 - i * 10; });
  T.chartNums(T.MODEL());
  assert.match(line('cols'), /^Dearest half-hour for turn-up: \d\d:\d\d, £[\d.]+[mk]\. Half of the day's £[\d.]+[mk] of offers fell in \d+ of the \d+ half-hours\.$/);
  assert.match(line('cPrice'), /^System buy price peaked at £[\d,]+\/MWh from \d\d:\d\d/);
  assert.match(line('cWind'), /^Biggest miss: outturn (above|below) the day-ahead forecast by [\d,]+ MW from \d\d:\d\d; [\d,]+ MW on average\.$/);
  // the band: half-hours 33 to 38 of a half-hourly chart asked for it
  const box = w.document.createElement('div'); w.document.body.append(box);
  Object.defineProperty(box, 'clientWidth', {value: 600}); Object.defineProperty(box, 'clientHeight', {value: 200});
  const rows = Array.from({length: 48}, (_, i) => ({sp: i + 1, t: String(Math.floor(i / 2)).padStart(2, '0') + (i % 2 ? ':30' : ':00'), v: i}));
  T.drawLines(box, rows, [{name: 'v', f: r => r.v, cls: 's-ink', tipFmt: String}], String, false, {peak: true});
  assert.equal(box.querySelectorAll('rect.peakband').length, 1);
  assert.equal(box.querySelector('text.peaklab').textContent, '16:00–19:00');
  T.drawLines(box, rows, [{name: 'v', f: r => r.v, cls: 's-ink', tipFmt: String}], String, false);
  assert.equal(box.querySelectorAll('rect.peakband').length, 0, 'only where asked');
  // the wind and margin charts of the day are shaded too
  // (the fake day has 20 half-hours: fill it to 48 so the evening is in it)
  const MR = T.MODEL().rows; for (let sp = MR.length + 1; sp <= 48; sp++) MR.push({...MR[MR.length - 1], sp, t: String(Math.floor((sp - 1) / 2)).padStart(2, '0') + ((sp - 1) % 2 ? ':30' : ':00')});
  for (const id of ['cWind', 'cMargin']) { const el = $('#' + id); Object.defineProperty(el, 'clientWidth', {value: 600}); Object.defineProperty(el, 'clientHeight', {value: 200}); T.MDRAW[id](); assert.equal(el.querySelectorAll('rect.peakband').length, 1, id); }
});

test('station table: every station, the ones paid with no plan to run, and the command centre\'s drivers find stations on the map', async () => {
  const {$, w, T, text} = await openPage();
  const M = T.MODEL(), n = M.stations.filter(r => r.off > 0).length;
  assert.ok(!$('#ccKpis').hasAttribute('aria-busy') && !$('#ccKpis .skel'), 'the placeholders give way to the figures');
  $('#topN').value = '9999'; $('#topN').dispatchEvent(new w.Event('change'));
  assert.equal(w.document.querySelectorAll('#rank tbody tr').length, n);
  const held = M.stations.find(r => r.off > 0);
  M.hold = [{u: held.units[0], bmOnly: 1000, share: .5, hh: 2, hhAll: 4, mel: 100}];
  $('#rankZero').checked = true; $('#rankZero').dispatchEvent(new w.Event('change'));
  assert.equal(w.document.querySelectorAll('#rank tbody tr').length, 1);
  assert.match(text($('#rankLede')), /1 of \d+ stations were paid in half-hours their plan had them at zero \(of the 1 units checked\)/);
  $('#rankZero').checked = false; $('#rankZero').dispatchEvent(new w.Event('change'));
  // a cost driver's row selects its station on the day map
  const st = T.MAPS['#map'], site = st.P.pts.find(p => p.id.startsWith('st:'));
  if (site) {
    w.document.querySelector('#ccIntelTabs [data-ci=drivers]')?.click();
    const tr = w.document.querySelector(`tr[data-ccst="${site.id}"]`);
    if (tr) { tr.click(); assert.equal(st.sel, site.id); }
  }
});

test('command centre: every figure says what it means, why it matters and how to use it, and stays open through a redraw', async () => {
  const {w, $, T, until} = await openPage({url: 'https://example.test/?p=overview'});
  const all = () => [...w.document.querySelectorAll('#pgData details[data-mx]')], of = k => all().find(d => d.dataset.mx === k);
  // one under each of the four figures, NESO's total, each finding and the intelligence tab showing
  for (const c of w.document.querySelectorAll('#ccKpis .kpi, #ccFind li, #ccTot, #ccIntelBody')) assert.equal(c.querySelectorAll('details[data-mx]').length, 1, c.textContent.slice(0, 80));
  for (const ci of ['misses', 'risk', 'drivers']) { $(`#ccIntelTabs [data-ci=${ci}]`).click(); assert.ok(of(ci), ci); }
  // every written entry is whole, neutral, and leads somewhere that exists
  const X = T.CCX, menu = [...w.document.querySelectorAll('#side a[data-key]')].map(a => a.dataset.key);
  assert.equal(Object.keys(X).length, 15);
  for (const [k, x] of Object.entries(X)) {
    for (const f of ['m', 'w', 'u']) assert.ok(x[f].length > 40, `${k}.${f}`);
    assert.doesNotMatch(x.m + x.w + x.u, /skip|guarantee|undefined|NaN/i, k);
    assert.ok(x.g.length >= 1, k);
    for (const [t, v] of x.g) {
      if (t === 'pg') assert.ok(menu.includes(v), `${k}: ${v}`);
      else if (t === 'j') { const [tab, id] = v.split(':'); assert.equal($('#' + id)?.dataset.tab, tab, `${k}: ${v}`); }
      else assert.ok(T.AL_TYPES[v.split('|')[0]], `${k}: ${v}`);
    }
  }
  for (const d of all()) { assert.equal(d.open, false); assert.deepEqual([...d.querySelectorAll('dt')].map(e => e.textContent), ['What it means', 'Why it matters', 'How to use it']); assert.doesNotMatch(d.textContent, /NaN|undefined|Infinity/); }
  // a line with nothing to work from is left out or says so
  const N = T.mxNow(T.MODEL(), {total: 1, base: NaN, home: NaN, share: NaN, gasShare: NaN, top: undefined});
  assert.equal(N.bmt, ''); assert.equal(N.top, ''); assert.match(N.sys, /no share is given/); assert.match(N.gas, /nothing was taken/);
  // opening one keeps it open, with the keyboard on it, when the cards are drawn again
  of('gas').open = true; await until(() => T.CCXO.has('gas'), 'the open explanation to be kept');
  of('gas').querySelector('summary').focus(); T.renderCC();
  assert.equal(of('gas').open, true); assert.equal(of('bmt').open, false); assert.equal(w.document.activeElement, of('gas').querySelector('summary'));
  // all at once, remembered and in the link; closing one leaves the others open
  $('#ccMxAll').click();
  assert.ok(all().every(d => d.open)); assert.equal($('#ccMxAll').getAttribute('aria-pressed'), 'true');
  assert.equal(w.localStorage.getItem('bmw_ccx'), '1'); assert.equal(new URL(w.location.href).searchParams.get('explain'), '1');
  of('sys').open = false; await until(() => $('#ccMxAll').getAttribute('aria-pressed') === 'false', 'the button to follow');
  T.renderCC(); assert.equal(of('sys').open, false); assert.equal(of('bmt').open, true);
  assert.equal(new URL(w.location.href).searchParams.get('explain'), null);
  // a link in an explanation goes to its page, and an alert is only filled in, never saved
  of('Regional pattern').querySelector('[data-mxgo=siting]').click(); assert.equal(T.PAGE(), 'siting');
  $('#side a[data-key=overview]').click(); of('bmt').querySelector('[data-alnew]').click();
  assert.equal(T.PAGE(), 'alerts'); assert.equal(T.ALS.rules.length, 0);
});

test('command centre: the dashboard’s first view, with a brief, four figures, tabs over every section and links that keep the view', async () => {
  const {w, $, T, until} = await openPage({url: 'https://example.test/?p=overview'});
  const pg = $('#pgData'), on = () => [...w.document.querySelectorAll('#pgData>[data-tab].tabon')].map(e => e.id).sort();
  assert.equal(pg.dataset.view, 'overview');
  assert.equal($('#side a[data-key=overview]').getAttribute('aria-current'), 'page');
  assert.match($('#ccH').textContent, /^£[\d.]+m to balance the grid$/); assert.match($('#ccLede').textContent, /across Great Britain/);
  // the four figures sit in the page's opening
  assert.equal($('#ccKpis').closest('.ph').closest('section').id, 'ccTop');
  assert.equal($('#ccKpis').querySelectorAll('.kpi').length, 4);
  // Daily settlement: where the money went comes first, costs, demand and tariffs after the system sections
  const secs = [...w.document.querySelectorAll('#pgData > section.band')].map(e => e.id);
  assert.ok(secs.indexOf('moneySec') < secs.indexOf('sysSec') && secs.indexOf('sysSec') < secs.indexOf('tarSec'));
  const brief = $('#ccBrief').textContent;
  assert.match(brief, /^Balancing Mechanism and trades £[\d.]+m across Great Britain on /); assert.match(brief, /flagged as system actions|System-flagged/); assert.match(brief, /16:00 to 19:00/);
  assert.doesNotMatch(brief, /skip/i);
  assert.equal(w.document.querySelectorAll('#ccKpis .kpi').length, 4);
  assert.equal(w.document.querySelectorAll('#ccPills [data-ccj]').length, 3);
  // WP-004: data status, Today's Grid Intelligence with sources and drill-downs, one set of money terms
  const stat = $('#ccStatus').textContent;
  assert.match(stat, /Settlement date: /); assert.match(stat, /INDICATIVE/); assert.match(stat, /Settled total: Not settled yet/); assert.match(stat, /Every part loaded|Incomplete: /); assert.match(stat, /NESO's total for the day: /);
  const finds = [...w.document.querySelectorAll('#ccFind li')];
  // the half-hour and forecast-risk findings appear only when the stack and the forecasts have something to show (this fake day has neither)
  const keys = finds.map(li => li.querySelector('.fk').textContent);
  assert.ok(finds.length >= 4 && finds.length <= 6, keys.join());
  assert.deepEqual(keys.filter(k => !['Highest-cost half-hour', 'Forecast risk'].includes(k)), ['Change in spend', 'Generator activity', 'Battery participation', 'Regional pattern']);
  for (const li of finds) { assert.match(li.textContent, /Source: /); assert.match(li.textContent, /How: /); assert.ok(li.querySelector('[data-ccj]'), li.textContent); }
  assert.doesNotMatch($('#ccFind').textContent, /skip|because|caused/i);
  assert.match($('#ccTot').textContent, /Total balancing expenditure/);
  const defs = [...w.document.querySelectorAll('#ccDefsList dt')].map(d => d.textContent);
  assert.deepEqual(defs, ['Gross offer payments', 'Gross bid payments', 'Net Balancing Mechanism cashflow', 'NESO trades', 'Balancing Mechanism and trades', 'Total balancing expenditure', 'System cost (flagged)', 'Estimated revenue', 'Actual revenue']);
  assert.equal(new Set(defs).size, defs.length);
  assert.equal($('#ccKpis .kpi .kl').textContent, 'Balancing Mechanism and trades');
  { // with a dear half-hour, a margin and a wind miss, the other two findings appear, and there are never more than six
    const T = w.__bmwTest, M0 = T.MODEL(), M = {...M0, rows: M0.rows.map(r => ({...r, off: r.sp === 5 ? 2.5e6 : 0, sbp: r.sp === 5 ? 320 : r.sbp, margin: r.sp === 6 ? 1800 : 5000, wf: r.wind + (r.sp === 10 ? 900 : 0)}))};
    const X = T.ccFinds(M, T.ccFacts(M)), hh = X.find(x => x.k === 'Highest-cost half-hour'), fr = X.find(x => x.k === 'Forecast risk');
    assert.ok(X.length <= 6, X.map(x => x.k + ':' + x.f).join());
    assert.equal(hh.f, '02:00'); assert.match(hh.t, /^£2\.50?m of accepted offers .*system buy price was £320/);
    assert.match(fr.t, /lowest de-rated margin was 1,800 MW, from 02:30/); assert.match(fr.t, /wind forecast miss was −900 MW, from 04:30/);
  }
  assert.doesNotMatch(w.document.querySelector('#pgData').textContent, /Total balancing spend/);
  // every dashboard section is in exactly one tab, except the map (beside the intelligence tabs) and the tools with pages of their own
  const tabs = [...w.document.querySelectorAll('#ccTabs [data-cct]')].map(b => b.dataset.cct);
  assert.deepEqual(tabs, ['cost', 'units', 'batteries', 'bids', 'trades', 'system']);
  const all = [...w.document.querySelectorAll('#pgData>section.band')].map(e => e.id).filter(id => !['hero', 'mapSec', 'cmpSec', 'ownSec', 'alertsBand', 'ccTop', 'ccIntel', 'ccToday', 'viewPh'].includes(id));
  for (const id of all) assert.ok(tabs.includes($('#' + id).dataset.tab), id);
  assert.deepEqual(on(), ['costSec', 'moneySec', 'setSec', 'spSec']);
  $('#ccTabs [data-cct=batteries]').click();
  assert.deepEqual(on(), ['battSec']);
  assert.equal(new URL(w.location.href).searchParams.get('tab'), 'batteries');
  // an evidence pill opens its tab
  $('#ccPills [data-ccj^="bids"]').click();
  assert.deepEqual(on(), ['downSec']);
  // the intelligence tabs
  assert.match($('#ccIntelBody').textContent, /Paid most to turn up/);
  $('#ccIntelTabs [data-ci=misses]').click(); assert.match($('#ccIntelBody').textContent, /wind forecast|did not load/);
  $('#ccIntelTabs [data-ci=risk]').click(); assert.match($('#ccIntelBody').textContent, /Tomorrow/);
  // the menu's links move the page and step the history; Back comes back
  const n0 = w.history.length;
  $('#side a[data-key=day]').click();
  assert.equal(pg.dataset.view, 'day'); assert.equal(new URL(w.location.href).searchParams.get('p'), 'day');
  assert.equal(w.history.length, n0 + 1);
  $('#side a[data-key=batteries]').click();
  assert.equal(T.PAGE(), 'battrev'); assert.equal(new URL(w.location.href).searchParams.get('p'), 'batteries');
  $('#side a[data-key=data]').click();
  assert.equal(T.PAGE(), 'products'); assert.equal(new URL(w.location.href).searchParams.get('p'), 'data');
  $('#side a[data-key=compare]').click(); assert.equal(pg.dataset.view, 'compare');
  $('#side a[data-key=owners]').click(); assert.equal(pg.dataset.view, 'owners');
  $('#leagueTog [data-ccj]').click(); assert.equal(pg.dataset.view, 'overview'); assert.deepEqual(on(), ['holdSec', 'rankSec', 'watchSec']);
  // the menu's status dot for the day, the lens in the menu and the rail
  assert.equal($('#navDay .ndot').hidden, !(T.MODEL().stations.some(r => r.off > 0 && r.price / T.MODEL().midAvg >= 5)));
  const sel = $('#sideLens'); sel.value = 'home'; sel.dispatchEvent(new w.Event('change'));
  assert.equal(w.localStorage.getItem('bmw_lens'), 'home');
  assert.equal(w.document.querySelectorAll('#side a.dim').length, 0, 'a lens leaves the menu alone');
  $('#railBtn').click(); assert.ok(w.document.body.classList.contains('rail')); assert.equal(w.localStorage.getItem('bmw_rail'), '1');
  // the desktop app and alerts dialog
  // in a browser the bell opens the Alerts page; the desktop app's dialog opens from it there
  $('#alertsBtn').click(); assert.equal($('#pgAlerts').hidden, false);
  // links: ?p=batteries and ?p=data, a view and a tab
  const b = await openPage({url: 'https://example.test/?p=batteries'}); assert.equal(b.T.PAGE(), 'battrev');
  const c = await openPage({url: 'https://example.test/?p=live'}); assert.equal(c.$('#pgData').dataset.view, 'live');
  const d = await openPage({url: 'https://example.test/?tab=trades&flag=3'}); assert.equal(d.$('#pgData').dataset.view, 'overview');
  assert.deepEqual([...d.w.document.querySelectorAll('#pgData>[data-tab].tabon')].map(e => e.id), ['trdSec']); assert.equal(d.$('#thr').value, '3');
  // old links still open the same pages after the menu moved (WP-002): battrev, products, thr, and every page key
  const e = await openPage({url: 'https://example.test/?p=battrev'}); assert.equal(e.T.PAGE(), 'battrev');
  const f = await openPage({url: 'https://example.test/?p=products'}); assert.equal(f.T.PAGE(), 'products');
  const g = await openPage({url: 'https://example.test/?p=owners&thr=4'}); assert.equal(g.$('#pgData').dataset.view, 'owners'); assert.equal(g.$('#thr').value, '4');
  assert.equal(g.$('#nvOpp').classList.contains('on'), true, 'the group of a linked page is marked from the start');
  assert.equal(g.$('#nvOppN').hidden, false, 'and open');
  for (const x of [{w}, b, c, d, e, f, g]) x.w.close();
});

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
  const ck = dayN(yday.toISOString().slice(0, 10)) * 5e5, ckTxt = '£' + (ck / 1e6).toFixed(ck >= 1e7 ? 1 : 2) + 'm';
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

test('league tables: rankings with defined metrics, ownership confidence, dates, and joint ventures counted once', async () => {
  const p = await openPage(), {T, $, w, text, blobText, errors} = p;
  await runOwners(p, '2026-11-01', '2026-11-05');
  const O = T.getOWN();
  // confidence: checked in the map, in the map by lead party, inferred from the lead party, unmapped
  assert.equal(T.ownersOf('SEAB', '')[0].conf, 'verified');
  assert.equal(T.ownersOf('PEHE', 'SSE Thermal Generation')[0].conf, 'high');
  assert.equal(T.ownersOf('GYAR', 'RWE Generation UK plc')[0].conf, 'inferred');
  assert.equal(T.ownersOf('XYZ', 'Nobody Ltd')[0].conf, 'unmapped');
  // owner groups add up to the stations: joint ventures are split, never doubled
  const sum = O.list.reduce((a, o) => a + o.off, 0), st = O.stations.reduce((a, x) => a + x.off, 0);
  assert.ok(Math.abs(sum - st) < 1e-6);
  // rankings: offer receipts by owner group, Seabank's halves
  const body = () => text($('#ownRank'));
  assert.match(body(), /Highest offer receipts: Offer cashflows over the period/);
  const top = T.ownRanking(O, 'offer', 'owner').rows;
  assert.equal(top[0].name, 'SSE'); assert.equal(top[0].v, 8e6, 'half of Seabank plus Peterhead');
  assert.equal(top[1].name, 'CK Infrastructure group'); assert.equal(top[1].v, 7.5e6);
  assert.match(text($('#ownRankT tbody tr')), /SSE.*£8\.00m.*Verified 75% · High confidence 25%/);
  // stations are whole
  w.document.querySelector('#ownRank [data-ork-lvl=station]').click();
  assert.equal(w.localStorage.getItem('bmw_orlvl'), 'station');
  assert.match(text($('#ownRankT tbody tr')), /Seabank.*SSE \(50%\), CK Infrastructure group \(50%\).*£15\.0m.*Verified, dates not recorded/);
  // bid receipts: what NESO paid to turn down (none in the fake data: every bid is below zero)
  const sel = () => $('#ownRank [data-ork=m]');
  sel().value = 'bid'; sel().dispatchEvent(new w.Event('change', {bubbles: true}));
  assert.equal(w.localStorage.getItem('bmw_orank'), 'bid');
  assert.match(body(), /Nothing to rank in this period/);
  // per MW: registered capacity, small stations left out, a year's worth
  const pm = T.ownRanking(O, 'permw', 'station');
  const seab = pm.rows.find(r => r.key === 'SEAB');
  assert.ok(Math.abs(seab.v - 15e6 / 1234 * 365 / 5) < 1e-6);
  assert.ok(!pm.rows.some(r => r.key === 'TESLB'), 'under 10 MW is left out'); assert.equal(pm.out, 1);
  // net is ranked by size either way; activity is gross
  const net = T.ownRanking(O, 'net', 'station').rows; assert.ok(Math.abs(net[0].v) >= Math.abs(net[1].v));
  const act = T.ownRanking(O, 'act', 'station').rows.find(r => r.key === 'PEHE'); assert.equal(act.v, 5 * (1e5 + 4e5));
  // year on year needs a year earlier
  sel().value = 'net'; sel().dispatchEvent(new w.Event('change', {bubbles: true}));
  assert.ok($('#ownRank option[value=yoy]').disabled);
  assert.equal(T.ownRanking(O, 'yoy', 'owner').rows.length, 0);
  // the ranking downloads with its definition
  w.__lastBlob = null; $('#ownRank [data-ork=csv]').click();
  const c = await blobText();
  assert.match(c.split('\r\n')[0], /^rank,station,station_key,metric,value,basis,ownership_confidence,period_from,period_to,definition/);
  assert.match(text($('#ownRank .ownjv')), /50\/50 joint venture puts half of every £ with each partner/);
  assert.match(text($('#ownRank .ownjv')), /None of its \d+ stations has a date recorded yet/);
  // dated stakes: ownership on the day, never today's for an earlier date
  const was = T.OWNERS.SEAB;
  try {
    T.OWNERS.SEAB = [['Old Owner', 1, '2020-01-01', '2026-11-03'], ['SSE', 0.5, '2026-11-04', ''], ['CK Infrastructure group', 0.5, '2026-11-04', '']];
    assert.equal(T.ownersOf('SEAB', '', '2026-11-02')[0].o, 'Old Owner');
    assert.equal(T.ownersOf('SEAB', '', '2026-11-05').map(x => x.o).join(), 'SSE,CK Infrastructure group');
    assert.equal(T.ownersOf('SEAB', '', '2026-11-05')[0].from, '2026-11-04');
    assert.equal(T.ownChanges(O.stations, '2026-11-01', '2026-11-05').join(), 'SEAB', 'a change inside the period is named');
    assert.equal(T.ownChanges(O.stations, '2026-11-04', '2026-11-05').length, 0);
    const L = T.byOwner(O.stations, '2026-11-02');
    assert.ok(L.some(o => o.label === 'Old Owner') && !L.some(o => o.label === 'CK Infrastructure group'));
  } finally { T.OWNERS.SEAB = was; }
  // the owner stations CSV carries confidence and dates
  w.__lastBlob = null; $('#ownStCsv').click();
  assert.match((await blobText()).split('\r\n')[0], /lead_party,ownership_confidence,effective_from,effective_to,source,method$/);
  w.__lastBlob = null; $('#ownCsv').click();
  assert.match((await blobText()).split('\r\n')[0], /verified_share,high_confidence_share,inferred_share,unmapped_share$/);
  // the drill-down names each stake's confidence
  $('#own tr.click').click();
  assert.match(text($('#own tr.det')), /Verified, dates not recorded/);
  assert.deepEqual(errors, []);
});

test('owner map: dated stakes must add up on every date', async () => {
  const {buildBlock} = await import('../scripts/sync-owners.mjs');
  const r = (k, o, s, f = '', t = '') => ({station_key: k, owner_group: o, share: String(s), basis: 'checked', effective_from: f, effective_to: t});
  assert.deepEqual(buildBlock([r('A', 'X', 1, '2020-01-01', '2024-12-31'), r('A', 'Y', 1, '2025-01-01')]).problems, []);
  assert.match(buildBlock([r('A', 'X', 1, '2020-01-01', '2025-06-30'), r('A', 'Y', 1, '2025-01-01')]).problems.join(), /A: shares add up to 2\.000 on 2025-01-01/);
  assert.match(buildBlock([r('A', 'X', 1, '2025-01-01'), r('A', 'Y', .5)]).problems.join(), /mixes dated and undated/);
  assert.match(buildBlock([r('A', 'X', 1, '1 Jan 2025')]).problems.join(), /not YYYY-MM-DD/);
  assert.match(buildBlock([r('A', 'X', 1, '2025-01-01', '2024-01-01')]).problems.join(), /after effective_to/);
  assert.match(buildBlock([r('A', 'X', 1, '2020-01-01', '2024-12-31')]).js, /"A":\[\["X",1,"2020-01-01","2024-12-31"\]\]/);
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

test('compare days: quick periods, and it opens by itself only on days already saved', async () => {
  // nothing saved for the default week: it stays empty
  const q = await openPage();
  q.w.document.querySelector('#side [data-view=compare]').click();
  await new Promise(r => setTimeout(r, 50));
  assert.equal(q.w.document.querySelectorAll('#cmp tbody tr').length, 0);
  // the hero's comparisons fetch the seven days before the loaded one; with them in, the view adds them up by itself
  const {$, until, w, T, text} = await openPage({compare: true});
  await until(() => /compare with the day before/.test(text($('#figNote'))));
  const D = T.MODEL().D, day = i => new Date(Date.parse(D + 'T12:00Z') - i * 864e5).toISOString().slice(0, 10);
  w.document.querySelector('#side [data-view=compare]').click();
  await until(() => /Compared 7 days/.test(text($('#cmpStatus'))), 3000);
  assert.equal(w.document.querySelectorAll('#cmp tbody tr').length, 7);
  assert.equal($('#cFrom').value, day(7)); assert.equal($('#cTo').value, day(1));
  // a quick period ends yesterday
  w.document.querySelector('[data-cmppre="14"]').click();
  await until(() => /Compared 14 days/.test(text($('#cmpStatus'))), 5000);
});

test('compare days: two periods side by side, year on year, winter against summer, before and after, with missing days named', async () => {
  const {$, until, w, T, text, blobText, errors} = await openPage();
  w.document.querySelector('#side [data-view=compare]').click();
  const modes = [...w.document.querySelectorAll('#cp2Form [data-cp2mode]')].map(b => b.textContent);
  assert.deepEqual(modes, ['Year on year', 'Winter against summer', 'Before and after an event', 'Any two periods']);
  // the periods, worked out the same way for any day
  const P = (S, t) => T.cp2Periods({a: '', b: '', c: '', d: '', ev: '', n: 7, note: '', ...S}, t);
  let x = P({mode: 'yoy', a: '2026-11-01', b: '2026-11-03'});
  assert.equal(x.A.days.join(), '2026-11-01,2026-11-02,2026-11-03'); assert.equal(x.B.days.join(), '2025-11-01,2025-11-02,2025-11-03');
  x = P({mode: 'season'}, '2026-12-21');
  assert.equal(x.A.label, 'Winter: February 2026'); assert.equal(x.A.days.length, 28);
  assert.equal(x.B.label, 'Summer: August 2026'); assert.equal(x.B.days.length, 31);
  x = P({mode: 'event', ev: '2026-12-10', n: 3, note: 'storm'});
  assert.equal(x.A.days.join(), '2026-12-10,2026-12-11,2026-12-12'); assert.equal(x.B.days.join(), '2026-12-07,2026-12-08,2026-12-09');
  assert.match(x.A.label, /\(storm\)/);
  x = P({mode: 'event', ev: '2099-01-01'}); assert.equal(x.A.days.length, 0, 'an event in the future has no after');
  x = P({mode: 'custom', a: '2026-11-01', b: '2026-11-02', c: '2026-10-01', d: '2026-10-05'});
  assert.equal(x.A.days.length, 2); assert.equal(x.B.days.length, 5);
  // missing days are named and left out of the averages, never counted as zero; trades only from days whose trades loaded
  const day = (off, bid, trd, trdOk = true) => ({off, bid, trd, trdOk, st: {SEAB: [off, bid, 0], MOWEO: [0, 100, 1]}, leads: ['SSE', 'Moray']});
  const A = T.cp2Agg('A', ['2026-11-01', '2026-11-02', '2026-11-03', '2026-11-04'], {'2026-11-01': day(1000, -200, 50), '2026-11-02': day(3000, -200, 0, false), '2026-11-03': {err: true}});
  assert.equal(A.got, 2); assert.deepEqual(A.missing.map(m => m.why).join(), 'did not load,no data');
  assert.equal(A.avg.off, 2000); assert.equal(A.avg.trd, 50, 'the day without trades is left out of trades only'); assert.equal(A.avg.down, 100);
  const B = T.cp2Agg('B', ['2025-11-01'], {'2025-11-01': day(500, -100, 25)});
  const C = T.cp2Compare(A, B);
  assert.equal(C.dec.reduce((a, [, v]) => a + v, 0), C.dTot, 'the parts add up to the change');
  const off = C.rows.find(r => r.k === 'off'); assert.equal(off.diff, 1500); assert.equal(off.pct, 3);
  const bid = C.rows.find(r => r.k === 'bid'); assert.equal(bid.pct, -1, 'both below zero: the difference as a share of the size, with the difference\'s sign');
  assert.ok(C.owners.length && C.stations.length);
  // through the page: any two periods
  $('#cp2Form [data-cp2mode=custom]').click();
  const set = (id, v) => { const el = $('#' + id); el.value = v; el.dispatchEvent(new w.Event('input', {bubbles: true})); };
  set('cp2a', '2026-11-01'); set('cp2b', '2026-11-03'); set('cp2c', '2026-10-01'); set('cp2d', '2026-10-02');
  assert.match(text($('#cp2Plan')), /Period A: Sun, 1 Nov 2026 to Tue, 3 Nov 2026 \(3 days\)\. Period B: Thu, 1 Oct 2026 to Fri, 2 Oct 2026 \(2 days\)/);
  assert.equal(JSON.parse(w.localStorage.getItem('bmw_cmp2')).mode, 'custom');
  $('#cp2F').dispatchEvent(new w.Event('submit', {cancelable: true, bubbles: true}));
  await until(() => T.CP2.X && !T.CP2.busy, 10000);
  const out = text($('#cp2Out'));
  assert.match(out, /Balancing Mechanism and trades averaged .* a day in Period A against .* in Period B/);
  assert.match(out, /Period A: all 3 days loaded/);
  assert.match(out, /Days with data3 of 32 of 2/);
  assert.match(out, /Where the change came from/);
  assert.match(out, /Payments received: owner groups and stations/);
  assert.doesNotMatch(out, /NaN|undefined/);
  w.document.querySelector('[data-cp2csv]').click();
  const c = await blobText();
  assert.match(c, /^section,item,Period A \(a day\),Period B \(a day\),difference,pct_change\r\n/);
  assert.match(c, /\r\nMeasures,Gross offer payments,/);
  assert.match(c, /\r\n# Source: ConstraintIQ/);
  // the existing day-by-day comparison is untouched
  assert.ok($('#cmpForm') && $('#cmp'));
  assert.deepEqual(errors, []);
  w.close();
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
  const tips = [...w.document.querySelectorAll('#map circle.dot')].map(c => c.getAttribute('data-tip'));
  // offers view: Seabank, Peterhead, Didcot B and Great Yarmouth at their sites, the battery at its region;
  // Moray East has only bids, so it is left off
  assert.equal(tips.length, 5);
  // the 14 grid regions are shaded by the view's money, with a legend card; the chip switches them off
  const regs = [...w.document.querySelectorAll('#map svg path[data-tip]')];
  assert.equal(regs.length, 14);
  assert.ok(regs.some(r => /^North Scotland\nOffers \(turn up\): £/.test(r.getAttribute('data-tip'))));
  assert.match(w.document.querySelector('#map .mlegend').textContent, /Offers \(turn up\), by grid region/);
  w.document.querySelector('#mapKey [data-rf]').click();
  assert.equal(w.document.querySelectorAll('#map svg path[data-tip]').length, 0);
  assert.equal(w.document.querySelector('#map .mlegend'), null);
  w.document.querySelector('#mapKey [data-rf]').click();
  assert.ok(tips.some(t => /^Seabank\nGas power station · Seabank Power Limited\nOffers £/.test(t)));
  const reg = w.document.querySelector('#map circle.reg');
  assert.match(reg.getAttribute('data-tip'), /^South Scotland: 1 station without a mapped site\nOffers £30k · Bids −£20k · Net £10k/);
  assert.match(text($('#mapList li')), /^Seabank/);
  assert.match(text($('#mapCov')), /^Of the offer payments for .*, \d+% is placed at a station's site, \d+% at its region only\.$/);
  $('#mapTabs button[data-m=bid]').click();
  assert.match(text($('#mapList li')), /^Moray East−£600k/);
  assert.equal($('#mapTabs button[data-m=bid]').getAttribute('aria-selected'), 'true');
  // markers sit inside the drawing
  for (const c of w.document.querySelectorAll('#map circle.dot')) {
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
  assert.equal(w.document.querySelectorAll('#map circle.dot').length, 6);
  // chips: counts and totals per profile
  const chips = [...w.document.querySelectorAll('#mapKey .pchip')].map(text);
  assert.equal(chips[0], 'All');
  assert.match(chips[1], /^Turn up larger 4 · £/);              // Seabank, Didcot B, Great Yarmouth, South Scotland region
  assert.match(chips[2], /^Turn down larger 2 · £1\.10m$/);     // Peterhead £0.1m up + £0.4m down, Moray East £0.6m down
  $('#mapKey .pchip[data-f=down]').click();
  assert.deepEqual([...w.document.querySelectorAll('#map circle.dot')].map(c => c.dataset.id).sort(), ['st:MOWEO', 'st:PEHE']);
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
  assert.equal(w.document.querySelectorAll('#map circle.dot').length, 6);
});

test('station maps: an icon and colour for each type of plant, types as a filter, colour by direction, extend', async () => {
  const {$, w, text, T} = await openPage();
  const st = T.MAPS['#map'], dot = id => w.document.querySelector(`#map circle.dot[data-id="${id}"]`), icon = id => w.document.querySelector(`#map g[data-mk="${id}"] use`)?.getAttribute('href');
  // the type comes from Elexon's fuel (or the battery list); a station with none says so and nothing is guessed
  assert.equal(T.ptOf('SEAB', ''), 'gas'); assert.equal(T.ptOf('MOWEO', ''), 'wind'); assert.equal(T.ptOf('NOSUCH', ''), 'other');
  assert.equal(T.PT.other[0], 'Type not published');
  for (const t of Object.keys(T.PT)) {
    assert.ok(w.document.getElementById('pi-' + t), `an icon for ${t}`);
    assert.ok(w.document.documentElement.outerHTML.includes(`--p-${t}:#`), `a colour for ${t}`);
  }
  assert.equal(icon('st:SEAB'), '#pi-gas');
  // a small marker gets its icon once the map is zoomed in
  assert.equal(icon('st:MOWEO'), undefined); T.selectMap(st, 'st:MOWEO', true); assert.ok(st.z >= 3);
  assert.equal(icon('st:MOWEO'), '#pi-wind'); T.selectMap(st, null); $('#map [data-z=reset]').click();
  assert.match(dot('st:SEAB').getAttribute('style'), /--p-gas/);
  assert.match(dot('st:MOWEO').getAttribute('data-tip'), /^Moray East\nWind farm · /);
  // chips count each type and keep only the ones chosen, on the map, in the list and in the coverage line
  const wind = () => $('#mapKey [data-pt=wind]');
  assert.match(text(wind()), /^Wind 1$/);
  wind().click();
  assert.equal(wind().getAttribute('aria-pressed'), 'true');
  assert.deepEqual([...w.document.querySelectorAll('#map circle.dot')].map(c => c.dataset.id), ['st:MOWEO']);
  assert.equal(w.document.querySelectorAll('#mapList li[data-id]').length, 1);
  assert.match(text($('#mapCov')), /^Showing wind only\. Of the /);
  $('#mapKey [data-pt=all]').click();
  assert.equal(st.typ.length, 0); assert.ok(dot('st:SEAB'));
  // colour by direction instead: the icon stays, the plant's colour goes; remembered
  $('#mapKey [data-cby]').click();
  assert.equal(dot('st:SEAB').getAttribute('style'), null); assert.equal(icon('st:SEAB'), '#pi-gas');
  assert.equal(w.localStorage.getItem('bmw_mapcby'), 'dir');
  $('#mapKey [data-cby]').click();
  // extend and back
  const wide = $('#map [data-z=wide]'); wide.click();
  assert.ok($('#map').closest('.mapwrap').classList.contains('wide')); assert.equal(wide.getAttribute('aria-pressed'), 'true');
  wide.click(); assert.equal($('#map').closest('.mapwrap').classList.contains('wide'), false);
  // the keyboard moves and zooms the map
  const key = k => $('#map').dispatchEvent(new w.KeyboardEvent('keydown', {key: k, bubbles: true, cancelable: true}));
  key('+'); assert.ok(st.z > 1); key('0'); assert.equal(st.z, 1);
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
  $('#side [data-pg=guide]').click();
  assert.equal($('#pgGuide').hidden, false);
  assert.equal($('#pgData').hidden, true);
  assert.equal($('#side [data-pg=guide]').getAttribute('aria-current'), 'page');
  assert.equal(w.localStorage.getItem('bmw_page'), 'guide');
  // a contents list from the guide's headings
  assert.ok(w.document.querySelectorAll('#gToc li').length >= 8);
  assert.equal($('#gToc a').getAttribute('href'), '#' + w.document.querySelector('#pgGuide>section h2[id]').id);
  // calculator: Ofgem's typical 2,500 kWh at £12.49/MWh = £31.23, no VAT while domestic electricity is zero-rated (WP-016)
  const tar = $('#gTar'); tar.value = '1'; tar.dispatchEvent(new w.Event('change'));
  assert.equal($('#gKwh').value, '2500');
  assert.match(text($('#gOut')), /^£31\.23 a year ?with no VAT \(domestic electricity is zero-rated\), about £2\.60 a month, for 2,500 kWh a year at £12\.49 per MWh \(1\.25p per kWh\)\. NESO's final rate for 1 Oct 2026 to 31 Mar 2027\. ?Apr to Sep 2027: £33\.07 per MWh from 1 Apr 2027, so £82\.68 a year with no VAT, £51\.45 more\./);
  const kwh = $('#gKwh'); kwh.value = '4000'; kwh.dispatchEvent(new w.Event('input'));
  assert.match(text($('#gOut')), /^£49\.96 a year/);
  assert.equal(w.localStorage.getItem('bmw_kwh'), '4000');
  tar.value = '2'; tar.dispatchEvent(new w.Event('change'));
  assert.match(text($('#gOut')), /VAT on electricity over this period: 0%, then 5% from 1 Jul 2027; the figure uses 0%\. ?Oct 2027 to Mar 2028: £28\.75 per MWh from 1 Oct 2027, so £120\.75 a year with 5% VAT, £11\.53 less\./);
  tar.value = String(tar.options.length - 1); tar.dispatchEvent(new w.Event('change'));
  assert.ok(!$('#gOut .gnext'), 'no rate after the last one');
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

test('home: what the grid adds to a bill, for a typical home and for your own use', async () => {
  const cost = {v: 1, from: '2026-01-02', to: '2027-01-01', days: 365, cons: 3.6e9, consMWh: 225e6, months: []};   // £16 a MWh
  const at = h => h.replace('id="hmCost" data-cost=""', `id="hmCost" data-cost='${JSON.stringify(cost)}'`); assert.notEqual(at(html), html);
  const p = await openPage({html: at(html), now: '2027-01-01T12:00:00Z'}), {$, w, text, T, errors} = p, fig = i => text($(`#hmB${i} b`));
  // 2,500 kWh: 16 × 2.5 = £40; the year's two rates, (13.74 + 12.49) ÷ 2 × 2.5 = £32.79; next year's, (33.07 + 28.75) ÷ 2 × 2.5 = £77.28
  assert.deepEqual([0, 1, 2].map(fig), ['£40', '£33', '£77']);
  assert.match(text($('#hmCost')), /Grid constraints cost £3\.60 billion in the 12 months to .*1 Jan 2027\. A typical home's share is about £40\./);
  assert.match(text($('#hmB3')), /^Your share is money spent, not a line on your bill.* not the main reason bills went up on .*1 Jan 2027: 91% of that rise .* before VAT\.$/);
  const set = v => { $('#hmKwh').focus(); $('#hmKwh').value = v; $('#hmKwh').dispatchEvent(new w.Event('input', {bubbles: true})); };
  set('5000'); assert.deepEqual([0, 1, 2].map(fig), ['£80', '£66', '£155']); assert.equal($('#gKwh').value, '5000', 'the guide uses the same figure');
  assert.match(text($('#hmCost')), /typical home's share is about £40/, 'the sentence stays a typical home\'s');
  for (const v of ['', '-5', '200000']) { set(v); assert.deepEqual([0, 1, 2].map(i => $(`#hmB${i}`).hidden), [true, true, true], v); assert.match(text($('#hmB3')), /Enter a figure from 0 to 100,000/); }
  for (const a of w.document.querySelectorAll('[data-why]')) assert.match(a.getAttribute('href'), /\/why-are-energy-bills-rising$/);
  T.renderHome(); assert.ok($('#hmKwh')); assert.deepEqual(errors, []);
});

test('home: the constraint cost the daily job saves is NESO\'s, over 12 months, with no year-earlier figure where days are missing', async () => {
  const p = await openPage({costs: true}), {$, text, T} = p; await p.until(() => /balancing the grid cost/.test(text($('#costBody'))));
  const c = T.homeCost();   // £100k a day and 800,000 MWh a day, for 400 days to 23 Nov 2026
  assert.deepEqual([c.from, c.to, c.days, c.cons, c.consMWh], ['2025-11-24', '2026-11-23', 365, 365e5, 292e6]);
  assert.deepEqual([c.fy.from, c.fy.days, c.fy.cons], ['2026-04-01', 237, 237e5]); assert.equal(c.was, null);
  assert.deepEqual([...c.months.at(-1)], ['2026-11', 23e5, 2645e3, 23]);
});

test('balancing and your bill (WP-016): dated rates, VAT, the bill split, months, years and assumptions', async () => {
  const {$, w, text, T} = await openPage({now: '2026-12-21T12:00:00Z'});
  // VAT on domestic electricity: 0% from 1 Oct 2026 to 30 Jun 2027 (the last quarter announced), 5% either side
  assert.equal(T.vatAt('2026-09-30').r, 0.05);
  assert.equal(T.vatAt('2026-10-01').r, 0);
  assert.equal(T.vatAt('2027-06-30').r, 0);
  assert.equal(T.vatAt('2027-07-01').r, 0.05);
  assert.equal(T.vatAt('2027-05-01').basis, 'announced');
  assert.equal(T.vatSpan('2027-04-01', '2027-09-30'), '0%, then 5% from 1 Jul 2027');
  // each BSUoS rate with its dates and NESO's status
  const P = T.bsuosPeriods();
  assert.deepEqual(JSON.parse(JSON.stringify(P.map(p => [p.from, p.to, p.st]))), [['2026-04-01', '2026-09-30', 'final'], ['2026-10-01', '2027-03-31', 'final'], ['2027-04-01', '2027-09-30', 'final'], ['2027-10-01', '2028-03-31', 'final']]);
  assert.equal(T.bsuosAt('2026-12-21').r, 12.49);
  assert.equal(T.bsuosAt('2026-01-01'), null);
  assert.equal(T.capTyp(), 2500);
  // the cap's bill with balancing taken out of networks: the parts still add up to the bill
  const S = T.guideSplit('2026-10-01', 'dd');
  const sum = S.rows.reduce((a, r) => a + r.v, 0);
  assert.ok(Math.abs(sum - S.e.bill) < 0.01, 'parts add up to the bill');
  const bal = S.rows.find(r => r.k === 'bal');
  assert.ok(Math.abs(bal.v - 2500 / 1000 * 12.49) < 1e-9, 'BSUoS × typical kWh, no VAT');
  assert.ok(Math.abs(S.rows.find(r => r.k === 'network').v - (228.59 - bal.v)) < 1e-6);
  assert.equal(T.guideSplit('2025-10-01', 'dd').rows.some(r => r.k === 'bal'), false, 'no BSUoS rate held before April 2026');
  // months: rate, VAT and cap in force on the 15th; use spread by day; nothing guessed past the last cap
  const Ms = T.guideMonths(3650, 'dd', '2026-12-21');
  assert.equal(Ms.length, 12);
  assert.equal(Ms[0].m, '2026-12-01');
  assert.equal(Ms[0].use, 310);
  assert.ok(Math.abs(Ms[0].bal - 0.31 * 12.49) < 1e-9);
  assert.ok(Math.abs(Ms[0].bill - (26.322 * 310 + 53.88 * 31) / 100) < 1e-9);
  assert.equal(Ms[4].m, '2027-04-01');
  assert.equal(Ms[4].rate, 33.07);
  assert.equal(Ms[4].draft, false);
  assert.equal(Ms[7].vat.r, 0.05, 'July 2027 back at 5%');
  assert.ok(Number.isNaN(Ms[4].bill), 'no cap published for April 2027');
  // on the page
  $('#side a[data-key=guide]').click();
  assert.match(text($('#gShortB')), /From 1 Oct 2026 to 31 Mar 2027 it is £12\.49 for every 1,000 kWh you use: about £31 a year for a home using 2,500 kWh \(Ofgem's typical use\), with no VAT/);
  assert.equal($('#gRates tbody').rows.length, 4);
  assert.match(text($('#gRates tbody tr.on')), /Oct 2026 to Mar 2027 \(now\)1 Oct 2026 to 31 Mar 2027Final12\.491\.250%£31\.23/);
  assert.match(text($('#gRates')), /0%, then 5% from 1 Jul 2027/);
  assert.match(text($('#gAssume')), /Assumptions behind these figures/);
  assert.match(text($('#gAssume')), /spread evenly over the year/);
  assert.match(text($('#gAssume')), /announced in the Budget/);
  assert.match(text($('#gSplit')), /From 1 Oct 2026 to 31 Dec 2026, paying by Direct Debit, the cap's electricity bill at Ofgem's typical 2,500 kWh is £854\.72 a year: wholesale energy 44%, balancing about 4% and the rest of the networks 23%/);
  assert.match(text($('#gSplit')), /Balancing \(BSUoS\), estimated£31\.23/);
  $('#gPay').value = 'ppm'; $('#gPay').dispatchEvent(new w.Event('change'));
  assert.match(text($('#gSplit')), /paying prepayment/);
  assert.equal($('#gMonths tbody').rows.length, 13);
  assert.match(text($('#gMonths')), /not published/);
  assert.match(text($('#gYears')), /Jan 2027 to Mar 2027/);
  for (const b of $('#pgGuide').querySelectorAll('[data-gprod]')) assert.ok(T.PRODUCTS.some(p => p.id === b.dataset.gprod), b.dataset.gprod);
  $('#pgGuide [data-gprod=pricecap]').dispatchEvent(new w.MouseEvent('click', {bubbles: true, cancelable: true}));
  assert.equal($('#pgProduct').hidden, false);
});

test('demand forecast: falls back to the NDF dataset when Elexon gives national demand as null', async () => {
  const {T} = await openPage();
  const a = await T.demFcHist('2026-12-19T12:00:00Z');
  assert.ok(a.every(r => r.nationalDemand > 0), 'history used while it carries national demand');
  NDF_NULL = true;
  try {
    const b = await T.demFcHist('2026-12-19T12:00:00Z');
    assert.equal(b.length, 48);
    assert.ok(b.every(r => r.publishTime === '2026-12-19T11:43:00Z'), 'the latest NDF publish at or before the time');
    assert.deepEqual(b.map(r => r.nationalDemand), a.map(r => r.nationalDemand));
  } finally { NDF_NULL = false; }
});

test('live view: units moved from plan, interconnector flows and boundaries, refreshing only while open', async () => {
  const {$, w, text, until, counts, T} = await openPage({url: 'https://example.test/?p=overview'});
  assert.equal(counts.fuelinst || 0, 0, 'nothing live is fetched until the tab is opened');
  $('#mapTabs button[data-m=live]').click();
  try {
  await until(() => /updated \d/.test($('#liveBar').textContent));
  const bar = text($('#liveBar'));
  // the date is now's, and it says it isn't the day chosen above
  const now = T.dayLabel(T.londonToday()); assert.ok(bar.includes(`Live${now}, updated `) || bar.includes(`Live ${now}, updated `), bar.slice(0, 120));
  assert.ok(bar.includes(`, not ${T.dayLabel(T.MODEL().D)}, the day chosen above`));
  assert.match(bar, /Wind 10\.0 GW ?Gas 5\.0 GW ?Nuclear 4\.0 GW ?Imports 1\.0 GW ?Exports 0\.7 GW ?Frequency 50\.01 Hz at \d\d:\d\d/);
  assert.match(bar, /3 units instructed in the last 30 minutes; 2 moved away from plan\./);
  // WP-005: flow, limit, use, headroom and direction; the warnings published in the last 24 hours
  assert.match(bar, /120% Scotland to England, boundary B6: 6\.0 GW southward against 5\.0 GW; over by 1\.0 GW/);
  assert.match(bar, /50% North to the Midlands and south, boundary B9: 5\.0 GW southward against 10\.0 GW; headroom 5\.0 GW/);
  assert.match(bar, /System warnings published by NESO in the 24 hours to \d\d:\d\d: 1 ?ELECTRICITY MARGIN NOTICE/);
  assert.doesNotMatch(bar, /Playback/);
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
  // the plant's icon on each marker, the links named with their flow, and every other placed station as a quiet dot
  assert.equal(w.document.querySelector('#map g[data-mk="st:MOWEO"] use').getAttribute('href'), '#pi-wind');
  assert.match(text($('#map svg .mlabs')), /IFA \(FR\) [\d,]+ MW in/);
  const quiet = w.document.querySelector('#map circle.fleet[data-fl="PEHE"]');
  assert.match(quiet.getAttribute('data-tip'), /^Peterhead\nGas power station[^\n]*\nNot moved from its plan in the last 30 minutes/);
  assert.equal(w.document.querySelector('#map circle.fleet[data-fl="MOWEO"]'), null, 'a moved station is not drawn twice');
  $('#mapKey [data-fleet]').click(); assert.equal(w.document.querySelectorAll('#map circle.fleet').length, 0);
  $('#mapKey [data-fleet]').click();
  // the panel compares plan with instruction
  w.document.querySelector('#map circle[data-id="st:MOWEO"]').dispatchEvent(new w.MouseEvent('click', {bubbles: true}));
  assert.match(text($('#mapPanel')), /MOWEO-1 ?system ?200 MW ?0 MW ?−200 MW/);
  const panel = text($('#mapPanel'));
  for (const re of [/Station ?Moray East/, /BM units ?T_MOWEO-1/, /Lead party ?Moray Offshore Windfarm East/, /Technology ?Wind/, /Installed capacity ?Not held/, /Actual output ?Not shown/, /Data status ?Live pull at \d\d:\d\d/]) assert.match(panel, re);
  assert.ok($('#mapPanel [data-livehist="MOWEO"]'), 'a link to the station on the settlement day');
  // the fullest boundaries as pills that zoom the map; a countdown that can be paused
  const pill = $('#liveBar [data-bzoom]');
  assert.match(text(pill), /120% of limit/);
  const z0 = T.MAPS?.['#map']?.z; pill.click();
  if (z0 != null) assert.ok(T.MAPS['#map'].z >= 3, 'zoomed to the boundary');
  assert.match(text($('#lvCount')), /^Next refresh in \d+:\d\d$/);
  $('#livePause').click(); assert.equal(text($('#lvCount')), 'Paused'); assert.equal($('#livePause').textContent, 'Resume');
  $('#livePause').click();
  assert.match(text($('#liveBar .lvlegend')), /Turned up from plan/);
  // leaving the tab stops the refresh; the period map never shows live
  assert.ok(T.LIVE.timer, 'refreshing while open');
  $('#mapTabs button[data-m=pro]').click();
  assert.equal(T.LIVE.timer, null);
  assert.equal($('#liveBar').hidden, true);
  assert.ok(counts.neso >= 1);
  } finally { if (T.LIVE.timer) $('#mapTabs button[data-m=pro]').click(); }
});

test('live playback: an earlier day by settlement half-hour, never shown as live', async () => {
  const {$, w, text, until, counts, T} = await openPage({url: 'https://example.test/?p=overview'});
  $('#mapTabs button[data-m=live]').click();
  try {
    await until(() => /updated \d/.test($('#liveBar').textContent));
    const D = T.shift(T.londonToday(), -2);
    $('#playDate').value = D; $('#playOpen').click();
    assert.equal(T.LIVE.timer, null, 'the live refresh stops while playing back');
    await until(() => T.PLAY.cur && !T.PLAY.busy);
    let bar = text($('#liveBar'));
    assert.match(bar, /^Playback, not live/);
    assert.match(bar, /half-hour 00:00–00:30 UK time \(settlement period 1 of (46|48|50)\)/);
    assert.doesNotMatch(bar, /Refresh now|Next refresh/);
    assert.match(text($('#mapLede')), /^Playback, not live/);
    // NESO's forecast for that half-hour (the fake: B6 at 5,600 of 5,000 MW before midday), no frequency
    assert.match(bar, /112% Scotland to England, boundary B6: 5\.6 GW southward against 5\.0 GW; over by 0\.6 GW/);
    assert.match(bar, /Frequency is not played back/);
    assert.match(text($('#mapCov')), /\(playback, not live\)/);
    // stepping: next half-hour, the slider, and the afternoon's boundary forecast
    $('#playNext').click(); await until(() => T.PLAY.sp === 2 && !T.PLAY.busy);
    assert.match(text($('#liveBar')), /00:30–01:00 UK time \(settlement period 2 /);
    const sl = $('#playSp'); sl.value = '30'; sl.dispatchEvent(new w.Event('change', {bubbles: true}));
    await until(() => T.PLAY.sp === 30 && !T.PLAY.busy);
    assert.match(text($('#liveBar')), /60% Scotland to England, boundary B6: 3\.0 GW southward against 5\.0 GW; headroom 2\.0 GW/);
    // the panel says playback
    w.document.querySelector('#map circle[data-id="st:MOWEO"]').dispatchEvent(new w.MouseEvent('click', {bubbles: true}));
    assert.match(text($('#mapPanel')), /Playback, not live/);
    assert.match(text($('#mapPanel')), /Data status ?Playback of /);
    // play moves on by itself, pause stops it
    $('#playToggle').click(); assert.equal($('#playToggle').textContent, 'Pause');
    await until(() => T.PLAY.sp >= 32);
    $('#playToggle').click(); const at = T.PLAY.sp;
    await new Promise(r => setTimeout(r, 120)); assert.equal(T.PLAY.sp, at, 'paused');
    // back to live: the refresh resumes and the bar says Live
    $('#playLive').click();
    assert.equal(T.PLAY.on, false); assert.ok(T.LIVE.timer);
    assert.match(text($('#liveBar')), /^Live/);
    // a future day is refused
    $('#playDate').value = T.shift(T.londonToday(), 2); $('#playOpen').click(); assert.equal(T.PLAY.on, false);
    assert.equal(T.spCount('2026-03-29'), 46); assert.equal(T.spCount('2026-10-25'), 50); assert.equal(T.spCount('2026-12-01'), 48);
    assert.equal(new Date(T.londonMid('2026-07-01')).toISOString(), '2026-06-30T23:00:00.000Z');
    assert.equal(T.boundRow({g: 'X'}, 100, 0), null, 'no limit, no row: a limit is never assumed');
  } finally { if (T.PLAY.on) T.playStop(); if (T.LIVE.timer) $('#mapTabs button[data-m=pro]').click(); }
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

test('guide tab opens from its link', async () => {
  const {$} = await openPage({url: 'https://example.test/?p=guide'});
  assert.equal($('#pgGuide').hidden, false);
  assert.equal($('#pgData').hidden, true);
});

/* ---------- admin ---------- */

test('settings in the page match data/config.json', () => {
  const r = syncConfig({check: true});
  assert.equal(r.changed, false, 'run npm run config');
  assert.deepEqual(r.problems, []);
});

test('Hornsea 1, 2 and 3: named, owned, placed, and Hornsea 3 counted as wind while Elexon lists no fuel for it', async () => {
  const {T, $, text, errors} = await openPage();
  const unit = (n, name, fuel, lead) => ['T_' + n, n, name, fuel, lead, '0.0115024', null, null, 'T', '330.000'];
  const ref = T.buildRef([unit('HOWCO-5', 'Hornsea_3_PPM5', null, 'Orsted Hornsea Project Three L'), unit('HOWAO-1', 'HORNSEA_1A', 'WIND', 'Hornsea 1 Limited'), unit('ABCDW-1', 'Other', null, 'X')]).by;
  assert.equal(ref['T_HOWCO-5'].fuel, 'WIND'); assert.equal(ref['T_HOWCO-5'].fuelBy, 'config', 'marked as ours, not Elexon\'s');
  assert.equal(ref['T_HOWAO-1'].fuelBy, ''); assert.ok(!ref['T_ABCDW-1'].fuel, 'no other fuel is made up');
  assert.equal(T.buildRef([unit('HOWCO-5', '', 'OTHER', '')]).by['T_HOWCO-5'].fuel, 'OTHER', 'Elexon\'s fuel wins once it has one');
  for (const [k, n] of [['HOWAO', 'Hornsea 1'], ['HOWBO', 'Hornsea 2'], ['HOWCO', 'Hornsea 3']]) {
    assert.equal(T.stName(k), n); assert.ok(T.LOC[k], n + ' has a site');
    const o = T.ownersOf(k, ''); assert.ok(o.every(x => x.conf === 'verified')); assert.ok(o.some(x => x.o === 'Ørsted'));
    assert.ok(Math.abs(o.reduce((a, x) => a + x.s, 0) - 1) < 1e-9);
  }
  assert.ok(T.qSearch('orsted').some(e => e.c === 'owner' && e.t === 'Ørsted'), 'found without the Danish letter');
  assert.equal(T.qSearch('hornsea 3')[0].id, 'HOWCO');
  assert.deepEqual(errors, []);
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
  assert.equal(out.locationsCsv, 'station_key,name,lat,lon,basis,source\nTESLB,Some BESS,55.1235,-3.5000,approximate,placed in the ConstraintIQ admin page\n');
  const c = JSON.parse(out.config);
  assert.deepEqual(c.names, {HUMR: 'VPI Immingham'});
  assert.deepEqual(c.bsuos, [{from: '2026-10-01', r: 2, l: 'b'}]);
  assert.deepEqual(c.bounds, []);
  assert.equal(out.done.length, 7);
});

const own = (T, k) => JSON.parse(JSON.stringify(T.ownersOf(k, '')));
const openAdmin = async (opts) => {
  const p = await openPage(opts);
  p.$('#side [data-pg=admin]').click();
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
  $('#side [data-pg=data]').click();
  $('#tabs button[data-t=owner]').click();
  assert.match(text(w.document.querySelector('#rank tbody tr.click')), /Test Group.*Seabank Test/);
  $('#side [data-pg=admin]').click();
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
  $('#side [data-pg=data]').click();
  $('#mapTabs button[data-m=off]').click();
  const circles = [...w.document.querySelectorAll('#map circle.dot')];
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

test('admin: the app opens on Home even if Admin was open last time', async () => {
  const {$, errors} = await openPage({seed: w => w.localStorage.setItem('bmw_page', 'admin')});
  assert.equal($('#pgAdmin').hidden, true);
  assert.equal($('#pgHome').hidden, false);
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

test('admin improvements (WP-030): audit log, history, checks, review before writing, and source monitoring', async () => {
  const writes = [];
  const bmw = () => ({onCheck() {}, getLogin: async () => false, version: async () => '9.9.9', admin: {
    load: async () => null, save: async () => {}, repoStatus: async () => ({source: true, settings: 'C:\\settings'}), repoRead: async () => ({owners: [], locations: []}),
    repoWrite: async ch => { writes.push(ch); return {changed: ['data/owners.csv'], problems: []}; },
    readLog: async () => '', clearLog: async () => {}, openLog() {}, openSettings() {}}});
  const p = await openAdmin({bmw}), {$, w, text, T} = p;
  await p.until(() => /Write to repo/.test(text($('#adBar'))));
  // stage an owner with no source: it is logged and has to be reviewed before Write to repo
  find(p, 'owners', 'TESLB');
  field(p, '[data-f=owner][data-i="0"]', 'Battery Co');
  field(p, '[data-f=share][data-i="0"]', '1');
  $('[data-act=own-save]').click();
  await p.until(() => /1 local change/.test(text($('#adBar'))));
  const L = T.getADLOG();
  assert.equal(L[0].area, 'owners'); assert.equal(L[0].k, 'TESLB'); assert.equal(L[0].kind, 'staged');
  assert.equal(L[0].from, 'None'); assert.match(L[0].to, /Battery Co 100% \(checked\)/);
  assert.equal(JSON.parse(w.localStorage.getItem('bmw_adlog'))[0].k, 'TESLB', 'kept between visits');
  assert.match(text($('#adBody .adcard')), /Change history \(1\)/);
  assert.equal($('#adBar [data-act=repo-write]').disabled, true);
  assert.match(text($('#adBar')), /Review 1 change first/);
  $('#adBar [data-act=ad-review]').click();
  assert.match(text($('#adBody')), /Check: Marked checked with no source/);
  assert.match(text($('#adBody')), /0 of 1 reviewed/);
  $('#adBody input[data-act=rev]').click();
  await p.until(() => $('#adBar [data-act=repo-write]').disabled === false);
  assert.ok(T.admin().rev['owners|TESLB']);
  assert.match(T.getADLOG()[0].act, /Marked as reviewed/);
  // changing it again needs a new review
  $('#adTabs button[data-ad=owners]').click();
  find(p, 'owners', 'TESLB');
  field(p, '[data-f=source][data-i="0"]', 'https://example.org/teslb');
  $('[data-act=own-save]').click();
  await p.until(() => !T.admin().rev && T.getADLOG()[0].kind === 'changed' && $('#adBar [data-act=repo-write]').disabled);
  $('#adTabs button[data-ad=review]').click();
  assert.match(text($('#adBody')), /Passes the checks/);
  $('[data-act=rev-all]').click();
  await p.until(() => $('#adBar [data-act=repo-write]').disabled === false);
  // a reason is required, and the write is logged
  $('#adBar [data-act=repo-write]').click();
  $('#adBar [data-act=repo-yes]').click();
  assert.match(text($('#adBar')), /Say why/);
  assert.equal(writes.length, 0);
  $('#adWhy').value = 'Checked the operator';
  $('#adBar [data-act=repo-yes]').click();
  await p.until(() => writes.length && /No local changes/.test(text($('#adBar'))));
  assert.equal(writes[0].owners.TESLB.rows[0].owner, 'Battery Co');
  assert.equal(writes[0].reason, 'Checked the operator');
  assert.equal(writes[0].rev, undefined, 'reviews stay in the page');
  assert.match(T.getADLOG()[0].act, /Written to the repo: Checked the operator/);
  // the audit log tab and its CSV
  $('#adTabs button[data-ad=history]').click();
  assert.match(text($('#adBody')), /Audit log.*Written to the repo/);
  $('[data-act=adlog-csv]').click();
  const c = await p.blobText();
  assert.match(c, /^# Export: Admin audit log/m); assert.match(c, /^time,action,area,station_key,station,change,before,after$/m); assert.match(c, /Checked the operator/);
  // imports are checked before anything is staged
  T.importAdmin(JSON.stringify({v: 1, owners: {SEAB: {rows: [{owner: 'X', share: 0.5, basis: 'checked'}]}}}));
  assert.match(text($('#adBar')), /Nothing was imported: 1 change does not pass the checks \(Owners SEAB: Shares add up to 0\.5/);
  assert.equal(Object.keys(T.admin().owners).length, 0);
  // the checks
  const V = T.adValidate({owners: {}, locations: {A: {lat: 40, lon: 0, basis: 'site'}}, names: {}, bsuos: [{from: '2027-04-01', r: 5, l: 'a'}, {from: '2027-04-01', r: 6, l: 'b'}], bounds: [{g: 'B6', pts: [[55, -3]]}]});
  assert.ok(V.some(x => x.id === 'locations|A' && x.lvl === 'error' && /outside GB/.test(x.t)));
  assert.ok(V.some(x => x.id === 'locations|A' && x.lvl === 'warn' && /no source/.test(x.t)));
  assert.ok(V.some(x => x.id === 'bsuos|' && /same day/.test(x.t)));
  assert.ok(V.some(x => x.id === 'bounds|' && /two or more points/.test(x.t)));
  assert.equal([...T.adDiff({owners: {}, locations: {}, names: {SEAB: 'X'}}, {owners: {}, locations: {}, names: {}})].map(x => [x.id, x.kind, x.from, x.to].join('~')).join('|'), ['names|SEAB', 'undone', 'X', T.adVal('names', 'SEAB', {})].join('~'));
  // Health: sources, missing data, the daily jobs and this visit's problems
  T.logErr('test: a source', new Error('HTTP 503'));
  $('#adTabs button[data-ad=health]').click();
  const h = text($('#adBody'));
  assert.match(h, /Data sources.*sources:.*failed.*behind/);
  assert.match(h, /Every part of the day loaded/);
  assert.match(h, /Daily jobs/);
  assert.match(h, /Problems during this visit.*HTTP 503/);
  await p.until(() => /No errors logged/.test(text($('#adLog'))) && /9\.9\.9/.test(text($('#adVer'))) && /cached/.test(text($('#adCache'))));
  await new Promise(r => setTimeout(r, 50));
  p.w.close();
});

test('map zooms in and out with the buttons and keeps markers the same size on screen', async () => {
  const {$, w} = await openPage();
  const vb = () => $('#map svg').getAttribute('viewBox').split(' ').map(Number);
  const seabank = () => w.document.querySelector('#map circle[data-id="st:SEAB"]');
  assert.deepEqual(vb(), [-157, 0, 935, 1115]);
  assert.equal($('#map [data-z=out]').disabled, true, 'cannot zoom out past all of GB');
  const r1 = +seabank().getAttribute('r');
  $('#map [data-z=in]').click(); $('#map [data-z=in]').click();
  await new Promise(r => setTimeout(r, 40));
  const [x, y, vw, vh] = vb();
  assert.ok(Math.abs(vw - 935 / 4) < 0.1 && Math.abs(vh - 1115 / 4) < 0.1, `zoomed 4×: ${vb()}`);
  assert.ok(x >= -157 && y >= 0 && x + vw <= 778.01 && y + vh <= 1115.01, 'view stays on the map');
  // drawn smaller in map units so it doesn't swamp the zoomed view (4^0.75 ≈ 2.83)
  if (seabank()) assert.ok(Math.abs(+seabank().getAttribute('r') - r1 / 4 ** 0.75) < 0.05);
  assert.equal($('#map').classList.contains('zoomed'), true);
  $('#map [data-z=reset]').click();
  assert.deepEqual(vb(), [-157, 0, 935, 1115]);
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
  assert.ok(vw <= 935 / 3 + 0.1, 'zoomed in to at least 3×');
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

test('period against a year earlier: week by week, regions, map layers and the report', async () => {
  const p = await openPage(), {$, w, text, T} = p;
  $('#oYoY').checked = true; $('#oYoY').dispatchEvent(new w.Event('change'));
  assert.equal(w.localStorage.getItem('bmw_oyoy'), '1');
  const before = p.counts.cashflows;
  await runOwners(p, '2026-11-01', '2026-11-10');
  assert.equal(p.counts.cashflows - before, 40, '10 days and the same 10 a year earlier, offers and bids');
  assert.match(text($('#ownStatus')), /10 days added up, and 10 from a year earlier/);
  // the fake pays the same each year, so every change is 1.0×
  assert.match(text($('#own thead')), /Net, a year earlierChange/);
  assert.match(text($('#own tbody tr.click')), /^1›CK Infrastructure group.*1\.0×/);
  const rep = text($('#ownRep'));
  assert.match(rep, /The Balancing Mechanism cost £[\d.]+m net over Sun, 1 Nov 2026 to Tue, 10 Nov 2026, 1\.0× the same days a year earlier/);
  assert.match(rep, /A year earlier: Sat, 1 Nov 2025 to Mon, 10 Nov 2025, 10 days/);
  assert.match(rep, /Week by week.*Weeks run from the first day of the period; the last has 3 days/);
  assert.match(rep, /What would help, and where.*Reinforce the grid/);
  const O = T.getOwn(), W = T.periodWeeks(O);
  assert.equal(JSON.stringify(W.map(x => [x.ws, x.days, x.got])), JSON.stringify([['2026-11-01', 7, 7], ['2026-11-08', 3, 3]]));
  assert.equal(W[0].net, W[0].prev);
  // paid to turn down counts positive bids only, day by day; Scotland is the South and North Scotland regions
  const R = T.periodRegions([{key: 'MOWEO', off: 0, bid: -1e5, down: 6e5}, {key: 'NOWHERE', off: 2e6, bid: 0, down: 0}]);
  assert.equal(R.down, 6e5); assert.equal(R.scotDown, 6e5); assert.equal(R.up, 2e6);
  assert.equal(R.rows.at(-1).region, 'No region');
  // the period map draws the boundaries and battery sites; both can be switched off
  const bnd = () => w.document.querySelectorAll('#ownMap path.bnd.st').length;
  assert.equal(bnd(), T.BOUNDS.length);
  assert.ok(w.document.querySelectorAll('#ownMap rect.bsite').length > 50, 'battery sites');
  assert.match(text($('#ownMapKey')), /Grid boundary \(approximate\).*Battery site, size by MW/);
  $('#ownMapKey [data-bnd]').click();
  assert.equal(bnd(), 0);
  // the standalone report: no scripts, the tables, the week chart and the map
  $('#ownRepBtn').click();
  const html = await p.blobText();
  assert.deepEqual(Object.entries(T.repAudit(html)).filter(([, v]) => !v).map(([k]) => k), [], 'every standard part (WP-022)');
  assert.match(html, /^<!DOCTYPE html>/);
  assert.doesNotMatch(html, /<script/i);
  assert.match(html, /Who got paid to balance Britain's grid/);
  assert.match(html, /<th class="n">A year earlier<\/th>/);
  assert.match(html, /<h2>Week by week<\/h2>.*<svg viewBox="0 0 760 240"/s);
  assert.match(html, /<h2>Where plant was turned down and up<\/h2>.*stroke-dasharray="7 5"/s);
  assert.match(html, /Source: ConstraintIQ \(constraintiq\.uk\)/);
  assert.deepEqual(p.errors, []);
});

/* ---------- failures ---------- */

test('failed half-hourly pulls are reported, logged and not cached', async () => {
  // SP 5 offers and SP 6 bids fail for every date
  const p = await openPage({status: path => /stack\/all\/(offer\/[\d-]+\/5|bid\/[\d-]+\/6)$/.test(path) ? 404 : 0});
  const status = p.text(p.$('#statusText'));
  assert.match(status, /^Loaded/);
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
  assert.equal(cells[0][5], '£100k');
  assert.equal(cells[1][5], '–');
  assert.equal(cells[1][6], '–');
});

test('league tables open on the days already saved, fetching nothing, and offer to bring them up to date', async () => {
  const p = await openPage(), {$, w, T, text, until} = p;
  const a = $('#oFrom').value, D = i => new Date(Date.parse(a + 'T12:00Z') + i * 864e5).toISOString().slice(0, 10);
  for (let i = 0; i < 10; i++) await T.dayCache.put(D(i), {D: D(i), off: 1e5, bid: -2e4, trd: 0, trdOk: true, st: {SEAB: [1e5, -2e4, 0]}, leads: ['SSE Generation']});
  w.document.querySelector('#side [data-view=owners]').click();
  await until(() => /10 days added up.*choose Add up/i.test(text($('#ownStatus'))), 3000);
  assert.equal($('#oTo').value, D(9), 'up to the last day saved without a gap');
  assert.match(text($('#ownStatus')), /10 days added up/);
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

test('data products page: every product with its title and summary, by group, each opening its own page', async () => {
  const {$, w, text, errors, T} = await openPage();
  assert.equal(w.document.querySelectorAll('#side [data-prod]').length, 0, 'the menu has one entry, not a list');
  $('#side [data-pg=products]').click();
  assert.equal($('#pgProducts').hidden, false);
  assert.equal($('#side [data-pg=products]').getAttribute('aria-current'), 'page');
  const cards = [...w.document.querySelectorAll('#catBody .pcard[data-prod]')];
  assert.equal(cards.length, T.PRODUCTS.length);
  assert.deepEqual([...w.document.querySelectorAll('#catBody h2')].map(text), ['Great Britain: one day', 'Great Britain: over a period', 'Reference', 'Europe']);
  for (const p of T.PRODUCTS) {
    const c = w.document.querySelector(`#catBody .pcard[data-prod="${p.id}"]`);
    assert.equal(text(c.querySelector('b')), p.name);
    assert.equal(text(c.querySelector('.about')), p.about);
  }
  // a loaded day's products say they are ready; Europe ones say what they need
  assert.match(text(w.document.querySelector('#catBody .pcard[data-prod="trades"] .cov')), /Ready: /);
  assert.match(text(w.document.querySelector('#catBody .pcard[data-prod="eu-zones"] .cov')), /No day loaded on the Europe page yet/);
  w.document.querySelector('#catBody .pcard[data-prod="trades"]').click();
  assert.equal($('#pgProduct').hidden, false);
  assert.equal($('#side [data-pg=products]').getAttribute('aria-current'), 'page');
  w.document.querySelector('#prodBody [data-pg-go=products]').click();
  assert.equal($('#pgProducts').hidden, false);
  const entries = cards;
  assert.ok(T.PRODUCTS.length >= 15);
  // each product also has a link under its chart or table on the dashboard
  for (const p of T.PRODUCTS) assert.ok(w.document.querySelector(`${p.group === 'europe' ? '#pgEurope' : p.id === 'gaslink' ? '#pgGas' : p.id === 'windco2' ? '#pgWind' : p.id === 'gridlimits' ? '#pgLimits' : p.id === 'windcfd' ? '#pgSubs' : p.id === 'bills' ? '#pgBills' : p.id === 'windfarms' ? '#pgFarms' : '#pgData'} .prodlink [data-prod="${p.id}"]`), `${p.id} link on its page`);
  for (const p of T.PRODUCTS.filter(p => p.group === 'day' && p.need !== 'dem')) { // demand loads on its own (see the demand test)
    $('#side [data-pg=products]').click();
    w.document.querySelector(`#catBody [data-prod="${p.id}"]`).click();
    assert.equal($('#pgProduct').hidden, false);
    assert.equal($('#pgData').hidden, true);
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
  $('#side [data-pg=data]').click();
  assert.equal($('#pgData').hidden, false);
  assert.equal($('#side [data-pg=data]').getAttribute('aria-current'), 'page');
});

test('data catalogue (WP-018): datasets with provenance, dictionary, calculations, API examples, versions and freshness', async () => {
  const {$, w, text, errors, T, until, blobText} = await openPage();
  // every product is traced to datasets that exist, and every dataset documents the ten things the work package asks for
  const ids = new Set(T.DATASETS.map(d => d.id));
  assert.equal(ids.size, T.DATASETS.length, 'dataset ids are unique');
  for (const p of T.PRODUCTS) {
    assert.ok(T.PROD_DS[p.id]?.length, `${p.id} names its datasets`);
    for (const d of T.PROD_DS[p.id]) assert.ok(ids.has(d), `${p.id}: ${d} exists`);
  }
  for (const d of T.DATASETS) for (const k of ['n', 'prov', 'src', 'freq', 'hist', 'fmt', 'tx']) assert.ok(String(d[k] || '').length > 2, `${d.id}.${k}`);
  for (const d of T.DATASETS) assert.ok(d.lic[0].length > 3, `${d.id} licence`);
  for (const c of T.CALCS) { assert.ok(c.how.length > 20, c.id); for (const d of c.ds) assert.ok(ids.has(d), `${c.id}: ${d}`); for (const p of c.prods) assert.ok(T.PRODUCTS.some(x => x.id === p), `${c.id}: ${p}`); }
  for (const k of Object.keys(T.FIN)) assert.ok(T.CALCS.some(c => c.id === 'fin-' + k), `money term ${k} is a calculation`);
  // loading the day recorded when Elexon's datasets last loaded, in this browser
  for (const id of ['elx-cf', 'elx-stack', 'elx-dis', 'elx-fuel', 'elx-prices']) assert.ok(T.getDSOK()[id]?.ok, `${id} marked as loaded`);
  await until(() => /elx-cf/.test(w.localStorage.getItem('bmw_dsok') || ''));
  // the catalogue's tabs
  $('#side [data-pg=products]').click();
  assert.deepEqual([...w.document.querySelectorAll('#catBody [data-cattab]')].map(text), JSON.parse(JSON.stringify(T.CAT_TABS.map(t => t[1]))));
  assert.equal(w.document.querySelectorAll('#catBody .pcard').length, T.PRODUCTS.length, 'the products tab is as before');
  w.document.querySelector('#catBody [data-cattab=datasets]').click();
  assert.equal(w.document.querySelector('#catBody [data-cattab=datasets]').getAttribute('aria-selected'), 'true');
  assert.match(w.location.search, /cat=datasets/);
  assert.equal(w.document.querySelectorAll('#catBody details.dsitem').length, T.DATASETS.length);
  const cf = $('#ds-elx-cf');
  assert.deepEqual([...cf.querySelectorAll('dt')].map(text), ['Provider', 'Source', 'Update frequency', 'Historical coverage', 'Format', 'Licence', 'Data status', 'Transformation', 'Known limitations', 'Last successful update', 'Used by']);
  assert.match(text(cf.querySelector('.dsst')), /Loaded/);
  assert.match(text(cf), /Elexon BMRS data licence/);
  assert.match(text($('#ds-tec')), /TEC Register \(17 December 2026\)/);
  // the register as CSV
  w.document.querySelector('#catBody [data-dsact=csv]').click();
  let csv = await blobText();
  assert.match(csv.split('\r\n')[0], /^id,name,provider,kind,source,documentation,update_frequency,historical_coverage,format,licence,licence_link,transformation,known_limitations,last_successful_update/);
  assert.match(csv, /# Source: ConstraintIQ/);
  // a product names its datasets and calculations, and they open the catalogue there
  T.openProduct('rank');
  assert.match(text($('#prodBody .pmeta')), /Datasets ?Indicative settlement cashflows and volumes \(Elexon \(Insights Solution\); loaded /);
  assert.match(text($('#prodBody .pmeta')), /Calculations ?.*× market/);
  w.document.querySelector('#prodBody [data-ds=owners]').click();
  assert.equal($('#pgProducts').hidden, false);
  assert.equal($('#ds-owners').open, true);
  T.openProduct('rank');
  $('#prodBody [data-pact=dl-schema]').click();
  const schema = JSON.parse(await blobText());
  assert.ok(schema.provenance.datasets.some(d => d.id === 'elx-cf' && d.last_successful_update));
  assert.ok(schema.provenance.calculations.some(c => c.id === 'xmkt'));
  w.document.querySelector('#prodBody [data-calc=xmkt]').click();
  assert.equal(T.getCATT(), 'calcs');
  assert.ok($('#calc-xmkt.on'));
  assert.equal(w.document.querySelectorAll('#catBody .calc').length, T.CALCS.length);
  // the data dictionary: every column, searchable, as CSV
  w.document.querySelector('#catBody [data-cattab=dict]').click();
  const all = T.dictRows().length;
  assert.ok(all > 500, 'hundreds of columns');
  assert.match(text($('#ddOut')), new RegExp(`of ${all.toLocaleString('en-GB')} columns`));
  $('#ddQ').value = 'offers_gbp'; $('#ddQ').dispatchEvent(new w.Event('input', {bubbles: true}));
  const hits = [...w.document.querySelectorAll('#ddOut tbody tr')];
  assert.ok(hits.length > 0 && hits.every(r => /offers_gbp/.test(text(r))));
  // the CSV holds what the search shows (WP-022), then every column once the search is cleared
  w.document.querySelector('#catBody [data-dsact=dictcsv]').click();
  csv = await blobText();
  assert.equal(csv.split('\r\n')[0], 'product,product_name,table,column,name,type,description');
  assert.equal(csv.split('\r\n').filter(l => l && !l.startsWith('#')).length - 1, +text($('#ddOut')).match(/^([\d,]+) of/)[1].replace(/,/g, ''));
  assert.match(csv, /\r\n# Filters: Search: offers_gbp\r\n/);
  $('#ddQ').value = ''; $('#ddQ').dispatchEvent(new w.Event('input', {bubbles: true}));
  w.document.querySelector('#catBody [data-dsact=dictcsv]').click();
  csv = await blobText();
  assert.equal(csv.split('\r\n').filter(l => l && !l.startsWith('#')).length - 1, all);
  // API documentation: ConstraintIQ's addresses, the requests the page makes for the loaded day, an example CSV
  w.document.querySelector('#catBody [data-cattab=api]').click();
  const D = T.MODEL().D;
  assert.match(text($('#catBody')), /\/data\/index\.json/);
  assert.match(text($('#catBody')), new RegExp(`indicative/cashflows/all/offer/${D}`));
  assert.match(text($('#catBody')), /comment='#'/);
  assert.match(text($('#exCsv')), /^measure|^[a-z_]+,/);
  $('#exProd').value = 'trades'; $('#exProd').dispatchEvent(new w.Event('change', {bubbles: true}));
  const ex = text($('#exCsv'));
  assert.ok(ex.startsWith(T.exCsv(T.PRODUCTS.find(p => p.id === 'trades')).split('\n')[0]));
  assert.match(ex, /# Source: ConstraintIQ/);
  // version history and the editions built in
  w.document.querySelector('#catBody [data-cattab=versions]').click();
  assert.ok(w.document.querySelectorAll('#catBody tbody tr').length >= T.DATA_LOG.length);
  assert.match(text($('#catBody')), /Demand model versions/);
  assert.match(text($('#catBody')), /VAT/);
  // freshness: one row per dataset; a failed request shows as failed; Check now asks Elexon for today's system prices
  w.document.querySelector('#catBody [data-cattab=fresh]').click();
  assert.equal(w.document.querySelectorAll('#catBody tbody tr').length, T.DATASETS.length);
  T.dsMark('/datasets/SYSWARN?publishDateTimeFrom=x', new Error('HTTP 500 for /datasets/SYSWARN'));
  assert.equal(T.dsStatus(T.DATASETS.find(d => d.id === 'elx-warn')).k, 'bad');
  T.dsMark('/datasets/SYSWARN?publishDateTimeFrom=y');
  assert.equal(T.dsStatus(T.DATASETS.find(d => d.id === 'elx-warn')).k, 'ok');
  w.document.querySelector('#catBody [data-dsact=check]').click();
  await until(() => /Check now/.test(text($('#catBody [data-dsact=check]'))));
  assert.ok(T.getDSOK()['elx-prices'].ok);
  // the specification lists the datasets and calculations
  const spec = await T.specDoc();
  assert.match(spec, /<h2>Datasets<\/h2>/);
  assert.match(spec, /<h2>Calculations<\/h2>/);
  // a link opens the tab
  assert.deepEqual(errors, []);
});

test('data catalogue: a link with cat= opens that tab', async () => {
  const {$, text, errors} = await openPage({url: 'https://example.test/?p=data&cat=calcs'});
  assert.equal($('#pgProducts').hidden, false);
  assert.equal($('#catBody [data-cattab=calcs]').getAttribute('aria-selected'), 'true');
  assert.match(text($('#catBody')), /Calculation definitions/);
  assert.deepEqual(errors, []);
});

test('asset profiles (WP-019): one panel per station from every page, over the page, with its own link', async () => {
  const {$, w, T, text, until, errors} = await openPage({url: 'https://example.test/?p=overview'});
  const q = () => Object.fromEntries(new w.URLSearchParams(w.location.search));
  const heads = () => [...w.document.querySelectorAll('#asset .apsec h3')].map(text);
  const panel = $('#asset');
  assert.equal(panel.hidden, true);
  // from the Command Centre's top cost drivers: the page underneath stays as it was
  const view = $('#pgData').dataset.view;
  const b = $('#ccIntelBody [data-asset]');
  assert.ok(b, 'the cost drivers carry a profile button');
  const k = b.dataset.asset;
  b.focus(); b.click();
  assert.equal(panel.hidden, false);
  assert.equal(T.getAP().k, k);
  assert.equal(q().asset, k, 'the address carries the profile');
  assert.equal($('#pgData').hidden, false); assert.equal($('#pgData').dataset.view, view, 'the investigation underneath is untouched');
  await until(() => !T.getAP().busy && /Days saved/.test(text(panel)));
  assert.deepEqual(heads(), ['What it is', 'Owner', 'Activity', 'Planned and metered output', 'Revenue', 'Constraints around it', 'Data sources']);
  for (const re of [/Asset name/, /Technology/, /Lead party/, /Capacity/, /Location/, /BM units/, /dates not recorded|to now/, /Payments received are shown under activity/]) assert.match(text(panel), re);
  assert.ok(panel.querySelector('[data-ds=elx-cf]'), 'its data sources open the catalogue');
  // Escape closes it and gives focus back
  panel.querySelector('h2').closest('aside').focus();
  panel.dispatchEvent(new w.KeyboardEvent('keydown', {key: 'Escape', bubbles: true}));
  assert.equal(panel.hidden, true);
  assert.equal(w.document.activeElement, b, 'focus returns to the button that opened it');
  assert.equal(q().asset, undefined);
  // from the station table (Daily settlement)
  const r = $('#rankSec [data-asset=SEAB]');
  assert.ok(r); r.click();
  assert.match(text($('#apH')), /^Seabank/);
  const P = T.assetProfile('SEAB');
  assert.ok(P.known && P.units.length && P.L && P.reg, 'units, a site and a region');
  assert.ok(P.day && P.day.off > 0, 'paid on the loaded day');
  assert.match(text(panel), new RegExp('Gross offer payments' + fakeM(dayN(T.MODEL().D))));
  // the fake offers grow with the day of the month, so Seabank's share of its region does too
  const n = dayN(T.MODEL().D), share = Math.round(100 * n / (n + 0.83));
  assert.match(text(panel), new RegExp(`this station 0% of the turn-down and ${share}% of the turn-up`));
  panel.querySelector('[data-apclose]').click();
  assert.equal(panel.hidden, true);
  // from Where to build
  $('#side [data-pg=siting]').click();
  // Where to build's station tables (the fake day has none located outside Scotland, so drawn from a list)
  const tb = w.document.createElement('div'); tb.innerHTML = T.sitCandTable([{key: 'SEAB', label: 'Seabank', fuel: 'Gas (CCGT)', g: '_N', up: 1e6, down: 0, near: {o: 0, c: 0, a: 0, p: 0, list: []}}], 'up');
  w.document.querySelector('#sitBody').append(tb);
  const s = tb.querySelector('[data-asset=SEAB]');
  assert.ok(s); s.click();
  assert.equal($('#pgSiting').hidden, false); assert.equal(panel.hidden, false);
  T.closeAsset();
  // a station nothing is known about says so
  await T.openAsset('ZZQQ');
  assert.match(text(panel), /holds nothing on ZZQQ/);
  T.closeAsset();
  // nonsense is not opened
  await T.openAsset('<b>');
  assert.equal(panel.hidden, true);
  assert.deepEqual(errors, []);
});

test('asset profiles: a link with asset= opens the profile, and batteries show what they earned', async () => {
  const D = new Date(Date.now() - 3 * 864e5).toISOString().slice(0, 10);
  const a = await openPage({url: `https://example.test/?date=${D}&st=st%3ASEAB&asset=SEAB`});
  await a.until(() => a.T.MODEL()?.D === D && a.T.getAP().k === 'SEAB' && !a.$('#asset').hidden, 3000);
  assert.match(a.text(a.$('#apH')), /^Seabank/);
  assert.equal(new a.w.URLSearchParams(a.w.location.search).get('asset'), 'SEAB');
  // the day map's station panel links to the profile too
  await a.until(() => a.$('#mapPanel [data-asset=SEAB]'), 3000);
  assert.deepEqual(a.errors, []);
  const {$, T, text, until, errors} = await openPage({battrev: true});
  await T.loadBr('2026-12-02', '2026-12-01');
  T.showPage('battrev');
  const b = $('#brTbl [data-asset=COALB]');
  assert.ok(b, 'Battery revenue links each battery'); b.click();
  await until(() => !T.getAP().busy);
  const rev = [...$('#asset').querySelectorAll('.apsec')].find(s => /Revenue/.test(text(s.querySelector('h3'))));
  assert.match(text(rev), /Per MW a year/); assert.match(text(rev), /Response and reserve/); assert.match(text(rev), /Coverage(Complete|Partial)/);
  assert.match(text($('#asset')), /Battery storage/);
  assert.equal($('#pgBattRev').hidden, false);
  assert.deepEqual(errors, []);
});

test('universal search (WP-020): one box finds every kind of entity, once, and opens its profile or page', async () => {
  const {$, w, T, text, until, errors} = await openPage({url: 'https://example.test/?p=overview'});
  const inp = $('#qIn'), list = $('#qList');
  const type = v => { inp.value = v; inp.dispatchEvent(new w.Event('input', {bubbles: true})); };
  const key = (k, o = {}) => inp.dispatchEvent(new w.KeyboardEvent('keydown', {key: k, bubbles: true, cancelable: true, ...o}));
  const opts = () => [...list.querySelectorAll('[role=option]')];
  const heads = () => [...list.querySelectorAll('.qh')].map(text);
  // "/" focuses the box, which shows a hint before anything is typed
  w.document.body.dispatchEvent(new w.KeyboardEvent('keydown', {key: '/', bubbles: true, cancelable: true}));
  assert.equal(w.document.activeElement, inp);
  assert.equal(list.hidden, false);
  assert.equal(inp.getAttribute('aria-expanded'), 'true');
  assert.match(text(list), /Type a station name or code/);
  // a station by name, a code, a BM unit, an owner group, a lead party, a region, a council, a boundary, an insight, a report, a product, a page
  const top = v => T.qSearch(v)[0];
  assert.deepEqual([top('seabank').c, top('seabank').id], ['station', 'SEAB']);
  assert.deepEqual([top('SEAB').c, top('SEAB').id], ['station', 'SEAB']);
  assert.deepEqual([top('T_SEAB-1').c, top('T_SEAB-1').id], ['unit', 'T_SEAB-1']);
  assert.equal(top('coalburn').c, 'battery');
  assert.ok(T.qSearch('SSE').some(e => e.c === 'owner' && e.id === 'SSE'));
  assert.ok(T.qSearch('seabank power').some(e => e.c === 'lead'));
  assert.deepEqual([top('north scotland').c, top('north scotland').id], ['region', '_P']);
  assert.equal(top('highland').c, 'council');
  assert.ok(T.qSearch('B6').some(e => e.c === 'bound'));
  assert.ok(T.qSearch('batteries earned').some(e => e.c === 'insight'));
  assert.ok(T.qSearch('screening report').some(e => e.c === 'report'));
  assert.ok(T.qSearch('who got paid').some(e => e.c === 'product' && e.id === 'rank'));
  assert.ok(T.qSearch('where to build').some(e => e.c === 'page' && e.id === 'siting'));
  // no duplicates: each entity once
  for (const v of ['s', 'sea', 'north', 'battery', 'wind']) { const r = T.qSearch(v).map(e => e.c + '|' + e.id); assert.equal(new Set(r).size, r.length, v); }
  assert.equal(new Set(T.qIndex().map(e => e.c + '|' + e.id)).size, T.qIndex().length, 'the index holds each entity once');
  // suggestions as you type, grouped under clear headings, with the first selected
  type('sea');
  assert.ok(opts().length > 0);
  assert.equal(heads()[0], 'Generators');
  assert.equal(opts()[0].getAttribute('aria-selected'), 'true');
  assert.equal(inp.getAttribute('aria-activedescendant'), opts()[0].id);
  assert.match(text($('#qStat')), /results?\. Up and down to move, Enter to open\./);
  // keyboard: down, up (wrapping), Enter opens the station's profile over the page
  key('ArrowDown'); assert.equal(opts()[1].getAttribute('aria-selected'), 'true');
  key('ArrowUp'); key('ArrowUp'); assert.equal(opts().at(-1).getAttribute('aria-selected'), 'true');
  type('seabank'); key('Enter');
  assert.equal(list.hidden, true);
  assert.equal(T.getAP().k, 'SEAB');
  assert.equal($('#pgData').hidden, false);
  T.closeAsset();
  // a recent choice comes back when the box is empty
  inp.focus(); type('');
  assert.deepEqual(heads()[0], 'Recent');
  assert.match(text(list), /Seabank/);
  assert.match(w.localStorage.getItem('bmw_qrecent'), /SEAB/);
  // a region opens Where to build on that region; a council opens Your area; an owner opens the ranking filtered to it
  type('north scotland'); key('Enter');
  assert.equal($('#pgSiting').hidden, false); assert.equal(w.localStorage.getItem('bmw_scr'), '_P');
  inp.focus(); type('highland'); key('Enter');
  assert.equal($('#pgArea').hidden, false); assert.equal(T.AR.c, 'Highland');
  inp.focus(); type('RWE'); const o = opts().find(e => /Owner group/.test(text(e))); o.click();
  assert.equal($('#pgProduct').hidden, false); assert.equal(T.PF.owner, 'RWE');
  inp.focus(); type('insights'); key('Enter');
  assert.equal($('#pgInsights').hidden, false);
  // nothing found says what to try, and that substations are not held
  inp.focus(); type('zzqqxx substation');
  assert.equal(opts().length, 0);
  assert.match(text(list), /Nothing matches “zzqqxx substation”.*Substations are not in the data/);
  assert.match(text($('#qStat')), /No results/);
  // Escape closes the list, then clears the box
  key('Escape'); assert.equal(list.hidden, true);
  key('Escape'); assert.equal(inp.value, '');
  T.PF.owner = '';
  assert.deepEqual(errors, []);
});

test('central alerts (WP-021): create, edit, switch off and delete rules, check them with evidence, never twice, and email only to a confirmed address', async () => {
  const {$, w, T, text, until, errors, blobText} = await openPage({url: 'https://example.test/?p=alerts'});
  const body = () => text($('#alBody'));
  assert.equal($('#pgAlerts').hidden, false);
  assert.equal($('#side a[data-key=alerts]').getAttribute('aria-current'), 'page');
  assert.match(body(), /No alerts yet/);
  const btn = a => $(`#alBody [data-al="${a}"]`);
  const submit = f => f.dispatchEvent(new w.Event('submit', {bubbles: true, cancelable: true}));
  const set = (sel, v) => { const e = $('#alForm ' + sel); e.value = v; e.dispatchEvent(new w.Event('change', {bubbles: true})); };
  // a rule of each kind through the form
  const add = (type, f = {}) => {
    btn('new').click(); set('[data-alf=type]', type);
    for (const [k, v] of Object.entries(f)) { if (k === 'target') set('[data-alf=target]', v); else if (k === 'per') set('[data-alf=per]', v); else $(`#alForm [data-alth="${k}"]`).value = String(v); }
    submit($('#alForm'));
    assert.equal($('#alForm'), null, `${type} saved`);
  };
  add('cost', {m: 1});
  add('price', {x: 1, min: 0});
  add('station', {target: 'SEAB', min: 1});
  add('owner', {target: 'SSE', pct: 50, min: 1});
  add('planning', {target: 'Highland'});
  add('forecast', {});
  assert.equal(T.ALS.rules.length, 6);
  assert.deepEqual(JSON.parse(JSON.stringify(T.ALS.rules.map(r => r.type))), ['cost', 'price', 'station', 'owner', 'planning', 'forecast']);
  assert.match(w.localStorage.getItem('bmw_alerts'), /"type":"planning"/);
  const plan = T.ALS.rules.find(r => r.type === 'planning');
  assert.ok(Object.keys(plan.seen.p).length > 10, 'a planning rule remembers the projects it started from');
  // a station that does not exist is refused
  btn('new').click(); set('[data-alf=type]', 'station'); set('[data-alf=target]', 'NOPE'); submit($('#alForm'));
  assert.match(text($('#alFormErr')), /No station with that key/); btn('cancel').click();
  // check: the day and the period before are loaded, every rule records what it found
  const out = await T.alCheck('manual');
  const by = t => T.ALS.rules.find(r => r.type === t).chk;
  for (const t of ['cost', 'station']) assert.equal(by(t).fired, true, `${t} fired`);
  assert.equal(by('price').err, '', 'the day loaded in full for the price check (the fake stack has no prices, so nothing is flagged)');
  assert.equal(by('owner').fired, false, 'the same payments as the day before: below the change threshold');
  assert.equal(by('planning').fired, false, 'nothing new in REPD since the rule was set up');
  assert.deepEqual(JSON.parse(JSON.stringify(out.map(h => h.type).sort())), ['cost', 'forecast', 'station'], 'NESO\'s margin warning in the fake data fires the forecast rule');
  const cost = out.find(h => h.type === 'cost');
  assert.ok(cost.ev.some(([l]) => l === 'Gross offer payments'), 'the evidence uses the money terms');
  assert.match(cost.note, /Not NESO's total balancing cost/);
  assert.ok(out.find(h => h.type === 'station').rows.rows.length > 0, 'the days behind it');
  assert.equal($('#navAlerts .ndot').hidden, false, 'unread alerts mark the menu');
  assert.match(body(), /3 new alerts\./);
  assert.equal(w.document.querySelectorAll('#alBody .alh').length, 3);
  // checking again finds the same things: no new alert
  assert.equal((await T.alCheck('manual')).length, 0);
  assert.equal(by('cost').dup, 1);
  assert.equal(T.ALS.hist.length, 3);
  // a new REPD project for the planning rule's council fires it once, with the project
  const id = Object.keys(plan.seen.p)[0]; delete plan.seen.p[id];
  const p2 = await T.alCheck('manual');
  assert.equal(p2.length, 1); assert.equal(p2[0].type, 'planning');
  assert.match(p2[0].title, /1 new project/);
  assert.equal((await T.alCheck('manual')).length, 0, 'and only once');
  // edit a rule's threshold; switch one off; delete one after confirming
  $('#alRules [data-al=edit][data-alr="' + T.ALS.rules[0].id + '"]').click();
  $('#alForm [data-alth=m]').value = '9999'; submit($('#alForm'));
  assert.equal(T.ALS.rules[0].th.m, 9999); assert.equal(T.ALS.rules.length, 6);
  $('#alRules [data-al=toggle][data-alr="' + T.ALS.rules[1].id + '"]').click();
  assert.equal(T.ALS.rules[1].on, false);
  const del = T.ALS.rules[5].id;
  $('#alRules [data-al=del][data-alr="' + del + '"]').click();
  assert.equal(T.ALS.rules.length, 6, 'asks once more');
  $('#alRules [data-al=delok]').click();
  assert.equal(T.ALS.rules.length, 5);
  // email goes only to an address the user confirms as their own, as a draft
  assert.equal(w.document.querySelector('#alBody a[href^="mailto:"]'), null);
  $('#alAddr').value = 'me@example.com'; submit($('#alEmail'));
  assert.equal(T.ALS.email.ok, false); assert.match(body(), /Tick "This is my own address"/);
  $('#alAddr').value = 'me@example.com'; $('#alAddrOk').checked = true; submit($('#alEmail'));
  assert.equal(T.ALS.email.ok, true);
  const mail = w.document.querySelector('#alBody a[href^="mailto:"]');
  assert.match(mail.getAttribute('href'), /^mailto:me%40example\.com\?subject=ConstraintIQ%20alert/);
  assert.match(decodeURIComponent(mail.getAttribute('href')), /Source: ConstraintIQ/);
  // the history: read, CSV, the evidence opens its page
  btn('readall').click(); assert.equal($('#navAlerts .ndot').hidden, true);
  btn('csv').click();
  assert.match((await blobText()).split('\r\n')[0], /^checked_at,day,alert,type,target,title,summary,thresholds,period,evidence,note$/);
  w.document.querySelector('#alBody .alh:last-of-type [data-al=go]').click();
  assert.equal($('#pgAlerts').hidden, true, 'the evidence opens its page');
  // the rules survive a reload
  assert.equal(JSON.parse(w.localStorage.getItem('bmw_alerts')).rules.length, 5);
  assert.deepEqual(errors, []);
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
  // every CSV ends with the source stamp, as a comment line
  assert.match(csv.pop(), /^# Source: ConstraintIQ \(constraintiq\.uk\), from public data/);
  assert.equal(csv[0], 'group,key,owner_groups,offers_gbp,bids_gbp,net_gbp,share_of_offers,offer_mwh,avg_offer_price,x_market,system_share,stations,units');
  assert.ok(csv.some(l => /^# Filters: .*RWE/.test(l)), 'the filters are stated (WP-022)');
  csv = csv.filter(l => !l.startsWith('#'));
  assert.equal(csv.length, 3);
  assert.match(csv[1], /^Didcot B,DIDCB,RWE,500000,-10000,490000,0\.7143,/);
  $('#prodBody [data-pact=dl-detail]').click();
  csv = (await blobText()).split('\r\n').filter(l => !l.startsWith('#'));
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

test('a data product link with no product named opens the last one', async () => {
  const {$, text} = await openPage({url: 'https://example.test/?p=product', seed: w => w.localStorage.setItem('bmw_prod', 'trades')});
  assert.equal($('#pgProduct').hidden, false);
  assert.equal(text($('#prodBody h1')), 'NESO trades');
  assert.match(text($('#prodBody')), /Download full detail \(CSV, 1 row\)/);
});

/* ---------- batteries ---------- */

test('battery pipeline in the page matches data/battery-pipeline.csv, and REPD rows are filtered and placed', () => {
  const r = syncPipeline();
  assert.equal(r.changed, false, 'run npm run pipeline:sync');
  assert.deepEqual(r.problems, []);
  assert.ok(r.n > 1000);
  const row = (id, st, extra = {}) => ({'Ref ID': id, 'Technology Type': 'Battery', 'Development Status (short)': st, 'Site Name': ' Site  ' + id, 'Operator (or Applicant)': 'Op', 'Installed Capacity (MWelec)': '49.9', 'X-coordinate': '530000', 'Y-coordinate': '180000', Country: 'England', 'Storage Co-location REPD Ref ID': '', ...extra});
  const {rows, skipped} = pipelineRows([row('3', 'Operational'), row('1', 'Awaiting Construction'), row('2', 'Application Refused'), row('4', 'Under Construction', {Country: 'Northern Ireland'}), row('5', 'Appeal Lodged', {'X-coordinate': ''}), row('6', 'Application Submitted', {'Technology Type': 'Solar Photovoltaics'})]);
  assert.deepEqual(rows.map(x => [x.repd_id, x.status, x.site]), [['1', 'consented', 'Site 1'], ['3', 'operational', 'Site 3']]);
  assert.equal(skipped.noSite, 1);
  assert.ok(Math.abs(rows[0].lat - 51.505) < 0.01 && Math.abs(rows[0].lon - -0.13) < 0.02, 'British National Grid 530000, 180000 is central London');
});

test('where to build: turn-down and turn-up by region beside the storage there, sites near each station, a brief and two products', async () => {
  const {$, w, T, text, blobText, until, errors} = await openPage();
  $('#side [data-pg=siting]').click();
  assert.equal($('#pgSiting').hidden, false);
  const body = text($('#sitBody'));
  assert.match(body, /Figures for one day/);
  assert.match(body, /Storage: where the turn-down money is/);
  const X = T.siting(T.sitSource());
  assert.equal(X.src.kind, 'day');
  // each region links to battery revenue by region (marked) and to the stations data product for that region
  const rb = $('#sitRegT [data-regbr]'), g = rb.dataset.regbr;
  assert.ok($('#sitRegT [data-regst]'));
  rb.click();
  assert.equal($('#pgBattRev').hidden, false); assert.equal(T.BR.by, 'region'); assert.equal(T.BR.hl, T.GSP[g]);
  $('#side [data-pg=siting]').click();
  $(`#sitRegT [data-regst="${g}"]`).click();
  assert.equal($('#pgProduct').hidden, false); assert.equal(T.PF.region, g);
  T.PF.region = ''; $('#side [data-pg=siting]').click();
  // every project counted once, in one region and one status
  const P = T.pipeProjects(), inRows = X.rows.reduce((a, x) => a + x.o + x.c + x.a + x.p, 0), withG = P.filter(p => p.g).reduce((a, p) => a + p.mw, 0);
  assert.ok(Math.abs(inRows - withG) < 1e-6);
  assert.ok(P.filter(p => p.g).length > 0.9 * P.length, 'nearly every project gets a region');
  assert.equal(X.down, X.rows.reduce((a, x) => a + x.down, 0));
  for (const x of X.rows) if (x.o + x.c > 0) assert.ok(Math.abs(x.perMW - x.down / (x.o + x.c)) < 1e-9);
  // storage near a station is within 20 km
  const c = X.cands[0] || X.upSites[0];
  if (c) { const n = T.storageNear(c.L, P); assert.equal(n.o + n.c + n.a + n.p, P.filter(p => { const dy = (p.lat - c.L[0]) * 111.2, dx = (p.lon - c.L[1]) * 111.2 * Math.cos((p.lat + c.L[0]) / 2 * Math.PI / 180); return Math.hypot(dx, dy) <= 20; }).reduce((a, p) => a + p.mw, 0)); }
  // layers are remembered
  $('#sitBody [data-sitl=a]').click();
  assert.equal(JSON.parse(w.localStorage.getItem('bmw_sit')).a, true);
  assert.ok($('#sitBody .sitmap svg rect'));
  // the brief has no scripts
  w.__lastBlob = null;
  $('#sitBody [data-sit=report]').click();
  await until(() => /Saved/.test($('#sitMsg').textContent), 5000);
  const html = await blobText();
  // the brief runs the battery in the region with the wind turned down, without a run on the page first
  assert.match(html, /What a battery would have saved/);
  assert.match(html, /<h3>South Scotland<\/h3>/);
  assert.match(html, /^<!DOCTYPE html>/);
  assert.match(html, /Where storage and new supply would meet the constraints/);
  assert.doesNotMatch(html, /<script/i);
  // the products
  T.openProduct('siting');
  assert.equal(T.pdata().S.length, X.rows.length);
  T.openProduct('pipeline');
  assert.equal(T.pdata().D.length, T.PIPE.rows.length);
  assert.ok(T.pdata().S.every(r => r.projects > 0));
  assert.deepEqual(errors, []);
  w.close();
});

test('projects by council in the page match data/area-projects.csv, and REPD rows are filtered and given a council', () => {
  const r = syncAreas();
  assert.equal(r.changed, false, 'run npm run areas:sync');
  assert.deepEqual(r.problems, []);
  assert.ok(r.n > 5000 && r.councils > 300);
  const row = (id, tech, mw, by, E, N, extra = {}) => ({'Ref ID': id, 'Technology Type': tech, 'Development Status (short)': 'Operational', 'Site Name': 'Site ' + id, 'Installed Capacity (MWelec)': String(mw), 'Planning Authority': by, 'X-coordinate': String(E), 'Y-coordinate': String(N), Country: 'England', ...extra});
  // two square councils around two sites (tenths of a map unit, as in data/shapes.json)
  const sq = (E, N, r = 30) => { const [lat, lon] = bngToLatLon(E, N), [x, y] = proj([lon, lat]).map(v => Math.round(v * 10)); return [[x - r, y - r, x + r, y - r, x + r, y + r, x - r, y + r, x - r, y - r]]; };
  const shapes = [{name: 'Leeds', rings: sq(430000, 433000)}, {name: 'Wakefield', rings: sq(440000, 420000)}];
  const {rows, skipped} = areaRows([
    row('1', 'Solar Photovoltaics', 20, 'Leeds City Council', 430000, 433000),
    row('2', 'Wind Onshore', 50, 'The Planning Inspectorate - National Infrastructure', 431000, 434000),
    row('3', 'Wind Offshore', 900, 'Marine Management Organisation', 600000, 450000),
    row('4', 'Solar Photovoltaics', 0.5, 'Leeds', 430000, 433000),
    row('5', 'Battery', 0.5, 'Leeds', 440000, 420000),
    row('7', 'Solar Photovoltaics', 3, 'Wakefield', 446000, 420000),
    row('1', 'Battery', 9, 'Leeds', 430000, 433000),
    row('6', 'Solar Photovoltaics', 5, 'Leeds', 430000, 433000, {'Development Status (short)': 'Application Refused'})], shapes);
  // the council is the boundary the site is in (or the nearest), whoever decided it
  assert.deepEqual(rows.map(x => [x.repd_id, x.council, x.national, x.decided_by]), [['1', 'Leeds', 0, 'Leeds'], ['2', 'Leeds', 1, 'The Planning Inspectorate - National Infrastructure'], ['5', 'Wakefield', 0, 'Leeds'], ['7', 'Wakefield', 0, 'Wakefield']]);
  assert.deepEqual([skipped.offshore, skipped.small, skipped.repeated, skipped.coast], [1, 1, 1, 1]);
  // the shapes in the page match data/shapes.json
  const sh = syncShapes();
  assert.equal(sh.changed, false, 'run npm run shapes:sync');
  assert.deepEqual(sh.problems, []);
  assert.equal(sh.regions, 14);
  assert.ok(sh.councils > 340);
  assert.equal(councilName('Salford Metropolitan Borough Council'), 'Salford');
  assert.equal(councilName('County Durham'), 'County Durham');
});

test('your area: a postcode finds its council on postcodes.io, and only a postcode is sent', async () => {
  const asked = [], {$, w, T, until} = await openPage({open: u => {
    if (!u.startsWith('https://api.postcodes.io/postcodes/')) return null; asked.push(u);
    return u.endsWith('/ZZ99ZZ') ? null : {status: 200, result: {admin_district: 'Highland', codes: {admin_district: 'S12000017'}}};
  }});
  $('#side [data-pg=area]').click();
  $('#arIn').value = 'IV1 1AA'; $('#arForm').dispatchEvent(new w.Event('submit', {cancelable: true, bubbles: true}));
  await until(() => w.localStorage.getItem('bmw_area') === 'Highland', 2000);
  assert.deepEqual(asked, ['https://api.postcodes.io/postcodes/IV11AA']);
  assert.ok(Object.values(w.localStorage).every(v => !/IV1/.test(v)), 'the postcode is not kept');
  $('#arIn').value = 'ZZ9 9ZZ'; $('#arForm').dispatchEvent(new w.Event('submit', {cancelable: true, bubbles: true}));
  await until(() => asked.length === 2, 2000); await new Promise(r => setTimeout(r, 20));
  assert.match($('#arIn').validationMessage, /does not know that postcode/);
  // a council's name never goes to postcodes.io
  $('#arIn').value = 'Fife'; $('#arForm').dispatchEvent(new w.Event('submit', {cancelable: true, bubbles: true}));
  await new Promise(r => setTimeout(r, 20));
  assert.equal(asked.length, 2);
});

test('your area: a council\'s projects by technology and status, its grid region, a brief and a product', async () => {
  const {$, w, T, text, blobText, until, errors} = await openPage();
  $('#side [data-pg=area]').click();
  assert.equal($('#pgArea').hidden, false);
  assert.match(text($('#areaBody')), /Councils with the most consented and planned/);
  // every project is in exactly one council, and the totals add up
  const P = T.areaProjects(), all = T.areaTotals();
  assert.equal(P.length, T.AREA.rows.length);
  assert.ok(Math.abs(all.reduce((a, t) => a + t.o + t.c_ + t.a + t.p, 0) - P.reduce((a, p) => a + p.mw, 0)) < 1e-6);
  // batteries take their names from the Where to build pipeline
  assert.ok(P.filter(p => p.gr === 'batt').every(p => p.site));
  // choose a council by typing part of its name
  const c = all.slice().sort((a, b) => b.n - a.n)[0].c;
  $('#arIn').value = c.slice(0, 5).toLowerCase();
  $('#arForm').dispatchEvent(new w.Event('submit', {bubbles: true, cancelable: true}));
  const pick = T.AREA.A.find(a => a.toLowerCase().startsWith(c.slice(0, 5).toLowerCase()));
  assert.equal(T.AR.c, pick);
  assert.equal(w.localStorage.getItem('bmw_area'), pick);
  const X = T.area(pick), body = text($('#areaBody'));
  assert.ok(body.includes(pick + ' has '));
  assert.match(body, /of \d+ councils for capacity consented or in planning/);
  assert.match(body, /grid region/);
  assert.match(body, /Over .*NESO paid/);
  assert.equal(X.P.length, P.filter(p => p.c === pick).length);
  assert.ok(Math.abs(X.tot.o + X.tot.c + X.tot.a + X.tot.p - X.P.reduce((a, p) => a + p.mw, 0)) < 1e-6);
  assert.ok($('#arMap svg circle'), 'the map draws the projects');
  // every council is shaded and the chosen one outlined; the legend says by what
  assert.ok(w.document.querySelectorAll('#arMap path[data-ar]').length > 340);
  assert.match(text($('#areaBody .mlegend')), /Consented and in planning, by council/);
  w.document.querySelector('#areaBody [data-arm=built]').click();
  assert.equal(w.localStorage.getItem('bmw_arm'), 'built');
  assert.match(text($('#areaBody .mlegend')), /Operating and under construction, by council/);
  // clicking another council on the map opens it
  const other = w.document.querySelector(`#arMap path[data-ar]:not([data-ar="${pick}"])`).dataset.ar;
  w.document.querySelector(`#arMap path[data-ar="${other}"]`).dispatchEvent(new w.MouseEvent('click', {bubbles: true}));
  assert.equal(T.AR.c, other);
  w.document.querySelector(`#arMap path[data-ar="${pick}"]`).dispatchEvent(new w.MouseEvent('click', {bubbles: true}));
  assert.equal(T.AR.c, pick);
  // a point is in the grid region whose shape it is in
  assert.equal(T.regionShapeAt(51.507, -0.128), '_C');
  assert.equal(T.regionShapeAt(57.48, -4.22), '_P');
  assert.equal(T.regionShapeAt(56.5, 2.5), null);
  assert.equal($('#areaBody .arproj tbody').children.length, X.P.length);
  // the brief has no scripts
  w.__lastBlob = null;
  $('#areaBody [data-ar-act=report]').click();
  const html = await blobText();
  assert.match(html, /^<!DOCTYPE html>/);
  assert.ok(html.includes(': renewables, storage and the grid'));
  assert.match(html, /<svg/);
  assert.doesNotMatch(html, /<script/i);
  // the product
  T.openProduct('area');
  assert.equal(T.pdata().D.length, X.P.length);
  assert.ok(Math.abs(T.pdata().S.reduce((a, r) => a + r.mw, 0) - X.P.reduce((a, p) => a + p.mw, 0)) < 1e-6);
  assert.deepEqual(errors, []);
  w.close();
});

test('your area: the map explorer: filters, councils and grid regions, profiles, full screen and links', async () => {
  const {$, w, T, text, errors} = await openPage();
  $('#side [data-pg=area]').click();
  const all = s => [...w.document.querySelectorAll(s)], P = T.arProjects(), sum = L => L.reduce((a, p) => a + p.mw, 0), near = (a, b) => assert.ok(Math.abs(a - b) < 1e-6, `${a} ${b}`);
  const map = $('#arMap');
  // the first view is the pipeline, as before; every project has a grid region, so the regions add up to GB
  assert.equal($('#areaBody [data-arm=pipe]').getAttribute('aria-pressed'), 'true');
  assert.ok(P.every(p => T.AREA && /^_[A-P]$/.test(p.r)));
  near(T.arRegTotals().reduce((a, t) => a + t.o + t.c_ + t.a + t.p, 0), sum(P));
  // technology, stage and size narrow the same set the areas, the count and the profile are drawn from
  $('#arX [data-arg=solar]').click(); $('#arX [data-arg=wind]').click(); $('#arX [data-ars=a]').click();
  $('#arX [data-arsel=mw]').value = '20'; $('#arX [data-arsel=mw]').dispatchEvent(new w.Event('change', {bubbles: true}));
  const want = P.filter(p => ['solar', 'wind'].includes(p.gr) && p.s === 'p' && p.mw >= 20), F = T.arFiltered();
  assert.equal(F.P.length, want.length); near(F.all.mw, sum(want)); near(Object.values(F.V).reduce((a, v) => a + v, 0), sum(want));
  assert.ok(text($('#arCount')).startsWith(want.length.toLocaleString('en-GB') + ' of '));
  assert.equal(T.arfWords(), 'Solar and onshore wind in planning, 20 MW or more');
  assert.match(text($('#arX .mlegend')), /^Solar and onshore wind in planning, 20 MW or more, by council/);
  assert.equal($('#areaBody [data-arm=pipe]').getAttribute('aria-pressed'), 'false');
  // number of projects, and the largest technology
  const by = v => { $('#arX [data-arsel=by]').value = v; $('#arX [data-arsel=by]').dispatchEvent(new w.Event('change', {bubbles: true})); };
  by('n'); assert.equal(Object.values(T.arFiltered().V).reduce((a, v) => a + v, 0), want.length);
  by('tech'); assert.match(text($('#arX .mlegend')), /largest technology by MW\s*Solar\s*Onshore wind\s*None/);
  by('mw');
  // grid regions: 14 areas, each with its own profile that follows the filters
  $('#arX [data-arlv=r]').click();
  assert.equal(all('#arMap path[data-ar]').length, 14);
  $('#arMap path[data-ar=_P]').dispatchEvent(new w.MouseEvent('click', {bubbles: true}));
  assert.equal(T.AR.r, '_P'); assert.equal(T.AR.c, '');
  assert.equal($('#arMap'), map, 'choosing an area keeps the map');
  assert.match(text($('#arSide')), /^Grid region\s*North Scotland/);
  assert.ok(text($('#arSide')).includes(`${want.filter(p => p.r === '_P').length} of ${P.filter(p => p.r === '_P').length} projects`));
  assert.match(text($('#arSide')), /of 14 grid regions/); assert.match(text($('#arSide')), /What NESO paid here/);
  assert.equal(w.localStorage.getItem('bmw_area'), '_P');
  // a council in it opens the council's profile and the full one below
  $('#arSide [data-ar]').click();
  assert.ok(T.AREA.A.includes(T.AR.c)); assert.equal(T.AR.f.lv, 'c');
  assert.ok(text($('#arSide')).replace(/^Council\s*/, '').startsWith(T.AR.c)); assert.ok(text($('#arBelow')).includes(T.AR.c + ' has '));
  // a project in the list is marked on the map
  $('#arSide [data-arp]').click(); assert.ok(T.AR.hi); assert.equal($('#arSide [data-arp][aria-pressed=true]').dataset.arp, String(T.AR.hi));
  // clear, close, zoom and reset
  $('#arX [data-arx=clear]').click(); assert.equal(T.arFiltered().P.length, P.length);
  $('#arSide [data-arx=close]').click(); assert.equal(T.AR.c + T.AR.r, ''); assert.equal(T.AR.map.z, 1);
  map.dispatchEvent(new w.KeyboardEvent('keydown', {key: '+', bubbles: true})); assert.ok(T.AR.map.z > 1);
  $('#arMap [data-z=reset]').click(); assert.equal(T.AR.map.z, 1);
  // full screen keeps the filters and the map, and leaving the page leaves it
  $('#arMap [data-z=max]').click(); assert.ok($('#arX').classList.contains('max')); assert.ok(w.document.body.classList.contains('mapmax'));
  w.document.dispatchEvent(new w.KeyboardEvent('keydown', {key: 'Escape', bubbles: true, cancelable: true})); assert.ok(!$('#arX').classList.contains('max'));
  $('#arMap [data-z=max]').click(); $('#side [data-pg=home]').click(); assert.ok(!w.document.body.classList.contains('mapmax'));
  $('#side [data-pg=area]').click();
  $('#arMap [data-z=wide]').click(); assert.ok($('#arX').classList.contains('wide')); assert.equal(w.localStorage.getItem('bmw_arwide'), '1');
  // the search knows the regions
  $('#arIn').value = 'south wales'; $('#arForm').dispatchEvent(new w.Event('submit', {bubbles: true, cancelable: true}));
  assert.equal(T.GSP[T.AR.r], 'South Wales');
  // filters that match nothing say so
  T.AR.f.g = ['other']; T.AR.f.s = ['c']; T.AR.f.mw = 100; T.arOpen('');
  assert.match(text($('#arSide')), /No projects match these filters/);
  assert.doesNotMatch(text($('#areaBody')), /NaN|undefined|Infinity/);
  assert.deepEqual(errors, []);
  w.close();
  // a link carries the area and the filters
  const b = await openPage({url: 'https://example.test/?p=area&area=_N&stage=oc&gen=batt.wind&min=50&by=n'});
  assert.equal(b.T.AR.r, '_N'); assert.equal(b.T.AR.f.lv, 'r');
  assert.equal(b.T.arfWords(), 'Onshore wind and batteries operating and under construction, 50 MW or more');
  const u = Object.fromEntries(new b.w.URLSearchParams(b.w.location.search));
  assert.equal(u.area, '_N'); assert.equal(u.stage, 'oc'); assert.equal(u.gen, 'wind.batt'); assert.equal(u.min, '50'); assert.equal(u.by, 'n');
  b.w.close();
});

test('your area: the local profile, turn-down and turn-up history from saved days, and saved areas with what changed', async () => {
  const {$, w, T, text, blobText, until, errors} = await openPage();
  $('#side [data-pg=area]').click();
  assert.match(text($('#arSaved')), /never your postcode/);
  const all = T.areaTotals().slice().sort((a, b) => b.n - a.n);
  // a council with a BM station within reach, so the history has something to add up
  const c = all.map(t => t.c).find(c => T.area(c).st.length) || all[0].c;
  $('#arIn').value = c; $('#arForm').dispatchEvent(new w.Event('submit', {bubbles: true, cancelable: true}));
  assert.equal(T.AR.c, c);
  const X = T.area(c), body = text($('#areaBody'));
  for (const h of ['Local authority', 'How it compares', 'Generation nearby', 'Battery storage', 'Planning: consented and in planning', 'Turn-down and turn-up history', 'Your saved areas'])
    assert.ok(body.includes(h), h);
  // the comparison: its region's councils and GB, ranks in range, medians real numbers
  const K = X.cmp, R = T.arRegionOf();
  assert.ok(K.g && T.GSP[K.g], 'a main grid region');
  assert.equal(K.np, T.areaTotals().filter(t => R[t.c] === K.g).length);
  assert.equal(K.ng, T.areaTotals().length);
  for (const r of K.rows) { assert.ok(r.rr >= 1 && r.rr <= K.np, r.l); assert.ok(r.gr >= 1 && r.gr <= K.ng, r.l); assert.ok(isFinite(r.gm) && isFinite(r.rm), r.l); }
  assert.equal(K.rows.find(r => r.k === 'pipe').v, X.tot.a + X.tot.p);
  // planning lists exactly what is consented or in planning
  const nPlan = X.P.filter(p => p.s === 'a' || p.s === 'p').length;
  if (nPlan) assert.equal($('#arPlan tbody').children.length, nPlan);
  // every station listed is inside the council or within 10 km of one of its projects
  for (const s of X.st) assert.ok(s.inside || s.km <= 10, s.key);
  // the history reads the days saved here, by month, without fetching
  assert.match(text($('#arHist')), /No days are saved|days? saved/);
  const k = X.st[0].key, day = (d, off, bid) => ({D: d, off, bid, trd: 0, trdOk: true, st: {[k]: [off, bid, 0]}, leads: ['X']});
  await T.dayCache.put('2026-10-30', day('2026-10-30', 1000, 500));
  await T.dayCache.put('2026-11-02', day('2026-11-02', 2000, -300));
  await T.dayCache.put('2026-11-03', day('2026-11-03', 0, 700));
  const H = await T.arHist(T.area(c));
  assert.equal(H.days, 3);
  assert.deepEqual(H.months.map(m => m.m).join(), '2026-10,2026-11');
  const nov = H.months[1];
  assert.equal(nov.n, 2); assert.equal(nov.nd, 700, 'only positive bids count as turn-down'); assert.equal(nov.nu, 2000);
  $('#areaBody [data-arm=built]').click();
  await until(() => /3 days saved/.test(text($('#arHist'))), 2000);
  assert.match(text($('#arHist')), /Oct 2026.*Nov 2026/);
  // save it: only the council and its projects' status are kept
  $('#areaBody [data-ar-act=save]').click();
  assert.equal(T.getARS().length, 1);
  const kept = JSON.parse(w.localStorage.getItem('bmw_arsave'));
  assert.equal(kept[0].c, c);
  assert.deepEqual(Object.keys(kept[0]).sort().join(), 'c,ed,p,saved,seen');
  assert.equal(Object.keys(kept[0].p).length, X.P.length);
  assert.match(text($('#areaBody .arhd')), /Saved/);
  assert.equal(T.arDiff(T.getARS()[0]).n, 0);
  assert.ok(w.document.querySelector('#side [data-key=area] .ndot').hidden);
  // pretend the register changed since: one project moved status, one is new, one has gone
  const S = T.getARS()[0], ids = Object.keys(S.p);
  S.p[ids[0]] = S.p[ids[0]] === 'p' ? 'a' : 'p'; delete S.p[ids[1]]; S.p['999999999'] = 'p';
  const D = T.arDiff(S);
  assert.equal(D.n, 3); assert.equal(D.chg.length, 1); assert.equal(D.add.length, 1); assert.equal(D.gone.length, 1);
  $('#areaBody [data-arm=pipe]').click();
  assert.match(text($('#arSaved')), /3 changes since .*1 new, 1 moved status, 1 no longer listed/);
  assert.equal(w.document.querySelector('#side [data-key=area] .ndot').hidden, false, 'the menu marks a changed saved area');
  $('#arSaved [data-arseen="0"]').click();
  assert.equal(T.arDiff(T.getARS()[0]).n, 0);
  assert.ok(w.document.querySelector('#side [data-key=area] .ndot').hidden);
  // a second area, then compare side by side
  const c2 = all.find(t => t.c !== c).c;
  assert.equal(T.arSaveArea(c2), true);
  assert.equal(T.arSaveArea(c2), false, 'saved once');
  $('#areaBody [data-arm=built]').click();
  assert.equal($('#arCmpT thead tr').children.length, 3);
  w.__lastBlob = null; $('#arSaved [data-ar-act=cmpcsv]').click();
  const csv = await blobText();
  assert.ok(csv.startsWith(`measure,${c},${c2}`) || csv.startsWith(`measure,"${c}"`), csv.slice(0, 60));
  assert.match(csv, /Main grid region/);
  w.__lastBlob = null; $('#arSaved [data-ar-act=cmprep]').click();
  const rep = await blobText();
  assert.match(rep, /^<!DOCTYPE html>/); assert.match(rep, /Saved areas compared/); assert.doesNotMatch(rep, /<script/i);
  assert.deepEqual(Object.entries(T.repAudit(rep)).filter(([, v]) => !v).map(([k]) => k), [], 'every standard part (WP-022)');
  // the brief carries the local profile
  w.__lastBlob = null; $('#areaBody [data-ar-act=report]').click();
  const brief = await blobText();
  for (const h of ['Local authority and grid region', 'How it compares', 'Generation nearby', 'Battery storage', 'Planning: consented and in planning', 'Turn-down and turn-up history']) assert.ok(brief.includes(h), h);
  assert.doesNotMatch(brief, /<script/i);
  // remove
  $('#arSaved [data-ardel="1"]').click();
  assert.equal(T.getARS().length, 1);
  assert.equal(JSON.parse(w.localStorage.getItem('bmw_arsave')).length, 1);
  assert.doesNotMatch(text($('#areaBody')), /NaN|undefined|Infinity/);
  assert.deepEqual(errors, []);
  w.close();
});

test('where to build: screen a region, with its ranks, the queue, what batteries earn and how far to trust it', async () => {
  const {$, w, T, text, errors} = await openPage({seed: w => Object.defineProperty(w.navigator, 'clipboard', {configurable: true, value: {writeText: async t => { w.__copied = t; }}})});
  $('#side [data-pg=siting]').click();
  const sel = $('#scrSel');
  assert.ok(sel, 'a region select');
  const X = T.siting(T.sitSource()), top = [...X.rows].filter(r => T.GSP[r.g]).sort((a, b) => b.down - a.down)[0];
  assert.equal((X.rows.find(r => r.g === sel.value) || {down: 0}).down, top.down, 'opens on the region paid most to turn down');
  assert.equal(sel.options.length, 14, 'all 14 regions');
  const out = () => text($('#scrOut'));
  if (top.down > 0) assert.match(out(), /Paid to turn down.*1st of 14 regions/);
  assert.match(out(), /Batteries in the connection queue, (North Scotland|South Scotland|England and Wales)/);
  assert.match(out(), /dated 2031 to 2035/);
  assert.match(out(), /Not added up yet/);
  assert.match(out(), /One day is a weak basis/);
  assert.match(out(), /A screen, not a forecast/);
  assert.doesNotMatch(out(), /NaN|undefined|Infinity/);
  // another region, remembered
  assert.ok(sel.options.length >= 2, `regions to choose from: ${sel.options.length}`);
  const other = [...sel.options].find(o => o.value !== sel.value);
  sel.value = other.value; sel.dispatchEvent(new w.Event('change', {bubbles: true}));
  assert.equal(w.localStorage.getItem('bmw_scr'), other.value);
  assert.match(out(), /England and Wales|Scotland/);
  assert.doesNotMatch(out(), /NaN|undefined|Infinity/);
  $('#scrOut [data-scr=copy]').click();
  await new Promise(r => setTimeout(r, 0));
  assert.match(w.__copied, new RegExp('^' + T.GSP[other.value] + ': a screen from '));
  assert.match(w.__copied, /Source: ConstraintIQ/);
  assert.deepEqual(errors, []);
});

test('where to build: a site assessment in eleven parts for a region or a place, saved side by side, and a screening report', async () => {
  const asked = [], {$, w, T, text, blobText, until, errors} = await openPage({open: u => {
    if (!u.startsWith('https://api.postcodes.io/postcodes/')) return null; asked.push(u);
    return u.endsWith('/ZZ99ZZ') ? null : {status: 200, result: {postcode: 'G1 1AA', latitude: 55.861, longitude: -4.25, admin_district: 'Glasgow City', codes: {admin_district: 'S12000049'}}};
  }});
  $('#side [data-pg=siting]').click();
  const out = () => text($('#scrOut'));
  // all eleven parts, each with completeness and confidence, and no combined score
  for (const [i, h] of T.siteAssess(T.SITX || T.siting(T.sitSource()), $('#scrSel').value, null) ? ['Money paid to turn down and up', 'Relevant network boundaries', 'Existing battery capacity', 'Generation in the region and nearby', 'Connection queue', 'Planning applications', 'Network developments', 'Room on the local network', 'Regional revenue benchmarks', 'Data completeness', 'Data confidence'].entries() : [])
    assert.ok(out().includes(`${i + 1}. ${h}`), `part ${i + 1}: ${h}`);
  assert.equal($('#scrOut table.asmq tbody').children.length, 9);
  assert.match(out(), /There is no combined score/);
  assert.match(out(), /Network developments.*Not in the data here/s);
  assert.match(out(), /One day of indicative settlement/);
  assert.doesNotMatch(out(), /NaN|undefined|Infinity/);
  // the same data gives the same assessment
  const X = T.siting(T.sitSource()), g = $('#scrSel').value;
  assert.equal(JSON.stringify(T.asmFactors(T.siteAssess(X, g, null))), JSON.stringify(T.asmFactors(T.siteAssess(X, g, null))));
  // a region's centre sits in the region; boundaries are measured from it
  for (const r of ['_P', '_N', '_C']) assert.equal(T.regionShapeAt(...T.regCentre(r)), r);
  const nb = T.bndNear(T.regCentre('_N'));
  assert.equal(nb.length, T.BOUNDS.length); assert.ok(nb[0].km <= nb[1].km);
  // places: coordinates, a station code, a REPD id, a postcode; outside GB and unknown are refused
  assert.equal((await T.scrPlace('55.86, -4.25')).lat, 55.86);
  assert.equal((await T.scrPlace('48.0, -4.25')).out, true);
  const k = Object.keys(T.LOC)[0];
  assert.equal((await T.scrPlace(k.toLowerCase())).lat, T.LOC[k][0]);
  const repd = T.PIPE.rows[0];
  assert.equal((await T.scrPlace(String(repd[0]))).lon, repd[6]);
  assert.equal(await T.scrPlace('nothing like this'), null);
  $('#scrIn').value = 'G1 1AA'; $('#scrForm').dispatchEvent(new w.Event('submit', {cancelable: true, bubbles: true}));
  await until(() => T.getSCRP()?.label === 'Postcode sector G1 1', 2000);
  assert.deepEqual(asked, ['https://api.postcodes.io/postcodes/G11AA'], 'only the postcode is sent');
  assert.equal($('#scrSel').value, T.regionShapeAt(55.861, -4.25));
  assert.match(out(), /The assessment, part by part: Postcode sector G1 1/);
  // the postcode itself is never kept: only its sector, at about 1 km
  const kept = w.localStorage.getItem('bmw_scrp');
  assert.doesNotMatch(kept, /1AA/);
  assert.deepEqual([JSON.parse(kept).lat, JSON.parse(kept).lon], [55.86, -4.25]);
  assert.match(out(), /Within 20 km/);
  assert.match(text($('#scrPlaceNow')), /Assessing Postcode sector G1 1/);
  assert.doesNotMatch(out(), /NaN|undefined|Infinity/);
  // save it, then the whole of another region, and compare
  $('#scrOut [data-scr=save]').click();
  const sel = $('#scrSel'), other = [...sel.options].find(o => o.value !== sel.value);
  sel.value = other.value; sel.dispatchEvent(new w.Event('change', {bubbles: true}));
  assert.equal(T.getSCRP(), null, 'a place in another region is let go');
  $('#scrOut [data-scr=save]').click();
  assert.equal(T.getSCRC().length, 2);
  assert.equal($('#scrCmpT thead tr').children.length, 3);
  assert.match(text($('#scrCmpT')), /Postcode sector G1 1/);
  assert.doesNotMatch(w.localStorage.getItem('bmw_scrcmp'), /1AA/);
  assert.equal(JSON.parse(w.localStorage.getItem('bmw_scrcmp')).length, 2);
  // the same one saved again replaces itself
  $('#scrOut [data-scr=save]').click();
  assert.equal(T.getSCRC().length, 2);
  w.__lastBlob = null; $('#scrCmp [data-scr=cmpcsv]').click();
  assert.match(await blobText(), /^factor,"Postcode sector G1 1, /);
  w.document.querySelector('#scrCmp [data-scrdel="0"]').click();
  assert.equal(T.getSCRC().length, 1);
  // the screening report: every section, no scripts
  w.__lastBlob = null; $('#scrOut [data-scr=report]').click();
  await until(() => w.__lastBlob, 20000);   // battery revenue is added up for it first
  const html = await blobText();
  assert.match(html, /^<!DOCTYPE html>/);
  for (const h of ['Location', 'Geographic coverage', 'Existing assets', 'Money paid to turn down and up', 'Regional market information', 'Relevant development pipeline', 'Known data gaps', 'Supporting references', 'Calculation methodology'])
    assert.ok(html.includes(`<h2>${h}</h2>`), h);
  assert.match(html, /not a forecast of returns/);
  assert.doesNotMatch(html, /<script/i);
  assert.doesNotMatch(html, /NaN|undefined|Infinity/);
  assert.deepEqual(errors, []);
});

test('where to build: every battery project counts in the grid region its site is in', async () => {
  const {T, errors} = await openPage(), P = T.pipeProjects();
  assert.ok(P.length > 2000);
  for (const p of P) { const g = T.regionShapeAt(p.lat, p.lon); assert.ok(p.g && (!g || p.g === g), `${p.site}: ${p.g}, ${g}`); }
  // the two that were furthest out: Devilla in Fife and the battery at Carrington
  assert.equal(P.find(p => p.site.startsWith('Devilla')).g, '_N'); assert.equal(P.find(p => p.site.startsWith('Carrington Power Station')).g, '_G');
  // Your area's list and this one give the same battery MW for a region
  const sum = L => Math.round(L.filter(p => p.g === '_P' && (p.s === 'a' || p.s === 'p')).reduce((a, p) => a + p.mw, 0));
  assert.equal(sum(P), sum(T.areaProjects().filter(p => p.gr === 'batt').map(p => ({...p, g: T.regionAt(p.lat, p.lon)}))));
  assert.deepEqual(errors, []);
});

test('example site report: a real report for one place, opened from Where to build and Pro, with a demo by email', async () => {
  const S = await import('../scripts/snapshot-daily.mjs'), {examplePage, plainHref} = await import('../scripts/plain-daily.mjs');
  const light = D => ({D, off: 3e6, bid: 2e6, trd: 0, st: [{k: 'SEAB', l: 'Seabank Power Limited', off: 3e6, bid: 0}, {k: 'MOWEO', l: 'Moray', off: 0, bid: 2e6}]});
  const O = S.ownersFile(['2026-12-01', '2026-12-02', '2026-12-03'].map(light), '2026-12-04T07:45Z'), open = u => u.endsWith('/data/owners.json') ? O : undefined;
  const {$, T, w, text, until, errors} = await openPage({url: 'https://constraintiq.uk/', saved: true, open, battrev: true});
  assert.equal(T.exampleReport(), null, 'never from one day, or without battery revenue');
  $('#oFrom').value = '2026-10-01'; $('#side a[data-key=siting]').click();
  await until(() => T.getOWN() && $('#sitEx'));
  const a = $('#sitEx a'); assert.equal(a.getAttribute('href'), '/example-site-report'); assert.equal(plainHref('/example-site-report'), '/example-site-report');
  assert.equal(T.regionAt(T.EXREP.lat, T.EXREP.lon), '_P', 'the worked example\'s region');
  const mail = [...w.document.querySelectorAll('#sitScr ~ * a[href^="mailto:"], #sitBody a[href^="mailto:"]')].map(x => x.getAttribute('href'));
  assert.ok(mail.some(m => m.startsWith('mailto:enquiries@constraintiq.uk?subject=ConstraintIQ%3A%20ask%20for%20a%20demo')));
  $('#side a[data-key=pro]').click(); await until(() => $('#proBody .hmcta'));
  assert.deepEqual([...$('#proBody .hmcta').querySelectorAll('a')].map(text), ['Register interest by email', 'Ask for a demo']);
  assert.ok($('#proBody a[href="/example-site-report"]')); assert.equal($('#proBody form'), null);
  // the search finds it
  assert.ok(T.qSearch('example site report').some(g => JSON.stringify(g).includes('Example site report')));
  // with the period and battery revenue there, the report is made: dated, marked an example, no scripts, every standard part
  await T.loadBr('2026-12-02', '2026-12-01');
  if (!T.regScreen(T.siting(T.sitSource()), '_P').rev) Object.assign(T.EXREP, {lat: 55.6, lon: -3.8});   // the test's batteries are in South Scotland
  const R = T.exampleReport();
  if (R) {
    for (const [k, ok] of Object.entries(T.repAudit(R))) assert.ok(ok, k);
    assert.match(R, /This is an example, not a recommendation/); assert.match(R, /The black ring is the place/); assert.match(R, /1 Oct 2026 to .*3 Dec 2026/);
    assert.doesNotMatch(R, /<script|NaN|undefined|Infinity|localhost/);
    const x = examplePage(R, 'A & <b>'); assert.match(x, /<title>Example battery site report: A &amp; &lt;b&gt; \| ConstraintIQ<\/title>/); assert.match(x, /rel="canonical" href="https:\/\/constraintiq\.uk\/example-site-report"/);
  } else assert.fail('the example report was not made');
  assert.deepEqual(errors, []);
});

test('site report: a one-page summary first, the status of each figure, the edition, and a link that opens the same place and dates', async () => {
  const S = await import('../scripts/snapshot-daily.mjs');
  const light = D => ({D, off: 3e6, bid: 2e6, trd: 0, st: [{k: 'SEAB', l: 'Seabank Power Limited', off: 3e6, bid: 0}, {k: 'MOWEO', l: 'Moray', off: 0, bid: 2e6}]}), days = ['2026-10-01', '2026-10-02', '2026-10-03', '2026-10-04'].map(light);
  const now = S.ownersFile(days, '2026-10-05T07:45Z'), by = S.ownersByDay(days, '2026-10-05T07:45Z'), asked = [];
  const open = u => { const m = u.match(/\/data\/owners(?:\/(\d{4}-\d\d-\d\d))?\.json$/); if (!m) return undefined; asked.push(m[1] || 'now'); return m[1] ? by[m[1]] || {v: 0} : now; };
  const {$, w, T, text, blobText, until, errors} = await openPage({url: 'https://constraintiq.uk/', saved: true, open, battrev: true});
  $('#oFrom').value = '2026-10-01'; $('#side a[data-key=siting]').click(); await until(() => T.getOWN() && $('#sitScr'));
  $('#scrForm input').value = '55.6, -3.8'; $('#scrForm').dispatchEvent(new w.Event('submit', {bubbles: true, cancelable: true}));
  await until(() => T.getSCRP());
  // the address carries the place and dates, and so does the report
  const q = new URL(w.location.href).searchParams; assert.deepEqual(['p', 'region', 'place'].map(k => q.get(k)), ['siting', '_N', '55.6,-3.8']);
  w.__lastBlob = null; $('#scrOut [data-scr=report]:not([data-fmt])').click(); await until(() => w.__lastBlob, 20000);
  const html = await blobText(), doc = new w.DOMParser().parseFromString(html, 'text/html');
  assert.deepEqual(jMissing(T, html), []); assert.doesNotMatch(html, /<script|<!--facts|NaN|undefined|Infinity/);
  const sum = doc.querySelector('.sum'), heads = [...doc.querySelectorAll('h2,.cq-meta')].map(x => x.matches('h2') ? text(x) : 'facts');
  assert.equal(heads[0], 'Summary'); assert.equal(heads[1], 'facts', 'the facts box follows the summary');
  for (const h of ['What stands out', 'What to weigh against it', 'What this report can’t tell you']) assert.ok([...sum.querySelectorAll('h3')].some(x => text(x).replace("'", '’') === h), h);
  // money for the region says it is the region's, beside the total for Great Britain, and what is built is apart from what is only planned
  assert.match(text(sum), /Paid to turn down, South Scotland/); assert.match(text(sum), /NESO paid £8\.00m to turn plant down in South Scotland, 100% of the £8\.00m it paid across Great Britain/);
  assert.match(text(sum), /Storage operating or being built/); assert.match(text(sum), /Storage consented, not being built yet/); assert.match(text(sum), /INDICATIVE/); assert.match(text(sum), /ACTUAL/);
  assert.doesNotMatch(text(sum), /because|caused by|will earn/);
  assert.match(text(doc.querySelector('.cq-meta')), /1 Oct 2026 to .*4 Oct 2026.*Method as of .*\d+ \w+ \d{4}/);
  const link = [...doc.querySelectorAll('.cq-meta a')].at(-1).getAttribute('href');
  assert.equal(link, 'https://constraintiq.uk/?p=siting&region=_N&place=55.6,-3.8&from=2026-10-01&to=2026-10-04');
  assert.deepEqual(errors, []);
  // the link opens there; with an earlier last day it opens on the winter as it stood then, and says so
  const o = await openPage({url: link.replace('to=2026-10-04', 'to=2026-10-02'), saved: true, open, battrev: true}); o.$('#oFrom').value = '2026-10-01';
  await o.until(() => o.T.getOWN() && o.T.getSCRP() && o.$('#sitDates'));
  assert.equal(o.T.getOWN().b, '2026-10-02'); assert.ok(asked.includes('2026-10-02')); assert.equal(o.$('#scrSel').value, '_N');
  assert.match(o.text(o.$('#sitDates')), /These are the dates in the link you opened: .*1 Oct 2026 to .*2 Oct 2026/); assert.equal(o.w.document.querySelectorAll('#sitDates').length, 1);
  assert.equal(new URL(o.w.location.href).searchParams.get('to'), '2026-10-02');
  o.$('[data-sitd=latest]').click(); await o.until(() => o.T.getOWN()?.b === '2026-10-04'); assert.equal(o.$('#sitDates'), null); assert.deepEqual(o.errors, []);
  // dates nothing is saved for: the latest figures, saying so; a postcode in a link is ignored
  const x = await openPage({url: 'https://constraintiq.uk/?p=siting&region=_L&place=AB55%205XX&from=2026-08-01&to=2026-08-20', saved: true, open}); x.$('#oFrom').value = '2026-10-01';
  await x.until(() => x.T.getOWN() && x.$('#sitDates')); assert.match(x.text(x.$('#sitDates')), /The link you opened is for .*1 Aug 2026 to .*20 Aug 2026\. The figures here are for .*1 Oct 2026 to .*4 Oct 2026 instead\. ?Add up the link's dates/);
  assert.equal(x.T.getSCRP(), null); assert.equal(x.$('#scrSel').value, '_L'); assert.deepEqual(x.errors, []);
});

test('findings: better or worse only where no single day decides it', async () => {
  const {T} = await openPage(), avg = L => L.reduce((a, d) => a + d.v, 0) / L.length, m = {f: avg}, L = (v, n = 30, x) => Array.from({length: n}, (_, i) => ({v: i || x == null ? v : x})), say = (now, was, ms = [m]) => T.evDir(ms, now, was);
  assert.equal(say(L(80), L(100)), 'better'); assert.equal(say(L(120), L(100)), 'worse'); assert.equal(say(L(120), L(100), [{f: avg, up: true}]), 'better', 'more can be the good way');
  assert.equal(say(L(95), L(100)), 'same'); assert.equal(say(L(109), L(100)), 'same');
  // one dear day, in either period
  assert.equal(say(L(100, 30, 2000), L(100)), 'one'); assert.equal(say(L(100), L(100, 30, 2000)), 'one'); assert.equal(say(L(150, 30, 2000), L(100)), 'worse', 'worse without it as well');
  // two measures that disagree, one that hardly moves, and too few days of something rare
  const k = {f: K => K.reduce((a, d) => a + (d.w || 0), 0) / K.length}, two = (v, z) => Array.from({length: 30}, () => ({v, w: z}));
  assert.equal(say(two(80, 5), two(100, 4), [m, k]), 'mixed'); assert.equal(say(two(80, 4), two(100, 4), [m, k]), 'better');
  const rare = n => Array.from({length: 30}, (_, i) => ({v: i < n ? 1 : 0})), h = {f: avg, n: K => K.filter(d => d.v).length};
  assert.equal(say(rare(3), rare(1), [h]), 'few'); assert.equal(say(rare(9), rare(3), [h]), 'worse');
  assert.equal(say(L(NaN), L(1)), 'few'); assert.equal(say(L(0), L(0)), 'same'); assert.equal(say(L(5), L(0)), 'worse');
});

test('where to build: the site report always has battery revenue, and saved places show what has changed', async () => {
  const {$, w, T, text, blobText, until, errors} = await openPage({battrev: true});
  $('#side [data-pg=siting]').click();
  const pick = g => { $('#scrSel').value = g; $('#scrSel').dispatchEvent(new w.Event('change', {bubbles: true})); };
  const withRev = '_N', key = Object.keys(T.LOC)[0];
  pick(withRev);
  $('#scrOut [data-scr=save]').click();
  assert.match(text($('#scrCmpT')), /Nothing has changed since/);
  const before = T.getSCRC()[0].f.find(r => r[0].startsWith('Battery revenue'))[1];
  assert.equal(before, 'Not added up');
  // nothing added up yet: the report adds it up first, and says so while it waits
  w.__lastBlob = null; $('#scrOut [data-scr=report]:not([data-fmt])').click();
  assert.match(text($('#scrMsg')), /battery revenue/i);
  await until(() => w.__lastBlob, 20000);
  const html = await blobText();
  assert.doesNotMatch(html, /[Nn]ot added up|did not load when this report/);
  assert.match(html, /per MW a year/);
  assert.ok(T.BR.X, 'and Battery revenue has it too');
  assert.equal(text($('#scrMsg')), '');
  // the saved place says what is different now, beside what was saved, and only that
  const T1 = $('#scrCmpT'), row = l => [...T1.querySelectorAll('tbody tr')].find(r => r.cells[0].textContent.startsWith(l));
  if (T.regScreen(T.siting(T.sitSource()), withRev).rev) { assert.match(text(T1), /\d of 11 changed since/); assert.match(text(row('Battery revenue')), /Not added up.*Now /); }
  assert.doesNotMatch(text(row('Paid to turn down')), /Now /, 'the same sum, unchanged');
  const c = T.getSCRC()[0]; c.f = c.f.map(r => r[0] === 'Paid to turn down' ? [r[0], '£1', '9th of 14 regions'] : r); T.redrawCmp();
  assert.match(text([...$('#scrCmpT').querySelectorAll('tbody tr')].find(r => r.cells[0].textContent.startsWith('Paid to turn down'))), /£1\s*9th of 14 regions\s*Now £/);
  w.__lastBlob = null; $('#scrCmp [data-scr=cmpcsv]').click();
  assert.match(await blobText(), /\nPaid to turn down \(now\),(?!£1\b)/);
  $('#scrCmp [data-scrupd="0"]').click();
  assert.match(text($('#scrCmpT')), /Nothing has changed since/);
  assert.notEqual(T.getSCRC()[0].f.find(r => r[0] === 'Paid to turn down')[1], '£1');
  // a day against a period is not a change
  T.getSCRC()[0].kind = 'period'; T.redrawCmp();
  assert.match(text($('#scrCmpT')), /Saved from a period, so not compared with now/); T.getSCRC()[0].kind = 'day';
  // six fit; a seventh takes nothing away and says why
  for (const g of ['_P', '_A', '_B', '_C', '_D']) { pick(g); $('#scrOut [data-scr=save]').click(); }
  assert.equal(T.getSCRC().length, 6); const first = T.getSCRC()[0].id;
  pick('_E'); $('#scrOut [data-scr=save]').click();
  assert.equal(T.getSCRC().length, 6); assert.equal(T.getSCRC()[0].id, first);
  assert.match(text($('#scrMsg')), /6 are saved, which is as many as the table holds\. Remove one below/);
  $('#scrCmp [data-scrdel="1"]').click(); $('#scrOut [data-scr=save]').click();
  assert.equal(T.getSCRC().at(-1).g, '_E');
  assert.deepEqual(errors, []);
});

test('where to build: places side by side on what is near each one, from a link and as a report', async () => {
  // two batteries in North Scotland, and a place in a region whose substation room isn't held
  const {$, w, T, text, blobText, errors} = await openPage();
  const reg = r => T.regionShapeAt(r[5], r[6]), P = T.PIPE.rows.filter(r => reg(r) === '_P'), a = P[0], b = P.find(r => r[0] !== a[0] && Math.hypot(r[5] - a[5], r[6] - a[6]) > .6), c = T.PIPE.rows.find(r => reg(r) === '_N');
  const o = await openPage({url: `https://constraintiq.uk/?p=siting&compare=${a[0]};${b[0]};AB55%205XX;${c[0]};constructor;${a[0]}&date=2026-12-02&basis=day`});
  const t = o.$('#scrCmpT'), rows = [...t.querySelectorAll('tbody tr:not(.cmpg)')], row = l => rows.find(r => r.cells[0].textContent.startsWith(l));
  assert.equal(t.querySelector('thead tr').children.length, 4, 'three places: the postcode, the made-up word and the repeat are left out');
  assert.match(o.text(o.$('#scrCmp')), /This comparison came from the link you opened.*3 more in the link could not be shown/);
  assert.equal(o.w.localStorage.getItem('bmw_scrcmp'), null, 'nothing is saved by opening a link');
  assert.match(new URL(o.w.location.href).searchParams.get('compare'), new RegExp(`^${a[0]};${b[0]};${c[0]}$`));
  // the near figures are the assessment's own
  const X = o.T.siting(o.T.sitSource()), km = (r, s) => o.T.kmBetween([r[5], r[6]], [s[5], s[6]]), mw = (r, k) => o.T.PIPE.rows.filter(s => s[4] === k && km(r, s) <= 20).reduce((z, s) => z + s[3], 0);
  [a, b, c].forEach((r, i) => assert.match(text(row('Battery storage consented').cells[i + 1]), new RegExp(o.T.fmtMW(mw(r, 'a')).replace(/[.,]/g, '.'))));
  assert.ok(new Set([a, b, c].map((_, i) => row('Nearest main boundary').cells[i + 1].textContent)).size > 1, 'places in one region no longer look the same');
  // missing says so, with why; no figure is a nought by default
  assert.match(text(row('Substations with room for a battery').cells[3]), /Not available\s*MISSING.*SP Energy Networks/);
  assert.match(text(row('Substations with room for a battery').cells[1]), /\d of \d|None listed/);
  assert.match(text(row('Parts with data').cells[3]), /of 9.*missing: .*room on the local network/);
  for (const r of rows) assert.ok(r.querySelector('.dq') || /^Parts with data/.test(r.cells[0].textContent), 'status on ' + r.cells[0].textContent);
  assert.doesNotMatch(text(t), /NaN|undefined|Infinity/);
  // the report: its parts, each place, its link
  const A = [a, b, c].map(r => ({g: o.T.regionShapeAt(r[5], r[6]), pt: {lat: r[5], lon: r[6], label: `${r[1]} (REPD ${r[0]})`, k: String(r[0])}}));
  const html = o.T.cmpReport(A), d = new o.w.DOMParser().parseFromString(html, 'text/html');
  assert.deepEqual(jMissing(o.T, html), []); assert.equal(d.querySelectorAll('script').length, 0); assert.doesNotMatch(html, /NaN|undefined|Infinity/);
  assert.match(text(d.body), /no winner/); assert.match(text(d.body), /Room at local substations is missing for/);
  assert.ok([...d.querySelectorAll('.cq-meta a')].some(l => new URL(l.href).searchParams.get('compare') === `${a[0]};${b[0]};${c[0]}`));
  // keep them, and the link's view gives way to the saved places
  o.$('#scrCmp [data-scr=cmpkeep]').click();
  assert.equal(o.T.getSCRC().length, 3); assert.equal(o.T.getSCRV(), null);
  assert.match(text(o.$('#scrCmpT')), /Nothing has changed since/); assert.equal(new URL(o.w.location.href).searchParams.get('compare'), null);
  o.$('#scrCmp [data-scropen="2"]').click(); assert.equal(o.T.getSCRP().k, String(c[0])); assert.equal(o.$('#scrSel').value, '_N');
  // places in one region: its figures once, not three times
  o.$('#scrCmp [data-scrdel="2"]').click();
  assert.match(text(o.$('#scrCmpT')), /The whole region: North Scotland\. The same for all of them/);
  assert.equal([...o.$('#scrCmpT').querySelectorAll('td[colspan="2"]')].length, 10);
  o.w.__lastBlob = null; o.$('#scrCmp [data-scr=cmpcsv]').click();
  assert.match(await o.blobText(), /\nPaid to turn down nearby \(data status\),indicative,indicative/);
  // places saved before the near figures were kept still draw, and offer today's
  for (const s of o.T.getSCRC()) { delete s.n; s.v = 2; } o.T.redrawCmp();
  assert.match(text(o.$('#scrCmpT')), /Not saved then/);
  o.$('#scrCmp [data-scrupd="0"]').click(); assert.ok(o.T.getSCRC()[0].n.length);
  // a link with nothing in it that can be read shows the visitor's own
  assert.deepEqual([...errors, ...o.errors], []);
});

test('where to build: the ready-made comparison opens from Home, Pro, search and a link', async () => {
  const {$, w, T, text, until, errors} = await openPage({url: 'https://constraintiq.uk/?date=2026-12-02&p=home'});
  const say = o => o.text(o.$('#scrCmp')), q = o => new URL(o.w.location.href).searchParams.get('compare'), heads = o => [...o.$('#scrCmpT').querySelectorAll('thead th')].slice(1).map(h => o.text(h.querySelector('button')));
  const o = {$, w, text}, TOWNS = ['Keith, Moray', 'Selby, North Yorkshire', 'Didcot, Oxfordshire'];
  const press = el => el.dispatchEvent(new w.MouseEvent('click', {bubbles: true, cancelable: true}));
  press($('#hmRoutes [data-excmp]')); await until(() => $('#scrCmpT')); assert.equal(T.PAGE(), 'siting'); assert.deepEqual(heads(o), TOWNS); assert.equal(q(o), 'example');
  assert.match(say(o), /This is an example, not a recommendation\. Three towns/); assert.doesNotMatch(say(o), /came from the link/);
  // real figures, none missing, in three regions, and nothing saved
  const rows = [...$('#scrCmpT').querySelectorAll('tbody tr:not(.cmpg)')], sub = rows.find(r => /^Substations with room/.test(r.cells[0].textContent));
  for (const c of [...sub.cells].slice(1)) assert.match(text(c), /\d+ of \d+/, 'substation room is held for each');
  assert.equal(new Set(T.getSCRV().map(x => x.g)).size, 3); assert.equal(w.localStorage.getItem('bmw_scrcmp'), null);
  $('#scrCmp [data-scr=cmpown]').click(); assert.equal(w.document.activeElement.id, 'scrIn');
  // the report says so too; one place fewer and it is no longer the example
  const V = T.getSCRV(), lead = /This is an example, not a recommendation/; assert.match(T.cmpReport(V), lead); assert.doesNotMatch(T.cmpReport(V.slice(1)), lead);
  // from the page itself once closed, from Pro and from search
  $('#scrCmp [data-scr=cmpclose]').click(); assert.equal(q(o), null); press($('#sitEx [data-excmp]')); await until(() => $('#scrCmpT')); assert.deepEqual(heads(o), TOWNS);
  $('#scrCmp [data-scr=cmpclose]').click(); $('a[data-key=pro]').click(); press($('#proBody [data-excmp]')); await until(() => $('#scrCmpT')); assert.equal(T.PAGE(), 'siting'); assert.deepEqual(heads(o), TOWNS);
  // as a link; kept, it is the visitor's own
  const l = await openPage({url: 'https://constraintiq.uk/?p=siting&compare=example&date=2026-12-02&basis=day'});
  await l.until(() => l.$('#scrCmpT')); assert.deepEqual(heads(l), TOWNS); l.$('#scrCmp [data-scr=cmpkeep]').click(); assert.equal(l.T.getSCRC().length, 3); assert.equal(q(l), null);
  assert.deepEqual([...errors, ...l.errors], []);
});

test('guessed page addresses open the page they mean', async () => {
  for (const [p, k] of [['gas', 'gaslink'], ['forecast', 'forecasts']]) { const o = await openPage({url: 'https://constraintiq.uk/?p=' + p}); assert.equal(o.T.PAGE(), k); assert.equal(new URL(o.w.location.href).searchParams.get('p'), k); assert.equal(pageOf('https://constraintiq.uk/?p=' + p), k); }
});

test('where to build: a report still comes when battery revenue will not load, and says so', async () => {
  const {$, w, T, blobText, until} = await openPage({battrev: true});
  $('#side [data-pg=siting]').click();
  w.__lastBlob = null; const real = w.fetch; w.fetch = async () => { throw new Error('offline'); };
  $('#scrOut [data-scr=report]:not([data-fmt])').click();
  await until(() => w.__lastBlob, 30000); w.fetch = real;
  assert.match(await blobText(), /Battery revenue did not load when this report was made, so it is left out/);
});

test('where to build: a battery run through the half-hours of wind turned down, by its size and rule', async () => {
  const {$, w, T, text, until, errors} = await openPage();
  $('#side [data-pg=siting]').click();
  assert.equal(T.SIM.g, '_N', 'South Scotland, where the fake wind farm is');
  assert.equal(JSON.stringify(T.simUnits(T.sitSource(), '_N')), '["T_MOWEO-1"]', 'wind only: Peterhead (gas) in the same region is left out');
  $('#simMW').value = '10'; $('#simMW').dispatchEvent(new w.Event('change', {bubbles: true}));
  $('#simH').value = '1'; $('#simH').dispatchEvent(new w.Event('change', {bubbles: true}));
  $('#sitBody [data-sim=run]').click();
  await until(() => T.SIM.res, 5000);
  const R = T.SIM.res.main, ce = Math.sqrt(0.88);
  // it fills from empty on paid-for turn-down, stays full through the cheap turn-down, and empties when the wind is back
  assert.equal(R.down, 21 * 40);
  assert.equal(R.downPaid, 10 * 40);
  assert.ok(Math.abs(R.abs - 10 / ce) < 1e-9);
  assert.ok(Math.abs(R.pay - 60 * R.abs) < 1e-6);
  assert.ok(Math.abs(R.rel - 10 * ce) < 1e-9);
  assert.ok(Math.abs(R.spill - (400 - R.abs)) < 1e-9);
  // with every wind farm counted the battery still fills on the dear half-hours first, so the same here
  const A = T.simRun([{D: 'x', sp: T.SIMD['_N|' + T.MODEL().D]}], 10, 1, 0.88, 'all');
  assert.equal(A.down, 840); assert.ok(Math.abs(A.spill - (840 - A.abs)) < 1e-9);
  // a cheap-only day: nothing for the paid rule to take
  const cheap = []; cheap[5] = [[-20, 40]];
  assert.equal(T.simRun([{D: 'y', sp: cheap}], 10, 1, 0.88, 'paid').abs, 0);
  assert.ok(T.simRun([{D: 'y', sp: cheap}], 10, 1, 0.88, 'all').pay < 0);
  // the sizes table and the words
  assert.equal(T.SIM.res.grid.length, 7);
  const body = text($('#sitBody'));
  assert.match(body, /A 10 MW battery with 1 hour of storage \(10 MWh\) in South Scotland would have saved 11 MWh/);
  assert.match(body, /Bigger or longer\?/);
  assert.equal(JSON.parse(w.localStorage.getItem('bmw_simb')).mw, 10);
  // the brief carries it
  $('#sitBody [data-sit=report]').click();
  await until(() => /Saved, with a 10 MW, 1-hour battery in South Scotland/.test($('#sitMsg').textContent), 5000);
  const brief = await new Promise(r => { const fr = new w.FileReader(); fr.onload = () => r(fr.result); fr.readAsText(w.__lastBlob); });
  assert.match(brief, /A 10 MW battery with 1 hour of storage \(10 MWh\) in South Scotland would have saved 11 MWh/);
  assert.match(brief, /10 MW, 1 hour \(10 MWh\)/);
  assert.doesNotMatch(brief, /<script/i);
  assert.deepEqual(errors, []);
  w.close();
});

test('where to build: the wind farms turned down most, with their volumes and a co-location score; tables copy as images', async () => {
  const {$, w, T, text, until, errors} = await openPage();
  $('#side [data-pg=siting]').click();
  // Moray East pays NESO to turn down on the day (bids below zero), so it counts by the size of its bids
  assert.equal(JSON.stringify(T.curtCands(T.sitSource()).map(c => [c.key, c.units])), '[["MOWEO",["T_MOWEO-1"]]]');
  assert.match(text($('#sitCurt').parentElement), /The wind farms turned down most/);
  $('#sitBody [data-curt=load]').click();
  await until(() => T.CURT.res, 5000);
  const [r] = T.CURT.res.rows;
  // 40 MWh in half-hours 10 to 30; £60/MWh paid up to 19, £20/MWh paid to NESO after
  assert.equal(r.mwh, 21 * 40);
  assert.equal(r.gbp, 10 * 2400 - 11 * 800);
  assert.equal(r.hh, 21); assert.equal(r.share, 21 / 48);
  assert.equal(r.score, 100, 'alone in the list, it is top on every count');
  const body = text($('#sitBody'));
  assert.match(body, /1 wind farm turned down 0\.8 GWh in 1 day, and NESO paid them £15k for it net \(£18\/MWh\)/);
  assert.match(body, /1Moray East ?ProfileSouth Scotland0\.8£15k£1844%100/);
  // the score: half energy, three tenths how often, a fifth the price by rank (lowest first)
  const S = T.curtScore([{mwh: 100, share: .5, pm: 50}, {mwh: 50, share: .25, pm: -10}]);
  assert.deepEqual(S.map(x => x.score), [80, 60]);
  // the sort is remembered
  $('#curtSort').value = 'gbp'; $('#curtSort').dispatchEvent(new w.Event('change', {bubbles: true}));
  assert.equal(w.localStorage.getItem('bmw_curts'), 'gbp');
  // a table as an image: header and rows as drawn, the station code and buttons left out
  const R = T.tableRows($('#curtTbl table'));
  assert.equal(R.head[0][1].t, 'Wind farm'); assert.equal(R.body.length, 1); assert.equal(R.body[0][7].t, '100'); assert.ok(R.body[0][3].num);
  assert.ok($('#sitBody [data-cardimg="#sitRegT"]'), 'the region table can be copied too');
  assert.deepEqual(errors, []);
  w.close();
});

test('local plans: the page matches data/local-plans.csv, and the plan\'s building blocks are added up by area', () => {
  const r = syncPlans();
  assert.equal(r.changed, false, 'run npm run plans:sync');
  assert.deepEqual(r.problems, []);
  assert.equal(r.n, 231);
  assert.deepEqual(Object.keys(MEASURES), ['batt', 'solar', 'wind', 'ev', 'hp']);
  assert.equal(typeof planRows, 'function'); assert.ok(areaName('Errochty'));
});

test('local plans: the map, the areas, the projects beside them, the link and what the page says they are', async () => {
  const text = e => e.textContent.replace(/\s+/g, ' ').trim();
  const {w, T, $, errors} = await openPage({url: 'https://constraintiq.uk/?p=siting&view=plan&measure=solar&year=2035&local=_P'});
  await until(() => T.MODEL() && $('#planTbl'));
  const pressed = () => [...w.document.querySelectorAll('#planCtl [aria-pressed=true]')].map(text), q = () => new URL(w.location.href).searchParams;
  assert.deepEqual(pressed(), ['Solar', 'By 2035']); assert.equal($('#planG').value, '_P');
  const all = T.planAreas(); assert.equal(all.length, 231); assert.equal(w.document.querySelectorAll('#planMap path[data-tip]').length, 231);
  // regions add up to Great Britain, and each area's own middle finds a place in the plan
  const gb = T.planScope(''), regs = [...new Set(all.map(a => a.g))]; assert.equal(regs.length, 14);
  for (let i = 0; i < 5; i++) assert.ok(Math.abs(regs.reduce((t, g) => t + T.planScope(g).v[i][1], 0) - gb.v[i][1]) < 1e-3);
  assert.equal(T.planAt(57.54, -2.95).g, '_P'); assert.equal(T.planAt(50, -20), null, 'far out at sea is no area');
  // choosing an area: it is named, remembered, in the link, and brings its region
  $('#planTbl [data-plid]').click(); const a = all.find(x => x.id === T.PLN.a);
  assert.equal(a.g, '_P'); assert.match(text($('#planSide h3')), new RegExp('^' + a.name)); assert.equal(q().get('local'), a.id); assert.equal(q().get('view'), 'plan');
  assert.equal(JSON.parse(w.localStorage.getItem('bmw_plan')).a, a.id);
  $('#planCtl [data-plm=ev]').click(); assert.deepEqual(pressed(), ['Electric cars and vans', 'By 2035']); assert.equal(T.planPoints().length, 1, 'no planning database for cars');
  $('#planG').value = ''; $('#planG').dispatchEvent(new w.Event('change', {bubbles: true})); assert.equal(T.PLN.a, ''); assert.equal(q().get('local'), null);
  // what it is, and what it leaves out
  const body = text($('#sitBody')); assert.match(body, /a pathway for networks to plan by, not a prediction/i); assert.match(body, /connected straight to the transmission network/);
  // the queue's chips take the link over
  $('#sitBody [data-g2t=batt]').click(); assert.equal(q().get('view'), 'gate2');
  // the region screen and the site report carry it
  assert.match(text($('#scrOut')), /What's planned on local networks here/);
  assert.deepEqual(errors, []);
  w.close();
});

test('local headroom: how each company\'s figures are read, and the page matches data/headroom.csv', () => {
  const r = syncHeadroom(); assert.equal(r.changed, false, 'run npm run headroom:sync'); assert.deepEqual(r.problems, []); assert.ok(r.n > 1500);
  // nothing available or rated red is none, whatever else is said; a limit anywhere keeps it from being plain room; a rating alone is never room
  assert.deepEqual([[0, 'Green', ''], [5, 'Red', ''], [5, 'Green', ''], [5, 'Green', 'u'], [5, 'Amber', ''], [null, 'Green', ''], [null, 'Amber', 'u'], [null, 'Red', ''], [null, null, '']].map(a => statusOf(...a)), ['n', 'n', 'r', 'l', 'l', 'G', 'A', 'n', '']);
  assert.equal(ssenWhy('Substation N-1 Thermal Capacity & Upstream Voltage Constraint'), 'suv'); assert.equal(ssenWhy('Upstream Fault Level Constraint'), 'uf'); assert.equal(ssenWhy(null), '');
  assert.equal(cleanName('11.0kV_Winsmore\u00a0Lane'), 'Winsmore Lane');
  const S = {name: '11.0kV_Ratfyn', type: 'Primary', voltages: [33, 11], latitude: 51.18, longitude: -1.77, GSP: 'Bramley GSP', generationAvailableCapacity: 12.34, generationConstraint: 'Green', generationConstraintLimitingFactor: null, demandAvailableCapacity: 0, demandConstraint: 'Red', demandConstraintLimitingFactor: 'Upstream Network Thermal Capacity'};
  const two = withIds(ssenRows({Substations: [S, S]}, '_H')); assert.equal(two.length, 1, 'listed twice, counted once');
  assert.equal(two[0].id, '_H-p-ratfyn'); assert.deepEqual([two[0].gen_mw, two[0].gen_status, two[0].dem_mva, two[0].dem_status, two[0].dem_why, two[0].kv], [12.3, 'r', 0, 'n', 'u', 11]);
  // Northern Powergrid's own green does not cover the network above or the transmission network
  const N = {psp_name: 'Shipley', typetable: 'Primary', pvoltage: '11.0', genhr: '25.29', demhr: '4', upgenconst: 'GSP Constraint', updemconst: 'No', genconstraint: 'Green', demconstraint: 'Green', gsp_hm_constraint_manual: 'R', gsp_name: 'Bradford West', substation_location: '53.83, -1.76'};
  const [n] = npgRows([N], () => '_M'); assert.deepEqual([n.gen_status, n.gen_why, n.dem_status, n.dem_why], ['l', 'ut', 'r', '']);
  assert.equal(npgRows([{...N, genconstraint: 'Red - Fault Level'}], () => '_M')[0].gen_status, 'n');
  // the register: batteries only, National Grid's rows never read, and one project once
  const e = {licence_area: 'SP Distribution Ltd', connection_status: 'Accepted to Connect', energy_conversion_technology_1: 'Storage - Electrochemical  (Batteries)', mw1: '50', energy_conversion_technology_2: 'Photovoltaic', mw2: '20', reference: '6187'};
  const E = ecrTotals([e, e, {...e, reference: '6188', connection_status: 'Connected'}, {...e, reference: '6188'}, {...e, licence_area: 'National Grid Electricity Distribution (South West) Plc'}]);
  assert.deepEqual(E.T, {_N: {con: 50, conN: 1, acc: 50, accN: 1, noMw: 0}}); assert.equal(E.twice, 2); assert.deepEqual(E.problems, []);
});

test('local headroom: the map, substations, missing regions, the link, the screen and the report', async () => {
  const text = e => e.textContent.replace(/\s+/g, ' ').trim();
  const {w, T, $, errors} = await openPage({url: 'https://constraintiq.uk/?p=siting&view=headroom&measure=gen&local=_P'});
  await until(() => T.MODEL() && $('#hrReg'));
  const q = () => new URL(w.location.href).searchParams, pressed = () => text($('#hrCtl [aria-pressed=true]')), A = T.hrAll();
  assert.equal(pressed(), 'Generation'); assert.equal($('#hrG').value, '_P'); assert.equal(w.document.querySelectorAll('#hrMap .hrd').length, A.filter(s => s.g === '_P').length);
  // every reading is one of ours, and what is counted as room has a figure above zero both ways
  for (const m of ['batt', 'gen', 'dem']) for (const s of A) if (['r', 'l'].includes(T.hrFit(s, m))) assert.ok(T.hrSize(s, m) > 0, s.id);
  assert.deepEqual([...T.hrRegs()].sort(), ['_F', '_H', '_M', '_P']);
  const c = T.hrCount(A, 'batt'); assert.equal(c.r + c.l + c.n + c[''], A.length);
  // all 14 regions are listed, and the ten with no figures say so
  $('#hrCtl [data-hrm=batt]').click(); assert.equal(q().get('measure'), 'batt');
  const rows = [...w.document.querySelectorAll('#hrReg tbody tr')]; assert.equal(rows.length, 14); assert.equal(rows.filter(r => /Not here yet/.test(text(r))).length, 10);
  $('#hrReg [data-hrid=_B]').click(); assert.match(text($('#hrSide')), /National Grid's terms don't clearly allow this use/); assert.equal($('#hrTbl'), null);
  $('#hrReg [data-hrid=_N]').click(); assert.match(text($('#hrSide')), /SP Energy Networks publishes its figures under an open licence, behind a login/); assert.match(text($('#hrSide')), /with an accepted offer/);
  // a substation: named, in the link, remembered
  $('#hrReg [data-hrid=_H]').click(); $('#hrTbl [data-hrid]').click(); const s = A.find(x => x.id === T.HRM.s);
  assert.equal(s.g, '_H'); assert.match(text($('#hrSide h3')), new RegExp('^' + s.name)); assert.equal(q().get('local'), s.id); assert.equal(q().get('view'), 'headroom');
  assert.equal(JSON.parse(w.localStorage.getItem('bmw_head')).s, s.id);
  // only one part of the page owns the link
  $('#planCtl [data-plm=solar]').click(); assert.equal(q().get('view'), 'plan'); $('#hrCtl [data-hrm=dem]').click(); assert.equal(q().get('view'), 'headroom');
  const body = text($('#sitBody')); assert.match(body, /an indication, not an offer of a connection/i); assert.match(body, /Supported by Northern Powergrid Open Data/); assert.match(body, /CC BY 4\.0/);
  // assess the substation: the screen says what is near, the substation itself first
  $('#hrSide [data-hrscr]').click(); assert.match(text($('#scrPlaceNow')), new RegExp(s.name + ' substation'));
  const near = T.hrAssess('_H', {lat: s.lat, lon: s.lon}); assert.equal(near.near[0].km, 0); assert.ok(near.near.every(x => x.km <= 20)); assert.match(text($('#scrOut')), /Within 20 km, \d+ of the \d+ substations/);
  assert.equal(T.hrAssess('_B', null).cov, false);
  assert.deepEqual(errors, []); w.close();
});

test('local headroom: a link with a made-up place or measure is ignored', async () => {
  const {w, T, $, errors} = await openPage({url: 'https://constraintiq.uk/?p=siting&view=headroom&measure=coal&local=%3Cb%3E'});
  await until(() => T.MODEL() && $('#hrReg')); assert.deepEqual({...T.HRM}, {m: 'batt', g: '', s: '', on: true}); assert.deepEqual(errors, []); w.close();
});

test('local plans: a link with a made-up area or measure is ignored', async () => {
  const {w, T, $, errors} = await openPage({url: 'https://constraintiq.uk/?p=siting&view=plan&measure=coal&year=1999&local=%3Cb%3E'});
  await until(() => T.MODEL() && $('#planTbl'));
  assert.deepEqual({...T.PLN}, {m: 'batt', y: 2030, g: '', a: '', on: true}); assert.deepEqual(errors, []);
  w.close();
});

test('NESO 24-month forecast: units, runs, weeks and what it is set beside', async () => {
  const text = e => e.textContent.replace(/\s+/g, ' ').trim();
  const {w, T, $, errors} = await openPage({url: 'https://constraintiq.uk/?p=siting&view=forecast', c24: true, costs: true});
  await until(() => T.MODEL() && T.C24.runs && T.C24.lim && $('#c24LT'));
  assert.equal(T.wkStart(2026, 53), '2026-12-28'); assert.equal(T.wkStart(2027, 1), '2027-01-04'); assert.equal(T.mKey('Jan-27'), '2027-01'); assert.equal(T.mKey('Foo-27'), '');
  const X = T.c24Facts(); assert.equal(X.run, '2026-11'); assert.equal(X.prev, '2026-10'); assert.equal(X.F['2027-01'].cost, 110e6); assert.equal(X.F['2027-01'].vol, 500e3);
  assert.equal(X.first, 110e6 * 13, '£m, with one month at twice the rest'); assert.equal(X.same.length, 23);
  const b = text($('#c24Body')); assert.match(b, /NESO expects constraints to cost £1\.43bn across Great Britain over the 12 months from December 2026 to November 2027/); assert.match(b, /3,300 MW/);
  assert.match(b, /North to the Midlands.*Not published/s, 'a boundary with no limit is not zero');
  assert.match(text($('#sitBody')), /NESO does not split it by region or boundary/);
  $('#c24Body [data-c24b=SEIMPPR23]').click(); assert.match(text($('#c24Body [aria-pressed=true]')), /Into SE/);
  assert.deepEqual(errors, []);
  w.close();
});

test('NESO 24-month forecast: a part that does not load is named, and the other still shows', async () => {
  const text = e => e.textContent.replace(/\s+/g, ' ').trim();
  const a = await openPage({url: 'https://constraintiq.uk/?p=siting', c24: 'nolim'});
  await until(() => a.T.MODEL() && a.T.C24.runs && a.T.C24.limErr && a.$('#c24Body .err'));
  assert.match(text(a.$('#c24Body')), /NESO expects constraints to cost/); assert.match(text(a.$('#c24Body .err')), /boundary limits did not load/); a.w.close();
  const f = await openPage({url: 'https://constraintiq.uk/?p=siting', c24: 'fail'});
  await until(() => f.T.MODEL() && f.T.C24.err && f.T.C24.limErr && f.$('#c24Body .err'));
  assert.match(text(f.$('#c24Body')), /cost forecast did not load.*boundary limits did not load/s); assert.doesNotMatch(text(f.$('#c24Body')), /£0/); f.w.close();
});

test('the connection queue in the page matches data/tec-queue.csv, and register rows are added up by area, technology and date', () => {
  const r = syncTec();
  assert.equal(r.changed, false, 'run npm run tec:sync');
  assert.deepEqual(r.problems, []);
  assert.equal(techOf('Energy Storage System'), 'batt');
  assert.equal(techOf('Energy Storage System;PV Array (Photo Voltaic/solar)'), 'mixed');
  assert.equal(techOf('Wind Onshore;Reactive Compensation'), 'wind');
  assert.equal(techOf('Demand;Energy Storage System'), 'mixed');
  assert.equal(techOf('CCGT (Combined Cycle Gas Turbine)'), 'other');
  assert.deepEqual(['31/10/2030', '01/01/2031', '31/12/2035', '01/04/2036', ''].map(windowOf), ['to2030', '2031-2035', '2031-2035', 'later', 'undated']);
  const row = (id, o) => ({'Project ID': id, 'HOST TO': 'SHET', 'Plant Type': 'Wind Onshore', 'Project Status': 'Scoping', 'MW Connected': '0', 'MW Increase / Decrease': '100', 'MW Effective From': '31/10/2033', Gate: '1', ...o});
  const {rows, skipped} = queueRows([
    row('a'), row('a', {'MW Increase / Decrease': '50', 'MW Effective From': '31/10/2036'}),   // one project in two stages
    row('b', {Gate: '2', 'MW Effective From': '01/06/2029'}),
    row('c', {'Project Status': 'Built', 'MW Connected': '200', 'MW Increase / Decrease': '0', 'MW Effective From': '', Gate: ''}),
    row('c', {'Project Status': 'Built', 'MW Connected': '200', 'MW Increase / Decrease': '0', 'MW Effective From': '', Gate: ''}),   // repeated: counted once
    row('d', {'HOST TO': 'Nobody'})]);
  assert.equal(skipped.area, 1);
  assert.deepEqual(rows.map(x => [x.window, x.gate, x.mw, x.entries]), [['built', 'none', 200, 1], ['to2030', '2', 100, 1], ['2031-2035', '1', 100, 1], ['later', '1', 50, 1]]);
});

test('where to build: the connection queue beside the constraint money, by date and technology, in the link', async () => {
  const {$, w, T, text, errors} = await openPage({url: 'https://constraintiq.uk/?p=siting&view=gate2&window=to2030&tech=wind'});
  assert.equal(T.G2.w, 'to2030'); assert.equal(T.G2.t, 'wind');
  const sum = (f) => T.TECQ.rows.filter(f).reduce((a, r) => a + r[4], 0);
  const Q = T.g2Queue(null, '2031-2035', 'all');
  assert.equal(Q.rows.length, 3);
  assert.ok(Math.abs(Q.T.q - sum(r => r[2] === '2031-2035' && r[0] !== 'OFTO')) < 1e-6);
  assert.ok(Math.abs(Q.rows[0].built - sum(r => r[2] === 'built' && r[0] === 'SHET')) < 1e-6);
  assert.ok(Q.T.g2 < Q.T.q);
  const body = text($('#sitBody'));
  assert.match(body, /The connection queue against the constraints/);
  assert.match(body, /Dated by 2030, the register holds [\d.]+ GW still to connect/);
  assert.match(body, /North Scotland.*South Scotland.*England and Wales.*Great Britain/s);
  assert.match(body, /side by side, not cause and effect/);
  assert.doesNotMatch(text($('#sitG2').parentElement), /frozen/i);
  // a chip changes the choice, which is remembered and goes in the link
  $('#sitBody [data-g2w="2031-2035"]').click();
  assert.equal(JSON.parse(w.localStorage.getItem('bmw_g2')).w, '2031-2035');
  assert.match(T.urlState().toString(), /p=siting.*view=gate2&window=2031-2035&tech=wind/);
  assert.match(text($('#sitBody')), /Dated 2031 to 2035, the register holds/);
  assert.deepEqual(errors, []);
  w.close();
});

test('terms of use and disclaimer: on the About page, linked from the footer', async () => {
  const {$, w, text, errors} = await openPage();
  w.document.querySelector('[data-goabout=terms]').click();
  assert.equal($('#pgAbout').hidden, false);
  const t = text($('#pgAbout'));
  for (const re of [/Terms of use and disclaimer/, /run in a personal capacity by the person named at the top of this page/, /not .*advice/i, /not authorised or regulated by the Financial Conduct Authority/, /"as is" and "as available"/,
    /does not say, and is not meant to suggest, that anyone did anything wrong/, /limited to £100/, /death or personal injury caused by negligence, for fraud/, /law of England and Wales/, /corrections@constraintiq\.uk/]) assert.match(t, re);
  assert.deepEqual(errors, []);
  w.close();
});

test('the top bar: the day behind a button on narrow screens, no day controls where a page does not use the day, and no check figures', async () => {
  const {$, w, T, text, until, errors} = await openPage();
  await until(() => T.MODEL() && !$('#go').disabled, 3000);
  const D = T.MODEL().D, b = $('#dayBtn'), f = $('#form'), open = () => { assert.equal(f.classList.contains('open'), b.getAttribute('aria-expanded') === 'true'); return f.classList.contains('open'); };
  assert.match($('#dayBtnT').textContent, new RegExp('^' + +D.slice(8) + ' '));
  assert.doesNotMatch(text($('#statusText')), /by stack|\ds\./); assert.match(text($('#statusText')), /^Loaded /);
  assert.match(T.dayRec(T.MODEL()).lim, /Check: offers come to £.* from the acceptance stack and £.* from the cashflows/);
  assert.ok(w.document.body.classList.contains('nodate'), 'none on Home');
  $('#side a[data-key=overview]').click(); assert.equal(open(), false);
  b.click(); assert.equal(open(), true); assert.equal(w.document.activeElement, $('#date'));
  f.dispatchEvent(new w.KeyboardEvent('keydown', {key: 'Escape', bubbles: true})); assert.equal(open(), false);   // focus goes back to the button (checked in Chromium: jsdom has no narrow screen)
  b.click(); $('#go').click(); assert.equal(open(), false, 'Load day closes them'); await until(() => !$('#go').disabled, 3000);
  const off = [...w.document.querySelectorAll('#side a[data-key]')].map(a => a.dataset.key).filter(k => { b.click(); $(`#side a[data-key="${k}"]`).click(); assert.equal(open(), false, k); return w.document.body.classList.contains('nodate'); });
  assert.deepEqual(off.sort(), ['about', 'admin', 'alerts', 'batteries', 'bills', 'boards', 'case', 'compare', 'europe', 'gaslink', 'home', 'owners', 'pro', 'subsidies', 'windfarms']);
  assert.deepEqual(errors, []);
  w.close();
});

test('the Gate 2 Phase 2 news: a banner on the dashboard that hides for good, and a briefing card on the evidence page', async () => {
  const {$, w, T, text, errors} = await openPage();
  const n = $('#newsG2');
  assert.equal(n.hidden, T.londonToday() > '2027-03-31');
  if (!n.hidden) {
    assert.equal(text(n.querySelector('summary')), 'Connection offers for 2031–35 paused');
    assert.equal(n.querySelector('details').open, false, 'one line until opened');
    $('#newsG2x').click();
    assert.ok(n.hidden); assert.equal(w.localStorage.getItem('bmw_news_g2'), '1');
  }
  n.querySelector('[data-news=queue]').click();
  assert.equal($('#pgSiting').hidden, false, 'the banner opens Where to build');
  assert.ok(n.querySelector('[data-news=curt]'));
  $('#side [data-pg=evidence]').click();
  const c = text($('#evG2'));
  assert.match(c, /Phase 1 offers, which mostly connect between now and 2030, go ahead/);
  assert.match(c, /What the data can't show/);
  assert.doesNotMatch(c, /£1\.9bn|cannibal|skipped/i, 'no quoted figure, no forecast, no "skipped"');
  assert.deepEqual(errors, []);
  w.close();
});

test('where to build: the map zooms and gives details on hover', async () => {
  const {$, T, until, errors, w} = await openPage();
  $('#side [data-pg=siting]').click();
  const c = $('#sitMap circle[data-tip]');
  assert.ok(c, 'stations carry hover details');
  assert.match(c.getAttribute('data-tip'), /Paid to turn down .* paid to turn up .*\nStorage within 20 km: /s);
  assert.ok($('#sitMap rect[data-tip]'), 'battery projects carry hover details');
  assert.equal($('#sitMap title'), null, 'no doubled-up titles on the page');
  assert.equal($('#sitMap svg').getAttribute('viewBox'), '-157.00 0.00 935.00 1115.00');
  $('#sitMap [data-z=in]').click();
  await until(() => T.SMAP.z === 2 && $('#sitMap svg').getAttribute('viewBox').endsWith('467.50 557.50'), 2000);
  // re-rendering the page keeps the zoom
  $('#sitBody [data-sitl=a]').click();
  assert.ok($('#sitMap svg').getAttribute('viewBox').endsWith('467.50 557.50'));
  $('#sitMap [data-z=reset]').click();
  assert.equal($('#sitMap svg').getAttribute('viewBox'), '-157.00 0.00 935.00 1115.00');
  // the brief keeps plain titles and no hover attributes
  const svg = T.sitMapSvg(T.siting(T.sitSource()), {down: true, up: true, o: true}, {land: '#eee', coast: '#999', bnd: '#c00', st: '#111', up: '#00f', down: '#f80'});
  assert.match(svg, /<title>/);
  assert.doesNotMatch(svg, /data-tip/);
  assert.deepEqual(errors, []);
  w.close();
});

test('sandbox: batteries, demand and generation replayed through a day, half-hour by half-hour', async () => {
  const {$, w, T, text, until, errors} = await openPage();
  // the replay on a hand-built day: wind turned down in South Scotland in half-hours 1 and 2, turn-up in 3 and 4
  const Dt = {n: 4, down: {_N: [undefined, [[60, 40], [-10, 20]], [[60, 40]]]}, up: [undefined, undefined, undefined, [[150, 10], [90, 30]], [[150, 10]]]};
  const R = T.sbxRun(Dt, [{k: 'bat', g: '_N', mw: 10, h: 1}, {k: 'dem', g: '_N', mw: 20}, {k: 'gen', g: '_N', mw: 20, price: 100}], 'paid', 0.88);
  const ce = Math.sqrt(0.88), [B, Dm, G] = R.A, near = (a, b) => Math.abs(a - b) < 1e-6;
  assert.ok(near(B.took, 10) && near(B.pay, 600), 'the battery charges 5 MWh a half-hour (10 MW) from the paid-for turn-down');
  assert.ok(near(B.rel, 5 + (10 * ce - 5 / ce) * ce), 'and gives it back, less losses, when the wind is no longer turned down');
  assert.ok(near(B.upv, B.rel) && near(B.upSave, 150 * B.rel), 'in place of the dearest turn-up');
  assert.ok(near(Dm.took, 20) && near(Dm.pay, 1200), 'demand takes what the battery left, paid-for only');
  assert.equal(G.blocked, 2, 'generation behind the constraint stays off while wind there is turned down');
  assert.ok(near(G.upv, 5 + 10 - (B.rel - 5)) && near(G.upSave, 50 * G.upv), 'and replaces only turn-up dearer than its price, after the battery');
  assert.equal(T.sbxRun(Dt, [{k: 'dem', g: '_N', mw: 100}], 'all', 0.88).A[0].took, 90, 'with all wind, demand takes the unpaid turn-down too');
  assert.equal(R.down, 100); assert.equal(R.downPay, 4600);
  // the page: the fake day gets half-hourly turn-down at Moray East
  const mow = T.MODEL().units.find(u => u.station === 'MOWEO');
  mow.spBid = {10: 2400, 11: 2400}; mow.spBidV = {10: -40, 11: -40};
  $('#side [data-pg=siting]').click();
  $('#sitBody [data-sbx=open]').click();
  assert.equal($('#sbx').hidden, false);
  assert.match(text($('#sbx')), /Nothing placed yet/);
  assert.match(text($('#sbx')), /NESO turned down 80 MWh of wind \(NESO paid £5k\)/);
  $('#sbx [data-sbxadd=bat]').click();
  assert.match(text($('#sbxHint')), /Click the map where the battery should go/);
  $('#sbxMap .mapsvg').dispatchEvent(new w.MouseEvent('click', {bubbles: true}));
  assert.equal(T.SBX.assets.length, 1);
  assert.equal(T.SBX.assets[0].g, '_N', 'placed in the grid region it was put in');
  assert.ok($('#sbxMap [data-sbxa="0"]'), 'the battery is on the map');
  assert.match(text($('#sbx')), /Battery 1: 50 MW, 2 hours ?South Scotland ?50 MWh ?£3k/);
  assert.equal(JSON.parse(w.localStorage.getItem('bmw_sbx')).a[0].k, 'bat');
  // play the day to the end
  $('#sbx [data-sbx=play]').click();
  await until(() => T.SBX.sp === T.SBX.data.n && !T.SBX.timer, 5000);
  assert.match(text($('#sbxNow')), /Battery 1: .*So far: 50 MWh of wind taken \(NESO paid £3k\)/);
  // the slider moves to a half-hour
  const sl = $('#sbxSp'); sl.value = '10'; sl.dispatchEvent(new w.Event('input', {bubbles: true}));
  assert.match(text($('#sbxNow')), /Battery 1: charging with 25 MWh of wind that was being turned down/);
  assert.match($('#sbxMap [data-sbxa="0"]').getAttribute('data-tip'), /charging/);
  // a change of size reruns it
  const mw = $('#sbx [data-sbxf=mw]'); mw.value = '20'; mw.dispatchEvent(new w.Event('change', {bubbles: true}));
  assert.match(text($('#sbx')), /Battery 1: 20 MW, 2 hours ?South Scotland ?20 MWh/);
  // generation where wind is turned down is held off; remove all; Escape closes
  $('#sbx [data-sbxadd=gen]').click();
  $('#sbxMap .mapsvg').dispatchEvent(new w.MouseEvent('click', {bubbles: true}));
  assert.match(text($('#sbx')), /Generation behind a constraint is the wrong way round/);
  $('#sbx [data-sbx=clear]').click();
  assert.equal(T.SBX.assets.length, 0);
  w.document.dispatchEvent(new w.KeyboardEvent('keydown', {key: 'Escape', bubbles: true}));
  assert.equal($('#sbx').hidden, true);
  assert.deepEqual(errors, []);
  w.close();
});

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
  const csv = (await blobText()).split('\r\n').filter(l => !l.startsWith('#'));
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
    {id: 'E_TESLB-1', station: 'TESLB', fuel: 'Other (incl. batteries)', lead: 'x', offCF: 100, bidCF: -50, offVol: 10, bidVol: -5, offCost: 900, spOffV: {1: 4, 2: 6}},
    {station: 'SEAB', fuel: 'Gas (CCGT)', offVol: 30, offCost: 3600, spOffV: {2: 30}},
    {station: 'MOWEO', fuel: 'Wind', offVol: 99, offCost: 1, spOffV: {1: 99}}]};
  const B = JSON.parse(JSON.stringify(T.battDay(M)));
  assert.deepEqual(B.rows.map(r => [r.b, r.g]), [[4, 0], [6, 30]]);
  assert.deepEqual([B.bat.cost / B.bat.vol, B.gas.cost / B.gas.vol], [90, 120]);
  assert.equal(B.list[0].perMW, 1);
  assert.equal(B.list[0].use, 0.3);
  assert.ok(D.every(r => r.battery_share >= 0 && r.battery_share <= 1 || Number.isNaN(r.battery_share)));
});

test('batteries sharing a station key with other plant: only the battery\'s own units count, everywhere batteries are added up', async () => {
  // a gas unit on the battery's site, as at West Burton B: £1m of offers and £30k paid back
  BR_CF = {offer: {'T_TESLB-9': 1e6}, bid: {'T_TESLB-9': -3e4}};
  REF.push({elexonBmUnit: 'T_TESLB-9', nationalGridBmUnit: 'TESLB-9', bmUnitName: 'Some gas', fuelType: 'CCGT', leadPartyName: 'Gas Co', generationCapacity: 470, transmissionLossFactor: 0.98, gspGroupId: '_N', interconnectorId: null, bmUnitType: 'T'});
  try {
    const {$, w, T, text, errors} = await openPage();
    const J = x => JSON.parse(JSON.stringify(x));
    T.BATT.TESLB = SOME_BESS;
    assert.deepEqual(Object.keys(T.brMixed()), ['TESLB']);
    const M = T.MODEL(), s = M.stations.find(x => x.key === 'TESLB');
    assert.equal(s.off, 1030000, 'the station itself keeps every unit');
    // the day: the gas unit's volume is gas, its money is not the battery's
    const V = {...M, units: M.units.map(u => u.id === 'T_TESLB-9' ? {...u, offVol: 500, offCost: 1e5, spOffV: {2: 500}} : u.id === 'E_TESLB-1' ? {...u, offVol: 10, offCost: 1500, spOffV: {2: 10}} : u)};
    const B = J(T.battDay(V)), G = J(T.battDay(M));
    assert.deepEqual(B.bat, {vol: 10, cost: 1500});
    assert.equal(B.gas.vol - G.gas.vol, 500); assert.equal(B.gas.cost - G.gas.cost, 1e5);
    assert.deepEqual([B.rows[1].b, B.rows[1].g], [10, 500]);
    assert.deepEqual(B.list.map(x => [x.label, x.off, x.bid]), [['Some BESS', 30000, -20000]]);
    // the saved day says which basis it is on
    const S = T.daySnap(V); assert.equal(S.batMWh, 10); assert.equal(S.batGbp, 1500); assert.equal(S.batBasis, 'units');
    // the battery stations product
    T.openProduct('batteries');
    const row = T.pdata().D.find(r => r.station_key === 'TESLB');
    assert.deepEqual([row.offers_gbp, row.bids_gbp], [30000, -20000]);
    T.showPage('data');
    // the map: Batteries only cuts the station down to the battery's units; the whole station comes back without it
    const st = T.MAPS['#map'], find = () => st.P.pts.flatMap(p => p.kind === 'site' ? [p.st] : p.items).find(x => x.key === 'TESLB');
    assert.equal(find().off, 1030000);
    $('#mapKey [data-bat]').click();
    assert.deepEqual([find().off, find().bid, find().pt, find().units.length], [30000, -20000, 'batt', 1]);
    // a period has whole-station totals only: left out, and said so
    const units = st.raw; st.raw = units.map(({units: _, ...x}) => x); st.ctx = 'period';
    $('#mapKey [data-bat]').click(); $('#mapKey [data-bat]').click();
    assert.equal(find(), undefined); assert.match($('#mapCov').textContent + st.mixOut, /Some BESS/);
    st.raw = units; st.ctx = 'day'; $('#mapKey [data-bat]').click();
    // a light day keeps the battery's part beside the station; one saved before the fix has it fetched
    const c = await T.loadLight(M.D); assert.deepEqual(J(c.bu), {TESLB: [30000, -20000]}); assert.equal(c.st.TESLB[0], 1030000);
    const old = {...c}; delete old.bu;
    assert.deepEqual(J(T.battKeysOf([old], T.brMixed()).out), ['Some BESS'], 'left out, never the whole station');
    await T.battLight(old); assert.deepEqual(J(old.bu), {TESLB: [30000, -20000]});
    // market checks: the gas unit coming and going is not battery activity
    const days = Array.from({length: 7}, (_, i) => ({D: T.shift(M.D, -7 + i), st: {TESLB: [50000, 0, 0]}, bu: {TESLB: [50000, 0]}}));
    assert.equal(T.marketChecks(M, days, T.MCHK_DEF, 5).filter(a => a.type === 'batt').length, 0, '£50k of battery activity on every day');
    // battery alerts: one battery and the whole list
    const ev = (target, L) => T.alEval({id: 'x', type: 'battery', target, per: 'day', th: {pct: 50, min: 1}}, {D: M.D, L});
    const L = {[M.D]: c, [T.shift(M.D, -1)]: {...c, D: T.shift(M.D, -1), st: {}, leads: [], bu: {TESLB: [10000, -20000]}}};
    for (const t of ['TESLB', '']) { const e = ev(t, L); assert.equal(e.fire, true); assert.match(e.sum, /averaged £10k a day against −£10k/); }
    const L2 = {...L, [M.D]: {...c, bu: undefined}};
    assert.match(ev('TESLB', L2).err, /own units did not load/);
    assert.match(ev('', L2).note, /Left out, because .*Some BESS/);
    assert.deepEqual(errors, []);
    w.close();
  } finally { BR_CF = null; REF.pop(); }
});

test('map: batteries only, in the money views and the live view', async () => {
  const {$, w, T} = await openPage();
  T.showPage('data');   // focus works only on the page that is showing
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
  assert.equal(T.suggestOwner('Exampleco Energy & Somewhere Storage'), 'Exampleco Energy', 'a company not in the map: its first name, cleaned');
  assert.match(T.suggestOwner('Statera Energy & Dollymans Storage'), /^Statera Energy/, 'the group already in the map');
  assert.equal(T.suggestOwner('SSE Renewables'), 'SSE');
  assert.equal(T.suggestOwner('Constantine Energy Storage ltd'), 'Constantine Energy Storage');
  assert.equal(T.suggestOwner('Gresham House Asset Management Limited'), 'Gresham House Energy Storage Fund', 'the group already in the map');
  assert.equal(T.suggestOwner('Exampleco House Asset Management Limited'), 'Exampleco House Asset Management');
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
  assert.match(sum, /balancing the grid cost £42\.0m across Great Britain, of which constraints, as NESO categorises them, were £36\.5m \(87%\)/);
  assert.match(sum, /that is £0\.14 per MWh, or about £0 a year for a home using 2,500 kWh/);
  assert.match(text($('#costBody')), /Since Thu, 1 Oct 2026, when the current fixed rate of £12\.49\/MWh began/, 'the final rate wins over the draft');
  assert.match(text($('#costBody')), /below the rate/);
  // (21.67 − 12.49) × 2.5 MWh, VAT 0% on both dates (zero rate to June 2027) = £23
  assert.match(text($('#costBody')), /draft rate from Thu, 1 Apr 2027 is £21\.67\/MWh, up from £12\.49\. For a home using 2,500 kWh a year that is about £23 a year more/);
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

const EV_SIX = ['What was observed', 'Where', 'How often', 'What it cost', 'What might be worth investigating', 'What would show improvement', 'What the data can\'t show'];
const evHeads = c => [...c.querySelectorAll('.evseen h4, .evp > h4, :scope > h4')].map(h => h.firstChild.textContent.trim());
test('evidence page: each finding in the same six parts, with what the data cannot show', async () => {
  const p = await openPage({costs: true}), {$, w, text} = p;
  await p.until(() => /balancing the grid cost/.test(text($('#costBody'))));
  $('#side [data-pg=evidence]').click();
  assert.equal($('#pgEvidence').hidden, false);
  assert.equal($('#side [data-pg=evidence]').getAttribute('aria-current'), 'page');
  const t = text($('#evBody'));
  assert.match(t, /1\. Constraints are the largest balancing cost ?[^·]*to Mon, 23 Nov 2026 · total cost over 12 months, as NESO publishes it ?Little change ?The last 30 days published against the same 30 a year earlier ?What was observedConstraints cost £36\.5m across Great Britain in the 12 months to Mon, 23 Nov 2026: 87% of all balancing costs/);
  assert.match(t, /Lines running full \(thermal constraints\) were 90%/);
  assert.match(t, /Constraints were the largest of NESO's six cost categories on 365 of 365 days\./);
  assert.match(t, /2\. Paying the north to turn down and the south to turn up ?.* · total paid on one day, indicative settlement ?What was observedOn .*, NESO paid no unit in Scotland to turn down, and £[\d.]+[km]? to stations in England and Wales to turn up/);
  // the fake day has no stack volumes or market index, so findings 3 and 4 are left out rather than shown empty
  assert.doesNotMatch(t, /3\. |4\. High prices/);
  assert.match(t, /5\. What it means for a household/);
  assert.match(t, /6\. What would help, and where ?.* · total paid on one day, indicative settlement ?What was observedOn .*, NESO paid £0 to turn plant down across Great Britain, and £[\d.]+[km]? to turn plant up.*Reinforce the grid.*Batteries and storage.*Plant and demand that would gain/);
  assert.equal(w.document.querySelectorAll('#evBody .evcard').length, 9, 'four findings, what the data can\'t settle, the download, the market checks, the intertrip service and the Gate 2 briefing');
  // the findings come before the records behind them, and the buttons at the top name only what is there
  const order = [...w.document.querySelectorAll('#evBody .evcard[id]')].map(x => x.id);
  assert.deepEqual(order, ['ev1', 'ev2', 'ev5', 'ev6', 'evDl', 'evChk', 'evWatch', 'evG2']);
  assert.deepEqual([...w.document.querySelectorAll('#evBody [data-evjump]')].map(b => b.dataset.evjump).sort(), [...order].sort());
  assert.match(text($('#evG2')), /constraints at £36\.5m in the 12 months to Mon, 23 Nov 2026, 87% of all balancing costs/, 'the briefing works the cost out from NESO\'s data');
  const L = [...w.document.querySelectorAll('#evBody .evf')]; assert.equal(L.length, 4);
  for (const c of L) assert.deepEqual(evHeads(c), EV_SIX, c.id);
  assert.match(text($('#ev2 .evp-often')), /Left out\. One day can't show how often it happens\./); assert.match(text($('#ev2 .evp-better')), /Left out\. One day can't show a change\./);
  assert.ok(w.document.querySelectorAll('#evMon .pbars .l').length >= 12, 'constraint cost by month');
});

test('evidence page: market checks say what was flagged against what, with thresholds that can be changed and the same flags every time', async () => {
  const p = await openPage({chk: true}), {$, w, text, until, T, errors} = p;
  await until(() => T.MODEL());
  $('#side [data-pg=evidence]').click();
  await until(() => T.MCK.H && /7 of the 7 days before compared/.test(text($('#evChk'))), 10000);
  const c = text($('#evChk'));
  assert.match(c, /A flag is a statistical pointer, not a finding of wrongdoing/);
  // Seabank (half SSE) takes about half the offer money: concentration, with what it is compared with and the threshold
  assert.match(c, /Payments concentrated in one owner group.*Whole day.*Whole market \(turn-up\).*SSE took 4\d% of gross offer payments.*concentration index \(HHI\) [\d,]+.*30% of offer money or more(Medium|Low)/);
  assert.match(c, /Why it can happen:.*Confidence:.*Source: Elexon indicative cashflows; ConstraintIQ owner map/);
  // thresholds: kept, used and reset
  const inp = $('#evChk [data-mchkt=conc]'); inp.value = '60'; inp.dispatchEvent(new w.Event('change', {bubbles: true}));
  assert.equal(JSON.parse(w.localStorage.getItem('bmw_mchk')).conc, 0.6);
  assert.doesNotMatch(text($('#evChk')), /SSE took/);
  $('#evChk [data-mchk=reset]').click();
  assert.equal(T.MCHK.conc, 0.3); assert.match(text($('#evChk')), /SSE took/);
  // five records at first, the rest a press away; each record's explanation goes with it
  const recs = () => [...w.document.querySelectorAll('#mchkTab tbody tr:not(.mchkwhy)')], shown = () => recs().filter(x => !x.hidden).length;
  if (recs().length > 5) { assert.equal(shown(), 5); assert.equal(w.document.querySelectorAll('#mchkTab .mchkwhy:not([hidden])').length, 5); $('#evChk [data-more=mchk]').click(); assert.equal(shown(), recs().length); }
  assert.match(text($('#evChk')), new RegExp(`${recs().length} records? on `));
  // every other check, on the loaded day changed by hand and seven made-up days before it
  const M = T.MODEL(), seab = M.stations.find(r => r.key === 'SEAB');
  const days = Array.from({length: 7}, (_, i) => ({D: T.shift(M.D, -7 + i), st: {SEAB: [0, 0, 0], MOWEO: [0, 2e5, 0]}}));
  const rows = M.rows.map(r => ({...r})); rows[19].wf = 6000; rows[19].off = 5e6;
  const M2 = {...M, rows, midAvg: 50, stations: M.stations.map(r => r.key === 'SEAB' ? {...r, price: 500} : r), hold: [{u: seab.units[0], bmOnly: 5e5, share: 0.5, hh: 3, hhAll: 6, sps: [20, 21, 22]}]};
  const A = T.marketChecks(M2, days, T.MCHK_DEF, 5), by = k => A.filter(a => a.type === k);
  assert.match(by('zero')[0].obs, /£500k for turning up in 3 half-hours \(50% of its offer money\)/); assert.equal(by('zero')[0].sp, '09:30, 10:00, 10:30');
  assert.match(by('price')[0].obs, /10\.0× the market/); assert.match(by('price')[0].thr, /5× the market or more/);
  assert.equal(by('change')[0].key, 'SEAB'); assert.match(by('change')[0].ref, /Median of the 7 days before: £0/);
  assert.match(by('miss')[0].obs, /Wind 3,000 MW below forecast/); assert.equal(by('miss')[0].spN, 20); assert.equal(by('miss')[0].link.spi, 20);
  assert.match(by('region')[0].obs, /on 7 of 8 days/);
  assert.equal(by('repeat')[0].key, 'MOWEO'); assert.match(by('repeat')[0].obs, /on 7 of 8 days/);
  for (const a of A) for (const f of ['type', 'date', 'asset', 'obs', 'ref', 'thr', 'why', 'src']) assert.ok(a[f], `${a.type} has ${f}`);
  for (const a of A) assert.ok(['High', 'Medium', 'Low'].includes(a.conf.lvl) && a.conf.why && a.link);
  for (const a of A) assert.doesNotMatch(a.why + a.obs, /misconduct|manipulat|abuse|gaming|excessive price/i);
  // the same data gives the same flags; fewer days before lowers the confidence
  assert.deepEqual(JSON.stringify(T.marketChecks(M2, days, T.MCHK_DEF, 5)), JSON.stringify(A));
  assert.equal(T.marketChecks(M2, days.slice(-3), T.MCHK_DEF, 5).find(a => a.type === 'change').conf.lvl, 'Low');
  // the filter and the CSV
  const sel = $('#mchkType'); sel.value = 'conc'; sel.dispatchEvent(new w.Event('change', {bubbles: true}));
  assert.equal(w.document.querySelectorAll('#mchkTab tbody tr:not(.mchkwhy)').length, 1);
  $('#evChk [data-mchk=csv]').click();
  const csv = await new Promise(r => { const f = new w.FileReader(); f.onload = () => r(f.result); f.readAsText(w.__lastBlob); });
  assert.match(csv, /^check,date,period,asset,station_key,owner,observed,compared_with,threshold,confidence,confidence_reason,explanation,source/);
  assert.deepEqual(errors, []);
  p.w.close();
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
  $('#side a[data-key=day]').click();   // focus works only on the page that is showing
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
  assert.match(text(w.document.querySelectorAll('#rank tbody tr')[3]), /^1☆Seabank/);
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

test('the specification download lists the pages, sections, every data product and the data sources', async () => {
  const p = await openPage(), {$, w} = p;
  $('#side a[data-key=data]').click();
  assert.ok($('#pgProducts #specBtn'));
  const html = await w.__bmwTest.specDoc();
  assert.match(html, /^<!doctype html>/);
  for (const t of ['What it does', 'Pages', 'Dashboard sections', 'Data products', 'Data used', 'Things to bear in mind', 'Elexon Insights API', 'NESO data portal'])
    assert.ok(html.includes(t), t);
  for (const pr of w.__bmwTest.PRODUCTS) assert.ok(html.includes(pr.name.replace(/&/g, '&amp;').replace(/'/g, '&#39;')), pr.name);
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
  // WP-006: cashflow per unit and half-hour, and the half-hour's rows: stack volume, price and value beside the cashflow
  assert.deepEqual({...M.units[0].spOffCF}, {2: 1400}); assert.deepEqual({...M.units[0].spBidCF}, {3: -120});
  const r1 = T.spiRows(M, 1), r3 = T.spiRows(M, 3);
  assert.equal(r1.length, 1); assert.equal(r1[0].vol, 10); assert.equal(r1[0].price, 100); assert.equal(r1[0].value, 1000); assert.ok(Number.isNaN(r1[0].cf), 'no cashflow row: no figure invented');
  assert.equal(r3[0].side, 'bid'); assert.equal(r3[0].vol, -4); assert.equal(r3[0].price, 30); assert.equal(r3[0].value, -120); assert.equal(r3[0].cf, -120);
  const s2 = T.spiSum(M, 2); assert.equal(s2.offV, 5); assert.equal(s2.off, 400); assert.equal(s2.offCF, 1400); assert.equal(s2.nOff, 1);
});

test('daily settlement: one half-hour in detail, compared, searched, with its data status and a way in from the charts', async () => {
  const {$, w, text, T} = await openPage({url: 'https://example.test/?p=day', status: path => /stack\/all\/offer\/[\d-]+\/5$/.test(path) ? 404 : 0});
  const sec = $('#spSec');
  assert.ok(sec && sec.dataset.tab === 'cost', 'a dashboard section in the cost tab');
  assert.equal($('#spiSp').options.length, T.MODEL().nSP || 48);
  // pick period 5: its acceptances did not load, and the status says so
  $('#spiSp').value = '5'; $('#spiSp').dispatchEvent(new w.Event('change', {bubbles: true}));
  assert.match(text($('#spiSum')), /Data status: ?period 5: ?acceptances \(settlement stack\)/);
  assert.match(new URL(w.location.href).searchParams.get('sp'), /^5$/);
  // compare with 20 (the fake cashflows sit in period 20)
  $('#spiCmp').value = '20'; $('#spiCmp').dispatchEvent(new w.Event('change', {bubbles: true}));
  const sum = text($('#spiSum'));
  assert.match(sum, /Period 5 · 02:00 ?Period 20 · 09:30 ?Change/);
  { const v = fakeM(dayN(T.MODEL().D) + 0.8); assert.match(sum, new RegExp(`Gross offer payments \\(cashflow\\)£0 ?${v} ?\\+${v}`)); }
  assert.equal(new URL(w.location.href).searchParams.get('vs'), '20');
  const rows = () => [...w.document.querySelectorAll('#spiBody tbody tr')];
  assert.ok(rows().some(tr => /Seabank/.test(text(tr))), 'Seabank paid in period 20');
  // search by owner, by lead party and by unit
  const q = $('#spiQ'), find = v => { q.value = v; q.dispatchEvent(new w.Event('input', {bubbles: true})); };
  find('CK Infrastructure'); assert.ok(rows().length >= 1 && rows().every(tr => /Seabank/.test(text(tr))));
  find('RWE Generation'); assert.ok(rows().every(tr => /Didcot|Great Yarmouth|DIDCB|GYAR/.test(text(tr))));
  find('MOWEO'); assert.ok(rows().every(tr => /MOWEO/.test(text(tr))));
  find('nothing like this'); assert.match(text($('#spiBody')), /Nothing in these half-hours matches/);
  find('');
  $('#spiSide').value = 'bid'; $('#spiSide').dispatchEvent(new w.Event('change', {bubbles: true}));
  assert.ok(rows().every(tr => /Bid/.test(text(tr))));
  assert.doesNotThrow(() => $('#spiCsv').click());
  // from a chart's half-hour into this section
  const d = T.icDayDetail(20); assert.match(d.html, /data-spi="20"/);
  const b = w.document.createElement('div'); b.innerHTML = d.html; w.document.body.append(b);
  b.querySelector('[data-spi]').click();
  assert.equal(T.SPI.sp, 20); assert.equal(T.SPI.cmp, 0);
  assert.equal($('#spiSp').value, '20');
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

/* ---------- Europe (ENTSO-E) ---------- */
import {createRequire} from 'node:module';
import {deflateRawSync} from 'node:zlib';
const europe = createRequire(import.meta.url)('../europe.js');

// One CET market day: 30 Nov 2026 runs 29 Nov 23:00 UTC to 30 Nov 23:00 UTC
const EU_D = '2026-11-30', EU_T0 = '2026-11-29T23:00Z', EU_T1 = '2026-11-30T23:00Z';
const pts = (vals, tag = 'quantity', extra = () => '') => vals.map((v, i) => v == null ? '' : `<Point><position>${i + 1}</position><${tag}>${v}</${tag}>${extra(i)}</Point>`).join('');
const period = (vals, res = 'PT60M', tag, extra) => `<Period><timeInterval><start>${EU_T0}</start><end>${EU_T1}</end></timeInterval><resolution>${res}</resolution>${pts(vals, tag, extra)}</Period>`;
const doc = (root, series) => `<?xml version="1.0" encoding="UTF-8"?><${root} xmlns="urn:iec62325.351:tc57wg16:451-6:x:7:3"><mRID>x</mRID>${series}</${root}>`;
const h24 = v => Array.from({length: 24}, (_, i) => typeof v === 'function' ? v(i) : v);
const EIC = {DE: '10Y1001A1001A82H', FR: '10YFR-RTE------C', NL: '10YNL----------L', ES: '10YES-REE------0', PT: '10YPT-REN------W'};
const PRICES = {[EIC.DE]: h24(100), [EIC.FR]: h24(i => i >= 18 && i <= 20 ? 150 : 100), [EIC.ES]: h24(50), [EIC.PT]: h24(50)};
const outage = (id, rev, status, kind, unit, nom, avail, reason) => doc('Unavailability_MarketDocument', `<revisionNumber>${rev}</revisionNumber><docStatus><value>${status}</value></docStatus><TimeSeries><businessType>${kind}</businessType><start_DateAndOrTime.date>2026-11-30</start_DateAndOrTime.date><start_DateAndOrTime.time>06:00:00Z</start_DateAndOrTime.time><end_DateAndOrTime.date>2026-12-02</end_DateAndOrTime.date><end_DateAndOrTime.time>00:00:00Z</end_DateAndOrTime.time><production_RegisteredResource.name>${unit} site</production_RegisteredResource.name><production_RegisteredResource.pSRType.psrType>B05</production_RegisteredResource.pSRType.psrType><production_RegisteredResource.pSRType.powerSystemResources.name>${unit}</production_RegisteredResource.pSRType.powerSystemResources.name><production_RegisteredResource.pSRType.powerSystemResources.nominalP unit="MAW">${nom}</production_RegisteredResource.pSRType.powerSystemResources.nominalP><Available_Period><timeInterval><start>2026-11-30T06:00Z</start><end>2026-12-02T00:00Z</end></timeInterval><resolution>PT1M</resolution><Point><position>1</position><quantity>${avail}</quantity></Point></Available_Period></TimeSeries><Reason><code>B18</code><text>${reason}</text></Reason>`).replace('<mRID>x</mRID>', `<mRID>${id}</mRID>`);
// a fake of what the main process returns: {texts} or {error, code}
function fakeEntsoe(q, calls) {
  calls.push(q);
  if (q.periodStart !== '202611292300' || q.periodEnd !== '202611302300') return {texts: []};
  const ts = (inner, vals, res, tag, extra) => `<TimeSeries>${inner}${period(vals, res, tag, extra)}</TimeSeries>`;
  switch (q.documentType) {
    case 'A44': {
      if (q.in_Domain === EIC.NL) return {texts: [doc('Publication_MarketDocument', ts('', Array.from({length: 96}, (_, i) => i % 2 ? 110 : 90), 'PT15M', 'price.amount'))]};
      const v = PRICES[q.in_Domain]; if (!v) return {texts: []};
      // France uses curve type A03: repeated prices are left out and must be filled forward
      if (q.in_Domain === EIC.FR) return {texts: [doc('Publication_MarketDocument', ts('<curveType>A03</curveType>', v.map((x, i) => i && x === v[i - 1] ? null : x), 'PT60M', 'price.amount'))]};
      // Germany also publishes a second auction (classification position 2), which must be ignored
      if (q.in_Domain === EIC.DE) return {texts: [doc('Publication_MarketDocument', ts('<classificationSequence_AttributeInstanceComponent.position>2</classificationSequence_AttributeInstanceComponent.position>', v.map(() => 9999), 'PT60M', 'price.amount') + ts('<classificationSequence_AttributeInstanceComponent.position>1</classificationSequence_AttributeInstanceComponent.position>', v, 'PT60M', 'price.amount'))]};
      return {texts: [doc('Publication_MarketDocument', ts('', v, 'PT60M', 'price.amount'))]};
    }
    case 'A75':
      if (q.in_Domain === EIC.DE) return {texts: [doc('GL_MarketDocument',
        ts(`<inBiddingZone_Domain.mRID>${EIC.DE}</inBiddingZone_Domain.mRID><MktPSRType><psrType>B19</psrType></MktPSRType>`, h24(20000)) +
        ts(`<inBiddingZone_Domain.mRID>${EIC.DE}</inBiddingZone_Domain.mRID><MktPSRType><psrType>B04</psrType></MktPSRType>`, h24(10000)) +
        ts(`<outBiddingZone_Domain.mRID>${EIC.DE}</outBiddingZone_Domain.mRID><MktPSRType><psrType>B10</psrType></MktPSRType>`, h24(1000)))]};
      if (q.in_Domain === EIC.FR) return {texts: [doc('GL_MarketDocument', ts(`<inBiddingZone_Domain.mRID>${EIC.FR}</inBiddingZone_Domain.mRID><MktPSRType><psrType>B14</psrType></MktPSRType>`, h24(40000)))]};
      return {texts: []};
    case 'A65':
      if (q.outBiddingZone_Domain === EIC.DE) return {texts: [doc('GL_MarketDocument', ts('', h24(35000)))]};
      if (q.outBiddingZone_Domain === EIC.FR) return {texts: [doc('GL_MarketDocument', ts('', h24(38000)))]};
      return {texts: []};
    case 'A73': {
      // Germany publishes per grid operator's control area: only TenneT's has units here
      if (/^10YDE-(VE|RWENET|ENBW)/.test(q.in_Domain)) return {texts: []};
      const u = (code, name, psr, mw) => ts(`<MktPSRType><psrType>${psr}</psrType><PowerSystemResources><mRID>${code}</mRID><name>${name}</name></PowerSystemResources></MktPSRType>`, h24(mw));
      return {texts: [doc('GL_MarketDocument', u('11WD1', 'Big Lignite 1', 'B02', 900) + u('11WD2', 'Coast Wind', 'B18', i => i < 12 ? 300 : 0))]};
    }
    case 'A85': {
      const cat = c => () => `<imbalance_Price.category>${c}</imbalance_Price.category>`;
      return {texts: [doc('Balancing_MarketDocument', ts('', h24(i => i === 18 ? 900 : 120), 'PT60M', 'imbalance_Price.amount', cat('A05')) + ts('', h24(80), 'PT60M', 'imbalance_Price.amount', cat('A04')))]};
    }
    case 'A86':
      if (q.controlArea_Domain === '10YDE-VE-------2') return {texts: [doc('Balancing_MarketDocument', ts('<flowDirection.direction>A01</flowDirection.direction>', h24(100)))]};
      if (/^10YDE-(RWENET|ENBW)/.test(q.controlArea_Domain)) return {texts: []};
      return {texts: [doc('Balancing_MarketDocument', ts('<flowDirection.direction>A01</flowDirection.direction>', h24(200)) + ts('<flowDirection.direction>A02</flowDirection.direction>', h24(50)))]};
    case 'A80': return {texts: [
      outage('out1', 1, 'A05', 'A54', 'Big Lignite 2', 800, 400, 'Boiler leak'),
      outage('out1', 2, 'A05', 'A54', 'Big Lignite 2', 800, 0, 'Boiler leak, unit off'),
      outage('out2', 1, 'A09', 'A54', 'Cancelled Unit', 500, 0, 'Cancelled'),
      outage('out3', 1, 'A05', 'A53', 'Gas Plant', 400, 100, 'Maintenance')]};
    case 'A11':
      if (q.in_Domain === EIC.DE && q.out_Domain === EIC.FR) return {texts: [doc('Publication_MarketDocument', ts('', h24(2000)))]};
      if (q.in_Domain === EIC.FR && q.out_Domain === EIC.DE) return {texts: [doc('Publication_MarketDocument', ts('', h24(500)))]};
      return {texts: []};
  }
  return {texts: []};
}
const euBridge = (calls, opts = {}) => () => ({europe: {
  status: async () => ({set: opts.key !== false, encrypted: true}),
  setKey: async t => { if (t && t.length < 20) throw new Error("Error invoking remote method 'bmw:euSetKey': Error: That does not look like an ENTSO-E security token"); opts.key = !!t; return {set: !!t, encrypted: true}; },
  query: async q => opts.query ? opts.query(q, calls) : fakeEntsoe(q, calls)
}});
const openEurope = async (opts = {}) => {
  const calls = [], p = await openPage({europe: true, bmw: euBridge(calls, opts), ...opts});
  p.$('#euDate').value = EU_D;
  p.$('#side [data-pg=europe]').click();
  return {...p, calls};
};

test('europe: the market day follows Brussels time, with 23 and 25 hours when the clocks change', async () => {
  const {T} = await openPage();
  const d = T.euDay(EU_D);
  assert.equal(new Date(d.start).toISOString(), '2026-11-29T23:00:00.000Z');
  assert.equal(d.n, 24);
  assert.equal(T.euDay('2026-03-29').n, 23);
  assert.equal(T.euDay('2026-10-25').n, 25);
  assert.equal(new Date(T.euDay('2026-07-01').start).toISOString(), '2026-06-30T22:00:00.000Z');
});

test('europe: without the desktop app the page explains why, and asks for no token', async () => {
  const {$, text} = await openPage();
  $('#side [data-pg=europe]').click();
  assert.equal($('#pgEurope').hidden, false);
  assert.match(text($('#euKey')), /Most of the Europe page needs the desktop app/);
  assert.match(text($('#euStatus')), /ENTSO-E data needs the desktop app/);
});

test('europe: with no token it shows how to get one, and saving one loads the day', async () => {
  const p = await openEurope({key: false}), {$, w, text, until, calls} = p;
  await until(() => /free ENTSO-E security token/.test(text($('#euKey'))));
  assert.match(text($('#euKey')), /transparency@entsoe\.eu.*Restful API access/);
  assert.equal(calls.length, 0, 'nothing is fetched without a token');
  $('#euKeyIn').value = 'short';
  $('#euKeyForm').dispatchEvent(new w.Event('submit', {cancelable: true, bubbles: true}));
  await until(() => /does not look like/.test(text($('#euKey'))));
  assert.doesNotMatch(text($('#euKey')), /Error invoking/);
  $('#euKeyIn').value = 'abcdef12-3456-7890-abcd-ef1234567890';
  $('#euKeyForm').dispatchEvent(new w.Event('submit', {cancelable: true, bubbles: true}));
  await until(() => /^Loaded/.test(text($('#euStatus'))));
  assert.match(text($('#euKey')), /token saved on this computer, encrypted by Windows/);
});

test('europe: prices, generation and demand for every zone, splits between neighbours and the map', async () => {
  const p = await openEurope(), {$, w, text, until, calls, T} = p;
  await until(() => /^Loaded/.test(text($('#euStatus'))));
  const st = text($('#euStatus'));
  assert.match(st, /Loaded Mon, 30 Nov 2026 \(market day, Central European Time\) for 5 of 45 zones/);
  assert.match(st, /No day-ahead prices published for .*AT/);
  // three overview queries per zone, all for the CET day
  assert.equal(calls.filter(q => ['A44', 'A75', 'A65'].includes(q.documentType)).length, 45 * 3);
  const de = T.euSum('DE-LU'), fr = T.euSum('FR'), nl = T.euSum('NL');
  assert.equal(de.gen, 720000, 'wind 480,000 + gas 240,000 MWh; pumping is not generation');
  assert.equal(de.load, 840000);
  assert.equal(de.net, 120000);
  assert.equal(Math.round(de.vre * 100), 67);
  assert.equal(Math.round(de.fossil * 100), 33);
  assert.equal(nl.avg, 100, '15-minute prices');
  assert.equal(T.EU.Z.NL.price.h[0], 100, 'averaged to the hour');
  assert.equal(fr.max, 150);
  assert.equal(T.EU.Z.FR.price.h[5], 100, 'curve A03 gaps filled forward');
  // borders: France split from Germany for 3 hours, Spain from France every hour, Spain and Portugal never
  const sp = T.euSplits(), b = (a, c) => sp.find(x => (x.a === a && x.b === c) || (x.a === c && x.b === a));
  assert.equal(b('FR', 'DE-LU').split, 3);
  assert.equal(b('FR', 'DE-LU').high, 'FR');
  assert.equal(b('FR', 'ES').split, 24);
  assert.equal(b('ES', 'PT').split, 0);
  assert.match(text($('#euSplits')), /Prices split on 2 of \d+ borders/);
  // the map: a circle per zone, split lines, and the table sorted by price
  assert.equal(w.document.querySelectorAll('#euMap g.euz').length, 45);
  assert.equal(w.document.querySelectorAll('#euMap line.eusplit').length, 2);
  assert.match(text($('#euLegend')), /Average day-ahead price/);
  w.document.querySelector('#euMapTabs [data-eum=net]').click();
  assert.match(text($('#euLegend')), /Importing/);
  assert.equal(w.localStorage.getItem('bmw_eum'), 'net');
  const rows = [...w.document.querySelectorAll('#euTable tbody tr')];
  assert.equal(rows.length, 45);
  assert.match(text(rows[0]), /France/);
  assert.match(text(rows.find(r => /Germany/.test(text(r)))), /€100\.00 ?€100\.00 ?€100\.00 ?0 ?720 GWh ?840 GWh ?120 GWh ?67% ?33% ?Wind onshore/);
  // a split line opens one of its two zones
  const ln = w.document.querySelector('#euMap line.eusplit'), pair = ln.dataset.eupair.split('|');
  ln.dispatchEvent(new w.MouseEvent('click', {bubbles: true}));
  assert.ok(pair.includes(T.EU.sel), 'the split line chose one of its zones');
});

test('europe: one zone in detail: units, flows, imbalance, outages and signs of strain', async () => {
  const p = await openEurope(), {$, w, text, until, T} = p;
  await until(() => T.EU.det['DE-LU']?.done);
  assert.equal(text($('#euZoneH')), 'Germany and Luxembourg');
  // units of 100 MW or more
  assert.match(text($('#euUnits')), /2 units .* reported output, 4% of the zone's generation/);
  assert.match(text($('#euUnits')), /Big Lignite 1 ?– ?Lignite ?21,600 MWh ?900 MW ?24/);
  assert.match(text($('#euUnits')), /Coast Wind ?– ?Wind offshore ?3,600 MWh ?300 MW ?12/);
  // flows with France: 48 GWh in, 12 GWh out
  assert.match(text($('#euFlows')), /France ?48\.0 GWh ?12\.0 GWh ?36\.0 GWh ?3 of 24/);
  // imbalance: two prices (long and short) and both directions
  assert.match(text($('#euImb')), /system was short \(deficit\): average €152\.50\/MWh, from €120\.00 to €900\.00 \(at 18:00\)/);
  assert.match(text($('#euImb')), /7,200 MWh in the up direction, 1,200 MWh down/);
  // outages: the latest version wins, the cancelled one is dropped
  const out = text($('#euOut'));
  assert.match(out, /Big Lignite 2 ?Hard coal ?Forced ?800 MW ?800 MW/);
  assert.match(out, /Boiler leak, unit off/);
  assert.doesNotMatch(out, /Cancelled Unit/);
  assert.match(out, /Gas Plant ?Hard coal ?Planned ?300 MW ?400 MW/);
  // signs of strain
  const why = text($('#euWhy'));
  assert.match(why, /averaged €100\.00\/MWh, the same all day/);
  assert.match(why, /Prices split from France in 3 hours \(lower here\)/);
  assert.match(why, /Demand was 120 GWh more than the zone generated \(14% of demand\)/);
  assert.match(why, /1 forced outage took up to 800 MW out of service, the largest at Big Lignite 2 \(800 MW: Boiler leak, unit off\); planned outages took up to 300 MW/);
  assert.match(why, /imbalance price, .*peaked at €900\.00\/MWh at 18:00, well above the day-ahead peak/);
  // choosing another zone loads its detail and is remembered
  w.document.querySelector('#euTable tr[data-euz=FR]').click();
  assert.equal(text($('#euZoneH')), 'France');
  assert.equal(w.localStorage.getItem('bmw_euzone'), 'FR');
  await until(() => T.EU.det.FR?.done);
  assert.match(text($('#euWhy')), /Prices split from Spain in 24 hours \(higher here\), Germany and Luxembourg in 3 hours \(higher here\)/);
});

test('europe: data products for the zones and for the chosen zone, with downloads', async () => {
  const p = await openEurope(), {$, w, text, until, T, blobText} = p;
  await until(() => T.EU.det['DE-LU']?.done);
  $('#side [data-pg=products]').click();
  assert.match(text(w.document.querySelector('#catBody .pcard[data-prod="eu-zones"] .cov')), /Ready: .*45 bidding zones/);
  T.openProduct('eu-zones');
  assert.equal(T.pdata().S.length, 45);
  assert.equal(T.pdata().D.length, 45 * 24);
  assert.match(text($('#prodBody')), /From the ENTSO-E Transparency Platform/);
  assert.doesNotMatch(text($('#prodBody .pmeta')), /Elexon/);
  // the zone filter on the generation mix
  T.openProduct('eu-mix');
  assert.deepEqual(Array.from(T.pdata().S, r => r.fuel), ['Nuclear', 'Wind onshore', 'Gas']);
  const sel = $('#prodBody [data-pf=zone]'); sel.value = 'DE-LU'; sel.dispatchEvent(new w.Event('change', {bubbles: true}));
  assert.deepEqual(Array.from(T.pdata().S, r => r.fuel), ['Wind onshore', 'Gas']);
  assert.ok(T.pdata().D.some(r => r.fuel === 'Pumped storage' && r.consumption_mwh === 24000));
  w.document.querySelector('#prodBody [data-pact="dl-detail"]').click();
  const csvText = await blobText();
  assert.match(csvText.split('\n')[0], /zone,zone_name,fuel,psr_code,generation_mwh,consumption_mwh,share_of_zone/);
  // detail products follow the chosen zone
  T.openProduct('eu-outages');
  assert.equal(T.pdata().D.length, 2);
  assert.match(text($('#prodBody')), /Covers ?Germany and Luxembourg, Mon, 30 Nov 2026/);
  T.openProduct('eu-imbalance');
  assert.deepEqual(Array.from(T.pdata().S, r => r.measure), ['Day-ahead price', 'Imbalance price, system short', 'Imbalance price, system long', 'Imbalance volume, up', 'Imbalance volume, down']);
  assert.equal(T.pdata().S[1].maximum_at, '18:00');
  T.openProduct('eu-units');
  assert.equal(T.pdata().D.length, 48);
  // every column of every Europe product is described
  for (const pr of T.PRODUCTS.filter(x => x.group === 'europe')) {
    T.openProduct(pr.id);
    for (const r of w.document.querySelectorAll('#prodBody table.schema tbody tr')) assert.ok(text(r.cells[3]).length > 5, `${pr.id}: ${text(r.cells[0])}`);
  }
});

test('europe: what was published, countries side by side, price spreads, wind and solar share and an earlier day', async () => {
  const p = await openEurope({seed: w => { w.localStorage.setItem('bmw_euzone', 'DE-LU'); w.localStorage.setItem('bmw_euhist', JSON.stringify({'2026-11-23': {'DE-LU': [50, 10, 90, 0, 700000, 800000, 0.5, 0.4]}})); }}), {$, w, text, until, calls, T} = p;
  await until(() => /^Loaded/.test(text($('#euStatus'))));
  // coverage: published, a known gap, nothing for the day
  assert.equal(T.euCov('DE-LU', 'price'), 'ok');
  assert.equal(T.euCov('BA', 'price'), 'nopub');
  assert.equal(T.euCov('DK1', 'gen'), 'nopub');
  assert.equal(T.euCov('AT', 'price'), 'empty');
  assert.match(text($('#euCov')), /day-ahead prices for 5 of 45 zones, generation by fuel for 2, demand for 2/);
  assert.match(text($('#euCov')), /never shown as zero/);
  // the onboarding steps are all done
  assert.match(text($('#euKey')), /A way to reach ENTSO-E.*desktop app.*Your own ENTSO-E token.*Checked against ENTSO-E.*Worked for/);
  assert.equal(w.document.querySelectorAll('#euKey .eusteps li.done').length, 3);
  // by default: the zone and its neighbours with prices
  const ids = T.euCmpZones();
  assert.equal(ids[0], 'DE-LU'); assert.ok(ids.includes('FR') && ids.includes('NL'));
  assert.equal($('#euCmpT thead tr').children.length, ids.length + 1);
  assert.equal($('#euCmpT tbody').children.length, 13);
  const row = l => [...$('#euCmpT tbody').children].find(r => r.cells[0].textContent === l);
  assert.match(row('Average day-ahead price').cells[1].textContent, /€100\.00\/MWh/);
  assert.match(row('Wind and solar share').cells[1].textContent, /67%/);
  assert.equal(row('Generation').cells[1 + ids.indexOf('NL')].textContent, 'None for this day', 'a missing figure says why');
  assert.match(row('Measured net imports (physical flows)').cells[1].textContent, /GWh|Open the zone|Loading/);
  // spreads: France and Germany apart in 3 hours, France dearer
  const fd = T.euPairs(['FR', 'DE-LU'])[0];
  assert.equal(fd.apart, 3); assert.equal(fd.low, 'DE-LU'); assert.equal(fd.max, 50); assert.equal(fd.nb, true);
  const sh = T.euSpreadHours();
  assert.equal(sh.n, 5); assert.equal(sh.top.gap, 100, 'France at €150 against Spain and Portugal at €50');
  assert.match(text($('#euCmp')), /widest at .*€100\.00/);
  assert.ok(Math.abs(T.euVreH(T.getEU().Z['DE-LU'])[0] - 2 / 3) < 1e-9);
  // add and remove zones; the choice is remembered
  const add = $('#euCmpAdd'); add.value = 'ES'; add.dispatchEvent(new w.Event('change', {bubbles: true}));
  assert.ok(T.euCmpZones().includes('ES'));
  assert.ok(JSON.parse(w.localStorage.getItem('bmw_eucmp')).includes('ES'));
  $('#euCmp [data-eucdel="NL"]').click();
  assert.ok(!T.euCmpZones().includes('NL'));
  // the loaded day's summary is kept; an earlier day sits beside it
  const H = JSON.parse(w.localStorage.getItem('bmw_euhist'));
  assert.ok(H[EU_D]['DE-LU'], 'the loaded day is saved as a summary');
  assert.equal(H[EU_D]['DE-LU'].length, 8, 'averages and totals only, no hours');
  assert.match(text($('#euCmp')), /Against an earlier day/);
  assert.match(text($('#euCmp')), /€50\.00 → €100\.00/);
  // loading another day asks only for the zones compared, three requests each
  const before = calls.length, n = T.euCmpZones().length;
  await T.loadEuCmpDay('2026-11-29');
  assert.equal(calls.length - before, 3 * n);
  assert.ok(calls.slice(before).every(q => ['A44', 'A75', 'A65'].includes(q.documentType)));
  assert.ok(T.getEU().hist['2026-11-29']);
  // plain words for errors
  assert.match(T.euErrWords({code: 'BADKEY', message: 'x'}), /did not accept the token/);
  assert.match(T.euErrWords(new Error('HTTP 429 from ENTSO-E')), /Too many requests/);
  assert.match(T.euErrWords(new Error('HTTP 503 from ENTSO-E')), /problem at its end/);
  assert.doesNotMatch(text($('#euCmp')), /NaN|undefined/);
  assert.deepEqual(p.errors, []);
  w.close();
});

test('europe: a refused token stops the load and says so; a failed zone is named and logged', async () => {
  const bad = await openEurope({query: () => ({error: 'ENTSO-E did not accept the security token (HTTP 401). Check it on the Europe page.', code: 'BADKEY'})});
  await bad.until(() => /did not accept/.test(bad.text(bad.$('#euStatus'))));
  await bad.until(() => !bad.T.EU.busy);
  assert.ok(bad.calls.length < 45 * 3, 'stops early');
  assert.equal(bad.T.EU.Z, null);
  const some = await openEurope({query: (q, calls) => q.documentType === 'A75' && q.in_Domain === EIC.FR ? {error: 'HTTP 503 from ENTSO-E'} : fakeEntsoe(q, calls)});
  await some.until(() => /^Loaded/.test(some.text(some.$('#euStatus'))));
  assert.match(some.text(some.$('#euStatus')), /Did not load: France generation\. ENTSO-E's service had a problem at its end\. Load again to retry/);
  assert.ok(some.logs.some(l => /Europe: generation for France/.test(l)));
});

test('europe module: checks queries, reads ZIP files, treats "no matching data" as empty and keeps the token safe', async () => {
  assert.throws(() => europe.checkParams({documentType: 'A44', periodStart: '202611292300', periodEnd: '202611302300', securityToken: 'x'}), /not allowed/);
  assert.throws(() => europe.checkParams({documentType: 'A99', periodStart: '202611292300', periodEnd: '202611302300'}), /not allowed/);
  assert.throws(() => europe.checkParams({documentType: 'A44', in_Domain: 'a&b', periodStart: '202611292300', periodEnd: '202611302300'}), /Bad value/);
  // a ZIP with one deflated and one stored file
  const entry = (name, data, deflate) => {
    const body = deflate ? deflateRawSync(data) : data, n = Buffer.from(name), lh = Buffer.alloc(30), ch = Buffer.alloc(46);
    lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(deflate ? 8 : 0, 8); lh.writeUInt32LE(body.length, 18); lh.writeUInt32LE(data.length, 22); lh.writeUInt16LE(n.length, 26);
    ch.writeUInt32LE(0x02014b50, 0); ch.writeUInt16LE(deflate ? 8 : 0, 10); ch.writeUInt32LE(body.length, 20); ch.writeUInt32LE(data.length, 24); ch.writeUInt16LE(n.length, 28);
    return {local: Buffer.concat([lh, n, body]), central: ch, name: n};
  };
  const files = [entry('a.xml', Buffer.from('<a>first</a>'), true), entry('b.xml', Buffer.from('<b>second</b>'), false)];
  let off = 0; const locals = [], centrals = [];
  for (const f of files) { f.central.writeUInt32LE(off, 42); locals.push(f.local); centrals.push(Buffer.concat([f.central, f.name])); off += f.local.length; }
  const cd = Buffer.concat(centrals), end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(2, 8); end.writeUInt16LE(2, 10); end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(off, 16);
  const zip = Buffer.concat([...locals, cd, end]);
  assert.deepEqual(europe.unzip(zip).map(f => f.data.toString()), ['<a>first</a>', '<b>second</b>']);
  const q = {documentType: 'A85', controlArea_Domain: EIC.DE, periodStart: '202611292300', periodEnd: '202611302300'};
  const res = (status, body) => async url => { res.url = url; return {status, ok: status < 300, arrayBuffer: async () => body}; };
  assert.deepEqual((await europe.query(q, 'tok', {fetch: res(200, zip)})).texts, ['<a>first</a>', '<b>second</b>']);
  assert.match(res.url, /^https:\/\/web-api\.tp\.entsoe\.eu\/api\?securityToken=tok&documentType=A85&controlArea_Domain=10Y1001A1001A82H/);
  const ack = t => Buffer.from(`<Acknowledgement_MarketDocument><Reason><code>999</code><text>${t}</text></Reason></Acknowledgement_MarketDocument>`);
  assert.deepEqual(await europe.query(q, 'tok', {fetch: res(200, ack('No matching data found for Data item ...'))}), {texts: []});
  await assert.rejects(europe.query(q, 'tok', {fetch: res(400, ack('The amount of requested data exceeds allowed limit'))}), /ENTSO-E: The amount of requested data/);
  await assert.rejects(europe.query(q, 'tok', {fetch: res(401, Buffer.from('Unauthorized'))}), e => e.code === 'BADKEY');
  await assert.rejects(europe.query(q, '', {fetch: res(200, zip)}), e => e.code === 'NOKEY');
  // the token store: encrypted when Windows allows, refused if it doesn't look like a token
  const disk = {}, fs = {readFileSync: f => { if (!(f in disk)) throw Object.assign(new Error('no'), {code: 'ENOENT'}); return disk[f]; }, writeFileSync: (f, d) => { disk[f] = d; }, renameSync: (a, b) => { disk[b] = disk[a]; delete disk[a]; }, unlinkSync: f => { delete disk[f]; }};
  const safe = {isEncryptionAvailable: () => true, encryptString: s => Buffer.from([...s].reverse().join('')), decryptString: b => [...b.toString()].reverse().join('')};
  const st = europe.tokenStore(fs, 'k.json', safe), tok = 'abcdef12-3456-7890-abcd-ef1234567890';
  assert.equal(st.get(), '');
  st.set(tok);
  assert.ok(!disk['k.json'].includes(tok), 'not kept in plain text');
  assert.equal(st.get(), tok);
  assert.throws(() => st.set('not a token!'), /does not look like/);
  st.set('');
  assert.equal(st.get(), '');
});

/* ---------- Europe: open sources with no key ---------- */
const cetToday = () => new Intl.DateTimeFormat('en-CA', {timeZone: 'Europe/Brussels'}).format(Date.now());
function fakeOpenProxy(src, path, q, calls) {
  calls.push({src, path, q});
  if (src === 'energinet' && path === 'PowerSystemRightNow') return {json: {records: [{Minutes1UTC: '2026-12-06T18:27:00', CO2Emission: 131.8, ProductionGe100MW: 1400, ProductionLt100MW: 700, SolarPower: 50, OffshoreWindPower: 150, OnshoreWindPower: 100, Exchange_DK1_DE: -369, Exchange_DK1_NO: 1137, Exchange_DK2_SE: 1153, aFRR_ActivatedDK1: 36.5}]}};
  if (src === 'energinet' && path === 'ImbalancePrice') return {json: {records: [0, 1, 2, 3].map(i => ({TimeUTC: `${cetToday()}T0${i}:00:00`, PriceArea: 'DK1', SpotPriceEUR: 100 + i, ImbalancePriceEUR: i === 3 ? null : 150 + i}))}};
  return {error: 'unexpected'};
}
function fakeOpenDirect(url) {
  const today = cetToday();
  if (url.includes('ods162')) return {results: [0, 1, 2].map(i => ({datetime: `${today}T0${i}:00:00+00:00`, imbalanceprice: [120, 480, 90][i], marginalincrementalprice: [120, 480, 95][i], marginaldecrementalprice: 60, systemimbalance: -50}))};
  if (url.includes('ods169')) return {results: [{datetime: `${today}T02:59:00+00:00`, systemimbalance: -123.4}]};
  if (url.includes('eco2mix')) return {results: [0, 1].map(i => ({date_heure: `${today}T0${i}:00:00+00:00`, consommation: 60000 + i * 1000, prevision_j: 61000, taux_co2: 40, nucleaire: 45000, eolien: 3000, solaire: 0, hydraulique: 8000, gaz: 4000, charbon: 0, fioul: 100, bioenergies: 900, destockage_batterie: 10, ech_physiques: -9000, ech_comm_angleterre: -2000, ech_comm_espagne: 1500, ech_comm_italie: -3000, ech_comm_suisse: -2500, ech_comm_allemagne_belgique: -3000}))};
  if (url.includes('apidatos.ree.es')) return {included: [{type: 'Real', attributes: {values: [{value: 28000, datetime: `${today}T00:00:00.000+01:00`}, {value: 30000, datetime: `${today}T00:05:00.000+01:00`}]}}, {type: 'Forecasted', attributes: {values: [{value: 29000, datetime: `${today}T00:00:00.000+01:00`}, {value: 29500, datetime: `${today}T00:05:00.000+01:00`}, {value: 31000, datetime: `${today}T00:10:00.000+01:00`}]}}]};
  if (url.includes('smard.de')) {
    const t0 = Date.parse(`${today}T00:00:00+01:00`) - 3 * 864e5;
    if (url.includes('index_quarterhour')) return {timestamps: [t0 - 7 * 864e5, t0, Date.now() + 864e5]};
    const start = new Date(new Date().toLocaleString('en-US', {timeZone: 'Europe/Brussels'})).setHours(0, 0, 0, 0) - 0, base = Date.parse(`${today}T00:00:00Z`) - 3600e3;
    const q = n => Array.from({length: n}, (_, i) => base + i * 900e3);
    if (url.includes('/4169/')) return {series: q(8).map((t, i) => [t, 80 + i])};
    if (url.includes('/410/')) return {series: q(4).map(t => [t, 12000])};
    if (url.includes('/4067/')) return {series: [...q(4).map(t => [t, 2500]), [base + 4 * 900e3, null]]};
    if (url.includes('/4071/')) return {series: q(4).map(t => [t, 1000])};
    return {series: []};
  }
  return null;
}
const openExtras = async (opts = {}) => {
  const calls = [], entsoe = [];
  const p = await openPage({europe: true, open: fakeOpenDirect, bmw: opts.noDesktop ? undefined : () => ({europe: {
    status: async () => ({set: !!opts.key, encrypted: true}), setKey: async () => ({set: true}),
    query: async q => fakeEntsoe(q, entsoe), fetchJson: async (src, path, q) => fakeOpenProxy(src, path, q, calls)}}), seed: w => { w.localStorage.setItem('bmw_euzone', opts.zone || 'DE-LU'); }});
  p.$('#euDate').value = EU_D;
  p.$('#side [data-pg=europe]').click();
  return {...p, calls, entsoe};
};

test('europe without a token: live data, with no ENTSO-E calls, and Nord Pool said to be unavailable and never asked', async () => {
  const p = await openExtras(), {$, w, text, until, T, calls, entsoe} = p;
  await until(() => T.EX['DE-LU']?.nat?.data);
  assert.equal(entsoe.length, 0, 'no token, no ENTSO-E');
  assert.match(text($('#euStatus')), /need an ENTSO-E token/);
  // SMARD live panel for Germany: MWh per quarter-hour × 4 = MW
  const nat = text($('#euNat'));
  assert.match(nat, /From SMARD \(Bundesnetzagentur\), Germany and Luxembourg/);
  assert.match(nat, /Consumption \(grid load\) ?48,000 MW/);
  assert.match(nat, /Generating now ?Wind onshore ?10,000 MW ?Gas ?4,000 MW/);
  // the button has the live data to fetch again
  assert.equal(text($('#euGo')), 'Refresh live data');
  const was = T.EX['DE-LU'].nat;
  $('#euForm').dispatchEvent(new w.Event('submit', {cancelable: true, bubbles: true}));
  await until(() => T.EX['DE-LU'].nat !== was && T.EX['DE-LU'].nat.data);
  // Nord Pool's messages need its consent: said on the page, and nothing asks for them
  assert.match(text($('#euUmm')), /Nord Pool\): not available/);
  assert.match(text($('#euUmm').nextElementSibling), /written consent/);
  assert.equal(calls.filter(c => c.src !== 'energinet').length, 0);
  assert.ok(!T.PRODUCTS.some(x => x.id === 'eu-umm'), 'no data product');
  assert.ok(!T.DATASETS.some(x => x.id === 'eu-umm'), 'no dataset');
  T.openProduct('eu-live');
  assert.ok(T.pdata().S.length >= 2);
  for (const r of w.document.querySelectorAll('#prodBody table.schema tbody tr')) assert.ok(text(r.cells[3]).length > 5, `eu-live: ${text(r.cells[0])}`);
});

test('europe: an old link to Nord Pool\'s data product opens the Europe page, and a saved tile of it is dropped', async () => {
  const p = await openPage({url: 'http://localhost/?p=product&prod=eu-umm'});
  assert.equal(p.$('#pgEurope').hidden, false);
  assert.equal(p.$('#pgProduct').hidden, true);
  assert.equal(p.T.bldClean({product: 'eu-umm', table: 'summary', chart: 'bar', x: 'company', y: ['unplanned_mw']}), null);
  assert.deepEqual(p.errors, []);
  p.w.close();
});

test('europe live data: Denmark, Belgium, France and Spain from their system operators', async () => {
  const p = await openExtras({zone: 'DK1'}), {$, text, until, T, calls} = p;
  await until(() => T.EX.DK1?.nat?.data);
  const dk = text($('#euNat'));
  assert.match(dk, /Generation, latest minute ?2,400 MW/);
  assert.match(dk, /Imbalance price, latest published ?€152\.00\/MWh/);
  assert.match(dk, /Exchanges now ?Germany ?−369 MW ?Norway ?\+1,137 MW/);
  assert.doesNotMatch(dk, /Sweden/, "DK2's borders are left out of DK1");
  assert.match(calls.find(c => c.path === 'ImbalancePrice').q.filter, /"PriceArea":\["DK1"\]/);
  for (const [id, re] of [['BE', /System imbalance, latest minute ?−123 MW.*Highest imbalance price today ?€480\.00\/MWh/], ['FR', /Consumption ?61,000 MW.*Carbon intensity ?40 g CO₂\/kWh.*Physical exchanges ?9,000 MW out.*Nuclear ?45,000 MW.*Italy ?−3,000 MW/], ['ES', /Demand ?30,000 MW ?Forecast for this time: 29,500 MW \(\+500 MW\)/]]) {
    T.EU.sel = id; await T.loadNat(id); T.euSelect(id);
    assert.match(text($('#euNat')), re, id);
  }
  // a zone with no national source says so
  T.euSelect('PL');
  assert.match(text($('#euNat')), /No national live source is connected for this zone yet/);
});

test('europe in a browser copy: live data from sources that allow it, and Energinet named as needing the desktop app', async () => {
  const p = await openExtras({noDesktop: true, zone: 'BE'}), {$, text, until, T} = p;
  await until(() => T.EX.BE?.nat?.data);
  assert.match(text($('#euNat')), /From Elia/);
  T.euSelect('DK1');
  await until(() => T.EX.DK1?.nat?.err);
  assert.match(text($('#euNat')), /This source needs the desktop app/);
});

test('europe module: open sources are limited to their hosts, paths and parameters', () => {
  assert.equal(europe.openUrl('energinet', 'ImbalancePrice', {limit: '5', filter: '{"PriceArea":["DK1"]}'}), 'https://api.energidataservice.dk/dataset/ImbalancePrice?limit=5&filter=%7B%22PriceArea%22%3A%5B%22DK1%22%5D%7D');
  assert.throws(() => europe.openUrl('energinet', 'SomethingElse'), /not allowed/);
  assert.throws(() => europe.openUrl('elsewhere', 'messages'), /not allowed/);
  assert.throws(() => europe.openUrl('energinet', 'ImbalancePrice', {token: 'x'}), /not allowed/);
  assert.throws(() => europe.openUrl('energinet', 'ImbalancePrice', {filter: 'a\nb'}), /Bad value/);
  assert.throws(() => europe.openUrl('umm', 'messages', {}), /not allowed/, 'Nord Pool has not agreed to its messages being shown');
});

/* ---------- Europe: sources that need the user's own key (phase 3) ---------- */
import {sync as syncEuOwners} from '../scripts/sync-eu-owners.mjs';
const T0 = Math.floor(Date.now() / 900e3) * 900e3 - 900e3;
const fgPts = (id, vals) => vals.map((value, i) => ({datasetId: id, startTime: new Date(T0 + i * 180e3).toISOString(), endTime: new Date(T0 + (i + 1) * 180e3).toISOString(), value}));
const RD_CSV = ['BEGINN_DATUM;BEGINN_UHRZEIT;ZEITZONE_VON;ENDE_DATUM;ENDE_UHRZEIT;ZEITZONE_BIS;GRUND_DER_MASSNAHME;RICHTUNG;MITTLERE_LEISTUNG_MW;MAXIMALE_LEISTUNG_MW;GESAMTE_ARBEIT_MWH;ANWEISENDER_UENB;ANFORDERNDER_UENB;BETROFFENE_ANLAGE;PRIMAERENERGIEART',
  '30.11.2026;06:00;UTC;30.11.2026;10:00;UTC;Strombedingter Redispatch;Wirkleistungseinspeisung reduzieren;250,5;300;1.002;TenneT DE;TenneT DE;Kraftwerk Jänschwalde;Braunkohle',
  '30.11.2026;06:00;UTC;30.11.2026;10:00;UTC;Strombedingter Redispatch;Wirkleistungseinspeisung erhöhen;200;200;800;Amprion;TenneT DE;Gersteinwerk;Erdgas',
  '30.11.2026;22:00;UTC;01.12.2026;02:00;UTC;Spannungsbedingter Redispatch;Wirkleistungseinspeisung erhöhen;100;100;400;50Hertz;50Hertz;Some Plant;Steinkohle',
  '01.12.2026;05:00;UTC;01.12.2026;06:00;UTC;Strombedingter Redispatch;Wirkleistungseinspeisung erhöhen;100;100;100;50Hertz;50Hertz;Later Plant;Erdgas'].join('\r\n');
function fakeKeyed(src, path, q, calls, keys) {
  calls.push({src, path, q});
  if (!keys[src]) return {error: `No key saved for ${src}`, code: 'NOKEY'};
  if (src === 'fingrid') return {json: {data: [...fgPts(192, [9000, 9100]), ...fgPts(193, [10000, 10500]), ...fgPts(181, [3000]), ...fgPts(188, [4000]), ...fgPts(191, [1500]), ...fgPts(319, [55.5]), ...fgPts(87, [-800]), ...fgPts(180, [600])]}};
  if (src === 'tennet' && path === 'settlement-prices') return {text: '"Timeinterval Start Loc","Timeinterval End Loc","Isp","Currency Unit Name","Price Measurement Unit Name","Incident Reserve Up","Incident Reserve Down","Price Dispatch Up","Price Dispatch Down","Price Shortage","Price Surplus","Regulation State","Regulating Condition"\n' +
    [[100, 100, 1], [450.5, 450.5, 2], [80, 70, -1]].map(([a, b, s], i) => `"x","y",${i + 1},"EUR","MWH","","","","",${a},${b},${s},""`).join('\n')};
  if (src === 'tennet') return {text: 'Timeinterval Start Utc,Timeinterval End Utc,Isp,Power In Activated Afrr,Power Out Activated Afrr,Mid Price\n2026-12-06T18:00:00Z,2026-12-06T18:00:12Z,73,120,0,90\n'};
  if (src === 'ntp') return {text: RD_CSV};
  return {error: 'unexpected'};
}
const openKeyed = async (opts = {}) => {
  const calls = [], saved = [], keys = {...(opts.keys || {})};
  const p = await openPage({europe: true, open: fakeOpenDirect, bmw: () => ({europe: {
    status: async () => ({set: false, encrypted: true}), setKey: async () => ({set: true}), query: async () => ({texts: []}),
    fetchJson: async (src, path, q) => fakeOpenProxy(src, path, q, []),
    keys: async () => ({fingrid: !!keys.fingrid, tennet: !!keys.tennet, ntp: !!keys.ntp, encrypted: true}),
    setKeys: async (src, vals) => { saved.push([src, vals]); keys[src] = !!vals; return {fingrid: !!keys.fingrid, tennet: !!keys.tennet, ntp: !!keys.ntp, encrypted: true}; },
    fetchKeyed: async (src, path, q) => fakeKeyed(src, path, q, calls, keys)}}), seed: w => { w.localStorage.setItem('bmw_euzone', opts.zone || 'FI'); }});
  p.$('#euDate').value = EU_D;
  p.$('#side [data-pg=europe]').click();
  return {...p, calls, saved};
};

test('europe keys: Finland from Fingrid and the Netherlands from TenneT', async () => {
  const p = await openKeyed({keys: {fingrid: true, tennet: true}}), {$, text, until, T, calls} = p;
  await until(() => T.EX.FI?.nat?.data);
  const fi = text($('#euNat'));
  assert.match(fi, /From Fingrid Open Data, Finland/);
  assert.match(fi, /Generation ?9,100 MW/);
  assert.match(fi, /Consumption ?10,500 MW ?Importing about 1,400 MW/);
  assert.match(fi, /Imbalance price ?€55\.50\/MWh/);
  assert.match(fi, /Generating now ?Nuclear ?4,000 MW ?Wind ?3,000 MW ?Hydro ?1,500 MW ?Other \(combined heat and power, solar and the rest\) ?600 MW/);
  assert.match(fi, /Sweden \(SE1\) ?\+800 MW.*Estonia ?−600 MW/, 'flipped so above zero is into Finland');
  const fq = calls.find(c => c.src === 'fingrid').q;
  assert.equal(calls.filter(c => c.src === 'fingrid').length, 1, 'one request for every dataset');
  assert.match(fq.datasets, /^192,193,/);
  assert.match(fq.startTime, /Z$/);
  T.euSelect('NL');
  await until(() => T.EX.NL?.nat?.data);
  const nl = text($('#euNat'));
  assert.match(nl, /From TenneT, the Netherlands/);
  assert.match(nl, /Imbalance price, latest quarter-hour ?€80\.00 short, €70\.00 long \/MWh ?From 00:30; the grid needed turn down/);
  assert.match(nl, /Highest imbalance price today ?€450\.50\/MWh/);
  assert.match(nl, /Quarter-hours so far ?1 up, 1 down, 1 both/);
  assert.match(nl, /Automatic reserve \(aFRR\) in use now ?120 MW up, 0 MW down/);
  const d = cetToday().split('-');
  assert.equal(calls.find(c => c.path === 'settlement-prices').q.date_from, `${d[2]}-${d[1]}-${d[0]} 00:00:00`);
  assert.equal(p.logs.length, 0, p.logs.join('\n'));
});

test('europe keys: German redispatch by power station, with owner groups and the day cut at midnight', async () => {
  const p = await openKeyed({zone: 'DE-LU', keys: {ntp: true}}), {$, w, text, until, T, calls} = p;
  await until(() => T.EX['DE-LU']?.rd?.rows);
  const q = calls.find(c => c.src === 'ntp').q;
  assert.deepEqual({...q}, {from: '2026-11-29T23:00:00', to: '2026-11-30T23:00:00'});
  assert.equal($('#euRdWrap').hidden, false);
  const rd = text($('#euRd'));
  assert.match(rd, /3 instructions, 1,002 MWh down and 900 MWh up/);
  assert.match(rd, /Kraftwerk Jänschwalde ?LEAG ?Lignite ?1,002 MWh ?– ?1 ?TenneT DE/);
  assert.match(rd, /Gersteinwerk ?RWE ?Gas ?– ?800 MWh/);
  assert.match(rd, /Some Plant ?– ?Hard coal ?– ?100 MWh/, 'a quarter of the instruction falls inside the day');
  assert.doesNotMatch(rd, /Later Plant/);
  assert.match(text($('#euWhy')), /Redispatch: the grid operators turned plants down by 1,002 MWh and up by 900 MWh in 3 instructions, mostly for grid congestion; the most at Kraftwerk Jänschwalde \(LEAG\), 1,002 MWh/);
  T.openProduct('eu-redispatch');
  assert.deepEqual(Array.from(T.pdata().S, r => [r.plant, r.owner_group, r.down_mwh, r.up_mwh]), [['Kraftwerk Jänschwalde', 'LEAG', 1002, 0], ['Gersteinwerk', 'RWE', 0, 800], ['Some Plant', '', 0, 100]]);
  assert.equal(T.pdata().D[2].reason, 'Voltage support');
  for (const r of w.document.querySelectorAll('#prodBody table.schema tbody tr')) assert.ok(text(r.cells[3]).length > 5, text(r.cells[0]));
  // other zones don't show it
  T.euSelect('FR');
  assert.equal($('#euRdWrap').hidden, true);
});

test('europe keys: without keys each panel says which free key it needs; saving one loads it', async () => {
  const p = await openKeyed({zone: 'FI'}), {$, text, until, T, calls, saved} = p;
  await until(() => T.EX.FI?.nat?.err);
  assert.match(text($('#euNat')), /Needs a free Fingrid key: add it under “Keys for national sources”/);
  assert.match(text($('#euKeys')), /Keys for national sources \(optional, free\)/);
  assert.equal(p.logs.length, 0, 'a missing key is not an error');
  const f = $('#euKeys form[data-ksrc=fingrid]');
  f.elements.key.value = 'abc123def456';
  f.dispatchEvent(new p.w.Event('submit', {bubbles: true, cancelable: true}));
  await until(() => T.EX.FI?.nat?.data);
  assert.equal(JSON.stringify(saved[0]), JSON.stringify(['fingrid', {key: 'abc123def456'}]));
  assert.match(text($('#euKeys')), /Fingrid key saved/);
  assert.match(text($('#euKeys')), /: Fingrid saved/);
  T.euSelect('DE-LU');
  await until(() => T.EX['DE-LU']?.rd?.err);
  assert.match(text($('#euRd')), /Needs a free Netztransparenz key/);
  assert.ok(calls.some(c => c.src === 'ntp'));
});

test('europe owner map: in step with data/eu-owners.csv, matching companies and plants', async () => {
  const r = syncEuOwners();
  assert.equal(r.changed, false, 'run npm run eu-owners');
  assert.deepEqual(r.problems, []);
  const {T} = await openPage({europe: true});
  for (const [n, k, g] of [['Electrabel SA', 'company', 'ENGIE'], ['ČEZ, a. s.', 'company', 'ČEZ'], ['Ørsted Bioenergy & Thermal Power A/S', 'company', 'Ørsted'], ['NUCS', 'company', 'Nordic grid operators'], ['Kraftwerk Jänschwalde', 'plant', 'LEAG'], ['RWE Power AG Block K', 'plant', 'RWE'], ['FLAMANVILLE 3', 'plant', 'EDF']]) assert.equal(T.euOwner(n, k)?.g, g, n);
  assert.equal(T.euOwner('Fjernvarme Fyn'), null);
  assert.equal(T.euOwner('Tihange 1', 'company'), null, 'plant names are only matched as plants');
});

test('europe module: keyed sources keep to their hosts, send each key only to its own source and reuse the sign-in', async () => {
  assert.equal(europe.keyedUrl('ntp', 'redispatch', {from: '2026-11-29T23:00:00', to: '2026-11-30T23:00:00'}), 'https://ds.netztransparenz.de/api/v1/data/redispatch/2026-11-29T23:00:00/2026-11-30T23:00:00');
  assert.throws(() => europe.keyedUrl('ntp', 'redispatch', {from: '2026-11-29', to: 'x'}), /yyyy-MM-dd/);
  assert.throws(() => europe.keyedUrl('ntp', '../secret', {}), /not allowed/);
  assert.throws(() => europe.keyedUrl('tennet', 'settlement-prices', {apikey: 'x'}), /not allowed/);
  assert.equal(europe.keyedUrl('tennet', 'settlement-prices', {date_from: '30-11-2026 00:00:00'}), 'https://api.tennet.eu/publications/v1/settlement-prices?date_from=30-11-2026+00%3A00%3A00');
  // the store: encrypted, per source, both parts needed for Netztransparenz
  const files = {}, fs = {readFileSync: f => { if (!(f in files)) throw Object.assign(new Error('no'), {code: 'ENOENT'}); return files[f]; }, writeFileSync: (f, d) => { files[f] = d; }, renameSync: (a, b) => { files[b] = files[a]; delete files[a]; }};
  const safe = {isEncryptionAvailable: () => true, encryptString: s => Buffer.from('E' + s), decryptString: b => b.toString().slice(1)};
  const ks = europe.keyStore(fs, 'keys.json', safe);
  assert.deepEqual(ks.status(), {fingrid: false, tennet: false, ntp: false, encrypted: true});
  ks.set('fingrid', {key: 'fingrid-key-123'});
  ks.set('ntp', {id: 'client-id-1', secret: 'client-secret-1'});
  assert.doesNotMatch(files['keys.json'], /fingrid-key-123|client-secret-1/, 'not kept in plain text');
  assert.deepEqual(ks.get('ntp'), {id: 'client-id-1', secret: 'client-secret-1'});
  assert.throws(() => ks.set('tennet', {key: 'bad key with spaces'}), /does not look like a key/);
  assert.throws(() => ks.set('ntp', {id: 'client-id-1'}), /does not look like a key/);
  ks.set('fingrid', null);
  assert.equal(ks.get('fingrid'), null);
  // the fetcher: token once, keys only where they belong
  const seen = [];
  const fetch = async (url, o = {}) => {
    seen.push({url, o});
    if (url.includes('identity.netztransparenz')) return {ok: true, status: 200, json: async () => ({access_token: 'tok', expires_in: 3600})};
    return {ok: true, status: 200, text: async () => 'A;B\n1;2', json: async () => ({data: []})};
  };
  const get = europe.keyedFetcher(ks, {fetch});
  const q = {from: '2026-11-29T23:00:00', to: '2026-11-30T23:00:00'};
  assert.equal((await get('ntp', 'redispatch', q)).text, 'A;B\n1;2');
  await get('ntp', 'redispatch', q);
  assert.equal(seen.filter(s => s.url.includes('identity')).length, 1, 'signs in once');
  assert.match(seen[0].o.body, /grant_type=client_credentials&client_id=client-id-1&client_secret=client-secret-1/);
  assert.equal(seen[1].o.headers.authorization, 'Bearer tok');
  await assert.rejects(get('fingrid', 'data', {}), e => e.code === 'NOKEY');
  ks.set('tennet', {key: 'tennet-key-123'});
  await get('tennet', 'settlement-prices', {});
  const t = seen.at(-1);
  assert.equal(t.o.headers.apikey, 'tennet-key-123');
  assert.equal(t.o.headers.authorization, undefined);
  const refuse = europe.keyedFetcher(ks, {fetch: async () => ({ok: false, status: 401})});
  await assert.rejects(refuse('tennet', 'settlement-prices', {}), e => e.code === 'BADKEY');
});

/* ---------- browser copy: the ConstraintIQ proxy ---------- */
const proxy = createRequire(import.meta.url)('../proxy.js');
// a fake internet behind the proxy: ENTSO-E answers from fakeEntsoe, Energinet and Fingrid from their fakes
function fakeUpstream(seen) {
  return async (url, o = {}) => {
    const u = new URL(url);
    seen.push({host: u.host, url: String(url), headers: o.headers || {}});
    const res = (body, status = 200) => new Response(typeof body === 'string' ? body : JSON.stringify(body), {status});
    if (u.host === 'web-api.tp.entsoe.eu') {
      const q = Object.fromEntries(u.searchParams); delete q.securityToken;
      const r = fakeEntsoe(q, []);
      return res(r.texts.length ? r.texts[0] : '<Acknowledgement_MarketDocument><Reason><text>No matching data found</text></Reason></Acknowledgement_MarketDocument>');
    }
    if (u.host === 'api.energidataservice.dk') return res(fakeOpenProxy('energinet', u.pathname.split('/').pop(), {}, []).json);
    if (u.host === 'data.fingrid.fi') return res(fakeKeyed('fingrid', 'data', {}, [], {fingrid: true}).json);
    return res('not found', 404);
  };
}
const viaProxy = (seen, origin, origins) => async (url, init) => {
  const r = await proxy.handle(new Request(url, {method: init.method || 'GET', headers: {origin, ...(init.headers || {})}, body: init.body}), {fetch: fakeUpstream(seen), origins});
  return {ok: r.ok, status: r.status, json: () => r.json()};
};

test('browser copy: on localhost the Europe page finds the proxy and works as in the app, with the token kept for the tab, or in the browser if asked', async () => {
  const seen = [];
  const p = await openPage({europe: true, url: 'http://localhost:8787/', open: fakeOpenDirect, proxy: viaProxy(seen, 'http://localhost:8787'), seed: w => { w.localStorage.setItem('bmw_euzone', 'FI'); }});
  const {$, w, text, until, T} = p;
  $('#euDate').value = EU_D;
  $('#side [data-pg=europe]').click();
  await until(() => w.bmw?.europe?.web && /free ENTSO-E security token/.test(text($('#euKey'))));
  assert.match(text($('#euKey')), /passes it to ENTSO-E alone.*Remember on this device.*not encrypted/);
  assert.match(text($('#euKey')), /Using the ConstraintIQ proxy at http:\/\/localhost:8787/);
  // Energinet goes through the proxy, with no token needed
  T.euSelect('DK1');
  await until(() => T.EX.DK1?.nat?.data);
  assert.ok(seen.some(s => s.host === 'api.energidataservice.dk'));
  T.euSelect('FI');
  // the token: checked, kept in localStorage when asked, sent to ENTSO-E through the proxy
  $('#euKeyIn').value = 'short';
  $('#euKeyForm').dispatchEvent(new w.Event('submit', {cancelable: true, bubbles: true}));
  await until(() => /does not look like/.test(text($('#euKey'))));
  assert.equal($('#euKeyRem').checked, false, 'forgotten by default');
  $('#euKeyRem').checked = true; $('#euKeyIn').value = 'abcdef12-3456-7890-abcd-ef1234567890';
  $('#euKeyForm').dispatchEvent(new w.Event('submit', {cancelable: true, bubbles: true}));
  await until(() => /^Loaded/.test(text($('#euStatus'))), 20000);
  assert.equal(w.localStorage.getItem('bmw_entsoe'), 'abcdef12-3456-7890-abcd-ef1234567890');
  assert.match(text($('#euKey')), /token saved in this browser/);
  assert.ok(T.euSum('DE-LU').avg > 0, 'German prices through the proxy');
  const ent = seen.filter(s => s.host === 'web-api.tp.entsoe.eu');
  assert.ok(ent.length > 40 && ent.every(s => s.url.includes('securityToken=abcdef12-')));
  // a Fingrid key: kept for the tab and sent only to Fingrid
  const f = $('#euKeys form[data-ksrc=fingrid]');
  f.elements.key.value = 'fingrid-key-123456';
  f.dispatchEvent(new w.Event('submit', {cancelable: true, bubbles: true}));
  await until(() => T.EX.FI?.nat?.data);
  assert.match(text($('#euNat')), /From Fingrid Open Data, Finland/);
  assert.match(text($('#euKeys')), /saved for this tab/);
  assert.deepEqual(JSON.parse(w.sessionStorage.getItem('bmw_eukeys')), {fingrid: {key: 'fingrid-key-123456'}});
  assert.equal(w.localStorage.getItem('bmw_eukeys'), null, 'not remembered unless asked');
  assert.ok(seen.filter(s => JSON.stringify(s).includes('fingrid-key-123456')).every(s => s.host === 'data.fingrid.fi'));
  // saved again without the tick, the token is kept for this tab only
  $('#euKeyIn').value = 'session12-3456-7890-abcd-ef1234567890';
  $('#euKeyForm').dispatchEvent(new w.Event('submit', {cancelable: true, bubbles: true}));
  await until(() => /for this tab only/.test(text($('#euKey'))));
  assert.equal(w.sessionStorage.getItem('bmw_entsoe'), 'session12-3456-7890-abcd-ef1234567890');
  assert.equal(w.localStorage.getItem('bmw_entsoe'), null, 'not kept after the tab closes');
  // a national key remembered beside one kept for the tab; clearing takes every key, wherever it is kept
  await w.bmw.europe.setKeys('tennet', {key: 'tennet-key-123456'}, {remember: true});
  assert.deepEqual(JSON.parse(w.localStorage.getItem('bmw_eukeys')), {tennet: {key: 'tennet-key-123456'}});
  assert.deepEqual(JSON.parse(JSON.stringify((await w.bmw.europe.keys()).session)), {fingrid: true, tennet: false, ntp: false});
  w.localStorage.setItem('bmw_aikey', 'sk-ant-test-remembered-0123');
  $('#euKeys [data-clearkeys]').click();
  await until(() => /All saved keys cleared/.test(text($('#euKey'))));
  for (const k of ['bmw_entsoe', 'bmw_eukeys', 'bmw_aikey']) { assert.equal(w.localStorage.getItem(k), null, k); assert.equal(w.sessionStorage.getItem(k), null, k); }
  assert.equal(T.EU.key.set, false); assert.equal(T.EU.keys.fingrid, false);
  assert.match(text($('#abKeysMsg')), /cleared/);
  // cleared in another tab: this one lets go of its own too
  await w.bmw.europe.setKey('session12-3456-7890-abcd-ef1234567890');
  w.dispatchEvent(new w.StorageEvent('storage', {key: 'bmw_keysclr', newValue: '1'}));
  assert.equal(w.sessionStorage.getItem('bmw_entsoe'), null);
  await until(() => /cleared in another tab/.test(text($('#euKey'))));
  assert.equal(p.errors.length, 0, p.errors.join('\n'));
});

test('browser copy: elsewhere the page asks for a proxy address, remembers it and can forget it', async () => {
  const seen = [];
  // as on a plain file host: the page's own address has no proxy (the page tries it, quietly), the Worker's has
  const via = viaProxy(seen, 'https://copy.example', 'https://copy.example');
  const p = await openPage({europe: true, url: 'https://copy.example/', open: fakeOpenDirect, proxy: (url, init) => url.startsWith('https://copy.example/') ? Promise.resolve({ok: false, status: 404, json: async () => { throw new Error('not JSON'); }}) : via(url, init)});
  const {$, w, text, until} = p;
  $('#side [data-pg=europe]').click();
  await until(() => $('#euProxyForm'));
  assert.equal(w.bmw, undefined, 'no proxy at the address the page came from');
  $('#euProxyIn').value = 'not a url';
  $('#euProxyForm').dispatchEvent(new w.Event('submit', {cancelable: true, bubbles: true}));
  await until(() => /Give the proxy's address/.test(text($('#euKey'))));
  $('#euProxyIn').value = 'https://constraintiq-proxy.example.workers.dev/';
  $('#euProxyForm').dispatchEvent(new w.Event('submit', {cancelable: true, bubbles: true}));
  await until(() => w.bmw?.europe?.web && /free ENTSO-E security token/.test(text($('#euKey'))));
  assert.equal(w.localStorage.getItem('bmw_proxy'), 'https://constraintiq-proxy.example.workers.dev');
  $('#euProxyDel').click();
  await until(() => $('#euProxyForm'));
  assert.equal(w.localStorage.getItem('bmw_proxy'), null);
  assert.equal(w.bmw, undefined);
});

test('proxy: only allowed pages, only allowed requests, stores nothing and passes each key to its own source', async () => {
  const seen = [], fetch = fakeUpstream(seen);
  const call = (route, body, origin = 'http://localhost:8787', method = 'POST') => proxy.handle(new Request('http://localhost:8787/proxy/' + route, {method, headers: {origin}, body: body && JSON.stringify(body)}), {fetch});
  assert.deepEqual(await (await call('ping', null, undefined, 'GET')).json(), {ok: true, v: 1});
  const pre = await call('entsoe', null, 'http://localhost:5555', 'OPTIONS');
  assert.equal(pre.status, 204);
  assert.equal(pre.headers.get('access-control-allow-origin'), 'http://localhost:5555');
  const evil = await call('open', {src: 'energinet', path: 'ImbalancePrice', q: {}}, 'https://evil.example');
  assert.equal(evil.status, 403);
  assert.equal(seen.length, 0);
  assert.ok(proxy.allowed('https://my.example', 'https://my.example, https://other.example'));
  // ENTSO-E: no token, a bad token, a parameter outside the list
  assert.equal((await (await call('entsoe', {params: {documentType: 'A44'}})).json()).code, 'NOKEY');
  assert.equal((await (await call('entsoe', {params: {}, token: 'x"&url=evil'})).json()).code, 'BADKEY');
  assert.match((await (await call('entsoe', {token: 'abcdef12-3456-7890-abcd-ef1234567890', params: {documentType: 'A44', securityToken: 'x', periodStart: '202611292300', periodEnd: '202611302300'}})).json()).error, /not allowed/);
  // open sources keep to their allow-list
  assert.match((await (await call('open', {src: 'evil', path: 'x'})).json()).error, /not allowed/);
  assert.equal((await (await call('open', {src: 'energinet', path: 'ImbalancePrice', q: {limit: '5'}})).json()).json.records.length, 4);
  const n0 = seen.length;
  assert.match((await (await call('open', {src: 'umm', path: 'messages', q: {Limit: '5'}})).json()).error, /not allowed/);
  assert.equal(seen.length, n0, 'Nord Pool is never asked');
  // keyed: no key, a key for another source, and the right one
  assert.equal((await (await call('keyed', {src: 'fingrid', path: 'data', q: {datasets: '192'}})).json()).code, 'NOKEY');
  assert.equal((await (await call('keyed', {src: 'fingrid', path: 'data', q: {datasets: '192'}, key: {id: 'a', secret: 'b'}})).json()).code, 'NOKEY');
  const ok = await (await call('keyed', {src: 'fingrid', path: 'data', q: {datasets: '192'}, key: {key: 'fingrid-key-123456'}})).json();
  assert.ok(ok.json.data.length > 0);
  assert.equal(seen.at(-1).headers['x-api-key'], 'fingrid-key-123456');
  assert.equal((await (await call('nowhere', {})).json()).error, 'Unknown route');
  // a name every object has is not a source, a large body is refused, and so is one that isn't an object
  for (const src of ['constructor', '__proto__', 'toString', ['energinet']]) for (const route of ['open', 'keyed']) assert.match((await (await call(route, {src, path: 'x', key: {key: 'fingrid-key-123456'}})).json()).error, /not allowed/, route + ' ' + src);
  const n = seen.length;
  assert.equal((await call('open', {src: 'energinet', path: 'ImbalancePrice', q: {limit: '5'}, pad: 'x'.repeat(40000)})).status, 413);
  assert.equal((await call('open', 'text')).status, 400);
  assert.equal(seen.length, n);
});

test('proxy: on the live site only its own pages may use it, not pages on localhost or the old GitHub copy', async () => {
  const seen = [], fetch = fakeUpstream(seen);
  const ask = (origin, o = {}) => proxy.handle(new Request('https://constraintiq.uk/proxy/open', {method: 'POST', headers: {origin}, body: JSON.stringify({src: 'energinet', path: 'ImbalancePrice'})}), {fetch, ...o});
  assert.equal((await ask('https://constraintiq.uk')).status, 200);
  for (const o of ['http://localhost:5555', 'http://127.0.0.1:3000', 'https://neyroudhuw-tech.github.io', 'null']) { const r = await ask(o); assert.equal(r.status, 403, o); assert.equal(r.headers.get('access-control-allow-origin'), null, o); }
  assert.equal((await ask('http://localhost:8787', {local: true})).status, 200, 'wrangler dev');
  assert.equal(seen.length, 2);
});

test('proxy: each visitor has their own share, so one cannot hold up another', async () => {
  const slow = [], fetch = (url, o) => new Promise(ok => slow.push(() => ok(new Response('{"data":[]}'))));
  const ask = who => proxy.handle(new Request('https://constraintiq.uk/proxy/keyed', {method: 'POST', body: JSON.stringify({src: 'fingrid', path: 'data', q: {datasets: '192'}, key: {key: 'fingrid-key-123456'}})}), {fetch, who});
  const a = [ask('a'), ask('a'), ask('a')], tick = ms => new Promise(f => setTimeout(f, ms));
  await tick(60);
  assert.equal(slow.length, 1, 'one at a time for each visitor');
  const b = ask('b');
  await tick(20);
  assert.equal(slow.length, 2, 'the second visitor does not wait for the first');
  slow[1](); assert.equal((await b).status, 200);
  for (let i = 0; i < 3; i++) { const k = [0, 2, 3][i]; for (let t = 0; t < 50 && !slow[k]; t++) await tick(20); slow[k](); }
  for (const r of await Promise.all(a)) assert.deepEqual(await r.json(), {json: {data: []}});
  // in turn, with a cap on the queue, and a failed call gives its place back
  const g = proxy.gate(100, 1, 2), order = [];
  const job = i => g(async () => { order.push(i); await tick(10); if (i === 1) throw new Error('failed'); });
  const res = await Promise.allSettled([job(1), job(2), job(3), job(4)]);
  assert.deepEqual(order, [1, 2, 3]);
  assert.equal(res[3].reason.code, 'RATE');
  // an IPv6 visitor is their network, however it is written
  assert.equal(proxy.visitor('203.0.113.9'), '203.0.113.9');
  assert.equal(proxy.visitor('2001:db8:1:2:aaaa::1'), proxy.visitor('2001:0DB8:0001:0002:0:0:0:5'));
  assert.notEqual(proxy.visitor('2001:db8:1:2::1'), proxy.visitor('2001:db8:1:3::1'));
  assert.equal(proxy.visitor('2001:db8::1'), '2001:db8:0:0::/64');
});

test('proxy: a source cannot send a key on to another address, or a ZIP that unpacks without end', async () => {
  const eu = createRequire(import.meta.url)('../europe.js'), zlib = createRequire(import.meta.url)('node:zlib');
  const hops = [], keys = {get: () => ({key: 'fingrid-key-123456'})};
  const to = loc => async (url, o) => { hops.push([url, o.redirect]); return hops.length === 1 ? new Response(null, {status: 302, headers: {location: loc}}) : new Response('{"data":[]}'); };
  await assert.rejects(eu.keyedFetcher(keys, {fetch: to('https://evil.example/x')})('fingrid', 'data', {}), /another address/);
  assert.equal(hops.length, 1, 'neither followed nor tried again'); assert.equal(hops[0][1], 'manual');
  hops.length = 0;
  await assert.rejects(eu.openJson('energinet', 'ImbalancePrice', {}, {fetch: to('http://api.energidataservice.dk/dataset/ImbalancePrice')}), /another address/);
  hops.length = 0;
  assert.deepEqual(await eu.openJson('energinet', 'ImbalancePrice', {}, {fetch: to('/dataset/ImbalancePrice/')}), {json: {data: []}});
  assert.equal(hops[1][0], 'https://api.energidataservice.dk/dataset/ImbalancePrice/', 'the same address is followed');
  hops.length = 0;
  await assert.rejects(eu.query({documentType: 'A44', periodStart: '202611292300', periodEnd: '202611302300'}, 'abcdef12-3456-7890', {fetch: to('https://evil.example/')}), e => /another address/.test(e.message) && !/abcdef12/.test(e.message));
  // one deflated file of 1 MB of zeros
  const raw = zlib.deflateRawSync(Buffer.alloc(1e6)), name = Buffer.from('a.xml'), loc = Buffer.alloc(30), cen = Buffer.alloc(46), end = Buffer.alloc(22);
  loc.writeUInt32LE(0x04034b50); loc.writeUInt16LE(5, 26);
  cen.writeUInt32LE(0x02014b50); cen.writeUInt16LE(8, 10); cen.writeUInt32LE(raw.length, 20); cen.writeUInt16LE(5, 28);
  end.writeUInt32LE(0x06054b50); end.writeUInt16LE(1, 10); end.writeUInt32LE(35 + raw.length, 16);
  const zip = Buffer.concat([loc, name, raw, cen, name, end]);
  assert.equal(eu.unzip(zip)[0].data.length, 1e6);
  assert.throws(() => eu.unzip(zip, 1e5), /too large/);
});

test('npm run web serves the page and the proxy, and nothing outside app/', async () => {
  const {server} = await import('../scripts/serve.mjs');
  const s = server();
  await new Promise(r => s.listen(0, '127.0.0.1', r));
  const base = 'http://127.0.0.1:' + s.address().port;
  try {
    const page = await fetch(base + '/');
    assert.equal(page.status, 200);
    assert.match(page.headers.get('content-type'), /text\/html/);
    assert.match(await page.text(), /ConstraintIQ/);
    assert.equal((await fetch(base + '/fonts/' + readdirSync(new URL('../app/fonts/', import.meta.url)).find(f => f.endsWith('.woff2')))).headers.get('content-type'), 'font/woff2');
    assert.notEqual((await fetch(base + '/..%2Fpackage.json')).status, 200);
    assert.notEqual((await fetch(base + '/%2e%2e/package.json')).status, 200);
    assert.deepEqual(await (await fetch(base + '/proxy/ping')).json(), {ok: true, v: 1});
  } finally { s.close(); }
});

test('content policy: only the page\'s own scripts run, and the fingerprints are up to date', async () => {
  const {fingerprint, withFingerprints} = await import('../scripts/sync-csp.mjs');
  const {next, prints} = withFingerprints(html);
  assert.equal(next, html, 'a script in app/index.html changed: run npm run csp, or the page will not work at all');
  assert.equal(prints.length, 4);
  const csp = Object.fromEntries(html.match(/<meta http-equiv="Content-Security-Policy" content="([^"]*)"/)[1].split(';').map(d => d.trim().split(/\s+/)).map(([k, ...v]) => [k, v]));
  assert.deepEqual(csp['script-src'], [...prints, 'https://www.googletagmanager.com/gtag/js'], 'no unsafe-inline or unsafe-eval, and one script from elsewhere, by its exact path');
  assert.deepEqual(csp['script-src-attr'], ["'none'"]);
  assert.deepEqual(csp['object-src'], ["'none'"]);
  // no wildcard hosts, which anyone could register an address under
  assert.deepEqual(csp['connect-src'].filter(h => /\*/.test(h)), ['http://localhost:*', 'http://127.0.0.1:*', 'https://*.google-analytics.com']);
  assert.ok(csp['connect-src'].includes('https://api.anthropic.com') && csp['connect-src'].includes('https://data.elexon.co.uk'));
  // on… attributes would be refused, in the page and in what its scripts write
  assert.deepEqual(html.match(/<[a-z][^<>]{0,300}\son(click|change|input|submit|load|error|keydown|toggle)\s*=\s*["'][^<>]{0,60}/gi) || [], []);
  // a Windows checkout (CRLF) gives the same fingerprints, a changed script a different one, and a script file is refused
  assert.deepEqual(withFingerprints(html.replace(/\n/g, '\r\n')).prints, prints);
  assert.notEqual(fingerprint('a()'), fingerprint('b()'));
  assert.throws(() => withFingerprints(html + '<script src="x.js"></scr' + 'ipt>'), /loads a script from a file/);
});

test('the Tests workflow runs the whole suite on every pull request to main, with a read-only token', () => {
  const y = readFileSync(new URL('../.github/workflows/tests.yml', import.meta.url), 'utf8');
  assert.match(y, /pull_request:\n    branches: \[main\]\n  push:\n    branches: \[main\]/);
  assert.match(y, /\n  tests:\n/, 'the job name the ruleset asks for');
  assert.match(y, /run: npm test\n/);
  assert.match(y, /permissions:\n  contents: read\n/);
  assert.ok(!/pull_request_target|continue-on-error|secrets\./.test(y));
});

test('the daily jobs run no package\'s install script, and only the step that pushes has the token', () => {
  for (const f of ['forecast.yml', 'snapshot.yml']) {
    const y = readFileSync(new URL('../.github/workflows/' + f, import.meta.url), 'utf8');
    assert.match(y, /persist-credentials: false/, f); assert.match(y, /run: npm ci --ignore-scripts\n/, f);
    assert.equal(y.match(/secrets\.GITHUB_TOKEN/g).length, 1, f);
    assert.ok(y.indexOf('secrets.GITHUB_TOKEN') > y.lastIndexOf('run: node '), `${f}: after every script has run`);
  }
});

test('the workflows run exact versions of the actions they use, and Dependabot offers the updates', () => {
  const dir = new URL('../.github/workflows/', import.meta.url), uses = [];
  for (const f of readdirSync(dir)) for (const m of readFileSync(new URL(f, dir), 'utf8').matchAll(/uses:\s*(.+)/g)) uses.push(`${f}: ${m[1]}`);
  assert.ok(uses.length >= 10);
  // a tag such as v4 can be moved to other code; a commit can't
  assert.deepEqual(uses.filter(u => !/@[0-9a-f]{40} # v\d/.test(u)), []);
  const y = readFileSync(new URL('../.github/dependabot.yml', import.meta.url), 'utf8');
  for (const e of ['github-actions', 'npm']) assert.match(y, new RegExp(`package-ecosystem: ${e}\\n`));
});

test('the old GitHub Pages address only sends visitors on to the site, with the same view', () => {
  const y = readFileSync(new URL('../.github/workflows/pages.yml', import.meta.url), 'utf8');
  assert.match(y, /path: pages\n/); assert.doesNotMatch(y, /path: app/);
  const old = readFileSync(new URL('../pages/index.html', import.meta.url), 'utf8');
  assert.match(old, /location\.replace\('https:\/\/constraintiq\.uk\/' \+ location\.search \+ location\.hash\)/);
  assert.match(old, /<a href="https:\/\/constraintiq\.uk\/">/);
  assert.match(y, /actions\/deploy-pages/);
});

test('regression (WP-031): every menu page opens from the menu with its address, title, heading and no errors, and Back returns', async () => {
  const p = await openPage({url: 'https://example.test/?date=2026-11-20'}), {$, w, text, errors, logs, T} = p;
  const keys = [...w.document.querySelectorAll('#side a[data-key]')].map(a => a.dataset.key);
  assert.ok(keys.length >= 20, `${keys.length} menu links`);
  const seen = [];
  for (const k of keys) {
    w.document.querySelector(`#side a[data-key="${k}"]`).click();
    await new Promise(r => setTimeout(r, 30));
    const a = w.document.querySelector(`#side a[data-key="${k}"]`);
    assert.equal(a.getAttribute('aria-current'), 'page', `${k}: marked as the current page`);
    const q = new URL(w.location.href).searchParams.get('p');
    assert.equal(q || 'overview', k, `${k}: the address says which page`);
    assert.equal(new URL(w.location.href).searchParams.get('date'), '2026-11-20', `${k}: the date stays in the address`);
    // one page shown; the dashboard's views share #pgData
    const shown = [...w.document.querySelectorAll('main[id^=pg], #pgData')].filter(m => !m.hidden).map(m => m.id);
    assert.equal(shown.length, 1, `${k}: one page shown (${shown})`);
    // an h1 with words (jsdom does not apply the views' CSS, so whether it is displayed is checked in a real browser:
    // scripts/regress-pages.mjs)
    const h1 = [...w.document.querySelectorAll(`#${shown[0]} h1`)].filter(h => h.textContent.trim() && !h.closest('[hidden]'));
    assert.ok(h1.length >= 1, `${k}: has a visible h1`);
    assert.match(w.document.title, /ConstraintIQ/, `${k}: the tab's title`);
    seen.push([k, w.document.title]);
  }
  assert.equal(new Set(seen.map(x => x[1])).size >= keys.length - 2, true, 'each page has its own tab title');
  // Back steps through pages, not clicks
  w.history.back(); await new Promise(r => setTimeout(r, 60));
  assert.equal(new URL(w.location.href).searchParams.get('p'), keys.at(-2) === 'overview' ? null : keys.at(-2));
  assert.deepEqual(errors, []);
  assert.deepEqual(logs.filter(l => !/did not load|HTTP|not loaded/i.test(l)), [], 'nothing unexpected logged');
  w.close();
});

test('data products: one that has nothing loaded yet opens, says what it needs and links to where to load it', async () => {
  const {$, w, T, text, errors} = await openPage();
  const page = {gaslink: 'gaslink', battrev: 'battrev', battrevgrp: 'battrev', skips: 'battrev', area: 'area'};
  for (const p of T.PRODUCTS) {
    T.openProduct(p.id);
    assert.ok(text($('#prodBody')).includes(p.name), `${p.id} opens`);
    if (page[p.id]) assert.equal($('#prodBody button.go[data-pg-go]')?.dataset.pgGo, page[p.id], `${p.id} says where to go`);
  }
  T.openProduct('battrev'); $('#prodBody button.go[data-pg-go]').click();
  assert.equal($('#pgBattRev').hidden, false);
  assert.deepEqual(errors, []);
  w.close();
});

// Hostile text: every name, reason, message and commentary a source sends carries markup that would become an element
// (and leave an attribute's quotes) if the page ever wrote it unescaped. jsdom does not apply the content policy, so a
// slip shows here even though a browser would refuse to run it. A new source or page is covered as soon as it is in the menu.
const HOSTILE = '"\'><img data-xss src=x onerror="window.__xss=1"><b data-xss>Z</b>';
const HOSTILE_KEY = /name|text|reason|remark|title|desc|constraint|category|message|company|party|note|commentary|caveat|answer|why|^label$|^who$|^p$|^pr$|^bg$|Constraint Group/i;
function hostile(seen) {
  const walk = (o, k = '') => typeof o === 'string'
    // codes, numbers, dates and links are looked up rather than read, so they keep their value
    ? (HOSTILE_KEY.test(k) && !/^(\d|-)|^https?:|^[A-Z0-9_-]{1,24}$/.test(o) ? (seen.n++, seen.keys.add(k), o + HOSTILE) : o)
    : Array.isArray(o) ? o.map(x => walk(x, k)) : o && typeof o === 'object' ? Object.fromEntries(Object.entries(o).map(([a, b]) => [a, walk(b, a)])) : o;
  return walk;
}
const hostileXml = seen => s => s.replace(/<(name|text)>([^<]*)<\/\1>/g, (m, a, b) => { seen.n++; seen.keys.add('xml ' + a); return `<${a}>${b}${HOSTILE.replace(/</g, '&lt;')}</${a}>`; });
// the markup, wherever it became an element: on the page now, or in a report about to be saved
const injected = root => [...root.querySelectorAll('[data-xss]')].map(e => { let p = e; while (p && !p.id) p = p.parentElement; return `${p?.id || '?'}: ${e.parentElement.outerHTML.slice(0, 200)}`; }).slice(0, 3);

test('hostile text: names and messages from any source stay text on every page, in the search, the reports and shared links', async () => {
  const seen = {n: 0, keys: new Set()}, walk = hostile(seen), calls = [];
  const dash = Buffer.from(JSON.stringify({n: 'Shared' + HOSTILE, d: '', t: [{title: 'Tile' + HOSTILE, product: 'halfhours', table: 'summary', chart: 'line', x: 'start', y: ['offers_gbp'], filters: [{f: 'start', op: 'has', v: HOSTILE}]}]})).toString('base64url');
  const p = await openPage({url: `https://example.test/?date=2026-11-20&p=builder&dash=${dash}&owner=${encodeURIComponent(HOSTILE)}&zone=${encodeURIComponent(HOSTILE)}&st=${encodeURIComponent('st:' + HOSTILE)}`,
    costs: true, compare: true, chk: true, f48: true, claude: fakeClaude(calls),
    wrapFetch: f => async (u, i) => { const r = await f(u, i); if (/anthropic/.test(u)) { const j = await r.json(); j.content = j.content.map(c => ({...c, text: JSON.stringify(walk(JSON.parse(c.text)))})); return {...r, json: async () => j}; } const json = r.json; return {...r, ok: r.ok, status: r.status, json: async () => walk(await json.call(r))}; },
    seed: w => { w.sessionStorage.setItem('bmw_aikey', 'sk-ant-test-0123456789abcdef'); }});
  const {w, $, T, until, text, blobText, errors} = p, doc = w.document, wait = ms => new Promise(r => setTimeout(r, ms));
  const check = where => assert.deepEqual(injected(doc), [], `${where}: text from a source became markup`);
  check('the first page');
  assert.ok(text($('#pgBuild')).includes('data-xss'), 'the shared dashboard\'s name is shown, as text');
  // the AI's words in a tile, and the tiles it proposes
  T.showPage('builder'); await until(() => T.BAI.key);
  $('#baiQ').value = 'offers'; $('[data-bact=ask]').click(); await until(() => !T.BAI.busy && calls.length === 1); check('the AI\'s proposals');
  assert.ok(text($('.bai')).includes('data-xss'), 'the AI\'s answer is shown, as text');
  await runOwners(p, '2026-10-01', '2026-10-03');
  for (const k of [...doc.querySelectorAll('#side a[data-key]')].map(a => a.dataset.key)) {
    doc.querySelector(`#side a[data-key="${k}"]`).click(); await wait(60); check(k);
  }
  // every data product's page, a station's profile, and the search
  for (const pr of T.PRODUCTS) { T.openProduct(pr.id); check(`data product ${pr.id}`); }
  T.showPage('data'); T.openAsset('TESLB'); check('a station\'s profile');
  assert.ok(text($('#asset')).includes('data-xss'), 'the profile shows the source\'s words');
  $('[data-apact=report]').click(); await wait(20);
  const inReport = async where => { const h = await blobText(); assert.ok(h.includes('data-xss'), `${where} carries the source's words`); assert.deepEqual(injected(new JSDOM(h).window.document), [], `${where}: text from a source became markup`); };
  await inReport('the profile\'s report');
  $('#qIn').focus(); for (const q of ['bess', 'motors', HOSTILE]) { $('#qIn').value = q; $('#qIn').dispatchEvent(new w.Event('input', {bubbles: true})); await wait(150); check(`search for ${q}`); }
  // a guard on the test itself: the hostile text did go in, through the fields that carry words
  assert.ok(seen.n > 100, `${seen.n} strings changed`);
  for (const k of ['bmUnitName', 'leadPartyName']) assert.ok(seen.keys.has(k), k);
  assert.equal(w.__xss, undefined);
  assert.deepEqual(errors, []);
  w.close();
});

test('hostile text: ENTSO-E, national operators and keyed sources stay text on the Europe page', async () => {
  const seen = {n: 0, keys: new Set()}, walk = hostile(seen), xml = hostileXml(seen);
  const {w, $, T, until, text, errors} = await openPage({europe: true, wrapFetch: f => async (u, i) => { const r = await f(u, i), json = r.json; return {...r, ok: r.ok, status: r.status, json: async () => walk(await json.call(r))}; }, open: fakeOpenDirect, bmw: () => ({europe: {
    status: async () => ({set: true, encrypted: true}), setKey: async () => ({set: true}), query: async q => ({texts: fakeEntsoe(q, []).texts.map(xml)}),
    fetchJson: async (src, path, q) => walk(fakeOpenProxy(src, path, q, [])),
    keys: async () => ({fingrid: true, tennet: true, ntp: true, encrypted: true}), setKeys: async () => ({}),
    // German redispatch is a CSV: the plant names carry it
    fetchKeyed: async (src, path, q) => { const r = fakeKeyed(src, path, q, [], {fingrid: 1, tennet: 1, ntp: 1}); return src === 'ntp' ? {text: r.text.replace(/Kraftwerk Jänschwalde|Gersteinwerk|Some Plant/g, m => { seen.n++; seen.keys.add('csv'); return m + '<img data-xss src=x>'; })} : r; }}}),
    seed: w => { w.localStorage.setItem('bmw_euzone', 'DE-LU'); }});
  const check = where => assert.deepEqual(injected(w.document), [], `${where}: text from a source became markup`);
  $('#euDate').value = EU_D; $('#side [data-pg=europe]').click();
  await until(() => /^Loaded/.test(text($('#euStatus'))) && T.EX['DE-LU']?.nat?.data && T.EX['DE-LU']?.rd?.rows);
  await until(() => /Big Lignite/.test(text($('#pgEurope'))));
  check('Germany');
  for (const id of ['euRd']) assert.ok(text($('#' + id)).includes('data-xss'), `${id} shows the source's words`);
  for (const z of ['FI', 'NL', 'DK1', 'BE', 'FR', 'ES']) { T.euSelect(z); await until(() => T.EX[z]?.nat?.data); check(z); }
  T.euSelect('DE-LU');
  for (const pr of T.PRODUCTS.filter(x => x.id.startsWith('eu'))) { T.openProduct(pr.id); check(`data product ${pr.id}`); }
  for (const k of ['xml name', 'xml text', 'csv']) assert.ok(seen.keys.has(k), k);
  assert.equal(w.__xss, undefined);
  assert.deepEqual(errors, []);
  w.close();
});

test('public web copies leave out Admin; the desktop app and this computer keep it', async () => {
  const pub = await openPage({url: 'https://balancing-mech.example.workers.dev/', seed: w => { w.__bmwTest.publicWeb = true; w.localStorage.setItem('bmw_page', 'admin'); }});
  assert.equal(pub.$('#side [data-pg=admin]'), null);
  assert.equal(pub.$('#pgAdmin').hidden, true);
  pub.T.showPage('admin');
  assert.equal(pub.$('#pgAdmin').hidden, true, 'cannot be reached another way');
  const pubUrl = await openPage({url: 'https://constraintiq.example/?p=admin', seed: w => { w.__bmwTest.publicWeb = true; }});
  assert.equal(pubUrl.$('#pgAdmin').hidden, true, 'not by link either');
  assert.equal(pubUrl.T.admin().v, 1); pubUrl.w.close();
  assert.equal(pub.$('#pgData').hidden, false);
  const local = await openPage({url: 'http://localhost:8787/', seed: w => { w.__bmwTest.publicWeb = true; }});
  assert.ok(local.$('#side [data-pg=admin]'));
  const desk = await openPage({bmw: () => ({desktop: true, onCheck() {}, getLogin: async () => false}), seed: w => { w.__bmwTest.publicWeb = true; }});
  assert.ok(desk.$('#side [data-pg=admin]'));
  for (const p of [pub, local, desk]) p.w.close();
});

/* ---------- fuel mix ---------- */
test('fuel mix: what generated the day, findings in plain English, the share of balancing money and the carbon intensity', async () => {
  const {$, w, text, T, errors} = await openPage();
  const X = T.MODEL().mix;
  assert.equal(X.rows.length, 48);
  assert.equal(X.tot.gas, 168000);
  assert.equal(X.tot.wind, 144000);
  assert.equal(X.tot.solar, 2750, 'solar from the estimate');
  assert.equal(X.tot.imports, 24000, 'exports are not counted as supply');
  assert.equal(X.exports, 12000);
  assert.equal(X.tot.ps, 6450, 'pumping is not generation');
  const pts = text($('#mixPts'));
  assert.match(pts, /Gas was the biggest source: 38% of the electricity \(168\.0 GWh\), peaking at 10\.0 GW at 00:00/);
  assert.match(pts, /Wind, solar, nuclear and hydro made 55% of it together, from 38% to 72% across the day/);
  assert.match(pts, /Gas made 38% of the electricity and received \d+% of the money paid to turn plant up/);
  assert.match(pts, /Imports met 5% of supply, up to 1\.0 GW at 00:00, while 12\.0 GWh went the other way as exports/);
  assert.match(pts, /Carbon intensity averaged 17[67] g CO₂ per kWh, from 153 at 23:30 to 200 at 00:00/);
  const box = {clientWidth: 900, clientHeight: 300, innerHTML: ''};
  T.drawMix(box, X);
  assert.ok((box.innerHTML.match(/<rect [^>]*style="fill:var\(--f-/g) || []).length > 48 * 3, 'stacked bars drawn');
  assert.match(box.innerHTML, /Gas 10,000 MW/);
  assert.match(text($('#mixLeg')), /Nuclear.*Wind.*Solar \(estimate\).*Gas.*Pumped storage.*Imports/);
  const tab = text($('#mixTab'));
  assert.match(tab, /Gas ?168,000 MWh ?38%/);
  assert.match(tab, /Wind ?144,000 MWh ?33%/);
  assert.equal($('#ciWrap').hidden, false);
  // the data product
  T.openProduct('fuelmix');
  assert.equal(T.pdata().S[0].fuel, 'Gas');
  assert.equal(T.pdata().D.filter(r => r.sp === 1).length, 4, 'gas, wind, nuclear and imports in the first half-hour');
  for (const r of w.document.querySelectorAll('#prodBody table.schema tbody tr')) assert.ok(text(r.cells[3]).length > 5);
  assert.deepEqual(errors, []);
});

test('fuel mix: carbon intensity is optional, and a missing day says so', async () => {
  const {$, text, T} = await openPage({noCarbon: true});
  assert.equal($('#ciWrap').hidden, true);
  assert.doesNotMatch(text($('#mixPts')), /Carbon intensity/);
  assert.match(text($('#statusText')), /carbon intensity/);
  assert.ok(T.MODEL().mix.tot.gas > 0, 'the rest still loads');
  const none = await openPage({status: p => p.startsWith('/datasets/FUELHH') ? 404 : 200});
  assert.match(none.text(none.$('#mixLede')), /Generation by fuel did not load/);
});

/* ---------- tariffs and the price cap ---------- */
import {build as buildCap, period as capPeriod, readXlsx} from '../scripts/build-pricecap.mjs';
import {sync as syncCap} from '../scripts/sync-pricecap.mjs';

test('price cap block in the page matches data/pricecap.csv', () => {
  const r = syncCap();
  assert.equal(r.changed, false, 'run npm run pricecap:sync');
  assert.deepEqual(r.problems, []);
  assert.ok(r.n >= 150);
});

// a made-up copy of Ofgem's workbook: two periods, three payment methods
function capBook() {
  const sh = [], blk = (name, k) => {
    const P = ['Oct 2018 - Mar 2019', 'Apr 2019 - Sep 2019'];
    sh.push([, name]);
    sh.push([, 'Electricity: Single-Rate Metering Arrangement', , , , 'Gas']);
    sh.push([, 'Nil consumption', ...P, , 'Nil consumption', ...P]);
    sh.push([, 'NC', 80 * k, 80 * k, , 'NC', 90 * k, 90 * k]);
    sh.push([, 'Total_GB average', 80 * k, 80 * k, , 'Total_GB average', 90 * k, 90 * k]);
    sh.push([, 'Total inc VAT', 84 * k, 84 * k, , 'Total inc VAT', 94.5 * k, 94.5 * k]);
    sh.push([, 'Typical consumption', ...P, , 'Typical consumption', ...P]);
    sh.push([, 'DF', 300 * k, 400 * k, , 'DF', 400 * k, 500 * k]);
    sh.push([, 'NC', 100 * k, 100 * k, , 'NC', 100 * k, 100 * k]);
    sh.push([, 'Total_GB average', 400 * k, 500 * k, , 'Total_GB average', 500 * k, 600 * k]);
    sh.push([, 'Total inc VAT', 420 * k, 525 * k, , 'Total inc VAT', 525 * k, 630 * k]);
  };
  blk('Other Payment Method', 1); blk('Standard Credit', 1.1); blk('PPM', 1.05);
  const notes = [['Typical consumption (MWh) effective dates'], ['Fuel / Benchmark Metering Arrangement', 'April 2018 - December 2025', 'January 2026 -June 2026'],
    ['Electricity - Single-Rate Metering Arrangement', 3.1, 2.7], ['Electricity - Multi-Register Metering Arrangement', 4.2, 3.9], ['Gas', 12, 11.5]];
  return {'1b Historical level tables': sh, Notes: notes};
}

test('price cap: builds unit rates and standing charges from Ofgem\'s workbook', () => {
  assert.deepEqual(capPeriod('Apr 2023 - June 2023'), ['2023-04-01', '2023-06-30']);
  assert.deepEqual(capPeriod('Oct 2023 - Dec 2023'), ['2023-10-01', '2023-12-31']);
  assert.equal(capPeriod('Typical consumption'), null);
  const rows = buildCap(capBook(), 'https://example.test/cap.xlsx');
  assert.equal(rows.length, 12, 'two periods × three payment methods × two fuels');
  const e = rows.find(r => r.payment === 'dd' && r.fuel === 'elec' && r.period_end === '2019-03-31');
  assert.equal(e.period_start, '2019-01-01', 'the cap began in January 2019');
  assert.equal(e.typical_kwh, 3100);
  assert.equal(e.unit_p_kwh, Math.round((420 - 84) / 3100 * 100 * 1000) / 1000);
  assert.equal(e.standing_p_day, Math.round(84 / 365 * 100 * 1000) / 1000);
  assert.deepEqual([e.wholesale_gbp, e.network_gbp, e.vat_gbp, e.bill_gbp], [300, 100, 20, 420]);
  const g = rows.find(r => r.payment === 'sc' && r.fuel === 'gas' && r.period_start === '2019-04-01');
  assert.equal(g.typical_kwh, 12000);
  assert.equal(g.bill_gbp, 693);
  assert.equal(g.source, 'https://example.test/cap.xlsx');
  assert.throws(() => buildCap({Notes: []}), /not a Default tariff cap level workbook/);
  // and reads a real .xlsx (a ZIP of XML): shared and inline strings, numbers
  const xml = {
    'xl/workbook.xml': '<workbook><sheets><sheet name="Notes" sheetId="1" r:id="rId1"/></sheets></workbook>',
    'xl/_rels/workbook.xml.rels': '<Relationships><Relationship Id="rId1" Type="x" Target="worksheets/sheet1.xml"/></Relationships>',
    'xl/sharedStrings.xml': '<sst><si><t>Gas &amp; power</t></si></sst>',
    'xl/worksheets/sheet1.xml': '<worksheet><sheetData><row r="2"><c r="B2" t="s"><v>0</v></c><c r="C2"><v>3.1</v></c><c r="AA2" t="inlineStr"><is><t>inline</t></is></c></row></sheetData></worksheet>'};
  const ents = Object.entries(xml).map(([n, d]) => { const name = Buffer.from(n), data = Buffer.from(d), lh = Buffer.alloc(30), ch = Buffer.alloc(46);
    lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt32LE(data.length, 18); lh.writeUInt32LE(data.length, 22); lh.writeUInt16LE(name.length, 26);
    ch.writeUInt32LE(0x02014b50, 0); ch.writeUInt32LE(data.length, 20); ch.writeUInt32LE(data.length, 24); ch.writeUInt16LE(name.length, 28);
    return {local: Buffer.concat([lh, name, data]), ch, name}; });
  let off = 0; const locals = [], cds = [];
  for (const f of ents) { f.ch.writeUInt32LE(off, 42); locals.push(f.local); cds.push(Buffer.concat([f.ch, f.name])); off += f.local.length; }
  const cd = Buffer.concat(cds), end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(ents.length, 8); end.writeUInt16LE(ents.length, 10); end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(off, 16);
  const book = readXlsx(Buffer.concat([...locals, cd, end]));
  assert.deepEqual([book.Notes[1][1], book.Notes[1][2], book.Notes[1][26]], ['Gas & power', 3.1, 'inline']);
});

// Octopus Energy's public API: products, Flexible rates by region (paged), Agile by half-hour
const londonMidnight = D => { for (const h of [0, 1]) { const t = Date.parse(D + 'T00:00:00Z') - h * 3600e3; if (new Intl.DateTimeFormat('en-GB', {timeZone: 'Europe/London', hour: '2-digit', hourCycle: 'h23'}).format(t) === '00') return t; } };
function fakeOctopus(url, calls) {
  if (!url.startsWith('https://api.octopus.energy/v1/')) return null;
  calls.push(url);
  const u = new URL(url), q = u.searchParams;
  const prod = (code, name, extra = {}) => ({code, display_name: name, direction: 'IMPORT', is_business: false, is_prepay: false, available_from: '2023-03-28T10:35:00+01:00', ...extra});
  if (u.pathname === '/v1/products/') return {count: 3, next: null, results: q.get('available_at') ? [prod('AGILE-OLD', 'Agile Octopus')]
    : [prod('PREPAY-VAR-18-09-21', 'Flexible Octopus', {is_prepay: true}), prod('VAR-22-11-01', 'Flexible Octopus'), prod('AGILE-24-10-01', 'Agile Octopus', {available_from: '2024-10-01T00:00:00+01:00'})]};
  const m = u.pathname.match(/\/products\/([^/]+)\/(electricity|gas)-tariffs\/([EG])-1R-\1-([A-P])\/(standard-unit-rates|standing-charges)\/$/);
  if (!m) return null;
  const [, code, fuel, , , kind] = m, r = (v, from, to, pm) => ({value_exc_vat: v, value_inc_vat: v, valid_from: from, valid_to: to, payment_method: pm});
  if (code.startsWith('AGILE')) {
    const D = new Date(Date.parse(q.get('period_from').slice(0, 10) + 'T12:00:00Z') + 864e5).toISOString().slice(0, 10), t0 = londonMidnight(D);
    // a few half-hours either side of the day, which should be left out
    return {count: 52, next: null, results: Array.from({length: 52}, (_, i) => { const sp = i - 1; return r(sp === 3 ? -2 : 10 + sp, new Date(t0 + (i - 2) * 18e5).toISOString(), new Date(t0 + (i - 1) * 18e5).toISOString(), null); }).reverse()};
  }
  if (fuel === 'electricity' && kind === 'standard-unit-rates') {
    if (q.get('page') === '2') return {count: 3, next: null, results: [r(24.9, '2026-04-01T00:00:00+01:00', '2026-10-01T00:00:00+01:00', 'DIRECT_DEBIT')]};
    return {count: 3, next: url + '&page=2', results: [r(26.6, '2026-10-01T00:00:00+01:00', null, 'DIRECT_DEBIT'), r(28.1, '2026-10-01T00:00:00+01:00', null, 'NON_DIRECT_DEBIT')]};
  }
  const v = fuel === 'electricity' ? 41.39 : kind === 'standard-unit-rates' ? 8.15 : 29.24;
  return {count: 1, next: null, results: [r(v, '2026-04-01T00:00:00+01:00', null, 'DIRECT_DEBIT'), r(v + 1, '2026-04-01T00:00:00+01:00', null, 'NON_DIRECT_DEBIT')]};
}

test('tariffs: the price cap, Flexible Octopus by region and Agile Octopus on the loaded day', async () => {
  const calls = [];
  const p = await openPage({tariffs: true, open: u => fakeOctopus(u, calls)}), {$, w, text, until, T, errors} = p;
  await until(() => T.TAR.flex._C && T.TAR.ag[T.MODEL().D + '|_C']?.rows);
  const body = () => text($('#tarBody'));
  const today = new Intl.DateTimeFormat('en-CA', {timeZone: 'Europe/London'}).format(new Date()), e = T.capAt(today, 'dd', 'elec');
  if (e) {
    assert.match(body(), new RegExp(`is ${e.unit.toFixed(2)}p per kWh of electricity with a ${e.sc.toFixed(2)}p daily standing charge`));
    assert.match(body(), /For a home using 2,500 kWh of electricity a year that is about £[\d,]+ a year/);
  } else assert.match(body(), /No price cap figures for today/);
  assert.match(body(), /Flexible Octopus \(VAR-22-11-01\) in London: 26\.60p\/kWh and 41\.39p a day for electricity, 8\.15p\/kWh and 29\.24p a day for gas, by Direct Debit/);
  assert.ok(calls.some(u => u.includes('&page=2')), 'follows the next page');
  assert.equal(T.TAR.flex._C.eu.length, 3);
  assert.ok(!calls.some(u => u.includes('PREPAY')), 'prepay products are not Flexible Octopus');
  // Agile: the day only, in time order
  const A = T.TAR.ag[T.MODEL().D + '|_C'];
  assert.equal(A.rows.length, 48);
  assert.equal(A.code, 'AGILE-24-10-01');
  assert.deepEqual([A.rows[0].t, A.rows[0].p, A.rows[47].t, A.rows[47].p], ['00:00', 11, '23:30', 58]);
  const ag = body();
  assert.match(ag, /Cheapest half-hour -2\.00p at 01:00; dearest 58\.00p at 23:30/);
  assert.match(ag, /In 1 half-hour the price was zero or below/);
  assert.match(ag, /Agile Octopus in London averaged [\d.]+p\/kWh over the day/);
  // history charts: one row a month from January 2019, with Octopus where it has rates
  const R = T.tarMonths();
  assert.equal(R[0].t, 'Jan 2019');
  assert.ok(isFinite(R[0].ce) && !isFinite(R[0].fe), 'no Octopus line before its rates');
  assert.equal(R.find(r => r.D === '2026-11-15').fe, 26.6);
  assert.equal(R.find(r => r.D === '2026-05-15').fe, 24.9);
  const box = {clientWidth: 900, clientHeight: 300, innerHTML: ''};
  T.drawStackBars(box, T.capParts('dd'), ['wholesale', 'network', 'vat'], v => '£' + v);
  assert.ok((box.innerHTML.match(/<rect [^>]*style="fill:var\(--/g) || []).length >= T.capParts('dd').length * 2);
  assert.match(box.innerHTML, /2019<\/text>.*2020<\/text>/s);
  // payment method and region
  $('#tPay').value = 'ppm'; $('#tPay').dispatchEvent(new w.Event('change', {bubbles: true}));
  assert.match(body(), /Octopus prices prepayment on separate tariffs/);
  assert.equal(w.localStorage.getItem('bmw_tpay'), 'ppm');
  $('#tPay').value = 'dd'; $('#tPay').dispatchEvent(new w.Event('change', {bubbles: true}));
  $('#tReg').value = '_P'; $('#tReg').dispatchEvent(new w.Event('change', {bubbles: true}));
  await until(() => T.TAR.flex._P && T.TAR.ag[T.MODEL().D + '|_P']?.rows);
  assert.ok(calls.some(u => u.includes('E-1R-VAR-22-11-01-P/')) && calls.some(u => u.includes('E-1R-AGILE-24-10-01-P/')));
  assert.match(body(), /in North Scotland/);
  // a day before the current Agile product looks up the one in force then
  T.TAR.prod.agileFrom = '2099-01-01'; delete T.TAR.ag[T.MODEL().D + '|_P']; T.renderTariffs();
  await until(() => T.TAR.ag[T.MODEL().D + '|_P']?.code);
  assert.equal(T.TAR.ag[T.MODEL().D + '|_P'].code, 'AGILE-OLD');
  // the data products
  T.openProduct('pricecap');
  assert.equal(T.pdata().S.length, T.CAP.rows.length / 2);
  assert.equal(T.pdata().D.length, T.CAP.rows.length);
  assert.equal(T.pdata().S[0].period_start, '2019-01-01');
  for (const r of w.document.querySelectorAll('#prodBody table.schema tbody tr')) assert.ok(text(r.cells[3]).length > 5);
  T.openProduct('tariffs');
  assert.ok(T.pdata().S.some(r => r.region === 'North Scotland' && r.fuel === 'Gas' && r.charge === 'Standing charge' && r.pence === 29.24));
  assert.equal(T.pdata().D.length, 48);
  assert.equal(T.pdata().D[0].agile_p_kwh, 11);
  for (const r of w.document.querySelectorAll('#prodBody table.schema tbody tr')) assert.ok(text(r.cells[3]).length > 5);
  assert.deepEqual(errors, []);
  p.w.close();
});

test('tariffs: Octopus failing is named, and nothing is fetched from Octopus unless switched on', async () => {
  const p = await openPage({tariffs: true}), {$, text, until, logs} = p;
  await until(() => /Could not load Octopus Energy's tariffs/.test(text($('#tarBody'))));
  assert.match(text($('#tarBody')), /HTTP 404 from Octopus Energy\. Try again/);
  assert.ok(logs.some(l => /tariffs from Octopus Energy/.test(l)));
  assert.match(text($('#tarBody')), /What the cap pays for/, 'the cap still shows');
  p.w.close();
  const calls = [], q = await openPage({open: u => fakeOctopus(u, calls)});
  assert.equal(calls.length, 0);
  assert.match(q.text(q.$('#tarBody')), /Octopus Energy's tariffs load after the first day/);
  q.w.close();
});

test('demand: the day against typical and forecast, profiles by season, tomorrow, and a notebook for Python', async () => {
  const p = await openPage({demand: true, demDays: 120, demFc: 20, costs: true, open: fakeMeteo}), {$, w, text, until, T, errors, blobText} = p;
  await until(() => T.DEM.act && !T.DEM.busy && /Forecasts: NESO against our model/.test(text($('#demBody'))), 10000);
  const body = text($('#demBody'));
  assert.equal(Object.keys(T.DEM.act).length, 120);
  assert.equal(Object.keys(T.DEM.fc).length, 21, '20 days back and tomorrow');
  assert.match(body, /: the day against a typical (weekday|Saturday|Sunday or holiday)/);
  assert.match(body, /National demand peaked at [\d.]+ GW at \d\d:\d\d/);
  assert.match(body, /NESO's day-ahead forecast was off by 500 MW on average/);
  assert.match(body, /Tomorrow \(.+\), with Open-Meteo's forecast weather, our model expects a peak of [\d.]+ GW/);
  assert.match(body, /NESO, corrected .+ was off by [\d,]+ MW/);
  assert.match(body, /Profile curves: an average weekday by season/);
  assert.doesNotMatch(body, /Did not load/);
  // the model learns the fake demand closely; NESO's fake is 500 MW out
  const B = T.demBacktest();
  assert.equal(B.length, 28);
  const ours = B.reduce((a, x) => a + x.ours, 0) / B.length;
  assert.ok(ours < 500, `our model missed by ${ours} MW`);
  const nb5 = B.filter(x => isFinite(x.neso)); assert.equal(nb5.length, 20, 'NESO forecasts only for the last 20 days'); assert.ok(nb5.every(x => Math.abs(x.neso - 500) < 1e-9));
  // misses against cost
  assert.match(body, /Do forecast misses cost money\?/);
  // the products, and the notebook for Python
  T.openProduct('demand');
  assert.equal(T.pdata().D.length, 48);
  for (const r of w.document.querySelectorAll('#prodBody table.schema tbody tr')) assert.ok(text(r.cells[3]).length > 5);
  w.document.querySelector('[data-pact=dl-python]').click();
  const nb = JSON.parse(await blobText());
  assert.equal(nb.nbformat, 4);
  const src = nb.cells.map(c => [].concat(c.source).join('')).join('\n');
  assert.match(src, /pd\.read_csv/);
  assert.match(src, /demand_mw/);
  T.openProduct('demfc');
  assert.equal(T.pdata().S.length, 20);
  assert.ok(T.pdata().S.every(r => Math.abs(r.forecast_miss_mw - 500) < 1e-9));
  assert.deepEqual(errors, []);
  p.w.close();
});

test('demand: model v5 is fitted on the weather as forecast, with a morning level correction, and falls back to v4 and v3', async () => {
  const p = await openPage({demand: true, demDays: 120, demFc: 20, open: fakeMeteo}), {T, until, text, $, errors} = p;
  await until(() => T.DEM.act && !T.DEM.busy, 10000);
  assert.equal(T.demVer(), '5');
  assert.equal(T.demSpec(), T.SPEC_V5);
  assert.equal(T.corrSpec(), T.SPEC_C5, 'NESO, corrected uses the same inputs and forecast weather');
  const tom = T.shift(T.londonToday(), 1);
  assert.equal(T.DEM.emb[tom].s[20], 2000, 'tomorrow too');
  assert.equal(T.DEM.part[T.londonToday()].filter(v => v > 0).length, 48, "this morning's demand, for tomorrow's level correction");
  // a forecast is the sum of its parts, the new inputs and the level correction included
  const D = T.DEM.to, before = T.shift(D, -1), X = T.labExplain(D, 20, T.SPEC_V5, before), pr = T.predictS(D, T.SPEC_V5, before);
  for (const re of [/Rooftop and local solar, NESO forecast/, /Heating degrees squared/, /Sunshine × sun height/, /Years from 2026/, /^Level: how far it was out the morning before/])
    assert.ok(X.rows.some(r => re.test(r.name)), String(re));
  assert.ok(Math.abs(X.total - pr[20]) < 1e-6);
  // the level correction is 60% of the model's miss from midnight to 10:00 the day before
  const noAd = T.mkSpec(T.SPEC_V5.g, 'fc', {hl: 60, sk: 45}), lm = T.levelMiss(D, T.SPEC_V5, T.fitS(before, T.SPEC_V5));
  assert.ok(isFinite(lm));
  assert.ok(Math.abs(pr[20] - T.predictS(D, noAd, before)[20] - 0.6 * lm) < 1e-6);
  assert.ok(T.demPredict(tom, T.DEM.wx, tom).slice(1).every(isFinite));
  await until(() => /Our model \(v5\)/.test(text($('#demBody'))), 5000);
  assert.match(text($('#demBody')), /Both used the weather as it was forecast the day before, so it is a fair test/);
  assert.deepEqual(errors, []);
  p.w.close();
  // without the forecast weather: v4, and the corrected forecast as before
  const r = await openPage({demand: true, demDays: 120, demFc: 20, open: u => /previous-runs/.test(u) ? null : fakeMeteo(u)});
  await r.until(() => r.T.DEM.act && !r.T.DEM.busy, 10000);
  assert.equal(r.T.demVer(), '4');
  assert.equal(r.T.corrSpec(), r.T.SPEC_C);
  await r.until(() => /Did not load: weather as forecast a day ahead/.test(r.text(r.$('#demBody'))), 20000);
  r.w.close();
  const q = await openPage({demand: true, demDays: 120, demFc: 20, open: fakeMeteo, noEmb: true});
  await q.until(() => q.T.DEM.act && !q.T.DEM.busy, 10000);
  assert.equal(q.T.demVer(), '3');
  assert.ok(q.T.demPredict(tom, q.T.DEM.wx, tom).slice(1).every(isFinite), 'still forecasts with v3');
  await q.until(() => /Did not load: NESO's rooftop solar and local wind forecasts/.test(q.text(q.$('#demBody'))), 5000);
  q.w.close();
});

test('demand: nothing loads unless switched on, and a failed load offers to try again', async () => {
  const p = await openPage({open: fakeMeteo});
  assert.equal(p.T.DEM.act, null);
  p.w.close();
  const q = await openPage({demand: true, open: fakeMeteo, status: path => { const m = path.match(/outturn.settlementDateFrom=([-0-9]+)&settlementDateTo=([-0-9]+)/); return m && m[1] !== m[2] ? 500 : 0; }});
  await q.until(() => /Demand did not load/.test(q.text(q.$('#demBody'))), 10000);
  assert.ok(q.$('#demBody [data-act=dem-retry]'));
  q.w.close();
});

test('forecasts: the lab tests a model day by day against NESO, explains a forecast and keeps a log', async () => {
  const day = k => new Date(Date.now() + k * 864e5).toISOString().slice(0, 10);
  SOLAR_GAP = [day(-20), day(-19), day(-18)];
  const p = await openPage({demand: true, lab: true, demDays: 120, demFc: 20, open: fakeMeteo}), {$, w, text, until, T, errors} = p;
  try {
    $('#side [data-pg=forecasts]').click();
    assert.equal($('#pgForecasts').hidden, false);
    await until(() => T.DEM.act && !T.DEM.busy && /No forecasts recorded yet/.test(text($("#fcBody"))), 10000);
    const body = text($('#fcBody'));
    assert.match(body, /The demand model, opened up/);
    assert.match(body, /No forecasts recorded yet/, 'the track record is not there yet (404)');
    // refitted for each day; NESO's fake is 500 MW out and published for the last 20 days
    const V = T.labTest(T.SPEC_V2, 28);
    assert.equal(V.rows.length, 28);
    assert.equal(V.both.length, 20);
    assert.ok(Math.abs(V.neso - 500) < 1e-9);
    assert.ok(V.ours < 500, `our model missed by ${V.ours} MW`);
    // the blend against the actual: every half-hour of the days with both forecasts
    const BL = T.fcBlendRows(V);
    assert.equal(BL.length, V.both.length * 48);
    assert.ok(BL.every(r => isFinite(r.a) && isFinite(r.b)));
    assert.ok(Math.abs(BL[29].b - (V.both[0].pr[30] + V.both[0].nf[30]) / 2) < 1e-6);
    assert.match(body, /The blend against the actual/);
    assert.match(body, /It missed by [\d,]+ MW a half-hour on average/);
    // a forecast is the sum of its parts
    const D = V.rows.at(-1).D, X = T.labExplain(D, 30, T.SPEC_V2, T.shift(D, -1));
    assert.ok(Math.abs(X.total - V.rows.at(-1).pr[30]) < 1e-6);
    assert.ok(X.rows.some(r => /^Heating degrees/.test(r.name)));
    // the log keeps the run
    const L = JSON.parse(w.localStorage.getItem('bmw_flog'));
    assert.equal(L.length, 1);
    assert.match(L[0].inputs, /Temperature/);
    // NESO, corrected: learns from NESO's record (400 MW high) and is applied to the noon forecast (500 MW high)
    assert.ok(Object.keys(T.DEM.nh).length > 100);
    // the record stopped matching what Elexon publishes on 19 December 2026: from then only the published forecast is used
    { const keep = [T.DEM.nh, T.DEM.fc]; T.DEM.nh = {'2026-12-18': {30: 1}, '2026-12-19': {30: 1}}; T.DEM.fc = {'2026-12-18': {30: 2}, '2026-12-19': {30: 2}};
      assert.deepEqual([T.nesoAt('2026-12-18', 30, true), T.nesoAt('2026-12-19', 30, true), T.nesoAt('2026-12-18', 30), T.nesoAt('2026-12-19', 30)], [1, 2, 2, 2]);
      T.DEM.fc = {}; assert.deepEqual([T.nesoAt('2026-12-18', 30), T.nesoAt('2026-12-19', 30), T.nesoAt('2026-12-19', 30, true)], [1, undefined, undefined]); [T.DEM.nh, T.DEM.fc] = keep; }
    const C = T.labTest(T.SPEC_C, 28);
    assert.equal(C.both.length, 20);
    assert.ok(C.ours < 0.8 * C.neso, `corrected missed by ${C.ours} MW against NESO's ${C.neso}`);
    const XC = T.labExplain(C.rows.at(-1).D, 30, T.SPEC_C, T.shift(C.rows.at(-1).D, -1));
    assert.ok(Math.abs(XC.total - C.rows.at(-1).pr[30]) < 1e-6, 'the corrected forecast is the sum of its parts too');
    $('#fcBody [data-fc=corr]').click();
    assert.match(text($('#fcBody')), /NESO, corrected/);
    $('#fcBody [data-fc=v2]').click();
    // with the weather as forecast and an extra input: loads the lab's extra data; the gap days use the estimate from sunshine
    $('#fcBody [data-fcg=te]').click();
    $('#fcBody input[name=fcwx][value=fc]').click();
    // the page fits in steps now, so wait for the last run to finish
    await until(() => T.LAB.pwx && !T.LAB.busy && !T.FITQ.forecasts && /Our model/.test(text($('#fcBody'))), 20000);
    assert.ok(Object.keys(T.LAB.pwx).length > 24 * 100);
    assert.ok(Object.keys(T.LAB.solf).length > 100);
    const S = T.mkSpec([...T.SPEC_V3.g, 'te'], 'fc', {hl: 60}), Q = T.labTest(S, 28);
    assert.equal(Q.rows.length, 28);
    assert.ok(Q.rows.every(r => isFinite(r.ours)), 'every day forecast, gaps included');
    assert.match(text($('#fcBody')), /Elexon published no day-ahead solar forecast for 3 of the 28 test days/);
    assert.match(text($('#fcBody')), /against v5/);
    assert.equal(JSON.parse(w.localStorage.getItem('bmw_fspec')).wx, 'fc');
    $('#fcBody [data-fc=v2]').click();
    assert.equal(JSON.stringify(T.FS.g), JSON.stringify(T.SPEC_V5.g));
    assert.equal(T.FS.wx, 'fc'); assert.equal(T.FS.sk, 45); assert.equal(T.FS.ad, 0.6);
    // v5's corrected forecast learns too
    const C5 = T.labTest(T.SPEC_C5, 28);
    assert.ok(C5.ours < 0.8 * C5.neso, `v5 corrected missed by ${C5.ours} MW against NESO's ${C5.neso}`);
    // the track record file
    const R = T.trackRows('date,sp,model,ours_mw,neso_mw,actual_mw,made_at\n2026-12-01,1,v2,100,90,110,x\n2026-12-01,2,v2,100,130,110,x\n2026-12-02,1,v2,200,,,y\n');
    assert.equal(R.length, 2);
    assert.equal(R[0].ours, 10); assert.equal(R[0].neso, 20); assert.equal(R[0].done, true);
    assert.equal(R[1].done, false);
    assert.deepEqual(errors, []);
  } finally { SOLAR_GAP = []; p.w.close(); }
});

test('forecasts: the next 48 hours with publish times and coverage, and forecast accuracy only where there is an actual', async () => {
  const day = k => new Date(Date.now() + k * 864e5).toISOString().slice(0, 10);
  WINDFC = true; SOLAR_GAP = [day(-2)];
  const p = await openPage({demand: true, f48: true, demDays: 60, demFc: 20, open: fakeMeteo}), {$, w, text, until, T, errors} = p;
  try {
    $('#side [data-pg=forecasts]').click();
    await until(() => T.F48.X && T.ACC.W && T.DEM.act && !T.DEM.busy && /Wind, 0 to 6 hours ahead/.test(text($('#fcBody'))), 20000);
    const X = T.F48.X, body = text($('#fcBody'));
    assert.match(body, /The next 48 hours, and how good the forecasts are/);
    assert.match(body, /The demand model, opened up/);
    // 96 half-hours from the one under way; the wind forecast starts at the next half-hour, or at the one under way when
    // it was asked for in that half-hour's first minute (publish times are to the minute)
    assert.equal(X.S.length, 96);
    assert.ok(X.S[0].t <= X.now && X.S[0].t + 18e5 > X.now);
    assert.equal(X.wind.filter(Number.isFinite).length, X.now % 18e5 < 6e4 ? 96 : 95);
    assert.ok(X.wind.slice(1).every(v => v === 5000));
    assert.ok(X.dem.some(Number.isFinite), "NESO's forecast for tomorrow is in the window");
    // the margin at the shortest lead time
    assert.equal(Math.min(...X.mar.filter(Number.isFinite)), 2500);
    assert.ok(!X.mar.includes(9999));
    // boundaries: SCOTEX is over its limit in the first 24 half-hours of each day, and its limit is never assumed
    assert.equal(X.bounds[0].g, 'SCOTEX'); assert.ok(Math.abs(X.bounds[0].ratio - 1.12) < 1e-9); assert.ok(X.bounds[0].hot > 0);
    // explicit horizon and publish times; interconnectors said to have no forecast; no range without the tested record
    const tab = text($('#f48Tab'));
    assert.match(tab, /Wind generation.*5\.0 GW to 5\.0 GW/);
    assert.match(tab, /De-rated margin.*Lowest 2,500 MW/);
    assert.match(tab, /Interconnector flows.*none of the sources ConstraintIQ uses publishes a forecast/);
    assert.match(body, /Covers to/); assert.match(body, /Loaded /);
    // NESO and Elexon publish no range; with ConstraintIQ's own not loaded, none is shown and the page says so
    assert.match(body, /None is published with a range/); assert.match(body, /The tested ranges load when this page opens/); assert.equal(T.f48Ranges(), null);
    assert.doesNotMatch(tab, /80% range|No tested range/);
    assert.ok($('#cF48'));
    // by lead time: wind 5,000 MW against 3,000 then 9,000, so 3,000 MW out and 50% of the output
    const lead = text($('#accLead'));
    assert.match(lead, /Wind, 0 to 6 hours ahead3,000 MW50\.0%/);
    assert.match(lead, /Demand, published by noon the day before[\d,]+ MW[\d.]+%\+500 MW/);
    assert.match(lead, /Demand, NESO's own record of its day-ahead forecast[\d,]+ MW[\d.]+%\+400 MW/);
    // by technology, each against its own basis
    const tech = text($('#accTech'));
    assert.match(tech, /Wind onshore200 MW10\.0%\+200 MW/);
    assert.match(tech, /Wind offshore600 MW10\.0%−600 MW/);
    assert.match(tech, /Solar50 MW10\.0%\+50 MW/);
    assert.match(tech, /Wind \(metered\)3,000 MW50\.0%/);
    // a missing actual is never scored
    assert.equal(T.errStats([{f: 100, a: NaN}], 'pct'), null);
    assert.equal(T.errStats([{f: 100, a: 0, D: 'x'}], 'pct'), null, 'no percentage of a zero actual');
    const sel = $('#accInd'); sel.value = 'solar'; sel.dispatchEvent(new w.Event('change', {bubbles: true}));
    assert.equal(T.ACC.ind, 'solar');
    // Elexon published no solar for two days ago: that day says so, and the other days are scored
    await until(() => /No actual yet: not scored/.test(text($('#accDays'))), 5000);
    assert.match(text($('#accDays')), /50 MW10\.0%\+50 MW/);
    assert.ok($('#cAcc'));
    assert.deepEqual(errors, []);
  } finally { WINDFC = false; SOLAR_GAP = []; p.w.close(); }
});

// a made-up file of tested ranges: every case held 80% of the time except wind up to 6 hours ahead (60%), and wind of
// 5 GW or more is the largest size with a range
function rngFile({set, at = () => [-1000, 500, 60]} = {}) {
  const day = k => new Date(Date.now() + k * 864e5).toISOString().slice(0, 10), t = held => [1000, held, 100, 1500000, 90];
  const K = (cells, bands, step, top, bad = () => false) => ({set: set || day(-2), step, bands, now: Object.fromEntries(cells.map(c => [c, Array.from({length: top + 1}, () => at(c))])),
    tally: Object.fromEntries(cells.flatMap(c => bands.concat(0).flatMap((_, b) => [0, 1, 2, 3].map(s => [`${c}|${b}|${s}`, t(bad(c) ? 600 : 800)]))))});
  const dem = [0, 1, 2, 3, 4].flatMap(l => [...Array.from({length: 8}, (_, b) => `${l}.${b}`), ...Array.from({length: 4}, (_, b) => `h${l}.${b}`)]);
  return {v: 1, from: '2022-10-15', to: day(-3), made: 'x', window: 60, kinds: {dem: K(dem, [], 0, 0),
    wind: K(['0', '1', '2', '3', '4'], [5000, 10000, 15000, 20000], 1000, 5, c => c === '0'), sol: K(['1', '2', '3', '4', '5', '6'], [4000, 8000], 500, 40)}};
}
test('forecasts: a tested range around each forecast, and none where it has not held or has too few days', async () => {
  WINDFC = true; let file = rngFile();
  const opts = {f48: true, ranges: true, open: url => url.endsWith('/ranges.json') ? file : null};
  const p = await openPage(opts), {$, w, text, until, T, errors} = p;
  try {
    $('#side [data-pg=forecasts]').click();
    await until(() => T.F48.X && T.RNG.X && $('#rngTab'), 10000);
    const X = T.F48.X, G = T.f48Ranges(), lead = i => (X.S[i].t - Date.parse(X.pub.wind)) / 36e5;
    G.wind.forEach((r, i) => { if (!Number.isFinite(X.wind[i])) return assert.equal(r, null); const h = lead(i); if (h >= 0 && h < 6) assert.equal(r.no, 'held'); else if (h >= 6 && h < 48) assert.deepEqual([r.lo, r.hi, r.days], [4000, 5500, 60]); });
    assert.ok(G.wind.some(r => r?.lo === 4000) && G.wind.some(r => r?.no === 'held') && G.dem.some(r => r?.lo > 0));
    // the page: held shares, why some have none, and the range beside the half-hour to watch
    assert.match(text($('#rngTab')), /National demand80\.0%1,500 MW[\d,]+\d+ of \d+ half-hours/); assert.match(text($('#rngTab')), /Wind \(metered\)76\.0%/);
    assert.match(text($('#rngNo')), /Where no range is shown:.*\d+ half-hours of wind: ranges for wind, 0 to 6 hours ahead held 60\.0% of the time when tested, not the 75% to 85% needed/);
    assert.match(text($('#f48Tab')), /80% range [\d.]+ GW to [\d.]+ GW/); assert.match(text($('#fcBody')), /Expect about one half-hour in five to fall outside it/);
    // the shading: drawn behind the lines, read out at the pointer, and gone with its series
    const c = $('#cF48'); sized(c); T.MDRAW.cF48();
    assert.ok(c.querySelectorAll('.rband').length >= 2); assert.ok(c.querySelector('.rband').compareDocumentPosition(c.querySelector('path:not(.rband)')) & 4);
    // a larger forecast than any in the window, a time the record can't say, and a record left behind
    const D = X.S[40].D, at = f => T.rngFor('wind', f, D, 1, Date.parse(X.pub.wind) + 7 * 36e5, X.pub.wind);
    assert.equal(at(9000).no, 'days'); assert.equal(at(5000).hi, 5500); assert.equal(at(300).lo, 0, 'never below zero');
    assert.equal(T.rngFor('wind', 5000, D, 1, Date.parse(X.pub.wind) + 50 * 36e5, X.pub.wind).no, 'lead');
    assert.equal(T.rngFor('sol', 0, D, 1, 0, X.pub.wind), null, 'no range on a night with no sun');
    const old = T.RNG.X.kinds.wind.set; T.RNG.X.kinds.wind.set = '2026-01-01'; assert.equal(at(5000).no, 'old'); T.RNG.X.kinds.wind.set = old;
    // Christmas takes the holiday ranges, an ordinary January day does not
    const N = T.RNG.X.kinds.dem.now; for (const k in N) if (k[0] === 'h') N[k] = [[-3000, 3000, 40]];
    const dem = d => T.rngFor('dem', 30000, d, 20, Date.parse(d + 'T09:30Z'), d + 'T03:00Z');
    assert.deepEqual([dem('2026-12-27').lo, dem('2026-12-27').h, dem('2027-01-12').lo, dem('2027-01-12').h], [27000, true, 29000, false]);
    // the CSV says what each case held and whether a range is shown for it
    const R = T.rngCsvRows(); assert.ok(R.some(r => r[0] === 'Wind (metered)' && r[2] === '0 to 6 hours' && r[4] === '60.0' && r[8] === 'no'));
    assert.ok(R.some(r => r[0] === 'National demand' && /Bank holidays/.test(r[2]) && r[4] === '80.0' && r[8] === 'yes'));
    $('[data-fc=rngcsv]').click(); const csv = await w.__lastBlob.text(); assert.match(csv, /^forecast,split,case,half_hours_tested,held_pct/); assert.match(csv, /# Data status: ESTIMATED/);
    assert.doesNotMatch(text($('#fcBody')), /NaN|undefined|Infinity/); assert.deepEqual(errors, []);
  } finally { p.w.close(); }
  // no file, or one of another version: the forecasts stand without ranges and the page says why
  for (const f of [{v: 0}, null]) {
    file = f; const q = await openPage(opts);
    try { q.$('#side [data-pg=forecasts]').click(); await q.until(() => q.T.F48.X && q.T.RNG.err, 10000);
      assert.match(q.text(q.$('#fcBody')), /The tested ranges did not load: .+ The forecasts above are shown without them\./); assert.ok(q.$('#f48Tab')); assert.deepEqual(q.errors, []);
    } finally { q.w.close(); }
  }
  WINDFC = false;
});

test('forecasts: the daily job records tomorrow once and scores earlier days', async () => {
  const {readTrack, writeTrack, update} = await import('../scripts/forecast-daily.mjs');
  const ours = [], fc = [], act = [];
  for (let sp = 1; sp <= 48; sp++) { ours[sp] = 30000 + sp; fc[sp] = 31000; act[sp] = 30500; }
  // a file from before v3 has no corr_mw column; it is added, empty for the old rows
  let rows = update(readTrack('date,sp,model,ours_mw,neso_mw,actual_mw,made_at\n2026-12-08,1,v2,29000,29500,,2026-12-07T13:15Z\n'), {tom: '2026-12-09', ours, corr: fc.map(v => v - 300), model: 'v3', made: '2026-12-08T13:15Z', fc: {'2026-12-09': fc}, act: {}});
  assert.equal(rows.size, 49);
  let csv = writeTrack(rows);
  assert.match(csv, /^date,sp,model,ours_mw,neso_mw,actual_mw,made_at,corr_mw\n2026-12-08,1,v2,29000,29500,,2026-12-07T13:15Z,\n2026-12-09,1,v3,30001,31000,,2026-12-08T13:15Z,30700\n/);
  rows.delete('2026-12-08|1'); csv = writeTrack(rows);
  // the next day: tomorrow's forecast is never rewritten; NESO's noon figure and the actual fill in
  const later = ours.map(v => v + 999);
  rows = update(readTrack(csv), {tom: '2026-12-09', ours: later, model: 'v3', made: 'z', fc: {'2026-12-09': fc}, act: {}});
  assert.equal([...rows.values()][0].ours_mw, '30001');
  rows = update(readTrack(writeTrack(rows)), {tom: '2026-12-10', ours, model: 'v2', made: 'z', fc: {'2026-12-09': fc.map(v => v - 100)}, act: {'2026-12-09': act}});
  const r1 = rows.get('2026-12-09|1');
  assert.equal(r1.neso_mw, '30900');
  assert.equal(r1.actual_mw, '30500');
  assert.equal(rows.size, 96);
  // WP-026: a run that could not reach NESO left tomorrow's figure blank; the next run fills only that blank
  rows.get('2026-12-10|1').neso_mw = ''; rows.get('2026-12-10|2').neso_mw = '30000';
  rows = update(rows, {tom: '2026-12-10', ours, model: 'v5', made: 'y', fc: {'2026-12-10': fc.map(v => v + 7)}, act: {}});
  assert.equal(rows.get('2026-12-10|1').neso_mw, '31007');
  assert.equal(rows.get('2026-12-10|2').neso_mw, '30000', 'a figure already there stays');
  // the snapshot job's missing-day check
  const {gaps} = await import('../scripts/snapshot-daily.mjs');
  assert.deepEqual(gaps(new Set(['2026-10-01', '2026-10-03']), '2026-10-05'), ['2026-10-02', '2026-10-04']);
});

test('insights: written pieces from the data, a report to send on and text to copy', async () => {
  const p = await openPage({costs: true, seed: w => Object.defineProperty(w.navigator, 'clipboard', {configurable: true, value: {writeText: async t => { w.__copied = t; }}})}), {$, w, text, until, T, blobText, errors} = p;
  $('#side [data-pg=insights]').click();
  assert.equal($('#pgInsights').hidden, false);
  assert.equal(w.localStorage.getItem('bmw_page'), 'insights');
  const piece = () => text($('#insBody .inspiece'));
  // nothing chosen and no period added up: it opens on the loaded day's piece, which is ready
  assert.match(piece(), /^Insight · .*The day in balancing/);
  // constraints: needs a period added up first, and offers to add up winter to date
  $('#insBody [data-ins=constraints]').click();
  assert.match(piece(), /Who NESO paid to turn down in Scotland, by owner group.*Add up winter to date/);
  $('#oYoY').checked = true;
  await runOwners(p, '2026-11-01', '2026-11-03');
  // the fake pays no unit to turn down, so give Moray East (Scotland, joint venture) some: 6 this period, 3 a year earlier
  const O = T.getOwn();
  O.stations.find(s => s.key === 'MOWEO').down = 6e5; O.prev.stations.find(s => s.key === 'MOWEO').down = 3e5;
  T.renderInsights();
  const c = piece();
  assert.match(c, /Insight · Sun, 1 Nov 2026 to Tue, 3 Nov 2026/);
  assert.match(c, /Who NESO paid to turn down in Scotland, Sun, 1 Nov 2026 to Tue, 3 Nov 2026, by owner group/);
  assert.match(c, /Paid to turn down in Scotland£600k100% of all turn-down/);
  assert.match(c, /Against a year earlier2\.0×/);
  assert.match(c, /Ocean Winds \(EDPR\/Engie\) received the most for turning down in Scotland: £240k, 40% of the total, followed by Diamond Green/);
  assert.match(c, /100% of the Scottish turn-down money went to wind farms/);
  assert.match(c, /The station paid most to turn down was Moray East/);
  assert.match(c, /What the data can't show.*Profit\./);
  assert.doesNotMatch(c, /NaN|undefined/);
  const C = T.insCons(O);
  assert.equal(C.byScot.reduce((a, x) => a + x.scot, 0), 6e5, 'stakes add up to the whole');
  // the report opens anywhere: no scripts
  $('#insBody [data-ins-act=report]').click();
  const rep = await blobText();
  assert.match(rep, /^<!DOCTYPE html>/);
  assert.doesNotMatch(rep, /<script/i);
  assert.match(rep, /<h1>Who NESO paid to turn down in Scotland/);
  $('#insBody [data-ins-act=copy]').click();
  await until(() => w.__copied);
  assert.match(w.__copied, /^Who NESO paid to turn down in Scotland/);
  assert.match(w.__copied, /WHAT THE DATA CAN'T SHOW\n- Profit/);
  assert.doesNotMatch(w.__copied, /<b>|&amp;/);
  // the other pieces
  $('#insBody [data-ins=costs]').click();
  assert.equal(w.localStorage.getItem('bmw_ins'), 'costs');
  await until(() => /What balancing the grid cost/.test(piece()));
  assert.match(piece(), /Constraints were \d+% of it/);
  $('#insBody [data-ins=day]').click();
  assert.match(piece(), /The day in balancing: .+ \d{4}/);
  assert.match(piece(), /The owner group paid most to turn up was/);
  $('#insBody [data-ins=demand]').click();
  assert.match(piece(), /which loads when it is needed/);
  assert.deepEqual(errors, []);
  p.w.close();
});

test('films: six on Insights, nothing fetched until pressed, each with its date, its words, its sources and a link', async () => {
  const {stat, readFile} = await import('node:fs/promises');
  const {$, w, T, text, errors} = await openPage({url: 'https://example.test/?p=insights'});
  const cards = [...w.document.querySelectorAll('#filmList [data-film]')];
  assert.deepEqual(cards.map(b => b.dataset.film), ['wind-week', 'whats-wrong', '55-days', 'every-dot', 'money-mountains', 'what-could-help']);
  assert.equal($('#pgInsights video'), null, 'no player until a film is chosen');
  assert.equal(w.document.querySelectorAll('#pgInsights h1').length, 1);
  for (const f of T.FILMS) {
    // Cloudflare serves files of up to 25 MiB
    const {size} = await stat(new URL(`../app/films/${f.id}.mp4`, import.meta.url)); assert.ok(size > 1e6 && size < 25 * 1024 * 1024, f.id);
    await stat(new URL(`../app/films/${f.id}.jpg`, import.meta.url));
    assert.match(f.to, /^\d+ (October|December) 2026$/); assert.ok(f.words.length >= 4 && f.know.length && f.src.length && f.rel.length, f.id);
    for (const [l, k] of f.rel) assert.ok($(`#side a[data-key="${k}"]`), `${f.id}: ${l}`);
    $(`#filmList [data-film="${f.id}"]`).click();
    const v = $('#filmPlay video');
    assert.equal(v.getAttribute('src'), `films/${f.id}.mp4`); assert.equal(v.getAttribute('preload'), 'none'); assert.ok(v.hasAttribute('controls') && v.hasAttribute('playsinline') && v.hasAttribute('autoplay'));
    // only the film with music starts with its sound on, and it alone has a live page
    assert.equal(v.hasAttribute('muted'), !f.snd); assert.equal(!!f.snd, f.id === 'wind-week'); assert.equal($('#filmPlay a[href$="/wind-week"]') !== null, f.id === 'wind-week');
    const t = text($('#filmPlay')); assert.ok(t.includes(`data to ${f.to}`)); assert.ok(t.includes(f.words.at(-1).replace(/\s+/g, ' ')));
    assert.equal(/On the final rates it is about £77\./.test(t), !!f.rate, f.id);
    assert.deepEqual([...w.document.querySelectorAll('#filmList [aria-expanded=true]')].map(b => b.dataset.film), [f.id]);
  }
  assert.match(w.location.search, /film=what-could-help/);
  // the written pieces redraw without touching the player
  const v = $('#filmPlay video'); $('#insBody [data-ins=day]').click(); assert.equal($('#filmPlay video'), v);
  $('#filmPlay [data-filmact=close]').click();
  assert.equal($('#filmPlay video'), null); assert.doesNotMatch(w.location.search, /film=/); assert.equal(w.document.activeElement, $('#filmList [data-film=what-could-help]'));
  // the £50 bill says what NESO's final rates give once they replace the drafts
  const P = (a, b, draft) => [{from: '2027-04-01', to: '2027-09-30', r: a, draft}, {from: '2027-10-01', to: '2028-03-31', r: b, draft}];
  assert.match(T.filmRate(P(21.67, 18.42, true)), /uses NESO's draft rates/);
  assert.match(T.filmRate(P(20, 16, false)), /On the final rates it is about £45\./);
  assert.match(T.filmRate(P(20, 16, true)), /On the latest rates it is about £45\./);
  assert.equal(T.filmRate([]), '');
  // a link opens the film without starting it; one the site doesn't have is ignored
  const d = await openPage({url: 'https://example.test/?p=insights&film=55-days'});
  assert.equal(d.$('#filmPlay video').getAttribute('src'), 'films/55-days.mp4'); assert.equal(d.$('#filmPlay video').hasAttribute('autoplay'), false);
  const x = await openPage({url: 'https://example.test/?p=insights&film=nope'}); assert.equal(x.$('#filmPlay video'), null);
  // the installer leaves the films out, so the desktop app plays them from the site
  const page = await readFile(new URL('../app/index.html', import.meta.url), 'utf8');
  assert.match(page, /media-src 'self' https:\/\/constraintiq\.uk;/);
  assert.ok(JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8')).build.files.includes('!app/films/*.mp4'));
  assert.deepEqual(errors, []);
});

test('insights expansion: eight categories, the standard format, weekly, monthly, batteries, owners, regions and forecasts', async () => {
  const p = await openPage({costs: true, battrev: true}), {$, w, text, until, T, blobText, errors} = p;
  $('#side [data-pg=insights]').click();
  const piece = () => text($('#insBody .inspiece'));
  // every category has at least one piece, and every piece a category, why it matters, sources and related pages
  const cats = [...w.document.querySelectorAll('#insBody .inscatl')].map(e => e.textContent);
  assert.deepEqual(cats, ['Thought pieces', 'Daily market findings', 'Weekly constraint reports', 'Monthly market analysis', 'Battery performance', 'Owner activity', 'Regional opportunities', 'Forecast performance']);
  for (const P of T.INS_PIECES) {
    assert.ok(T.INS_CATS.some(c => c[0] === P.cat), P.id);
    const m = T.INS_META[P.id];
    assert.ok(m && m.why.length && m.src.length && m.rel.length, P.id + ' has why, sources and related pages');
    for (const k of m.src) assert.ok(T.INS_SRC[k], P.id + ' source ' + k);
  }
  // the standard format, in order, on the day's piece
  $('#insBody [data-ins=day]').click();
  const order = ['Summary', 'Why it matters', 'Supporting evidence', 'Relevant charts', 'Data sources', 'Methodology', "What the data can't show", 'Related pages', 'Reproduce it'];
  const heads = () => [...w.document.querySelectorAll('#insBody .inspiece h3')].map(e => e.textContent);
  assert.deepEqual(heads(), order.slice(1));
  assert.match(piece(), /Summary\. /);
  assert.match(piece(), /Settlement day.*Settlement run.*indicative/);
  assert.match($('#insBody .inspiece').innerHTML, /\?p=insights&amp;ins=day&amp;date=\d{4}-/);
  // a related page opens from the piece
  $('#insBody [data-insgo=compare]').dispatchEvent(new w.MouseEvent('click', {bubbles: true, cancelable: true}));
  assert.equal(T.DVIEW(), 'compare');
  $('#side [data-pg=insights]').click();
  // the numbers behind it, long format, ending with the source line
  $('#insBody [data-ins-act=csv]').click();
  const csvT = await blobText();
  assert.match(csvT, /^section,item,column,value\r\nInputs,Settlement day,,/);
  assert.match(csvT, /\r\nKey figures,Balancing Mechanism\, net,value,|\r\nKey figures,"Balancing Mechanism, net",value,/);
  assert.match(csvT, /\r\n# Source: ConstraintIQ/);
  // weekly: adds up the last 7 days and the 7 before
  $('#insBody [data-ins=week]').click();
  assert.match(piece(), /Weekly constraint report.*Add up the last 7 days/);
  $('#insBody [data-ins-act=week]').click();
  await until(() => T.getIWK().X && !T.getIWK().busy, 20000);
  const W = T.getIWK().X;
  assert.equal(W.days, 7); assert.ok(W.prev && W.prev.days === 7, 'and the week before');
  assert.match(piece(), /Weekly report · .*Constraints this week: /);
  { const first = T.shift(T.londonToday(), -7); assert.match(piece(), new RegExp(`DayOffersBidsNESO tradesPaid to turn down\\w{3}, ${dayN(first)} \\w{3} \\d{4}${fakeM(dayN(first) + 0.8)}`), 'the week starts 7 days before today'); }
  assert.match(piece(), /no station in Scotland was paid to turn down/);
  assert.doesNotMatch(piece(), /NaN|undefined/);
  // monthly: the latest calendar month NESO has published in full
  $('#insBody [data-ins=month]').click();
  await until(() => /Balancing in October 2026/.test(piece()));
  assert.match(piece(), /Against the month before/);
  assert.match(piece(), /thermal \(the network's capacity to carry power\)/);
  assert.match(piece(), /do not cover the same month a year earlier/);
  assert.doesNotMatch(piece(), /NaN|undefined/);
  const by = T.insMonths();
  assert.equal(by['2026-11'].full, false, 'November is not complete, so it is not used');
  // regions: from the loaded day
  $('#insBody [data-ins=regions]').click();
  assert.match(piece(), /Where the grid could use storage, /);
  assert.match(piece(), /Turn-down per MW of storage/);
  assert.match(piece(), /REPD edition/);
  // owners: needs a period, then ranks owner groups with how sure the ownership is
  $('#insBody [data-ins=owners]').click();
  assert.match(piece(), /Add up winter to date/);
  await runOwners(p, '2026-11-01', '2026-11-03');
  T.renderInsights();
  assert.match(piece(), /Who was paid in balancing, .* by owner group/);
  assert.match(piece(), /How sure the ownership is/);
  assert.match(piece(), /Highest offer receipts: /);
  // batteries: from Battery revenue
  $('#insBody [data-ins=battery]').click();
  assert.match(piece(), /Add up the last 30 days/);
  await T.loadBr('2026-12-01', '2026-12-02');
  T.renderInsights();
  assert.match(piece(), /What batteries earned, /);
  assert.match(piece(), /By stream \(wholesale is an estimate\)/);
  // forecasts: asks for demand
  $('#insBody [data-ins=demand]').click();
  assert.match(piece(), /Load demand and forecasts/);
  // the report and the text carry the whole format
  $('#insBody [data-ins=week]').click();
  $('#insBody [data-ins-act=report]').click();
  const rep = await blobText();
  assert.doesNotMatch(rep, /<script/i);
  for (const s of order.slice(1)) assert.ok(rep.includes(`<h2>${s.replace("'", '&#39;')}</h2>`) || rep.includes(`<h2>${s}</h2>`), s);
  const X = T.getInsX();
  const txt = T.insText(X);
  for (const s of ['WHY IT MATTERS', 'SUPPORTING EVIDENCE', 'DATA SOURCES', 'METHODOLOGY', "WHAT THE DATA CAN'T SHOW", 'RELATED PAGES', 'REPRODUCE IT']) assert.ok(txt.includes('\n' + s + '\n'), s);
  assert.deepEqual(errors, []);
  p.w.close();
});

/* ---------- interactive charts and the dashboard builder ---------- */
// jsdom has no layout: give a chart a size, and its plot a position for pointer events
const sized = (el, W = 900, H = 300) => { Object.defineProperty(el, 'clientWidth', {configurable: true, value: W}); Object.defineProperty(el, 'clientHeight', {configurable: true, value: H}); };
const placed = el => { const sv = el.querySelector('svg'); sv.getBoundingClientRect = () => ({left: 0, top: 0, width: el.clientWidth, height: el.clientHeight, right: el.clientWidth, bottom: el.clientHeight}); };
const key = (w, el, k) => el.dispatchEvent(new w.KeyboardEvent('keydown', {key: k, bubbles: true, cancelable: true}));
const ptr = (w, el, type, x) => el.dispatchEvent(new w.MouseEvent(type, {bubbles: true, button: 0, clientX: x, clientY: 100}));

test('interactive charts: readout, legend chips, an overlay of the day, zoom and the rows behind a half-hour', async () => {
  const {w, $, T, text, errors, logs} = await openPage();
  // the fake stack has no acceptances, so give the half-hours some money before drawing
  T.MODEL().rows.forEach((r, i) => { r.off = 1000 * (i + 1); r.bid = -400 * (i % 3); r.trd = 150; });
  const el = $('#cols'); sized(el); T.MDRAW.cols();
  const bar = () => el.previousElementSibling;
  assert.ok(bar().classList.contains('icbar'), 'a toolbar sits above the chart');
  assert.equal(bar().previousElementSibling.hidden, true, 'the static legend gives way to the chips');
  const offers = () => el.querySelectorAll('rect.c-offer').length;
  assert.ok(offers() > 0);
  assert.equal(el.tabIndex, 0, 'the chart takes keyboard focus');
  assert.match(el.getAttribute('aria-label'), /Cost by half-hour: interactive/);
  // the readout shows every series at the point
  key(w, el, 'ArrowRight');
  const rd = el.querySelector('.icread');
  assert.equal(rd.hidden, false);
  assert.match(rd.textContent, /^\d\d:\d\d \(SP 1\)\nOffers .* · Trades .*\nBids /);
  assert.equal(el.querySelector('.icx').getAttribute('visibility'), 'visible');
  // a chip hides a series, and says so
  bar().querySelector('[data-ick=off]').click();
  assert.equal(offers(), 0);
  assert.equal(bar().querySelector('[data-ick=off]').getAttribute('aria-pressed'), 'false');
  bar().querySelector('[data-ick=off]').click();
  assert.ok(offers() > 0);
  // an overlay of another measure of the day, scaled to fit the one axis, with its own values in the readout
  const sel = bar().querySelector('[data-icovl]');
  assert.ok([...sel.options].some(o => o.value === 'off'));
  sel.value = 'off'; sel.dispatchEvent(new w.Event('change', {bubbles: true}));
  assert.ok(el.querySelector('path.icovl-ln'), 'the overlay is drawn');
  assert.match(text(bar()), /Offers \(paid to turn up\): /);
  key(w, el, 'ArrowRight');
  assert.match(el.querySelector('.icread').textContent, /Offers \(paid to turn up\) \(overlay, scaled to fit\): £/);
  // drag across to zoom; Reset zoom goes back
  placed(el); ptr(w, el, 'pointerdown', 200); ptr(w, el, 'pointermove', 420); ptr(w, el, 'pointerup', 420);
  const z = T.ICS.cols.z;
  assert.ok(z && z[1] > z[0] && z[1] - z[0] < 47, `zoomed to ${z}`);
  assert.match(text(bar()), /Reset zoom/);
  assert.match(text(bar()), /\d\d:\d\d to \d\d:\d\d\./);
  bar().querySelector('[data-icz]').click();
  assert.equal(T.ICS.cols.z, null);
  // + and − zoom around the point, 0 resets
  key(w, el, 'Home'); key(w, el, '+');
  assert.ok(T.ICS.cols.z);
  key(w, el, '-'); key(w, el, '-'); key(w, el, '-');
  assert.equal(T.ICS.cols.z, null, 'zooming out far enough shows the whole day');
  key(w, el, '+'); key(w, el, '0');
  assert.equal(T.ICS.cols.z, null);
  // Enter (or a click) opens the rows behind the half-hour under the chart
  key(w, el, 'Home'); key(w, el, 'ArrowRight'); key(w, el, 'Enter');
  const det = el.nextElementSibling;
  assert.ok(det.classList.contains('icdet') && !det.hidden);
  assert.match(text(det), /00:30, .* \(settlement period 2\)/);
  assert.match(text(det), /Offers \(paid to turn up\)/);
  placed(el); ptr(w, el, 'pointerdown', 600); ptr(w, el, 'pointerup', 600);
  assert.match(text(det), /settlement period 1[2-4]\)/, 'a click opens the half-hour under the pointer');
  key(w, el, 'Escape');
  assert.equal(det.hidden, true);
  // the half-hour opens as data: every unit in it
  key(w, el, 'Enter');
  const sp = T.ICS.cols.det + 1;
  det.querySelector('[data-ichh]').click();
  assert.equal(T.PF.from, sp); assert.equal(T.PF.to, sp);
  assert.equal(w.localStorage.getItem('bmw_prod'), 'halfhours');
  // on the data product's page the chart is interactive too, and a point opens the product's own detail rows
  const pc = $('#prodChart'); sized(pc); T.MDRAW.prodChart();
  assert.ok(pc.previousElementSibling.classList.contains('icbar'));
  key(w, pc, 'ArrowRight'); key(w, pc, 'Enter');
  // the fake stack has no units, so with no detail rows it falls back to the half-hour's figures
  assert.match(text(pc.nextElementSibling), /Cost by half-hour: \d+ rows? behind|No unit had accepted offers or bids in this half-hour/);
  // the stacked fuel mix: chips per fuel
  const mx = $('#cMix'); sized(mx); T.MDRAW.cMix();
  assert.ok(mx.previousElementSibling.querySelectorAll('[data-ick]').length >= 4);
  assert.equal($('#mixLeg').hidden, true);
  // a chart drawn for a report (no element) stays static
  const box = {clientWidth: 600, clientHeight: 200, innerHTML: ''};
  T.drawLines(box, [{sp: 1, t: '00:00', a: 1}, {sp: 2, t: '00:30', a: 2}], [{name: 'A', f: r => r.a, cls: 's-offer', tipFmt: String}], String, true);
  assert.match(box.innerHTML, /data-tip="00:00\nA: 1"/);
  assert.doesNotMatch(box.innerHTML, /icread|icx/);
  assert.deepEqual(errors, []);
  assert.deepEqual(logs, []);
  w.close();
});

test('dashboard builder: starter dashboards and the five role templates, every tile keeping its fields', async () => {
  const {$, w, T, text} = await openPage();
  $('#side [data-pg=builder]').click();
  const sel = $('#bldTpl'), names = [...sel.options].map(o => o.value).filter(Boolean);
  assert.deepEqual(names, ['Trading morning screen', 'Battery operator monitor', 'Scottish wind constraint tracker', 'Battery developer', 'Energy trader', 'Renewable developer', 'Generator owner', 'Market analyst']);
  for (const n of names) for (const spec of T.BLD_TPL[n]) {
    const t = T.bldClean(spec);
    assert.ok(t, `${n}: ${spec.title}`); assert.deepEqual(JSON.parse(JSON.stringify(t.y)), JSON.parse(JSON.stringify(spec.y)), `${n}: ${spec.title} keeps its measures`); assert.equal(t.x, spec.x, `${n}: ${spec.title} keeps its x`);
    assert.equal(t.series, spec.series || '', `${n}: ${spec.title} keeps its series`);
  }
  sel.value = names[0]; sel.dispatchEvent(new w.Event('change', {bubbles: true}));
  assert.equal(T.BLD().cur, names[0]);
  assert.equal(T.BLD().boards[names[0]].tiles.length, 5);
  assert.match(text($('#pgBuild')), /Made "Trading morning screen" with 5 tiles/);
  const sel2 = $('#bldTpl'); sel2.value = names[0]; sel2.dispatchEvent(new w.Event('change', {bubbles: true}));
  assert.equal(T.BLD().cur, names[0] + ' (2)', 'a second copy gets its own name');
});

test('dashboard builder: tiles from any data product, filtered, arranged, saved by name, exported and imported', async () => {
  const {w, $, T, text, errors, logs, blobText} = await openPage();
  T.showPage('builder');
  assert.equal($('#pgBuild').hidden, false);
  assert.equal(w.localStorage.getItem('bmw_page'), 'builder');
  assert.equal(w.document.querySelector('#pgTabs [data-pg=builder]').getAttribute('aria-current'), 'page');
  assert.match(text($('#bldBody')), /No tiles yet/);
  // the editor: choose a product, its fields follow
  $('[data-bact=add]').click();
  const pick = (sel, v) => { const e = $(sel); e.value = v; e.dispatchEvent(new w.Event('change', {bubbles: true})); };
  pick('#bedForm [data-bf=product]', 'halfhours');
  assert.equal($('#bedForm [data-bf=x]').value, 'start');
  assert.ok($('#bedForm [data-by=offers_gbp]').checked);
  $('#bedForm [data-by=bids_gbp]').checked = true;
  pick('#bedForm [data-bf=chart]', 'line');
  assert.match(text($('#bedPrev')), new RegExp(`${T.MODEL().rows.length} rows after filters`));
  $('#bedForm').dispatchEvent(new w.Event('submit', {bubbles: true, cancelable: true}));
  let B = T.getBld().boards['My dashboard'];
  assert.equal(B.tiles.length, 1);
  const t1 = B.tiles[0], d1 = T.bldData(t1);
  assert.equal(d1.cats.length, T.MODEL().rows.length);
  assert.deepEqual([...d1.series].map(s => s.name), ['Offers', 'Bids']);
  assert.ok(Math.abs(d1.cats.reduce((a, c) => a + c.v.Offers, 0) - d1.rows.reduce((a, r) => a + r.offers_gbp, 0)) < 1e-6);
  assert.match(w.localStorage.getItem('bmw_dash'), /"product":"halfhours"/);
  // a ranking with a filter and a limit, from the unit rows of another product
  const t2 = T.bldAdd({title: 'Top lead parties', product: 'rank', table: 'detail', chart: 'bar', x: 'lead_party', y: ['offers_gbp'], sort: 'desc', limit: 3, filters: [{f: 'fuel', op: 'ne', v: 'WIND'}]});
  const d2 = T.bldData(t2);
  assert.ok(d2.cats.length <= 3 && d2.cats.length > 0);
  assert.ok(d2.rows.every(r => r.fuel !== 'WIND'));
  for (let i = 1; i < d2.cats.length; i++) assert.ok(d2.cats[i - 1].v.Offers >= d2.cats[i].v.Offers);
  // fields that don't exist are dropped, and an unknown product is refused
  assert.deepEqual([...T.bldClean({product: 'halfhours', y: ['offers_gbp', 'nope', 'start'], x: 'nope'}).y], ['offers_gbp']);
  assert.equal(T.bldClean({product: 'nope'}), null);
  // a single figure, and a tile whose product isn't loaded says what it needs
  const t3 = T.bldAdd({title: 'Offers all day', product: 'halfhours', chart: 'number', y: ['offers_gbp'], agg: 'sum'});
  assert.equal(T.bldData(t3).value, d1.cats.reduce((a, c) => a + c.v.Offers, 0));
  T.bldAdd({title: 'Costs', product: 'costs', chart: 'line', x: 'date', y: ['total_gbp']});
  T.renderBuilder();
  const tiles = () => [...w.document.querySelectorAll('.btile h3')].map(text);
  assert.deepEqual(tiles(), ['Cost by half-hour', 'Top lead parties', 'Offers all day', 'Costs']);
  assert.match(text(w.document.querySelectorAll('.btile')[3]), /Not loaded yet\. This tile fills in once its data product is ready/);
  assert.match(text(w.document.querySelectorAll('.btile')[2]), /£/);
  // arrange: move up, wide, remove
  w.document.querySelector('[data-ti="1"] [data-bt=up]').click();
  assert.deepEqual(tiles().slice(0, 2), ['Top lead parties', 'Cost by half-hour']);
  w.document.querySelector('[data-ti="0"] [data-bt=wide]').click();
  assert.ok(w.document.querySelector('[data-ti="0"]').classList.contains('wide'));
  w.document.querySelector('[data-ti="3"] [data-bt=rm]').click();
  assert.equal(tiles().length, 3);
  // a tile's chart has the same controls, and a point opens the rows behind it
  const el = $('#bt-' + t1.id); sized(el); T.MDRAW['bt-' + t1.id]();
  assert.equal(el.previousElementSibling.querySelectorAll('[data-ick]').length, 2);
  key(w, el, 'ArrowRight'); key(w, el, 'Enter');
  assert.match(text(el.nextElementSibling), /00:00: \d+ rows? of Cost by half-hour/);
  // the tile's numbers as CSV
  w.document.querySelector('[data-ti="1"] [data-bt=csv]').click();
  assert.match((await blobText()).split('\r\n')[0], /^Starts at,Offers,Bids$/);
  // edit keeps the tile's place
  w.document.querySelector('[data-ti="1"] [data-bt=edit]').click();
  $('#bedForm [data-bf=title]').value = 'Half-hours';
  $('#bedForm').dispatchEvent(new w.Event('submit', {bubbles: true, cancelable: true}));
  assert.equal(tiles()[1], 'Half-hours');
  // dashboards by name
  $('#bldName').value = 'Winter'; $('[data-bact=new]').click();
  assert.equal(T.getBld().cur, 'Winter');
  assert.match(text($('#bldBody')), /No tiles yet/);
  $('#bldName').value = 'Winter 2026'; $('[data-bact=rename]').click();
  assert.deepEqual(Object.keys(T.getBld().boards), ['My dashboard', 'Winter 2026']);
  $('[data-bact=del]').click();
  assert.match(text($('[data-bact=del]')), /are you sure/);
  $('[data-bact=del]').click();
  assert.deepEqual(Object.keys(T.getBld().boards), ['My dashboard']);
  // export and import (merged, with clashing names numbered)
  $('[data-bact=export]').click();
  const exp = await blobText();
  assert.match(exp, /"kind": "constraintiq-dashboards"/);
  assert.deepEqual({...T.bldImport(exp.replace('constraintiq-dashboards', 'bm-winners-dashboards').replace('"My dashboard"', '"Old export"'))}, {n: 1, skipped: 0}, 'an export saved under the old name still opens');
  const r = T.bldImport(exp);
  assert.deepEqual({...r}, {n: 1, skipped: 0});
  assert.deepEqual(Object.keys(T.getBld().boards), ['My dashboard', 'Old export', 'My dashboard (2)']);
  assert.equal(T.getBld().boards['My dashboard (2)'].tiles.length, 3);
  assert.throws(() => T.bldImport('{"x":1}'), /not a ConstraintIQ dashboards export/);
  assert.throws(() => T.bldImport('nope'), /not JSON/);
  // without a key, everything above worked and the AI part says what it needs
  assert.match(text($('.bai')), /Claude API key: not set/);
  assert.deepEqual(errors, []);
  assert.deepEqual(logs, []);
  w.close();
});

// the fake Claude API: tiles for a request, a commentary for a tile
function fakeClaude(calls, state = {}) {
  return (url, init) => {
    const body = JSON.parse(init.body);
    calls.push({url, headers: init.headers, body});
    if (state.status) return Promise.resolve({ok: false, status: state.status, json: async () => ({type: 'error', error: {type: 'authentication_error', message: 'invalid x-api-key'}})});
    const ans = /commentary/.test(body.system)
      ? {commentary: 'Offers were highest in the morning, at £1m.', caveat: 'Cashflow is not profit.'}
      : {answer: 'One tile compares offers and bids by half-hour.', tiles: [
        {title: 'Offers and bids by half-hour', product: 'halfhours', table: 'summary', chart: 'line', x: 'start', y: ['offers_gbp', 'bids_gbp'], series: '', agg: 'sum', filters: [], sort: 'x', limit: 0, index: false, why: 'Shows when the money went.'},
        {title: 'Made up', product: 'no-such-product', table: 'summary', chart: 'bar', x: '', y: [], series: '', agg: 'sum', filters: [], sort: 'x', limit: 0, index: false, why: ''}]};
    return Promise.resolve({ok: true, status: 200, json: async () => ({id: 'msg_1', type: 'message', role: 'assistant', model: 'claude-opus-5-5', stop_reason: 'end_turn', content: [{type: 'text', text: JSON.stringify(ans)}]})});
  };
}

test('dashboard builder (WP-017): role templates on real data, duplicate, share link, dashboard date, data sources, scheduled report, kept across sessions', async () => {
  const {w, $, T, text, until, errors} = await openPage();
  T.showPage('builder');
  const pick = (sel, v) => { const e = $(sel); e.value = v; e.dispatchEvent(new w.Event('change', {bubbles: true})); };
  // every role template draws the loaded day's real rows, or says what its period tile needs
  for (const n of T.BLD_ROLES) {
    pick('#bldTpl', n);
    const B = T.getBld().boards[n];
    assert.equal(B.tiles.length, T.BLD_TPL[n].length, n);
    let drawn = 0;
    for (const t of B.tiles) { const d = T.bldData(t); assert.ok(!d.err, `${n}: ${t.title}: ${d.err}`); if (!d.wait && d.n > 0) drawn++; }
    assert.ok(drawn >= 2, `${n}: ${drawn} tiles draw the loaded day's rows`);
    assert.equal($('#pgBuild').querySelectorAll('.btile details.bsrc').length, B.tiles.length, 'each tile explains its data');
  }
  pick('#bldSel', 'Energy trader');
  assert.match(text($('.btile details.bsrc')), /Source.*Elexon/);
  assert.match(text($('.btile details.bsrc')), /System buy price/);
  // duplicate
  $('[data-bact=dup]').click();
  let bd = T.getBld();
  assert.equal(bd.cur, 'Energy trader (copy)');
  assert.equal(bd.boards['Energy trader (copy)'].tiles.length, 6);
  assert.notEqual(bd.boards['Energy trader (copy)'].tiles[0].id, bd.boards['Energy trader'].tiles[0].id);
  // a share link holds the layout only
  bd.boards['Energy trader (copy)'].tiles[0].note = 'private note';
  const url = T.bldShareLink('Energy trader (copy)'), q = new URL(url).searchParams;
  assert.equal(q.get('p'), 'builder');
  const sh = T.bldShareRead(q.get('dash'));
  assert.equal(sh.name, 'Energy trader (copy)');
  assert.equal(sh.board.tiles.length, 6);
  assert.ok(!JSON.stringify(sh).includes('private note'), 'no notes in the link');
  assert.equal(T.bldShareRead('not-a-dashboard'), null);
  $('[data-bact=share]').click();
  assert.equal($('#bldShareUrl').value, url);
  // export this dashboard only
  $('[data-bact=export1]').click();
  assert.match(text($('#bldMsg')), /Saved constraintiq-dashboard-energy-trader-copy\.json/);
  // dashboard date: set a day, it loads
  const D0 = T.MODEL().D, D1 = T.shift(D0, -1);
  pick('#bldDate', D1);
  await until(() => T.MODEL()?.D === D1 && !$('#go').disabled);
  assert.equal(T.getBld().boards[T.getBld().cur].date, D1);
  T.showPage('builder');
  assert.match(text($('#bldDateNote')), /is set to .+, and that day is loaded/);
  $('[data-bact=dateclear]').click();
  assert.equal(T.getBld().boards[T.getBld().cur].date, '');
  assert.match(text($('#bldDateNote')), /Day tiles show the day loaded/);
  // a weekly report: due now, made on download, then due in a week
  assert.equal(T.bldDue({every: 'weekly', last: '2026-12-01'}, '2026-12-05'), '2026-12-08');
  assert.equal(T.bldDue({every: 'monthly', last: '2026-11-30'}, '2026-12-05'), '2026-12-30');
  assert.equal(T.bldDue({every: 'off', last: ''}, '2026-12-05'), null);
  pick('#bldEvery', 'weekly');
  assert.match(text($('.bdue')), /weekly report for this dashboard is due/);
  assert.equal($('#side [data-key=builder] .ndot').hidden, false, 'the menu marks a report due');
  const html = T.bldReport(T.getBld().cur);
  // every standard part; jsdom draws no tile charts, so only the charts can be missing here (WP-022)
  assert.deepEqual(Object.entries(T.repAudit(html)).filter(([, v]) => !v).map(([k]) => k).filter(k => k !== 'charts'), []);
  assert.match(html, /<h2>Key figures<\/h2><ul><li>/);
  assert.match(html, /<h2>System buy price against the market index<\/h2>/);
  assert.match(html, /Source: ConstraintIQ/);
  assert.ok(!/<script/i.test(html), 'no scripts in the report');
  $('.bdue [data-bact=report]').click();
  assert.equal(T.getBld().boards[T.getBld().cur].sched.last, T.londonToday());
  assert.match(text($('#bldDateNote').parentNode), /Next weekly report due/);
  assert.equal($('#side [data-key=builder] .ndot').hidden, true);
  assert.deepEqual(errors, []);
  // kept across sessions: a new page with the same storage has every dashboard, the date and the schedule
  const saved = w.localStorage.getItem('bmw_dash');
  const p2 = await openPage({seed: x => x.localStorage.setItem('bmw_dash', saved)});
  p2.T.showPage('builder');
  const b2 = p2.T.getBld();
  assert.ok(T.BLD_ROLES.every(n => b2.boards[n]), 'every role dashboard is still there');
  assert.equal(b2.boards['Energy trader (copy)'].sched.every, 'weekly');
  // a shared link opens on the builder and offers the dashboard
  const p3 = await openPage({url: url.replace(/^https?:\/\/[^/]+\/?/, 'https://example.test/')});
  assert.equal(p3.$('#pgBuild').hidden, false);
  assert.match(p3.text(p3.$('.bshare')), /A dashboard was shared with you: Energy trader \(copy\), 6 tiles/);
  p3.$('.bshare [data-bact=shareadd]').click();
  assert.equal(p3.T.getBld().boards['Energy trader (copy)'].tiles.length, 6);
  assert.equal(p3.T.getBSHARE(), null);
});

test('dashboard builder AI in a browser: proposes tiles from the schemas and writes a commentary, with the key kept in the browser', async () => {
  const calls = [], state = {}, KEY = 'sk-ant-test-0123456789abcdef';
  const {w, $, T, text, until, errors, logs} = await openPage({claude: fakeClaude(calls, state)});
  T.showPage('builder');
  await until(() => T.BAI.key);
  // without a key nothing is sent
  $('#baiQ').value = 'compare offers and bids by half-hour';
  $('[data-bact=ask]').click();
  await until(() => /Add your Claude API key/.test(text($('.bai'))));
  assert.equal(calls.length, 0);
  // the key is kept in this browser, and the page says it isn't encrypted
  $('#aiKey').value = 'not a key!';
  $('[data-bact=aikey]').click();
  await until(() => /does not look like a Claude API key/.test(text($('.bai'))));
  $('#aiKey').value = KEY; $('#aiKeyRem').checked = true;
  $('[data-bact=aikey]').click();
  await until(() => /Claude API key: saved/.test(text($('.bai'))));
  assert.equal(w.localStorage.getItem('bmw_aikey'), KEY);
  assert.match(text($('.baikey')), /not encrypted/);
  // suggest tiles: one request with the schemas, the key only in its header
  $('[data-bact=ask]').click();
  await until(() => !T.BAI.busy && calls.length === 1);
  const c = calls[0];
  assert.equal(c.url, 'https://api.anthropic.com/v1/messages');
  assert.equal(c.headers['x-api-key'], KEY);
  assert.equal(c.headers['anthropic-version'], '2026-10-21');
  assert.equal(c.headers['anthropic-dangerous-direct-browser-access'], 'true');
  assert.equal(c.body.model, 'claude-opus-5-5');
  assert.equal(c.body.output_config.format.type, 'json_schema');
  assert.ok(!JSON.stringify(c.body).includes(KEY), 'the key is not in the body');
  const u = JSON.parse(c.body.messages[0].content);
  assert.equal(u.request, 'compare offers and bids by half-hour');
  const hh = u.catalogue.find(p => p.id === 'halfhours');
  assert.equal(hh.ready, true);
  assert.ok(hh.summary.fields.some(f => f.k === 'offers_gbp' && f.desc));
  assert.ok(hh.summary.example.length <= 3);
  assert.ok(!('example' in hh.detail), 'no detail rows are sent');
  assert.ok(u.catalogue.every(p => !p.detail.example));
  // the proposal that names a real product is offered; the made-up one is dropped
  assert.match(text($('.bai')), /One tile compares offers and bids by half-hour/);
  assert.equal(w.document.querySelectorAll('.bprops li').length, 1);
  w.document.querySelector('[data-baip="0"]').click();
  const B = T.getBld().boards['My dashboard'];
  assert.equal(B.tiles.length, 1);
  assert.equal(B.tiles[0].y.join(), 'offers_gbp,bids_gbp');
  // a commentary from the summed-up points the tile draws
  w.document.querySelector('[data-ti="0"] [data-bt=explain]').click();
  await until(() => !T.BAI.busy && calls.length === 2);
  const n = JSON.parse(calls[1].body.messages[0].content);
  assert.equal(n.points.length, T.MODEL().rows.length);
  assert.deepEqual(Object.keys(n.points[0]), ['Starts at', 'Offers', 'Bids']);
  assert.ok(n.columns.every(f => f.desc));
  assert.match(text($('.btile')), /Offers were highest in the morning, at £1m\. Cashflow is not profit\.\s*Written by Claude from the numbers in this tile/);
  assert.match(T.getBld().boards['My dashboard'].tiles[0].note, /Cashflow is not profit/);
  // a refused key is said plainly, and never written to a log
  state.status = 401;
  $('[data-bact=ask]').click();
  await until(() => !T.BAI.busy && calls.length === 3);
  assert.match(text($('.bai')), /did not accept the key/);
  assert.ok(logs.every(l => !l.includes(KEY)));
  // removing the key
  $('[data-bact=aikeyrm]').click();
  await until(() => /Claude API key: not set/.test(text($('.bai'))));
  assert.equal(w.localStorage.getItem('bmw_aikey'), null);
  assert.deepEqual(errors, []);
  w.close();
});

test('dashboard builder AI in the desktop app: the page sends only the request body; the key stays in the main process', async () => {
  let saved = null;
  const asks = [];
  const {w, $, T, text, until, errors, counts} = await openPage({bmw: () => ({ai: {
    status: async () => ({set: !!saved, encrypted: true}),
    setKey: async k => { saved = k; return {set: !!k, encrypted: true}; },
    ask: async body => { asks.push(body); return {json: {stop_reason: 'end_turn', content: [{type: 'text', text: JSON.stringify({answer: 'Done.', tiles: []})}]}}; }}})});
  T.showPage('builder');
  await until(() => T.BAI.key);
  $('#aiKey').value = 'sk-ant-desktop-0123456789';
  $('[data-bact=aikey]').click();
  await until(() => /Claude API key: saved/.test(text($('.bai'))));
  assert.match(text($('.baikey')), /encrypted by Windows/);
  assert.equal(w.localStorage.getItem('bmw_aikey'), null, 'nothing kept in the page');
  $('#baiQ').value = 'what was paid by fuel';
  $('[data-bact=ask]').click();
  await until(() => !T.BAI.busy && asks.length === 1);
  assert.equal(asks[0].model, 'claude-opus-5-5');
  assert.ok(!JSON.stringify(asks[0]).includes('sk-ant'));
  assert.equal(counts.claude || 0, 0, 'the page itself calls nobody');
  assert.match(text($('.bai')), /Done\./);
  assert.deepEqual(errors, []);
  w.close();
});

const aiMod = createRequire(import.meta.url)('../ai.js');
test('ai module: only the builder\'s requests, the key only in the header to api.anthropic.com, kept by the key store', async () => {
  const ok = {model: 'claude-opus-5-5', max_tokens: 16000, system: 'S', messages: [{role: 'user', content: 'Q'}], output_config: {effort: 'medium', format: {type: 'json_schema', schema: {type: 'object'}}}, fallbacks: 'default'};
  assert.deepEqual(aiMod.cleanBody(ok), ok);
  assert.throws(() => aiMod.cleanBody({...ok, model: 'claude-fable-5-2'}), /not allowed/);
  assert.throws(() => aiMod.cleanBody({...ok, tools: []}), /tools is not allowed/);
  assert.throws(() => aiMod.cleanBody({...ok, max_tokens: 64000}), /max_tokens/);
  assert.throws(() => aiMod.cleanBody({...ok, messages: [{role: 'assistant', content: 'x'}]}), /first message/);
  assert.throws(() => aiMod.cleanBody({...ok, messages: [{role: 'user', content: [{type: 'image'}]}]}), /text/);
  assert.throws(() => aiMod.cleanBody({...ok, messages: [{role: 'user', content: 'x'.repeat(700000)}]}), /too large/);
  // the key store (shared with the Europe keys' code) keeps only the Claude key
  const files = {}, fs = {readFileSync: f => { if (!(f in files)) throw Object.assign(new Error('no'), {code: 'ENOENT'}); return files[f]; }, writeFileSync: (f, v) => { files[f] = v; }, renameSync: (a, b) => { files[b] = files[a]; delete files[a]; }};
  const safe = {isEncryptionAvailable: () => true, encryptString: s => Buffer.from('enc:' + s), decryptString: b => b.toString().slice(4)};
  const keys = europe.keyStore(fs, 'ai.json', safe, aiMod.SOURCES);
  assert.deepEqual(keys.status(), {claude: false, encrypted: true});
  const calls = [];
  const fetch = async (url, init) => { calls.push({url, init}); return calls.length === 1 ? {ok: false, status: 529, json: async () => ({})} : {ok: true, status: 200, json: async () => ({content: [{type: 'text', text: '{}'}]})}; };
  const ask = aiMod.claudeFetcher(keys, {fetch, wait: async () => {}});
  await assert.rejects(ask(ok), e => e.code === 'NOKEY');
  assert.throws(() => keys.set('claude', {key: 'bad key!'}), /does not look like a key/);
  keys.set('claude', {key: 'sk-ant-abc-0123456789'});
  assert.ok(!files['ai.json'].includes('sk-ant'), 'kept encrypted');
  const r = await ask(ok);
  assert.deepEqual(r, {json: {content: [{type: 'text', text: '{}'}]}});
  assert.equal(calls.length, 2, 'an overloaded answer is retried');
  assert.equal(calls[1].url, 'https://api.anthropic.com/v1/messages');
  assert.equal(calls[1].init.headers['x-api-key'], 'sk-ant-abc-0123456789');
  assert.equal(calls[1].init.headers['anthropic-version'], '2026-10-21');
  assert.ok(!calls[1].init.body.includes('sk-ant'));
  const bad = aiMod.claudeFetcher(keys, {fetch: async () => ({ok: false, status: 401, json: async () => ({error: {message: 'invalid x-api-key'}})})});
  await assert.rejects(bad(ok), e => e.code === 'BADKEY' && !e.message.includes('sk-ant'));
  keys.set('claude', null);
  assert.equal(keys.get('claude'), null);
});

/* ---------- battery revenue ---------- */
test('battery revenue: the Balancing Mechanism, response and reserve and a wholesale estimate per battery and per MW a year', async () => {
  // a gas unit sharing Coalburn's station code: its £1m must not count as the battery's
  BR_CF = {offer: {'T_COALB-1': 2e4, 'T_COALB-9': 1e6}, bid: {'T_COALB-1': -5e3}};
  REF.push({elexonBmUnit: 'T_COALB-9', nationalGridBmUnit: 'COALB-9', bmUnitName: 'Coalburn gas', fuelType: 'CCGT', leadPartyName: 'Gas Co', transmissionLossFactor: 0.98, gspGroupId: '_N', interconnectorId: null, bmUnitType: 'T'});
  try {
    const {w, $, T, text, errors, logs, counts} = await openPage({battrev: true});
    T.showPage('battrev');
    assert.equal($('#pgBattRev').hidden, false);
    assert.equal(w.localStorage.getItem('bmw_page'), 'battrev');
    assert.match(text($('#brRes')), /Choose a period/);
    assert.equal(T.BR.X, null, 'nothing loads on opening the page');
    assert.deepEqual([...w.document.querySelectorAll('[data-brpre]')].map(b => b.dataset.brpre), ['7', '30', 'winter']);
    assert.equal($('#brWs').checked, true, 'the wholesale estimate is on by default');
    await T.loadBr('2026-12-02', '2026-12-01');
    const X = T.BR.X, c = X.list.find(x => x.key === 'COALB');
    assert.equal(X.days, 2);
    assert.equal(X.list.length, 1, 'only batteries: the gas and wind units are left out');
    // per day: BM £20k − £5k; response 100 × 4 h, quick reserve 200 × ½ h; wholesale 400 MWh out at £140 (half-hour 31 takes 30's price) less 400 MWh in at £40
    assert.deepEqual(Object.keys(T.brMixed()), ['COALB']);
    assert.equal(c.bm, 30000, 'the battery units alone at a mixed station');
    assert.equal(c.svc.dc, 800, 'response split by the product NESO names'); assert.equal(c.svc.resp, 0); assert.equal(c.respAll, 800);
    assert.equal(c.svc.qr, 200); assert.equal(c.res, 200); assert.equal(c.anc, 1000);
    assert.equal(c.imw, T.BATT.COALB.imw, 'import MW from the unit list');
    assert.equal(c.cov.complete, true, 'every stream for every day'); assert.equal(X.T.complete, 1); assert.equal(X.T.prod, true);
    assert.equal(c.neg, -160, 'the part that cleared below zero, kept apart (it is inside the net)');
    assert.equal(Math.round(c.ws), 80000);
    assert.equal(Math.round(c.exp), 800); assert.equal(Math.round(c.imp), 800);
    assert.equal(Math.round(c.total), 111000);
    assert.ok(Math.abs(c.permw - 111000 / T.BATT.COALB.mw * 365 / 2) < 1e-6);
    assert.ok(Math.abs(c.fph - 400 / T.BATT.COALB.mw) < 1e-9, 'full-power hours a day');
    assert.equal(X.other.length, 1); assert.equal(X.other[0].unit, 'AG-XYZ01'); assert.equal(X.other[0].v, 400);
    assert.equal(X.daily.length, 2); assert.equal(Math.round(X.daily[0].total), 55500);
    // NESO is asked once per results resource and never for the buy orders; PN in one call per 40 units a day
    assert.equal(counts.auction.length, 2);
    assert.ok(counts.auction.every(u => /"technologyType"='Batteries'/.test(u) && /GROUP BY 1,2,3,7/.test(u) && /"auctionProduct" pr/.test(u)));
    assert.equal(counts.pn, 2 * Math.ceil(Object.values(T.BATT).reduce((a, b) => a + b.u.length, 0) / 40));
    // the page: key figures, findings, the table, groups, units outside the list, caveats
    const body = text($('#brRes'));
    assert.match(text($('#brKeys')), /Great Britain fleet, per MW a year/);
    assert.match(body, /1 batteries across Great Britain with .* earned £111k over 2 days/);
    assert.match(body, /27% came from the Balancing Mechanism, 1% came from response and reserve, 72% came from wholesale trading \(estimated\)/);
    assert.match(body, /AG-XYZ01Aggregator Ltd£400/);
    assert.match(body, /Cashflow is not profit/);
    assert.match(body, /net of £160 the batteries paid NESO for services that cleared below zero/);
    assert.match(body, /Response and reserve can be below zero/);
    assert.match(text($('#brStatus')), /1 Dec 2026 to Wed, 2 Dec 2026: 2 days added up/);
    assert.equal($('#brTbl tbody tr td:nth-child(3)').textContent.includes('COALB'), true);
    // stream by stream: measured and estimated apart, with per MW a year
    const st = text($('#brStreams'));
    assert.match(st, /Dynamic ContainmentMeasured ACTUAL£800/);
    assert.match(st, /Quick reserveMeasured ACTUAL£200/);
    assert.match(st, /Wholesale tradingEstimate ESTIMATED£80k/);
    assert.doesNotMatch(st, /product not named/, 'no unnamed response line when every product is named');
    assert.match(text($('#brKeys')), /Data coverage1 of 1/);
    assert.match(text($('#brTbl')), /Complete/);
    // over time: by week and by month, with partial periods marked
    assert.equal($('#brTrendT tbody').children.length, 2);
    const gs = $('#brRes [data-brsel=grain]'); gs.value = 'month'; gs.dispatchEvent(new w.Event('change', {bubbles: true}));
    assert.equal(w.localStorage.getItem('bmw_brgrain'), 'month');
    assert.equal($('#brTrendT tbody').children.length, 1);
    assert.match(text($('#brTrendT')), /Dec 20262 of 31/);
    const wk = T.brTrend(X, 'week');
    assert.equal(wk.length, 1); assert.equal(wk[0].k, '2026-11-30', 'weeks from Monday'); assert.equal(Math.round(wk[0].total), 111000);
    assert.ok(Math.abs(wk[0].total_mwyr - c.permw) < 1e-6, 'per MW a year is the same whatever the grain');
    const gd = $('#brRes [data-brsel=grain]'); gd.value = 'day'; gd.dispatchEvent(new w.Event('change', {bubbles: true}));
    // side by side
    const tick = $('#brTbl [data-brcmp=COALB]'); tick.checked = true; tick.dispatchEvent(new w.Event('change', {bubbles: true}));
    assert.deepEqual([...T.getBRC()], ['COALB']);
    assert.match(text($('#brCmpT')), /Duration \(MWh\)Not in the data/);
    assert.match(text($('#brCmpT')), /Data coverageComplete/);
    $('#brCmp [data-brcmpdel=COALB]').click();
    assert.equal(T.getBRC().length, 0);
    // add up by route to market
    const sel = $('#brRes [data-brsel=by]'); sel.value = 'lead'; sel.dispatchEvent(new w.Event('change', {bubbles: true}));
    assert.equal(w.localStorage.getItem('bmw_brby'), 'lead');
    assert.match(text($('#brRes')), new RegExp(T.BATT.COALB.lp));
    // the chart is interactive, with the day's figures behind a point
    const el = $('#cBr'); sized(el); T.MDRAW.cBr();
    assert.ok(el.previousElementSibling.classList.contains('icbar'));
    key(w, el, 'ArrowRight'); key(w, el, 'Enter');
    assert.match(text(el.nextElementSibling), /1 Dec 2026.*Total£56k/);
    // the data products
    const p = T.PRODUCTS.find(x => x.id === 'battrev'), g = T.PRODUCTS.find(x => x.id === 'battrevgrp');
    const S = p.summary.rows(p);
    assert.equal(S.length, 1); assert.equal(S[0].station_key, 'COALB'); assert.equal(S[0].total_gbp, c.total);
    assert.equal(S[0].dc_gbp, 800); assert.equal(S[0].response_gbp, 800); assert.equal(S[0].coverage, 'complete');
    assert.equal(p.detail.rows(p).length, 2);
    assert.equal(g.summary.rows(g)[0].total_gbp, c.total);
    assert.equal(g.detail.rows(g).length, 2);
    for (const q of [p, g]) for (const t of [q.summary, q.detail]) assert.ok((typeof t.fields === 'function' ? t.fields() : t.fields).every(f => f.desc), q.id + ' describes every column');
    T.openProduct('battrev');
    assert.match(text($('#prodBody')), /Battery revenue by battery/);
    assert.deepEqual(errors, []);
    assert.deepEqual(logs, []);
  } finally { BR_CF = null; REF.pop(); }
});

test('battery revenue: without the wholesale estimate nothing is downloaded for it, and a NESO failure is named', async () => {
  BR_CF = {offer: {'T_COALB-1': 2e4}};
  try {
    const {$, T, text, logs, counts} = await openPage({battrev: 'fail'});
    T.showPage('battrev');
    $('#brWs').click();
    assert.equal(T.BR.ws, false);
    await T.loadBr('2026-12-01', '2026-12-01');
    assert.equal(counts.pn || 0, 0);
    const X = T.BR.X;
    assert.equal(X.ws, false); assert.equal(X.anc, false);
    assert.equal(X.list[0].total, 2e4);
    // missing streams are missing, never zero
    assert.equal(X.list[0].cov.complete, false);
    assert.match(T.BR.X.list[0].cov.gaps.join('; '), /response and reserve not loaded; wholesale not estimated/);
    assert.match(text($('#brStreams')), /Dynamic ContainmentMeasured ACTUALNot loaded: missing, not zero/);
    assert.match(text($('#brStreams')), /Wholesale tradingEstimate ESTIMATEDNot estimated: missing, not zero/);
    assert.match(text($('#brTbl')), /Partial: response and reserve not loaded/);
    assert.match(text($('#brStatus')), /NESO's auction results did not load .* response and reserve are missing/);
    assert.match(text($('#brRes')), /Not estimated/);
    assert.ok(logs.some(l => /battery revenue: NESO auction results/.test(l)));
  } finally { BR_CF = null; }
});

test('battery revenue: when NESO refuses the product column, response is still counted, as one line', async () => {
  BR_CF = {offer: {'T_COALB-1': 2e4}};
  try {
    const {$, T, text, logs, counts} = await openPage({battrev: 'noprod'});
    T.showPage('battrev'); $('#brWs').click();
    await T.loadBr('2026-12-01', '2026-12-01');
    const c = T.BR.X.list[0];
    assert.equal(c.svc.resp, 400); assert.equal(c.svc.dc, 0); assert.equal(c.respAll, 400);
    assert.equal(T.BR.X.T.prod, false);
    assert.match(text($('#brStreams')), /Response, product not namedMeasured ACTUAL£400/);
    assert.ok(logs.some(l => /NESO results by product \(trying without\)/.test(l)));
    assert.ok(counts.auction.every(u => !u.includes('"auctionProduct"')));
  } finally { BR_CF = null; }
});

/* ---------- the page stays responsive while the demand model is fitted ---------- */
test('demand: the data is fetched only by a view that shows it, once', async () => {
  // a browser whose demand section never comes near the screen
  const seed = w => { w.IntersectionObserver = class { observe() { w.__watched = true; } disconnect() {} }; };
  // the day load asks for its own day's demand and solar, from a date to the same date: not these
  const oneDay = u => /from=([-\d]+)&to=\1&|From=([-\d]+)&settlementDateTo=\2$/i.test(u);
  const isDem = u => !oneDay(u) && /\/demand\/outturn\?|\/datasets\/NDF|demand\/day-ahead|open-meteo|wind-and-solar\?from|EMBEDDED|embedded-wind|08e41551/.test(decodeURIComponent(u));
  const open = async (url, extra) => {
    const asked = [], p = await openPage({url: 'https://example.test/' + url, demand: true, demDays: 60, demFc: 10, open: fakeMeteo, seed: w => { seed(w); extra?.(w); },
      wrapFetch: f => (u, i) => { if (isDem(String(u))) asked.push(String(u)); return f(u, i); }});
    await p.until(() => p.w.__watched, 10000);
    return {...p, asked, loaded: () => p.until(() => p.T.DEM.act && !p.T.DEM.busy, 15000)};
  };
  const settle = w => new Promise(r => w.setTimeout(r, 60));
  // pages that don't show it fetch none of it, whichever is opened
  const p = await open('?p=home'), {T, w, $, asked, errors, text} = p;
  try {
    for (const g of ['settlement', 'overview', 'live', 'owners', 'insights', 'evidence', 'siting', 'area', 'builder', 'data', 'home']) { T.showPage(g === 'settlement' ? 'day' : g === 'data' ? 'products' : g); await settle(w); }
    assert.deepEqual(asked, [], 'no demand data asked for');
    assert.ok(!T.DEM.act && !T.DEM.busy);
    // the Command Centre's next 48h asks for it, and shows it when it arrives
    T.showPage('overview'); $('#ccIntelTabs [data-ci=risk]').click();
    assert.ok(T.DEM.busy);
    assert.match(text($('#ccIntel')), /demand forecast for tomorrow is loading/);
    await p.loaded();
    assert.doesNotMatch(text($('#ccIntel')), /is loading/);
    const n = asked.length; assert.ok(n > 0);
    T.showPage('forecasts'); await settle(w); T.showPage('overview'); await settle(w);
    assert.equal(asked.filter(u => /demand\/outturn\?/.test(u)).length, asked.slice(0, n).filter(u => /demand\/outturn\?/.test(u)).length, 'not fetched twice');
    assert.deepEqual(errors, []);
  } finally { w.close(); }
  // every other view that shows it asks by itself, from a link too
  const tile = {id: 'a', title: 'Demand', product: 'demand', table: 'detail', chart: 'table', x: 'sp', y: ['demand_mw'], agg: 'avg', filters: []};
  for (const [name, url, extra] of [['Forecasts', '?p=forecasts'], ['a demand data product', '?p=product&prod=demand'], ['the demand Insight', '?p=insights&ins=demand'],
    ['the next 48h tab, remembered', '?p=overview', w => w.localStorage.setItem('bmw_cci', 'risk')],
    ['a dashboard with a demand tile', '?p=builder', w => w.localStorage.setItem('bmw_dash', JSON.stringify({v: 1, cur: 'D', boards: {D: {tiles: [tile]}}}))]]) {
    const q = await open(url, extra);
    try { await q.loaded().catch(() => assert.fail(name + ' did not load the demand data')); assert.deepEqual(q.errors, [], name); } finally { q.w.close(); }
  }
});

test('demand: a half-hour\'s UTC hour is right across the clock changes, whatever order days are asked in', async () => {
  const {w, T} = await openPage();
  try {
    const want = {'2026-01-15|1': '2026-01-15T00', '2026-07-15|1': '2026-07-14T23', '2026-07-15|3': '2026-07-15T00', '2026-03-28|48': '2026-03-28T23', '2026-03-30|1': '2026-03-29T23', '2026-10-24|1': '2026-10-23T23', '2026-10-26|1': '2026-10-26T00'};
    for (const ks of [Object.keys(want), Object.keys(want).reverse()]) for (const k of ks) { const [D, sp] = k.split('|'); assert.equal(T.spHour(D, +sp), want[k], k); }
  } finally { w.close(); }
});

test('demand: the model is worked out only near the screen, in steps, so the page never freezes', async () => {
  // a stand-in IntersectionObserver the test can fire by hand
  let fire = null;
  const seed = w => { w.IntersectionObserver = class { constructor(cb) { fire = () => cb([{isIntersecting: true}]); } observe() {} disconnect() {} }; };
  const p = await openPage({demand: true, demDays: 120, demFc: 20, open: fakeMeteo, seed}), {$, w, text, until, T, errors, logs} = p;
  try {
    assert.ok(w.document.querySelector('link[rel=icon][href^="data:image/svg+xml"]'), 'an inline favicon: no /favicon.ico request');
    await until(() => fire, 10000);
    assert.match(text($('#demBody')), /Loads when you scroll down to here/);
    assert.ok(!T.DEM.act && !T.DEM.busy, 'nothing fetched before the section is near the screen');
    assert.equal(Object.keys(T.LMOD).length, 0, 'nothing fitted either');
    fire();
    assert.ok(T.DEM.busy, 'loading once it is near');
    await until(() => T.FITQ.demand, 10000);
    assert.match(text($('#demBody')), /Working out the demand model/, 'fitting in steps');
    await until(() => !T.FITQ.demand && /Forecasts: NESO against our model/.test(text($('#demBody'))), 20000);
    assert.ok(Object.keys(T.LMOD).length >= 2);
    // afterFits: fits what the function asks for, in steps, then runs it
    const S = T.SPEC_V2, before = T.shift(T.DEM.to, -3);
    let runs = 0;
    const r = await T.afterFits(() => { runs++; return T.labTest(S, 2).rows.length; });
    assert.equal(r, 2); assert.equal(runs, 3, 'two missing fits, then the run that succeeds');
    assert.ok(T.LMOD[S.key + '|' + before] || T.LMOD[S.key + '|' + T.shift(T.DEM.to, -1)]);
    assert.deepEqual(errors, []);
    assert.deepEqual(logs, []);
  } finally { p.w.close(); }
});

/* ---------- going live on a domain of its own ---------- */
test('go-live: on a domain of its own the page finds its proxy, and the About page gives privacy, credits and corrections', async () => {
  const seen = [];
  const p = await openPage({url: 'https://bm.example.org/', proxy: viaProxy(seen, 'https://bm.example.org'), seed: w => { w.__bmwTest.publicWeb = true; }});
  const {$, w, text, until, T, errors} = p;
  try {
    await until(() => w.bmw?.europe?.web, 5000);
    assert.equal(w.localStorage.getItem('bmw_proxy'), null, 'found by itself, nothing saved');
    assert.equal(w.bmw.desktop, undefined);
    // the footer credits Elexon and links to the page
    assert.match(text($('footer.band')), /Contains BMRS data © Elexon Limited copyright and database right \d{4}/);
    $('footer.band [data-goabout]').click();
    assert.equal($('#pgAbout').hidden, false);
    assert.equal(w.localStorage.getItem('bmw_page'), 'about');
    assert.equal($('#side a[data-key=about]').getAttribute('aria-current'), 'page');
    const body = text($('#pgAbout'));
    // who runs it: one name, in one place, first on the page; the terms and the privacy text point to it, and every footer links to it
    assert.match(body, /^About ?About ConstraintIQ.{0,200}Who runs it ?ConstraintIQ is run by Huw Neyroud, independently and in a personal capacity\./);
    assert.equal(body.split($('#abBy').textContent).length, 2, 'the name is written once');
    assert.doesNotMatch(body, /business analyst/i);
    assert.match(body, /Who is responsible\. The person named at the top of this page\./);
    assert.match(body, /run in a personal capacity by the person named at the top of this page/);
    for (const f of [$('footer.band'), $('#pgEurope')]) assert.equal(text(f.querySelector('[data-goabout=abWho]')), 'Who runs ConstraintIQ');
    for (const b of w.document.querySelectorAll('[data-goabout]')) assert.ok(b.dataset.goabout && $('#pgAbout #' + b.dataset.goabout), 'leads somewhere: ' + b.textContent);
    assert.match(body, /No advertising, and no cookies unless you say yes/);
    assert.match(body, /The address itself is not kept/);
    assert.match(body, /Weather data by Open-Meteo\.com, CC BY 4\.0/);
    assert.match(body, /Supported by National Energy SO Open Data/);
    assert.match(body, /not affiliated with or endorsed by/i);
    assert.ok($('#pgAbout a[href*="copyright-licence-bmrs-data"]'), 'a link to Elexon\'s licence');
    assert.match(body, /Cashflow is not profit/);
    assert.match(text($('#aboutContact')), /please tell us at corrections@constraintiq\.uk, with the station/);
    assert.equal($('#aboutContact a').getAttribute('href'), 'mailto:corrections@constraintiq.uk');
    assert.match($('#aboutEnq a[href^=mailto]').getAttribute('href'), /^mailto:enquiries@constraintiq\.uk\?subject=/);
    assert.match(text($('#abMail')), /Corrections and enquiries .* only to reply.* within 12 months of the last one\./);
    assert.equal($('#admBtn'), null, 'no Admin on a public domain');
    assert.equal($('#nvAdmin'), null, 'nor its heading');
    assert.deepEqual(errors, []);
  } finally { w.close(); }
});

// ConstraintIQ Pro is coming soon: nothing is sold; the free limits mention it, and the watchlist holds three
test('pro: coming soon, with nothing to buy, and a watchlist of three stations', async () => {
  const p = await openPage({url: 'https://constraintiq.example/', seed: w => { w.__bmwTest.publicWeb = true; }});
  const $$ = s => [...p.w.document.querySelectorAll(s)];
  assert.equal(p.T.isPro(), false); assert.equal(p.T.cmpMax(), 31); assert.equal(p.T.ownMax(), 184); assert.equal(p.T.brMax(), 92);
  for (let i = 0; i < 4; i++) $$('#rank [data-watch]').filter(b => b.getAttribute('aria-pressed') === 'false')[0].click();
  assert.equal(p.T.WATCH().length, 3); assert.match(p.$('#watchTbl').textContent, /holds 3 stations.*coming soon/);
  assert.equal(p.$('#watchSec').hidden, false); assert.equal($$('#watchTbl tbody tr').length, 3);
  $$('#rank [data-watch]').filter(b => b.getAttribute('aria-pressed') === 'true')[0].click();
  assert.equal(p.T.WATCH().length, 2);
  p.$('[data-pg="pro"]').click();
  const t = p.$('#proBody').textContent;
  assert.match(t, /coming soon/); assert.match(t, /not on sale yet/); assert.doesNotMatch(t, /Stripe|Pay |Buy /);
  // the preview: a sample labelled as a past test, forecast and outcome for 24 blocks, six regions, three days at most
  assert.match(t, /Sample from a past test, not a live forecast/);
  assert.equal($$('#proBody .pvsvg rect').length, 48); assert.equal($$('#proBody .pvsvg .pva').length, 48);
  assert.equal($$('#proBody .pvgrid tbody tr').length, 8); assert.equal($$('#proBody .pvgrid tbody td').length, 144);
  assert.match(t, /14 of the 16 days/); assert.doesNotMatch(t, /[4-9] days ahead|FlexMap/);
  // the tests: how many calls are behind each percentage, first, and when they were less reliable
  const tab = $$('#pvAcc tr').map(x => [...x.children].map(p.text));
  assert.deepEqual(tab[0], ['Forecast', 'Calls made', 'Right', 'False alarms', 'Missed']);
  assert.deepEqual(tab.slice(1).map(x => x.slice(1)), [['599', '576 (96%)', '23', '108 of 684'], ['591', '546 (92%)', '45', '138 of 684'], ['605', '542 (90%)', '63', '142 of 684'], ['25', '14 (56%)', '11', '2 of 16']]);
  assert.deepEqual(tab.slice(1).map(x => x[0]), ['Wind, 1 day ahead', 'Wind, 2 days ahead', 'Wind, 3 days ahead', '£30m warning, 1 day ahead']); assert.equal(String(p.T.PRO_30), '25,14,16');
  assert.deepEqual($$('#pvMiss tr').slice(1).map(x => [...x.children].map(p.text)), [['1 day', '380 MW', '583 MW'], ['2 days', '529 MW', '665 MW'], ['3 days', '661 MW', '782 MW']]);
  assert.match(t, /168 days, 1 July to 15 December 2026: 1,344 blocks, of which 684 \(51%\) were over 500 MW, and 16 days of £30m or more/); assert.match(t, /118 of 132 came true in July and August \(89%\), and 458 of 467 from September \(98%\)/);
  assert.equal(118 + 458, 576); assert.equal(132 + 467, 599); assert.equal(168 * 8, 1344);
  assert.match(t, /The £30m line was chosen after seeing those results/); assert.match(t, /A tested range around each figure/);
  // prices are marked as indicative, and interest goes to the visitor's own email app: no form, no field
  assert.match(t, /These prices are indicative/); assert.match(t, /£95 a month/); assert.match(t, /£4,800 a year/); assert.doesNotMatch(t, /About £/);
  assert.match(t, /Team, up to five people/); assert.match(t, /up to five named people in one organisation, each with their own watchlist.*Shared watchlists are not included/);
  assert.match(p.$('#proBody a.pvbtn').getAttribute('href'), /^mailto:enquiries@constraintiq\.uk\?subject=ConstraintIQ%20Pro%3A%20register%20interest/);
  assert.equal($$('#proBody form, #proBody input, #proBody textarea').length, 0);
  assert.equal(p.w.document.querySelectorAll('[data-pro], a[href*="stripe"], input#proKeyIn').length, 0);
  assert.doesNotMatch(html, /stripe\.com|\/pay\/|ciq-pay|LICENCE_PUB/i);
});

// WP-003 design system: every colour variable the page uses is defined, and the text colours meet WCAG AA (4.5:1) on
// cards, the canvas and mist in both themes. Failures read as one sentence, and an empty heading is never announced.
test('design system: colour variables are defined, text colours meet AA in light and dark, failures read as a sentence', async () => {
  const css = [...html.slice(0, 250000).matchAll(/<style>([\s\S]*?)<\/style>/g)].map(m => m[1]).join('\n');
  const defined = new Set([...css.matchAll(/(--[a-z0-9-]+)\s*:/g)].map(m => m[1]));
  const runtime = new Set(['--mh']); // set from script when the map fills the window
  const missing = [...new Set([...html.matchAll(/var\((--[a-z0-9-]+)\)/g)].map(m => m[1]))].filter(v => !defined.has(v) && !runtime.has(v));
  assert.deepEqual(missing, [], 'colour variables used without a definition (or a fallback)');
  // the last light-dark() definition of each variable wins, as in the browser
  const val = {};
  for (const m of css.matchAll(/(--[a-z0-9-]+)\s*:\s*light-dark\((#[0-9a-f]{6})\s*,\s*(#[0-9a-f]{6})\)/gi)) val[m[1]] = [m[2], m[3]];
  const lum = h => { const c = [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255).map(x => x <= .03928 ? x / 12.92 : ((x + .055) / 1.055) ** 2.4); return .2126 * c[0] + .7152 * c[1] + .0722 * c[2]; };
  const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + .05) / (y + .05); };
  for (const fg of ['--ink', '--link', '--crit-ink', '--ok']) for (const bg of ['--card', '--canvas', '--mist']) for (const t of [0, 1]) {
    assert.ok(val[fg] && val[bg], fg + ' ' + bg);
    assert.ok(ratio(val[fg][t], val[bg][t]) >= 4.5, `${fg} on ${bg} (${t ? 'dark' : 'light'}): ${ratio(val[fg][t], val[bg][t]).toFixed(2)}`);
  }
  for (const bg of ['--card', '--canvas']) assert.ok(ratio(val['--ink2'][0], val[bg][0]) >= 4.5, '--ink2 on ' + bg + ' (light)');
  // text never uses a series colour that fails AA
  assert.doesNotMatch(css, /\.err\{color:var\(--crit\)\}|\.linkbtn\{[^}]*color:var\(--offer\)/);
  const {T, $, w} = await openPage();
  try {
    assert.equal(T.failWords(new TypeError('Failed to fetch')), 'the connection failed (offline, blocked, or the source did not answer)');
    assert.equal(T.failWords('HTTP 503.'), 'HTTP 503');
    assert.equal(T.failWords(''), 'no reason given');
    // the dashboard's hidden view heading is empty on the Command Centre, so it is not shown to screen readers
    assert.equal($('#viewH').textContent, '');
    assert.equal(w.getComputedStyle($('#viewH')).display, 'none');
  } finally { w.close(); }
});

/* ---------- consistent exports (WP-022) ---------- */

test('consistent exports (WP-022): every report carries the standard parts, saves as HTML or PDF, and CSVs say what they show', async () => {
  const pdfs = [], p = await openPage({url: 'https://constraintiq.uk/?p=siting', bmw: () => ({pdf: async (html, name) => { pdfs.push({html, name}); return {path: 'C:\\Users\\x\\Downloads\\' + name}; }})});
  const {$, w, T, text, blobText, until, errors} = p;
  const missing = html => Object.entries(T.repAudit(html)).filter(([, v]) => !v).map(([k]) => k);
  // the report shell: brand, title, dates, what is shown, when it was made, a link back, then sources, method and limitations
  const S = T.repStd('<!DOCTYPE html><html><head><title>t</title></head><body><h1>T</h1><p>x</p></body></html>', {kind: 'Test', title: 'A test', dates: 'Mon, 1 Dec 2026', filters: ['Region: North Scotland', ''], ds: ['elx-cf', 'nope'], method: ['How.'], limits: ['Not this.']});
  const d = new w.DOMParser().parseFromString(S, 'text/html');
  assert.equal(d.querySelector('[data-rep=brand]').textContent.replace(/\s+/g, ' ').trim(), 'ConstraintIQ GB electricity-market intelligence · constraintiq.uk Test');
  assert.equal(d.querySelector('[data-rep=dates]').textContent, 'Mon, 1 Dec 2026');
  assert.equal(d.querySelector('[data-rep=filters]').textContent, 'Region: North Scotland');
  assert.match(d.querySelector('[data-rep=made] time').getAttribute('datetime'), /^\d{4}-\d\d-\d\dT/);
  assert.match(d.querySelector('.cq-meta').textContent, /Open this view.*https:\/\/constraintiq\.uk\/\?p=siting/);
  assert.equal(d.querySelectorAll('.cq-std h2[data-rep=src] + ul li').length, 1, 'unknown datasets are left out');
  assert.match(d.querySelector('.cq-std').textContent, /Indicative settlement cashflows and volumes \(Elexon.*Licence: .*Methodology.*How\..*Data limitations.*Not this\..*Source: ConstraintIQ/s);
  assert.match(S, /@page\{size:A4/);
  assert.deepEqual(missing(S), ['find', 'charts', 'tables']);
  assert.equal(T.REP_PARTS.length, 10);
  // every report the site makes from the loaded day has all ten parts (the day's insight has charts only when its bars have data)
  const X = T.siting(T.sitSource()), g = Object.keys(T.GSP).find(g => T.siteAssess(X, g, null)), A = T.siteAssess(X, g, null);
  const c = T.areaTotals().slice().sort((a, b) => b.n - a.n)[0].c;
  const R = {sit: T.sitReport(X, []), scr: T.scrReport(A), area: T.arReport(T.area(c))};
  for (const [k, h] of Object.entries(R)) {
    assert.deepEqual(missing(h), [], k);
    assert.doesNotMatch(h, /<script|undefined|NaN/, k);
    assert.equal((h.match(/data-rep="brand"/g) || []).length, 1, k + ': one header');
  }
  assert.match(R.sit, /data-rep="dates">[^<]*\(the loaded day\)/);
  assert.match(R.scr, /data-rep="filters">Region: [^<]+; Place: the region as a whole; Distance for nearby stations: 20 km/);
  assert.match(R.area, new RegExp(`data-rep="filters">Council: ${c}`));
  assert.match(R.area, /<h2 data-rep="limits">Data limitations<\/h2><ul><li>All Balancing Mechanism figures are indicative/);
  assert.deepEqual(missing(T.insReport(T.insFull(T.INS_PIECES.find(x => x.id === 'day')))).filter(k => k !== 'charts'), []);
  // Save as PDF: in the desktop app the main process prints it to A4 and saves it; the page says where
  const twin = $('#scrOut [data-scr=report][data-fmt=pdf]');
  assert.equal(twin.textContent, 'Save as PDF');
  twin.click();
  await until(() => pdfs.length === 1);
  assert.match(pdfs[0].name, /^constraintiq-site-screen-[a-z-]+\.pdf$/);
  assert.match(pdfs[0].html, /^<!DOCTYPE html>.*class="cq-brand"/s);
  await until(() => /Saved C:/.test($('#xpMsg').textContent));
  assert.equal($('#xpMsg').hidden, false);
  assert.equal(T.getREPFMT(), 'html', 'the choice is used once');
  // the HTML button beside it still downloads HTML
  w.__lastBlob = null; $('#scrOut [data-scr=report]:not([data-fmt])').click();
  assert.match(await blobText(), /^<!DOCTYPE html>.*data-rep="made"/s);
  assert.equal(pdfs.length, 1);
  // in a browser the report is printed from a hidden frame, titled with the file name
  w.bmw.pdf = undefined;
  $('#scrOut [data-scr=report][data-fmt=pdf]').click();
  const f = $('iframe.xpframe');
  assert.ok(f, 'a hidden frame');
  assert.equal(f.getAttribute('aria-hidden'), 'true');
  assert.match(f.srcdoc, /<title>constraintiq-site-screen-[a-z-]+<\/title>/);
  await until(() => errors.some(e => /^Not implemented: .*print/.test(e)));  // jsdom has no print window: the frame's print was called
  // every report button has a PDF twin
  for (const s of ['#sitBody [data-sit=report]', '#scrOut [data-scr=report]']) assert.equal(w.document.querySelectorAll(s + '[data-fmt=pdf]').length, 1, s);
  assert.ok($('#ownRepPdf').disabled, 'the period report waits for a period');
  // CSVs: the facts as # lines before STAMP, and the station table's search carried into its CSV
  const M = T.MODEL(), st = M.stations.filter(s => s.off > 0), q = st[0].label;
  T.RS.q = q;
  w.__lastBlob = null; $('[data-csv=stations]').click();
  const L = (await blobText()).split('\r\n'), body = L.filter(l => l && !l.startsWith('#')).slice(1), want = st.filter(s => [s.label, s.code, s.sub, s.key].join(' ').toLowerCase().includes(q.toLowerCase()));
  assert.ok(body.length >= 1 && body.length <= want.length + 1, 'only matching stations');
  const tail = L.filter(l => l.startsWith('#'));
  assert.equal(tail[0], '# Export: Stations on the day');
  assert.match(tail[1], /^# Dates: \w{3}, \d+ \w{3} 20\d\d \(indicative settlement\)$/);
  assert.match(tail[2], new RegExp(`^# Filters: Search: ${q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}; Sorted as the table`));
  assert.match(tail[3], /^# Generated: .* \(20\d\d-\d\d-\d\dT[\d:.]+Z\)$/);
  assert.match(tail[4], /^# View: https:\/\/constraintiq\.uk\//);
  assert.match(tail.at(-1), /^# Source: ConstraintIQ/);
  T.RS.q = '';
  w.__lastBlob = null; $('[data-csv=stations]').click();
  assert.equal((await blobText()).split('\r\n').filter(l => l && !l.startsWith('#')).length - 1, M.stations.filter(s => s.off || s.bid).length, 'no search: every station paid either way');
  assert.equal(T.csvMeta({}).split('\r\n').length, 2, 'generated and the view, always');
  assert.deepEqual(errors.filter(e => !/^Not implemented: .*(focus|print)/.test(e)), []);
});

/* ---------- canonical calculations (WP-023) ---------- */

test('canonical calculations (WP-023): one definition per money and volume measure, and every page agrees on the loaded day', async () => {
  const {T, errors} = await openPage();
  const M = T.MODEL(), F = T.finDay(M), near = (a, b, m) => assert.ok(Math.abs(a - b) < 0.01, `${m}: ${a} against ${b}`);
  // 1–3b: the money terms, and BM and trades never quietly includes trades that did not load
  near(F.off, M.units.reduce((a, u) => a + u.offCF, 0), 'gross offers are the units\' offer cashflows');
  near(F.bid, M.units.reduce((a, u) => a + u.bidCF, 0), 'gross bids are the units\' bid cashflows');
  near(F.net, F.off + F.bid, 'net');
  near(F.bmt, F.net + (M.trdOk ? M.trdCost : 0), 'BM and trades');
  assert.equal(F.trdOk, !!M.trdOk);
  const noTrd = T.finDay({cfOff: 10, cfBid: -3, trdOk: false, trdCost: 99});
  assert.ok(Number.isNaN(noTrd.trd), 'trades that did not load are missing, not zero');
  assert.equal(noTrd.bmt, 7, 'BM alone, and trdOk says so');
  assert.equal(T.finDay({cfOff: 10, cfBid: -3, trdOk: true, trdCost: 2}).bmt, 9);
  // stations and owner groups add up to the day (stakes add to 1)
  near(M.stations.reduce((a, s) => a + s.off + s.bid, 0), F.net, 'stations add up to net');
  near(M.owners.reduce((a, o) => a + o.off + o.bid, 0), F.net, 'owner groups add up to net');
  // 5a: paid to turn down; the unit basis is never below the station basis on the same day
  assert.equal(T.downOf(-5), 0); assert.equal(T.downOf(5), 5); assert.equal(T.upOf(-1), 0);
  const du = T.downUnits(M.units), ds = M.stations.reduce((a, s) => a + T.downOf(s.bid), 0);
  near(du, M.units.filter(u => u.bidCF > 0).reduce((a, u) => a + u.bidCF, 0), 'unit basis');
  assert.ok(du >= ds - 0.01, 'unit basis ≥ station basis');
  near(T.sitSource().st.reduce((a, s) => a + s.down, 0), du, 'Where to build takes the unit basis from a day');
  assert.ok(T.evNorthSouth(M).down <= du + 0.01, 'Scotland is part of it');
  // 6: payments received, and the alerts' figure is the same rule as League tables and Two periods
  assert.equal(T.recvOf(100, 30), 130); assert.equal(T.recvOf(-100, 30), 30, 'negative offers over the span count as zero');
  const days = [{st: {A: [100, -20, 0], B: [-10, 40, 0]}}, {st: {A: [-30, 25, 0], B: [5, -15, 0]}}];
  const R = JSON.parse(JSON.stringify(T.alRecv(days)));
  assert.deepEqual(R, {A: 70 + 25, B: 0 + 40}, 'offers over the span above zero, bids NESO paid for day by day');
  // 9: per MW a year
  assert.equal(T.perMWyr(365, 1, 365), 365, "£365 over a year from 1 MW"); assert.equal(T.perMWyr(10, 2, 5), 365);
  assert.ok(Number.isNaN(T.perMWyr(10, 0, 5)) && Number.isNaN(T.perMWyr(10, 5, 0)));
  // 10–11: accepted volume and price from the stack
  assert.equal(T.accPrice(500, 10), 50); assert.ok(Number.isNaN(T.accPrice(500, 0)));
  for (const s of M.stations.filter(s => s.vol > 0)) near(s.price, s.cost / s.vol, `${s.key} price`);
  for (const u of M.units.filter(u => u.offVol > 0)) near(u.price, u.offCost / u.offVol, `${u.id} price`);
  // the products and the hero agree with finDay
  const rank = T.PRODUCTS.find(p => p.id === 'rank');
  if (rank) { const S = rank.summary.rows({...rank}, M); const sum = S.reduce((a, r) => a + (r.offers_gbp || 0), 0); if (S.length && 'offers_gbp' in S[0]) near(sum, F.off, 'rank product offers'); }
  // every measure in the dictionary is a calculation on the site
  for (const id of ['recv', 'cons', 'acc-vol', 'acc-price', 'br-permw', 'br-ws', 'down']) assert.ok(T.CALCS.some(c => c.id === id), id);
  assert.ok(T.DATA_LOG.some(r => /Payments received/.test(r[1])));
  assert.deepEqual(errors, []);
});

/* ---------- data quality and provenance (WP-024) ---------- */

test('mapped owners: headline owner figures and owner CSVs say, once each, how their owners were mapped', async () => {
  const p = await openPage(), {$, w, text, T, blobText, errors} = p, all = q => [...w.document.querySelectorAll(q)];
  const words = held => { const m = T.ownMapped(held); return m && [m.short, m.long, [...m.keys]]; };
  // one level each, then a mix by money, then nothing where no owner is known
  assert.deepEqual(words([{conf: 'verified', off: 5, bid: 0}]), ['checked', 'Owner checked against a source.', ['mapped']]);
  assert.deepEqual(words([{conf: 'high', off: 5, bid: -1}]), ['by lead party', 'Owner taken from the lead party, not checked separately.', ['mapped', 'unverified']]);
  assert.deepEqual(words([{conf: 'inferred', off: 0, bid: 2}]), ['from a name', "Owner inferred from the lead party's name.", ['mapped', 'inferred']]);
  assert.deepEqual(words([{conf: 'verified', off: 60, bid: 0}, {conf: 'high', off: 20, bid: -10}, {conf: 'inferred', off: 10, bid: 0}, {conf: 'unmapped', off: 100, bid: 0}]),
    ['60% checked', "Owners mapped by ConstraintIQ, by money: 60% checked against a source; 30% taken from the lead party, not checked separately; 10% inferred from the lead party's name. 50% of the total has no owner mapped.", ['mapped', 'inferred', 'unverified']]);
  assert.equal(words([{conf: 'high', s: .5}, {conf: 'inferred', s: .5}])[0], 'not checked'); assert.match(words([{conf: 'high', s: .5}, {conf: 'inferred', s: .5}])[1], /by stake: 50%/);
  assert.equal(words([{conf: 'unmapped', off: 1, bid: 0}]), null); assert.equal(T.ownMapTag([]), '');
  // Home: the day's card and the brief's "Who was paid"; the copied brief says it too
  $('#side a[data-key=home]').click();
  assert.equal(all('#homeBody .hmday .dq-mapped').length, 1); assert.equal(all('#homeBody .hmq .dq-mapped').length, 1);
  assert.match(all('#homeBody .hmq article').find(a => a.querySelector('.dq-mapped')).textContent, /^Who was paid/);
  // Command Centre: the generator finding and the cost drivers; the day's station and owner tables, once each
  $('#side a[data-key=overview]').click();
  assert.equal(all('#ccFind .dq-mapped').length, 1); assert.equal(all('#ccIntelBody .dq-mapped').length, 1);
  assert.equal(all('#rankSec .dq-mapped').length, 1); assert.match(text($('#rankLede')), /Owners: MAPPED · /);
  $('#tabs [data-t=owner]').click(); assert.equal(all('#rankSec .dq-mapped').length, 1);
  // a station's profile
  T.openAsset('SEAB'); assert.equal(all('#asset .dq-mapped').length, 1); assert.match(text($('#asset .dq-mapped')), /^MAPPED · (checked|by lead party)$/);
  T.closeAsset();
  // League tables: the table and the rankings, once each, with the words beside the table
  await runOwners(p, '2026-11-01', '2026-11-03');
  assert.equal(all('#ownMapd .dq-mapped').length, 1); assert.match(text($('#ownMapd')), /MAPPED · .+(Owner|Owners mapped by ConstraintIQ)/); assert.equal(all('#ownRank > p .dq-mapped').length, 1);
  // every owner CSV's status line
  const csvs = {'[data-csv=owners]': 0, '#ownCsv': 0, '#ownStCsv': 0, '#ownRank [data-ork=csv]': 0, '#ownRank [data-ork=map]': 0};
  for (const q of Object.keys(csvs)) { $(q).click(); assert.match(await blobText(), /\r\n# Data status: (?:INDICATIVE; )?MAPPED/, q); }
  assert.deepEqual(errors, []);
});

test('data status labels (WP-024): eight labels, every dataset and product labelled, record panels with source and fetch times, labels in CSVs, schemas and reports', async () => {
  const p = await openPage({costs: true, battrev: true}), {$, w, text, until, T, blobText, errors} = p;
  // the eight labels, each with one meaning, and nothing else
  assert.deepEqual([...T.DQ_KEYS], ['actual', 'indicative', 'settled', 'estimated', 'forecast', 'mapped', 'inferred', 'unverified']);
  assert.deepEqual([...T.DQ_KEYS].map(k => T.DQ[k][0]), ['ACTUAL', 'INDICATIVE', 'SETTLED', 'ESTIMATED', 'FORECAST', 'MAPPED', 'INFERRED', 'UNVERIFIED']);
  assert.equal(T.dqTag('nonsense'), '', 'an unknown label draws nothing');
  assert.match(T.dqTag('forecast'), /class="dq dq-forecast"[^>]*aria-label="Status: forecast\./);
  assert.equal(T.dqWords(['forecast', 'actual', 'forecast', 'bogus']), 'ACTUAL; FORECAST', 'sorted, unique, known only');
  // every dataset carries at least one label with a reason; every product inherits labels from its datasets
  for (const d of T.DATASETS) {
    const st = T.DS_ST[d.id]; assert.ok(st && Object.keys(st).length, `${d.id} has a status`);
    for (const [k, why] of Object.entries(st)) { assert.ok(T.DQ[k], `${d.id}: ${k}`); assert.ok(why.length > 10, `${d.id}: why ${k}`); }
  }
  assert.deepEqual(Object.keys(T.DS_ST).filter(id => !T.DATASETS.some(d => d.id === id)), [], 'no status for a dataset that does not exist');
  for (const pr of T.PRODUCTS) assert.ok(T.prodDq(pr).length, `${pr.id} is labelled`);
  const lab = id => T.prodDq(T.PRODUCTS.find(x => x.id === id)).map(x => x.k);
  assert.ok(lab('rank').includes('indicative'), 'Balancing Mechanism money is indicative');
  assert.ok(lab('battrev').includes('estimated'), 'battery revenue carries the wholesale estimate');
  assert.ok(lab('demand').includes('forecast'));
  assert.ok(lab('costs').includes('actual'), "NESO's published costs");
  // ownership: checked rows carry no label of their own (the table's MAPPED label covers them); the owner map by lead party is UNVERIFIED; the name rule INFERRED
  assert.equal(T.ownDq({conf: 'verified'}), ''); assert.equal(T.ownDq({conf: 'high'}), 'unverified');
  assert.equal(T.ownDq({conf: 'inferred'}), 'inferred'); assert.equal(T.ownDq({conf: 'unmapped'}), '');
  const leadRows = [...w.document.querySelectorAll('#rankBody tr, #rankSec tbody tr')].filter(r => /by lead party/.test(text(r)));
  assert.ok(leadRows.length, 'the station table has a station by lead party');
  assert.ok(leadRows.every(r => r.querySelector('.dq-inferred, .dq-unverified')), 'and it is labelled');
  // the loaded day as a record: source, source timestamp, fetched, status, no invented confidence
  const M = T.MODEL(), R = T.dayRec(M);
  assert.ok(R.srcAt && R.ingAt, 'source and fetch times ' + JSON.stringify([R.srcAt, R.ingAt, M.created, M.cfCreated])); assert.deepEqual([...R.st], ['indicative']); assert.equal(R.conf, null);
  assert.ok(Date.parse(R.ingAt) >= Date.parse(R.srcAt), 'fetched after the source made it');
  const cs = $('#ccStatus');
  assert.ok(cs.querySelector('.dq-indicative')); assert.match(text(cs), /Fetched /);
  const rec = $('#ccRec'); assert.ok(rec, 'the record panel');
  assert.match(text(rec), /Source timestamp/); assert.match(text(rec), /Fetched/); assert.match(text(rec), /Confidence ?No confidence level: the source gives none, and ConstraintIQ does not assign one/);
  assert.match(text(rec), /Known limitations ?Indicative/);
  // NESO's balancing costs: ACTUAL, no publish time claimed
  await until(() => $('#costRec'));
  assert.ok($('#costRec .dq-actual')); assert.match(text($('#costRec')), /Source timestamp ?Not given by the source/);
  // the catalogue: each dataset lists its labels, the legend explains all seven, the register CSV carries them
  T.showPage('products'); w.document.querySelector('#catBody [data-cattab=datasets]').click();
  assert.equal($('#dqLeg').querySelectorAll('tbody tr').length, 8);
  assert.match(text($('#ds-elx-cf')), /Data status ?INDICATIVE/);
  assert.match(text($('#ds-owners')), /MAPPED/); assert.match(text($('#ds-owners')), /UNVERIFIED/); assert.match(text($('#ds-owners')), /INFERRED/);
  w.document.querySelector('#catBody [data-dsact=csv]').click();
  let csv = await blobText();
  assert.match(csv.split('\r\n')[0], /,data_status_labels$/);
  assert.match(csv, /\nelx-ndf,.*,FORECAST\r\n/);
  // a product shows its labels, its CSV says them, its schema explains them; "What the labels mean" opens the legend
  T.openProduct('rank');
  assert.ok($('#prodBody .pdq .dq-indicative'));
  $('#prodBody [data-pact=dl-summary]').click();
  csv = await blobText();
  assert.match(csv, /\r\n# Data status: INDICATIVE; ACTUAL|\r\n# Data status: ACTUAL; INDICATIVE/);
  assert.ok(csv.indexOf('# Data status') < csv.indexOf('# Generated') && csv.trimEnd().split('\r\n').at(-1).startsWith('# Source: ConstraintIQ'));
  $('#prodBody [data-pact=dl-schema]').click();
  const schema = JSON.parse(await blobText());
  // WP-028: the sources' own credit lines travel with the file
  assert.match(csv, /\r\n# Credits: Contains BMRS data © Elexon Limited copyright and database right \d{4}\./);
  assert.ok(schema.provenance.datasets.some(d => /^Contains BMRS data © Elexon Limited/.test(d.credit)));
  assert.ok(schema.provenance.status.some(s => s.label === 'INDICATIVE' && s.meaning && s.why));
  $('#prodBody [data-dqleg]').click();
  assert.equal($('#pgProducts').hidden, false); assert.equal(T.getCATT(), 'datasets'); assert.ok($('#dqLeg'));
  // reports name their data status in the facts box
  const h = T.repStd('<html><head></head><body><h1>x</h1></body></html>', {title: 't', ds: ['elx-cf', 'elx-ndf']});
  assert.match(h, /<dt>Data status<\/dt><dd data-rep="status">INDICATIVE; FORECAST<\/dd>/);
  assert.match(T.repStd('<html><head></head><body></body></html>', {title: 't'}), /data-rep="status">Not labelled</);
  // battery revenue: the wholesale stream is ESTIMATED, NESO's results ACTUAL, BM cashflows INDICATIVE
  await T.loadBr('2026-12-01', '2026-12-02'); T.showPage('battrev');
  const st = $('#brStreams');
  assert.ok(st.querySelector('.dq-actual') && st.querySelector('.dq-indicative'));
  if (/Estimate/.test(text(st))) assert.ok(st.querySelector('.dq-estimated'));
  // the change is logged
  assert.ok(T.DATA_LOG.some(r => /Data status labels/.test(r[1])));
  assert.deepEqual(errors, []);
});

/* ---------- ownership mapping governance (WP-025) ---------- */

test('ownership governance (WP-025): every assignment traced to a source or rule, a replayable change history, unmapped stations reported, corrections routed', async () => {
  const L = await import('../scripts/owner-log.mjs');
  const {parseCsv} = await import('../scripts/sync-owners.mjs');
  const csvNow = parseCsv(readFileSync(new URL('../data/owners.csv', import.meta.url), 'utf8'));
  const log = parseCsv(readFileSync(new URL('../data/owners-changes.csv', import.meta.url), 'utf8'));
  // the history accounts for every row of the owner map: replaying it gives owners.csv exactly
  const {problems, pending} = L.checkLog(log, csvNow);
  assert.deepEqual(problems, []); assert.equal(pending.length, 0);
  assert.ok(log.every(e => e.by && e.reason && /^\d{4}-\d\d-\d\d$/.test(e.date)), 'every change says when, who and why');
  // reproducible: the map as recorded before its first entry is empty, and a change appears only from its date
  assert.equal(L.replay(log, '2026-11-26').length, 0);
  const next = csvNow.map(r => r.station_key === 'SEAB' ? {...r, share: '0.5', note: 'checked again'} : r).filter(r => r.station_key !== 'CNQPS');
  const add = L.diff(csvNow, next, {date: '2027-01-05', by: 'test', reason: 'source checked'});
  assert.deepEqual(add.map(e => `${e.change} ${e.station_key}`).sort(), ['changed SEAB', 'changed SEAB', 'removed CNQPS']);
  const log2 = [...log, ...add];
  assert.equal(L.replay(log2, '2027-01-04').length, csvNow.length, 'before the change: the old map');
  assert.equal(L.replay(log2).length, csvNow.length - 1, 'after it: the new one');
  assert.equal(L.replay(log2).find(r => r.station_key === 'SEAB').note, 'checked again');
  assert.match(L.checkLog(log, next).problems.join(), /CNQPS Uniper removed but not in data\/owners-changes\.csv/, 'an unrecorded change is caught');
  assert.match(L.checkLog([{...log[0], reason: ''}], []).problems.join(), /no reason/);

  const p = await openPage(), {T, $, w, text, blobText, errors} = p;
  // the page carries the history and the edition, in step with the files
  assert.equal(T.OWNER_LOG.length, log.length);
  assert.deepEqual({...T.OWNER_ED}, {d: log.at(-1).date, rows: csvNow.length, changes: log.length});
  // every assignment says where it comes from
  assert.match(T.ownTrace(T.ownersOf('SEAB', '')[0]), /^Checked against its source: https:\/\/gem\.wiki\/Seabank_power_station\./);
  assert.match(T.ownTrace(T.ownersOf('PEHE', 'SSE Thermal Generation')[0]), /^In the owner map because the lead party belongs to SSE; ownership not separately checked/);
  assert.match(T.ownTrace(T.ownersOf('GYAR', 'RWE Generation UK plc')[0]), /lead party "RWE Generation UK plc" matches the rule \/\^RWE Generation\/i for RWE/);
  assert.match(T.ownTrace(T.ownersOf('XYZ', 'Nobody Ltd')[0]), /matches no rule/);
  for (const k of Object.keys(T.OWNERS)) for (const h of T.ownersOf(k, '')) assert.ok(T.ownTrace(h).length > 20, k);
  assert.equal(T.ownHistory('SEAB').length, 2); assert.equal(T.ownHistory('SEAB')[0].c, 'added');
  // a period: unmapped stations reported with a correction route; the owner CSVs carry the method and edition
  await runOwners(p, '2026-11-01', '2026-11-05');
  const O = T.getOWN(), U = T.unmappedRows(O.stations, O.b);
  assert.ok(U.length && U.every(x => T.ownersOf(x.key, x.lead)[0].via === 'none'));
  const gov = $('#ownGov'); assert.ok(gov, 'the governance block');
  assert.match(text(gov), /not mapped to an owner group/); assert.match(text(gov), /Owner map as recorded on/);
  const mail = gov.querySelector('a[href^="mailto:"]'); assert.ok(mail);
  assert.match(decodeURIComponent(mail.getAttribute('href')), /subject=Ownership correction: .*\nShown now: Not mapped/);
  gov.querySelector('[data-ork=unm]').click();
  let c = await blobText(); assert.match(c.split('\r\n')[0], /^station_key,station,lead_party,offer_cashflow_gbp,bid_cashflow_gbp$/);
  assert.match(c, /# Owner map as recorded on /);
  gov.querySelector('[data-ork=log]').click();
  c = await blobText(); assert.equal(c.split('\r\n').filter(l => l && !l.startsWith('#')).length, log.length + 1);
  gov.querySelector('[data-ork=map]').click();
  c = await blobText(); assert.match(c, /\r\nSEAB,Seabank,SSE,0\.5,checked,Verified,,,https:\/\/gem\.wiki\/Seabank_power_station,/);
  w.__lastBlob = null; $('#ownStCsv').click();
  c = await blobText(); assert.match(c, /,Checked against its source: https:\/\/gem\.wiki/); assert.match(c, /# Owner map as recorded on/);
  // a station's profile: the trace, the history and "Suggest a correction"
  T.openAsset('SEAB'); await p.until(() => !T.getAP().busy);
  const own = [...$('#asset').querySelectorAll('.apsec')].find(s => /Owner/.test(text(s.querySelector('h3'))));
  assert.match(text(own), /Checked against its source/); assert.match(text(own), /Change history \(2\)/);
  assert.ok(own.querySelector('a[href^="mailto:corrections@constraintiq.uk"]'));
  assert.ok(T.DATA_LOG.some(r => /Owner map governance/.test(r[1])));
  assert.deepEqual(errors, []);
});
test('data pipeline reliability (WP-026): retries, missing days never £0, job gaps and this visit\'s problems visible, stale days marked', async () => {
  const {$, w, T, until, text, errors} = await openPage();
  // fetchRT: a busy server is retried, a refusal is not, a reply that can't be read is retried then named
  const real = w.fetch;
  let n = 0;
  w.fetch = async () => (++n === 1 ? {ok: false, status: 503, json: async () => ({})} : {ok: true, status: 200, json: async () => ({x: 1})});
  assert.equal((await T.fetchRT('https://example.test/a', 'Test')).data.x, 1); assert.equal(n, 2);
  n = 0; w.fetch = async () => { n++; return {ok: false, status: 404, json: async () => ({})}; };
  await assert.rejects(T.fetchRT('https://example.test/b', 'Test'), /HTTP 404 from Test/); assert.equal(n, 1, 'a 404 is not retried');
  n = 0; assert.equal((await T.fetchRT('https://example.test/b', 'Test', {pass: [404]})).status, 404); assert.equal(n, 1);
  n = 0; w.fetch = async () => { if (++n < 3) throw new TypeError('network down'); return {ok: true, status: 200, json: async () => [1]}; };
  assert.deepEqual([...(await T.fetchRT('https://example.test/c', 'Test')).data], [1]); assert.equal(n, 3, 'a dropped connection is retried');
  n = 0; w.fetch = async () => { n++; return {ok: true, status: 200, json: async () => { throw new SyntaxError('cut off'); }}; };
  await assert.rejects(T.fetchRT('https://example.test/d', 'Test'), /Test sent a reply that could not be read/); assert.equal(n, 3);
  n = 0; w.fetch = async () => { n++; return {ok: false, status: 429, json: async () => ({})}; };
  await assert.rejects(T.fetchRT('https://example.test/e', 'Test'), /HTTP 429 from Test/); assert.equal(n, 3);
  // a day Elexon has not published: no cashflow rows means "no data", never a day of £0
  w.fetch = (u, i) => /cashflows\/all\/(offer|bid)\/2026-11-02/.test(String(u)) ? Promise.resolve({ok: true, status: 200, json: async () => ({data: []})}) : real(u, i);
  const c = await T.loadLight('2026-11-02');
  assert.equal(c.none, true);
  $('#cFrom').value = '2026-11-01'; $('#cTo').value = '2026-11-03';
  $('#cmpForm').dispatchEvent(new w.Event('submit', {cancelable: true}));
  await until(() => !$('#cmpGo').disabled);
  const rows = [...w.document.querySelectorAll('#cmp tbody tr')].map(r => r.textContent);
  assert.equal(rows.length, 3);
  assert.match(rows[1], /No data: Elexon has not published this day's cashflows \(not counted as £0\)/);
  assert.doesNotMatch(rows[1].replace('not counted as £0', ''), /£/);
  assert.match(rows[0], /Seabank/);
  w.fetch = real;
  // the daily jobs: missing saved days are listed, the forecast record's gaps named
  const now = Date.parse('2026-10-08T10:00:00Z');
  const idx = ['2026-10-07', '2026-10-06', '2026-10-04', '2026-10-01'].map(D => ({D}));
  const H = T.jobHealth(idx, [{D: '2026-10-05', done: true, nesoN: 48}, {D: '2026-10-06', done: false, nesoN: 0}, {D: '2026-10-08', done: false, nesoN: 48}], now);
  assert.deepEqual([...H.snaps.missing], ['2026-10-02', '2026-10-03', '2026-10-05']);
  assert.equal(H.snaps.expect, '2026-10-07'); assert.equal(H.snaps.behind, false);
  assert.equal(T.jobHealth(idx, [], Date.parse('2026-10-09T10:00:00Z')).snaps.behind, true, 'yesterday was due by 09:00 UTC');
  assert.deepEqual([...H.track.noNeso], ['2026-10-06']);
  assert.deepEqual([...H.track.noActual], ['2026-10-06']);
  assert.equal(H.track.expect, '2026-10-08'); assert.equal(H.track.behind, false);
  assert.equal(T.jobHealth(null, [{D: '2026-10-08', done: false, nesoN: 48}], Date.parse('2026-10-08T16:00:00Z')).track.behind, true, 'tomorrow was due after 15:00 UTC');
  // the Data freshness tab: daily jobs, and this visit's problems with a CSV
  T.ERRLOG.unshift({t: new Date().toISOString(), where: 'test source', msg: 'HTTP 503 from Test'});
  $('#side [data-pg=products]').click();
  w.document.querySelector('#catBody [data-cattab=fresh]').click();
  const f = text($('#catBody'));
  assert.match(f, /Daily jobs/);
  assert.match(f, /Saved days are served only on constraintiq\.uk/, 'this copy cannot read them, and says so');
  assert.match(text($('#errLog')), /test source.*HTTP 503 from Test/);
  $('#errLog [data-dsact=errcsv]').click();
  // stale: a recent day fetched over an hour ago, never an older settled one
  const today = T.londonToday();
  assert.equal(T.dayStale({D: today, got: new Date(Date.now() - 2 * 36e5).toISOString()}), true);
  assert.equal(T.dayStale({D: today, got: new Date().toISOString()}), false);
  assert.equal(T.dayStale({D: T.shift(today, -5), got: new Date(Date.now() - 9 * 36e5).toISOString()}), false);
  assert.ok(T.DATA_LOG.some(r => /Data pipeline reliability/.test(r[1])));
  assert.deepEqual(errors, []);
});
test('legal and licensing review (WP-028): attribution statements per licence, Elexon\'s year follows the calendar, the review is written', async () => {
  const {w, T, $} = await openPage({});
  const yr = String(new Date().getFullYear());
  assert.equal(T.ELX_CREDIT, `Contains BMRS data © Elexon Limited copyright and database right ${yr}.`);
  const cr = id => T.dsCredits([T.DSI[id]]);
  assert.deepEqual([...cr('elx-cf')], [T.ELX_CREDIT]);
  assert.deepEqual([...cr('neso-costs')], ['Supported by National Energy SO Open Data.']);
  assert.ok(cr('meteo').some(t => /Open-Meteo\.com/.test(t)));
  assert.ok(cr('repd').some(t => /Open Government Licence v3\.0/.test(t)));
  assert.ok(cr('carbon').some(t => /CC BY 4\.0/.test(t)));
  // every GB dataset fetched from Elexon or NESO gives its statement
  for (const d of T.DATASETS.filter(d => d.kind === 'api' && /Elexon|NESO/.test(d.lic[0]))) assert.ok(T.dsCredits([d]).length, d.id);
  // the About page and footer show this year in Elexon's credit
  const ys = [...w.document.querySelectorAll('[data-elxyr]')];
  assert.ok(ys.length >= 2); for (const e of ys) assert.equal(e.textContent, yr);
  assert.ok(T.DATA_LOG.some(r => r[1] === 'Legal and licensing review'));
  const fs = await import('node:fs');
  const doc = fs.readFileSync(new URL('../LEGAL_AND_LICENSING_REVIEW.md', import.meta.url), 'utf8');
  for (const h of ['Existing terms', 'Privacy policy', 'Data source licences', 'Commercial redistribution', 'Derived-data rights', 'Subscription terms', 'API access', 'Customer information', 'Liability provisions']) assert.match(doc, new RegExp('## \\d+\\. ' + h), h);
  assert.match(doc, /not legal advice/);
});

test('security review (WP-027): secrets removed from logs, the desktop bridge only for the app\'s page, session-only AI key, no secrets in the source', async () => {
  const europe = (await import('../europe.js')).default;
  const samples = ['https://web-api.tp.entsoe.eu/api?securityToken=abcd-1234-efgh-5678&documentType=A44', 'x-api-key: sk-ant-api03-abcdefghijklmnop', 'Authorization: Bearer eyJhbGciOiJIUzI1NiJ9.abc', '{"client_secret":"s3cr3tvalue99"}', 'apikey=0123456789abcdef', 'HTTP 503 from NESO', 'key SEAB-1 failed'];
  const {w, $, T, text, until, errors} = await openPage({claude: fakeClaude([], {})});
  for (const s of samples) assert.equal(T.redact(s), europe.redact(s), 'the page and the main process remove the same things');
  for (const s of samples.slice(0, 5)) assert.doesNotMatch(T.redact(s), /abcd-1234|abcdefghijklmnop|eyJhbGci|s3cr3tvalue99|0123456789abcdef/);
  assert.equal(T.redact('HTTP 503 from NESO'), 'HTTP 503 from NESO');
  // logErr: nothing secret reaches the console or the freshness tab's list
  const seen = []; const ce = w.console.error; w.console.error = m => seen.push(String(m));
  T.logErr('europe: query', new Error('fetch failed for https://web-api.tp.entsoe.eu/api?securityToken=abcd-1234-efgh-5678&x=1'));
  w.console.error = ce;
  assert.match(seen.join(), /securityToken=\[removed\]/); assert.doesNotMatch(seen.join(), /abcd-1234/);
  assert.match(T.ERRLOG[0].msg, /securityToken=\[removed\]/);
  // the page's CSP: no plugins, no <base> rewrite
  const csp = w.document.querySelector('meta[http-equiv="Content-Security-Policy"]').content;
  assert.match(csp, /object-src 'none'/); assert.match(csp, /base-uri 'none'/);
  // the AI key in a browser is kept for this tab only unless the user ticks Remember on this device
  T.showPage('builder');
  await until(() => T.BAI.key && $('#aiKeyRem'));
  $('#aiKey').value = 'sk-ant-test-session-0123456789';
  assert.equal($('#aiKeyRem').checked, false);
  $('[data-bact=aikey]').click();
  await until(() => /Claude API key: saved/.test(text($('.bai'))));
  assert.equal(w.sessionStorage.getItem('bmw_aikey'), 'sk-ant-test-session-0123456789');
  assert.equal(w.localStorage.getItem('bmw_aikey'), null, 'not kept beyond the tab');
  assert.equal(T.aiWebKey(), 'sk-ant-test-session-0123456789');
  assert.match(text($('.baikey')), /saved for this tab only/);
  $('[data-bact=aikeyrm]').click();
  await until(() => /Key removed/.test(text($('.bai'))));
  assert.equal(w.sessionStorage.getItem('bmw_aikey'), null);
  // the desktop bridge: every channel the preload exposes is registered through the sender check, none directly
  const main = readFileSync(new URL('../main.js', import.meta.url), 'utf8'), pre = readFileSync(new URL('../preload.js', import.meta.url), 'utf8');
  assert.equal((main.match(/ipcMain\.(handle|on)\(/g) || []).length, 2, 'only the two checked helpers call ipcMain');
  for (const ch of new Set([...pre.matchAll(/'(bmw:[a-zA-Z]+)'/g)].map(m => m[1]).filter(c => c !== 'bmw:check'))) assert.match(main, new RegExp(`\\b(handle|on)\\('${ch}'`), `${ch} goes through the check`);
  assert.match(main, /setPermissionRequestHandler/); assert.match(main, /onBeforeRequest/);
  assert.match(main, /contextIsolation: true/); assert.match(main, /nodeIntegration: false/); assert.match(main, /sandbox: true/);
  // no secrets in the shipped source
  for (const f of ['app/index.html', 'main.js', 'preload.js', 'europe.js', 'ai.js', 'proxy.js', 'worker/index.js', 'worker/visits.mjs', 'worker/pages.mjs', 'wrangler.toml'])
    assert.doesNotMatch(readFileSync(new URL('../' + f, import.meta.url), 'utf8'), /sk-ant-api\d\d-[A-Za-z0-9_-]{20,}|AKIA[0-9A-Z]{16}|ghp_[A-Za-z0-9]{30,}|sk_live_[A-Za-z0-9]{10,}|-----BEGIN [A-Z ]*PRIVATE KEY/, `${f} holds no secret`);
  assert.ok(T.DATA_LOG.some(r => /Security review/.test(r[1])));
  assert.deepEqual(errors, []);
});

/* ---------- user journeys (WP-032) ---------- */
// Each journey is driven through the page the way a user would go, page to page, with the controls they would use.
const jMissing = (T, html) => Object.entries(T.repAudit(html)).filter(([, v]) => !v).map(([k]) => k);

test('journey A (WP-032): generator research, from the Command Centre to the owner against its competitors and a report', async () => {
  const {$, w, T, text, until, blobText, errors} = await openPage({url: 'https://example.test/?p=overview'});
  // 1-2. the Command Centre's top cost drivers name a high-cost generator
  const b = $('#ccIntelBody [data-asset]');
  assert.ok(b, 'a generator among the cost drivers'); const k = b.dataset.asset;
  const own = T.ownersOf(k, '')[0].o;
  const other = Object.keys(T.OWNERS).find(x => T.OWNERS[x].length === 1 && T.OWNERS[x][0][0] !== own && x !== k);
  // days saved earlier, for the history and for League tables
  const a = $('#oFrom').value, D = i => new Date(Date.parse(a + 'T12:00Z') + i * 864e5).toISOString().slice(0, 10);
  for (let i = 0; i < 10; i++) await T.dayCache.put(D(i), {D: D(i), off: 3e5, bid: -4e4, trd: 0, trdOk: true, st: {[k]: [2e5, -2e4, 0], [other]: [1e5, -2e4, 1]}, leads: ['', '']});
  // 3-4. its asset profile, with the days saved
  b.click();
  await until(() => !T.getAP().busy && /days saved in this browser/.test(text($('#asset'))), 3000);
  assert.match(text($('#asset')), /10 days saved in this browser.*paid to turn up on 10/);
  // 5. the owner, with a way to compare it
  const cmp = $(`#asset [data-apown="${own}"]`);
  assert.ok(cmp, 'the profile offers to compare its owner');
  // the profile as a report, with every standard part
  $('#asset [data-apact=report]:not([data-fmt])').click();
  const rep = await blobText();
  assert.deepEqual(jMissing(T, rep), [], 'the profile report has every standard part');
  assert.match(rep, new RegExp(`Asset profile: .*\\(${k}\\)`)); assert.doesNotMatch(rep, /<script|undefined|NaN/);
  // 6-7. League tables, ranked by owner group with this owner marked
  cmp.click();
  assert.equal($('#asset').hidden, true);
  assert.equal(T.PAGE(), 'data'); assert.equal(T.DVIEW(), 'owners');
  await until(() => $('#ownHlRow'), 5000);
  assert.match(text($('#ownHl')), new RegExp(`${own} is ranked \\d+ of \\d+ owner groups`));
  assert.match(text($('#ownHlRow')), new RegExp(own));
  assert.equal(T.ORK.lvl, 'owner');
  // 8. the period report
  $('#ownRepBtn').click();
  const per = await blobText();
  assert.deepEqual(jMissing(T, per), [], 'the period report has every standard part');
  // and an alert on the owner, filled in but not saved until the user saves it
  $('#ownHl [data-alnew]').click();
  assert.equal(T.PAGE(), 'alerts');
  assert.equal($('#alForm [data-alf=type]').value, 'owner'); assert.equal($('#alForm [data-alf=target]').value, own);
  assert.equal(T.ALS.rules.length, 0, 'nothing is watched until saved');
  $('#alForm').dispatchEvent(new w.Event('submit', {cancelable: true, bubbles: true}));
  assert.equal(T.ALS.rules.length, 1); assert.equal(T.ALS.rules[0].target, own);
  assert.deepEqual(errors, []);
});

test('journey B (WP-032): battery investment research, from a region on Where to build to a screening report', async () => {
  const {$, w, T, text, until, blobText, errors} = await openPage({battrev: true});
  // 1-2. Where to build, a region (South Scotland, where the battery in the fake unit list is)
  $('#side [data-pg=siting]').click();
  const sel = $('#scrSel'); sel.value = '_N'; sel.dispatchEvent(new w.Event('change', {bubbles: true}));
  // 3-4. its constraints and the batteries there
  const out = () => text($('#scrOut'));
  assert.match(out(), /South Scotland/); assert.match(out(), /Paid to turn down/); assert.match(out(), /[Bb]atteries/);
  // 5. Battery revenue for the region
  $('#scrOut [data-regbr]').click();
  assert.equal(T.PAGE(), 'battrev'); assert.equal(T.BR.reg, '_N'); assert.equal(T.BR.by, 'region');
  await T.loadBr('2026-12-02', '2026-12-01');
  assert.equal($('#brRes [data-brsel=reg]').value, '_N');
  const rows = [...w.document.querySelectorAll('#brTbl tbody tr')].map(text);
  assert.ok(rows.length >= 1 && rows.every(r => /South Scotland/.test(r)), 'only batteries in the region');
  // 6. compare them
  // one battery in the fake region, so it is ticked (with more, "Compare the top 5 here" ticks them)
  assert.equal($('#brRes [data-brcmptop]'), null, 'no compare-the-top button for a single battery');
  $('#brRes [data-brcmp=COALB]').click();
  assert.ok(T.getBRC().includes('COALB'));
  assert.match(text($('#brCmp')), /Same period/);
  // 7. save the region's screen, 8. the screening report
  $('#side [data-pg=siting]').click();
  assert.equal($('#scrSel').value, '_N', 'the region is remembered');
  assert.match(out(), /per MW a year/, 'what batteries there earned, now it is added up');
  $('#scrOut [data-scr=save]').click();
  assert.equal(T.getSCRC().length, 1);
  $('#scrOut [data-scr=report]:not([data-fmt])').click();
  const rep = await blobText();
  assert.deepEqual(jMissing(T, rep), []);
  assert.match(rep, /Site screen: South Scotland/);
  // an alert on the region
  $('#scrOut [data-alnew="region|_N"]').click();
  assert.equal(T.PAGE(), 'alerts'); assert.equal($('#alForm [data-alf=target]').value, '_N');
  assert.deepEqual(errors, []);
});

test('journey F: the worked example, from Home over five steps on one region to the report and what Pro would add', async () => {
  const S = await import('../scripts/snapshot-daily.mjs');
  const light = D => ({D, off: 3e6, bid: 2e6, trd: 0, st: [{k: 'SEAB', l: 'Seabank Power Limited', off: 3e6, bid: 0}, {k: 'NSCOW', l: 'North Wind Ltd', off: 0, bid: 2e6}]});
  const O = S.ownersFile(['2026-12-01', '2026-12-02', '2026-12-03'].map(light), '2026-12-04T07:45Z'), open = u => u.endsWith('/data/owners.json') ? O : undefined;
  // the fake unit list has nothing in North Scotland, so a wind farm there is added
  REF.push({elexonBmUnit: 'E_NSCOW-1', nationalGridBmUnit: 'NSCOW-1', bmUnitName: 'North wind farm', fuelType: 'WIND', leadPartyName: 'North Wind Ltd', transmissionLossFactor: 0.95, gspGroupId: '_P', interconnectorId: null, bmUnitType: 'E'});
  try {
  // a visitor with choices of their own: another region, one day, the whole queue
  const seed = w => { w.localStorage.setItem('bmw_scr', '_N'); w.localStorage.setItem('bmw_brby', 'owner'); w.localStorage.setItem('bmw_brreg', '_N'); w.localStorage.setItem('bmw_g2', JSON.stringify({w: 'to2030', t: 'wind'})); };
  const p = await openPage({url: 'https://constraintiq.uk/', saved: true, battrev: true, open, seed}), {$, w, T, text, until, blobText, errors} = p, D = w.document;
  $('#oFrom').value = '2026-10-01';
  const q = () => new URL(w.location.href).searchParams, bar = () => text($('#exBar')), next = () => $('#exGo .exn').click();
  assert.equal($('#exBar').hidden, true);
  $('#hmRoutes [data-ex="1"]').click();
  await until(() => T.getOWN() && T.MODEL() && $('#sitRegT'));
  // 1. the region table, on the winter, with the example's region marked
  assert.equal(T.PAGE(), 'siting'); assert.equal(q().get('ex'), '1'); assert.equal(q().get('p'), 'siting');
  assert.equal($('#exBar').hidden, false); assert.match(bar(), /step 1 of 5: a battery in North Scotland/); assert.match(bar(), /Where plant is turned down/);
  assert.match(text($('#sitRegT tr.hlrow')), /^North Scotland/); assert.equal(D.activeElement, $('#exGo .exn'), 'the next step has the focus');
  assert.equal($('#exGo [data-ex="0"]'), null); assert.match($('#exTx').getAttribute('role'), /status/);
  // 2. the region's screen
  next(); assert.equal(q().get('ex'), '2'); assert.equal($('#scrSel').value, '_P'); assert.match(text($('#scrOut')), /North Scotland/);
  // 3. the batteries there
  next(); assert.equal(T.PAGE(), 'battrev'); assert.equal(q().get('ex'), '3'); assert.equal(q().get('p'), 'batteries'); assert.equal(T.BR.reg, '_P'); assert.equal(T.BR.by, 'region');
  assert.match(bar(), /what they earned, not what a new one would/);
  // 4. the queue: batteries dated 2031 to 2035, the region's own area marked
  next(); assert.equal(T.PAGE(), 'siting'); assert.equal(q().get('ex'), '4'); assert.match(text($('#g2Tbl tr.hlrow')), /^North Scotland/);
  assert.deepEqual([...D.querySelectorAll('[data-g2w][aria-pressed=true],[data-g2t][aria-pressed=true]')].map(text), ['2031 to 2035 (paused window)', 'Batteries']);
  // 5. the report, for the same region
  next(); assert.equal(q().get('ex'), '5'); w.__lastBlob = null; $('#scrOut [data-scr=report]:not([data-fmt])').click(); await until(() => w.__lastBlob, 20000);
  const rep = await blobText(); assert.match(rep, /Site screen: North Scotland/); assert.deepEqual(jMissing(T, rep), []);
  // what it adds up to, on the Pro page: the bar goes, each step has its figure, what it leaves open and what Pro would add
  next(); assert.equal(T.PAGE(), 'pro'); assert.equal($('#exBar').hidden, true); assert.equal(q().get('ex'), null); assert.equal(D.activeElement, $('#pvExH'));
  const t = text($('#pvEx')), cards = [...D.querySelectorAll('#pvEx .excards li')].map(text);
  assert.equal(cards.length, 6); assert.match(cards[0], /£6\.00m ?paid to turn plant down there, 1 Oct to 3 Dec 2026/); assert.ok(cards.slice(0, 5).every(c => /Leaves open:/.test(c) && /With Pro:/.test(c)));
  assert.match(cards[0], /three years of history, against 184 days/); assert.match(cards[2], /against 92 days now/); assert.match(cards[5], /not on sale yet/);
  assert.match(t, /with no account/); assert.match(t, /not a recommendation, and it can't say what a new battery would earn/); assert.match(text($('#pvExSum')), /^North Scotland had £6\.00m paid/);
  assert.match(text($('#proBody')), /coming soon/); assert.equal(D.querySelectorAll('#proBody form, #proBody input').length, 0);
  for (const s of [t, html.slice(html.indexOf('the worked example ----------'), html.indexOf('function renderEx()'))]) assert.doesNotMatch(s, /would earn £|will earn|payback|return on|guarantee|you could make|best place/i);
  // the visitor's own choices were never overwritten, and are back
  assert.equal(w.localStorage.getItem('bmw_scr'), '_N'); assert.equal(w.localStorage.getItem('bmw_brreg'), '_N'); assert.equal(w.localStorage.getItem('bmw_brby'), 'owner');
  $('#side a[data-key=siting]').click(); assert.equal($('#scrSel').value, '_N'); assert.equal($('#exBar').hidden, true); assert.equal($('#sitRegT tr.hlrow'), null);
  assert.deepEqual([...D.querySelectorAll('[data-g2w][aria-pressed=true],[data-g2t][aria-pressed=true]')].map(text), ['By 2030', 'Wind']);
  // Leave gives the page back where it is; the menu moves between the two pages' steps, and any other page ends it
  $('#sitBody [data-ex="1"]').click(); $('#exGo [data-ex=end]').click(); assert.equal(T.PAGE(), 'siting'); assert.equal($('#exBar').hidden, true); assert.equal($('#scrSel').value, '_N'); assert.equal(q().get('ex'), null);
  $('#sitBody [data-ex="1"]').click(); $('#side a[data-key=batteries]').click(); assert.match(bar(), /step 3 of 5/);
  $('#side a[data-key=area]').click(); assert.equal($('#exBar').hidden, true); assert.equal(T.BR.reg, '_N');
  // search finds it
  assert.ok(T.qIndex().some(e => e.id === 'example'));
  assert.deepEqual(errors, []);
  // a link opens on its step; a number that isn't a step on that page is ignored
  const l = await openPage({url: 'https://constraintiq.uk/?p=batteries&ex=3', battrev: true});
  assert.equal(l.T.PAGE(), 'battrev'); assert.match(l.text(l.$('#exBar')), /step 3 of 5/); assert.equal(l.T.BR.reg, '_P');
  for (const u of ['?p=batteries&ex=1', '?p=siting&ex=9', '?p=siting&ex=x', '?p=guide&ex=2']) { const n = await openPage({url: 'https://constraintiq.uk/' + u}); assert.equal(n.$('#exBar').hidden, true, u); }
  // with nothing saved the summary still reads, without figures it does not have, and takes the day once it loads
  const n = await openPage({url: 'https://constraintiq.uk/?p=pro'}), nt = () => n.text(n.$('#pvEx')); await n.until(() => n.T.MODEL() && /What the steps add up to/.test(nt()));
  assert.equal(n.w.document.querySelectorAll('#pvEx .excards li').length, 6); assert.doesNotMatch(nt(), /NaN|undefined|Infinity/); assert.match(nt(), /What the batteries there took in, per MW\./);
  } finally { REF.pop(); }
});

test('journey C (WP-032): market monitoring, from the next 48 hours to the Live grid, the evidence and a saved alert', async () => {
  const {$, w, T, text, until, errors} = await openPage({f48: true, chk: true});
  // 1-2. 48h forecasts: a boundary forecast over its limit, and NESO's warnings
  $('#side [data-pg=forecasts]').click();
  await until(() => T.F48.X && $('[data-f48b]'), 10000);
  assert.equal(T.F48.X.bounds[0].g, 'SCOTEX'); assert.ok(T.F48.X.bounds[0].ratio > 1);
  // 3-4. the Live grid, centred on that boundary
  $('[data-f48b=SCOTEX]').click();
  assert.equal(T.PAGE(), 'data'); assert.equal(T.DVIEW(), 'live');
  await until(() => T.MAPS['#map'] && T.MAPS['#map'].z >= 3, 5000);
  // 5-6. What needs fixing: the market checks on the day's balancing actions
  $('#side [data-pg=evidence]').click();
  await until(() => $('#evChk [data-alnew="price|"]'), 5000);
  assert.match(text($('#evChk')), /Why it can happen/);
  // 7. an alert, saved
  $('#evChk [data-alnew="price|"]').click();
  assert.equal(T.PAGE(), 'alerts'); assert.equal($('#alForm [data-alf=type]').value, 'price');
  $('#alForm').dispatchEvent(new w.Event('submit', {cancelable: true, bubbles: true}));
  assert.equal(T.ALS.rules.length, 1); assert.equal(T.ALS.rules[0].type, 'price');
  // NESO's warnings can be watched from the forecasts too
  $('#side [data-pg=forecasts]').click();
  $('#fcBody [data-alnew="forecast|hot"]').click();
  assert.equal($('#alForm [data-alf=type]').value, 'forecast');
  assert.deepEqual(errors, []);
});

test('journey D (WP-032): research reporting, from two dates on Compare days to a dashboard saved as a PDF', async () => {
  const pdfs = [], {$, w, T, text, until, errors} = await openPage({bmw: () => ({pdf: async (html, name) => { pdfs.push({html, name}); return {path: 'C:\\x\\' + name}; }})});
  // 1-2. two dates, Compare days
  w.document.querySelector('#side [data-view=compare]').click();
  $('#cFrom').value = '2026-11-01'; $('#cTo').value = '2026-11-03';
  $('#cmpForm').dispatchEvent(new w.Event('submit', {cancelable: true}));
  await until(() => !$('#cmpGo').disabled && w.document.querySelectorAll('#cmp tbody tr').length === 3);
  // 3-4. expenditure compared, the first date against the second, and where the change came from
  $('#cp2Form [data-cp2mode=custom]').click();
  const set = (id, v) => { const el = $('#' + id); el.value = v; el.dispatchEvent(new w.Event('input', {bubbles: true})); };
  set('cp2a', '2026-11-03'); set('cp2b', '2026-11-03'); set('cp2c', '2026-11-01'); set('cp2d', '2026-11-01');
  $('#cp2F').dispatchEvent(new w.Event('submit', {cancelable: true, bubbles: true}));
  await until(() => T.CP2.X && !T.CP2.busy, 10000);
  assert.match(text($('#cp2Out')), /Where the change came from/);
  // 5. a dashboard of the days
  $('#cmpActs [data-cmpdash]').click();
  assert.equal(T.PAGE(), 'builder');
  const B = T.getBld(), name = B.cur;
  assert.match(name, /^Compare days Sun, 1 Nov 2026 to Tue, 3 Nov 2026$/);
  assert.equal(B.boards[name].tiles.length, 4);
  assert.doesNotMatch(text($('#pgBuild')), /Compare some days first|not ready/i);
  // 6. the dashboard as a PDF
  $('#pgBuild [data-bact=report][data-fmt=pdf]').click();
  await until(() => pdfs.length === 1);
  assert.match(pdfs[0].name, /\.pdf$/);
  assert.deepEqual(jMissing(T, pdfs[0].html).filter(k => k !== 'charts'), []);
  assert.deepEqual(errors, []);
});

test('journey E (WP-032): local intelligence, from a postcode to the area against its region, saved', async () => {
  const {$, w, T, text, until, errors} = await openPage({open: u => u.startsWith('https://api.postcodes.io/postcodes/') ? {status: 200, result: {admin_district: 'Highland', codes: {admin_district: 'S12000017'}}} : null});
  // 1-2. Your area, a postcode
  $('#side [data-pg=area]').click();
  $('#arIn').value = 'IV1 1AA'; $('#arForm').dispatchEvent(new w.Event('submit', {cancelable: true, bubbles: true}));
  await until(() => T.AR.c === 'Highland', 2000);
  // 3-5. generation nearby, planning, and how it compares with its region
  const body = text($('#areaBody'));
  for (const h of ['Generation nearby', 'Planning: consented and in planning', 'How it compares']) assert.ok(body.includes(h), h);
  assert.match(text($('#arCmp')), /North Scotland/);
  // 6. saved, never the postcode
  $('#areaBody [data-ar-act=save]').click();
  assert.equal(T.getARS().length, 1); assert.equal(T.getARS()[0].c, 'Highland');
  assert.ok(Object.values(w.localStorage).every(v => !/IV1/.test(v)), 'the postcode is not kept');
  // and an alert on new planning there
  $('#areaBody [data-alnew="planning|Highland"]').click();
  assert.equal(T.PAGE(), 'alerts'); assert.equal($('#alForm [data-alf=target]').value, 'Highland');
  assert.deepEqual(errors, []);
});

// the axe rules jsdom can judge without layout, and quickly (the whole set on every page took over ten minutes)
const AXE_RULES = ['aria-allowed-attr', 'aria-allowed-role', 'aria-prohibited-attr', 'aria-required-attr', 'aria-required-children', 'aria-required-parent', 'aria-roles', 'aria-valid-attr', 'aria-valid-attr-value', 'aria-hidden-focus', 'aria-command-name', 'aria-input-field-name', 'aria-toggle-field-name', 'button-name', 'link-name', 'image-alt', 'svg-img-alt', 'role-img-alt', 'input-button-name', 'label', 'select-name', 'list', 'listitem', 'definition-list', 'dlitem', 'duplicate-id-aria', 'empty-table-header', 'th-has-data-cells', 'td-headers-attr', 'nested-interactive', 'tabindex', 'frame-title', 'landmark-unique', 'landmark-no-duplicate-main', 'landmark-contentinfo-is-top-level', 'landmark-banner-is-top-level', 'heading-order', 'empty-heading', 'page-has-heading-one'];

test('accessibility (WP-033): skip link, landmarks, named charts and lists, table headers, and axe on every page', async () => {
  const p = await openPage({url: 'https://example.test/?date=2026-11-20'}), {$, w, errors} = p;
  const doc = w.document;
  // the skip link is the first thing to Tab to, and goes to the page that is showing
  const first = [...doc.body.querySelectorAll('a[href],button,input,select,textarea,[tabindex]:not([tabindex="-1"])')][0];
  assert.equal(first.id, 'skipLink');
  // every page is a main landmark, exactly one showing
  const mains = [...doc.querySelectorAll('main,[role=main]')];
  assert.ok(mains.some(m => m.id === 'pgData'), 'the dashboard is a main landmark');
  for (const id of [...doc.querySelectorAll('#side a[data-pg]')].map(a => 'pg' + a.dataset.pg[0].toUpperCase() + a.dataset.pg.slice(1)))
    if (doc.getElementById(id)) assert.ok(mains.includes(doc.getElementById(id)) || id === 'pgData', `${id} is a main landmark`);
  first.dispatchEvent(new w.MouseEvent('click', {bubbles: true, cancelable: true}));
  const shown = mains.find(m => !m.hidden);
  assert.equal(doc.activeElement, shown, 'the skip link focuses the page that is showing');
  // white text on green uses the darker green (4.5:1 or more)
  const css = [...doc.querySelectorAll('style')].map(s => s.textContent).join('\n');
  assert.match(css, /button\.go\{background:var\(--greenD\)/);
  const hex = css.match(/--greenD:(#[0-9a-f]{6})/)[1];
  const L = h => { const c = [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255).map(x => x <= .03928 ? x / 12.92 : ((x + .055) / 1.055) ** 2.4); return .2126 * c[0] + .7152 * c[1] + .0722 * c[2]; };
  assert.ok(1.05 / (L(hex) + .05) >= 4.5, `white on ${hex}`);
  // axe-core, the rules jsdom can judge (no layout, so no colour contrast or scrolling), on every menu page
  w.eval(readFileSync(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8'));
  const keys = [...doc.querySelectorAll('#side a[data-key]')].map(a => a.dataset.key);
  // every page is drawn through the menu, then all of them are shown at once for one axe run (one run per page
  // took about 4 minutes); the per-page landmark rules are run on each page as it is shown
  const bad = [];
  for (const k of keys) {
    doc.querySelector(`#side a[data-key="${k}"]`).click();
    await new Promise(r => setTimeout(r, 40));
    const pg = [...doc.querySelectorAll('main,[role=main]')].find(m => !m.hidden);
    const r = await w.axe.run({include: [pg]}, {runOnly: {type: 'rule', values: ['landmark-unique', 'page-has-heading-one']}, resultTypes: ['violations']});
    for (const v of r.violations) bad.push(`${k}: ${v.id} ${v.nodes.slice(0, 2).map(n => n.target.join(' ')).join(', ')}`);
  }
  const hid = mains.filter(m => m.hidden);
  hid.forEach(m => { m.hidden = false; });
  const t0 = Date.now();
  const r = await w.axe.run(doc, {runOnly: {type: 'rule', values: AXE_RULES.filter(x => !/^landmark-(unique|no-duplicate-main)$|^page-has/.test(x))}, resultTypes: ['violations']});
  for (const v of r.violations) if (v.impact === 'serious' || v.impact === 'critical' || v.id === 'heading-order' || /^landmark/.test(v.id)) bad.push(`${v.id} ${v.nodes.slice(0, 3).map(n => n.target.join(' ')).join(', ')}`);
  hid.forEach(m => { m.hidden = true; });
  console.log('axe, every page at once', Date.now() - t0, 'ms');
  assert.deepEqual(bad, []);
  // every table header has words, every chart picture a name, no list item pretends to be a button
  assert.deepEqual([...doc.querySelectorAll('thead th')].filter(th => !th.textContent.trim() && !th.closest('[hidden]')).map(th => th.closest('table').id || th.closest('[id]').id), []);
  assert.deepEqual([...doc.querySelectorAll('svg[role=img]')].filter(s => !s.getAttribute('aria-label') && !s.querySelector('title')).map(s => s.parentElement.id), []);
  assert.equal(doc.querySelectorAll('li[role=button]').length, 0);
  for (const el of doc.querySelectorAll('.fig-box[aria-label]')) assert.ok(el.getAttribute('role'), `${el.id} has a role for its label`);
  assert.deepEqual(errors, []);
  w.close();
});

// made-up daily rows: power is exactly 2 × gas − 1.5 per GW of wind + 1 per GW of demand + 5, so the fit is known
const GAS_CSV = (() => {
  const out = ['date,half_hours,power_gbp_mwh,gas_gbp_mwh,below_fuel_54,below_fuel_50,wind_mw,gas_mw,generation_mw,imports_mw'];
  for (let t = Date.UTC(2025, 0, 1), i = 0; t <= Date.UTC(2026, 11, 20); t += 864e5, i++) {
    const D = new Date(t).toISOString().slice(0, 10), g = (D < '2026' ? 30 : 45) + i % 7, wind = 4000 + (i * 37 % 11) * 1000, gen = 25000 + (i * 13 % 5) * 1000, p = 2 * g - 1.5 * wind / 1e3 + (gen + 3000) / 1e3 + 5;
    const priced = D <= '2026-12-13';
    out.push([D, 48, p.toFixed(2), priced ? g : '', priced ? (D < '2026' ? 6 : 12) : '', priced ? 3 : '', wind, 8000, gen, 3000].join(','));
  }
  return out.join('\n') + '\n';
})();
const until = async (f, ms = 5000) => { const t = Date.now(); while (!f()) { if (Date.now() - t > ms) throw new Error('timed out'); await new Promise(r => setTimeout(r, 25)); } };
const gasFile = part => url => url.includes('raw.githubusercontent.com') && url.endsWith(part) ? GAS_CSV : null;

// Seabank paid through two units over several half-hours, so the page's sum has something to add up; Elexon's records can change between asks
const CK_ROWS = [['T_SEAB-1', 20, 1000.25], ['T_SEAB-1', 21, 2500.5], ['T_SEAB-1', 22, 900], ['T_SEAB-2', 21, 400.4], ['T_SEAB-2', 30, 99.1], ['T_PEHE-1', 20, 1234.56], ['E_TESLB-1', 30, 10]];
const ckFetch = S => f => (url, init) => {
  const m = url.match(/cashflows\/all\/offer\/(\d{4}-\d\d-\d\d)(\?bmUnit=)?/);
  if (!m) return f(url, init);
  if (m[2]) S.asked.push(url);
  if (m[2] && S.fail) return Promise.resolve({ok: false, status: 404, json: async () => ({})});
  const data = CK_ROWS.map(([bmUnit, settlementPeriod, totalCashflow]) => ({bmUnit, settlementDate: m[1], settlementPeriod, leadPartyName: 'x', createdDateTime: '2026-11-29T01:00:00Z', totalCashflow}));
  if (m[2] && S.extra) data[0].totalCashflow += S.extra;
  return Promise.resolve({ok: true, status: 200, json: async () => ({data: m[2] && S.none ? [] : data})});
};

test('page titles: the title sent for a search engine stays while its page shows, and a day\'s does not', async () => {
  const open = (url, t) => openPage({url: 'https://example.test/' + url, html: html.replace(/<title>[^<]*<\/title>/, () => `<title>${t}</title>`)}), go = (w, k) => w.document.querySelector(`#side a[data-key="${k}"]`).click();
  const G = 'Grid limits: GB transmission boundary limits, day by day · ConstraintIQ', P = 'ConstraintIQ Pro: a forecast · ConstraintIQ';
  let {w} = await open('?p=limits', G);
  assert.equal(w.document.title, G);
  go(w, 'about'); assert.equal(w.document.title, 'About · ConstraintIQ');
  go(w, 'limits'); assert.equal(w.document.title, G); w.close();
  ({w} = await open('?p=pro', P)); assert.equal(w.document.title, P); w.close();
  ({w} = await open('?p=day&date=2026-11-20', 'Fri, 20 Nov 2026: £1m to balance the grid · ConstraintIQ')); assert.equal(w.document.title, 'Daily settlement · ConstraintIQ'); w.close();
});

test('how we check figures: the worked figure comes from Elexon\'s records, and its half-hours, owners and day total add up', async () => {
  const S = {asked: []}, p = await openPage({url: 'https://example.test/?p=checks', wrapFetch: ckFetch(S)}), {w, T, $, text, until, errors} = p;
  await until(() => $('#ckTab'));
  assert.equal($('#pgChecks').hidden, false); assert.equal(w.document.title, 'How we check figures · ConstraintIQ');
  const D = T.MODEL().D, gbp = v => '£' + v.toLocaleString('en-GB', {minimumFractionDigits: 2, maximumFractionDigits: 2});
  // the same sums, worked out here from the records alone
  const mine = CK_ROWS.filter(r => /SEAB/.test(r[0])), by = u => mine.filter(r => r[0] === u).reduce((a, r) => a + r[2], 0), tot = by('T_SEAB-1') + by('T_SEAB-2');
  assert.equal(gbp(tot), '£4,900.25');
  const F = T.ckFigure(T.MODEL());
  assert.equal(F.st.key, 'SEAB', 'it opens on the station paid most'); assert.ok(Math.abs(F.tot - tot) < 1e-6 && Math.abs(F.st.off - tot) < 1e-6);
  const cells = tr => [...tr.children].map(text), body = [...w.document.querySelectorAll('#ckTab tbody tr')].map(cells);
  assert.deepEqual(body.map(r => +r[0].match(/^\d+/)[0]), [20, 21, 22, 30], 'the half-hours with money, in order');
  assert.deepEqual(body[1].slice(1), ['£2,500.50', '£400.40', '£2,900.90']); assert.deepEqual(body[3].slice(1), ['–', '£99.10', '£99.10']);
  assert.deepEqual(cells($('#ckTab tfoot tr')).slice(1), [gbp(by('T_SEAB-1')), gbp(by('T_SEAB-2')), gbp(tot)]);
  // the records themselves are linked, by unit and for the whole day
  const hrefs = [...w.document.querySelectorAll('#ck1 .ckst a')].map(a => a.href);
  for (const u of ['offer/' + D + '?bmUnit=T_SEAB-1', 'offer/' + D + '?bmUnit=T_SEAB-2', 'offer/' + D, 'bid/' + D]) assert.ok(hrefs.includes(`${API}/balancing/settlement/indicative/cashflows/all/${u}`), u);
  // owners: their shares and their money add up to the station
  const own = [...w.document.querySelectorAll('#ckOwn tbody tr')].map(cells);
  assert.ok(own.length > 1, 'Seabank is a joint venture');
  assert.equal(own.reduce((a, r) => a + parseFloat(r[1]), 0), 100);
  assert.ok(Math.abs(own.reduce((a, r) => a + +r[2].replace(/[£,]/g, ''), 0) - tot) < .02);
  // the day: every unit's offers, and the bids
  const off = CK_ROWS.reduce((a, r) => a + r[2], 0), bid = Object.values(BID()).reduce((a, b) => a + b, 0);
  const last = text($('.ckst li:last-child'));
  assert.ok(last.includes(`4 units had money for offers, ${gbp(off)} in all`), last);
  assert.ok(last.includes(`generators paid NESO ${gbp(-bid)} net`)); assert.ok(last.includes('−' + gbp(off - (-0) + bid).replace('£-', '£').replace('-', '')), last);
  // the station table on the Command Centre says the same
  assert.ok(Math.abs(T.MODEL().stations.find(s => s.key === 'SEAB').off - tot) < 1e-6);
  // asked again: the same, revised, none, refused. Only this station's units are asked for
  const ask = async () => { $('[data-ckact=again]').click(); await until(() => !$('[data-ckact=again]').disabled && !/Asking/.test($('#ckMsg').textContent)); return text($('#ckMsg')); };
  assert.equal(await ask(), `Elexon's records add up to ${gbp(tot)}: the same as this page.`);
  assert.ok(S.asked[0].endsWith(`/offer/${D}?bmUnit=T_SEAB-1&bmUnit=T_SEAB-2`));
  S.extra = 250; assert.match(await ask(), /now add up to £5,150\.25, £250\.00 more than this page\. Elexon has revised them/);
  S.none = true; assert.match(await ask(), /^Elexon sent no records/);
  S.fail = true; assert.match(await ask(), /^Elexon did not answer: /);
  // the numbers as a file, one row per unit and half-hour, each with its record
  w.__lastBlob = null; $('[data-ckact=csv]').click();
  const rows = (await p.blobText()).split('\n').filter(l => /T_SEAB/.test(l) && l.startsWith(D));
  assert.equal(rows.length, mine.length); assert.ok(Math.abs(rows.reduce((a, l) => a + +l.split(',')[4], 0) - tot) < 1e-6);
  // another station: one unit, one half-hour
  const sel = $('#ckSel'); sel.value = 'PEHE'; sel.dispatchEvent(new w.Event('change', {bubbles: true}));
  assert.match(text($('#ck1')), /Peterhead was paid £\S+ to turn up\./); assert.match(text($('#ck1')), /This station had one unit paid, so its total is the station's: £1,234\.56/);
  assert.equal(w.document.querySelectorAll('#ckTab tbody tr').length, 1);
  assert.deepEqual(errors, []);
  w.close();
});

test('how we check figures: the checks pass and fail on the day\'s own figures, and every count comes from the data', async () => {
  const {w, T, $, text, until, errors} = await openPage({url: 'https://example.test/?p=checks'});
  await until(() => $('#ckTab'));
  const M = T.MODEL(), find = (L, n) => L.find(c => c.n.startsWith(n));
  // the fake day has payments but no acceptances, so the two records can't be compared: said, not passed
  const day = T.ckDay(M);
  assert.equal(find(day, 'Stations add up').ok, true); assert.equal(find(day, 'Owner groups add up').ok, true);
  assert.equal(find(day, "Elexon's two records").ok, null); assert.match(text($('#ck2')), /Not checked Elexon's two records of the same offers agree\./);
  // each check fails when its figures don't agree
  const as = x => T.ckDay({...M, ...x}), off = T.finDay(M).off;
  assert.equal(find(as({offCost: off * 1.019}), "Elexon's two").ok, true); assert.equal(find(as({offCost: off * 1.03}), "Elexon's two").ok, false); assert.equal(find(as({offCost: off * .97}), "Elexon's two").ok, false);
  assert.equal(find(as({stations: M.stations.slice(1)}), 'Stations add up').ok, false);
  assert.equal(find(as({owners: M.owners.slice(1)}), 'Owner groups').ok, false);
  const part = find(as({failed: ['prices'], stackFail: 3}), 'Every part'); assert.equal(part.ok, false); assert.match(part.t, /did not load\.$/);
  assert.equal(T.ckBuilt().map(c => c.ok).join(), 'true,true,true');
  const keep = T.OWNERS.SEAB; T.OWNERS.SEAB = keep.map(([o, s, ...r]) => [o, s / 2, ...r]);
  assert.equal(T.ckBuilt()[0].ok, false); assert.match(T.ckBuilt()[0].t, /Seabank.*add up to 0\.5/); T.OWNERS.SEAB = keep;
  const loc = T.LOC.SEAB; T.LOC.SEAB = [10, 10]; assert.equal(T.ckBuilt()[1].ok, false); T.LOC.SEAB = loc;
  // matched by hand: the counts are the owner map's and the reference data's
  const csvRows = readFileSync(new URL('../data/owners.csv', import.meta.url), 'utf8').trim().split(/\r?\n/).slice(1), hand = T.ckHand(M);
  assert.equal(hand[0][1], `${Object.keys(T.OWNERS).length} stations, ${csvRows.length} stakes`);
  const [, chk, lead] = hand[0][2].match(/^(\d+) stakes checked against a published source; (\d+) taken/); assert.equal(+chk + +lead, csvRows.length); assert.equal(+chk, csvRows.filter(r => /,checked,/.test(r)).length);
  assert.equal(hand[1][1], `${Object.keys(T.LOC).length} stations`); assert.ok(hand[1][2].includes(`${T.LOC_APPROX.size} placed at the town`));
  assert.equal(hand[2][1], `${Object.keys(T.BATT).length} batteries`); assert.equal(hand[3][1], `${T.BOUNDS.length} lines`);
  // estimated or by rule: everything the labels say, and nothing without a reason
  const est = T.ckEst(), on = est.reduce((a, x) => a + x.on.length, 0);
  const want = [...Object.values(T.DS_ST), ...Object.values(T.PROD_DQ)].reduce((a, x) => a + !!x.estimated + !!x.inferred, 0);
  assert.equal(on, want); assert.ok(est.every(x => x.why && x.on.length)); assert.equal(w.document.querySelectorAll('#ckEst tbody tr').length, est.length);
  // missing: the unmapped owners are the day's own
  const um = T.unmappedRows(M.stations, M.D);
  assert.ok(um.length); assert.ok(T.ckGaps(M).find(g => g[0] === 'Some owners')[1].includes(`${um.length} paid station`));
  // corrected: the change log's rows that put something right, newest first
  const fixed = T.DATA_LOG.filter(r => r[3]); assert.ok(fixed.length >= 8); assert.equal(w.document.querySelectorAll('#ckFix li').length, fixed.length);
  assert.ok(T.DATA_LOG.every(r => r.length === 3 || (r.length === 4 && r[3])));
  assert.match(text($('#ck6')), new RegExp(`^6\\. What has been corrected ?${fixed.length} mistakes`)); assert.match($('#ck6 a[href^="mailto:"]').href, /corrections@constraintiq\.uk/);
  // it links to the catalogue rather than repeat it
  for (const [t, h] of [['calcs', /calculation/i], ['fresh', /./], ['versions', /./]]) {
    $('#side a[data-key=checks]').click(); $(`#ckBody [data-cattab=${t}]`).click();
    assert.equal(T.PAGE(), 'products', t); assert.equal(T.getCATT(), t); assert.match(text($('#catBody') || $('#pgProducts')), h);
  }
  // search finds it by what a reader might type, and each way in leads here
  for (const q of ['how we check figures', 'methodology', 'accuracy', 'corrections']) assert.ok(T.qSearch(q).flatMap(g => g.hits || g.items || g[1] || g).some(e => e.id === 'checks'), q);
  $('#side a[data-key=home]').click(); $('#homeBody [data-hmgo=checks]').click(); assert.equal(T.PAGE(), 'checks');
  $('#side a[data-key=about]').click(); $('#pgAbout a[data-hmgo=checks]').dispatchEvent(new w.MouseEvent('click', {bubbles: true, cancelable: true})); assert.equal(T.PAGE(), 'checks');
  assert.deepEqual(errors, []);
  w.close();
});

test('the day: a date with no records is refused or said to be empty, never "Every part loaded"', async () => {
  const p = await openPage({url: 'https://example.test/?p=overview', wrapFetch: f => (url, init) => /cashflows\/all\/\w+\/2026-11-05/.test(url) ? Promise.resolve({ok: true, status: 200, json: async () => ({data: []})}) : f(url, init)}), {w, T, $, text, until, errors, counts} = p;
  const D = T.MODEL().D, n = counts.cashflows, load = async d => { $('#date').value = d; $('#go').click(); await until(() => !$('#go').disabled); };
  assert.equal($('#date').min, '2016-01-01');
  for (const d of ['2015-06-01', '2999-01-01']) {
    $('#date').value = d; $('#form').dispatchEvent(new w.Event('submit', {cancelable: true, bubbles: true}));
    assert.match(text($('#statusText')), /^Choose a day from .*2016 to today\.$/, d); assert.equal($('#date').value, D, 'the day shown is put back');
  }
  assert.equal(counts.cashflows, n, 'nothing is asked for'); assert.equal(T.MODEL().D, D);
  await load('2026-11-05'); assert.equal(T.MODEL().D, '2026-11-05');
  assert.match(text($('#ccStatus')), /No Balancing Mechanism payments published for this day/); assert.doesNotMatch(text($('#ccStatus')), /Every part loaded/);
  $('#side a[data-key=checks]').click(); assert.match(text($('#ck1')), /No station was paid to turn up on .*5 Nov 2026/); assert.match(text($('#ck2')), /so there is nothing to check/); assert.doesNotMatch(text($('#ck2')), /Every part of the day loaded/);
  assert.deepEqual(errors, []);
  w.close();
});

test('gas link: the page adds up the daily prices, says what it can and cannot show, and its choices work', async () => {
  const p = await openPage({url: 'https://example.test/?p=gaslink', text: gasFile('/snapshots/gaslink.csv')});
  const {w, T, $} = p;
  await until(() => $('#glYears'));
  assert.equal($('#pgGas').hidden, false);
  assert.equal($('#pgTabs a[aria-current]')?.dataset.key ?? 'gaslink', 'gaslink');
  const N = T.glNow();
  assert.equal(N.last, '2026-12-13');
  assert.equal(N.prev.at(-1).D, '2025-12-13');
  assert.ok(Math.abs(N.F.b - 2) < .01, `fit ${N.F.b}`);
  assert.ok(Math.abs(N.C.cheap - .25) < 1e-9 && Math.abs(N.P.cheap - .125) < 1e-9);
  assert.match($('#glBody h1').textContent, /power price still follows gas in 2026/);
  assert.match($('#glBody').textContent, /about £2\.00\/MWh on the power price/);
  assert.match($('#glBody').textContent, /12\.5 percentage points above/);
  // the plan and the options each carry a source; nothing says which plant set the price
  for (const x of [...T.GL_PLAN, ...T.GL_OPTS]) assert.match(x[4], /^https:\/\//);
  assert.equal(w.document.querySelectorAll('#glBody h2').length, 8);
  assert.match($('#glBody').textContent, /Nobody publishes it/);
  // the other plant, and the longer range, are remembered
  const e = $('#glEff'); e.value = '50'; e.dispatchEvent(new w.Event('change', {bubbles: true}));
  assert.equal(T.GL.eff, 50);
  assert.ok(Math.abs(T.glNow().C.cheap - 3 / 48) < 1e-9);
  $('[data-glv="all"]').click();
  assert.equal(w.localStorage.getItem('bmw_glfrom'), 'all');
  assert.equal($('[data-glv="all"]').getAttribute('aria-pressed'), 'true');
  // the data product: every day, blank where there is no gas price yet, and months that add up
  const pr = T.PRODUCTS.find(x => x.id === 'gaslink'), d = pr.detail.rows(), m = pr.summary.rows();
  assert.equal(d.length, 719); assert.ok(Number.isNaN(d.at(-1).gas_gbp_mwh));
  assert.equal(m.reduce((a, x) => a + x.days, 0), 712); assert.equal(m.at(-1).month, '2026-12'); assert.equal(m.at(-1).days, 13);
  assert.ok($('#pgGas .prodlink [data-prod=gaslink]'));
  assert.deepEqual(p.errors, []);
});

// three days with a gas price (45 to 51 a MWh) and one still waiting for it; a day whose stack did not load has no mix
const GUP_FILE = (() => {
  const g = D => +GAS_CSV.split('\n').find(l => l.startsWith(D)).split(',')[3];
  const days = [['2026-12-10', [1000, 50, 200000, 9000]], ['2026-12-11', [3000, 50, 660000, 9000]], ['2026-12-12', null], ['2026-12-13', [500, 0, 500000, 0]], ['2026-12-15', [100, 0, 30000, 0]]].map(([D, mix]) => ({D, mix, h: {}}));
  const f = [1000 * g('2026-12-10') + 3000 * g('2026-12-11') + 500 * g('2026-12-13'), 4500];
  return {days, fuel: f[0] * 2 / f[1], file: {v: 1, a: '2026-12-10', b: '2026-12-15', missing: [], days}};
})();
test('gas link: what NESO paid gas plants to turn up beside their fuel cost, weighted by MWh', async () => {
  const p = await openPage({url: 'https://example.test/?p=gaslink', text: gasFile('/snapshots/gaslink.csv'), open: url => url.endsWith('/snapshots/findings.json') ? GUP_FILE.file : null}), {w, T, $, text} = p;
  await until(() => $('#cGlUp'));
  const S = T.gupSum(T.gupRows());
  assert.equal(S.n, 3, 'the day with no gas price and the day with no record are left out');
  assert.equal(S.mwh, 4500); assert.equal(S.gbp, 1360000);
  assert.ok(Math.abs(S.paid - 1360000 / 4500) < 1e-9); assert.ok(Math.abs(S.fuel - GUP_FILE.fuel) < 1e-9);
  assert.equal(T.gupRows().length, 4); assert.ok(Number.isNaN(T.gupRows().at(-1).fuel)); assert.equal(T.gupRows().at(-1).paid, 300);
  const t = text($('#glBody'));
  assert.match(t, /The difference is not profit/); assert.match(t, /50% efficiency is our assumption/); assert.match(t, /The last 1 day has no gas price yet/);
  assert.match(t, /The latest is £\d\d\.\d\d\/MWh, about \d+p a therm/);
  assert.ok($('#glBody a[href="https://tradingeconomics.com/commodity/uk-natural-gas"]'));
  assert.equal(w.document.querySelectorAll('#glBody h2').length, 8);
  const d = T.PRODUCTS.find(x => x.id === 'gaslink').detail.rows(), r = d.find(x => x.date === '2026-12-11');
  assert.equal(r.gas_turned_up_mwh, 3000); assert.equal(r.gas_turn_up_gbp_mwh, 220); assert.equal(r.fuel_cost_50_gbp_mwh, r.gas_gbp_mwh * 2); assert.ok(Number.isNaN(d[0].gas_turned_up_mwh));
  assert.deepEqual(p.errors, []);
  w.close();
  // the record fails: the section says so, and the rest of the page stays
  const b = await openPage({url: 'https://example.test/?p=gaslink', text: gasFile('/snapshots/gaslink.csv')});
  await until(() => b.$('[data-gl="gup"]')); assert.match(b.text(b.$('#glBody')), /each day did not load/); assert.ok(b.$('#glYears'));
  assert.deepEqual(b.errors, []);
  b.w.close();
});

test('command centre: the latest gas price, its date and its move over a week', async () => {
  const p = await openPage({url: 'https://example.test/?p=overview', gas: true, text: gasFile('/snapshots/gaslink.csv')}), {w, T, $, text} = p;
  await until(() => /a therm/.test(text($('#ccGas'))));
  const L = T.glLast(); assert.equal(L.D, '2026-12-13'); assert.ok(Math.abs(L.wk) < 1e-9, 'the made-up price repeats every seven days');
  assert.ok(Math.abs(L.th - L.g * 2.93071) < 1e-9);
  assert.match(text($('#ccGas')), /13 Dec 2026, the latest published\): £\d\d\.00\/MWh, about \d+p a therm, level with a week earlier/);
  assert.equal($('#ccGas a').getAttribute('href'), 'https://tradingeconomics.com/commodity/uk-natural-gas');
  $('#ccGas [data-pg-go=gaslink]').click(); assert.equal(T.PAGE(), 'gaslink'); assert.ok($('#glBal'));
  assert.deepEqual(p.errors, []);
  w.close();
  const b = await openPage({url: 'https://example.test/?p=overview', gas: true});
  await until(() => /did not load/.test(b.text(b.$('#ccGas')))); assert.doesNotMatch(b.text(b.$('#ccGas')), /NaN|£/);
  b.w.close();
});

test('gas link: falls back to the copy on main, and says so when neither loads', async () => {
  const a = await openPage({url: 'https://example.test/?p=gaslink', text: gasFile('/main/data/gas-link.csv')});
  await until(() => a.$('#glYears'));
  const b = await openPage({url: 'https://example.test/?p=gaslink'});
  await until(() => b.$('[data-gl="retry"]'));
  assert.match(b.$('#glBody').textContent, /did not load/);
  assert.ok(b.$('#glPlan'), 'the plan still shows');
  assert.equal(b.$('#glYears'), null);
  assert.throws(() => b.T.glParse('<html>nope</html>'), /could not be read/);
});

test('gas link: the daily job puts half-hours in gas days and keeps days that have no gas price', async () => {
  const g = await import('../scripts/gaslink-daily.mjs');
  assert.equal(g.gasDay('2026-01-10T04:30:00Z'), '2026-01-09'); assert.equal(g.gasDay('2026-01-10T05:00:00Z'), '2026-01-10');
  assert.equal(g.gasDay('2026-07-10T03:30:00Z'), '2026-07-09'); assert.equal(g.gasDay('2026-07-10T04:00:00Z'), '2026-07-10');
  const at = i => new Date(Date.UTC(2026, 0, 10, 5) + i * 18e5).toISOString().replace('.000', '');
  const mid = [0, 1, 2].map(i => ({dataProvider: 'APXMIDP', startTime: at(i), price: [50, 90, 95][i], volume: 10}));
  mid.push({...mid[0]}, {dataProvider: 'N2EXMIDP', startTime: at(0), price: 0, volume: 0});
  const fuel = [0, 1, 2].flatMap(i => [['CCGT', 9000], ['OCGT', 100], ['WIND', 5000], ['PS', -500], ['INTFR', -1000]].map(([fuelType, generation]) => ({startTime: at(i), fuelType, generation})));
  const [r] = g.gasRows(mid, fuel, {'2026-01-10': 46});
  assert.deepEqual(r, {date: '2026-01-10', half_hours: 3, power_gbp_mwh: 78.33, gas_gbp_mwh: 46, below_fuel_54: 1, below_fuel_50: 2, wind_mw: 5000, gas_mw: 9100, generation_mw: 14100, imports_mw: -1000});
  const [n] = g.gasRows(mid, fuel, {});
  assert.equal(n.gas_gbp_mwh, null); assert.deepEqual(g.fromCsv(g.toCsv([r, n])), [r, n]);
  assert.equal(g.startDay([r], '2026-01-20'), '2026-01-11'); assert.equal(g.startDay([n], '2026-01-20'), '2026-01-10'); assert.equal(g.startDay([], '2026-01-20'), g.FROM);
  assert.equal(g.onsLink('<a href="/file?uri=/x/systemaveragepricesapofgas/2026/sap171226.xlsx">x</a>'), 'https://www.ons.gov.uk/file?uri=/x/systemaveragepricesapofgas/2026/sap171226.xlsx');
  assert.equal(g.onsLink('<p>checking your browser</p>'), null);
  // the copy the page falls back on: every day once, in order
  const rows = g.fromCsv(readFileSync(new URL('../data/gas-link.csv', import.meta.url), 'utf8'));
  assert.equal(rows[0].date, g.FROM);
  // (Elexon has no market index price for 19 days in 2019 to 2021)
  for (let i = 1; i < rows.length; i++) assert.ok(rows[i].date > rows[i - 1].date && (rows[i].date < '2021-05' || Date.parse(rows[i].date) - Date.parse(rows[i - 1].date) === 864e5), rows[i].date);
});

test('visitors: the public site counts pages opened and used, and no other copy does', async () => {
  const run = async (url, use = true) => {
    const sent = [], o = await openPage({url, seed: w => {
      w.__bmwTest.use = use;
      const f = w.fetch;
      w.fetch = (u, i) => u === '/visit' ? (sent.push([i.method, i.credentials, JSON.parse(i.body)]), Promise.resolve({ok: true, status: 204})) : f(u, i);
    }});
    return {...o, sent};
  };
  const {w, until, sent, errors} = await run('https://constraintiq.uk/?p=area&area=Leeds');
  await until(() => sent.length === 1);
  assert.deepEqual(sent[0], ['POST', 'omit', {e: 'open', p: 'area', a: 0}], 'the page only, not the council');
  w.document.querySelector('#side [data-key="guide"]').click();
  await until(() => sent.length === 2);
  assert.equal(sent[1][2].p, 'guide');
  // used: once a visit
  for (const k of ['keydown', 'pointerdown', 'wheel']) w.dispatchEvent(new w.Event(k));
  assert.deepEqual(sent.slice(2).map(x => x[2]), [{e: 'act', p: 'guide', a: 0}]);
  assert.ok(![...Object.keys(w.localStorage)].some(k => /visit|use/.test(k)) && !w.document.cookie);
  assert.deepEqual(errors, []);
  for (const u of ['https://example.test/', 'http://localhost:8787/']) {
    const b = await run(u);
    b.w.dispatchEvent(new b.w.Event('keydown'));
    await new Promise(r => setTimeout(r, 30));
    assert.equal(b.sent.length, 0, u);
  }
});

// Google Analytics: nothing before a yes, only what the About page says after it, and a no takes it all away
test('analytics: asked first, nothing from Google without a yes, and a no removes the cookies', async () => {
  const ID = 'G-TEST123456', page = (url, seed) => openPage({url, seed: w => { w.__bmwTest.ga = ID; seed?.(w); }});
  const sent = w => [...(w.dataLayer || [])].map(a => JSON.parse(JSON.stringify([...a]))), ev = (w, n) => sent(w).filter(a => a[0] === 'event' && a[1] === n).map(a => a[2]);
  const {w, $, text, until, errors} = await page('https://constraintiq.uk/?p=area&area=Leeds&utm_source=x&utm_medium=social');
  // asked, with two buttons alike, first in the tab order after the skip link, and nothing loaded
  assert.equal($('#gaBar').hidden, false); assert.equal($('#skipLink').nextElementSibling, $('#gaBar'));
  const [no, yes] = $('#gaBar').querySelectorAll('[data-ga]');
  assert.equal(no.className, yes.className); assert.equal(no.dataset.ga, '0');
  const none = () => { assert.equal($('#gaScript'), null); assert.equal(w.dataLayer, undefined); assert.equal(w.document.cookie, ''); };
  w.document.querySelector('#side [data-key="guide"]').click(); await new Promise(r => setTimeout(r, 20)); none();
  // no: kept, still nothing
  no.click(); assert.equal($('#gaBar').hidden, true); assert.equal(JSON.parse(w.localStorage.getItem('bmw_ga')).ok, false); none();
  // the answer can be changed from the menu and the About page
  $('#side [data-gaask]').click(); assert.equal($('#gaBar').hidden, false); assert.match(text($('#gaBar')), /Your answer now: no/);
  $('#gaBar [data-gainfo]').click(); assert.equal($('#pgAbout').hidden, false);
  w.document.querySelector('#side [data-key="area"]').click();
  $('#gaBar [data-ga="1"]').click();
  // Google's script is held off until it has loaded and the site sends its first page: left alone it sends the full address
  const loaded = x => x.document.querySelector('#gaScript').dispatchEvent(new x.Event('load')), off = () => w['ga-disable-' + ID];
  w.addEventListener('click', e => { if (e.target.closest('a[href^=mailto],a[target],a[download]')) e.preventDefault(); }, true); // jsdom can't follow them
  w.document.querySelector('#aboutContact a').dispatchEvent(new w.MouseEvent('click', {bubbles: true, cancelable: true}));
  await new Promise(r => setTimeout(r, 20)); assert.equal(off(), true); assert.equal(sent(w).filter(a => a[0] === 'event').length, 0, 'nothing before it has loaded');
  loaded(w); assert.equal(off(), true); await until(() => ev(w, 'page_view').length === 1); assert.equal(off(), false);
  assert.deepEqual(sent(w).filter(a => a[0] === 'event').map(a => a[1]), ['page_view', 'report_mistake'], 'what was done before the first page follows it');
  assert.equal($('#gaScript').src, 'https://www.googletagmanager.com/gtag/js?id=' + ID);
  assert.ok(w.document.querySelector('meta[http-equiv="Content-Security-Policy"]').content.includes($('#gaScript').src.split('?')[0]));
  const L = sent(w), cfg = L.find(a => a[0] === 'config');
  assert.deepEqual(L[0], ['consent', 'default', {ad_storage: 'denied', ad_user_data: 'denied', ad_personalization: 'denied', analytics_storage: 'granted'}]);
  assert.equal(cfg[1], ID); assert.equal(cfg[2].send_page_view, false); assert.equal(cfg[2].allow_google_signals, false); assert.equal(cfg[2].allow_ad_personalization_signals, false);
  const at = () => sent(w).filter(a => a[0] === 'set').pop()[1];
  assert.deepEqual(at(), {page_location: 'https://constraintiq.uk/?p=area&utm_source=x&utm_medium=social', page_title: 'Your area', page_referrer: ''}, 'the page and the campaign, not the council');
  w.document.querySelector('#side [data-key="pro"]').click(); await until(() => ev(w, 'page_view').length === 2);
  assert.equal(at().page_location, 'https://constraintiq.uk/?p=pro'); assert.equal(at().page_referrer, 'https://constraintiq.uk/?p=area');
  // what was done, by kind
  const click = e => e.dispatchEvent(new w.MouseEvent('click', {bubbles: true, cancelable: true}));
  click($('#pgPro a[href^="mailto:"]')); assert.equal(ev(w, 'ask_about_pro').length, 1);
  click($('#aboutContact a')); assert.equal(ev(w, 'report_mistake').length, 2);
  click($('#pgAbout a[href*="elexon.co.uk"]')); assert.deepEqual(ev(w, 'source_link'), [{link_domain: 'www.elexon.co.uk'}]);
  const a = w.document.createElement('a'); a.href = 'blob:x'; a.download = 'your-area-Leeds.csv'; w.document.body.append(a); click(a);
  assert.deepEqual(ev(w, 'file_download'), [{file_extension: 'csv', product: 'pro'}]);
  assert.doesNotMatch(JSON.stringify(sent(w)), /Leeds/, 'never the council');
  // changing to no: stopped at once, cookies gone, nothing more sent
  w.document.cookie = '_ga=GA1.1.1.1; path=/; domain=.constraintiq.uk'; w.document.cookie = '_ga_TEST123456=x; path=/'; w.document.cookie = 'other=1; path=/';
  $('#abGa [data-gaask]').click(); $('#gaBar [data-ga="0"]').click();
  assert.equal(w.document.cookie, 'other=1'); assert.equal(w['ga-disable-' + ID], true); assert.match(text($('#gaNow')), /Your answer is no/);
  const n = sent(w).length; w.document.querySelector('#side [data-key="guide"]').click(); click($('#aboutContact a')); await new Promise(r => setTimeout(r, 20));
  assert.equal(sent(w).length, n);
  assert.deepEqual(errors, []);
  // a yes is remembered for six months, then asked again and its cookies removed
  const days = d => new Date(Date.now() - d * 864e5).toISOString(), keep = (ok, d) => x => { x.localStorage.setItem('bmw_ga', JSON.stringify({ok, at: days(d)})); x.document.cookie = '_ga=1; path=/'; };
  const b = await page('https://constraintiq.uk/', keep(true, 100)); loaded(b.w); await b.until(() => ev(b.w, 'page_view').length === 1); assert.equal(b.$('#gaBar'), null);
  const c = await page('https://constraintiq.uk/', keep(true, 200)); assert.equal(c.$('#gaScript'), null); assert.equal(c.$('#gaBar').hidden, false); assert.equal(c.w.document.cookie, '');
  // no other copy asks
  for (const u of ['http://localhost:8787/', 'https://balancing-mech.neyroudhuw.workers.dev/']) { const o = await page(u, keep(true, 1)); assert.equal(o.$('#gaBar'), null, u); assert.equal(o.$('#gaScript'), null, u); assert.equal(o.$('#side [data-gaask]').hidden, true); }
});

test('battery skip rates: MWh skipped over MWh in merit, by battery and month, from NESO', async () => {
  BR_CF = {offer: {'T_COALB-1': 2e4}, bid: {'T_COALB-1': -5e3}};
  for (const n of [1, 2]) REF.push({elexonBmUnit: `T_COALB-${n}`, nationalGridBmUnit: `COALB-${n}`, bmUnitName: 'Coalburn battery', fuelType: null, leadPartyName: 'Alcemi Storage Developments 4', transmissionLossFactor: 0.98, gspGroupId: '_N', interconnectorId: null, bmUnitType: 'T'});
  REF.push({elexonBmUnit: 'T_COALB-9', nationalGridBmUnit: 'COALB-9', bmUnitName: 'Coalburn gas', fuelType: 'CCGT', leadPartyName: 'Gas Co', transmissionLossFactor: 0.98, gspGroupId: '_N', interconnectorId: null, bmUnitType: 'T'});
  try {
    const {$, w, T, text, until, counts, errors} = await openPage({battrev: true, skips: true});
    T.showPage('battrev'); await T.loadBr('2026-12-01', '2026-12-02'); await until(() => $('#brSkipT tbody tr'));
    const X = T.SK.X, c = X.list[0];
    assert.equal(X.list.length, 1); assert.equal(c.key, 'COALB');
    assert.deepEqual([c.us, c.um, c.ds, c.dm], [400, 800, 50, 200], 'the battery units alone, added up');
    assert.equal(c.up, .5, 'MWh over MWh'); assert.equal(c.dn, .25);
    assert.deepEqual([...X.out.map(o => o.unit)].sort(), ['AG-XYZ01', 'COALB-9'], 'another plant under the same station code is not the battery');
    assert.deepEqual([...X.days], ['2026-12-01']); assert.deepEqual([...X.missing], ['2026-12-02']);
    assert.equal(counts.skips.length, 3); assert.ok(counts.skips.every(u => /"stage"=5|FROM "sk5"/.test(u)), 'stage 5 only');
    const s = text($('#brSkip'));
    assert.match(s, /Batteries skipped, turning up70%700 of 1,000 MWh.*Gas skipped, turning up25%25 of 100 MWh/);
    assert.match(s, /In November 2026 batteries' rates were 60% turning up and 50% turning down\. A year earlier they were 40% and 30%/);
    assert.match(s, /1 of 2 days: NESO has no figures for the rest/); assert.match(s, /ESTIMATED/); assert.match(s, /how much charge a battery had left/);
    assert.match(s, /A further 300 MWh was skipped at 2 battery units not in the list/); assert.doesNotMatch(s, /NaN|undefined|Infinity/);
    const d = $('[data-sksel=dir]'); d.value = 'Bid'; d.dispatchEvent(new w.Event('change', {bubbles: true}));
    assert.equal($('#cSk').dataset.iclabel, 'Share skipped when turning down, by month');
    // side by side, the asset profile and the data product
    $('#brRes [data-brcmp=COALB]').click(); assert.match(text($('#brCmp')), /Skipped when cheap enough, turning up50%/);
    T.openAsset('COALB'); assert.match(text($('#asset')), /Skipped by NESO when cheap enough50% turning up, 25% turning down/); T.closeAsset();
    const p = T.PRODUCTS.find(x => x.id === 'skips');
    assert.equal(p.summary.rows()[0].up_skipped_pct, 50); assert.equal(p.detail.rows().length, 12);
    T.openProduct('skips'); assert.match(text($('#prodBody')), /1 Dec 2026/); assert.doesNotMatch(text($('#prodBody')), /NaN|undefined/);
    // a period from before NESO's figures begin
    const old = await T.skFetch('2024-12-01', '2024-12-02'); assert.equal(old.days.length, 0); assert.equal(old.missing.length, 2);
    assert.deepEqual(errors, []);
    // the daily job's copy gives the same figures; one for other dates is not used
    const plain = o => JSON.parse(JSON.stringify(o)), f = plain({v: 1, made: '2026-12-03T12:40Z', ...await T.skFetch('2026-12-01', '2026-12-02')});
    for (const [saved, asked] of [[f, false], [{...f, a: '2026-11-30'}, true]]) {
      const q = await openPage({battrev: true, skips: true, saved: true, open: u => /\/data\/skips\.json$/.test(u) ? saved : /\/data\/(owners|batteries)\.json$/.test(u) ? {v: 0} : undefined});
      q.T.showPage('battrev'); await q.T.loadBr('2026-12-01', '2026-12-02'); await q.until(() => q.T.SK.X);
      assert.equal(!!q.counts.skips, asked); assert.deepEqual(plain(q.T.SK.X.list), plain(X.list));
    }
    // a failure says so and offers another go; the rest of the page stands
    const z = await openPage({battrev: true, skips: 'fail'});
    z.T.showPage('battrev'); await z.T.loadBr('2026-12-01', '2026-12-02'); await z.until(() => z.$('[data-skretry]'));
    assert.match(z.text(z.$('#brSkip')), /NESO's skip rates did not load: .+ Try again/); assert.ok(z.$('#brTbl tbody tr'));
  } finally { BR_CF = null; REF.splice(-3); }
});

test('saved results: Battery revenue and League tables open on the daily job\'s figures, the same as a fresh add-up', async () => {
  const S = await import('../scripts/snapshot-daily.mjs'), days = ['2026-12-01', '2026-12-02'];
  // a gas unit sharing Coalburn's station code must not count as the battery's, saved or fresh
  BR_CF = {offer: {'T_COALB-1': 2e4, 'T_COALB-9': 1e6}, bid: {'T_COALB-1': -5e3}};
  REF.push({elexonBmUnit: 'T_COALB-9', nationalGridBmUnit: 'COALB-9', bmUnitName: 'Coalburn gas', fuelType: 'CCGT', leadPartyName: 'Gas Co', transmissionLossFactor: 0.98, gspGroupId: '_N', interconnectorId: null, bmUnitType: 'T'});
  try {
  // what the daily job would save, from the page's own functions
  const a = await openPage({battrev: true}), saved = [];
  for (const D of days) saved.push(JSON.parse(JSON.stringify(await a.T.battSave(D))));
  await a.T.loadBr(...days);
  const fresh = a.T.BR.X, B = S.batteriesFile(saved, '2026-12-03T07:45Z');
  assert.equal(B.a, '2026-11-03'); assert.equal(B.b, '2026-12-02'); assert.equal(B.missing.length, 28);
  const light = D => ({D, off: 1000, bid: -100, trd: D === days[0] ? 50 : null, st: [{k: 'SEAB', l: 'Seabank Power Limited', off: 900, bid: -150}, {k: 'MOWWO', l: 'Moray', off: 100, bid: 50}]});
  const O = S.ownersFile(days.map(light), '2026-12-03T07:45Z');
  assert.equal(O.a, '2026-10-01'); assert.equal(O.b, '2026-12-02'); assert.equal(O.missing.length, 61); assert.equal(O.trdMiss, 1); assert.equal(O.trd, 50);
  assert.deepEqual(O.st, [['SEAB', 0, 1800, -300, 0], ['MOWWO', 1, 200, 100, 100]]);
  assert.equal(S.ownersFile([]), null); assert.equal(S.batteriesFile([]), null);

  const files = {'/data/batteries.json': B, '/data/owners.json': O};
  const p = await openPage({saved: true, battrev: true, open: u => Object.entries(files).find(([k]) => u.endsWith(k))?.[1]}), {$, T, w, until, errors} = p;
  $('#oFrom').value = '2026-10-01';
  const before = p.counts.cashflows;
  T.showPage('battrev'); await until(() => T.BR.X);
  await until(() => $('#brTbl tbody tr'));
  for (const k of ['total', 'bm', 'anc', 'ws']) assert.ok(Math.abs(T.BR.X.T[k] - fresh.T[k]) < 1, `${k}: ${T.BR.X.T[k]} against ${fresh.T[k]}`);
  assert.equal(T.BR.X.list.length, fresh.list.length);
  assert.match(p.text($('#brStatus')), /3 Nov 2026 to .*2 Dec 2026: 2 days \(saved 3 Dec, 07:45\)\. No complete figures for 28 days/);
  assert.equal($('#brTo').value, '2026-12-02');
  $('#side a[data-view=owners]').click(); await until(() => T.getOWN());
  const own = T.getOWN();
  assert.equal(own.off, 2000); assert.equal(own.days, 2); assert.equal(own.stations.find(x => x.key === 'MOWWO').down, 100);
  assert.ok(own.list.some(o => o.mapped)); assert.equal($('#ownCsv').disabled, false);
  assert.match(p.text($('#ownStatus')), /2 days \(saved 3 Dec, 07:45\).*NESO trades are missing for 1 day\./);
  assert.equal(p.counts.cashflows, before, 'nothing fetched from Elexon');
  // the dates fold away on a phone and open on a tap
  const b = $('#ownSec [data-per]'); assert.ok(b.closest('.savedper')); b.click();
  assert.equal(b.getAttribute('aria-expanded'), 'true'); assert.ok(b.closest('.peropen'));
  // a full add-up still works afterwards
  $('#oFrom').value = days[0]; $('#oTo').value = days[1]; $('#ownForm').dispatchEvent(new w.Event('submit', {cancelable: true}));
  await until(() => !$('#ownGo').disabled && T.getOWN().a === days[0]);
  assert.deepEqual(errors, []);

  assert.ok(fresh.T.off < 5e5, 'the gas unit is left out');
  // no saved file: the pages stay as they were, ready for a click
  const q = await openPage({saved: true, battrev: true, open: u => /\/data\/(owners|batteries)\.json$/.test(u) ? {v: 0} : undefined});
  q.T.showPage('battrev'); await q.until(() => /Choose a period/.test(q.$('#brRes').textContent));
  q.$('#side a[data-view=owners]').click(); await q.until(() => /Pick a period/.test(q.$('#ownStatus').textContent));
  assert.equal(q.T.BR.X, null); assert.equal(q.T.getOWN(), null); assert.deepEqual(q.errors, []);
  } finally { BR_CF = null; REF.pop(); }
});

test('shorter pages: tables open on their first rows, long parts are folded, and every page ends with one way on', async () => {
  const {w, $, T} = await openPage({url: 'https://example.test/?p=overview'});
  const D = w.document, keys = [...D.querySelectorAll('#side a[data-key]')].map(a => a.dataset.key).filter(k => k !== 'admin');
  // the Next link: on every page but Admin, one link, to a page in the menu that isn't this one
  for (const k of keys) {
    D.querySelector(`#side a[data-key="${k}"]`).click();
    const L = D.querySelectorAll('#nextPg a'); assert.equal(L.length, 1, k);
    assert.ok(!$('#nextPg').hidden && keys.includes(L[0].dataset.next) && L[0].dataset.next !== k, k);
    assert.equal(L[0].getAttribute('href'), '?p=' + L[0].dataset.next);
  }
  D.querySelector('#side a[data-key="siting"]').click();
  D.querySelector('#nextPg a').dispatchEvent(new w.MouseEvent('click', {bubbles: true, cancelable: true}));
  assert.equal(new URL(w.location.href).searchParams.get('p'), 'batteries');
  D.querySelector('#side a[data-key="admin"]')?.click(); assert.ok($('#nextPg').hidden, 'none on Admin');
  // a table's later rows are in the page but hidden until asked for, and a redraw keeps the choice
  const X = {label: 'S', fuel: 'Wind', g: '_N', up: 1, down: 1, near: {o: 0, c: 0, a: 0, p: 0}}, L = Array.from({length: 9}, (_, i) => ({...X, key: 'K' + i}));
  const box = D.createElement('div'); D.body.append(box);
  const draw = () => { box.innerHTML = T.sitCandTable(L, 'down', 'tst') + T.moreBtn('tst', 5, 9, 'stations'); }, shown = () => [...box.querySelectorAll('tbody tr')].filter(r => !r.hidden).length;
  draw(); const b = () => box.querySelector('[data-more]');
  assert.equal(shown(), 5); assert.equal(b().textContent, 'Show all 9 stations'); assert.equal(b().getAttribute('aria-expanded'), 'false');
  assert.equal(T.tableRows(box.querySelector('table')).body.length, 9, 'a copied image has every row');
  b().click(); assert.equal(shown(), 9); assert.equal(b().textContent, 'Show fewer'); draw(); assert.equal(shown(), 9);
  b().click(); assert.equal(shown(), 5); assert.equal(T.moreBtn('tst', 5, 5, 'stations'), '');
  assert.ok(!T.sitCandTable(L, 'down').includes('hidden'), 'the brief has them all'); box.remove();
  // Where to build: the full assessment is folded, and the contents row leads to parts that exist
  D.querySelector('#side a[data-key="siting"]').click();
  assert.equal($('[data-fold=asm]').open, false); assert.ok($('[data-fold=asm] #asmH'));
  const J = [...D.querySelectorAll('#pgSiting [data-sitjump]')]; assert.equal(J.length, 10);
  for (const j of J) { assert.ok(D.getElementById(j.dataset.sitjump), j.dataset.sitjump); j.click(); assert.equal(D.activeElement.id, j.dataset.sitjump); }
});

test('home: the page as sent, before any script, is Home: its headline, its routes and no day controls', async () => {
  const body = html.slice(html.indexOf('<body')), home = body.indexOf('<main id="pgHome">'), data = body.indexOf('<div id="pgData"');
  assert.match(body, /^<body class="nodate">/);
  assert.ok(home > 0 && home < data, 'Home comes first');
  assert.match(body.slice(data, data + 90), / hidden>/, 'and the Command Centre is hidden');
  const own = body.slice(home, body.indexOf('</main>', home));
  assert.match(own, /<h1>See where Britain's grid runs out of room\.<\/h1>/); assert.match(own, /What grid constraints cost, where they happen and who gets paid\./);
  for (const k of ['siting', 'evidence', 'overview', 'area']) assert.ok(own.includes(`href="?p=${k}"`), k);
  // a link to another page does not show Home first
  const head = html.match(/<script>(try\{const t=[\s\S]*?)<\/script>/)[1];
  const deep = search => { const c = new Set(); new Function('localStorage', 'location', 'document', head)({getItem: () => null}, {search}, {documentElement: {dataset: {}, classList: {add: x => c.add(x)}}, addEventListener() {}}); return c.has('deep'); };
  assert.deepEqual(['', '?p=home', '?utm_source=x', '?p=siting', '?date=2026-12-01', '?tab=cost'].map(deep), [false, false, false, true, true, true]);
  const {w, T, $} = await openPage({url: 'https://example.test/?p=siting'});
  assert.equal(T.PAGE(), 'siting'); assert.ok(!w.document.documentElement.classList.contains('deep')); assert.equal($('#pgHome').hidden, true);
});

test("home: the Worker sends the latest day's card with the page, and it stands until the day itself has loaded", async () => {
  const {withPage} = await import('../worker/plain.mjs');
  // what a reader that runs no script gets: no day controls and no loading words, with or without the card
  const words = h => { const d = new JSDOM(h).window.document; for (const x of d.querySelectorAll('script,style,template')) x.remove(); return d.body.textContent.replace(/\s+/g, ' '); };
  assert.doesNotMatch(words(html), /Load day|Settlement date|Flag at/); assert.equal((words(html).match(/Loading/g) || []).length, 1, 'only the card, when there is none to send');
  const p = await openPage({url: 'https://example.test/'}), D = p.T.MODEL().D, card = p.T.homeDay(p.T.MODEL());
  assert.equal(p.$('#homeBody .hmday').innerHTML, (() => { const e = p.w.document.createElement('div'); e.innerHTML = card; return e.innerHTML; })(), 'the page and the daily job draw the same card');
  const sent = (day, more = {}) => openPage({url: 'https://example.test/', html: withPage(html, {day}), ...more});
  const mark = {D, html: '<p>The card for $1 the day</p>'};
  assert.doesNotMatch(words(withPage(html, {day: mark})), /Loading/); assert.match(words(withPage(html, {day: mark})), /film ?The card for \$1 the day/);
  // the day does not load: the reason takes its place, and trying again shows the card, not a loading message
  let down = true;
  const q = await sent(mark, {status: () => down ? 503 : 200});
  assert.match(q.text(q.$('#homeBody .hmday')), /did not load/); assert.ok(!q.w.document.documentElement.classList.contains('dayold'));
  down = false; q.$('#homeBody [data-hmact=retry]').click();
  assert.equal(q.text(q.$('#homeBody .hmday')), 'The card for $1 the day'); assert.ok(!q.$('#homeBody .hmwait'));
  await q.until(() => q.T.MODEL()); assert.match(q.text(q.$('#homeBody .hmday')), /to balance the grid/);
  // a kept copy of the page with an earlier day's card waits for the day instead
  down = true;
  const o = await sent({...mark, D: '2026-10-02'}, {status: () => down ? 503 : 200});
  assert.ok(o.w.document.documentElement.classList.contains('dayold'));
  down = false; o.$('#homeBody [data-hmact=retry]').click(); assert.match(o.text(o.$('#homeBody .hmday')), /Loading the latest day/);
});

test('home: the opening flight says in words what it draws, from the loaded day or the saved winter, and survives a redraw', async () => {
  const p = await openPage({url: 'https://example.test/'}), {$, T, w, text, errors} = p, D = w.document;
  // nothing saved: the views come from the loaded day, and nothing is fetched for them
  const S = [...D.querySelectorAll('#hmStage .hmslide')], M = T.MODEL();
  assert.ok(S.length >= 5); assert.equal(S.filter(s => s.classList.contains('on')).length, 1); assert.ok(S[0].classList.contains('on'));
  assert.match(text($('#hmStage [data-k=cost]')), new RegExp(T.fmtM(T.finDay(M).bmt).replace(/[.£]/g, '\\$&')));
  assert.match(text($('#hmStage [data-k=up]')), /Not all of it is about constraints/); assert.match(text($('#hmStage [data-k=q]')), /^What is waiting to connect\?300 GW/);
  // a button a view, each named; pressing one shows it and the play goes on; only the pause button stops it
  const nav = [...D.querySelectorAll('.hmnav .st')]; assert.equal(nav.length, S.length); assert.match(nav.at(-1).getAttribute('aria-label'), /What is waiting to connect/);
  assert.equal($('.hmnav [data-fly=play]').getAttribute('aria-label'), 'Pause');
  nav.at(-1).click(); assert.ok(S.at(-1).classList.contains('on')); assert.equal($('.hmnav [data-fly=play]').getAttribute('aria-label'), 'Pause'); assert.equal($('.hmslides').getAttribute('aria-live'), 'off');
  T.renderHome(); assert.ok(S.at(-1).isConnected && S.at(-1).classList.contains('on'), 'a redraw leaves the view where it was');
  $('.hmnav [data-fly=play]').click(); assert.equal($('.hmnav [data-fly=play]').getAttribute('aria-label'), 'Play'); assert.equal($('.hmslides').getAttribute('aria-live'), 'polite');
  nav.at(-1).dispatchEvent(new w.KeyboardEvent('keydown', {key: 'ArrowRight', bubbles: true})); assert.ok(S[0].classList.contains('on'), 'the last leads to the first');
  assert.equal($('.hmnav [data-fly=play]').getAttribute('aria-label'), 'Play', 'choosing a view leaves it paused'); $('.hmnav [data-fly=play]').click();
  // the camera's way round: closed, never doubling back, and with no jump or stop-start in it
  const V = T.flyModel(T.FLY.X).V, path = T.flyPath(Object.values(V)), L = Object.keys(V).length * 8, at = [...Array(L * 20 + 2)].map((_, i) => path(i / 20));
  for (const k of ['x', 'z', 'd']) assert.ok(Math.abs(path(0)[k] - path(L - 1e-6)[k]) < .01, k);
  const y = at.slice(0, L * 20).map(p => p.y); assert.ok(y.every((v, i) => !i || v >= y[i - 1] - 1e-9), 'it only turns one way'); assert.ok(Math.abs(path(L - 1e-6).y - path(0).y - 2 * Math.PI) < .01, 'one whole turn');
  const sp = at.slice(1, -1).map((p, i) => [p.x - at[i].x, p.z - at[i].z, p.d - at[i].d]); assert.ok(sp.slice(1, -1).every((s, i) => s.every((v, j) => Math.abs(v - sp[i][j]) < 3)), 'its speed changes gradually');
  // the same figures as plain charts below
  assert.match(text($('#hmCharts')), /What does it cost\?.*Who gets paid\?.*What is waiting to connect\?/);
  assert.deepEqual(errors, []);
  // the saved winter: totals are the saved files' own sums, and the Worker's copy is used as it came
  const day = {D: '2026-12-01', made: ''}, o = {v: 1, a: '2026-10-01', b: '2026-10-02', off: 30e6, bid: -2e6, trd: 1e6, missing: [], byDay: {'2026-10-02': [20e6, -1e6, null], '2026-10-01': [10e6, -1e6, 1e6]}, leads: ['X'], st: [['SEAB', 0, 30e6, -2e6, 0]]};
  const f = {regs: ['_P', '_N', '_A'], days: [{dn: [1e6, 2e6, 5e5], up: [1e5, 0, 7e6]}, {dn: [1e6, 0, 0], up: [0, 0, 3e6]}]}, X = T.homeSaved(o, f, null);
  assert.equal(X.sum, 29e6); assert.equal(X.dn, 4e6); assert.equal(X.up, 10e6); assert.equal(X.per, '1 Oct to 2 Oct 2026');
  assert.deepEqual([...X.tot.map(t => t[1])], [10e6, 19e6]); assert.equal(X.bat, null);
  const {withPage} = await import('../worker/plain.mjs'), q = await openPage({url: 'https://example.test/', html: withPage(html, {day: {...day, html: '<p>card</p>', slides: T.homeSlides(X)}})});
  assert.match(q.text(q.$('#hmStage [data-k=dn]')), /£4\.00m.*in Scotland this winter so far/); assert.equal(q.$('#hmStage [data-k=bat]'), null);
  assert.deepEqual(q.errors, []);
});

test("day controls: a link to a page that uses the day has them before the page's main script, so nothing below moves", () => {
  // the page as far as its header, which is what a browser first draws
  const early = q => { const d = new JSDOM(html.slice(0, html.indexOf('<main id="pgHome">')), {url: 'https://example.test/' + q, runScripts: 'dangerously'}).window.document; return d.querySelectorAll('header #form').length + (d.getElementById('dayTpl') ? 0 : 10); };
  for (const q of ['?p=overview', '?p=siting', '?p=day', '?date=2026-10-01']) assert.equal(early(q), 11, q);
  for (const q of ['', '?p=home', '?p=owners', '?p=pro']) assert.equal(early(q), 0, q);
});

test('home: a day that does not load says why, with a way to try again', async () => {
  let down = true;
  const {$, T, text, until} = await openPage({url: 'https://example.test/', status: () => down ? 503 : 200});
  assert.equal(T.PAGE(), 'home'); assert.equal(T.MODEL(), null);
  assert.match(text($('#homeBody .hmday')), /\d{4} did not load: .+Try again$/); assert.match(text($('#hmBrief')), /which did not load/);
  down = false; $('#homeBody [data-hmact=retry]').click();
  assert.match(text($('#homeBody .hmday')), /Loading the latest day/);
  await until(() => T.MODEL()); assert.match(text($('#homeBody .hmday')), /to balance the grid/); assert.doesNotMatch(text($('#homeBody .hmday')), /did not load: /);
});

test('winter by default: What needs fixing and Where to build open on the saved winter, with one day as a choice that links keep', async () => {
  const S = await import('../scripts/snapshot-daily.mjs');
  const light = D => ({D, off: 3e6, bid: 2e6, trd: 0, st: [{k: 'SEAB', l: 'Seabank Power Limited', off: 3e6, bid: 0}, {k: 'MOWEO', l: 'Moray', off: 0, bid: 2e6}]});
  const O = S.ownersFile(['2026-12-01', '2026-12-02', '2026-12-03'].map(light), '2026-12-04T07:45Z'), open = u => u.endsWith('/data/owners.json') ? O : undefined;
  const p = await openPage({url: 'https://constraintiq.uk/', saved: true, open}), {$, w, T, text, until, errors} = p;
  $('#oFrom').value = '2026-10-01'; $('#side a[data-key=siting]').click();
  assert.match(text($('#sitBody')), /Getting this winter so far/, 'the day is not drawn first and swapped');
  await until(() => T.getOWN());
  await until(() => T.MODEL() && $('#sitBody [data-perv]'));
  const tog = () => [...w.document.querySelectorAll('main:not([hidden]) [data-perv]')].map(b => [text(b), b.getAttribute('aria-pressed')]);
  assert.match(tog()[0][0], /^Winter 2026\/27 to date: 1 Oct to 3 Dec$/); assert.equal(tog()[0][1], 'true'); assert.match(tog()[1][0], /^One day: /);
  // the headline figures give their dates and what they are
  assert.match(text($('#sitBody')), /Figures for Thu, 1 Oct 2026 to Thu, 3 Dec 2026: 3 days \(61 more days have no complete figures\)/);
  assert.match(text($('#sitBody .keys')), /Paid to turn down, Great Britain INDICATIVE£6\.00mTotal over 3 days, £2\.00m a day on average\. 100% in Scotland/);
  assert.match(text($('#sitBody')), /turn-down money per MW built or being built, added up over the 3 days/);
  // What needs fixing takes the same period; its one-day findings say so
  $('#side a[data-key=evidence]').click();
  await until(() => $('#ev2 .big'));
  assert.match(text($('#ev2')), /1 Oct 2026 to .*3 Dec 2026 · total paid over 3 days \(61 more days have no complete figures\), indicative settlement ?What was observedFrom .*, NESO paid £6\.00m to stations in Scotland to turn down, and £\d[^ ]* to stations in England and Wales to turn up\. On the latest day loaded/);
  assert.match(text($('#ev6')), /100% of it to stations in Scotland/);
  assert.match(text($('#ev2 .evp-often')), /Left out\. The daily record did not load/, 'no record: the part says so');
  // one day, on both pages, and in the link
  $('#evBody [data-perv=day]').click();
  assert.equal(new URL(w.location.href).searchParams.get('basis'), 'day');
  assert.match(text($('#ev2')), /total paid on one day/); assert.match(text($('#ev6')), /One day is not a trend/);
  $('#side a[data-key=siting]').click();
  assert.match(text($('#sitBody')), /Figures for one day/); assert.match(text($('#sitBody .keys')), /Total for the day/); assert.equal(tog()[1][1], 'true');
  assert.equal(T.sitSource().kind, 'day');
  $('#side a[data-key=area]').click(); assert.equal(T.sitSource().kind, 'period', 'the choice is these two pages\' own');
  $('#side a[data-key=siting]').click(); $('#sitBody [data-perv=period]').click();
  assert.equal(new URL(w.location.href).searchParams.get('basis'), null); assert.equal(T.sitSource().kind, 'period');
  assert.deepEqual(errors, []);
  // a link to the one day opens on it
  const q = await openPage({url: 'https://constraintiq.uk/?p=home&basis=day', saved: true, open});
  q.$('#oFrom').value = '2026-10-01'; q.$('#side a[data-key=evidence]').click();
  await q.until(() => q.T.getOWN() && q.T.MODEL() && q.$('#evBody [data-perv]'));
  assert.equal(q.$('#evBody [data-perv=day]').getAttribute('aria-pressed'), 'true');
  // no saved winter: the day, as before
  const n = await openPage({url: 'https://constraintiq.uk/?p=siting', saved: true, open: u => /owners\.json$/.test(u) ? {v: 0} : undefined});
  await n.until(() => /Figures for one day/.test(n.$('#sitBody').textContent)); assert.equal(n.$('#sitBody [data-perv]'), null);
});

// 1 October to 20 December: a day missing, a day with no stack, quiet days, days over the price rule
const fndDays = () => {
  const out = [], st = (k, n, r, f, off, bid, x = {}) => ({k, n, r, f, l: '', o: '', off, bid, ov: off / 100, oc: off, bv: 0, ...x});
  for (let i = 0; i < 81; i++) {
    const D = new Date(Date.UTC(2026, 9, 1 + i)).toISOString().slice(0, 10); if (D === '2026-11-10') continue;
    const hot = i % 27 === 5, quiet = i % 9 === 4, nov = D >= '2026-11-21';
    out.push({D, off: 5e6, bid: 3e5, mid: 100, gasMWh: 9000, batMWh: nov ? 1000 : 500, gasGbp: 9e5, batGbp: 5e4, fail: D === '2026-11-12' ? ['stack'] : [],
      st: [st('MOWEO', 'Moray East', '_P', 'Wind', 0, quiet ? 5e4 : nov ? 2e5 : 4e5), st('SEAB', 'Seabank', '_L', 'Gas (CCGT)', 5e6, 0, hot ? {ov: 1e4, oc: 6e6} : {}), st('LEAF', 'Leaf', '_J', 'Wind', 0, 6e4)]});
  }
  return out;
};
// made-up days for the intertrip section: wind and turn-down carry over from day to day, units are armed more often when it
// is windy, and turn-down on those days is `more` times what the weather alone would give (0: no real difference)
function watchDays(seed, more = 0, n = 700) {
  const r = () => { seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
  const nrm = () => Math.sqrt(-2 * Math.log(r() || 1e-9)) * Math.cos(2 * Math.PI * r()), out = []; let z = 0, q = 0;
  for (let i = 0; i < n; i++) {
    z = .7 * z + .71 * nrm(); q = .5 * q + .87 * nrm();
    const D = new Date(Date.UTC(2023, 0, 1 + i)).toISOString().slice(0, 10), w = Math.max(500, 9000 + 4500 * z), d = 28000 + 4000 * Math.cos(i / 58) + 1500 * nrm();
    const armed = r() < .02 + .25 * Math.max(0, Math.min(1, (w - 8000) / 9000)), v = Math.max(0, (w - 6000) * 4 + 9000 * q) * (armed ? 1 + more : 1);
    out.push({D, min: armed ? 600 : 0, cost: armed ? 10000 : 0, units: armed ? 3 : 0, down: Math.round(v * 30), mwh: Math.round(v), w: Math.round(w), d: Math.round(d), t: i % 5 ? Math.round(r() * 6) : null});
  }
  return out;
}
test("intertrip service: similar days are paired once each, a made-up record with no real difference reports none, and too few days aren't compared", async () => {
  const file = days => ({v: 1, made: 'x', from: days[0].D, to: days.at(-1).D, src: '', cols: [], years: [[2022, 3, 5000], [2023, 200, 2500000]], days: days.map(x => [x.D, x.min, x.cost, x.units, x.down, x.mwh, x.w, x.d, x.t])});
  let now = file(watchDays(7)); const opts = {url: 'https://constraintiq.uk/?p=evidence', watch: true, open: u => u.endsWith('/intertrip.json') ? now : undefined};
  let p = await openPage(opts);
  try {
    const {$, T, text, until, errors, blobText} = p, D = (D, min, w, d = 30000, o = {}) => ({D, min, cost: 0, units: 0, down: 0, mwh: 0, w, d, t: null, ...o});
    // the pairs: closest first, each day used once, nothing outside the limits, a day with a gap or a short arming left out
    const m = T.watchPairs([D('2026-01-10', 600, 10000), D('2026-01-11', 600, 10100), D('2026-01-12', 0, 10090), D('2026-01-13', 0, 11000), D('2026-01-14', 0, 10000, 32500), D('2026-05-01', 0, 10000),
      D('2026-01-15', 30, 10000), D('2026-01-16', 600, 20000), D('2026-01-17', 0, 10010, 30000, {mwh: null})]);
    assert.deepEqual(JSON.parse(JSON.stringify(m.P.map(x => x.map(y => y.D)))), [['2026-01-10', '2026-01-13'], ['2026-01-11', '2026-01-12']]);
    assert.deepEqual([m.armed, m.usable, m.short], [3, 3, 1]);
    // no real difference: none is reported on 40 made-up records but for the one in twenty a 95% range allows; a real one is
    const say = (seed, more) => T.watchDiff(T.watchPairs(watchDays(seed, more)).P, x => x.mwh).clear, seeds = Array.from({length: 40}, (_, i) => i + 1);
    assert.ok(seeds.filter(s => say(s, 0)).length <= 4); assert.ok(seeds.slice(0, 10).every(s => say(s, .5) === 1)); assert.ok(seeds.slice(0, 10).every(s => say(s, -.5) === -1));
    assert.equal(say(7, 0), 0);
    // the page says the same, with the days, their wind and demand, the average and the spread
    await until(() => $('#wchTab')); const t = text($('#evWatch')), n = T.watchPairs(T.WCH.X.days).P.length;
    assert.match(t, /Wind turned down in Scotland: no clear difference\./); assert.match(t, /Paid to turn down in Scotland: no clear difference\./);
    assert.match(text($('#wchTab')), new RegExp(`Days${n}${n}Wind forecast the day before[\\d.]+ GW \\([\\d.]+ to [\\d.]+ GW\\)`)); assert.match(text($('#wchTab')), /Demand[\d.]+ GW.*Average.*Middle day.*Middle half of the days.*Half-hours NESO forecast the boundary/);
    assert.match(t, /This doesn't show what the service did: NESO chooses the days/); assert.match(t, /What the data can't show.*Whether the service caused any difference\./); assert.match(t, /Matched on the boundary as well|too few to compare/);
    assert.match(t, /203 times a unit was armed .* at a cost of £2\.5\dm/); assert.match(text($('#evBody')), /Flagged recordsIntertrip service/);
    assert.doesNotMatch(t, /NaN|undefined|Infinity|because of the service|thanks to/);
    // the chart has a dot for every day of every pair, and the CSV every pair
    const c = $('#cWatch'); sized(c); T.MDRAW.cWatch(); assert.equal(c.querySelectorAll('.sdot').length, 2 * n); assert.equal(c.querySelectorAll('.sdot[data-c=b]').length, n);
    $('[data-wch=csv]').click(); const f = await blobText(); assert.equal(f.split('\r\n').filter(l => /^\d+,/.test(l)).length, 2 * n); assert.match(f, /^pair,group,date,minutes_armed/); assert.match(f, /# Limit: this can't show/); assert.match(f, /NESO/);
    assert.deepEqual(errors, []);
  } finally { p.w.close(); }
  // a real difference in the record is said, still without a cause; too few pairs, a record still being filled in and a missing file show no comparison
  const part = file(watchDays(7)); part.days = part.days.map((d, i) => i < 600 ? d : [...d.slice(0, 4), null, null, null, null, d[8]]);
  for (const [f, re] of [[file(watchDays(7, .5)), /Wind turned down in Scotland: more on the days with units armed\./], [file(watchDays(7, 0, 90)), /No comparison is shown: only \d+ of the \d+ days have a similar day/], [part, /No comparison is shown: 100 of the 700 days have a figure missing/], [{v: 0}, /The days with units armed did not load: /]]) {
    now = f; p = await openPage(opts);
    try { await p.until(() => p.T.WCH.X || p.T.WCH.err); await p.until(() => re.test(p.text(p.$('#evWatch')))); assert.equal(!!p.$('#wchTab'), /more on/.test(re.source)); assert.deepEqual(p.errors, []); } finally { p.w.close(); }
  }
});

test('findings: six parts from the daily record, and a report, a CSV and a link that agree with the page', async () => {
  const S = await import('../scripts/snapshot-daily.mjs'), days = fndDays(), F = S.findingsFile(days, '2026-12-21T07:45Z');
  const O = S.ownersFile(days.map(d => ({...d, trd: 0})), '2026-12-21T07:45Z');
  const open = u => u.endsWith('/data/findings.json') ? F : u.endsWith('/data/owners.json') ? O : undefined;
  const p = await openPage({url: 'https://constraintiq.uk/?p=evidence', saved: true, costs: true, open}), {$, w, T, text, until, errors, blobText} = p, all = q => [...w.document.querySelectorAll(q)];
  $('#oFrom').value = '2026-10-01';
  await until(() => $('#ev1 .big') && $('#ev3') && $('#ev2 .evp-often'));
  assert.deepEqual(all('#evBody .evf').map(c => c.id), ['ev1', 'ev2', 'ev3', 'ev4', 'ev5', 'ev6']);
  for (const c of all('#evBody .evf')) assert.deepEqual(evHeads(c), EV_SIX, c.id);
  // each part gives its dates, or a reason where it has none
  for (const h of all('#evBody .evp')) if (!h.classList.contains('evp-look')) assert.ok(/\d{4}/.test(text(h.querySelector('.evd'))) || /Left out\. \S/.test(text(h)), text(h).slice(0, 80));
  // the page counts days as the daily job does, and never counts the missing day
  for (const k of Object.keys(F.sums)) assert.deepEqual({...T.fndSums(F.days, k, F.a, F.b)}, F.sums[k], k);
  assert.equal(F.sums.ns.known, 80); assert.ok(F.missing.includes('2026-11-10'));
  assert.match(text($('#ev2 .evp-often')), new RegExp(`It held on ${F.sums.ns.held} of 80 days, at most ${F.sums.ns.run} days in a row .* 1 day has no data and counts as neither`));
  assert.match(text($('#ev3 .evp-often')), /It held on 79 of 79 days\. 2 days have no data and count as neither/);
  assert.equal(all('#ev2 .fst i').length, 81); assert.equal(all('#ev2 .fst i.x').length, 1); assert.equal(all('#ev3 .fst i.x').length, 2);
  const nov = text(all('#ev2 .fmon tbody tr')[1]); assert.match(nov, /^Nov\d+ of 29£/);
  // findings 3 and 4 cover the winter, and 4 keeps its own fixed limit whatever the page's threshold is
  assert.match(text($('#ev3 .evper')), /1 Oct 2026 to .*20 Dec 2026 · MWh accepted over 79 days/);
  assert.match(text($('#ev4 .big')), /On 3 of 79 days, at least one station in Great Britain was paid an average of 5× the market price or more for turning up: £15\.0m in all/);
  assert.match(text($('#ev4 .evp-where')), /1 station\. Paid most: .*Seabank.* \(£15\.0m\)/);
  // improvement is a number from the record: the last 30 days against the 30 before
  assert.match(text($('#ev3 .evp-better')), /21 Nov to 20 Dec 2026, against 22 Oct to 20 Nov 2026.*Batteries' share: 10\.0%, against 5\.3%/);
  assert.match(text($('#ev1 .evp-better')), /against a year earlier/);
  // each finding with a trend says which way it went, with what it is compared with, and the CSV has the same word
  const lab = T.evCsvRows().filter(r => r[3] === 'Label'); assert.ok(lab.length >= 5);
  for (const r of lab) { assert.equal(text($(`#ev${r[0]} .evc`)), r[4], 'finding ' + r[0]); assert.match(text($(`#ev${r[0]} .evdir`)), /The last 30 days (against the 30 before|published against the same 30 a year earlier)/); }
  assert.equal(text($('#ev3 .evc')), 'Better'); assert.equal(text($('#ev4 .evc')), 'Too few days to say');
  assert.match(text($('#ev2 .evp-cost')), /Across Great Britain, all turn-down came to £/); assert.match(text($('#ev6 .big')), /to turn plant down across Great Britain/);
  // the CSV: every number the page words, and the same text once formatted
  $('[data-evdl=csv]').click(); const csv = await blobText(), rows = T.evCsvRows();
  assert.equal(rows[0].join(), 'finding,title,part,measure,value,unit,from,to,note'); assert.ok(rows.length > 60);
  const f2 = v => T.fmtM(v), seen = r => { const c = text($(`#ev${r[0]}`)); return r[5].startsWith('£') && !/MWh|a year/.test(r[5]) ? c.includes(f2(r[4])) : r[5] === 'days' ? c.includes(String(r[4])) : r[5] === '%' ? c.includes(Math.round(Math.abs(r[4])) + '%') || c.includes(r[4].toFixed(1) + '%') : true; };
  for (const r of rows.slice(1)) assert.ok(r[4] === '' || seen(r), 'on the page: ' + r.join());
  for (const r of rows.slice(1)) assert.ok(r[3] === 'Left out' ? r[8] : r[6] && r[7], 'dates: ' + r.join());
  assert.ok(csv.startsWith(rows[0].join())); assert.match(csv, /# Dates: Balancing Mechanism: 1 Oct to 20 Dec 2026 \(80 days with data\); NESO's balancing costs: .*23 Nov 2026/);
  assert.match(csv, /# Rule: Finding 2: More than £100k .* Limits set 26 Dec 2026/); assert.match(csv, /# Limit, finding 4: /); assert.match(csv, /# Cite: ConstraintIQ, ""?"?What needs fixing: six findings/); assert.match(csv, /# Source: ConstraintIQ/);
  // the report: every standard part, the same words as the page, and a link to the same dates
  $('[data-evdl=report]:not([data-fmt])').click(); const rep = await blobText(), doc = new w.DOMParser().parseFromString(rep, 'text/html');
  assert.deepEqual(jMissing(T, rep), []); assert.doesNotMatch(rep, /<script|<button|On the latest day loaded/); assert.match(rep, /How to cite this/);
  for (const [i, sec] of [...doc.querySelectorAll('section:not(.cq-std)')].entries()) { assert.equal(sec.querySelector('.evgrid').textContent, $(`#ev${i + 1} .evgrid`).textContent, 'finding ' + (i + 1)); }
  const link = [...doc.querySelectorAll('.cq-meta a')].at(-1).getAttribute('href');
  assert.match(link, /^https:\/\/constraintiq\.uk\/\?p=evidence&from=2026-10-01&to=2026-12-20&costs=2026-11-23$/); assert.ok(csv.includes('# View: ' + link));
  assert.ok($('[data-evdl=report][data-fmt=pdf]')); assert.deepEqual(errors, []);
  const was = all('#evBody .evf').map(c => text(c).replace(/ On the latest day loaded.*?turn up\./, ''));
  // later, with more days saved, the link still opens on the report's dates; the reader can go to the latest
  const more = [...days, {...days.at(-1), D: '2026-12-21'}, {...days.at(-1), D: '2026-12-22'}], F2 = S.findingsFile(more, 'T'), O2 = S.ownersFile(more.map(d => ({...d, trd: 0})), '2026-12-23T07:45Z');
  const q = await openPage({url: link, saved: true, costs: true, open: u => u.endsWith('/data/findings.json') ? F2 : u.endsWith('/data/owners.json') ? O2 : undefined}), at = () => q.$('#evBody [data-perv][aria-pressed=true]');
  await q.until(() => q.$('#ev1 .big') && q.$('#ev3') && q.$('#ev2 .evp-often') && at());
  assert.deepEqual([...q.w.document.querySelectorAll('#evBody .evf')].map(c => q.text(c)), was);
  assert.match(q.text(at()), /^The link's dates: 1 Oct to 20 Dec 2026/); assert.equal(new URL(q.w.location.href).searchParams.get('to'), '2026-12-20');
  q.$('#evBody [data-perv=period]').click(); assert.match(q.text(q.$('#ev2 .evper')), /22 Dec 2026/); assert.equal(new URL(q.w.location.href).searchParams.get('from'), null);
  // dates the record doesn't hold: the latest figures, and it says so
  const r = await openPage({url: 'https://constraintiq.uk/?p=evidence&from=2026-08-01&to=2026-10-10', saved: true, open});
  await r.until(() => r.$('#ev2 .evp-often') && r.$('#evBody [data-perv]')); assert.match(r.text(r.$('#evBody')), /The link asked for 1 Aug to 10 Oct 2026\. The daily record covers 1 Oct to 20 Dec 2026/);
});

test('films: the welcome film on Home waits to be pressed, keeps playing through a redraw and pauses on leaving', async () => {
  const {stat} = await import('node:fs/promises');
  const {w, $, T} = await openPage({url: 'https://example.test/?p=home'});
  assert.equal(w.document.querySelectorAll('#homeBody #hmFilm').length, 1); assert.equal($('#hmFilm video'), null, 'nothing fetched before a press');
  for (const x of ['mp4', 'jpg']) { const {size} = await stat(new URL(`../app/films/welcome.${x}`, import.meta.url)); assert.ok(size > 1e4 && size < 25 * 1024 * 1024); }
  $('[data-hmfilm]').click();
  const v = $('#hmFilm video'); assert.equal(v.getAttribute('src'), 'films/welcome.mp4'); assert.ok(v.hasAttribute('playsinline') && v.hasAttribute('controls') && !v.hasAttribute('muted'));
  T.renderHome(); T.renderHome();
  assert.equal($('#hmFilm video'), v, 'the same player after a redraw');
  const ids = [...$('#homeBody').children].map(x => x.id); assert.deepEqual(ids.filter(Boolean), ['hmStage', 'hmBill', 'hmRoutes', 'hmFilm', 'hmCharts', 'hmBrief', 'hmPages', 'hmSteps']); assert.equal(ids.filter(Boolean).length, new Set(ids.filter(Boolean)).size);
  let paused = 0; Object.defineProperty(v, 'paused', {get: () => false}); v.pause = () => paused++;
  w.document.querySelector('#side a[data-key="overview"]').click(); assert.equal(paused, 1);
});

test('films: the Pro page film waits to be pressed, has its words and captions, and pauses on leaving', async () => {
  const {stat} = await import('node:fs/promises');
  const {w, $} = await openPage({url: 'https://example.test/?p=pro'}), D = w.document;
  assert.equal(D.querySelectorAll('#proBody #pvFilm').length, 1); assert.equal($('#pvFilm video'), null, 'nothing fetched before a press');
  for (const x of ['mp4', 'jpg']) { const {size} = await stat(new URL(`../app/films/pro.${x}`, import.meta.url)); assert.ok(size > 1e4 && size < 25 * 1024 * 1024); }
  const words = $('#pvFilm details').textContent; assert.match(words, /14 of the 16 days, with 11 false alarms/); assert.match(words, /isn’t on sale yet/);
  const cues = []; w.VTTCue = class { constructor(a, b, t) { Object.assign(this, {a, b, t}); } };
  w.HTMLMediaElement.prototype.addTextTrack = () => ({addCue: c => cues.push(c)});
  $('[data-pvfilm]').click();
  const v = $('#pvFilm video'); assert.equal(v.getAttribute('src'), 'films/pro.mp4'); assert.ok(v.hasAttribute('playsinline') && v.hasAttribute('controls') && !v.hasAttribute('muted'));
  assert.equal(cues.length, D.querySelectorAll('#pvFilm details p').length); cues.forEach((c, i) => assert.ok(c.b > c.a && (!i || c.a >= cues[i - 1].b)));
  let paused = 0; Object.defineProperty(v, 'paused', {get: () => false}); v.pause = () => paused++;
  D.querySelector('#side a[data-key="overview"]').click(); assert.equal(paused, 1);
  D.querySelector('[data-pg="pro"]').click(); assert.equal($('#pvFilm video'), v, 'the same player on coming back');
});

test('films: the case study film says what the page works out, waits to be pressed, and pauses on leaving', async () => {
  const {stat} = await import('node:fs/promises');
  const {w, $, T} = await openPage({url: 'https://example.test/?p=case'}), D = w.document;
  assert.equal(D.querySelectorAll('#csBody #csFilm').length, 1); assert.equal($('#csFilm video'), null, 'nothing fetched before a press');
  for (const x of ['mp4', 'jpg']) { const {size} = await stat(new URL(`../app/films/case-study.${x}`, import.meta.url)); assert.ok(size > 1e4 && size < 25 * 1024 * 1024); }
  // the narration is fixed, so every figure in it is checked against the page's own sums
  const words = $('#csFilm details').textContent, X = T.csData(), pc = v => Math.round(v * 100) + '%', all = v => T.csRun(v).all;
  assert.ok(X.share > .6 && X.share < .667 && X.longest / 24 > 5.7 && X.longest / 24 < 6); assert.equal(X.bins.at(-1).n, 9);
  for (const t of [`over ${X.days.length} days`, `${Math.round(X.S / 1e3)} gigawatt hours, on ${X.dayN} of the ${X.days.length} days`, `in ${pc(X.bn[1].all)} of half-hours`, `held ${pc(X.bn[1].sg)} of Seagreen’s`, `${pc(X.bins.at(-1).e)} of the wind power`,
    `kept ${pc(all({g: 2}))} of the power`, `demand in Scotland, ${pc(all({d: 1}))}`, `2-hour batteries, about ${pc(all({b: 2, h: 2}))}`, `8-hour batteries, about ${pc(all({b: 2, h: 8}))}`, `about ${Math.round(X.S * 1e3 / 2500 / 1e4) * 10},000 homes`]) assert.ok(words.includes(t), t);
  const cues = []; w.VTTCue = class { constructor(a, b, t) { Object.assign(this, {a, b, t}); } };
  w.HTMLMediaElement.prototype.addTextTrack = () => ({addCue: c => cues.push(c)});
  $('[data-csfilm]').click();
  const v = $('#csFilm video'); assert.equal(v.getAttribute('src'), 'films/case-study.mp4'); assert.ok(v.hasAttribute('playsinline') && v.hasAttribute('controls') && !v.hasAttribute('muted'));
  assert.equal(cues.length, D.querySelectorAll('#csFilm details p').length); cues.forEach((c, i) => assert.ok(c.b > c.a && (!i || c.a >= cues[i - 1].b)));
  $('[data-cspre="d1"]').click(); assert.equal($('#csFilm video'), v, 'a test of a fix leaves the film playing');
  let paused = 0; Object.defineProperty(v, 'paused', {get: () => false}); v.pause = () => paused++;
  D.querySelector('#side a[data-key="overview"]').click(); assert.equal(paused, 1);
  D.querySelector('#side a[data-key="case"]').click(); assert.equal($('#csFilm video'), v, 'the same player on coming back');
});

test('thought pieces: the figures are data/france.csv added up, the claims are tested both ways, and links open each piece', async () => {
  const r = syncFrance(); assert.equal(r.changed, false, 'run npm run france:sync'); assert.deepEqual(r.problems, []); assert.equal(r.n, 87);
  const rows = readFileSync(new URL('../data/france.csv', import.meta.url), 'utf8').trim().split('\n').slice(1).map(l => l.split(',').map((v, i) => i ? +v : v)), sum = (L, f) => L.reduce((a, x) => a + f(x), 0);
  const {w, T, $, text, errors} = await openPage({url: 'https://example.test/?p=insights&ins=france'}), D = w.document, F = T.FRA, piece = () => text($('#insBody .inspiece'));
  const near = (a, b, d) => assert.ok(Math.abs(a - b) <= d, `${a} against ${b}`);
  // half-hours with power leaving, 100 MW or more of southern gas turned up and of Scottish wind turned down (50 MWh)
  const out = rows.filter(x => x[2] < 0), all = out.filter(x => x[4] >= 50 && x[6] >= 50), inn = rows.filter(x => x[2] >= 0);
  assert.equal(F.n, rows.length); assert.equal(F.s.tog.n, all.length); assert.equal(F.s.tog.days, new Set(all.map(x => x[0])).size); assert.equal(F.s.out.n, out.length);
  near(F.s.tog.sold, sum(all, x => x[2] * x[3]) / sum(all, x => x[2]), .01); near(F.s.tog.paid, sum(all, x => x[5]) / sum(all, x => x[4]), .02);
  near(F.s.out.mwh, sum(out, x => -x[2] / 2), 1); near(F.s.in.mwh, sum(inn, x => x[2] / 2), 1);
  assert.equal(F.s.out.gasOn, out.filter(x => x[4] >= 50).length); assert.equal(F.s.in.gasOn, inn.filter(x => x[4] >= 50).length);
  // the first piece says both sides, with those figures
  const pc = v => Math.round(v * 100) + '%';
  assert.match($('#insBody .inspiece h2').textContent, /power going to France/);
  for (const t of [`In ${pc(all.length / rows.length)} of half-hours`, `£${Math.round(F.s.tog.sold)}/MWh`, `£${Math.round(F.s.tog.paid)}/MWh`, `turned up in ${pc(F.s.out.gasOn / F.s.out.n)} of half-hours when power was going to France, and in ${pc(F.s.in.gasOn / F.s.in.n)}`, 'We have not put a figure on it', 'the records give no reasons']) assert.ok(piece().includes(t), t);
  // the dear days are NESO's, dearest first
  const top = F.costs.top.filter(t => t[0] >= F.from).sort((a, b) => b[1] - a[1]);
  $('#insBody [data-ins=fifty]').click(); assert.ok(top.every(t => t[1] >= 5e7));
  assert.match(piece(), /£50m in a single day/); assert.match(piece(), /four days this autumn/); assert.ok(piece().includes(`£${(top[0][1] / 1e6).toFixed(1)}m`));
  assert.match(w.location.search, /ins=fifty/);
  // each option has its catch
  $('#insBody [data-ins=fixfrance]').click(); assert.equal((piece().match(/The catch:/g) || []).length, 4); assert.match(piece(), /must not be added together/);
  // one piece links to another
  $('#insBody [data-insgo=insights][data-insat=france]').dispatchEvent(new w.MouseEvent('click', {bubbles: true, cancelable: true}));
  assert.match($('#insBody .inspiece h2').textContent, /power going to France/);
  assert.deepEqual(errors, []);
});

test('films: the France film says what its data adds up to, waits to be pressed, and pauses on leaving', async () => {
  const {stat} = await import('node:fs/promises');
  const {w, $, T} = await openPage({url: 'https://example.test/?p=insights&ins=france'}), D = w.document, F = T.FRA;
  assert.equal(D.querySelectorAll('#frFilm').length, 1); assert.equal($('#frFilm video'), null, 'nothing fetched before a press');
  for (const x of ['mp4', 'jpg']) { const {size} = await stat(new URL(`../app/films/france-power.${x}`, import.meta.url)); assert.ok(size > 1e4 && size < 25 * 1024 * 1024); }
  // the narration is fixed, so every figure in it is checked against the data
  const words = $('#frFilm details').textContent, h = F.day.h, top = F.costs.top.filter(t => t[0] >= F.from).sort((a, b) => b[1] - a[1]), avg = d => F.days.find(x => x[0] === d)[6];
  assert.ok(h.length === 48 && h.every(x => x[0] < 0), 'out to France in every half-hour of the day'); assert.equal(top.length, 4);
  assert.ok(top.slice(0, 2).every(t => avg(t[0]) > 200)); assert.ok(F.year.out / 1e6 > 1.4 && F.year.out / 1e6 < 1.65); assert.ok(F.s.in.gasOn / F.s.in.n >= F.s.out.gasOn / F.s.out.n);
  for (const t of [`fell to £${Math.round(Math.min(...h.map(x => x[1])))}`, `in ${Math.round(F.s.tog.n / F.n * 100)}% of half-hours`, `sold for £${Math.round(F.s.tog.sold)} a`, `gas plants £${Math.round(F.s.tog.paid)}.`, `sent us ${Math.round(F.year.in / 1e6)} terawatt hours`, 'four days this autumn']) assert.ok(words.includes(t), t);
  const cues = []; w.VTTCue = class { constructor(a, b, t) { Object.assign(this, {a, b, t}); } };
  w.HTMLMediaElement.prototype.addTextTrack = () => ({addCue: c => cues.push(c)});
  $('[data-frfilm]').click();
  const v = $('#frFilm video'); assert.equal(v.getAttribute('src'), 'films/france-power.mp4'); assert.ok(v.hasAttribute('controls') && !v.hasAttribute('muted'));
  assert.equal(cues.length, T.FRFILM.cap.length); cues.forEach((c, i) => assert.ok(c.b > c.a && (!i || c.a >= cues[i - 1].b)));
  let paused = 0; Object.defineProperty(v, 'paused', {get: () => false}); v.pause = () => paused++;
  D.querySelector('#side a[data-key="overview"]').click(); assert.equal(paused, 1);
  D.querySelector('#side a[data-key="insights"]').click(); assert.equal($('#frFilm video'), v, 'the same player on coming back');
  $('#insBody [data-ins=fifty]').click(); assert.equal($('#frFilm'), null, 'the film goes with its piece');
});

test('wasted wind: the day added up by hand, the saved winter, and what is said when it does not load', async () => {
  const p = await openPage({url: 'https://constraintiq.uk/?p=wind'}), {$, T, text, until, errors} = p;
  await until(() => T.MODEL() && /turned down on/.test(text($('#wwBody h1'))));
  // the fake stack has no volumes, so give four units some: half-hour 10 has more turned up than wind down, half-hour 20 less
  const M = T.MODEL(), near = (a, b, k) => assert.ok(Math.abs(a - b) <= 1e-6 * Math.max(1, Math.abs(b)), `${k}: ${a} against ${b}`), set = (id, o, b) => { const u = M.units.find(u => u.bmu === id || u.id === id || u.bmUnit === id || Object.values(u).includes(id)); u.spOffV = o; u.spBidV = b; };
  set('T_SEAB-1', {10: 100, 20: 50}, {}); set('E_TESLB-1', {10: 100}, {}); set('T_PEHE-1', {}, {20: -30}); set('T_MOWEO-1', {}, {10: -60, 20: -80});
  assert.equal(T.wwKey(M.units.find(u => Object.values(u).includes('T_MOWEO-1'))), 'wind');
  const other = T.wwKey(M.units.find(u => Object.values(u).includes('E_TESLB-1'))), o = T.WW_R[other], d = T.wwDay(M);
  near(d.w, 140, 'wind'); near(d.u, 250, 'up'); near(d.d, 170, 'down'); near(d.m, 60 + 50, 'matched: never more than was turned up');
  near(d.ut, 150 * .394 + 100 * o / 1e3, 'added'); near(d.dt, 30 * .394, 'saved; wind saves none'); near(d.n, d.ut - d.dt, 'net');
  near(d.r, 60 * (100 * .394 + 100 * o / 1e3) / 200 + 50 * .394, 'matched, half-hour by half-hour');
  T.renderWind();
  assert.equal(T.WW_R.wind, 0); assert.equal(T.WW_R.ccgt, 394); assert.equal(T.WW_R.batt, 0);
  const body = text($('#wwBody'));
  assert.match(body, /ESTIMATED|estimated/); assert.match(body, /is our assumption/); assert.match(body, /not all turn-up replaces wind/); assert.match(body, /publishes averages/);
  assert.match(text($('#wwUp + p')), d.n >= 0 ? /raised/ : /lowered/);
  assert.equal($('[data-wwv="win"]'), null, 'no winter without the saved days');
  assert.match(text($('#mixWind')), d.n >= 0 ? /raised/ : /lowered/);
  assert.deepEqual(errors, []);

  // the winter the daily job saves: two days, one missing between them
  const row = (D, x) => ({...JSON.parse(JSON.stringify(T.wwPack(M))), D, w: 1000, s: 900, m: 800, r: 280, u: 2000, d: 1500, ut: 700, dt: 100, n: 600, g: {ccgt: [2000, 250], wind: [0, 1000]}, t: [50, 10], wg: 9000, sup: 20000, ci: 150, ...x});
  const file = {v: 1, m: T.WW_V, made: '2026-10-04T01:00Z', a: '2026-10-01', b: '2026-10-03', missing: ['2026-10-02'], days: [row('2026-10-01'), row('2026-10-03', {ut: 100, dt: 300, n: -200})]};
  const q = await openPage({url: 'https://constraintiq.uk/?p=wind', saved: true, open: u => u.endsWith('/data/carbon.json') ? file : undefined});
  await q.until(() => /this winter/.test(q.text(q.$('#wwBody h1'))));
  const S = q.T.wwSrc().T; near(S.w, 2000, 'wind'); near(S.n, 400, 'net'); near(S.ws, 2000 / 20000, 'share'); near(S.up, 800 / 4000 * 1e3, 'rate turned up'); near(S.nGov, 400 - 3500 * 29 / 1e3, 'the government rate');
  const t = q.text(q.$('#wwBody')); assert.match(t, /rose on 1 of 2 days and fell on 1/); assert.match(t, /1 day missing/); assert.match(t, /90% of it in Scotland/);
  assert.match(q.w.location.search, /p=wind/); q.$('[data-wwv="day"]').click(); assert.match(q.w.location.search, /per=day/); assert.match(q.text(q.$('#wwBody h1')), /turned down on/);
  q.$('[data-wwv="30"]').click(); assert.match(q.w.location.search, /per=30/);
  assert.deepEqual(q.errors, []);

  // no saved file: the loaded day, and it says so
  const n = await openPage({url: 'https://constraintiq.uk/?p=wind', saved: true, open: u => u.endsWith('/data/carbon.json') ? {v: 0} : undefined});
  await n.until(() => n.T.MODEL() && /did not load/.test(n.text(n.$('#wwBody'))) && /turned down on/.test(n.text(n.$('#wwBody h1'))));
  assert.ok(n.$('[data-wwv="retry"]'));
});

test('grid limits: days well below usual, what would have fitted, missing days said and never zero, and the loaded day', async () => {
  const iso = i => new Date(Date.parse('2026-12-10T12:00Z') - i * 864e5).toISOString().slice(0, 10), G = ['SSEN_S', 'SSE_SP2', 'SCOTEX', 'SSHARN3', 'FLOWSTH', 'SEIMPPR23'];
  // Scotland to England: 100 days at the usual 4,000 MW; the 10th day back at 3,000 (exactly 25% below), the 20th at 3,001, the 30th not published, the 40th a stand-in
  const rows = []; for (let i = 99; i >= 0; i--) { if (i === 30) continue; rows.push(i === 40 ? [iso(i), 0] : i === 10 ? [iso(i), 48, 3000, 4000, 3500, 12000, 2000, 30] : i === 20 ? [iso(i), 48, 3001, 4000, 1000, 0, 0, 0] : [iso(i), 48, 4000, 4000, 2000, i === 5 ? 8000 : 0, i === 5 ? 8000 : 0, 0]); }
  const file = {v: 1, src: 'x', from: '2024-04-21', to: '2026-12-10', b: Object.fromEntries(G.map(g => [g, g === 'SCOTEX' ? rows : rows.filter(r => r[0] !== iso(10))])), days: rows.map(r => [r[0], 5000, 10000, 30000])};
  const p = await openPage({url: 'https://constraintiq.uk/?p=limits&per=90', limits: true, open: u => u.endsWith('/limits.json') ? file : undefined}), {$, T, text, until, errors, w} = p;
  await until(() => /much less room/.test(text($('#lmBody h1'))) && T.MODEL());
  assert.match(text($('#lmBody h1')), /^Scotland to England: much less room than usual on 1 of 88 days$/);
  const s = T.lmSum('SCOTEX', iso(89), iso(0)); assert.equal(s.none, 1); assert.equal(s.stand, 1); assert.equal(s.over, 20000); assert.equal(s.fit, 10000);
  const body = text($('#lmBody')); assert.match(body, /1 day not published; 1 with no limit given/); assert.match(body, /50% would have fitted/); assert.match(body, /The data doesn't say why/); assert.match(body, /declined to release planned outages/);
  assert.match(body, /published no limits for any day after/);
  assert.equal($('#lmWind'), null, 'no comparison from one day');
  assert.equal(w.document.querySelectorAll('.lmt tbody tr').length, 1); assert.match(text($('.lmt tbody tr')), /25%.*3,000.*4,000/);
  assert.deepEqual(T.lmOver(s).reduce((a, o) => [a[0] + o.any, a[1] + o.fit], [0, 0]), [10000, 10000]);
  // the choices go into the address, and a missing day is blank in the data, not zero
  $('[data-lmg="FLOWSTH"]').click(); assert.match(w.location.search, /bound=FLOWSTH/); assert.match(text($('#lmBody h1')), /North to the Midlands and south: much less room than usual on 0 of/);
  assert.match(body, /Every main boundary/); assert.equal($('[data-lmg="FLOWSTH"]').getAttribute('aria-pressed'), 'true');
  const D = T.PRODUCTS.find(x => x.id === 'gridlimits').detail.rows().filter(r => r.neso_group === 'SCOTEX');
  assert.deepEqual([D.length, D.find(r => r.date === iso(30)).status, Number.isNaN(D.find(r => r.date === iso(30)).limit_mw), D.find(r => r.date === iso(40)).status, D.filter(r => r.well_below === 'yes').length], [90, 'not published', true, 'no limit given', 1]);
  // the loaded day's line
  const M = T.MODEL(), was = M.D; M.D = iso(10); T.lmDayLine(); assert.match(text($('#lmDay')), /Less room on the grid than usual: Scotland to England, limit 25% below usual \(3,000 MW against 4,000 MW\)/);
  M.D = iso(30); T.lmDayLine(); assert.match(text($('#lmDay')), /published no boundary limits for this day/);
  M.D = iso(3); T.lmDayLine(); assert.match(text($('#lmDay')), /none of the 6 main boundary limits/); M.D = was;
  // enough low days with similar days beside them: compared, whichever way it falls
  const many = []; for (let i = 99; i >= 0; i--) many.push([iso(i), 48, i % 2 ? 2800 : 4000, 4000, i % 2 ? 1500 : 2500, 0, 0, 0]);
  const q = await openPage({url: 'https://constraintiq.uk/?p=limits', limits: true, open: u => u.endsWith('/limits.json') ? {...file, b: {...file.b, SCOTEX: many}, days: many.map((r, i) => [r[0], i % 2 ? 9000 : 4000 + i, 10000, 30000])} : undefined});
  await q.until(() => q.$('#lmWind')); assert.equal(q.T.lmMatch().n, 50); assert.match(q.text(q.$('#lmWind + p')), /^(More was|Not on these days|No clear difference)/); assert.match(q.text(q.$('#lmBody')), /doesn't show what the low limit caused/);
  assert.deepEqual(errors, []); assert.deepEqual(q.errors, []);
  const n = await openPage({url: 'https://constraintiq.uk/?p=limits', limits: true, open: u => u.endsWith('/limits.json') ? {v: 0} : undefined});
  await n.until(() => /did not load/.test(n.text(n.$('#lmBody')))); assert.ok(n.$('[data-lmv="retry"]'));
});

test('wind subsidies: contract payments beside what NESO paid, farms not covered said, and the farm\'s own profile', async () => {
  const iso = i => new Date(Date.parse('2026-12-10T12:00Z') - i * 864e5).toISOString().slice(0, 10), days = Array.from({length: 40}, (_, i) => iso(39 - i));
  // Alpha is paid £10 a MWh; Beta pays back £50 a MWh, and on the last day generates nothing, so its rate is the strike less the market price (−£80)
  const file = {v: 1, made: 'x', src: 'x', a: days[0], b: days.at(-1), paidTo: '2026-12-12', days: 40, missing: [iso(1)],
    live: [{k: 'SEAB', n: 'Alpha <b>', t: 'Offshore Wind', ids: ['A-1', 'A-2'], mw: 500, units: ['T_SEAB-1'], strike: [150, 160], d: days.map(D => [D, 1000, 10000, 10, 100, 3000])},
      {k: 'BETA', n: 'Beta', t: 'Onshore Wind', ids: ['B-1'], mw: 100, units: ['T_BETA-1'], strike: [80, 80], d: days.map((D, i) => i === 39 ? [D, 0, 0, -80, 3000, -90000] : [D, 1000, -50000, -50, 0, 0])},
      {k: null, n: 'Gamma', t: 'Onshore Wind', ids: ['G-1'], mw: 20, units: [], strike: [90, 90], d: days.map(D => [D, null, null, null, 0, 0])}],
    signed: [{k: 'DELT', n: 'Delta', t: 'Offshore Wind', ids: ['D-1'], mw: 300, units: ['T_DELT-1'], start: '2027-03-31', named: true, d: [[iso(0), 500, 6000], [iso(35), 500, 6000]]}],
    rest: days.map(D => [D, 100, 7000, 4]), hist: [['2026-11', 5e6, -9e6, 2e5, 30], ['2026-12', 1e6, -3e6, 1e5, 12]]};
  const open = u => u.endsWith('/cfd.json') ? file : undefined, p = await openPage({url: 'https://constraintiq.uk/?p=subsidies', cfd: true, open}), {$, T, text, until, errors, w} = p;
  await until(() => /paid back/.test(text($('#cfBody h1'))));
  const S = T.cfSum(); assert.equal(S.out, 400000); assert.equal(S.back, -39 * 50000); assert.equal(text($('#cfBody h1')), 'Wind farms on subsidy contracts paid back £1.55m more than they were paid');
  const F = n => S.live.find(f => f.n === n), beta = F('Beta'); assert.equal(beta.rate, -80, 'only the days it was turned down count'); assert.equal(beta.pm, -30); assert.equal(F('Alpha <b>').pm, 30); assert.ok(Number.isNaN(F('Gamma').pm));
  assert.deepEqual(JSON.parse(JSON.stringify(S.G.map(g => [g.k, g.v, g.m]))), [['live', 7000, 30000], ['signed', 1000, 12000], ['rest', 4000, 280000]]);
  const body = text($('#cfBody')); assert.match(body, /Which wind farms this covers.*Renewables Obligation instead, and what they receive is not in this data/); assert.match(body, /1 days? ha(s|ve) no saved balancing records/); assert.match(body, /missing here, not zero/);
  assert.match(body, /Contract signed, not started \(1\)/); assert.match(body, /31 Mar 2027/); assert.match(body, /Open Government Licence v3\.0/); assert.match(body, /At 2 of these 2 farms/);
  assert.equal($('#cfBody h1 b'), null); assert.ok(![...$('#cfBody').querySelectorAll('td b')].some(b => b.textContent === ''), 'names are escaped');
  // the last 30 days: the choice goes into the address, and Delta's older day drops out
  $('[data-cfv="30"]').click(); assert.match(w.location.search, /per=30/); assert.equal(T.cfSum().n, 30); assert.equal(T.cfSum().signed[0].v, 500);
  // the data product: a farm with no unit of its own is blank, not zero
  const R = T.PRODUCTS.find(x => x.id === 'windcfd').summary.rows(); assert.equal(R.length, 4); assert.ok(Number.isNaN(R.find(r => r.wind_farm === 'Gamma').turned_down_mwh)); assert.ok(Number.isNaN(R.find(r => r.wind_farm === 'Delta').contract_paid_gbp));
  // profiles: a farm on the list, a farm whose contract has not started, and a station that isn't on it
  assert.match(T.cfAsset('SEAB'), /Was paid £400k.*NESO paid it £120k/); assert.match(T.cfAsset('BETA'), /Paid back £1\.95m.*Paid NESO £90k/); assert.match(T.cfAsset('DELT'), /had not started.*matched by name/s); assert.equal(T.cfAsset('DIDCB'), '');
  assert.deepEqual(errors, []);
  const q = await openPage({url: 'https://constraintiq.uk/?p=subsidies&per=30', cfd: true, open: u => u.endsWith('/cfd.json') ? {v: 0} : undefined});
  await q.until(() => /did not load/.test(q.text(q.$('#cfBody')))); assert.ok(q.$('[data-cfv="retry"]')); assert.doesNotMatch(q.text(q.$('#cfBody')), /£0/);
});

test('visual dashboards: five boards drawn from the site\'s own figures, marks that narrow them, and a failed file named', async () => {
  const iso = i => new Date(Date.parse('2026-12-10T12:00Z') - i * 864e5).toISOString().slice(0, 10), days = Array.from({length: 40}, (_, i) => iso(39 - i));
  const regs = ['_P', '_N', '_F', '_G', '_D', '_M', '_E', '_B', '_K', '_A', '_C', '_J', '_H', '_L'], at = (i, v) => regs.map((_, j) => j === i ? v : 0);
  const F = {
    homecost: {v: 1, from: '2025-12-11', to: '2026-12-10', days: 365, cons: 3e9, consMWh: 2e8, fy: {from: '2026-04-01'}, months: [['2025-11', 1e8, 2e7, 30], ['2026-11', 3e8, 2e7, 30], ['2026-12', 1e8, 7e6, 10]]},
    findings: {v: 1, a: days[0], b: days.at(-1), missing: [], regs, days: days.map(D => ({D, dn: at(0, 1e6), dnO: 0, up: at(12, 5e6), upO: 1e6}))},
    carbon: {v: 1, a: days[0], b: days.at(-1), missing: [], days: days.map((D, i) => ({D, w: 1e4, wg: i ? 9e4 : null}))},
    limits: {v: 1, to: days.at(-1), b: {SCOTEX: days.map((D, i) => [D, 48, i === 39 ? 2000 : 4000, 4000])}},
    windfarms: {v: 1, a: days[0], b: days.at(-1), days, farms: [{n: 'Alpha <b>x</b>', k: 'SEAB', units: ['T_SEAB-1'], mw: 100, d: days.map(D => [D, 900, 100, 500])}]},
    index: days.map((D, i) => ({D, total: (i + 1) * 1e6, wind: 1000 * (i % 20), ci: 100})).reverse(),
    skips: {v: 1, a: iso(1), b: iso(0), days: [iso(1), iso(0)], missing: [iso(0)], month: [['2026-11', 'BATTERY', 'Offer', 60, 100], ['2026-11', 'CCGT', 'Offer', 20, 100]], tech: [['BATTERY', 'Offer', 45, 100]], unit: []},
    batteries: {v: 1, made: 'x', a: iso(1), b: iso(0), missing: [], days: [1, 0].map(i => ({D: iso(i), st: {COALB: [1000, -200]}, ws: {COALB: [50, 20, 3000]}, n: 48, anc: [['COALB-1', 'Response', 'Trader', 'Dynamic Containment LF', 100, 0]]}))}};
  const open = u => F[(u.match(/\/(\w+)\.json$/) || [])[1]], bars = (T, id) => [...T.$(`[data-vzt=${id}] .vzc`).querySelectorAll('[data-tip]')].map(x => x.dataset.tip);
  const p = await openPage({url: 'https://constraintiq.uk/?p=boards', open}), {$, T, text, until, errors, w} = p, K = () => [...w.document.querySelectorAll('#vzTop .kn')].map(text), tab = b => $(`[data-vzgo="b:${b}"]`).click(), B = id => bars({$}, id);
  const draws = id => assert.ok($(`[data-vzt=${id}] .vzc svg rect, [data-vzt=${id}] .vzc svg path, [data-vzt=${id}] .vzc svg circle`), id), clean = () => { assert.doesNotMatch($('#vzBody').innerHTML, /NaN|undefined|Infinity/); assert.ok(w.document.querySelectorAll('#vzBody p:not(.vzn):not(.vzf):not(.kick)').length === 0, 'no paragraphs'); };
  // my bill: £3bn over 200 TWh is £15 a MWh, so 2,500 kWh is £37.50; a hundred squares; the change is at the same use
  await until(() => K()[3] === '£38'); assert.equal(K()[2], '£3.00bn'); assert.equal(B('waffle').length, 100);
  const C = T.vzCap(), now = C.P[C.now]; assert.ok(Math.abs(T.vzSame(now, now) - now.bill) < 1, 'the same period at its own use is its own bill');
  draws('cap'); draws('cons'); draws('next'); assert.match(B('cons')[7], /Nov 2026: £300m\nNov 2025: £100m/); assert.match(B('cons')[8], /Dec 2026: £100m \(10 days\)/); clean();
  const was = text($('[data-vzt=waffle] h2')) && K()[0]; $('[data-vzt=cap] [data-vz]').dispatchEvent(new w.MouseEvent('click', {bubbles: true})); assert.notEqual(K()[0], was); assert.ok($('.vzp')); $('[data-vzgo=clear]').click(); assert.equal(K()[0], was); assert.equal($('.vzp'), null);
  // batteries
  tab('batt'); await until(() => $('[data-vzt=skip] .vzc svg') && /£/.test(K()[1])); assert.match(w.location.search, /board=batt/); assert.equal(K()[3], '45%'); assert.match(text($('#vzTop')), /cheap enough, to 9 Dec/); assert.match(B('skip')[0], /Batteries 60%\nGas 20%/); clean();
  // wind and grid: a region narrows the money, not the wind
  tab('wind'); await until(() => $('[data-vzt=farms] .vzc svg') && $('[data-vzt=dial] .vzc svg')); assert.deepEqual(K(), ['400 GWh', '10%', '£40.0m', '£240m']); assert.equal($('[data-vzt=farms] b'), null, 'names are escaped'); assert.match(B('farms')[0], /Turned down 4\.0 GWh\nGenerated 36 GWh\nNESO paid £20k/);
  assert.match(text($('[data-vzt=dial] .vzk')), /Well below usual/); assert.match(text($('[data-vzt=map] h2')), /Down in the north/); clean();
  $('[data-vz="g:_P"]').dispatchEvent(new w.MouseEvent('click', {bubbles: true})); assert.deepEqual(K().slice(0, 3), ['£40.0m', '100%', '£0']); assert.match(w.location.search, /region=_P/); assert.match(text($('[data-vzt=lost] .vzm')), /Great Britain/);
  // one picture large, as a table, with the page behind it; Escape closes it and gives the focus back
  const btn = $('[data-vzt=days] .vzb'); btn.click(); assert.ok(!$('#vzBig').hidden); assert.ok([...w.document.body.children].find(n => n.contains($('#pgBoards'))).inert, 'the page behind is out of reach'); assert.match(text($('#vzBig')), /What needs fixing/); $('#vzBig [data-vzgo=tab]').click(); assert.equal($('#vzBig').querySelectorAll('tbody tr').length, 40);
  w.document.activeElement.dispatchEvent(new w.KeyboardEvent('keydown', {key: 'Escape', bubbles: true})); assert.ok($('#vzBig').hidden); assert.equal(w.document.activeElement, btn);
  // arrow keys move along the marks; a day opens on the market board
  const m = $('[data-vzt=days] [data-vz]'); m.focus(); m.dispatchEvent(new w.KeyboardEvent('keydown', {key: 'ArrowRight', bubbles: true})); assert.equal(w.document.activeElement.dataset.vz, 'day:' + days[1]);
  tab('market'); await until(() => $('[data-vzt=hh] .vzc svg') && $('[data-vzt=cal] .vzc svg')); for (const id of ['cal', 'hh', 'who', 'mix', 'dots']) draws(id); assert.match(text($('[data-vzt=px] .vzc')), /Not published/, 'no prices are said, not drawn as zero'); assert.equal(B('cal').length, 40); assert.ok($('[data-vzt=who] [data-asset]')); clean();
  // my area: Highland's projects, by the sums of Your area
  tab('area'); $('#vzC').value = 'Highland'; $('#vzC').dispatchEvent(new w.Event('change', {bubbles: true})); const n = T.areaProjects().filter(x => x.c === 'Highland').length; assert.equal(K()[0], n.toLocaleString('en-GB')); for (const id of ['map', 'tech', 'stage', 'proj', 'plan', 'top']) draws(id); clean();
  const mw = () => T.VZ_B.area.tiles.find(t => t.id === 'stage').rows().reduce((a, r) => a + r.v, 0), all = mw(); $('[data-vz="tg:solar"]').dispatchEvent(new w.MouseEvent('click', {bubbles: true})); assert.ok(mw() < all && mw() > 0);
  // every circle asked for is placed, none over another; the rectangles fill the box
  const P = T.vzPack(300, 230, Array.from({length: 45}, (_, i) => ({v: 3000 / (i + 1), p: i}))); assert.equal(P.length, 45); for (const a of P) for (const b of P) assert.ok(a === b || Math.hypot(a.x - b.x, a.y - b.y) >= a.r + b.r, 'overlap');
  assert.ok(Math.abs(T.vzTree(0, 0, 200, 100, [5, 3, 1, 1].map(v => ({v}))).reduce((a, r) => a + r.w * r.h, 0) - 20000) < 1e-6);
  assert.deepEqual(errors, []);
  // a link opens the board as it was; words that match nothing are ignored; a file that fails is named and the rest drawn
  const q = await openPage({url: 'https://constraintiq.uk/?p=boards&board=wind&region=constructor&bound=x', open: u => u.endsWith('/findings.json') ? {v: 0} : open(u)});
  await q.until(() => /Did not load/.test(q.text(q.$('[data-vzt=map] .vzc'))) && q.$('[data-vzt=lost] .vzc svg')); assert.equal(q.T.VZ.g, ''); assert.equal(q.T.VZ.bd, 'SCOTEX'); assert.doesNotMatch(q.text(q.$('#vzTop')), /£0/); assert.deepEqual(q.errors, []);
});

test('compare wind farms: side by side for the same dates, missing readings left out, certificates as an estimate, a fifth refused', async () => {
  const iso = i => new Date(Date.parse('2026-12-10T12:00Z') - i * 864e5).toISOString().slice(0, 10), days = Array.from({length: 40}, (_, i) => iso(39 - i));
  const farm = (n, units, mw, x) => ({n, units, mw, from: 'NESO', kind: 'offshore', k: units[0].slice(2, 6), pk: mw, d: days.map(D => [D, 1200, 0, 0]), ...x});
  // Alpha has a contract paying; Beta certificates, 2 a MWh, and one day with no reading; Gamma a contract signed and never near full size; Delta neither
  const farms = [farm('Alpha <b>', ['T_SEAB-1'], 100, {d: days.map(D => [D, 1200, 400, 8000])}), farm('Beta', ['T_BETA-1'], 100, {ro: {r: 2, to: '2033-05-01'}, d: days.map((D, i) => [D, i === 5 ? null : 600, 600, -6000])}),
    farm('Gamma', ['T_GAMM-1'], 100, {pk: 50, kind: 'onshore'}), farm('Delta', ['T_DELT-1'], 100, {}), farm('Épsilon Bay', ['T_EPSI-1'], 50, {}),
    farm('Zeta', ['T_ZETA-1', 'T_ZETA-2'], 100, {ru: ['T_ZETA-1'], ro: {r: .97, to: '2031-06-30', to2: '2032-07-31'}, d: days.map(D => [D, 1000, 0, 0, 800])})];
  const cfd = {v: 1, made: 'x', src: 'x', a: days[0], b: days.at(-1), paidTo: iso(0), days: 40, missing: [], live: [{k: 'SEAB', n: 'Alpha', t: 'Offshore Wind', ids: ['A'], mw: 100, units: ['T_SEAB-1'], strike: [150, 150], d: days.map(D => [D, 1000, -5000, -5, 0, 0])}],
    signed: [{k: 'GAMM', n: 'Gamma', t: 'Onshore Wind', ids: ['G'], mw: 100, units: ['T_GAMM-1'], start: '2027-03-31', d: []}], rest: days.map(D => [D, 0, 0, 0]), hist: []};
  const file = {v: 1, made: 'x', a: days[0], b: days.at(-1), days, farms, out: []}, open = u => u.endsWith('/windfarms.json') ? file : u.endsWith('/cfd.json') ? cfd : undefined;
  const p = await openPage({url: 'https://constraintiq.uk/?p=windfarms&farms=alpha-b.beta.gamma', cfd: true, farms: true, open}), {$, T, text, until, errors, w} = p;
  await until(() => $('#wfSide')); const R = n => T.wfRows().find(x => x.n === n), a = R('Alpha <b>'), b = R('Beta');
  assert.equal(a.lf, .5); assert.equal(a.sh, .25); assert.equal(a.pm, 20); assert.equal(a.spm, -5); assert.equal(a.s, -200000);
  assert.equal(b.n0, 39); assert.equal(b.g, 39 * 600); assert.equal(b.lf, .25); assert.equal(b.sh, .5); assert.equal(b.v, 40 * 600, 'turn-down counts every day'); assert.ok(Math.abs(b.spm - 2 * 69.34) < 1e-9); assert.ok(Math.abs(b.s - 39 * 600 * 2 * 69.34) < 1e-6);
  assert.ok(Number.isNaN(R('Gamma').lf)); assert.ok(Number.isNaN(R('Delta').s), 'no support found is missing, never zero');
  const z = R('Zeta'); assert.ok(Math.abs(z.s - 40 * 800 * .97 * 69.34) < 1e-6, 'only the units with certificates'); assert.ok(Math.abs(z.spm - .8 * .97 * 69.34) < 1e-9);
  assert.deepEqual([a.sup, b.sup, R('Gamma').sup, R('Delta').sup], ['cfd', 'ro', 'signed', 'none']);
  const side = text($('#wfSide')), body = text($('#wfBody')); assert.match(side, /£150\.00 a MWh/); assert.match(side, /2 certificates a MWh/); assert.match(side, /Not yet at full size/); assert.match(side, /1 May 2033/);
  assert.match(body, /Beta, 1 of 40 days/); assert.match(body, /£69\.34 a certificate/); assert.equal($('#wfBody th b'), null, 'names are escaped');
  // a fourth can be added by name, accents or not; a fifth is refused; one removed makes room
  const add = n => { $('#wfIn').value = n; $('#wfAdd').dispatchEvent(new w.Event('submit', {bubbles: true, cancelable: true})); };
  add('nowhere'); assert.match(text($('#wfMsg')), /No wind farm by that name/); add('epsilon'); assert.match(w.location.search, /farms=alpha-b\.beta\.gamma\.epsilon-bay/);
  assert.ok($('#wfIn').disabled); assert.ok($('[data-wft=delta]').disabled); assert.match(text($('#wfMsg')), /Remove one/); $('[data-wfdrop=beta]').click(); assert.ok(!$('[data-wft=delta]').disabled);
  // sorting, filter and dates
  $('[data-wfdrop=gamma]').click(); $('[data-wft=zeta]').click(); assert.match(text($('#wfSide')), /0\.97 certificates a MWh, not for the extension/); assert.match(text($('#wfSide')), /In phases, 30 Jun(e)? 2031 to 31 Jul(y)? 2032/);
  $('[data-wfs=v]').click(); assert.match(text($('#wfTab tbody tr')), /Beta/); $('[data-wff=onshore]').click(); assert.equal($('#wfTab').querySelectorAll('tbody tr').length, 1); $('[data-wfv="30"]').click(); assert.match(w.location.search, /per=30/); assert.equal(R('Alpha <b>').n1, 30);
  const P = T.PRODUCTS.find(x => x.id === 'windfarms'); assert.equal(P.summary.rows().length, 6); assert.equal(P.detail.rows().length, 180); assert.ok(Number.isNaN(P.summary.rows().find(r => r.wind_farm === 'Delta').support_gbp));
  // without certificates in the file the page says they are missing, not that a farm has none
  for (const f of T.WF.X.farms) delete f.ro; T.renderFarms(); assert.match(text($('#wfBody')), /Renewables Obligation is not in this data, so it is missing here, not zero/); assert.doesNotMatch(text($('#wfBody')), /Neither found|matched on Ofgem/);
  assert.deepEqual(errors, []);
  const q = await openPage({url: 'https://constraintiq.uk/?p=windfarms', cfd: true, farms: true, open: u => u.endsWith('/windfarms.json') ? {v: 0} : u.endsWith('/cfd.json') ? cfd : undefined});
  await q.until(() => /did not load/.test(q.text(q.$('#wfBody')))); assert.ok(q.$('[data-wfv="retry"]'));
});

test('saved days: the dashboard opens on the copy the daily job keeps, with the same figures and nothing fetched from Elexon', async () => {
  const a = await openPage();
  await a.until(() => a.T.MODEL()); a.T.keepRaw = true;
  const D = a.T.MODEL().D, fresh = await a.T.loadDay(D, () => {}, true), copy = JSON.parse(JSON.stringify(a.T.packDay(a.T.rawDay)));
  assert.equal(copy.D, D); assert.ok(!JSON.stringify(copy).includes('bidOfferPairCashflows'));
  // a day with a part missing is never saved
  assert.throws(() => a.T.packDay({...a.T.rawDay, meta: {...a.T.rawDay.meta, failed: ['dis']}}), /did not load/);
  assert.throws(() => a.T.packDay({...a.T.rawDay, meta: {...a.T.rawDay.meta, stackFail: 1}}), /did not load/);
  const lights = [];
  for (let i = 1; i <= 7; i++) lights.push({made: new Date().toISOString(), ...await a.T.loadLight(new Date(Date.parse(D + 'T12:00Z') - i * 864e5).toISOString().slice(0, 10))});

  const files = {[`/data/day/${D}.json`]: copy, '/data/light.json': {v: 1, days: JSON.parse(JSON.stringify(lights))}};
  const open = u => Object.entries(files).find(([k]) => u.endsWith(k))?.[1];
  const p = await openPage({saved: true, compare: true, open}), {T, $, w, until} = p;
  await until(() => /Compared with 7 of the seven days before/.test(p.text($('#ccStatus'))));
  const M = T.MODEL(), near = (x, y, k) => assert.ok(x === y || Number.isNaN(x) && Number.isNaN(y) || Math.abs(x - y) <= 1e-6 * Math.max(1, Math.abs(x)), `${k}: ${x} against ${y}`);
  assert.equal(M.saved, true); assert.equal(p.counts.cashflows, 0, 'no cashflows fetched, for the day or the seven before');
  for (const k of ['cfOff', 'cfBid', 'offVol', 'offCost', 'midAvg', 'trdCost', 'trdVol', 'nSP', 'top8Share', 'created', 'cfCreated']) near(fresh[k], M[k], k);
  assert.deepEqual(M.stations.map(s => s.key).join(), fresh.stations.map(s => s.key).join());
  fresh.rows.forEach((r, i) => { for (const k in r) near(r[k], M.rows[i][k], `half-hour ${r.sp} ${k}`); });
  fresh.stations.forEach((s, i) => { for (const k of ['off', 'bid', 'vol', 'cost', 'sys']) near(s[k], M.stations[i][k], s.key + ' ' + k); });
  assert.equal(M.hold.length, fresh.hold.length); fresh.hold.forEach((h, i) => { near(h.bmOnly, M.hold[i].bmOnly, 'hold'); near(h.mel, M.hold[i].mel, 'hold'); });
  for (const k of ['mix', 'bnd', 'warns']) assert.equal(JSON.stringify(M[k]), JSON.stringify(fresh[k]), k);
  assert.match(p.text($('#ccStatus')), /ConstraintIQ's copy, saved .*Load day fetches it again/);
  // Load day on the same day asks Elexon
  $('#form').dispatchEvent(Object.assign(new w.Event('submit', {cancelable: true}), {submitter: $('#go')}));
  await until(() => T.MODEL() !== M);
  assert.ok(!T.MODEL().saved); assert.ok(p.counts.cashflows > 0);
  assert.deepEqual(p.errors, []);

  // an old copy that Elexon may have revised is shown, then replaced
  files[`/data/day/${D}.json`] = {...copy, made: new Date(Date.parse(D + 'T12:00Z')).toISOString()};
  if (!T.savedFresh(D, files[`/data/day/${D}.json`].made)) {
    const q = await openPage({saved: true, open}); await q.until(() => q.T.MODEL() && !q.T.MODEL().saved);
    assert.ok(q.counts.cashflows > 0); assert.deepEqual(q.errors, []);
  }
  // no copy, or one the page can't use: the day comes from Elexon as before
  for (const bad of [undefined, {v: 0}, {...copy, v: 99}, {...copy, D: '2026-10-02'}, {...copy, stack: null}]) {
    files[`/data/day/${D}.json`] = bad;
    const q = await openPage({saved: true, open}); await q.until(() => q.T.MODEL());
    assert.ok(!q.T.MODEL().saved); near(fresh.cfOff, q.T.MODEL().cfOff, 'cfOff'); assert.deepEqual(q.errors, []);
  }
  // Elexon revises a day until just after midnight two days later
  assert.equal(T.dayFinal('2026-12-20', '2026-12-22T00:30Z'), false); assert.equal(T.dayFinal('2026-12-20', '2026-12-22T01:10Z'), true);
});

// Offers and bids carry no reason, so nothing the site says about them may give one. Every page, report, Insight, product
// and search result is written in these files, so reading the files covers them all, whatever the day. General explanations
// of what a constraint is (the guide, the cost section's note, the glossary) and NESO's own constraint cost keep the word.
test('neutral wording: no page, report or product says why NESO paid a station to turn down or up', () => {
  const plain = s => s.replace(/^\s*\/\/.*$/gm, '').replace(/\\'/g, "'");
  const files = {page: plain(html), worker: plain(readFileSync(new URL('../worker/pages.mjs', import.meta.url), 'utf8')), readme: readFileSync(new URL('../README.md', import.meta.url), 'utf8')};
  const CAUSE = [/(?:could|can)(?: ?not|n't) carry (?:it|its|the) (?:power|south|all)/i, /because (?:the (?:grid|network)|the lines)/i, /trapped power/i, /cost of these boundaries being full/i,
    /sign of constraints/i, /constraint (?:money|history)\b/i, /historical constraint expenditure/i, /(?:most|mostly|nearly all)(?: of it)?(?: turn-down)? is (?:for )?constraints/i, /from constraints, (?:by|\$)/i, /constraints bite/i,
    /(?:which|what|who) caused the/i, /because of (?:a )?constraint(?!s: turn-up also|s; some|s, and nor)/i];
  for (const [n, s] of Object.entries(files)) for (const re of CAUSE) {
    const m = s.match(re); assert.equal(m && s.slice(Math.max(0, m.index - 80), m.index + 120), null, `${n}: ${re}`);
  }
  // the wording that replaced it says what the payment records don't hold
  assert.match(html, /The payments don't record a reason/);
});

test('contact: every email link goes to the address for its purpose, with a subject on every commercial one', async () => {
  const {$, w, text, T, errors} = await openPage(), doc = w.document, seen = {};
  const read = where => { for (const a of doc.querySelectorAll('a[href^="mailto:"]')) { const u = new URL(a.getAttribute('href')); (seen[where] ||= new Set()).add(`${decodeURIComponent(u.pathname)}|${u.searchParams.get('subject') || ''}`); } };
  for (const k of [...doc.querySelectorAll('#side a[data-key]')].map(a => a.dataset.key)) { $(`#side a[data-key=${k}]`).click(); read(k); }
  T.openAsset('SEAB'); read('asset'); T.closeAsset();
  const all = [...new Set(Object.values(seen).flatMap(s => [...s]))].map(x => x.split('|'));
  assert.ok(all.length >= 5, JSON.stringify(all));
  for (const [to, sub] of all) {
    assert.match(to, /^(corrections|enquiries)@constraintiq\.uk$/);
    // corrections are about figures and owners; Pro, access and anything else go to enquiries, and say what they are about
    if (to.startsWith('enquiries')) assert.match(sub, /^ConstraintIQ( Pro)?: (enquiry|early access|register interest|ask for a demo)$/);
    else assert.ok(!sub || /^(Ownership correction: |ConstraintIQ: a correction$)/.test(sub), sub);
  }
  assert.match([...seen.home].join(), /enquiries@constraintiq\.uk\|ConstraintIQ Pro: early access/); assert.match([...seen.pro].join(), /enquiries@constraintiq\.uk\|ConstraintIQ Pro: register interest/);
  // in the code, only corrections use CONTACT
  const uses = html.split('\n').filter(l => /mailto:\$\{(?:esc\()?CONTACT/.test(l)); assert.ok(uses.length && uses.every(l => /ownCorrMail=|data-contact|ConstraintIQ: a correction/.test(l)), 'a commercial link uses the corrections address');
  assert.doesNotMatch(text($('#pgPro')), /corrections@/);
  assert.deepEqual(errors, []);
});

test('loading: words that say so get a turning ring and a notice that stays in view, and both go when it is done', async () => {
  const S = {}, hold = new Promise(r => S.go = r), {$, w, text, until, errors} = await openPage({wait: false, url: 'https://example.test/?p=forecasts', wrapFetch: f => async (u, i) => { await hold; return f(u, i); }}), D = w.document;
  const pill = $('#ldPill'), shown = () => [...D.querySelectorAll('.ldg')].filter(e => !e.closest('[hidden]'));
  await until(() => !pill.hidden);
  assert.match(text(pill), /^Loading .*…$/); assert.equal(text($('#ldSay')), 'Loading…');
  // the figures that wait for the day say so, rather than ask for one
  assert.match(text($('#fcBody .fcrisk')), /Loading the day…/); assert.doesNotMatch(text($('#fcBody .fcrisk')), /Load a day/);
  assert.ok(shown().some(e => e.closest('#fcBody')));
  S.go();
  await until(() => pill.hidden && !shown().length, 8000);
  assert.equal(text($('#ldSay')), 'Finished loading.');
  // new words anywhere on the page showing; words in a hidden page, or further into a sentence, don't count
  const p = D.createElement('p'); $('#fcBody').append(p); p.textContent = 'Adding up 3 days…';
  await until(() => !pill.hidden); assert.ok(p.classList.contains('ldg')); assert.equal(text(pill), 'Adding up 3 days…');
  p.textContent = 'Added up.'; await until(() => pill.hidden); assert.ok(!p.classList.contains('ldg'));
  p.textContent = 'Use the button while Loading… shows'; $('#pgAbout').append(Object.assign(D.createElement('p'), {textContent: 'Loading…'}));
  await new Promise(r => setTimeout(r, 150)); assert.ok(pill.hidden); assert.ok(!p.classList.contains('ldg'));
  assert.deepEqual(errors, []);
});

test('loading: when the day does not load, nothing goes on saying that it is loading', async () => {
  for (const p of ['forecasts', 'evidence', 'siting', 'guide', 'wind', 'overview', 'home', 'day']) {
    const {$, w, text, until} = await openPage({wait: false, url: 'https://example.test/?p=' + p, wrapFetch: () => async () => { throw new TypeError('Failed to fetch'); }});
    await until(() => /did not load|Could not load/.test($('#statusText').textContent), 8000);
    await new Promise(r => setTimeout(r, 150));
    assert.deepEqual([...w.document.querySelectorAll('.ldg')].filter(e => /day/.test(e.textContent)).map(e => e.id + ':' + text(e)), [], p);
    if (!$('#ldPill').hidden) assert.doesNotMatch(text($('#ldPill')), /\bday\b/, p);
  }
});

test('small print: no notes on how the page fetches or saves its data, and the welcome film keeps its date', async () => {
  const {$, w, text} = await openPage();
  w.document.querySelector('#side [data-key=home]').click();
  assert.match(text($('#hmFilm')), /Figures to \d+ \w+ \d{4}, may be revised\./);
  const seen = w.document.body.cloneNode(true);
  seen.querySelectorAll('script, style').forEach(e => e.remove());
  assert.doesNotMatch(seen.textContent, /Nothing downloads|nothing was fetched|not fetched again|about 7 MB/);
});

test('daily settlement on a phone: the parts after a section\'s main point are folded, and nothing is taken away', async () => {
  const {$, w, T, text, until, errors} = await openPage({costs: true, tariffs: true, url: 'https://example.test/?p=day'}), D = w.document;
  await until(() => $('#costBody .pf') && $('#tarBody .pf'), 5000);
  // every button names a part that is there, and everything a phone folds is in the page and shown on a wider screen
  const folds = [...D.querySelectorAll('#pgData [data-pf]')];
  assert.deepEqual(folds.map(b => b.dataset.pf).sort(), ['cost', 'csv', 'mapkey', 'mix', 'payback', 'spi', 'sys', 'tar']);
  for (const b of folds) {
    const el = D.getElementById(b.getAttribute('aria-controls')); assert.ok(el?.classList.contains('pf'), b.dataset.pf);
    assert.match(text(b), /^Show /); assert.equal(b.getAttribute('aria-expanded'), 'false'); assert.equal(b.nextElementSibling, el);
  }
  for (const id of ['cIc', 'cPrice', 'cMargin', 'cCi', 'mixTab', 'spiBody', 'mapKey', 'cTarU', 'cTarP']) assert.ok($('#' + id)?.closest('.pf'), id);
  for (const id of ['wf', 'cols', 'rank', 'map', 'cBatt', 'cMix', 'cWind', 'warns', 'cCost', 'finding']) assert.ok($('#' + id) && !$('#' + id).closest('.pf'), id + ' is not folded');
  for (const k of ['units', 'stations', 'owners', 'periods', 'trades']) assert.ok(D.querySelector(`#pgData [data-csv="${k}"]`), k + ' download');
  // only a phone's rules hide them
  const css = [...D.querySelectorAll('style')].map(s => s.textContent).join('\n'), wide = css.replace(/@media\([^)]*\)\{(?:[^{}]*\{[^{}]*\})*[^{}]*\}/g, '');
  assert.match(css, /\.pf:not\(\.open\)\{display:none\}/); assert.doesNotMatch(wide, /\.pf:not\(\.open\)\{display:none|\.pr[35]\)?:not\(\.open\)/); assert.match(wide, /\.pfb,\.prb\{display:none\}/);
  // open one, and it stays open when its section is drawn again
  const b = D.querySelector('[data-pf=cost]'); b.click();
  assert.equal(b.getAttribute('aria-expanded'), 'true'); assert.match(text(b), /^Hide why it matters/); assert.ok($('#pf-cost').classList.contains('open'));
  D.querySelector('[data-crange="30"]').click();
  assert.ok($('#pf-cost').classList.contains('open')); assert.match(text(D.querySelector('[data-pf=cost]')), /^Hide /);
  D.querySelector('[data-pf=cost]').click(); assert.ok(!$('#pf-cost').classList.contains('open')); assert.match(text(D.querySelector('[data-pf=cost]')), /^Show /);
  // a table's button counts the rows there are now, and is not there when they all fit
  const rows = $('#rank tbody').children.length, m = D.querySelector('[data-prb=rank]');
  assert.equal(m.hidden, rows <= 5); $('#rank tbody').innerHTML = '<tr><td>x</td></tr>'.repeat(9);
  await until(() => !m.hidden && text(m) === 'Show all 9', 1000);
  m.click(); assert.ok($('#rank').classList.contains('open')); assert.equal(text(m), 'Show fewer'); assert.equal(m.getAttribute('aria-expanded'), 'true');
  $('#rank tbody').innerHTML = '<tr><td>x</td></tr>'; await until(() => m.hidden, 1000);
  // a note on why has its button after a section is drawn again
  for (const p of D.querySelectorAll('#pgData p.why')) assert.ok(p.previousElementSibling?.classList.contains('whyt'), p.textContent.slice(0, 60));
  assert.deepEqual(errors, []);
});

test('page openings: every page opens in the same way, with one headline, and a picture only where it has data', async () => {
  const {w, $, T} = await openPage({url: 'https://example.test/?p=overview'});
  assert.equal($('#ccArt').innerHTML, '', 'no picture for a day with no money by half-hour');
  const OWN = {home: '#hmStage', day: '#finding', pro: 'h1', admin: '.ph'};   // pages with an opening of their own
  for (const a of w.document.querySelectorAll('#side a[data-key]')) {
    a.click(); const k = a.dataset.key; if (OWN[k]) continue;
    const pg = [...w.document.querySelectorAll('.content > *')].filter(e => !e.hidden && e.querySelector('.ph'));
    const head = [...pg.flatMap(e => [...e.querySelectorAll('.ph')])].filter(e => !e.closest('[hidden]') && (k === 'overview' ? e.closest('#ccTop') : !e.closest('#ccTop')));
    assert.ok(head.length >= 1, `${k} has an opening`);
    assert.equal(head[0].querySelectorAll('h1').length, 1, `${k}: one headline`);
    assert.ok(head[0].querySelector('h1').textContent.trim(), `${k}: the headline has words`);
    for (const art of head[0].querySelectorAll('.phart')) if (!art.hidden && art.innerHTML.trim()) {
      assert.ok(art.querySelector('svg'), `${k}: a picture`); assert.doesNotMatch(art.innerHTML, /NaN|undefined|Infinity/, k);
      assert.ok(art.querySelector('p')?.textContent.trim(), `${k}: the picture says what it shows`);
    }
  }
  // nothing to draw, nothing drawn
  assert.equal(T.phBars([], ['#fff'], 'x'), ''); assert.equal(T.phBars([[0], [NaN]], ['#fff'], 'x'), '');
  const b = T.phBars([[1, 1], [4, 0]], ['#fff', '#000'], 'What it shows'); assert.equal((b.match(/<rect/g) || []).length, 3); assert.match(b, /height="100\.00"/); assert.match(b, /<p>What it shows<\/p>/);
  assert.equal(T.phLine([], [], 'x'), '');
});

test('case study: the page matches data/case-seagreen.csv, and its figures are that file added up', async () => {
  const r = syncCase(); assert.equal(r.changed, false, 'run npm run case:sync'); assert.deepEqual(r.problems, []); assert.equal(r.n, 86);
  const rows = readFileSync(new URL('../data/case-seagreen.csv', import.meta.url), 'utf8').trim().split('\n').slice(1).map(l => l.split(',')), sum = i => rows.reduce((a, x) => a + (+x[i] || 0), 0);
  const {w, T, $, text, errors} = await openPage({url: 'https://example.test/?p=case'}), X = T.csData();
  assert.equal($('#pgCase').hidden, false); assert.equal(w.document.title, 'Case study · ConstraintIQ');
  const near = (a, b, d) => assert.ok(Math.abs(a - b) <= d, `${a} against ${b}`);
  assert.equal(X.N, rows.length); near(X.W, sum(2), 1200); near(X.S, sum(4), 1200); near(X.P, sum(6), 1200);
  assert.equal(T.CASE.paid[1], Math.round(sum(5)));
  // the limit from the north of Scotland to the central belt: half-hours at 95% or more, and the turn-down in them
  const L = rows.filter(x => +x[10] > 0), t = L.filter(x => +x[9] >= .95 * +x[10]), sg = l => l.reduce((a, x) => a + +x[4], 0);
  near(X.bn[1].all, t.length / L.length, 1e-6); near(X.bn[1].sg, sg(t) / sg(L), 1e-4);
  near(X.bins.reduce((a, b) => a + b.e, 0), 1, 1e-9);
  assert.match(text($('#pgCase h1')), /^64% of this wind farm/); assert.equal(X.days.at(-1).D, '2026-12-25');
  // the day the clocks went back has 50 half-hours, and its times repeat an hour
  const back = T.csDayRows('2026-10-25'); assert.equal(back.length, 50); assert.deepEqual([back[2].t, back[4].t, back[49].t], ['01:00', '01:00', '23:30']);
  assert.deepEqual(errors, []);
});

test('case study: the test of a fix never keeps more than was turned down, and the controls redraw it', async () => {
  const {w, T, $, text, errors} = await openPage({url: 'https://example.test/?p=case'}), X = T.csData(), run = T.csRun;
  assert.equal(run({}).all, 0);
  const g = run({g: 2}); assert.ok(Math.abs(g.all - X.w.reduce((a, v) => a + Math.min(v, 2000), 0) / X.w.reduce((a, v) => a + v, 0)) < 1e-9);
  assert.ok(Math.abs(run({g: 20}).all - 1) < 1e-9, 'enough room keeps all of it');
  assert.ok(Math.abs(run({g: 1, d: 1}).all - g.all) < 1e-9, 'a MW of demand does the work of a MW of room');
  const b2 = run({b: 2, h: 2}), b8 = run({b: 2, h: 8}); assert.ok(b2.all > 0 && b2.all < b8.all && b8.all < g.all);
  for (const [, , v] of T.CS_PRE) { const r = run(v); assert.ok(r.all > 0 && r.all <= 1 + 1e-9); }
  const big = () => text($('#csFix .csbig b')); assert.equal(big(), '58%');
  $('[data-cspre=g4]').click(); assert.equal(big(), '88%'); assert.equal($('[data-cspre=g4]').getAttribute('aria-pressed'), 'true'); assert.equal($('[data-cs=g]').value, '4');
  const s = $('[data-cs=g]'); s.value = '0'; s.dispatchEvent(new w.Event('input', {bubbles: true}));
  assert.equal($('[data-cs=g]'), s, 'a slider being dragged is not replaced'); assert.equal(big(), '0%'); assert.match(text($('.csout')), /this is what happened/);
  const d = $('#csDay'); d.value = '2026-10-25'; d.dispatchEvent(new w.Event('change', {bubbles: true})); assert.match(text($('#csDayT')), /^Sun, 25 Oct 2026: .* of 48 half-hours/);
  // every link on the page opens a page of the site, and the report has every standard part
  const L = [...w.document.querySelectorAll('#csBody .excards a')]; assert.equal(L.length, 4);
  for (const a of L) assert.ok($(`#side [data-key="${a.dataset.pgGo || a.dataset.hmgo}"]`), a.textContent);
  assert.deepEqual(Object.entries(T.repAudit(T.csReport())).filter(([, v]) => !v).map(([k]) => k), []);
  assert.deepEqual(errors, []);
});

test('plan against meter: a station\'s plan, NESO\'s instructions and its meter, settled days only, missing readings never zero', async () => {
  // Seabank 1 planned 100 MW (50 MWh a half-hour), was turned up 20 MWh and down 8 once a day, and metered 49; Seabank 2 has a reading of zero
  METER = {'T_SEAB-1': {mw: 100, met: 49, offer: 20, bid: -8}, 'T_SEAB-2': {mw: 60, met: 0}};
  try {
    const p = await openPage({url: 'https://example.test/?p=overview', wrapFetch: f => (url, init) => /reference\/bmunits/.test(url) ? Promise.resolve({ok: true, status: 200, json: async () => ({data: [...REF, {...REF[0], elexonBmUnit: 'T_SEAB-2', nationalGridBmUnit: 'SEAB-2'}]})}) : f(url, init)}), {w, T, $, text, until, errors} = p;
    T.openAsset('SEAB'); await until(() => !T.getAP().busy);
    const sec = () => $('#ap-pm').closest('section');
    assert.equal(T.PM.S.SEAB, undefined, 'nothing is asked for until the button is pressed');
    sec().querySelector('[data-pm]').click(); await until(() => T.PM.S.SEAB?.R || T.PM.S.SEAB?.err); assert.equal(T.PM.S.SEAB.err, undefined);
    const {R, L} = T.PM.S.SEAB, near = (a, b) => assert.ok(Math.abs(a - b) < 1e-6, `${a} is not ${b}`);
    // seven settled days, none from the early run
    assert.equal(L.length, 7); assert.ok(L.every(x => x[1] === 'SF')); assert.ok(L.at(-1)[0] <= new Date(Date.now() - 20 * 864e5).toISOString().slice(0, 10));
    near(R.T.plan, 7 * 48 * 50); near(R.T.up, 7 * 20); near(R.T.dn, -7 * 8); near(R.T.exp, 7 * (2400 + 12)); near(R.T.met, 7 * 48 * 49);
    near(R.T.miss, 7 * (47 + 13)); near(R.share, 60 / 2412); assert.equal(R.two, false);
    // the unit read as zero all day is left out of both sides, and named
    assert.equal(R.out.length, 7); assert.ok(R.out.every(x => x.u === 'T_SEAB-2'));
    const t = text(sec()); assert.match(t, /It planned 16,800 MWh\. NESO's instructions added 84 MWh net, leaving 16,884 MWh expected\. The meter read 16,464 MWh, 2\.5% less than expected\./);
    assert.match(t, /7 unit-days left out because the meter reading was zero all day although output was expected, so it may be missing \(T_SEAB-2\)/);
    assert.ok($('#cPm')); assert.ok($('#asset [data-ds=elx-meter]'));
    const rep = T.assetReport(T.assetProfile('SEAB'), null); assert.match(rep, /<h2>Planned and metered output<\/h2>/); assert.ok(Object.values(T.repAudit(rep)).every(Boolean));
    // no reading at all, or no plan: left out, never zero; a small plan with a zero reading is kept
    const F = {P: {'A|d|1': 9, 'B|d|1': 2, 'C|d|1': 7}, R: {'B|d|1': 0, 'D|d|1': 4}, O: {}, B: {}}, X = T.pmBuild(['A', 'B', 'C', 'D'], ['d'], F);
    assert.deepEqual([...X.out.map(x => x.u + ': ' + x.why)], ['A: no meter reading', 'C: no meter reading', 'D: no plan']); assert.equal(X.T.plan, 2); assert.equal(X.T.met, 0);
    assert.match(T.pmSay(T.pmBuild(['A'], ['d'], F)), /no plan and meter reading to compare/);
    assert.deepEqual(errors, []); w.close();
  } finally { METER = null; }
});

test('plan against meter: the largest batteries and wind farms on How we check figures, with a CSV, and a failure in words', async () => {
  METER = {'T_COALB-1': {mw: sp => sp <= 8 ? -100 : sp <= 14 ? 100 : 0, met: sp => sp <= 8 ? -52 : sp <= 14 ? 48 : 0}};
  try {
    const p = await openPage({url: 'https://example.test/?p=checks'}), {w, T, $, text, until, errors, blobText} = p;
    await until(() => $('#ck7')); assert.equal(T.PM.ck, null);
    $('[data-ckact=meter]').click(); await until(() => T.PM.ck && !T.PM.ck.busy); assert.equal(T.PM.ck.err, undefined);
    const x = T.PM.ck.batt.find(b => b.k === 'COALB'); assert.equal(T.PM.ck.batt.length, 1, 'only those with something to compare'); assert.ok(x.R.two);
    assert.deepEqual([x.R.T.eOut, x.R.T.eIn, x.R.T.mOut, x.R.T.mIn].map(Math.round), [2100, 2800, 2016, 2912]);
    const row = [...w.document.querySelectorAll('#ckPmB tbody tr')].find(r => r.querySelector('[data-asset=COALB]')); assert.deepEqual([...row.children].slice(1, 5).map(text), ['2,100', '2,016', '2,800', '2,912']);
    assert.equal(text($('#ckPmB')).includes('undefined'), false);
    $('[data-ckact=metercsv]').click(); const c = await blobText(); assert.match(c, /battery,COALB,.*,336,/); assert.match(c, /# Data status/);
    assert.deepEqual(errors, []); w.close();
    const q = await openPage({url: 'https://example.test/?p=checks', status: u => /B1610/.test(u) ? 404 : 200}); await q.until(() => q.$('#ck7'));
    q.$('[data-ckact=meter]').click(); await q.until(() => q.T.PM.ck?.err); assert.match(q.text(q.$('#ck7')), /The comparison did not load:/); assert.ok(!q.$('[data-ckact=meter]').disabled); q.w.close();
  } finally { METER = null; }
});

// what Elexon settled: 12 October 2026 has four runs, the day after only the early run, the third none
const SET_CSV = ['date,indicative,ii,sf,r1,r2,r3,rf,df', '2026-10-12,100000,130000,101000,104000,,,,', '2026-10-13,200000,,205000,,,,,', '2026-10-14,,90000,,,,,,', '# 2026 x', ''].join('\n');
const setFile = part => url => url.endsWith(part) ? SET_CSV : null;

test('settled totals: a settled day says so beside its early figure, and no station or owner figure is ever called settled', async () => {
  const p = await openPage({settled: true, text: setFile('/snapshots/settled.csv'), url: 'https://example.test/?date=2026-10-12'});
  const {T, $, w, text} = p, early = T.MODEL().cfOff + T.MODEL().cfBid;
  await p.until(() => /settled/i.test($('#setTab')?.textContent || ''));
  assert.deepEqual({...T.stOf('2026-10-12')}, {k: 'r1', v: 104000, r: T.ST.rows.get('2026-10-12')}, 'the latest billed run, never the interim one');
  assert.equal(T.stOf('2026-10-14'), null, 'an interim run is not a settled one');
  const rows = [...$('#setTab').querySelectorAll('tbody tr')].map(r => [...r.cells].map(c => text(c)));
  assert.equal(rows.length, 4);
  assert.match(rows[0][0], /^Early figure, used on this site INDICATIVE/); assert.equal(rows[0][2], '–');
  assert.match(rows[1][0], /^Interim run \(II\) INDICATIVE/); assert.match(rows[2][0], /^First bill \(SF\) SETTLED/); assert.match(rows[3][0], /^First update \(R1\) SETTLED/);
  assert.equal(rows[3][1], '£104k'); assert.ok(Number.isFinite(early));
  assert.match(text($('#ccStatus')), /SETTLED The day's net Balancing Mechanism cost: £104k in Elexon's first update \(R1\).*Station and owner figures are not settled/);
  assert.match(text($('#ccMeta')), /Settled Balancing Mechanism net: £104k/);
  assert.match(text($('#findDq')), /INDICATIVE.*SETTLED · day's net £104k/);
  // only the day's total carries the label
  const where = [...w.document.querySelectorAll('.dq-settled')].map(e => e.closest('#setSec,#ccStatus,#findDq,#ckBody,#prodBody,#dqLeg,.dqleg')?.id ?? e.closest('section')?.id);
  assert.ok(where.length); for (const x of where) assert.ok(x != null && !['rankSec', 'ownSec', 'moneySec', 'battSec', 'ccKpis'].includes(x), String(x));
  assert.ok($('#setSec [data-prod=settled]'), 'a link to the data');
  // Compare days: a column of its own, and a day not billed yet says so rather than £0
  $('#cFrom').value = '2026-10-12'; $('#cTo').value = '2026-10-14';
  $('#cmpForm').dispatchEvent(new w.Event('submit', {cancelable: true}));
  await p.until(() => !$('#cmpGo').disabled);
  const tr = [...w.document.querySelectorAll('#cmp tbody tr')], th = [...w.document.querySelectorAll('#cmp thead th')].map(e => text(e)), at = th.findIndex(h => /Settled BM net/.test(h));
  assert.ok(at > 0);
  const col = Object.fromEntries(tr.filter(r => r.cells.length === th.length).map(r => [text(r.cells[0]), text(r.cells[at])]));
  assert.deepEqual(Object.values(col).sort(), ['none', '£104k R1', '£205k SF']);
  assert.deepEqual(p.errors, []);
});

test('settled totals: How we check figures adds up only days with both figures, and the data product keeps gaps blank', async () => {
  const p = await openPage({settled: true, text: setFile('/main/data/settled.csv'), url: 'https://example.test/?p=checks'}), {T, $, text} = p;
  await p.until(() => $('#ckSet'));
  const X = T.stSum(); assert.deepEqual([X.n, X.ind, X.sf, X.med, X.mx.r.D], [2, 300000, 306000, 3000, '2026-10-13']);
  assert.match(text($('#ck8')), /Over 2 days, this site's early figures came to £300k\. Elexon's first bills for the same days came to £306k, a difference of 2\.0%/);
  const mv = T.stMoves(); assert.equal(mv.length, 1); assert.deepEqual([mv[0].p, mv[0].k, mv[0].n, mv[0].med], ['sf', 'r1', 1, 3000]);
  $('[data-ckact=setcsv]').click(); const c = await p.blobText();
  assert.match(c, /2026-10-12,100000,101000,1000/); assert.match(c, /2026-10-13,200000,205000,5000/); assert.doesNotMatch(c, /2026-10-14,/);
  const pr = T.PRODUCTS.find(x => x.id === 'settled'), d = pr.detail.rows();
  assert.equal(d.length, 3); assert.equal(d[2].sf_net_gbp, null); assert.equal(d[2].early_net_gbp, null);
  assert.deepEqual([...pr.summary.rows()].map(r => ({...r})), [{month: '2026-10', days: 2, early_net_gbp: 300000, sf_net_gbp: 306000, difference_gbp: 6000}]);
  assert.deepEqual(p.errors, []);
});

test('settled totals: a new day says it is not settled yet, and a failed load says so and can be tried again', async () => {
  const p = await openPage({settled: true, text: () => null});
  assert.match(p.text(p.$('#setBody')), /Not settled yet: Elexon's first bill for a day comes about three weeks after it/);
  assert.equal(p.$('#pgData .dq-settled'), null);
  const q = await openPage({settled: true, text: () => null, url: 'https://example.test/?date=2026-10-12'});
  await q.until(() => q.T.ST.err);
  assert.match(q.text(q.$('#setBody')), /The settled total did not load/); assert.equal(q.$('#setTab'), null);
  assert.doesNotMatch(q.text(q.$('#setBody')), /undefined|NaN/);
});

/* ---------- money sums, each against an answer worked out by hand ---------- */
// Breaking 30 sums on purpose (29 December 2026) showed the tests missed 20. Each is pinned below; the working is in the comments.
const close = (a, b, m) => assert.ok(Math.abs(a - b) < 1e-6 * Math.max(1, Math.abs(b)), `${m}: ${a} against ${b}`);

test('hand-worked: the average market price is weighted by volume', async () => {
  const {T, w} = await openPage(), D = '2026-11-10', mid = (settlementPeriod, price, volume, dataProvider = 'APXMIDP') => ({settlementDate: D, settlementPeriod, price, volume, dataProvider});
  const raw = {stack: [], cfO: [], cfB: [], sp: [], dis: [], fuel: [], wf: [], dem: [], lolp: [], warn: [],
    mid: [mid(1, 50, 100), mid(2, 90, 300), mid(3, 999, 0), mid(4, 500, 100, 'N2EXMIDP')]};
  // (£50 × 100 + £90 × 300) ÷ 400 = £32,000 ÷ 400 = £80; the plain average of the two would be £70
  close(T.compute(D, raw, T.buildRef([])).midAvg, 80, 'market index average');
  w.close();
});

test('hand-worked: a day\'s balancing cost per home, on the guide, the Command Centre, the My bill view and the day pages', async () => {
  // system prices for all 48 half-hours, as Elexon sends them: they give the day its length (the fake day alone stops at half-hour 20)
  const D = '2026-12-10', sp = Array.from({length: 48}, (_, i) => ({settlementDate: D, settlementPeriod: i + 1, startTime: new Date(Date.parse(D + 'T00:00Z') + i * 18e5).toISOString(), systemBuyPrice: 80, systemSellPrice: 80}));
  const {T, $, w, text} = await openPage({url: 'https://example.test/?date=' + D, wrapFetch: f => (url, init) => /system-prices/.test(url) ? Promise.resolve({ok: true, status: 200, json: async () => ({data: sp})}) : f(url, init)}), M = T.MODEL();
  assert.equal(M.D, D); assert.equal(M.rows.length, 48);
  // Offers £10m + £0.1m + £0.5m + £0.2m + £0.03m = £10.83m; bids −£0.4m − £0.01m − £0.02m − £0.6m = −£1.03m; trades £0.1m: £9.9m.
  // Demand 25,000 MW for 48 half-hours = 600,000 MWh, so £9.9m ÷ 600,000 = £16.50/MWh.
  // A home using 2,920 kWh a year uses 8 kWh a day: 0.008 MWh × £16.50 = 13.2p.
  $('#gKwh').value = '2920'; $('#gKwh').dispatchEvent(new w.Event('input', {bubbles: true}));
  const F = T.ccFacts(M); close(F.total, 9.9e6, 'the day'); close(F.perMWh, 16.5, 'Command Centre, £/MWh'); close(F.home, 0.132, 'Command Centre, per home');
  const S = T.daySnap(M); assert.equal(S.demGWh, 600); assert.equal(S.perMWh, 16.5);
  const g = text($('#gDay')); assert.match(g, /came to £9\.90m net/); assert.match(g, /the 600 GWh/); assert.match(g, /about £16\.50 per MWh/); assert.match(g, /(£0\.13|13p|13\.2p)\s?for that day/);
  assert.match(T.lensFigs(M, 'home')[0][1], /^(£0\.13|13p|13\.2p)$/);
  w.close();
});

test('hand-worked: NESO\'s cost per MWh, over whole days with demand, against the BSUoS rate since it began, with VAT', async () => {
  const day = (D, tot, dem) => ({D, c: [0, 0, 0, tot, 0, 0], tot, n: 48, dem, k: null});
  const {T, w, $} = await openPage(), C = T.COSTS;
  C.tar = [{from: '2026-10-01', to: '2027-03-31', rate: 12.49, pub: 'Final'}];
  C.d = [day('2026-09-30', 90e6, 1e6), day('2026-10-01', 10e6, 1e6), day('2026-10-02', 20e6, 5e5), day('2026-10-03', 60e6, NaN)];
  // The rate began on 1 October: (£10m + £20m) ÷ 1.5m MWh = £20/MWh. 30 September is before it; 3 October has no demand yet
  const G = T.costGauge(); assert.equal(G.days, 2); close(G.perMWh, 20, 'since the rate began');
  // All four days: £180m in all, but per MWh only the three with demand: £120m ÷ 2.5m = £48
  const S = T.costSpan(30); assert.equal(S.days, 4); close(S.tot, 180e6, 'total'); close(S.perMWh, 48, 'per MWh');
  // A home using 2,500 kWh: 2.5 × £48 = £120 a year, and £144 with VAT at 20% (made up, so the test works while the real rate is 0%)
  $('#gKwh').value = '2500';
  T.ELEC_VAT.unshift({from: '2000-01-01', to: '2100-01-01', r: 0, basis: 'law'}); close(T.costSpan(30).home, 120, 'no VAT');
  T.ELEC_VAT[0].r = 0.2; close(T.costSpan(30).home, 144, 'with VAT');
  w.close();
});

test('hand-worked: a day NESO has only partly published is left out of the balancing costs', async () => {
  // the last day has 45 of its 48 half-hours: the least a whole day can have is 46, when the clocks go forward
  const last = COST_DAYS.at(-1), part = COST_DAYS.at(-2);
  const p = await openPage({costs: true, wrapFetch: f => async (url, init) => {
    const r = await f(url, init); if (!decodeURIComponent(url).includes('SETT_DATE')) return r;
    const j = await r.json(); for (const x of j.result.records) x.n = x.d === last ? 45 : x.d === part ? 46 : 48;
    return {ok: true, status: 200, json: async () => j};
  }});
  await p.until(() => p.T.COSTS.d); assert.equal(p.T.COSTS.d.length, 399); assert.equal(p.T.COSTS.d.at(-1).D, part);
  p.w.close();
});

test('hand-worked: battery revenue split between co-owners, and the hours each reserve service is paid for', async () => {
  const {T, w} = await openPage();
  // One battery of 100 MW held 60/40, £10,000 in 73 days (five to the year); one of 50 MW all Alpha's, £2,000
  const cov = {complete: true}, X = {yr: 5, list: [
    {mw: 100, bm: 1000, anc: 4000, ws: 5000, total: 10000, cov, owners: [{o: 'Alpha', s: .6}, {o: 'Beta', s: .4}]},
    {mw: 50, bm: 500, anc: 500, ws: 1000, total: 2000, cov, owners: [{o: 'Alpha', s: 1}]}]};
  const G = Object.fromEntries(T.brGroups(X, 'owner').map(g => [g.group, g])), is = (g, o) => { for (const k in o) close(g[k], o[k], `${g.group} ${k}`); };
  // Alpha: 60 + 50 = 110 MW, £6,000 + £2,000 = £8,000, × 5 ÷ 110 = £363.64 per MW a year. Beta: 40 MW, £4,000, × 5 ÷ 40 = £500
  is(G.Alpha, {n: 2, mw: 110, bm: 1100, anc: 2900, ws: 4000, total: 8000, permw: 40000 / 110});
  is(G.Beta, {n: 1, mw: 40, bm: 400, anc: 1600, ws: 2000, total: 4000, permw: 500});
  // NESO's results are MW × £/MW/h. Response is bought in four-hour blocks, each reserve by the half-hour:
  // £100 × 4 = £400; quick £200 × ½ = £100; slow £300 × ½ = £150; balancing £500 × ½ = £250; £900 in all
  const D = '2026-12-01', r = (s, v) => ({u: 'COALB-1', s, d: D, v, n: 0, p: 'x', pr: s === 'Response' ? 'Dynamic Containment LF' : s});
  const c = T.brBuild([D], {[D]: {st: {}}}, null, [r('Response', 100), r('Quick Reserve', 200), r('Slow Reserve', 300), r('Balancing Reserve', 500)]).list[0];
  assert.deepEqual([c.svc.dc, c.svc.qr, c.svc.sr, c.svc.br, c.res, c.anc, c.total], [400, 100, 150, 250, 500, 900, 900]);
  // A region over 73 days: two batteries, 40 MW and £800 in all, × 5 ÷ 40 = £100 per MW a year
  T.BR.X = {a: D, b: D, yr: 5, ws: true, anc: true, list: [{reg: '_N', mw: 10, bm: 40, anc: 60, ws: 100, total: 200, permw: 100}, {reg: '_N', mw: 30, bm: 120, anc: 180, ws: 300, total: 600, permw: 100}, {reg: '_P', mw: 5, bm: 9e5, anc: 0, ws: 0, total: 9e5, permw: 9e5}]};
  const R = T.regScreen(T.siting(T.sitSource()), '_N').rev;
  assert.equal(R.mw, 40); close(R.bm, 20, 'BM'); close(R.anc, 30, 'response and reserve'); close(R.wsv, 50, 'wholesale'); close(R.all, 100, 'region per MW a year');
  w.close();
});

test('hand-worked: battery revenue takes a ramp at its average, and Elexon\'s latest run at a shared site', async () => {
  BR_CF = {offer: {}, bid: {}};
  REF.push({elexonBmUnit: 'T_COALB-9', nationalGridBmUnit: 'COALB-9', bmUnitName: 'Coalburn gas', fuelType: 'CCGT', leadPartyName: 'Gas Co', transmissionLossFactor: 0.98, gspGroupId: '_N', interconnectorId: null, bmUnitType: 'T'});
  try {
    const D = '2026-12-01', json = data => ({ok: true, status: 200, json: async () => ({data})});
    const cf = (createdDateTime, totalCashflow) => ({bmUnit: 'T_COALB-1', settlementDate: D, settlementPeriod: 20, createdDateTime, totalCashflow});
    const p = await openPage({battrev: 'fail', wrapFetch: f => async (url, init) => {
      if (/\/datasets\/PN\/stream/.test(url)) return json(!url.includes('T_COALB-1') ? [] : [
        {bmUnit: 'T_COALB-1', settlementDate: D, settlementPeriod: 10, timeFrom: D + 'T04:30:00Z', timeTo: D + 'T05:00:00Z', levelFrom: 0, levelTo: 100},
        {bmUnit: 'T_COALB-1', settlementDate: D, settlementPeriod: 11, timeFrom: D + 'T05:00:00Z', timeTo: D + 'T05:15:00Z', levelFrom: 100, levelTo: -20}]);
      // the same half-hour from three runs, the latest in the middle: only the latest counts
      if (/cashflows\/all\/offer\/2026-12-01\?/.test(url)) return json([cf('2026-12-02T01:00:00Z', 700), cf('2026-12-03T01:00:00Z', 1000), cf('2026-12-01T01:00:00Z', 400)]);
      if (/cashflows\/all\/bid\/2026-12-01\?/.test(url)) return json([cf('2026-12-03T01:00:00Z', -250), cf('2026-12-02T01:00:00Z', -90)]);
      return f(url, init);
    }});
    const W = await p.T.brWsDay(D), [exp, imp, gbp] = W.st.COALB;
    // 0 to 100 MW over half an hour: 50 MW × ½ h = 25 MWh. 100 to −20 MW over a quarter: 40 MW × ¼ h = 10 MWh. Both at £80
    close(exp, 35, 'MWh out'); assert.equal(imp, 0); close(gbp, 2800, '£');
    await p.T.loadBr(D, D);
    const c = p.T.BR.X.list.find(x => x.key === 'COALB'); assert.equal(c.off, 1000); assert.equal(c.bid, -250); assert.equal(c.bm, 750);
    p.w.close();
  } finally { BR_CF = null; REF.pop(); }
});

test('hand-worked: north and south leave interconnectors out, and high prices are split by stake', async () => {
  const {T, w} = await openPage(), u = (region, fuel, offCF, bidCF) => ({station: 'NOSUCH', region, fuel, offCF, bidCF});
  // Scotland: £500 + £300 paid to turn down (the £200 paid back is not taken off). England and Wales: £700 to turn up. Links: none of it
  const N = T.evNorthSouth({units: [u('_N', 'Wind', 0, 500), u('_P', 'Wind', 50, 300), u('_P', 'Wind', 0, -200), u('_N', 'Interconnector', 0, 9000), u('_C', 'Gas (CCGT)', 700, -10), u('_J', 'Interconnector', 8000, 0)]});
  assert.deepEqual([N.down, N.up, N.downN], [800, 700, 2]);
  // Seabank (half SSE, half CK Infrastructure) at £300 against a £50 market is 6 times it: £1m, so £0.5m each. Didcot at £60 is not counted
  const M = T.MODEL(); M.midAvg = 50; M.cfOff = 4e6;
  for (const s of M.stations) { s.price = s.key === 'SEAB' ? 300 : 60; if (s.key === 'SEAB') s.off = 1e6; }
  const txt = JSON.stringify(T.evFindings(T.evSpan()));
  assert.match(txt, /SSE[^£]*£(0\.50m|500k)/); assert.match(txt, /CK Infrastructure group[^£]*£(0\.50m|500k)/);
  w.close();
});

test('hand-worked: Agile\'s evening peak is 16:00 to 19:00, and gas link averages are weighted by half-hours', async () => {
  const {T, w} = await openPage();
  // 10p all day, 40p in the six half-hours from 16:00 to 18:30, then 100p at 19:00 and 19:30, which are outside the peak
  const rows = Array.from({length: 48}, (_, i) => ({sp: i + 1, t: `${String(i >> 1).padStart(2, '0')}:${i % 2 ? '30' : '00'}`, p: i >= 32 && i < 38 ? 40 : i === 38 || i === 39 ? 100 : 10}));
  // the day: (40 × 10p + 6 × 40p + 2 × 100p) ÷ 48 = 840p ÷ 48 = 17.5p
  const t = T.agilePoints({rows: []}, {rows}, null).join(' '); assert.match(t, /averaged 17\.50p\/kWh/); assert.match(t, /The 16:00–19:00 peak averaged 40\.00p/);
  // a whole day at £100 and one with 16 half-hours at £40: (48 × 100 + 16 × 40) ÷ 64 = £85, not £70; gas (48 × 30 + 16 × 50) ÷ 64 = £35
  const d = (D, n, p, g, b54, b50) => ({D, n, p, g, b54, b50, wind: 0, gmw: 5000, gen: 20000, imp: 0});
  const S = T.glSum([d('2026-12-01', 48, 100, 30, 12, 6), d('2026-12-02', 16, 40, 50, 4, 2), d('2026-12-03', 48, 999, NaN, 48, 48)], 54);
  assert.equal(S.days, 2); assert.equal(S.n, 64); close(S.p, 85, 'power'); close(S.g, 35, 'gas'); close(S.cheap, 16 / 64, 'too cheap'); close(S.gas, .25, 'gas share');
  w.close();
});

test('bill outlook: this year is Ofgem\'s cap, later years follow hand-worked sums, and the choices move what they say', async () => {
  const p = await openPage({url: 'https://constraintiq.uk/?p=bills'}), {$, T, text, until, errors, w} = p, close = (a, b, d, m) => assert.ok(Math.abs(a - b) <= d, `${m}: ${a} against ${b}`);
  await until(() => $('#blBody .blt')); const run = o => T.billRun({c: 'mid', kwh: 2500, cash: true, ...o}), M = run({}), X = r => r.items, cap = readFileSync(new URL('../data/pricecap.csv', import.meta.url), 'utf8');
  // each quarter's parts at typical use add up to the price cap's own bill, before VAT
  const B = T.BILLS.base, head = cap.split(/\r?\n/)[0].split(','), col = n => head.indexOf(n);
  ['2026-07-01', '2026-10-01', '2027-01-01'].forEach((D, i) => { const r = cap.split(/\r?\n/).map(l => l.split(',')).find(l => l[0] === D && l[2] === 'dd' && l[3] === 'elec');
    const sum = Object.keys(B).filter(k => k !== 'index').reduce((s, k) => s + (B[k].f ? B[k].f[i + 1] : 0) + B[k].m[i + 1] * 2.5, 0); close(sum, r[col('bill_gbp')] - r[col('vat_gbp')], .5, `cap from ${D}`); });
  // 2027/28: wholesale = £137.95 × (Ofgem's cost ÷ index), weighted by a home's use in each quarter
  const W = [.22, .214, .279, .287], q = a => a.reduce((s, v, i) => s + v * W[i], 0), lift = q([93.13, 111.55, 120.45, 158.93]) / q([76.6, 91.75, 99.15, 130.83]);
  close(X(M[1]).wholesale, 137.95 * lift * 2.5, .05, 'wholesale 2027/28'); close(X(M[2]).wholesale, 70 * lift * 2.5, .05, 'wholesale 2028/29');
  // the national grid: 27.5932p a day for 366 days, plus the part charged by use
  close(X(M[1]).transmission, .275932 * 366 + .755 * 2.5, .05, 'transmission 2027/28');
  // balancing 2027/28: £33.07 for 43.4% of use and £28.75 for 56.6%, raised for losses by Ofgem's 15.556 and 14.130 against 13.74 and 12.49
  const loss = q([15.556, 15.556, 14.13, 14.13]) / q([13.74, 13.74, 12.49, 12.49]), bal = (33.07 * .434 + 28.75 * .566) * loss * 2.5;
  close(X(M[1]).cons + X(M[1]).balother, bal, .01, 'balancing 2027/28'); close(X(M[1]).cons / bal, 3595.6 / (3595.6 + 1141.2 + 985.2 + 2403.6 + 52), 1e-5, 'share that is constraints');
  // Sizewell C in 2031/32: £1.849bn over 262.7 TWh
  close(X(M[5]).rab, 1.849e3 / 262.7 * loss * 2.5, .01, 'Sizewell C'); assert.ok(M.every(r => X(r).rab >= X(M[0]).rab - 1e-9), 'never below today\'s levy');
  // constraints 2030/31: three quarters of 2030 and one of 2031, from 2025 prices
  const c30 = 1.031 * 1.034 * 1.021 * 1.021 * 1.02, c31 = c30 * 1.02;
  close(X(M[4]).cons, (6.9 * c30 * .75 + 1.9 * c31 * .25) * 1e3 / 266.71 * loss * 2.5, .01, 'constraints 2030/31');
  // high gas from 2028/29: £2 on power for £1 on gas, and contracts pay back
  const H = run({c: 'high'}), g = 1.034 * 1.031 * 1.034 * 1.021 * (122 * .75 + 121 * 1.021 * .25); close(H[2].price, 70 + 2 * (g - 70) / 2.93071, .01, 'high price');
  close(X(M[2]).cfd - X(H[2]).cfd, 84.3 * (H[2].price - 70) / 262.7 * loss * 2.5, .01, 'contracts move the other way');
  // the choices
  const S = run({spread: true}); close((X(M[1]).balother - X(S[1]).balother) , 2403.6 * .8 / 266.71 * loss * 2.5, .01, 'spread'); close(X(S[3]).balother - X(M[3]).balother, 2403.6 / 5 / 266.71 * loss * 2.5, .01, 'spread later');
  const L = run({late: true}); assert.deepEqual(L.slice(0, 4).map(r => r.bill), M.slice(0, 4).map(r => r.bill)); close(X(L[5]).cons, (6.9 * c31 * .75 + 1.9 * c31 * 1.02 * .25) * 1e3 / 266.71 * loss * 2.5, .01, 'a year late');
  close(X(M[3]).ro / X(run({ro: true})[3]).ro, 4, 1e-9, 'taxpayers\' three quarters'); assert.equal(run({w: 100})[1].bill, M[1].bill); assert.equal(run({w: 100})[2].price, 100);
  for (const r of [...M, ...H]) { close(Object.values(r.parts).reduce((a, v) => a + v, 0), r.bill, 1e-6, 'parts add up'); assert.ok(Object.values(r.items).every(isFinite)); }
  close(run({cash: false})[2].bill, M[2].bill / (1.031 * 1.02), 1e-6, '2026/27 money');
  // the page: a choice redraws it, goes in the link and keeps the focus
  assert.match(text($('#blBody h1')), /electricity bill to 2031\/32/); assert.match(text($('#blBody')), /An illustration, not a forecast/); assert.match(text($('#blBody')), /What is missing/);
  $('#blBody [data-blc=high]').click(); assert.match(w.location.search, /case=high/); assert.equal(w.document.activeElement.dataset.blc, 'high');
  const l = $('[data-bl=late]'); l.checked = true; l.dispatchEvent(new w.Event('change', {bubbles: true})); assert.match(w.location.search, /with=late/); assert.match(text($('#blBody')), /grid upgrades a year late/);
  const rng = $('#blW'); rng.value = '100'; rng.dispatchEvent(new w.Event('change', {bubbles: true})); assert.match(w.location.search, /power=100/); $('[data-blw]').click(); assert.doesNotMatch(w.location.search, /power=/);
  for (const [k, ok] of Object.entries(T.repAudit(T.blReport()))) assert.ok(ok, k); assert.ok(!/<script/.test(T.blReport()));
  const P = T.PRODUCTS.find(x => x.id === 'bills'); assert.equal(P.summary.rows().length, 96); assert.ok(P.detail.rows().every(r => isFinite(r.value)));
  assert.deepEqual(errors, []); w.close();
  const z = await openPage({url: 'https://constraintiq.uk/?p=bills&case=low&power=9999&with=spread.nonsense&money=cash'}); assert.deepEqual({...z.T.BO}, {c: 'low', cash: true, w: null, spread: true, late: false, ro: false}); z.w.close();
});

test('bill outlook: the figures in the page match data/bills.csv, and every one has a source', () => {
  const r = syncBills(); assert.equal(r.changed, false, 'run npm run bills:sync'); assert.deepEqual(r.problems, []);
});
