// The job behind the tested ranges on the 48h forecasts page (scripts/ranges-daily.mjs): known misses in, known range out
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {KINDS, WINDOW, KNOWN, shift, season, leadOf, quant, cellOf, bandOf, poolFor, rangeMaker, score, rangesNow, packRows, openRows, missesOf, holidays, addDay, pageFile} from '../scripts/ranges-daily.mjs';

const P = '2026-05-20', no = () => false;
// ten misses of 100 to 1,000 MW, over and over: six half-hours a day from 09:00, 12 to 24 hours ahead
const day = (D, i, e = k => 100 * (k % 10 + 1)) => Array.from({length: 6}, (_, j) => ({D, sp: 19 + j, l: 2, f: 30000, e: e(i * 6 + j), h: false}));
const past = (n, to = shift(P, -KNOWN), e) => Array.from({length: n}, (_, i) => day(shift(to, i - n + 1), i, e)).flat();

test('ranges: a fixed set of misses gives a known range and a known hit rate', () => {
  const at = rangeMaker('dem', poolFor('dem', past(60), P));
  assert.deepEqual(at('2.3', 0), [190, 910, 60], 'the lowest and highest tenth of 360 misses left out');
  // scored on ten new half-hours, one of each size: the 100 falls below and the 1,000 above
  const T = score('dem', Array.from({length: 10}, (_, k) => ({D: P, sp: 19 + k % 6, l: 2, f: 30000, e: 100 * (k + 1), h: false})), at, {});
  assert.deepEqual(T, {'2.3|0|1': [10, 8, 1, 7200, 1]}, '8 of 10 held, 1 below, 720 MW wide, one day, in spring');
  assert.equal(quant([1, 2, 3, 4, 5], .5), 3); assert.equal(quant([0, 10], .1), 1);
});

test('ranges: nothing that happened after the forecast was made can reach its range', () => {
  const known = past(60), later = [shift(P, -1), P, shift(P, 1)].flatMap((D, i) => day(D, i, () => 99999)), old = day(shift(P, -KNOWN - WINDOW), 0, () => -99999);
  const pool = poolFor('dem', [...old, ...known, ...later], P);
  assert.equal(pool.length, known.length); assert.ok(pool.every(m => m.D <= shift(P, -2)));
  assert.deepEqual(rangeMaker('dem', pool)('2.3', 0), rangeMaker('dem', known)('2.3', 0));
  // the same through a run of days: changing what happened on the last day changes only its own score
  const run = last => { const S = {v: 1, from: '2026-03-01', to: '', kinds: {}};
    for (let D = '2026-03-01', i = 0; D <= P; D = shift(D, 1), i++) addDay(S, D, {dem: packRows(D, day(D, i, D === P ? last : undefined)), wind: [], sol: []}, no);
    return S; };
  const a = run(k => 100 * (k % 10 + 1)), b = run(() => 99999), n = S => Object.values(S.kinds.dem.tally).reduce((t, v) => t.map((x, i) => x + v[i]), [0, 0, 0, 0, 0]);
  assert.equal(n(a)[0], n(b)[0]); assert.equal(n(a)[3], n(b)[3], 'the same ranges were set'); assert.ok(n(a)[1] - n(b)[1] <= 6 && n(a)[1] > n(b)[1]);
});

test('ranges: too few days gives none, and holidays use only earlier holidays', () => {
  assert.equal(rangeMaker('dem', past(29))('2.3', 0), null); assert.ok(rangeMaker('dem', past(30))('2.3', 0));
  assert.equal(rangeMaker('dem', past(60))('2.4', 0), null, 'another time of day has none of these misses');
  const hol = Array.from({length: 15}, (_, i) => day(shift('2025-12-20', i), i, () => 2000 + i).map(m => ({...m, h: true}))).flat();
  const at = rangeMaker('dem', poolFor('dem', [...past(60), ...hol], P));
  assert.equal(at('h2.1', 0)[2], 15); assert.ok(at('h2.1', 0)[0] >= 2000); assert.deepEqual(at('2.3', 0), [190, 910, 60], 'and never mix with ordinary days');
  assert.equal(rangeMaker('dem', poolFor('dem', hol, '2026-01-02'))('h2.1', 0), null, 'two of the 15 holidays had not happened yet');
  assert.equal(cellOf('wind', {sp: 19, l: 2, h: true}), '2', 'wind has no holidays');
});

test('ranges: wind and solar use the misses of forecasts closest in size', () => {
  // small forecasts miss by 100 MW, large ones by 3,000
  const w = Array.from({length: 60}, (_, i) => Array.from({length: 8}, (_, j) => ({D: shift(P, -61 + i), sp: 1 + 2 * j, l: 1, f: j < 4 ? 4000 : 16000, e: j < 4 ? -100 : -3000, h: false}))).flat();
  const at = rangeMaker('wind', poolFor('wind', w, P));
  assert.deepEqual(at('1', 4), [-100, -100, 60]); assert.deepEqual(at('1', 16), [-3000, -3000, 60]);
  const now = rangesNow('wind', w, P); assert.equal(now['1'].length, 17, 'no range for a forecast larger than any in the window');
  assert.deepEqual([bandOf('wind', 4999), bandOf('wind', 5000), bandOf('wind', 25000), bandOf('dem', 30000)], [0, 1, 4, 0]);
});

test('ranges: reading the published forecasts, and the state from one run to the next', () => {
  const act = new Map([['2026-05-21|1', 24000], ['2026-05-21|2', 23500], ['2026-05-22|48', 30000]]);
  const rows = [['2026-05-21', 1, '2026-05-20T23:00:00Z', 23000], ['2026-05-21', 2, '2026-05-20T23:30:00Z', 23900], ['2026-05-21', 3, '2026-05-21T00:00:00Z', 1], ['2026-05-22', 48, '2026-05-22T22:30:00Z', 1], ['2026-05-20', 9, '2026-05-20T03:00:00Z', 1]]
    .map(([settlementDate, settlementPeriod, startTime, v]) => ({settlementDate, settlementPeriod, startTime, v}));
  const m = missesOf(rows, '2026-05-20T08:45:00Z', act, no);
  assert.deepEqual(m.map(x => [x.D, x.sp, x.l, x.f, x.e]), [['2026-05-21', 1, 2, 23000, 1000], ['2026-05-21', 2, 2, 23900, -400]], 'nothing with no outturn, beyond 48 hours or before it was published');
  const two = [...m, {...m[0], sp: 5, st: 2, l: 3}, {...m[0], sp: 7, st: 2, l: 3}], pk = packRows(P, two);
  assert.equal(pk.length, 2); assert.deepEqual(openRows(pk, no).map(x => [x.D, x.sp, x.l, x.f, x.e]), two.map(x => [x.D, x.sp, x.l, x.f, x.e]));
  assert.deepEqual([leadOf(0), leadOf(6), leadOf(47.9), leadOf(48), leadOf(-1)], [0, 1, 4, -1, -1]);
  assert.deepEqual(['2026-12-01', '2026-02-28', '2026-03-01', '2026-08-31', '2026-11-30'].map(season), [0, 0, 1, 2, 3]);
  const hol = holidays(readFileSync(new URL('../app/index.html', import.meta.url), 'utf8'));
  assert.deepEqual(['2022-12-27', '2024-12-24', '2025-01-01', '2026-04-03', '2026-04-04', '2026-12-31'].map(hol), [true, true, true, true, false, true]);
  // a state written out and read back carries on as if it had not stopped; only what a later range needs is kept
  const run = stop => { let S = {v: 1, from: '2025-12-20', to: '', kinds: {}};
    for (let D = '2025-12-20', i = 0; D <= P; D = shift(D, 1), i++) { addDay(S, D, {dem: packRows(D, day(D, i)), wind: [], sol: []}, hol); if (D === stop) S = JSON.parse(JSON.stringify(S)); }
    return S; };
  const S = run('2026-04-01'); assert.deepEqual(S, run(''));
  assert.ok(S.kinds.dem.rows.every(r => r[1] >= shift(P, -(WINDOW + KNOWN)))); assert.ok(S.kinds.dem.hold.every(r => hol(r[1])));
  const F = pageFile(S, hol, 'now');
  assert.equal(F.kinds.dem.set, '2026-05-20'); assert.equal(F.to, P); assert.ok(F.kinds.dem.now['2.3'][0]); assert.deepEqual(Object.keys(F.kinds), Object.keys(KINDS));
});
