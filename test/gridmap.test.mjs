// The live grid map (app/grid-map.html, /grid-map): its files, its clock and its sums.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const read = f => readFileSync(new URL('../' + f, import.meta.url), 'utf8');
const html = read('app/grid-map.html'), js = read('app/grid-map.js'), site = read('app/index.html');
const data = JSON.parse(read('app/grid-map.json'));
// the stretch of the script that turns the feeds into figures, run on its own
const part = js.slice(js.indexOf('const HALF='), js.indexOf('const lastGen='));
const T = new Function('DATA', part + '\nreturn {lon, mid0, spOf, shift, moves, plans, keyOf, HALF}')(data);

test('grid map: linked from the Live grid, runs only its own script, reads only Elexon and NESO', () => {
  assert.doesNotMatch(html, /noindex|\(test\)/);
  assert.match(html, /© Elexon Limited copyright and database right/);
  assert.match(html, /Supported by National Energy SO Open Data/);
  assert.match(html, /script-src 'self';/);
  assert.match(html, /connect-src 'self' https:\/\/data\.elexon\.co\.uk https:\/\/api\.neso\.energy;/);
  assert.equal((html.match(/<script/g) || []).length, 1);
  assert.doesNotMatch(html, /\son\w+=/);
  assert.match(html, /© OpenStreetMap contributors/);
  assert.match(site, /<p class="small" id="gridMapLnk"><a href="\/grid-map">/);
});

test('grid map: the lines, boundaries and stations are there', () => {
  assert.deepEqual(Object.keys(data.L).sort(), ['132', '275', '400']);
  assert.deepEqual(data.cfg, JSON.parse(read('data/config.json')).bounds);
  for (const [k, [n, la, lo]] of Object.entries(data.st)) assert.ok(n && la > 49 && la < 61.5 && lo > -9 && lo < 4, k);
});

test('grid map: settlement periods on ordinary days and when the clocks change', () => {
  assert.deepEqual(T.spOf(Date.parse('2026-12-27T14:00Z')), ['2026-12-27', 29]);
  assert.deepEqual(T.spOf(Date.parse('2026-06-30T23:00Z')), ['2026-07-01', 1]);
  const n = D => (T.mid0(T.shift(D, 1)) - T.mid0(D)) / T.HALF;
  assert.deepEqual(['2026-12-27', '2026-03-29', '2026-10-25'].map(n), [48, 46, 50]);
  assert.deepEqual(T.spOf(Date.parse('2026-10-25T23:30Z')), ['2026-10-25', 50]);
});

test('grid map: a station is moved by its latest instruction less its plan, as on the Live grid page', () => {
  const a = '2026-12-27T14:00:00Z', b = '2026-12-27T14:30:00Z', at = Date.parse('2026-12-27T14:15Z');
  const r = (u, from, to, n) => ({bmUnit: 'T_' + u, nationalGridBmUnit: u, timeFrom: a, timeTo: b, levelFrom: from, levelTo: to, acceptanceNumber: n});
  const pn = [r('SEAB-1', 100, 200), r('SEAB-2', 300, 300), r('MOWEO-1', 400, 400)];
  const acc = [r('SEAB-1', 500, 500, 1), r('SEAB-1', 250, 250, 2), r('SEAB-2', 300.5, 300.5, 3), r('MOWEO-1', 0, 0, 4), r('NOPN-1', 50, 50, 5)];
  assert.deepEqual(T.moves(acc, pn, at), {SEAB: [100, 0], MOWEO: [0, -400]});
  const live = new Function('REF', site.slice(site.indexOf('function levelAt('), site.indexOf('async function getNeso(')) +
    site.slice(site.indexOf('function liveUnits('), site.indexOf('function liveStations(')) +
    'const unitName=()=>"",fuelOf=()=>"",regionOf=()=>null;return liveUnits(REF.acc,REF.pn,{by:{}},REF.at)');
  const by = {};
  for (const p of pn) (by[p.bmUnit] ||= []).push(p);
  assert.deepEqual(live({acc, pn: by, at}).map(u => [T.keyOf(u.ngu), u.d]), [['SEAB', 100], ['MOWEO', -400]]);
});

