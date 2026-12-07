// Visits to the Cloudflare copy, from Workers Analytics Engine (written by worker/visits.mjs).
//   npm run visits            last 30 days
//   npm run visits -- 7       last 7 days
// Needs two environment variables (never commit them):
//   CF_ACCOUNT_ID   the account ID (Cloudflare dashboard, Workers & Pages, right-hand side)
//   CF_API_TOKEN    an API token with Account > Account Analytics > Read (My Profile > API Tokens > Create Token)
// Counts people only (user agents that look like bots, monitors or scripts are left out, and counted on their own).
// "Just now" is people who opened the page in the last 5 minutes: the page doesn't report how long it stays open.

import {pathToFileURL} from 'node:url';

export const SQL = {
  days: n => `SELECT toStartOfInterval(timestamp, INTERVAL '1' DAY) AS day, blob3 AS visitor, blob4 AS kind, SUM(_sample_interval) AS n FROM bmw_visits WHERE timestamp > NOW() - INTERVAL '${n}' DAY GROUP BY day, visitor, kind FORMAT JSON`,
  now: () => `SELECT blob3 AS visitor, SUM(_sample_interval) AS n FROM bmw_visits WHERE blob4 = 'person' AND timestamp > NOW() - INTERVAL '5' MINUTE GROUP BY visitor FORMAT JSON`,
  countries: n => `SELECT blob2 AS country, SUM(_sample_interval) AS n FROM bmw_visits WHERE blob4 = 'person' AND timestamp > NOW() - INTERVAL '${n}' DAY GROUP BY country ORDER BY n DESC LIMIT 10 FORMAT JSON`,
};

// rows of {day, visitor, kind, n} → per day: visits, unique visitors (null where no salt was set), bot loads
export function summarise(rows) {
  const by = {};
  for (const r of rows) {
    const d = String(r.day).slice(0, 10), x = by[d] || (by[d] = {day: d, visits: 0, people: new Set(), anon: 0, bots: 0});
    const n = +r.n || 0;
    if (r.kind === 'bot') { x.bots += n; continue; }
    x.visits += n;
    if (r.visitor) x.people.add(r.visitor); else x.anon += n;
  }
  return Object.values(by).sort((a, b) => a.day.localeCompare(b.day)).map(x => ({day: x.day, visits: x.visits, unique: x.anon && !x.people.size ? null : x.people.size, bots: x.bots}));
}

async function query(sql, {account, token, fetch = globalThis.fetch}) {
  const r = await fetch(`https://api.cloudflare.com/client/v4/accounts/${account}/analytics_engine/sql`, {method: 'POST', headers: {authorization: `Bearer ${token}`}, body: sql});
  const t = await r.text();
  if (!r.ok) throw new Error(`Cloudflare answered HTTP ${r.status}: ${t.slice(0, 300)}`);
  return JSON.parse(t).data || [];
}

export async function visits(n, opts) {
  const [days, now, countries] = await Promise.all([query(SQL.days(n), opts), query(SQL.now(), opts), query(SQL.countries(n), opts)]);
  return {days: summarise(days), now: {visits: now.reduce((a, r) => a + (+r.n || 0), 0), people: now.filter(r => r.visitor).length}, countries};
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const n = Math.max(1, Math.min(90, +process.argv[2] || 30)), account = process.env.CF_ACCOUNT_ID, token = process.env.CF_API_TOKEN;
  if (!account || !token) { console.error('Set CF_ACCOUNT_ID and CF_API_TOKEN first (see the top of scripts/visits.mjs).'); process.exit(1); }
  try {
    const V = await visits(n, {account, token});
    const tot = V.days.reduce((a, d) => a + d.visits, 0), noSalt = V.days.some(d => d.unique === null);
    console.log(`Visits to the Cloudflare copy, last ${n} days: ${tot} page loads by people${V.days.length ? '' : ' (none yet)'}.`);
    console.log(`Just now (opened in the last 5 minutes): ${V.now.visits} page load${V.now.visits === 1 ? '' : 's'}${V.now.people ? `, ${V.now.people} ${V.now.people === 1 ? 'person' : 'people'}` : ''}.\n`);
    if (V.days.length) {
      console.log('Day         Visits  Unique  Bots');
      for (const d of V.days) console.log(`${d.day}  ${String(d.visits).padStart(6)}  ${String(d.unique ?? '–').padStart(6)}  ${String(d.bots).padStart(4)}`);
      if (noSalt) console.log('\n– : no VISIT_SALT secret was set, so unique visitors were not counted (npx wrangler secret put VISIT_SALT).');
      console.log('\nUnique visitors are per day: the same person on two days counts twice.');
    }
    if (V.countries.length) console.log(`\nCountries: ${V.countries.map(c => `${c.country || '?'} ${c.n}`).join(', ')}`);
  } catch (e) { console.error(e.message || e); process.exit(1); }
}
