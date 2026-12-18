// The connection queue from NESO's Transmission Entry Capacity (TEC) register (NESO Open Licence), added up by
// transmission owner's area, technology and connection date, for "The connection queue against the constraints" on
// Where to build. The register has no coordinates and does not say which Gate 2 phase a project is in, so:
//   area    HOST TO: SHET (North Scotland), SPT (South Scotland), NGET (England and Wales), OFTO (offshore links)
//   window  built (MW Connected of projects with status Built), or by the year of "MW Effective From" for capacity
//           still to connect: to2030 (2030 or earlier, dates already passed included), 2031-2035, later (2036 on),
//           undated
//   gate    the register's own Gate column: 1, 2 or none
//   tech    from Plant Type: batt, wind, solar, demand, mixed (more than one of those), other
//
//   npm run tec                         download the latest register and write data/tec-queue.csv
//   npm run tec -- --tec f.csv [--tec-label "TEC Register (17-december-2026)"]   use a local copy
// then: npm run tec:sync
import {readFileSync, writeFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {dirname, join} from 'node:path';
import {parseCsv} from './sync-owners.mjs';
import {toCsv} from './admin-write.mjs';
import {getText} from './build-batteries.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const arg = k => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : null; };
export const HEAD = ['area', 'tech', 'window', 'gate', 'mw', 'entries'];
export const AREAS = ['SHET', 'SPT', 'NGET', 'OFTO'], WINDOWS = ['built', 'to2030', '2031-2035', 'later', 'undated'], TECHS = ['batt', 'wind', 'solar', 'demand', 'mixed', 'other'];

export function techOf(plant) {
  const k = new Set();
  for (const p of String(plant || '').split(';').map(s => s.trim()).filter(Boolean)) {
    if (/Reactive Compensation|Substation/i.test(p)) continue;
    k.add(/Energy Storage System|LAES/i.test(p) ? 'batt' : /^Wind/i.test(p) ? 'wind' : /^PV Array/i.test(p) ? 'solar' : /^Demand$/i.test(p) ? 'demand' : 'other');
  }
  if (!k.size) return 'other';
  if (k.size === 1) return [...k][0];
  k.delete('other');
  return k.size ? "mixed" : "other";
}
export const windowOf = date => { const y = +(String(date || '').match(/(\d{4})\s*$/)?.[1] || 0); return !y ? 'undated' : y <= 2030 ? 'to2030' : y <= 2035 ? '2031-2035' : 'later'; };

export function queueRows(tec) {
  const cells = new Map(), builtSeen = new Map(), skipped = {area: 0};
  const add = (area, tech, window, gate, mw, id) => {
    const k = [area, tech, window, gate].join('|'), c = cells.get(k) || {area, tech, window, gate, mw: 0, ids: new Set()};
    c.mw += mw; c.ids.add(id); cells.set(k, c);
  };
  for (const r of tec) {
    const area = (r['HOST TO'] || '').trim();
    if (!AREAS.includes(area)) { skipped.area++; continue; }
    const tech = techOf(r['Plant Type']), gate = /^[12]$/.test((r.Gate || '').trim()) ? r.Gate.trim() : 'none', id = r['Project ID'] || r['Project Number'] || r['Project Name'];
    const built = r['Project Status'] === 'Built', conn = +r['MW Connected'] || 0, inc = +r['MW Increase / Decrease'] || 0;
    // what is connected: once per built project (staged projects repeat it on each row)
    if (built && conn > (builtSeen.get(id) || 0)) { add(area, tech, 'built', gate, conn - (builtSeen.get(id) || 0), id); builtSeen.set(id, conn); }
    // what is still to connect: a built project's row counts only where it carries a dated increase
    if (inc > 0 && (!built || /\d{4}\s*$/.test(r['MW Effective From'] || ''))) add(area, tech, windowOf(r['MW Effective From']), gate, inc, id);
  }
  const ix = (a, v) => a.indexOf(v);
  const rows = [...cells.values()].map(c => ({area: c.area, tech: c.tech, window: c.window, gate: c.gate, mw: +c.mw.toFixed(1), entries: c.ids.size}))
    .sort((a, b) => ix(AREAS, a.area) - ix(AREAS, b.area) || ix(TECHS, a.tech) - ix(TECHS, b.tech) || ix(WINDOWS, a.window) - ix(WINDOWS, b.window) || a.gate.localeCompare(b.gate));
  return {rows, skipped};
}

async function latestTec() {
  const j = JSON.parse(await getText('https://api.neso.energy/api/3/action/package_show?id=transmission-entry-capacity-tec-register'));
  const r = j.result.resources.find(x => /csv/i.test(x.format));
  if (!r) throw new Error('No TEC register CSV on the NESO portal');
  return {url: r.url, title: r.name + ' (' + (r.url.match(/tec-register-([\w-]+)\.csv/)?.[1] || 'latest') + ')'};
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  let text, label;
  if (arg('--tec')) { text = readFileSync(arg('--tec'), 'utf8'); label = arg('--tec-label') || 'local copy'; }
  else { const u = await latestTec(); text = await getText(u.url); label = u.title; }
  const tec = parseCsv(text.replace(/^\uFEFF/, '')), {rows, skipped} = queueRows(tec);
  writeFileSync(join(root, 'data/tec-queue.csv'), toCsv(HEAD, rows, '\n'));
  writeFileSync(join(root, 'data/tec-meta.json'), JSON.stringify({built: new Date().toISOString().slice(0, 10), tec: label}, null, 2) + '\n');
  const gw = w => Math.round(rows.filter(r => r.window === w).reduce((a, r) => a + r.mw, 0) / 100) / 10;
  console.log(`${tec.length} register rows into ${rows.length} cells (${label}).`);
  console.log(WINDOWS.map(w => `${w}: ${gw(w)} GW`).join(', ') + (skipped.area ? `; ${skipped.area} rows with no known transmission owner left out` : ''));
}
