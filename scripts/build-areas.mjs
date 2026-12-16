// Every renewable and storage project in Great Britain in DESNZ's Renewable Energy Planning Database (REPD, quarterly,
// OGL v3) by council, for the "Your area" page: operating, under construction, consented (awaiting construction) and in
// planning (application submitted or appeal lodged). Projects of 1 MW or more, and every battery (as on Where to build).
// Offshore projects (offshore wind, tidal stream, wave) are left out: they sit in no council. Projects decided nationally
// (the Planning Inspectorate, Scottish Ministers under section 36, Welsh Government and the like) are given the council
// of the nearest project that a council decided, and marked national = 1.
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

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const arg = k => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : null; };
export const HEAD = ['repd_id', 'site', 'technology', 'mw', 'status', 'council', 'national', 'decided_by', 'lat', 'lon'];
export const OFFSHORE = /^(Wind Offshore|Tidal Stream|Tidal Lagoon|Tidal Barrage|Shoreline Wave|Wave)$/i;
export const NATIONAL = /Planning Inspectorate|Government|Marine Scotland|Marine Management|DECC|Crown Estate|Natural Resources Wales|Secretary of State|Energy Consents/i;
export const MIN_MW = 1;
// one name per council: REPD sometimes adds "Council" or "Metropolitan Borough Council"
export const councilName = s => String(s || '').replace(/\s+/g, ' ').trim().replace(/\s+(Metropolitan Borough|Borough|District|City|County)?\s*Council$/i, '').trim();
const km = (a, b) => { const dy = (a[0] - b[0]) * 111.2, dx = (a[1] - b[1]) * 111.2 * Math.cos((a[0] + b[0]) / 2 * Math.PI / 180); return Math.hypot(dx, dy); };

export function areaRows(repd) {
  const out = [], skipped = {noSite: 0, offshore: 0, small: 0, repeated: 0}, seen = new Set();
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
    const national = !by || NATIONAL.test(by);
    out.push({repd_id: clean(r['Ref ID']), site: clean(r['Site Name']), technology: tech, mw, status: st, council: national ? '' : councilName(by),
      national: national ? 1 : 0, decided_by: national ? (by || 'not recorded') : '', lat: +lat.toFixed(4), lon: +lon.toFixed(4)});
  }
  // a project decided nationally takes the council of the nearest project a council decided
  const local = out.filter(r => !r.national);
  for (const r of out) {
    if (!r.national) continue;
    let best = Infinity, c = '';
    for (const l of local) { if (Math.abs(l.lat - r.lat) > .5 || Math.abs(l.lon - r.lon) > .8) continue; const d = km([r.lat, r.lon], [l.lat, l.lon]); if (d < best) { best = d; c = l.council; } }
    if (!c) for (const l of local) { const d = km([r.lat, r.lon], [l.lat, l.lon]); if (d < best) { best = d; c = l.council; } }
    r.council = c;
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
  const {rows, skipped} = areaRows(parseCsv(text));
  const councils = new Set(rows.map(r => r.council));
  console.log(meta.repd);
  console.log(`${rows.length} projects in ${councils.size} councils (${rows.filter(r => r.national).length} decided nationally, placed in the nearest council)`);
  console.log(`left out: ${skipped.offshore} offshore, ${skipped.small} under ${MIN_MW} MW, ${skipped.noSite} with no site, ${skipped.repeated} repeated ids`);
  writeFileSync(join(root, 'data/area-projects.csv'), toCsv(HEAD, rows, '\n'));
  writeFileSync(join(root, 'data/areas-meta.json'), JSON.stringify(meta, null, 2) + '\n');
  console.log('wrote data/area-projects.csv; next run npm run areas:sync');
}
