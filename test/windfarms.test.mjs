// the daily job behind Compare wind farms: the list of farms, and which meter readings are left out
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {readFarms, readRo, farmDay, quiet, parseCsv, V} from '../scripts/windfarms-daily.mjs';
import {endsOn, iso, month, latest} from '../scripts/build-ro.mjs';

test('the list of wind farms: every unit once, every size and kind given', () => {
  const F = readFarms(readFileSync(new URL('../data/wind-farms.csv', import.meta.url), 'utf8'));
  assert.ok(F.length > 130); assert.equal(new Set(F.map(f => f.n)).size, F.length);
  assert.deepEqual(F.find(f => f.n === 'Seagreen').kind, 'offshore');
  const h = 'wind_farm,units,mw,mw_from,kind\n';
  assert.throws(() => readFarms(h + 'A,U-1,10,NESO,onshore\nB,U-1,10,NESO,onshore'), /listed twice/);
  assert.throws(() => readFarms(h + 'A,U-1,0,NESO,onshore'), /not complete/); assert.throws(() => readFarms(h + 'A,U-1,10,NESO,'), /not complete/);
});
test('the Renewables Obligation rows: a farm on the list, once, with a rate and an end date', () => {
  const h = 'wind_farm,rocs_per_mwh,ends\n';
  assert.deepEqual(readRo(h + 'A,1.8,2035-03-31', ['A', 'B']), {A: {r: 1.8, to: '2035-03-31'}});
  assert.throws(() => readRo(h + 'C,1,2035-03-31', ['A']), /not in wind-farms/); assert.throws(() => readRo(h + 'A,1,2035-03-31\nA,1,2035-03-31', ['A']), /twice/);
  assert.throws(() => readRo(h + 'A,,2035-03-31', ['A']), /not complete/); assert.throws(() => readRo(h + 'A,1,', ['A']), /not complete/);
});
test('a farm\'s day: units added up, a missing reading leaves the day out, and so does one above the connection', () => {
  const f = {units: ['A', 'B'], mw: 100}, R = {A: {1: 20, 2: 10}, B: {1: 25, 2: -1}};
  assert.deepEqual(farmDay(f, R, new Set()), {m: 54, why: '', pk: 90});
  assert.deepEqual(farmDay(f, R, new Set(['B'])), {m: null, why: 'none'});
  assert.deepEqual(farmDay(f, {A: {1: 63}}, new Set()), {m: null, why: 'high'});
  assert.deepEqual(quiet(['A', 'B', 'C'], {A: {1: 0, 2: 0}, B: {1: 0, 2: .1}}), ['A', 'C'], 'zero all day or no reading at all is looked at again');
});
test('where only some units earn certificates, their output is kept apart', () => {
  const [f] = readFarms('wind_farm,units,mw,mw_from,kind,ro_units\nA,U-1 U-2,100,NESO,onshore,U-1');
  assert.deepEqual(farmDay(f, {'U-1': {1: 20, 2: 10}, 'U-2': {1: 5}}, new Set()), {m: 35, why: '', ro: 30, pk: 50});
  assert.throws(() => readFarms('wind_farm,units,mw,mw_from,kind,ro_units\nA,U-1,100,NESO,onshore,U-9'), /not its units/);
});
test('the Renewables Obligation: when support ends, and certificates over the latest 12 months', () => {
  assert.equal(iso('04/11/2012'), '2012-11-04'); assert.equal(month('Sep 2026'), '2026-09'); assert.equal(month('2026'), null);
  assert.equal(endsOn('2008-06-25'), '2027-03-31'); assert.equal(endsOn('2008-06-26'), '2028-06-25'); assert.equal(endsOn('2012-11-04'), '2032-11-03'); assert.equal(endsOn('2017-11-26'), '2037-03-31');
  assert.deepEqual(latest({'2025-10': [9, 9], '2025-11': [2, 1], '2026-10': [4, 2]}), {n: 6, mwh: 3, from: '2025-11', to: '2026-10'}); assert.equal(latest({}), null);
});
test('the list of farms on the Renewables Obligation matches the list of wind farms and the saved copy', () => {
  const read = f => readFileSync(new URL('../data/' + f, import.meta.url), 'utf8'), F = readFarms(read('wind-farms.csv')), rows = parseCsv(read('wind-ro.csv')), RO = readRo(read('wind-ro.csv'), F.map(f => f.n));
  const refs = rows.flatMap(r => r.refs.split(' ')); assert.equal(new Set(refs).size, refs.length, 'no station is matched twice'); assert.ok(rows.length > 85);
  for (const r of rows) assert.equal(r.ends, endsOn(r.accredited), r.wind_farm);
  for (const f of JSON.parse(read('windfarms.json')).farms) assert.deepEqual(f.ro, RO[f.n], f.n);
});
test('the copy kept in the repository is one the page can read', () => {
  const X = JSON.parse(readFileSync(new URL('../data/windfarms.json', import.meta.url), 'utf8'));
  assert.equal(X.v, V); assert.equal(X.days[0], X.a); assert.equal(X.days.at(-1), X.b);
  for (const f of X.farms) { assert.equal(f.d.length, X.days.length, f.n); assert.ok(f.k, f.n); }
});
