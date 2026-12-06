// Rebuilds the European owner map inside app/index.html from data/eu-owners.csv.
//   npm run eu-owners              rewrite the block
//   npm run eu-owners -- --check   fail if the block is out of date (used by the tests)
// Each row is a case-insensitive regular expression matched against a company name (Nord Pool's market
// participant) or a plant or unit name (ENTSO-E units, German redispatch). basis: name (the group's name is in the
// company's), known (widely published ownership, see source), tso (a grid operator, not a generator).
import {readFileSync, writeFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {dirname, join} from 'node:path';
import {parseCsv} from './sync-owners.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const CSV = join(root, 'data/eu-owners.csv');
const HTML = join(root, 'app/index.html');
const BEGIN = /\/\* EUOWNERS:BEGIN[^*]*\*\/\r?\n/;
const END = '/* EUOWNERS:END */';

export function buildBlock(records, eol = '\n') {
  const rows = [], problems = [];
  for (const r of records) {
    try { new RegExp(r.pattern, 'iu'); } catch (e) { problems.push(`bad pattern ${r.pattern}: ${e.message}`); continue; }
    if (!r.pattern || !r.owner_group) { problems.push(`missing pattern or owner: ${JSON.stringify(r)}`); continue; }
    if (!['company', 'plant'].includes(r.applies_to)) problems.push(`${r.pattern}: applies_to must be company or plant`);
    if (!['name', 'known', 'tso'].includes(r.basis)) problems.push(`${r.pattern}: basis must be name, known or tso`);
    if (r.basis === 'known' && !r.source) problems.push(`${r.pattern}: a known owner needs a source`);
    rows.push([r.pattern, r.applies_to, r.owner_group, r.country, r.basis, r.note || '']);
  }
  return {js: 'const EU_OWNERS=' + JSON.stringify(rows) + ';' + eol, problems, n: rows.length};
}

export function sync() {
  const html = readFileSync(HTML, 'utf8');
  const {js, problems, n} = buildBlock(parseCsv(readFileSync(CSV, 'utf8')), html.includes('\r\n') ? '\r\n' : '\n');
  const m = html.match(BEGIN), e = html.indexOf(END);
  if (!m || e < 0) throw new Error('EUOWNERS:BEGIN / EUOWNERS:END markers not found in app/index.html');
  const next = html.slice(0, m.index + m[0].length) + js + html.slice(e);
  return {changed: next !== html, problems, n, write: () => writeFileSync(HTML, next)};
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const r = sync();
  for (const p of r.problems) console.warn('warning:', p);
  if (process.argv.includes('--check')) {
    if (r.changed) { console.error('app/index.html is out of date with data/eu-owners.csv: run npm run eu-owners'); process.exit(1); }
    console.log(`European owner map up to date (${r.n} rows)`);
  } else { if (r.changed) r.write(); console.log(`${r.changed ? 'updated' : 'no change to'} app/index.html (${r.n} rows)`); }
}
