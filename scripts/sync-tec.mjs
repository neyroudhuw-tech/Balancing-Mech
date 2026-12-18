// Writes the connection queue into app/index.html (TECQ, between TEC:BEGIN and TEC:END) from data/tec-queue.csv and
// data/tec-meta.json.
//   npm run tec:sync              rewrite the block
//   npm run tec:sync -- --check   fail if the block is out of date (used by the tests)
import {readFileSync, writeFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {dirname, join} from 'node:path';
import {parseCsv} from './sync-owners.mjs';
import {AREAS, WINDOWS, TECHS} from './build-tec.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const HTML = join(root, 'app/index.html');
const BEGIN = /\/\* TEC:BEGIN[^*]*\*\/\r?\n/;
const END = '/* TEC:END */';

export function buildBlock(records, meta, eol = '\n') {
  const rows = [], problems = [];
  for (const r of records) {
    const mw = +r.mw, n = +r.entries, gate = r.gate === 'none' ? 0 : +r.gate;
    if (!AREAS.includes(r.area) || !TECHS.includes(r.tech) || !WINDOWS.includes(r.window) || ![0, 1, 2].includes(gate) || !(mw >= 0)) { problems.push(`${r.area} ${r.tech} ${r.window} ${r.gate}: not a known area, technology, window or gate`); continue; }
    // [area, technology, window, gate (0 none), MW, entries]
    rows.push([r.area, r.tech, r.window, gate, mw, n]);
  }
  const js = 'const TECQ=' + JSON.stringify({ed: meta.tec || '', built: meta.built || '', rows}) + ';' + eol;
  return {js, problems, n: rows.length};
}

export function sync() {
  const html = readFileSync(HTML, 'utf8');
  const meta = JSON.parse(readFileSync(join(root, 'data/tec-meta.json'), 'utf8'));
  const {js, problems, n} = buildBlock(parseCsv(readFileSync(join(root, 'data/tec-queue.csv'), 'utf8')), meta, html.includes('\r\n') ? '\r\n' : '\n');
  const m = html.match(BEGIN), e = html.indexOf(END);
  if (!m || e < 0) throw new Error('TEC:BEGIN / TEC:END markers not found in app/index.html');
  const start = m.index + m[0].length, next = html.slice(0, start) + js + html.slice(e);
  return {changed: next !== html, next, problems, n, write: () => writeFileSync(HTML, next)};
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const check = process.argv.includes('--check'), r = sync();
  for (const p of r.problems) console.warn('warning:', p);
  if (check) {
    if (r.changed) { console.error('app/index.html is out of date with data/tec-queue.csv: run npm run tec:sync'); process.exit(1); }
    console.log(`connection queue up to date (${r.n} cells)`);
  } else {
    if (r.changed) r.write();
    console.log(`${r.changed ? 'updated' : 'no change to'} app/index.html (${r.n} cells of the connection queue)`);
  }
}
