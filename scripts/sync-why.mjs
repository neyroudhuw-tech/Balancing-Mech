// Writes worker/bill-data.mjs: the price cap (Direct Debit) and the balancing rates the Worker's own pages use, from
// data/pricecap.csv and data/config.json. npm run pricecap:sync and npm run config run it.
//   npm run why:sync              rewrite the file
//   npm run why:sync -- --check   fail if it is out of date (used by the tests)
import {readFileSync, writeFileSync, existsSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {parseCsv} from './sync-owners.mjs';
const at = p => fileURLToPath(new URL('../' + p, import.meta.url)), OUT = at('worker/bill-data.mjs'), KEEP = 9;

export function build() {
  const rows = parseCsv(readFileSync(at('data/pricecap.csv'), 'utf8')).filter(r => r.payment === 'dd');
  const from = [...new Set(rows.map(r => r.period_start))].sort().slice(-KEEP);
  const one = r => ({kwh: +r.typical_kwh, unit: +r.unit_p_kwh, sc: +r.standing_p_day, bill: +r.bill_gbp, wholesale: +r.wholesale_gbp, network: +r.network_gbp, policy: +r.policy_gbp,
    supplier: +(+r.operating_gbp + +r.margin_gbp + +r.adjustment_gbp).toFixed(2), vat: +r.vat_gbp});
  const cap = from.map(f => { const g = k => rows.find(r => r.period_start === f && r.fuel === k); return {from: f, to: g('elec').period_end, elec: one(g('elec')), gas: one(g('gas'))}; });
  const bsuos = JSON.parse(readFileSync(at('data/config.json'), 'utf8')).bsuos.map(({from, r, l}) => ({from, r, l}));
  return `// Written by scripts/sync-why.mjs from data/pricecap.csv and data/config.json. Don't edit it by hand.\nexport const CAPS = [\n${cap.map(c => '  ' + JSON.stringify(c)).join(',\n')}\n];\nexport const BSUOS = ${JSON.stringify(bsuos)};\n`;
}
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const next = build(), same = existsSync(OUT) && readFileSync(OUT, 'utf8') === next;
  if (process.argv.includes('--check') && !same) { console.error('worker/bill-data.mjs is out of date: run npm run why:sync'); process.exit(1); }
  if (!same) writeFileSync(OUT, next);
  console.log(`${same ? 'no change to' : 'updated'} worker/bill-data.mjs`);
}
