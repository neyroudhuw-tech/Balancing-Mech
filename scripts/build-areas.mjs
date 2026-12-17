// Every renewable and storage project in Great Britain in DESNZ's Renewable Energy Planning Database (REPD, quarterly,
// OGL v3) by council, for the "Your area" page: operating, under construction, consented (awaiting construction) and in
// planning (application submitted or appeal lodged). Projects of 1 MW or more, and every battery (as on Where to build).
// Offshore projects (offshore wind, tidal stream, wave) are left out: they sit in no council. Each project's council is
// the one whose boundary (ONS, from data/shapes.json: npm run shapes) its site sits in, or the nearest for a site just
// off the generalised coast; decided_by is REPD's planning authority, and national = 1 where that is a national body
// (the Planning Inspectorate, Scottish Ministers under section 36, Welsh Government and the like).
//
//   npm run areas                          download the latest REPD and write data/area-projects.csv
//   npm run areas -- --repd f.csv [--repd-label "REPD: October 2026"]   use a local copy
// then: npm run areas:sync
import {readFileSync, writeFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {dirname, join} from 'node:path';
import {parseCsv} from './sync-owners.mjs';
import {toCsv} from './admin-write.mjs';
import {bngToLatLon, latestRepdUrl, getText} from './build-batteries.mjs';
import {STATUS} from './build-pipeline.mjs';
import {proj, inside, nearest} from './build-shapes.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const arg = k => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : null; };
export const HEAD = ['repd_id', 'site', 'technology', 'mw', 'status', 'council', 'national', 'decided_by', 'lat', 'lon'];
export const OFFSHORE = /^(Wind Offshore|Tidal Stream|Tidal Lagoon|Tidal Barrage|Shoreline Wave|Wave)$/i;
export const NATIONAL = /Planning Inspectorate|Government|Marine Scotland|Marine Management|DECC|Crown Estate|Natural Resources Wales|Secretary of State|Energy Consents/i;
export const MIN_MW = 1;
// one name per council: REPD sometimes adds "Council" or "Metropolitan Borough Council"
export const councilName = s => String(s || '').replace(/\s+/g, ' ').trim().replace(/\s+(Metropolitan Borough|Borough|District|City|County)?\s*Council$/i, '').trim();
// the council a site sits in: shapes are data/shapes.json's councils ({name, rings} in tenths of a map unit)
export function councilAt(shapes, lat, lon) {
  const [x, y] = proj([lon, lat]);
  for (const c of shapes) {
    const b = c.bb || (c.bb = c.rings.flat().reduce((m, v, i) => (i % 2 ? (m[1] = Math.min(m[1], v), m[3] = Math.max(m[3], v)) : (m[0] = Math.min(m[0], v), m[2] = Math.max(m[2], v)), m), [Infinity, Infinity, -Infinity, -Infinity]).map(v => v / 10));
    if (x >= b[0] && x <= b[2] && y >= b[1] && y <= b[3] && inside(c.rings, x, y)) return {name: c.name, off: 0};
  }
  let best = Infinity, n = '';
  for (const c of shapes) { const d = nearest(c.rings, x, y); if (d < best) { best = d; n = c.name; } }
  return {name: n, off: best * 1.11};  // km, roughly (a map unit is 1.11 km north–south)
}

export function areaRows(repd, shapes) {
  const out = [], skipped = {noSite: 0, offshore: 0, small: 0, repeated: 0, coast: 0, far: 0}, seen = new Set();
  for (const r of repd) {
    const id = String(r['Ref ID'] || '').trim();
    if (seen.has(id)) { skipped.repeated++; continue; }  // REPD has the odd id twice: keep the first
    seen.add(id);
    const st = STATUS[(r['Development Status (short)'] || '').trim()], tech = String(r['Technology Type'] || '').trim();
    if (!st || /Northern Ireland/i.test(r.Country || '')) continue;
    if (OFFSHORE.test(tech)) { skipped.offshore++; continue; }
    const mw = +(+r['Installed Capacity (MWelec)'] || 0).toFixed(2);
    if (mw < MIN_MW && !/^Battery$/i.test(tech)) { skipped.small++; continue; }
    const E = parseFloat(String(r['X-coordinate']).replace(/,/g, '')), N = parseFloat(String(r['Y-coordinate']).replace(/,/g, ''));
    if (!(E > 0 && N > 0)) { skipped.noSite++; continue; }
    const [lat, lon] = bngToLatLon(E, N), clean = s => String(s || '').replace(/\s+/g, ' ').trim(), by = clean(r['Planning Authority']);
    const national = !by || NATIONAL.test(by), at = councilAt(shapes, lat, lon);
    if (at.off > 0) skipped.coast++;
    if (at.off > 10) skipped.far++;   // more than 10 km outside every council: most likely a wrong grid reference
    out.push({repd_id: clean(r['Ref ID']), site: clean(r['Site Name']), technology: tech, mw, status: st, council: at.name,
      national: national ? 1 : 0, decided_by: by ? councilName(by) : 'not recorded', lat: +lat.toFixed(4), lon: +lon.toFixed(4)});
  }
  out.sort((a, b) => +a.repd_id - +b.repd_id);
  return {rows: out, skipped};
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const meta = {built: new Date().toISOString().slice(0, 10)};
  let text;
  if (arg('--repd')) { text = readFileSync(arg('--repd'), 'latin1'); meta.repd = arg('--repd-label') || 'local copy'; }
  else { const u = await latestRepdUrl(); text = await getText(u.url, 'latin1'); meta.repd = u.title; meta.url = u.url; }
  if (text.charCodeAt(0) === 0xFEFF) text = text.slice(1);
  const shapes = JSON.parse(readFileSync(join(root, 'data/shapes.json'), 'utf8')).councils;
  const {rows, skipped} = areaRows(parseCsv(text), shapes);
  const councils = new Set(rows.map(r => r.council));
  console.log(meta.repd);
  console.log(`${rows.length} projects in ${councils.size} councils (${rows.filter(r => r.national).length} decided nationally; ${skipped.coast} just off the coast placed in the nearest council, ${skipped.far} of them over 10 km out)`);
  console.log(`left out: ${skipped.offshore} offshore, ${skipped.small} under ${MIN_MW} MW, ${skipped.noSite} with no site, ${skipped.repeated} repeated ids`);
  writeFileSync(join(root, 'data/area-projects.csv'), toCsv(HEAD, rows, '\n'));
  writeFileSync(join(root, 'data/areas-meta.json'), JSON.stringify(meta, null, 2) + '\n');
  console.log('wrote data/area-projects.csv; next run npm run areas:sync');
}
