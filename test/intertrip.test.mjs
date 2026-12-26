// The record behind "An intervention to watch" on What needs fixing: NESO's arming records in each year's layout, the
// days they make, and the turn-down beside them (scripts/intertrip-daily.mjs).
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readArming, armedDays, recordsTo, paidDown, mwhDown} from '../scripts/intertrip-daily.mjs';

const scottish = u => /^(WHILW|GRIFW|CRYRW)/.test(u);
// a row of each of NESO's yearly files, with that year's own column names
const row = (u, a, b, cost, extra = {}) => ({_id: 1, 'BMU ID': u, 'Arming Date Time': a, 'Disarming Date Time': b, 'Current Arming Fee': 13.56, 'Cost for this utilisation': cost, ...extra});
const YEARS = {
  '2022-23': [row('WHILW-1', '2022-04-03T17:11:00', '2022-04-04T00:00:00', 51935.5)],
  '2023-24': [row('WHILW-1', '2023-05-04T15:16:00', '2023-05-05T00:00:00', 66538.39)],
  '2024-25': [row('DDGNO-1', '2024-04-17T07:00:00', '2024-04-17T15:55:00', 1135.31, {'B6 or EC5 boundary': 'EC5'}), row('CRYRW-2', '2024-10-02T01:00:00', '2024-10-02T03:00:00', 200, {'B6 or EC5 boundary': 'B6'})],
  '2025-26': [row('GAOFO-1', '2025-04-03T09:24:00', '2025-04-03T09:25:00', 27.1, {'B6 or EC5 boundary': 'EC5'}), row('GRIFW-1', '2025-05-02T00:00:00', '2025-05-02T06:30:00', 90, {'B6 or EC5 boundary': 'B6'})],
  '2026-27': [row('WHILW-1', '2026-04-03T03:49:00', '2026-04-03T08:24:00', 8693.04, {'B6 or EC5': 'B6'})],
};

test("intertrip: each year's layout gives the same record, and only the Scotland to England boundary counts", () => {
  const got = Object.fromEntries(Object.entries(YEARS).map(([y, rows]) => [y, readArming(rows, scottish)]));
  assert.deepEqual(got['2022-23'], [{u: 'WHILW-1', a: '2022-04-03T17:11', b: '2022-04-04T00:00', cost: 51935.5, e: 'B6'}], 'no boundary column: from the unit');
  assert.equal(got['2023-24'][0].e, 'B6');
  assert.deepEqual(got['2024-25'].map(r => r.e), ['EC5', 'B6']); assert.deepEqual(got['2025-26'].map(r => r.e), ['EC5', 'B6']); assert.equal(got['2026-27'][0].e, 'B6');
  assert.equal(readArming([row('EASTW-1', '2022-04-03T17:11:00', '2022-04-04T00:00:00', 1)], scottish)[0].e, '', 'a unit outside Scotland is not put on the boundary');
  const D = armedDays(Object.values(got).flat());
  assert.deepEqual(Object.keys(D).sort(), ['2022-04-03', '2023-05-04', '2024-10-02', '2025-05-02', '2026-04-03'], 'the East Anglia days are not counted');
  assert.equal(recordsTo(got['2026-27']), '2026-04-30', 'NESO publishes a month at a time');
  assert.equal(recordsTo(readArming([row('WHILW-1', '2024-02-10T00:00:00', '2024-02-10T02:00:00', 1)], scottish)), '2024-02-29');
  assert.throws(() => readArming([{Unit: 'WHILW-1', From: 'x'}], scottish), /no unit column: Unit, From/, 'a new layout stops the job rather than giving zeros');
});

test('intertrip: overlapping units count the time once, a night is split between its days and its cost by time', () => {
  const D = armedDays(readArming([
    row('WHILW-1', '2026-07-01T22:00:00', '2026-07-02T06:00:00', 800, {'B6 or EC5': 'B6'}),
    row('GRIFW-1', '2026-07-01T23:00:00', '2026-07-02T01:00:00', 100, {'B6 or EC5': 'B6'}),
    row('GRIFW-1', '2026-07-02T10:00:00', '2026-07-02T10:30:00', 50, {'B6 or EC5': 'B6'}),
    row('GRIFW-2', '2026-07-03T08:25:00', '2026-07-03T08:25:00', 0, {'B6 or EC5': 'B6'})], scottish));
  assert.deepEqual(D, {'2026-07-01': {cost: 250, units: 2, min: 120}, '2026-07-02': {cost: 700, units: 2, min: 390}}, 'armed and disarmed in the same minute is not a day with units armed');
});

test("intertrip: Scotland's turn-down is each station's bids above zero, and the fullest of Elexon's four volumes", () => {
  const cf = [{bmUnit: 'A-1', totalCashflow: 100}, {bmUnit: 'A-2', totalCashflow: -30}, {bmUnit: 'B-1', totalCashflow: -50}, {bmUnit: 'E-1', totalCashflow: 900}, {bmUnit: null, totalCashflow: 7}];
  assert.equal(paidDown(cf, r => r.bmUnit[0], k => k !== 'E'), 70, 'one station netted, one that paid NESO, one in England');
  const v = (u, sp, x, d = '2026-07-01') => ({settlementDate: d, bmUnit: u, settlementPeriod: sp, totalVolumeAccepted: x});
  assert.equal(mwhDown([v('A-1', 1, -10), v('A-1', 1, -25), v('A-1', 1, 0), v('A-1', 2, -5), v('A-1', 2, 3), v('A-1', 3, -9, '2026-07-02')], '2026-07-01'), 30);
});
