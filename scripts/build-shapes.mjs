// Builds data/shapes.json: the 14 grid regions (NESO's DNO licence areas, one per GSP group) and Great Britain's
// councils (ONS local authority districts, generalised to 20 m), projected like the GB outline (build-map.mjs) and
// simplified for the page. The page draws them from the SHAPES block (npm run shapes:sync); build-areas.mjs uses the
// councils to place each project in the council its site sits in.
//
//   npm run shapes                                  download both and write data/shapes.json
//   npm run shapes -- --dno f.geojson --lad a.geojson [--lad b.geojson …]   use local copies
// Sources: NESO "GIS Boundaries for GB DNO License Areas" (NESO Open Data Licence, British National Grid);
// ONS "Local Authority Districts … Boundaries UK BGC" (Open Government Licence v3.0, contains OS data © Crown
// copyright and database right), Northern Ireland left out.
import {readFileSync, writeFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {dirname, join} from 'node:path';
import {VIEW, simplifyRing, area} from './build-map.mjs';
import {bngToLatLon} from './build-batteries.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const args = k => process.argv.flatMap((a, i) => a === k ? [process.argv[i + 1]] : []);
export const proj = ([lon, lat]) => [(lon - VIEW.lon0) * VIEW.kx, (VIEW.lat1 - lat) * VIEW.ky];
const NESO = 'https://api.neso.energy/api/3/action/package_show?id=gis-boundaries-for-gb-dno-license-areas';
const ONS = 'https://www.arcgis.com/sharing/rest/search?q=' + encodeURIComponent('Local Authority Districts Boundaries UK BGC owner:ONSGeography_data type:"Feature Service"') + '&num=20&sortField=modified&sortOrder=desc&f=json';

// Outer rings only (a council's enclaves are other councils), each simplified; small islands go, but a shape always
// keeps its biggest ring. Coordinates in tenths of a map unit (about 110 m), as flat integer arrays.
export function rings(geom, tol, minArea, toLL = c => c) {
  const polys = geom.type === 'Polygon' ? [geom.coordinates] : geom.coordinates;
  const rs = polys.map(p => p[0].map(c => proj(toLL(c)))).map(r => ({r, a: area(r)})).sort((a, b) => b.a - a.a);
  return rs.filter((x, i) => i === 0 || x.a >= minArea).map(({r}) => simplifyRing(r, tol))
    .filter(r => r.length >= 4).map(r => r.flatMap(([x, y]) => [Math.round(x * 10), Math.round(y * 10)]));
}
const bng = ([E, N]) => { const [lat, lon] = bngToLatLon(E, N); return [lon, lat]; };

export function buildShapes(dno, lads) {
  const regions = dno.features.map(f => ({code: f.properties.Name, name: f.properties.Area, rings: rings(f.geometry, .5, 4, bng)}))
    .filter(r => /^_[A-P]$/.test(r.code)).sort((a, b) => a.code.localeCompare(b.code));
  const councils = lads.flatMap(g => g.features).map(f => {
    const p = f.properties, code = p.LAD26CD || Object.entries(p).find(([k]) => /^LAD\d\dCD$/.test(k))?.[1], name = p.LAD26NM || Object.entries(p).find(([k]) => /^LAD\d\dNM$/.test(k))?.[1];
    return {code, name, rings: rings(f.geometry, .45, .6)};
  }).filter(c => c.code && !/^N/.test(c.code)).sort((a, b) => a.code.localeCompare(b.code));
  return {regions, councils};
}

// is (x, y) (map units) inside a shape's rings (tenths)?
export function inside(rs, x, y) {
  const X = x * 10, Y = y * 10;
  for (const r of rs) {
    let c = false;
    for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) {
      const xi = r[i], yi = r[i + 1], xj = r[j], yj = r[j + 1];
      if ((yi > Y) !== (yj > Y) && X < (xj - xi) * (Y - yi) / (yj - yi) + xi) c = !c;
    }
    if (c) return true;
  }
  return false;
}
// the nearest corner of a shape, in map units: for sites just off a generalised coast
export function nearest(rs, x, y) {
  let d = Infinity;
  for (const r of rs) for (let i = 0; i < r.length; i += 2) d = Math.min(d, Math.hypot(r[i] / 10 - x, r[i + 1] / 10 - y));
  return d;
}

async function getJson(u) { const r = await fetch(u, {headers: {'user-agent': 'constraintiq-build'}}); if (!r.ok) throw new Error(`${u}: HTTP ${r.status}`); return r.json(); }

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const meta = {built: new Date().toISOString().slice(0, 10)};
  let dno, lads = [];
  if (args('--dno').length) { dno = JSON.parse(readFileSync(args('--dno')[0], 'utf8')); meta.dno = dno.name || 'local copy'; }
  else {
    const p = (await getJson(NESO)).result, res = p.resources.filter(r => /geojson/i.test(r.format) && /\d{8}/.test(r.name)).sort((a, b) => b.name.match(/\d{8}/)[0].localeCompare(a.name.match(/\d{8}/)[0]))[0];
    dno = await getJson(res.url); meta.dno = res.name; meta.dno_url = res.url;
  }
  if (args('--lad').length) { lads = args('--lad').map(f => JSON.parse(readFileSync(f, 'utf8'))); meta.lad = 'local copy'; }
  else {
    const it = (await getJson(ONS)).results.find(r => /^Local Authority Districts \(\w+ \d{4}\) Boundaries UK BGC$/.test(r.title));
    const u = it.url + '/0/query', f = (await getJson(u + '?f=json&where=1%3D1&returnCountOnly=true')).count;
    for (let o = 0; o < f; o += 100) lads.push(await getJson(`${u}?where=1%3D1&outFields=*&outSR=4326&resultOffset=${o}&resultRecordCount=100&orderByFields=FID&f=geojson`));
    meta.lad = it.title; meta.lad_url = it.url;
  }
  const {regions, councils} = buildShapes(dno, lads);
  if (!/^_/.test(dno.features[0]?.properties?.Name || '') || dno.crs && !/27700/.test(JSON.stringify(dno.crs))) console.warn('warning: the DNO file does not look like NESO\'s (British National Grid, Name _A…_P)');
  writeFileSync(join(root, 'data/shapes.json'), JSON.stringify({...meta, regions, councils}) + '\n');
  const pts = s => s.reduce((a, x) => a + x.rings.reduce((b, r) => b + r.length / 2, 0), 0);
  console.log(`${regions.length} regions (${pts(regions)} points), ${councils.length} councils (${pts(councils)} points); wrote data/shapes.json; next run npm run shapes:sync`);
}
