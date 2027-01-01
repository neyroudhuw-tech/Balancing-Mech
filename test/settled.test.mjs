// The settled totals job (scripts/settled-daily.mjs) and the file it keeps
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {RUNS, HEAD, halfHours, readMonth, totals, fromCsv, toCsv, years, filesOn} from '../scripts/settled-daily.mjs';
import {settledOf} from '../worker/pages.mjs';

const H = 'Aggregation,Settlement_Date,Settlement_Run_Type,SAA_Run_Number,Flow_Run_Date,Settlement_Period,Total_System_BM_Cashflow';
const run = (d, t, n, made, v, sps = 48) => Array.from({length: sps}, (_, i) => ['x', d, t, n, made, i + 1, v].join(','));
const file = (...r) => [H, ...r.flat(), ''].join('\r\n');

test('settled job: half-hours add up to a day, and a run made again replaces the earlier one whole', () => {
  const again = run('20260710', 'SF', 1, '20260803', 10);
  const R = readMonth(file(run('20260710', 'SF', 1, '20260801', 5), again, again, run('20260710', 'DF', 2, '20260801', 7), run('20260710', 'DF', 1, '20260830', 9)));
  assert.deepEqual(totals(R), {'2026-07-10': {sf: 480, df: 336}}, 'the later flow date, then the higher run number; repeated rows count once');
  // a later file's run wins over an earlier file's
  assert.equal(totals(readMonth(file(run('20260710', 'SF', 2, '20260901', 1)), R))['2026-07-10'].sf, 48);
});
test('settled job: a day with half-hours missing is left out and named, on ordinary and clock-change days', () => {
  assert.deepEqual(['2026-10-25', '2026-03-29', '2026-06-01'].map(halfHours), [50, 46, 48]);
  const short = [], R = readMonth(file(run('20261025', 'SF', 1, '20261120', 1, 50), run('20260329', 'SF', 1, '20260420', 1, 46), run('20260601', 'SF', 1, '20260620', 1, 47)));
  assert.deepEqual(totals(R, short), {'2026-10-25': {sf: 50}, '2026-03-29': {sf: 46}}); assert.deepEqual(short, ['2026-06-01 SF']);
});
test('settled job: an empty figure is not zero, an unknown run is named, a changed file stops the job', () => {
  const odd = new Set(), short = [], r = run('20260601', 'SF', 1, '20260620', 1); r[4] = r[4].replace(/1$/, '');
  assert.deepEqual(totals(readMonth(file(r, run('20260601', 'ZZ', 1, '20260620', 1)), {}, odd), short), {}); assert.deepEqual([...odd], ['ZZ']); assert.equal(short.length, 1);
  assert.throws(() => readMonth('a,b\n1,2\n'), /no column/);
  assert.throws(() => readMonth(H + '\n<html>\n'), /could not be read/);
});
test('settled job: the file reads back as written, and the years it looks at', () => {
  const S = {note: {2026: 'Mon, 28 Dec 2026 06:03:00 GMT'}, rows: new Map([['2026-01-02', {sf: -5, indicative: 0}], ['2026-01-01', {ii: 3}]])}, B = fromCsv(toCsv(S));
  assert.deepEqual(B.note, S.note); assert.deepEqual([...B.rows], [['2026-01-01', {ii: 3}], ['2026-01-02', {indicative: 0, sf: -5}]]);
  assert.deepEqual(years('2026-12-28'), [2026]); assert.deepEqual(years('2027-01-05'), [2026, 2027]); assert.equal(years('2026-12-28', true)[0], 2020);
});
test('settled job: a new year with no file yet does not hold up last year, and a real refusal still stops it', async () => {
  const note = {2026: 'x'}, head = bad => async y => ({ok: !bad[y], status: bad[y] || 200, headers: new Headers({'last-modified': 'm' + y})}), on = (day, bad, n = note) => filesOn(years(day), n, day, head(bad));
  for (const code of [403, 404]) assert.deepEqual(await on('2027-01-01', {2027: code}), {seen: {2026: 'm2026'}, out: 2027, late: false}, 'Elexon says 403 for a file that is not there');
  assert.deepEqual(await on('2027-01-09', {}), {seen: {2026: 'm2026', 2027: 'm2027'}, out: null, late: false});
  assert.deepEqual(await on('2027-02-01', {2027: 403}), {seen: {2026: 'm2026'}, out: 2027, late: true}, 'still missing in February: 2026 is read, then the job fails');
  await assert.rejects(on('2027-01-01', {2026: 403, 2027: 403}), /refused.*2026/, 'both refused: the door is shut');
  await assert.rejects(on('2027-01-09', {2027: 403}, {...note, 2027: 'm'}), /refused.*2027/, 'a file read before cannot go missing');
  await assert.rejects(on('2027-06-01', {2027: 403}), /refused.*2027/);
});
test('data/settled.csv: in date order, no day twice, whole pounds, and the early figure close to the first bill', () => {
  const t = readFileSync(new URL('../data/settled.csv', import.meta.url), 'utf8'), L = t.trim().split('\n').filter(l => l[0] !== '#'), {rows} = fromCsv(t), D = L.slice(1).map(l => l.slice(0, 10));
  assert.equal(L[0], HEAD.join(',')); assert.deepEqual(D, [...new Set(D)].sort()); assert.equal(rows.size, D.length);
  for (const r of rows.values()) for (const k of ['indicative', ...RUNS]) if (r[k] != null) assert.ok(Number.isInteger(r[k]) && Math.abs(r[k]) < 2e8);
  const B = [...rows.values()].filter(r => r.indicative != null && r.sf != null), a = B.reduce((s, r) => s + r.indicative, 0), b = B.reduce((s, r) => s + r.sf, 0);
  assert.ok(B.length >= 300 && Math.abs(b / a - 1) < .01, `${a} ${b}`);
});
test('day pages: the latest billed run, never the interim one, and nothing for a day without one', () => {
  const c = 'date,indicative,ii,sf,r1,r2,r3,rf,df\n2026-10-12,1,9,2,3,,,,\n2026-10-13,1,9,,,,,,\n';
  assert.deepEqual(settledOf(c, '2026-10-12'), {run: 'r1', v: 3}); assert.equal(settledOf(c, '2026-10-13'), null); assert.equal(settledOf(c, '2026-10-14'), null);
  for (const bad of ['', null, '<html>', '404: Not Found']) assert.equal(settledOf(bad, '2026-10-12'), null);
});
