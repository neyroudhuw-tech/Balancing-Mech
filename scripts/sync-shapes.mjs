// Writes the grid regions and councils from data/shapes.json into app/index.html (SHAPES, between SHAPES:BEGIN and
// SHAPES:END) as SVG paths in the GB map's units, each with a point to hang its name on.
//   npm run shapes:sync              rewrite the block
//   npm run shapes:sync -- --check   fail if the block is out of date (used by the tests)
import {readFileSync, writeFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {dirname, join} from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const HTML = join(root, 'app/index.html');
const BEGIN = /\/\* SHAPES:BEGIN[^*]*\*\/\r?\n/;
const END = '/* SHAPES:END */';

// relative moves in tenths, written in map units with at most one decimal
export function pathOf(rs) {
  return rs.map(r => {
    let s = `M${r[0] / 10} ${r[1] / 10}`;
    for (let i = 2; i < r.length; i += 2) s += `l${(r[i] - r[i - 2]) / 10} ${(r[i + 1] - r[i - 1]) / 10}`;
    return s.replace(/ -/g, '-') + 'z';
  }).join('');
}
// the centroid of the biggest ring, in map units (one decimal)
export function labelAt(rs) {
  let best = null, ba = -1;
  for (const r of rs) {
    let a = 0, cx = 0, cy = 0;
    for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) { const f = r[j] * r[i + 1] - r[i] * r[j + 1]; a += f; cx += (r[j] + r[i]) * f; cy += (r[j + 1] + r[i + 1]) * f; }
    if (Math.abs(a) > ba) { ba = Math.abs(a); best = [cx / (3 * a) / 10, cy / (3 * a) / 10]; }
  }
  return best.map(v => Math.round(v * 10) / 10);
}

export function buildBlock(S, eol = '\n') {
  const problems = [];
  if (S.regions.length !== 14) problems.push(`${S.regions.length} grid regions, not 14`);
  const names = new Set();
  for (const c of S.councils) { if (names.has(c.name)) problems.push(`council name ${c.name} appears twice`); names.add(c.name); }
  const R = Object.fromEntries(S.regions.map(r => [r.code, [pathOf(r.rings), ...labelAt(r.rings)]]));
  const L = S.councils.map(c => [c.code, c.name, pathOf(c.rings), ...labelAt(c.rings)]);
  const js = 'const SHAPES=' + JSON.stringify({reg: S.dno || '', lad: S.lad || '', built: S.built || '', R, L}) + ';' + eol;
  return {js, problems, regions: S.regions.length, councils: L.length};
}

export function sync() {
  const html = readFileSync(HTML, 'utf8');
  const S = JSON.parse(readFileSync(join(root, 'data/shapes.json'), 'utf8'));
  const {js, problems, regions, councils} = buildBlock(S, html.includes('\r\n') ? '\r\n' : '\n');
  const m = html.match(BEGIN), e = html.indexOf(END);
  if (!m || e < 0) throw new Error('SHAPES:BEGIN / SHAPES:END markers not found in app/index.html');
  const start = m.index + m[0].length, next = html.slice(0, start) + js + html.slice(e);
  return {changed: next !== html, next, problems, regions, councils, size: js.length, write: () => writeFileSync(HTML, next)};
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const check = process.argv.includes('--check'), r = sync();
  for (const p of r.problems) console.warn('warning:', p);
  if (check) {
    if (r.changed) { console.error('app/index.html is out of date with data/shapes.json: run npm run shapes:sync'); process.exit(1); }
    console.log(`shapes up to date (${r.regions} regions, ${r.councils} councils)`);
  } else {
    if (r.changed) r.write();
    console.log(`${r.changed ? 'updated' : 'no change to'} app/index.html (${r.regions} regions, ${r.councils} councils, ${(r.size / 1024).toFixed(0)} KB)`);
  }
}
