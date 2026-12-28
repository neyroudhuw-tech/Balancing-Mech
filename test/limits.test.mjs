// the daily job behind Grid limits: reading NESO's file, what is usual, and what would have fitted
import test from 'node:test';
import assert from 'node:assert/strict';
import {readLimits, boundDays, noLimit, turnedDown, MIN_DAYS} from '../scripts/limits-daily.mjs';

const HEAD = '\uFEFFConstraint Group,Date_ Time GMT_BST,Limit_MW,Flow_MW', iso = i => new Date(Date.UTC(2025, 0, 1 + i)).toISOString().slice(0, 10);
const hh = i => `${String(i >> 1).padStart(2, '0')}:${i % 2 ? '30' : '00'}`;
const day = (D, l, f, g = 'SCOTEX', n = 48) => Array.from({length: n}, (_, i) => `${g},${D}T${hh(i)}:00,${l},${f}`);

test('limits: NESO\'s stand-in figures are no limit, except 10,000 MW on the Midlands boundary', () => {
  for (const l of [0, NaN, 9999, 10000, 99999]) assert.equal(noLimit('SCOTEX', l), true, String(l));
  assert.equal(noLimit('FLOWSTH', 10000), false); assert.equal(noLimit('FLOWSTH', 9999), true); assert.equal(noLimit('SCOTEX', 9950), false);
});
test('limits: a day published twice counts once, the later one; the repeated hour in October stays', () => {
  const autumn = [...day('2025-10-26', 3000, 1), 'SCOTEX,2025-10-26T01:00:00,3000,1', 'SCOTEX,2025-10-26T01:30:00,3000,1'];
  const m = readLimits([HEAD, ...day('2025-08-12', 1000, 5), ...day('2025-08-12', 2000, 6), ...autumn, 'OTHER,2025-08-12T00:00:00,1,1', 'SCOTEX,2025-08-13T00:00,1500,', ''].join('\r\n'), ['SCOTEX']).SCOTEX;
  assert.equal(m.get('2025-08-12').length, 48); assert.ok(m.get('2025-08-12').every(([l]) => l === 2000));
  assert.equal(m.get('2025-10-26').length, 50); assert.ok(Number.isNaN(m.get('2025-08-13')[0][1]), 'a blank flow is missing, not zero');
  assert.throws(() => readLimits('a,b\n1,2', ['SCOTEX']), /no Constraint Group column/);
});
test('limits: usual is the middle day of the year before, and the power over a limit splits exactly', () => {
  const m = new Map(); for (let i = 0; i < 320; i++) if (i !== 100) m.set(iso(i), Array(48).fill([i < 200 ? 4000 : 3000, 1000]));
  m.set(iso(320), Array(48).fill([2000, 5000])); m.set(iso(321), [...Array(39).fill([2000, 5000]), ...Array(9).fill([10000, 5000])]); m.set(iso(322), Array(48).fill([4500, 4800])); m.set(iso(323), Array(48).fill([2000, NaN]));
  const R = Object.fromEntries(boundDays('SCOTEX', m).map(r => [r[0], r]));
  assert.equal(R[iso(100)], undefined, 'a day NESO did not publish is not there'); assert.equal(R[iso(299)].length, 3, `nothing is usual before ${MIN_DAYS} days`);
  assert.deepEqual(R[iso(320)], [iso(320), 48, 2000, 4000, 5000, 72000, 24000, 48], 'over by 3,000 MW for 24 hours; 1,000 of it over the usual 4,000 too');
  assert.deepEqual(R[iso(321)], [iso(321), 39], 'too few half-hours with a limit');
  assert.deepEqual(R[iso(322)].slice(5), [7200, 7200, 48], 'a limit above usual: never more over the usual one than over its own');
  assert.equal(R[iso(323)].length, 4, 'a limit but no flow');
});
test('limits: the turn-down is the intertrip file\'s, with this winter\'s saved days after it ends', () => {
  const inter = {cols: ['date', 'down_mwh', 'wind_fc_mw', 'demand_mw'], days: [['2026-11-30', 100, 9, 8], ['2026-11-29', null, 1, 1], ['2023-01-01', 5, 5, 5]]};
  assert.deepEqual(turnedDown(inter, {days: [{D: '2026-11-30', s: 101.4}, {D: '2026-12-01', s: 50.6}]}), [['2026-11-30', 100, 9, 8], ['2026-12-01', 51]]);
  assert.deepEqual(turnedDown(null, null), []);
});
