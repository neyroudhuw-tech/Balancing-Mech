// Builds data/batteries.csv: every battery BM unit Elexon knows, grouped into stations, with its power rating, and
// proposed links to the DESNZ Renewable Energy Planning Database (site, coordinates, operator, status) and NESO's
// TEC register (customer, connection site). The registers share no ID with Elexon, so each link is a scored guess
// from name, MW and region, labelled confident, probable or none.
// data/batteries-review.csv holds verdicts on single matches (station_key, register repd|tec, id, verdict yes|no, note):
// yes fixes that match as "reviewed" whatever its score, no stops the script proposing it again.
//
//   node scripts/build-batteries.mjs                  download the latest REPD, TEC register and Elexon units
//   node scripts/build-batteries.mjs --repd f.csv --tec g.csv --units u.json   use local copies instead
//   then npm run batteries:sync puts the accepted matches into app/index.html
//   add --dry-run to print the report without writing data/batteries.csv
import {readFileSync, writeFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {dirname, join} from 'node:path';
import {parseCsv} from './sync-owners.mjs';
import {toCsv} from './admin-write.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const arg = k => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : null; };
const UA = {'User-Agent': 'constraintiq-battery-build'};

/* ---------- sources ---------- */
export async function getText(url, enc = 'utf8') {
  const r = await fetch(url, {headers: UA});
  if (!r.ok) throw new Error(`HTTP ${r.status} from ${url}`);
  return new TextDecoder(enc).decode(await r.arrayBuffer());
}
export async function latestRepdUrl() {
  const j = JSON.parse(await getText('https://www.gov.uk/api/content/government/publications/renewable-energy-planning-database-quarterly-extract'));
  const a = (j.details?.attachments || []).find(x => x.content_type === 'text/csv' && /REPD/i.test(x.title));
  if (!a) throw new Error('No REPD CSV on the GOV.UK page');
  return {url: a.url, title: a.title};
}
async function latestTecUrl() {
  const j = JSON.parse(await getText('https://api.neso.energy/api/3/action/package_show?id=transmission-entry-capacity-tec-register'));
  const r = j.result.resources.find(x => x.format === 'CSV');
  if (!r) throw new Error('No TEC register CSV on the NESO portal');
  return {url: r.url, title: r.name + ' (' + (r.url.match(/tec-register-([\w-]+)\.csv/)?.[1] || 'latest') + ')'};
}

/* ---------- British National Grid to latitude and longitude (OSGB36 → WGS84, accurate to a few metres) ---------- */
export function bngToLatLon(E, N) {
  const a = 6377563.396, b = 6356256.909, F0 = 0.9996012717, lat0 = 49 * Math.PI / 180, lon0 = -2 * Math.PI / 180, N0 = -100000, E0 = 400000;
  const e2 = 1 - b * b / (a * a), n = (a - b) / (a + b), n2 = n * n, n3 = n2 * n;
  let lat = lat0, M = 0;
  do {
    lat = (N - N0 - M) / (a * F0) + lat;
    const Ma = (1 + n + 5 / 4 * n2 + 5 / 4 * n3) * (lat - lat0), Mb = (3 * n + 3 * n2 + 21 / 8 * n3) * Math.sin(lat - lat0) * Math.cos(lat + lat0);
    const Mc = (15 / 8 * n2 + 15 / 8 * n3) * Math.sin(2 * (lat - lat0)) * Math.cos(2 * (lat + lat0)), Md = 35 / 24 * n3 * Math.sin(3 * (lat - lat0)) * Math.cos(3 * (lat + lat0));
    M = b * F0 * (Ma - Mb + Mc - Md);
  } while (Math.abs(N - N0 - M) >= 0.00001);
  const s = Math.sin(lat), c = Math.cos(lat), t = Math.tan(lat);
  const nu = a * F0 / Math.sqrt(1 - e2 * s * s), rho = a * F0 * (1 - e2) / Math.pow(1 - e2 * s * s, 1.5), eta2 = nu / rho - 1;
  const VII = t / (2 * rho * nu), VIII = t / (24 * rho * nu ** 3) * (5 + 3 * t * t + eta2 - 9 * t * t * eta2), IX = t / (720 * rho * nu ** 5) * (61 + 90 * t * t + 45 * t ** 4);
  const X = 1 / (c * nu), XI = 1 / (c * 6 * nu ** 3) * (nu / rho + 2 * t * t), XII = 1 / (c * 120 * nu ** 5) * (5 + 28 * t * t + 24 * t ** 4), XIIA = 1 / (c * 5040 * nu ** 7) * (61 + 662 * t * t + 1320 * t ** 4 + 720 * t ** 6);
  const dE = E - E0;
  const phi = lat - VII * dE ** 2 + VIII * dE ** 4 - IX * dE ** 6, lam = lon0 + X * dE - XI * dE ** 3 + XII * dE ** 5 - XIIA * dE ** 7;
  // OSGB36 → cartesian → Helmert → WGS84
  const toXYZ = (p, l, A, B) => { const ee = 1 - B * B / (A * A), v = A / Math.sqrt(1 - ee * Math.sin(p) ** 2); return [v * Math.cos(p) * Math.cos(l), v * Math.cos(p) * Math.sin(l), (1 - ee) * v * Math.sin(p)]; };
  const [x1, y1, z1] = toXYZ(phi, lam, a, b);
  const tx = 446.448, ty = -125.157, tz = 542.060, sc = -20.4894e-6, rad = Math.PI / (180 * 3600), rx = 0.1502 * rad, ry = 0.2470 * rad, rz = 0.8421 * rad;
  const x2 = tx + (1 + sc) * x1 - rz * y1 + ry * z1, y2 = ty + rz * x1 + (1 + sc) * y1 - rx * z1, z2 = tz - ry * x1 + rx * y1 + (1 + sc) * z1;
  const A2 = 6378137, B2 = 6356752.3141, ee2 = 1 - B2 * B2 / (A2 * A2), p = Math.sqrt(x2 * x2 + y2 * y2);
  let la = Math.atan2(z2, p * (1 - ee2)), prev;
  do { prev = la; const v = A2 / Math.sqrt(1 - ee2 * Math.sin(la) ** 2); la = Math.atan2(z2 + ee2 * v * Math.sin(la), p); } while (Math.abs(la - prev) > 1e-12);
  return [la * 180 / Math.PI, Math.atan2(y2, x2) * 180 / Math.PI];
}

/* ---------- matching helpers ---------- */
export const stationKey = ngu => String(ngu).replace(/[-_]?\d+[A-Z]?$/, '') || ngu;
const STOP = new Set('battery batteries bess storage energy power park project site limited ltd llp plc the and of phase scheme facility system systems grid solar extension development uk energies station stores store sub substation kv'.split(' '));
export const tokens = s => String(s || '').toLowerCase().replace(/&/g, ' and ').replace(/[^a-z0-9 ]+/g, ' ').split(/\s+/).map(t => t.replace(/(\D)\d+$/, '$1')).filter(t => t.length >= 3 && !STOP.has(t) && !/^\d+$/.test(t));
const isCode = n => !n || /^[A-Z0-9_]+(-[A-Z0-9]+)*$/.test(n) || /^(AG|AR)\d|^[0-9TEVC]__/.test(n);
// Elexon GSP group → REPD regions it overlaps
const REGIONS = {_P: ['Scotland'], _N: ['Scotland'], _K: ['Wales'], _D: ['North West', 'Wales'], _A: ['Eastern', 'East Midlands'], _B: ['East Midlands'], _C: ['London', 'South East', 'Eastern'],
  _E: ['West Midlands'], _F: ['North East', 'Yorkshire and Humber', 'North West'], _G: ['North West'], _H: ['South East', 'South West'], _J: ['South East', 'London'], _L: ['South West'], _M: ['Yorkshire and Humber', 'East Midlands']};
const SCOT = new Set(['_P', '_N']);
const km = (a, b) => { const R = 6371, r = Math.PI / 180, dLa = (b[0] - a[0]) * r, dLo = (b[1] - a[1]) * r; return 2 * R * Math.asin(Math.sqrt(Math.sin(dLa / 2) ** 2 + Math.cos(a[0] * r) * Math.cos(b[0] * r) * Math.sin(dLo / 2) ** 2)); };
const STATUS_W = {Operational: 1, 'Under Construction': 0.95, 'Awaiting Construction': 0.85, Revised: 0.8, 'Application Submitted': 0.7};
const TEC_W = {Built: 1, 'Under Construction/Commissioning': 0.95, 'Consents Approved': 0.8, 'Awaiting Consents': 0.75, Scoping: 0.6};

export function matchAll({units, repd, tec, locations, review = []}) {
  // battery BM units: named as batteries, or a station code ending in B that can also import, and not pumped storage
  const isBattery = u => u.fuelType !== 'PS' && (/batt|bess|storage/i.test(u.bmUnitName || '') ||
    (/^[A-Z0-9]{3,6}B-?\d*$/.test(u.nationalGridBmUnit || '') && +u.demandCapacity < 0 && (u.fuelType == null || u.fuelType === 'OTHER')));
  const locBy = Object.fromEntries(locations.map(r => [r.station_key, r]));
  const st = {};
  for (const u of units.filter(isBattery)) {
    const k = stationKey(u.nationalGridBmUnit || u.elexonBmUnit), s = st[k] || (st[k] = {key: k, units: [], names: [], lead: u.leadPartyName, gsp: u.gspGroupId, exportMw: 0, importMw: 0});
    s.units.push(u.elexonBmUnit); if (!isCode(u.bmUnitName)) s.names.push(u.bmUnitName);
    s.exportMw += Math.max(0, +u.generationCapacity || 0); s.importMw += Math.max(0, -(+u.demandCapacity) || 0); s.gsp = s.gsp || u.gspGroupId;
  }
  for (const s of Object.values(st)) {
    const base = s.names[0]?.replace(/\s*\(.*\)$/, '').replace(/\s*\b(bmu|unit|phase|bess|battery)?[\s-]*\d+[a-z]?$/i, '').trim();
    s.name = base || locBy[s.key]?.name || s.key;
    s.loc = locBy[s.key] && locBy[s.key].basis === 'site' ? [+locBy[s.key].lat, +locBy[s.key].lon] : null;
  }
  // rarer words count for more
  const df = {}, docs = [...repd.map(r => r['Site Name']), ...tec.map(r => r['Project Name'])];
  for (const d of docs) for (const t of new Set(tokens(d))) df[t] = (df[t] || 0) + 1;
  const idf = t => Math.log((docs.length + 1) / ((df[t] || 0) + 1)) + 1;
  const near = (a, b) => a === b || (a.length >= 5 && b.length >= 5 && Math.min(a.length, b.length) / Math.max(a.length, b.length) >= 0.75 && (a.startsWith(b) || b.startsWith(a)));
  const nameScore = (A, B) => {
    if (!A.length || !B.length) return 0;
    const w = T => T.reduce((x, t) => x + idf(t), 0), shared = A.filter(a => B.some(b => near(a, b)));
    return w(shared) / Math.min(w(A), w(B));
  };
  const mwScore = (a, b) => a > 0 && b > 0 ? Math.min(a, b) / Math.max(a, b) : 0.5;

  const R = repd.map(r => {
    const x = +r['X-coordinate'], y = +r['Y-coordinate'], ll = x > 0 && y > 0 ? bngToLatLon(x, y) : null;
    return {r, id: r['Ref ID'], tok: tokens(r['Site Name']), mw: +r['Installed Capacity (MWelec)'] || 0, region: r.Region, status: r['Development Status (short)'], ll};
  });
  const T = tec.map(r => ({r, id: r['Project ID'] || r['Project Number'], tok: tokens(r['Project Name']), site: tokens(r['Connection Site']), mw: +r['Cumulative Total Capacity (MW)'] || 0, status: r['Project Status'], scot: /SPT|SHET/i.test(r['HOST TO'] || '')}));

  const pairs = (cands, score) => { const out = []; for (const s of Object.values(st)) { const A = tokens(s.name); for (const c of cands) { const v = score(s, A, c); if (v) out.push({s, c, ...v}); } } return out.sort((a, b) => b.score - a.score); };
  const rp = pairs(R, (s, A, c) => {
    const n = nameScore(A, c.tok); if (n < 0.34) return null;
    // transmission units have no GSP group: region unknown, neither for nor against
    const m = mwScore(s.exportMw, c.mw), reg = !s.gsp ? 0.5 : (REGIONS[s.gsp] || []).includes(c.region) ? 1 : 0;
    const d = s.loc && c.ll ? km(s.loc, c.ll) : null, dAdj = d == null ? 0 : d < 2 ? 0.3 : d > 30 ? -0.3 : 0;
    const score = (0.6 * n + 0.25 * m + 0.15 * reg + dAdj) * (STATUS_W[c.status] ?? 0.5);
    const cls = n >= 0.6 && m >= 0.7 && (reg === 1 || (reg && n >= 0.8 && m >= 0.85) || (d != null && d < 2)) && score >= 0.7 ? 'confident' : score >= 0.5 ? 'probable' : null;
    return cls && {score, cls, why: `name ${n.toFixed(2)}, MW ${m.toFixed(2)}, region ${reg === 1 ? 'agrees' : reg ? 'unknown (transmission unit)' : 'differs'}${d != null ? `, ${d.toFixed(1)} km from the mapped site` : ''}, status ${c.status}`};
  });
  const tp = pairs(T, (s, A, c) => {
    // a match on the connection site alone is never more than probable
    const byName = nameScore(A, c.tok), bySite = 0.8 * nameScore(A, c.site), n = Math.max(byName, bySite); if (n < 0.34) return null;
    const m = mwScore(s.exportMw, c.mw), reg = s.gsp ? (SCOT.has(s.gsp) === c.scot ? 1 : 0) : 0.5;
    const score = (0.6 * n + 0.25 * m + 0.15 * reg) * (TEC_W[c.status] ?? 0.5);
    const cls = byName >= 0.6 && m >= 0.7 && reg && score >= 0.7 ? 'confident' : score >= 0.5 ? 'probable' : null;
    return cls && {score, cls, why: `${byName >= bySite ? 'name' : 'connection site'} ${n.toFixed(2)}, MW ${m.toFixed(2)}, ${reg ? 'same' : 'different'} side of the border, status ${c.status}`};
  });
  // one register entry per station and one station per entry, best scores first
  const assign = ps => { const byS = new Map(), used = new Set(); for (const p of ps) { if (byS.has(p.s.key) || used.has(p.c.id)) continue; byS.set(p.s.key, p); used.add(p.c.id); } return byS; };
  const reviewed = (ps, cands, reg) => {
    const rv = review.filter(v => v.register === reg), no = new Set(rv.filter(v => v.verdict === 'no').map(v => v.station_key + '|' + v.id));
    const yes = rv.filter(v => v.verdict === 'yes').map(v => { const s = st[v.station_key], c = cands.find(c => String(c.id) === String(v.id));
      if (!s || !c) { console.warn(`review: ${reg} ${v.id} for ${v.station_key} no longer found`); return null; }
      return {s, c, score: 1, cls: 'reviewed', why: 'reviewed: ' + (v.note || 'accepted')}; }).filter(Boolean);
    return [...yes, ...ps.filter(p => !no.has(p.s.key + '|' + p.c.id))];
  };
  const rm = assign(reviewed(rp, R, 'repd')), tm = assign(reviewed(tp, T, 'tec'));
  const r4 = v => v == null || !isFinite(v) ? '' : String(Math.round(v * 1e4) / 1e4);
  const rows = Object.values(st).sort((a, b) => b.exportMw - a.exportMw).map(s => {
    const a = rm.get(s.key), t = tm.get(s.key), c = a?.c, tc = t?.c;
    return {station_key: s.key, name: s.name, bm_units: s.units.join(' '), lead_party: s.lead || '', gsp_group: s.gsp || '',
      export_mw: r4(s.exportMw), import_mw: r4(s.importMw),
      repd_match: a ? a.cls : 'none', repd_score: a ? r4(a.score) : '', repd_why: a ? a.why : '',
      repd_id: c?.id || '', repd_site: c?.r['Site Name'] || '', repd_operator: c?.r['Operator (or Applicant)'] || '', repd_mw: c ? r4(c.mw) : '', repd_status: c?.status || '',
      repd_storage_type: c?.r['Storage Type'] || '', repd_operational: c?.r.Operational || '', county: c?.r.County || '', postcode: c?.r['Post Code'] || '',
      lat: c?.ll ? r4(c.ll[0]) : '', lon: c?.ll ? r4(c.ll[1]) : '',
      tec_match: t ? t.cls : 'none', tec_score: t ? r4(t.score) : '', tec_why: t ? t.why : '',
      tec_id: tc?.id || '', tec_project: tc?.r['Project Name'] || '', tec_customer: tc?.r['Customer Name'] || '', tec_connection_site: tc?.r['Connection Site'] || '', tec_mw: tc ? r4(tc.mw) : '', tec_status: tc?.status || ''};
  });
  return {rows, stations: Object.values(st)};
}

/* ---------- report ---------- */
export function report(rows) {
  const mw = rs => rs.reduce((a, r) => a + (+r.export_mw || 0), 0), all = mw(rows) || 1;
  const line = (label, rs) => `  ${label.padEnd(31)} ${String(rs.length).padStart(4)} stations  ${mw(rs).toFixed(0).padStart(6)} MW (${Math.round(mw(rs) / all * 100)}%)`;
  const out = [`${rows.length} battery stations, ${mw(rows).toFixed(0)} MW export capacity (Elexon)`];
  for (const k of ['repd', 'tec']) {
    out.push(k === 'repd' ? 'REPD (site, coordinates, operator):' : 'TEC register (customer, connection site):');
    for (const c of ['reviewed', 'confident', 'probable', 'none']) out.push(line(c, rows.filter(r => r[k + '_match'] === c)));
  }
  const good = r => k => ['reviewed', 'confident'].includes(r[k + '_match']);
  out.push(line('reviewed or confident in either', rows.filter(r => good(r)('repd') || good(r)('tec'))));
  return out.join('\n');
}

/* ---------- run ---------- */
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const src = [], meta = {built: new Date().toISOString().slice(0, 10)};
  let repdText, tecText, units;
  if (arg('--repd')) { repdText = readFileSync(arg('--repd'), 'latin1'); src.push('REPD: ' + arg('--repd')); meta.repd = arg('--repd-label') || 'local copy'; }
  else { const u = await latestRepdUrl(); repdText = await getText(u.url, 'latin1'); src.push(`REPD: ${u.title}, ${u.url}`); meta.repd = u.title; }
  if (arg('--tec')) { tecText = readFileSync(arg('--tec'), 'utf8'); src.push('TEC: ' + arg('--tec')); meta.tec = arg('--tec-label') || 'local copy'; }
  else { const u = await latestTecUrl(); tecText = await getText(u.url); src.push(`TEC register: ${u.title}, ${u.url}`); meta.tec = u.title; }
  if (arg('--units')) units = JSON.parse(readFileSync(arg('--units'), 'utf8'));
  else units = JSON.parse(await getText('https://data.elexon.co.uk/bmrs/api/v1/reference/bmunits/all'));
  const noBom = t => t.charCodeAt(0) === 0xFEFF ? t.slice(1) : t;
  const repd = parseCsv(noBom(repdText)).filter(r => /^Battery$/i.test(r['Technology Type']) && !/Decommissioned|Refused|Withdrawn|Abandoned|Expired/i.test(r['Development Status (short)']));
  const tec = parseCsv(noBom(tecText)).filter(r => /Energy Storage/i.test(r['Plant Type']));
  const locations = parseCsv(readFileSync(join(root, 'data/locations.csv'), 'utf8'));
  let review = []; try { review = parseCsv(readFileSync(join(root, 'data/batteries-review.csv'), 'utf8')); } catch (_) {}
  const {rows} = matchAll({units, repd, tec, locations, review});
  console.log(src.join('\n'));
  console.log(`Searched ${repd.length} REPD battery entries and ${tec.length} TEC storage projects.`);
  console.log(report(rows));
  if (!process.argv.includes('--dry-run')) {
    writeFileSync(join(root, 'data/batteries.csv'), toCsv(Object.keys(rows[0]), rows, '\n'));
    writeFileSync(join(root, 'data/batteries-meta.json'), JSON.stringify(meta, null, 2) + '\n');
    console.log('wrote data/batteries.csv; next run npm run batteries:sync');
  }
}
