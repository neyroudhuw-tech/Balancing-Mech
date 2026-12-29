// What wind farms on Contracts for Difference were paid, or paid back, day by day, beside what NESO paid them to turn down:
// cfd.json on the `snapshots` branch, for the Wind subsidies page (.github/workflows/snapshot.yml runs this last).
//
//   node scripts/cfd-daily.mjs <cfd.json> [folder of saved days]
//
// The contract payments are the Low Carbon Contracts Company's (LCCC), read through its data portal's API under the Open
// Government Licence: one figure per contract per day, about two weeks behind. LCCC also publishes which balancing units
// each contract covers, so the match is by unit and not by name. A contract that has not started has no payments and often
// no units listed yet: BY_NAME ties those to a wind farm by name. Wind turned down is Elexon's accepted bids (MWh) and bid
// cashflows (£, above zero when NESO paid), by unit, from the saved days (full/<date>.json and ref.json in the folder).
// Only days with both are kept. Wind farms on neither list have no contract with LCCC: most older ones are on the
// Renewables Obligation, which is not in this file. When LCCC has changed nothing, its part is not fetched again.
import {readFileSync, writeFileSync, existsSync, readdirSync} from 'node:fs';
import {dirname, join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {warn} from './snapshot-daily.mjs';

export const V = 1, FROM = '2026-10-01';
const API = 'https://dp.lowcarboncontracts.uk/api/3/action';
const SETS = {pay: 'actual-cfd-generation-and-avoided-ghg-emissions', units: 'cfd-to-bm-unit-mapping', list: 'cfd-contract-portfolio-status'};
// contracts signed for a wind farm that already generates, where LCCC lists no unit: [start of the contract's id, the units]
export const BY_NAME = [['AR3-SEW-', /^T_SGRWO-/], ['AR4-MRY-', /^T_MOWWO-/], ['AR4-VWF-', /^T_VKNGW-/], ['AR5-VWA-', /^T_VKNGW-/], ['AR4-NKE-', /^T_NOKYW-/],
  ['AR3-DP1-', /^T_DBAWO-/], ['AR3-DP2-', /^T_DBBWO-/], ['AR3-DP3-', /^T_DBCWO-/], ['AR4-HRN-', /^T_HOWCO-/], ['AR6-HP[TRO]-|AR6-HOP-', /^T_HOWCO-/], ['AR4-EAS-', /^T_EACWO-/], ['AR5-CIW-', /^E_CMSTW-2$/]];
// plain names where LCCC's is a phase, a company or a short form
const NAMES = [[/^Moray Offshore Windfarm \(East\)/, 'Moray East'], [/^Moray West/, 'Moray West'], [/^Beatrice/, 'Beatrice'], [/^EA ?1/, 'East Anglia One'], [/^EA ?3/, 'East Anglia Three'], [/^Hornsea Offshore Wind Farm/, 'Hornsea 1'],
  [/^Hornsea Project 2/, 'Hornsea 2'], [/^Hornsea Project Three/, 'Hornsea 3'], [/^Neart/, 'Neart na Gaoithe'], [/^Crystal Rig IV/, 'Crystal Rig IV'], [/^Viking/, 'Viking'], [/^North Kyle/, 'North Kyle'], [/^Kilgallioch/, 'Kilgallioch extension'], [/^Camster II/, 'Camster II'],
  [/^Dogger Bank ([ABC])\b.*/, 'Dogger Bank $1']];
export function plainName(n) {
  for (const [r, s] of NAMES) if (r.test(n)) return s.includes('$1') ? n.replace(r, s) : s;
  return n.replace(/\s*-\s*AR\d.*$/, '').replace(/\s*\(?Phase \d+\)?/, '').replace(/\b(Offshore |Community )?Wind ?farm\b|\b(Limited|Ltd)\b|\brepowering\b/gi, '').replace(/\s+/g, ' ').trim();
}
const num = v => v === '' || v == null ? NaN : +v, day = s => String(s).slice(0, 10), r1 = v => Math.round(v * 10) / 10, r2 = v => Math.round(v * 100) / 100;
export const stationKey = ngu => String(ngu).replace(/[-_]?\d+[A-Z]?$/, '') || ngu; // as in app/index.html

// LCCC's payments by contract and day, wind only: {id: {day: {g MWh, p £, s strike, m that day's average market reference price}}}
export function payments(rows) {
  const out = {};
  for (const r of rows) {
    if (!/wind/i.test(r.Technology)) continue;
    const g = num(r.CFD_Generation_MWh), p = num(r.CFD_Payments_GBP), D = day(r.Settlement_Date);
    if (!isFinite(g) || !isFinite(p) || !/^\d{4}-\d\d-\d\d$/.test(D)) continue;
    const c = out[r.CfD_ID] ||= {}; if (c[D]) throw new Error(`two payments for ${r.CfD_ID} on ${D}`);
    c[D] = {g, p, s: num(r.Strike_Price_GBP_Per_MWh), m: num(r.Market_Reference_Price_GBP_Per_MWh)};
  }
  return out;
}
// every wind contract since the scheme began, by month: [month, £ paid to farms, £ paid back, MWh, days]. A contract's day is one or the other.
export function byMonth(pay) {
  const m = {};
  for (const c of Object.values(pay)) for (const [D, x] of Object.entries(c)) { const o = m[D.slice(0, 7)] ||= [0, 0, 0, new Set()]; o[x.p > 0 ? 0 : 1] += x.p; o[2] += x.g; o[3].add(D); }
  return Object.keys(m).sort().map(k => [k, Math.round(m[k][0]), Math.round(m[k][1]), Math.round(m[k][2]), m[k][3].size]);
}
// what wind units were turned down by in a saved day: {unit: [MWh, £]}
export function turnedDown(full, isWind) {
  const o = {}, at = u => o[u] ||= [0, 0];
  for (const [offer, , u, a] of full.stack) if (!offer && isWind(u)) for (let i = 1; i < a.length; i += 3) at(u)[0] -= a[i];
  for (const [u, a] of Object.entries(full.cfB)) if (isWind(u)) for (let i = 2; i < a.length; i += 2) at(u)[1] += a[i];
  return o;
}
// contracts grouped into wind farms, by the station their units belong to: {live, signed} of {k, n, ids, mw, start, units}
export function farms(list, units, pay, ref, from, to) {
  const known = new Map(ref.map(r => [r[0], stationKey(r[1] || r[0])])), G = [];
  for (const c of list) {
    if (!/wind/i.test(c.Technology_Type) || c.Status === 'Terminated') continue;
    const id = c.CFD_ID, live = Object.keys(pay[id] || {}).some(D => D >= from && D <= to);
    const over = units.filter(u => u.CFD_Id === id && known.has(u.BMU_Id) && (live ? day(u.Effective_From) <= to && (!u.Effective_date_to || day(u.Effective_date_to) >= from) : true)).map(u => u.BMU_Id);
    const hand = !over.length && !live && BY_NAME.find(([p]) => new RegExp('^(' + p + ')').test(id));
    const us = hand ? [...known.keys()].filter(u => u && hand[1].test(u)) : over;
    if (!live && !us.length) continue; // not built, or generating under no unit of its own
    const keys = [...new Set(us.map(u => known.get(u)))], n = plainName(c.Name_of_CFD_Unit);
    const f = {live, keys, n, ids: [id], mw: num(c.Maximum_Contract_Capacity_MW) || 0, start: c.Expected_Start_Date ? day(c.Expected_Start_Date) : '', units: us, t: c.Technology_Type, named: !!hand};
    // phases of one farm share a station, or a name where they have no unit of their own
    const same = G.find(x => x.live === live && (keys.length ? x.keys.some(k => keys.includes(k)) : !x.keys.length && x.n === n));
    if (same) { same.keys = [...new Set([...same.keys, ...keys])]; same.ids.push(id); same.mw += f.mw; same.units = [...new Set([...same.units, ...us])]; if (f.start && (!same.start || f.start < same.start)) same.start = f.start; }
    else G.push(f);
  }
  return {live: G.filter(x => x.live), signed: G.filter(x => !x.live)};
}
// one farm's days: [day, contract MWh, £ (below zero when the farm paid back), the contract's £/MWh that day, MWh turned down, £ from NESO]
// The rate is the payment over the MWh. With nothing generated under the contract it is the strike price less the day's average market price.
export function farmDays(f, pay, days, down) {
  return days.map(D => {
    const X = f.ids.map(id => pay[id]?.[D]).filter(Boolean), g = X.reduce((a, x) => a + x.g, 0), p = X.reduce((a, x) => a + x.p, 0);
    const Y = X.filter(x => isFinite(x.s) && isFinite(x.m)), rate = g > 1 ? p / g : Y.length ? Y.reduce((a, x) => a + x.s - x.m, 0) / Y.length : null;
    const d = f.units.reduce((a, u) => { const x = down[D][u]; return x ? [a[0] + x[0], a[1] + x[1]] : a; }, [0, 0]);
    return [D, X.length ? r1(g) : null, X.length ? Math.round(p) : null, rate == null ? null : r2(rate), r1(d[0]), Math.round(d[1])];
  });
}
export function build({list, units, pay, hist, ref, down}) {
  const paid = [...new Set(Object.values(pay).flatMap(c => Object.keys(c)))].filter(D => D >= FROM).sort(), days = Object.keys(down).filter(D => paid.includes(D)).sort();
  if (!days.length) throw new Error('no day has both contract payments and saved balancing records');
  const a = days[0], b = days.at(-1), {live, signed} = farms(list, units, pay, ref, a, b), used = new Set([...live, ...signed].flatMap(f => f.units));
  const strike = f => { const x = f.ids.map(id => Object.entries(pay[id]).filter(([D]) => D <= b).sort((x, y) => x[0] < y[0] ? 1 : -1)[0][1].s).filter(isFinite); return x.length ? [Math.min(...x), Math.max(...x)] : null; };
  const pack = f => ({k: f.keys[0] || null, ...(f.keys.length > 1 ? {ks: f.keys} : {}), n: f.n, t: f.t, ids: f.ids, mw: r1(f.mw), units: f.units});
  const rest = days.map(D => { let v = 0, m = 0, n = 0; for (const [u, x] of Object.entries(down[D])) if (!used.has(u)) { v += x[0]; m += x[1]; if (x[0] > 0.05) n++; } return [D, r1(v), Math.round(m), n]; });
  return {a, b, paidTo: paid.at(-1), days: days.length,
    missing: paid.filter(D => !down[D]),
    live: live.map(f => ({...pack(f), strike: strike(f), d: farmDays(f, pay, days, down)})),
    signed: signed.map(f => ({...pack(f), start: f.start, named: f.named, d: farmDays(f, {}, days, down).map(r => [r[0], r[4], r[5]]).filter(r => r[1] || r[2])})),
    rest, hist};
}

async function ask(name, params) {
  const url = `${API}/${name}?${new URLSearchParams(params)}`;
  for (let i = 0; ; i++) {
    try {
      const r = await fetch(url, {signal: AbortSignal.timeout(60000)}); if (!r.ok) throw new Error(`LCCC's data portal answered HTTP ${r.status}`);
      const j = await r.json(); if (!j.success) throw new Error('LCCC\'s data portal refused the request'); return j.result;
    } catch (e) { if (i >= 2) throw e; await new Promise(f => setTimeout(f, 2000 * 2 ** i)); }
  }
}
async function table(set, fields) {
  const p = await ask('package_show', {id: set}); if (p.license_id !== 'uk-ogl') throw new Error(`the licence of ${set} is now ${p.license_title}: check it before using the data`);
  const id = p.resources.find(r => r.datastore_active)?.id; if (!id) throw new Error(`LCCC no longer serves ${set} through its API`);
  const rows = [];
  for (let total = 1; rows.length < total;) {
    const j = await ask('datastore_search', {resource_id: id, limit: 32000, offset: rows.length, sort: '_id', ...(fields ? {fields} : {})});
    total = j.total; if (!j.records.length && rows.length < total) throw new Error('LCCC\'s answer stopped short'); rows.push(...j.records);
    if (!total) throw new Error(`${set} is empty`);
  }
  return rows;
}
async function main(file, dir) {
  const read = f => JSON.parse(readFileSync(f, 'utf8')), was = existsSync(file) ? read(file) : null;
  const ref = read(join(dir, 'ref.json')).u, fuels = JSON.parse(readFileSync(new URL('../data/config.json', import.meta.url), 'utf8')).fuels || {};
  const src = (await Promise.all(Object.values(SETS).map(async s => (await ask('package_show', {id: s})).metadata_modified))).join(' ');
  if (was?.v === V && was.src === src && !was.missing.length) { console.log(`Wind subsidies: nothing new since ${was.made}`); return; }
  const [rows, units, list] = [await table(SETS.pay, 'Settlement_Date,CfD_ID,Technology,CFD_Generation_MWh,Strike_Price_GBP_Per_MWh,CFD_Payments_GBP,Market_Reference_Price_GBP_Per_MWh'), await table(SETS.units), await table(SETS.list)];
  const pay = payments(rows), wind = new Set(ref.filter(r => (r[3] || fuels[stationKey(r[1] || r[0] || '')]) === 'WIND').map(r => r[0]));
  for (const u of units) if (pay[u.CFD_Id]) wind.add(u.BMU_Id); // a unit Elexon gives no fuel, on a wind contract
  for (const r of ref) if (r[0] && BY_NAME.some(([, x]) => x.test(r[0]))) wind.add(r[0]);
  const down = {};
  for (const f of readdirSync(join(dir, 'full')).filter(f => /^\d{4}-\d\d-\d\d\.json$/.test(f) && f.slice(0, 10) >= FROM)) down[f.slice(0, 10)] = turnedDown(read(join(dir, 'full', f)), u => wind.has(u));
  const X = build({list, units, pay, hist: byMonth(pay), ref, down});
  // LCCC only ever adds days: fewer than before means something went wrong
  if (was?.v === V && was.b > X.b) throw new Error(`the figures now stop at ${X.b}, before ${was.b}: nothing written`);
  const lost = [...new Set(units.filter(u => pay[u.CFD_Id] && !u.Effective_date_to && /^[TE]_/.test(u.BMU_Id)).map(u => u.BMU_Id))].filter(u => !ref.some(r => r[0] === u));
  if (lost.length) console.log(`Not in Elexon's unit list: ${lost.join(', ')}`);
  writeFileSync(file, JSON.stringify({v: V, made: new Date().toISOString().slice(0, 16) + 'Z', src, ...X}));
  const late = (Date.now() - Date.parse(X.b + 'T12:00Z')) / 864e5; if (late > 28) warn(`Wind subsidies: the latest contract payments are for ${X.b}`);
  console.log(`Wind subsidies: ${X.live.length} wind farms paid under contracts, ${X.signed.length} with one signed, ${X.a} to ${X.b}`);
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [file, dir] = process.argv.slice(2);
  if (!file) { console.error('Usage: node scripts/cfd-daily.mjs <cfd.json> [folder of saved days]'); process.exit(1); }
  main(file, dir || dirname(file)).then(() => process.exit(0), e => { warn(`Wind subsidies: ${e.message}`); process.exit(1); });
}
