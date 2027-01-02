// A week of wind (app/wind-week.html, /wind-week, and the film on Insights): its files, and that what it says is what its
// data adds up to.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync, statSync} from 'node:fs';

const at = f => new URL('../' + f, import.meta.url), read = f => readFileSync(at(f), 'utf8');
const html = read('app/wind-week.html'), js = read('app/wind-week.js'), site = read('app/index.html'), D = JSON.parse(read('app/wind-week/data.json'));
const sum = a => a.reduce((x, y) => x + y, 0);

test('a week of wind: runs only its own script, asks only this site, and credits its sources', () => {
  assert.match(html, /default-src 'none'; script-src 'self';/); assert.match(html, /connect-src 'self';/);
  assert.deepEqual(html.match(/<script[^>]*>/g), ['<script src="wind-week.js">']);
  assert.doesNotMatch(html, /\son\w+=/); assert.doesNotMatch(js, /\beval\b|new Function|https?:\/\//);
  for (const c of [/NOAA GFS/, /© Elexon Limited copyright and database right/, /OpenStreetMap contributors/, /Mapzen/, /Natural Earth/]) assert.match(html, c);
  for (const f of ['wind.bin', 'ground.jpg', 'height.png', 'exposure.png', 'card.jpg']) assert.ok(statSync(at('app/wind-week/' + f)).size > 1e4, f);
  assert.match(html, /rel="canonical" href="https:\/\/constraintiq\.uk\/wind-week"/); assert.match(html, /<a id="ciq" href="\/">/);
  assert.match(read('worker/pages.mjs'), /u\('\/wind-week'\)/);
});

test('a week of wind: every figure the page and the film give is what the data adds up to', () => {
  const words = site.slice(site.indexOf("{id:'wind-week'"), site.indexOf("{id:'whats-wrong'"));
  const has = (t, ...where) => { for (const w of where) assert.ok(w.includes(t), t); };
  assert.equal(D.N, 338); // seven days, one of them 50 half-hours long
  const down = sum(D.tot.d), up = sum(D.tot.u);
  has(`${Math.round(down / 1e3)} GWh of wind`, words, html, js); has(`${Math.round(up / 1e3)} GWh of gas`, words, html, js);
  has(`£${Math.round(sum(D.tot.gbp) / 1e6)}m`, words);
  // stations: the turn-down by country, the most at one site, and the gas stations
  const scot = sum(D.st.filter(s => s.d && s.lat > 54.6).flatMap(s => s.d));
  has(`${Math.round(100 * scot / down)}%`, words, html);
  const top = D.st.filter(s => s.d).map(s => [s.n, sum(s.d)]).sort((a, b) => b[1] - a[1])[0];
  assert.match(top[0], /^Seagreen/); has(`${Math.round(top[1] / 1e3)} GWh`, words);
  const gas = D.st.filter(s => s.u && sum(s.u) > 0); has(`All ${gas.length} gas stations`, words); assert.ok(gas.every(s => s.lat < 55));
  // a quarter: turned down as a share of made plus turned down
  const made = sum(D.st.filter(s => s.g).flatMap(s => s.g)), q = down / (down + made); assert.ok(q > .22 && q < .28, String(q));
  // the busiest half-hour, and how often NESO's forecast was over the Scotland to England limit
  const i = D.tot.d.indexOf(Math.max(...D.tot.d)), when = new Date(Date.UTC(2026, 9, 21, 23) + i * 18e5);
  assert.equal(when.toISOString(), '2026-10-28T02:00:00.000Z'); has(`${(D.tot.d[i] * 2 / 1e3).toFixed(1)} GW was turned down`, words);
  has(`${D.b6.filter(r => r && Math.abs(r[1]) > r[0]).length} of the week`, words);
});
