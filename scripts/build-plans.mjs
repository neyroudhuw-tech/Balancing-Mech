// What NESO's regional plan expects in each local grid area, for "What's planned in each area" on Where to build: the
// transitional Regional Energy Strategic Plan (tRESP, 30 January 2026, NESO Open Data Licence). NESO gives, for 231 grid
// supply point areas, a pathway for 35 "building blocks" of generation, storage and demand on the local (distribution)
// networks: one pathway to 2035, then three to 2050 (Holistic Transition, Electric Engagement, Hydrogen Evolution). Each
// year is as at the end of March; 2025 is what was connected on 31 March 2025. Offshore wind, nuclear and the large
// projects on the transmission network are not in it.
//
//   npm run plans                       download the four files and write data/local-plans.csv, -shapes.json and -meta.json
//   npm run plans -- --gen g.csv --dem d.csv --names n.xlsx --shapes s.gpkg   use local copies
// then: npm run plans:sync
import {readFileSync, writeFileSync, mkdtempSync, rmSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {dirname, join} from 'node:path';
import {tmpdir} from 'node:os';
import {createRequire} from 'node:module';
import {parseCsv} from './sync-owners.mjs';
import {toCsv} from './admin-write.mjs';
import {rings} from './build-shapes.mjs';
import {bngToLatLon} from './build-batteries.mjs';

const {unzip} = createRequire(import.meta.url)('../europe.js');
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const arg = k => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : null; };

// the measures kept, and the building blocks each adds up
export const MEASURES = {
  batt: ['Srg_BB001'],               // batteries, not domestic (MW)
  solar: ['Gen_BB012', 'Gen_BB013'], // solar, 10 kW and over and under (MW)
  wind: ['Gen_BB015', 'Gen_BB016'],  // onshore wind, 1 MW and over and under (MW)
  ev: ['Lct_BB001', 'Lct_BB002'],    // electric and plug-in hybrid cars, vans and motorbikes (number)
  hp: ['Lct_BB005', 'Lct_BB006'],    // homes with a heat pump of their own, hybrids included (number)
};
// [column, pathway, year]
export const POINTS = [['2025', 'HT', 2025], ['2030', 'HT', 2030], ['2035', 'HT', 2035], ['2050_ht', 'HT', 2050], ['2050_ee', 'EE', 2050], ['2050_he', 'HE', 2050]];
export const HEAD = ['area', 'name', 'region', ...Object.keys(MEASURES).flatMap(m => POINTS.map(([p]) => `${m}_${p}`))];
// NESO's name for each licence area → the grid region's code
export const DNO = {'UKPN Eastern': '_A', 'NGED East Midlands': '_B', 'UKPN London': '_C', 'SPEN Manweb': '_D', 'NGED West Midlands': '_E', 'NPg Northeast': '_F', 'SP ENW': '_G',
  'SSEN South': '_H', 'UKPN South East': '_J', 'NGED South Wales': '_K', 'NGED South West': '_L', 'NPg Yorkshire': '_M', 'SPEN SPD': '_N', 'SSEN SHEPD': '_P'};

// "tRESP Bishops Wood 132kV SOUTHWALES NGED" → "Bishops Wood"; short: false keeps the voltage
export function areaName(s, short = true) {
  let n = String(s).replace(/^tRESP\s+/, '').replace(/\s+(NGED|UKPN|SSEN|SPEN|ENWL|NPg)$/, '')
    .replace(/\s+(EASTERN|LONDON|SOUTHEASTERN|SOUTHWALES|SOUTHWEST|WESTMIDLANDS|EASTMIDLANDS)$/, '').replace(/kV(?=\s|$)/g, ' kV').replace(/\bAnd\b/g, 'and');
  if (short) n = n.replace(/\s*\b[\d/]+ kV\b/g, '').replace(/\s*\b\d+ (&) \d+$/, '').replace(/\s+Group$/, '');
  return n.replace(/PadihamkV|Padiham kV/, 'Padiham').replace('Shrewsburry', 'Shrewsbury').replace('Lamnhill', 'Lambhill').replace(/\s+/g, ' ').trim();
}

export function planRows(gen, dem, names) {
  const of = {}, key = {}, by = {}, problems = [];
  for (const [m, l] of Object.entries(MEASURES)) for (const b of l) of[b] = m;
  for (const [c, p, y] of POINTS) key[`tRESP - ${p}|${y}`] = c;
  const seen = new Set();
  for (const r of [...gen, ...dem]) {
    const m = of[r.Building_block_id], c = key[`${r.Pathway}|${r.Year}`];
    if (!m || !c) continue;
    const reg = DNO[r.DNO_licence_area], v = +r.Value, unit = m === 'ev' || m === 'hp' ? 'Number' : 'MW';
    if (!reg || r.Value === '' || !isFinite(v) || r.Unit !== unit) { problems.push(`${r.tRESP_GSP_area} ${r.Building_block_id} ${r.Year}: ${r.Value} ${r.Unit}, ${r.DNO_licence_area}`); continue; }
    const id = [r.Building_block_id, r.tRESP_GSP_area, c].join('|');
    if (seen.has(id)) { problems.push(`${id}: given twice`); continue; }
    seen.add(id);
    const a = by[r.tRESP_GSP_area] || (by[r.tRESP_GSP_area] = {area: r.tRESP_GSP_area, region: reg});
    if (a.region !== reg) problems.push(`${r.tRESP_GSP_area}: in two licence areas`);
    a[`${m}_${c}`] = (a[`${m}_${c}`] || 0) + v;
  }
  const rows = Object.values(by);
  for (const r of rows) {
    if (!names[r.area]) problems.push(`${r.area}: no name in NESO's list`);
    r.name = areaName(names[r.area] || r.area);
    for (const m of Object.keys(MEASURES)) for (const [c] of POINTS) {
      const k = `${m}_${c}`;
      if (r[k] === undefined) problems.push(`${r.area}: no ${k}`);
      else if (r[k] < 0) problems.push(`${r.area}: ${k} is ${r[k]}`);
      r[k] = m === 'ev' || m === 'hp' ? Math.round(r[k]) : Math.round(r[k] * 10) / 10;
    }
  }
  // two areas of one region with the same short name keep the voltage in it
  const n = {}; for (const r of rows) n[r.region + r.name] = (n[r.region + r.name] || 0) + 1;
  for (const r of rows) if (n[r.region + r.name] > 1) r.name = areaName(names[r.area], false);
  return {rows: rows.sort((a, b) => a.region.localeCompare(b.region) || a.name.localeCompare(b.name)), problems};
}

// the area codes and names, from the second sheet of NESO's workbook
export function readNames(buf) {
  const f = Object.fromEntries(unzip(buf).map(x => [x.name, x.data.toString('utf8')])), un = s => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
  const ss = [...f['xl/sharedStrings.xml'].matchAll(/<si>(.*?)<\/si>/gs)].map(m => un([...m[1].matchAll(/<t[^>]*>([^<]*)<\/t>/g)].map(x => x[1]).join('')));
  for (const [n, x] of Object.entries(f)) {
    if (!/worksheets\/sheet/.test(n)) continue;
    const rows = [...x.matchAll(/<row .*?<\/row>/gs)].map(r => [...r[0].matchAll(/<c [^>]*t="s"[^>]*><v>(\d+)<\/v>/g)].map(c => ss[+c[1]]));
    if (rows[0]?.[0] === 'tresp_gsp_area') return Object.fromEntries(rows.slice(1).filter(r => r.length > 1));
  }
  throw new Error('No list of tRESP GSP areas in the workbook');
}

// a GeoPackage geometry (a header, then well-known binary) → GeoJSON
export function gpkgGeom(b) {
  let o = 8 + [0, 32, 48, 48, 64][(b[3] >> 1) & 7];
  const geom = () => {
    const le = b[o] === 1; o += 1;
    const u32 = () => { const v = le ? b.readUInt32LE(o) : b.readUInt32BE(o); o += 4; return v; }, f64 = () => { const v = le ? b.readDoubleLE(o) : b.readDoubleBE(o); o += 8; return v; };
    const type = u32();
    if (type === 3) return [Array.from({length: u32()}, () => Array.from({length: u32()}, () => [f64(), f64()]))];
    if (type === 6) return Array.from({length: u32()}, geom).flat();
    throw new Error('Unexpected geometry type ' + type);
  };
  return {type: 'MultiPolygon', coordinates: geom()};
}

async function readShapes(file, codes) {
  const {DatabaseSync} = await import('node:sqlite'), db = new DatabaseSync(file, {readOnly: true});
  const toLL = ([E, N]) => { const [lat, lon] = bngToLatLon(E, N); return [lon, lat]; };
  const out = {};
  for (const r of db.prepare('SELECT tresp_gsp_area AS a, geom FROM "tRESP_gsp_areas"').all()) if (codes.has(r.a)) out[r.a] = rings(gpkgGeom(Buffer.from(r.geom)), .5, 1, toLL);
  db.close();
  return out;
}

const PKG = 'https://api.neso.energy/api/3/action/package_show?id=';
async function grab(u) { const r = await fetch(u, {headers: {'user-agent': 'constraintiq-build'}}); if (!r.ok) throw new Error(`${u}: HTTP ${r.status}`); return Buffer.from(await r.arrayBuffer()); }

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  let gen, dem, names, shp, tmp, made = '';
  if (arg('--gen')) { [gen, dem, names] = ['--gen', '--dem', '--names'].map(k => readFileSync(arg(k))); shp = arg('--shapes'); }
  else {
    const [G, D] = await Promise.all(['tresp-generation-pathways', 'tresp-demand-pathways'].map(async p => JSON.parse(await grab(PKG + p)).result));
    const url = (P, re) => { const r = P.resources.find(x => re.test(x.name)); if (!r) throw new Error(`No ${re} in ${P.title}`); return r.url; };
    made = G.metadata_modified.slice(0, 10);
    const [g, d, n, s] = await Promise.all([url(G, /Generation Pathways per Grid Supply Point/), url(D, /Demand Pathways per Grid Supply Point/), url(D, /^Lists? of/), url(D, /Grid Supply Point \(GSP\) Areas$/)].map(grab));
    [gen, dem, names] = [g, d, n]; tmp = mkdtempSync(join(tmpdir(), 'tresp-')); shp = join(tmp, 'areas.gpkg'); writeFileSync(shp, s);
  }
  const csv = b => parseCsv(b.toString('utf8').replace(/^\uFEFF/, '')), {rows, problems} = planRows(csv(gen), csv(dem), readNames(names));
  for (const p of problems.slice(0, 20)) console.warn('warning:', p);
  const shapes = await readShapes(shp, new Set(rows.map(r => r.area)));
  if (tmp) rmSync(tmp, {recursive: true});
  for (const r of rows) if (!shapes[r.area]) console.warn(`warning: ${r.area}: no shape`);
  writeFileSync(join(root, 'data/local-plans.csv'), toCsv(HEAD, rows, '\n'));
  writeFileSync(join(root, 'data/local-plans-shapes.json'), JSON.stringify(shapes) + '\n');
  writeFileSync(join(root, 'data/local-plans-meta.json'), JSON.stringify({built: new Date().toISOString().slice(0, 10), plan: `NESO transitional regional plan (tRESP), ${made ? new Date(made).toLocaleDateString('en-GB', {day: 'numeric', month: 'long', year: 'numeric'}) : 'local copy'}`}, null, 2) + '\n');
  const sum = k => Math.round(rows.reduce((a, r) => a + r[k], 0));
  console.log(`${rows.length} areas${problems.length ? `, ${problems.length} problems` : ''}. ` + Object.keys(MEASURES).map(m => `${m}: ${sum(m + '_2025')} → ${sum(m + '_2030')} → ${sum(m + '_2035')}`).join('; '));
}
