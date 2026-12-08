// Every battery project in Great Britain in DESNZ's Renewable Energy Planning Database (REPD, quarterly, OGL v3):
// operating, under construction, consented (awaiting construction) and in planning (application submitted or appeal
// lodged), with its site as latitude and longitude. The "Where to build" page shows it beside where NESO pays to turn
// plant down and up. Refused, withdrawn, abandoned, expired and decommissioned projects are left out, as is
// Northern Ireland (not on the GB grid).
//
//   npm run pipeline                       download the latest REPD and write data/battery-pipeline.csv
//   npm run pipeline -- --repd f.csv [--repd-label "REPD: October 2026"]   use a local copy
// then: npm run pipeline:sync
import {readFileSync, writeFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {dirname, join} from 'node:path';
import {parseCsv} from './sync-owners.mjs';
import {toCsv} from './admin-write.mjs';
import {bngToLatLon, latestRepdUrl, getText} from './build-batteries.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const arg = k => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : null; };
export const STATUS = {'Operational': 'operational', 'Under Construction': 'construction', 'Awaiting Construction': 'consented', 'Application Submitted': 'planning', 'Appeal Lodged': 'planning'};
export const HEAD = ['repd_id', 'site', 'operator', 'mw', 'status', 'colocated_with', 'county', 'lat', 'lon', 'updated'];

export function pipelineRows(repd) {
  const out = [], skipped = {noSite: 0};
  for (const r of repd) {
    const st = STATUS[(r['Development Status (short)'] || '').trim()];
    if (!/^Battery$/i.test(r['Technology Type'] || '') || !st || /Northern Ireland/i.test(r.Country || '')) continue;
    const E = parseFloat(String(r['X-coordinate']).replace(/,/g, '')), N = parseFloat(String(r['Y-coordinate']).replace(/,/g, ''));
    if (!(E > 0 && N > 0)) { skipped.noSite++; continue; }
    const [lat, lon] = bngToLatLon(E, N), clean = s => String(s || '').replace(/\s+/g, ' ').trim();
    out.push({repd_id: clean(r['Ref ID']), site: clean(r['Site Name']), operator: clean(r['Operator (or Applicant)']), mw: +(+r['Installed Capacity (MWelec)'] || 0).toFixed(2),
      status: st, colocated_with: clean(r['Storage Co-location REPD Ref ID']), county: clean(r.County), lat: +lat.toFixed(4), lon: +lon.toFixed(4), updated: clean(r['Record Last Updated (dd/mm/yyyy)'])});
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
  const {rows, skipped} = pipelineRows(parseCsv(text));
  const by = {};
  for (const r of rows) { const x = by[r.status] || (by[r.status] = {n: 0, mw: 0}); x.n++; x.mw += r.mw; }
  console.log(meta.repd);
  for (const [k, v] of Object.entries(by)) console.log(`${k}: ${v.n} projects, ${Math.round(v.mw).toLocaleString('en-GB')} MW`);
  if (skipped.noSite) console.log(`${skipped.noSite} left out with no site`);
  writeFileSync(join(root, 'data/battery-pipeline.csv'), toCsv(HEAD, rows, '\n'));
  writeFileSync(join(root, 'data/pipeline-meta.json'), JSON.stringify(meta, null, 2) + '\n');
  console.log('wrote data/battery-pipeline.csv; next run npm run pipeline:sync');
}
