// Renewables Obligation support by wind farm: data/wind-ro.csv, for the Compare wind farms page.
//
//   npm run ro -- <accredited stations.csv> <certificates.csv>
//
// Both files are downloaded by hand from Ofgem's Renewable Electricity Register (Renewables Obligation, not REGO), because
// Ofgem's site refuses scripts. The refs column of data/wind-ro.csv, the stations each wind farm holds, is matched by hand;
// everything else is worked out here. Certificates per MWh are those issued over each station's latest 12 months of output,
// divided by the MWh they stand for (the register gives the MWh per certificate). Revoked and refused ones are left out.
// Support ends 20 years after accreditation and by 31 March 2037, or on 31 March 2027 for a station accredited on or before
// 25 June 2008. Then run windfarms-daily.mjs (the daily job does), which copies the rate and dates into windfarms.json.
import {readFileSync, writeFileSync, createReadStream} from 'node:fs';
import {createInterface} from 'node:readline';
import {pathToFileURL} from 'node:url';
import {parseCsv, csvLine} from './windfarms-daily.mjs';

const MON = 'Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec'.split(' '), num = s => +s.replace(/,/g, '');
export const iso = d => { const m = /^(\d\d)\/(\d\d)\/(\d{4})$/.exec(d); if (!m) throw new Error(`not a date: ${d}`); return `${m[3]}-${m[2]}-${m[1]}`; };
export function endsOn(D) {
  if (D <= '2008-06-25') return '2027-03-31';
  const e = new Date(Date.parse(`${+D.slice(0, 4) + 20}${D.slice(4)}T12:00Z`) - 864e5).toISOString().slice(0, 10);
  return e > '2037-03-31' ? '2037-03-31' : e;
}
export const month = s => { const m = /^(\w{3}) (\d{4})$/.exec(s), i = MON.indexOf(m?.[1]); return i < 0 ? null : `${m[2]}-${String(i + 1).padStart(2, '0')}`; };
// a station's latest 12 months of output: {month: [certificates, MWh]} to {n, mwh, from, to}
export function latest(M) {
  const ms = Object.keys(M).sort(), b = ms.at(-1); if (!b) return null;
  const a = `${+b.slice(0, 4) - 1}${b.slice(4)}`, L = ms.filter(m => m > a);
  return {n: L.reduce((s, m) => s + M[m][0], 0), mwh: L.reduce((s, m) => s + M[m][1], 0), from: L[0], to: b};
}
async function main(stations, certs) {
  const file = new URL('../data/wind-ro.csv', import.meta.url), rows = parseCsv(readFileSync(file, 'utf8')), S = new Map(parseCsv(readFileSync(stations, 'utf8').replace(/^\ufeff/, '')).map(r => [r['Accreditation reference'], r]));
  const C = {}; for (const r of rows) for (const x of r.refs.split(' ')) { if (C[x]) throw new Error(`${x} is listed twice`); if (!S.has(x)) throw new Error(`${r.wind_farm}: ${x} is not in the stations file`); C[x] = {}; }
  let h = null, skipped = 0;
  for await (const line of createInterface({input: createReadStream(certs, 'utf8'), crlfDelay: Infinity})) {
    if (!h) { const c = csvLine(line.replace(/^\ufeff/, '')); h = Object.fromEntries(c.map((k, i) => [k, i])); for (const k of ['Accreditation reference', 'Output period', 'Number of certificates', 'MWh per certificate', 'Cert status']) if (!(k in h)) throw new Error(`the certificates file has no column "${k}"`); continue; }
    const m = C[line.slice(0, line.indexOf(','))]; if (!m) continue;
    const c = csvLine(line), st = c[h['Cert status']], n = num(c[h['Number of certificates']]), e = num(c[h['MWh per certificate']]), t = month(c[h['Output period']]);
    if (st === 'Revoked' || st === 'Refused') continue; if (!(n > 0 && e > 0) || !t) { skipped++; continue; }
    const x = m[t] ||= [0, 0]; x[0] += n; x[1] += n * e;
  }
  const out = ['wind_farm,refs,mw,accredited,ends,ends_last,certificates,mwh,rocs_per_mwh,from,to'];
  for (const r of rows) {
    const refs = r.refs.split(' '), T = refs.map(x => latest(C[x])); if (T.some(t => !t)) throw new Error(`${r.wind_farm}: no certificates`);
    const D = refs.map(x => iso(S.get(x)['Effective date'])).sort(), E = D.map(endsOn), n = T.reduce((s, t) => s + t.n, 0), mwh = T.reduce((s, t) => s + t.mwh, 0), mw = refs.reduce((s, x) => s + num(S.get(x)['Station DNC in kW']), 0) / 1e3;
    out.push([r.wind_farm, r.refs, +mw.toFixed(2), D[0], E[0], E.at(-1), n, Math.round(mwh), +(n / mwh).toFixed(2), T.map(t => t.from).sort()[0], T.map(t => t.to).sort().at(-1)].join(','));
  }
  writeFileSync(file, out.join('\n') + '\n');
  console.log(`data/wind-ro.csv: ${rows.length} wind farms${skipped ? `; ${skipped} rows with no number or MWh left out` : ''}`);
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [a, b] = process.argv.slice(2); if (!b) { console.error('Usage: npm run ro -- <accredited stations.csv> <certificates.csv>'); process.exit(1); }
  await main(a, b);
}
