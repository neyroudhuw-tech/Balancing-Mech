// Rebuilds the settings block (station names, BSUoS rates, grid boundaries) inside app/index.html from data/config.json.
//   npm run config              rewrite the block
//   npm run config -- --check   fail if the block is out of date (used by the tests)
import {readFileSync, writeFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {dirname, join} from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const JSON_FILE = join(root, 'data/config.json');
const HTML = join(root, 'app/index.html');
const BEGIN = /\/\* CONFIG:BEGIN[^*]*\*\/\r?\n/;
const END = '/* CONFIG:END */';
const BOX = {lat: [49, 61.5], lon: [-11, 10]}; // boundaries may run out to sea
const FUELS = ['CCGT', 'OCGT', 'WIND', 'NPSHYD', 'PS', 'BIOMASS', 'NUCLEAR', 'COAL', 'OTHER']; // Elexon's fuel types
const DATE = /^\d{4}-\d\d-\d\d$/;

// Checks the settings and returns the page block plus any problems found
export function buildBlock(cfg, eol = '\n') {
  const problems = [];
  const names = {}, fuels = {}, bsuos = [], bounds = [];
  for (const [k, v] of Object.entries(cfg.names || {})) {
    if (!/^[A-Z0-9_-]+$/i.test(k)) problems.push(`names: "${k}" is not a station key`);
    else if (typeof v !== 'string') problems.push(`names: ${k} should be text`);
    else names[k] = v.trim();
  }
  // a station's fuel, used only for units whose fuel Elexon's unit list leaves empty
  for (const [k, v] of Object.entries(cfg.fuels || {})) {
    if (!/^[A-Z0-9_-]+$/i.test(k)) problems.push(`fuels: "${k}" is not a station key`);
    else if (!FUELS.includes(v)) problems.push(`fuels: ${k} should be one of ${FUELS.join(', ')}`);
    else fuels[k] = v;
  }
  let last = '';
  for (const t of cfg.bsuos || []) {
    if (!DATE.test(t.from)) { problems.push(`bsuos: "${t.from}" is not a date (YYYY-MM-DD)`); continue; }
    if (!(Number(t.r) > 0)) problems.push(`bsuos ${t.from}: rate ${t.r} should be above 0`);
    if (!t.l) problems.push(`bsuos ${t.from}: needs a label`);
    if (t.from <= last) problems.push(`bsuos ${t.from}: rates should be in date order`);
    last = t.from;
    bsuos.push({from: t.from, r: Number(t.r), l: String(t.l || t.from)});
  }
  if (!bsuos.length) problems.push('bsuos: at least one rate is needed for the guide');
  for (const b of cfg.bounds || []) {
    const pts = (b.pts || []).map(p => [Number(p[0]), Number(p[1])]);
    if (!b.g) { problems.push('bounds: a boundary has no NESO group'); continue; }
    if (pts.length < 2) problems.push(`bounds ${b.g}: needs at least two points`);
    for (const [la, lo] of pts) if (!(la >= BOX.lat[0] && la <= BOX.lat[1] && lo >= BOX.lon[0] && lo <= BOX.lon[1])) problems.push(`bounds ${b.g}: ${la}, ${lo} is off the map`);
    if (b.lab != null && !(b.lab >= 0 && b.lab < pts.length)) problems.push(`bounds ${b.g}: label point ${b.lab} does not exist`);
    bounds.push({g: b.g, short: b.short || b.g, l: b.l || b.g, pts, ...(b.lab != null ? {lab: Number(b.lab)} : {})});
  }
  const js = 'const CFG=' + JSON.stringify({names, fuels, bsuos, bounds}) + ';' + eol
    + 'for(const [k,v] of Object.entries(CFG.names))NAMES[k]=v;' + eol;
  return {js, problems, counts: {names: Object.keys(names).length, fuels: Object.keys(fuels).length, bsuos: bsuos.length, bounds: bounds.length}};
}

export function sync() {
  const html = readFileSync(HTML, 'utf8');
  const {js, problems, counts} = buildBlock(JSON.parse(readFileSync(JSON_FILE, 'utf8')), html.includes('\r\n') ? '\r\n' : '\n');
  const m = html.match(BEGIN); const e = html.indexOf(END);
  if (!m || e < 0) throw new Error('CONFIG:BEGIN / CONFIG:END markers not found in app/index.html');
  const start = m.index + m[0].length;
  const next = html.slice(0, start) + js + html.slice(e);
  return {changed: next !== html, next, problems, counts, write: () => writeFileSync(HTML, next)};
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const check = process.argv.includes('--check');
  const r = sync();
  for (const p of r.problems) console.warn('warning:', p);
  const what = `${r.counts.names} names, ${r.counts.fuels} fuels, ${r.counts.bsuos} BSUoS rates, ${r.counts.bounds} boundaries`;
  if (check) {
    if (r.changed) { console.error('app/index.html is out of date with data/config.json: run npm run config'); process.exit(1); }
    console.log(`settings up to date (${what})`);
  } else {
    if (r.changed) r.write();
    console.log(`${r.changed ? 'updated' : 'no change to'} app/index.html (${what})`);
  }
}
