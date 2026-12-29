// the daily job behind Wind subsidies: LCCC's payments, its contracts joined into wind farms, and the turn-down beside them
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {payments, byMonth, turnedDown, build, plainName, V} from '../scripts/cfd-daily.mjs';

const row = (id, D, g, p, s, m, t = 'Offshore Wind') => ({CfD_ID: id, Settlement_Date: D + 'T00:00:00', Technology: t, CFD_Generation_MWh: String(g), CFD_Payments_GBP: String(p), Strike_Price_GBP_Per_MWh: String(s), Market_Reference_Price_GBP_Per_MWh: String(m)});
const con = (id, n, mw, start = '2027-03-31T00:00:00', t = 'Offshore Wind', s = 'Active') => ({CFD_ID: id, Name_of_CFD_Unit: n, Technology_Type: t, Status: s, Maximum_Contract_Capacity_MW: mw, Expected_Start_Date: start});
const D1 = '2026-11-01', D2 = '2026-11-02';

test('contract payments: wind only, a blank left out, and the same day twice refused', () => {
  const p = payments([row('A', D1, 10, 100, 60, 50), row('A', D2, '', '', 60, 50), row('S', D1, 5, 5, 1, 1, 'Solar PV')]);
  assert.deepEqual(Object.keys(p), ['A']); assert.deepEqual(Object.keys(p.A), [D1]);
  assert.throws(() => payments([row('A', D1, 1, 1, 1, 1), row('A', D1, 2, 2, 1, 1)]), /two payments for A/);
  assert.deepEqual(byMonth(payments([row('A', D1, 10, 100, 60, 50), row('B', D1, 10, -300, 60, 90), row('B', D2, 10, 40, 60, 56)])), [['2026-11', 140, -300, 30, 2]]);
});
test('turn-down: accepted bids and bid cashflows of wind units, never offers or other plant', () => {
  const full = {stack: [[0, 0, 'W', [1, -5, 80, 2, -7, 80]], [1, 0, 'W', [1, 9, 80]], [0, 0, 'G', [1, -50, 1]]], cfB: {W: [0, 1, 200, 2, -50], G: [0, 1, 999]}};
  assert.deepEqual(turnedDown(full, u => u === 'W'), {W: [12, 150]});
});
test('wind farms: phases joined by station, rates, contracts not started, and the rest counted apart', () => {
  const ref = [['T_AAA-1', 'AAA-1'], ['T_AAA-2', 'AAA-2'], ['T_SGRWO-1', 'SGRWO-1'], ['T_OLD-1', 'OLD-1']];
  const pay = payments([row('A-1', D1, 10, 100, 60, 50), row('A-2', D1, 30, -300, 60, 70), row('A-1', D2, 0, 0, 60, 90), row('A-2', D2, 0, 0, 60, 90), row('A-1', '2026-11-03', 1, 1, 60, 59)]);
  const units = [{CFD_Id: 'A-1', BMU_Id: 'T_AAA-1', Effective_From: '2020-01-01'}, {CFD_Id: 'A-2', BMU_Id: 'T_AAA-2', Effective_From: '2020-01-01'}];
  const down = {[D1]: {'T_AAA-1': [5, 50], 'T_OLD-1': [2, 140]}, [D2]: {'T_AAA-2': [4, -100], 'T_SGRWO-1': [8, 90]}};
  const X = build({list: [con('A-1', 'Alpha (Phase 1)', 100), con('A-2', 'Alpha (Phase 2)', 200), con('AR3-SEW-1', 'Seagreen', 454), con('Z', 'Not built', 9), con('T', 'Gone', 9, '', 'Offshore Wind', 'Terminated')], units, pay, hist: [], ref, down});
  assert.deepEqual([X.a, X.b, X.days, X.missing, X.live.length, X.signed.length], [D1, D2, 2, ['2026-11-03'], 1, 1]);
  assert.deepEqual([X.live[0].n, X.live[0].k, X.live[0].mw, X.live[0].strike], ['Alpha', 'AAA', 300, [60, 60]]);
  assert.deepEqual(X.live[0].d, [[D1, 40, -200, -5, 5, 50], [D2, 0, 0, -30, 4, -100]], 'with nothing generated, the strike price less the market price');
  assert.deepEqual([X.signed[0].k, X.signed[0].named, X.signed[0].start, X.signed[0].d], ['SGRWO', true, '2027-03-31', [[D2, 8, 90]]]);
  assert.deepEqual(X.rest, [[D1, 2, 140, 1], [D2, 0, 0, 0]], 'only the farm on neither list');
  assert.throws(() => build({list: [], units: [], pay, hist: [], ref, down: {}}), /no day has both/);
  assert.equal(plainName('Moray Offshore Windfarm (East) Phase 1'), 'Moray East');
});
test('the copy kept in the repo is in the shape the page reads, and its groups are whole', () => {
  const X = JSON.parse(readFileSync(new URL('../data/cfd.json', import.meta.url), 'utf8')); assert.equal(X.v, V);
  for (const f of X.live) assert.ok(f.strike && f.d.length === X.days && f.d.every(r => r.length === 6), f.n);
  assert.equal(X.rest.length, X.days); assert.equal(new Set([...X.live, ...X.signed].flatMap(f => f.units)).size, [...X.live, ...X.signed].flatMap(f => f.units).length, 'no unit is counted twice');
});
