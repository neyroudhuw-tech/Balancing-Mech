// How much room the local network companies say their substations have, for "Room on the local network" on Where to
// build. Only companies whose terms allow use on a site that will sell a paid tier are read (LEGAL_AND_LICENSING_REVIEW.md):
//   SSEN Distribution: the capacity heat map of its Long Term Development Statement, each May and November (CC BY 4.0)
//   Northern Powergrid: its heat map table (Northern Powergrid Open Data Licence v1.0)
// and, for batteries connected and accepted by licence area, the National Embedded Capacity Register that Northern
// Powergrid publishes. National Grid's rows are left out of that (its terms bar commercial use), and it has none from
// Electricity North West. A register names customers and their addresses: only totals by area are kept.
//
//   npm run headroom                                  download and write data/headroom.csv and data/headroom-meta.json
//   npm run headroom -- --sepd f --shepd f --npg f --ecr f   use local copies
// then: npm run headroom:sync
import {readFileSync, writeFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {dirname, join} from 'node:path';
import {parseCsv} from './sync-owners.mjs';
import {toCsv} from './admin-write.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const arg = k => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : null; };

export const HEAD = ['id', 'name', 'region', 'type', 'kv', 'lat', 'lon', 'gsp', 'gen_mw', 'gen_status', 'gen_why', 'dem_mva', 'dem_status', 'dem_why'];
export const TYPES = {GSP: 'g', BSP: 'b', 'Supply Point': 'b', Primary: 'p'};
const NUM = v => v === null || v === undefined || v === '' || !isFinite(+v) ? null : Math.round(+v * 10) / 10;

// One reading for every company, so a colour means the same thing wherever it is on the map:
//   n  no room shown: nothing available, or the company rates the substation red
//   l  room at the substation, with a limit flagged on it, on the network above it or on the transmission network
//   r  room shown and no limit flagged
//   G, A  rated green or amber with no figure (SSEN's grid supply points): shown as that, and never counted as room
//   ''    neither a figure nor a rating
export function statusOf(room, rating, why) {
  if (rating === 'Red' || (room !== null && !(room > 0))) return 'n';
  if (room === null) return rating === 'Green' ? 'G' : rating === 'Amber' ? 'A' : '';
  return rating === 'Amber' || why ? 'l' : 'r';
}
// what the limit is: s the substation's own capacity, u the local network above it, f fault level, v voltage, t transmission
export function ssenWhy(s) {
  const o = new Set();
  for (const p of String(s || '').split(/[&,]/).map(x => x.trim()).filter(Boolean)) {
    if (/fault/i.test(p)) o.add('f'); else if (/voltage/i.test(p)) o.add('v');
    if (/^upstream/i.test(p)) o.add('u'); else if (/thermal/i.test(p)) o.add('s');
  }
  return [...'sufvt'].filter(c => o.has(c)).join('');
}
export const cleanName = s => String(s).replace(/\u00a0/g, ' ').replace(/^[\d.]+kV_/, '').replace(/\s+/g, ' ').trim();
const slug = s => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

export function ssenRows(d, region) {
  return d.Substations.map(s => {
    const gw = ssenWhy(s.generationConstraintLimitingFactor), dw = ssenWhy(s.demandConstraintLimitingFactor), g = NUM(s.generationAvailableCapacity), m = NUM(s.demandAvailableCapacity);
    const own = x => x && x !== 'Not Applicable' ? cleanName(x) : '';
    return {name: cleanName(s.name), region, type: TYPES[s.type], kv: Math.min(...s.voltages), lat: +(+s.latitude).toFixed(4), lon: +(+s.longitude).toFixed(4), gsp: own(s.GSP),
      gen_mw: g, gen_status: statusOf(g, s.generationConstraint, gw), gen_why: gw, dem_mva: m, dem_status: statusOf(m, s.demandConstraint, dw), dem_why: dw};
  });
}
// Northern Powergrid's own colours cover voltage and fault level only, so the limits it lists apart are read too:
// the network above, and its flag for a known transmission constraint, which goes with what plant can export
export function npgRows(rows, regionOf) {
  const lim = s => (/fault/i.test(s) ? 'f' : '') + (/voltage/i.test(s) ? 'v' : ''), up = s => /^(Upstream|GSP) Constraint$/.test(s) ? 'u' : '';
  return rows.map(r => {
    const [lat, lon] = r.substation_location.split(',').map(Number), g = NUM(r.genhr), m = NUM(r.demhr);
    const colour = s => /Red/.test(s) ? 'Red' : /Amber/.test(s) ? 'Amber' : /Green/.test(s) ? 'Green' : '';
    const gw = (g === 0 && !up(r.upgenconst) ? 's' : '') + up(r.upgenconst) + lim(r.genconstraint) + (/^[RA]$/.test(r.gsp_hm_constraint_manual) ? 't' : '');
    const dw = (m === 0 && !up(r.updemconst) ? 's' : '') + up(r.updemconst) + lim(r.demconstraint);
    return {name: cleanName(r.psp_name), region: regionOf(lat, lon), type: TYPES[r.typetable], kv: +r.pvoltage, lat: +lat.toFixed(4), lon: +lon.toFixed(4), gsp: r.typetable === 'GSP' ? '' : cleanName(r.gsp_name || ''),
      gen_mw: g, gen_status: statusOf(g, colour(r.genconstraint), gw), gen_why: gw, dem_mva: m, dem_status: statusOf(m, colour(r.demconstraint), dw), dem_why: dw};
  });
}
// the same substation listed twice with the same figures counts once; ids stay the same from one edition to the next
export function withIds(rows) {
  const seen = new Set(), ids = {}, out = [];
  for (const r of rows) {
    const k = JSON.stringify(r); if (seen.has(k)) continue; seen.add(k);
    const id = `${r.region}-${r.type}-${slug(r.name)}`; ids[id] = (ids[id] || 0) + 1;
    out.push({id: ids[id] > 1 ? `${id}-${ids[id]}` : id, ...r});
  }
  return out.sort((a, b) => a.region.localeCompare(b.region) || a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
}

// batteries in the register by licence area: MW of battery technology, connected and accepted
export const ECR_AREAS = [[/^Eastern Power/i, '_A'], [/^London Power/i, '_C'], [/^South Eastern Power/i, '_J'], [/^SP Manweb/i, '_D'], [/^SP Distribution/i, '_N'], [/^Scottish Hydro/i, '_P'], [/^Southern Electric/i, '_H'], [/^Northern Powergrid \(Northeast/i, '_F'], [/^Northern Powergrid \(Yorkshire/i, '_M']];
export function ecrTotals(rows) {
  const T = {}, seen = new Set(), problems = new Set(); let twice = 0;
  // a project already connected is sometimes still listed as accepted, under the same reference and for the same MW
  const same = r => /\d/.test(r.reference || '') ? [r.licence_area, r.reference, r.mw1, r.mw2, r.mw3].join('|') : '';
  const on = new Set(rows.filter(r => /^connected$/i.test(r.connection_status)).map(same).filter(Boolean));
  for (const r of rows) {
    if (/^National Grid/i.test(r.licence_area)) continue;
    const g = ECR_AREAS.find(([re]) => re.test(r.licence_area))?.[1];
    if (!g) { problems.add(`${r.licence_area}: no region`); continue; }
    const list = [1, 2, 3].filter(i => /batter/i.test(r['energy_conversion_technology_' + i])); if (!list.length) continue;
    const k = JSON.stringify(r); if (seen.has(k)) { twice++; continue; } seen.add(k);
    const s = /^connected$/i.test(r.connection_status) ? 'con' : /^accepted to connect$/i.test(r.connection_status) ? 'acc' : '';
    if (!s) { problems.add(`${r.connection_status}: not a status`); continue; }
    if (s === 'acc' && on.has(same(r))) { twice++; continue; }
    const t = T[g] || (T[g] = {con: 0, conN: 0, acc: 0, accN: 0, noMw: 0}), mw = list.reduce((a, i) => a + (parseFloat(r['mw' + i]) || 0), 0);
    t[s] += mw; t[s + 'N']++; if (!(mw > 0)) t.noMw++;
  }
  for (const t of Object.values(T)) { t.con = Math.round(t.con); t.acc = Math.round(t.acc); }
  return {T, twice, problems: [...problems]};
}

// SSEN's site turns away curl's own name; a plain generic one is enough
const get = async u => { const r = await fetch(u, {headers: {'User-Agent': 'open-data-client/1.0'}, signal: AbortSignal.timeout(180000)}); if (!r.ok) throw new Error(`${u}: HTTP ${r.status}`); return r; };
async function ssen(pkg) {
  const p = (await (await get('https://data-api.ssen.co.uk/api/3/action/package_show?id=' + pkg)).json()).result;
  const when = r => Date.parse('1 ' + (/Heatmap\s*-\s*(\w+ \d{4})/i.exec(r.name)?.[1] || ''));
  const L = p.resources.filter(r => /^json$/i.test(r.format) && when(r)).sort((a, b) => when(b) - when(a));
  if (!L.length) throw new Error(`${pkg}: no heat map in JSON`);
  return (await get(L[0].url)).json();
}
const NPG = 'https://northernpowergrid.opendatasoft.com/api/explore/v2.1/catalog/datasets/';
// nothing that names a customer or gives an address is asked for; the reference and meter numbers tell two entries apart and are not kept
const ECR_Q = 'select=' + encodeURIComponent(['licence_area', 'connection_status', ...[1, 2, 3].flatMap(i => [`energy_conversion_technology_${i}`, `energy_source_energy_conversion_technology_${i}_registered_capacity_mw as mw${i}`]), 'reference', 'export_mpan_msid', 'import_mpan_msid', 'grid_supply_point', 'primary', 'date_accepted', 'date_connected'].join(','));

async function main() {
  const file = k => arg(k) && readFileSync(arg(k), 'utf8').replace(/^\uFEFF/, '');
  const table = async (k, set, q = '') => parseCsv((file(k) || await (await get(`${NPG}${set}/exports/csv?delimiter=%2C&${q}`)).text()).replace(/^\uFEFF/, ''));
  const modified = async set => (await (await get(NPG + set)).json()).metas.default.modified.slice(0, 10);
  const sepd = arg('--sepd') ? JSON.parse(file('--sepd')) : await ssen('sepd_long_term_development_statement');
  const shepd = arg('--shepd') ? JSON.parse(file('--shepd')) : await ssen('shepd_long_term_development_statement');
  const npg = await table('--npg', 'heatmapdatatable'), ecr = await table('--ecr', 'ecr_manual_combine_test', ECR_Q);
  // which of Northern Powergrid's two areas a substation is in: the region whose shape holds it
  const html = readFileSync(join(root, 'app/index.html'), 'utf8'), pick = re => JSON.parse(re.exec(html)[1]);
  const GB = pick(/const GB=(\{.*?\});\r?\n/), SH = pick(/const SHAPES=(\{.*?\});\r?\n/);
  const rows = withIds([...ssenRows(sepd, '_H'), ...ssenRows(shepd, '_P'), ...npgRows(npg, npgArea(GB, SH))]);
  const E = ecrTotals(ecr);
  for (const p of E.problems) console.warn('warning:', p);
  const meta = {built: new Date().toISOString().slice(0, 10), ed: {ssen: sepd.date.slice(0, 10), npg: await modified('heatmapdatatable'), ecr: await modified('ecr_manual_combine_test')}, storage: Object.fromEntries(Object.entries(E.T).sort())};
  writeFileSync(join(root, 'data/headroom.csv'), toCsv(HEAD, rows, '\n'));
  writeFileSync(join(root, 'data/headroom-meta.json'), JSON.stringify(meta, null, 2) + '\n');
  const n = {}; for (const r of rows) n[r.region] = (n[r.region] || 0) + 1;
  console.log(`${rows.length} substations`, n, `register entries listed twice and counted once: ${E.twice}`, E.T);
}
// a point's region, of Northern Powergrid's two; one just outside both takes the nearer
export function npgArea(GB, SH) {
  const R = ['_F', '_M'].map(g => { const rings = []; let r, x = 0, y = 0; for (const seg of SH.R[g][0].split(/(?=[Mlz])/)) { const n = (seg.slice(1).match(/-?\d*\.?\d+/g) || []).map(Number); if (seg[0] === 'M') { [x, y] = n; rings.push(r = [x, y]); } else if (seg[0] === 'l') { x += n[0]; y += n[1]; r.push(x, y); } } return [g, rings]; });
  return (lat, lon) => {
    const px = (lon - GB.lon0) * GB.kx, py = (GB.lat1 - lat) * GB.ky; let best = Infinity, near = '';
    for (const [g, rings] of R) for (const r of rings) {
      let c = false;
      for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) {
        if ((r[i + 1] > py) !== (r[j + 1] > py) && px < (r[j] - r[i]) * (py - r[i + 1]) / (r[j + 1] - r[i + 1]) + r[i]) c = !c;
        const d = (r[i] - px) ** 2 + (r[i + 1] - py) ** 2; if (d < best) { best = d; near = g; }
      }
      if (c) return g;
    }
    return near;
  };
}
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) await main();
