# Commercial subscription architecture (WP-029)

Prepared 21 December 2026. **Proposal only.** Nothing here is switched on. Payments are not live, and no user loses anything they have today. Every restriction below needs the owner's approval before it is built. Turning on payments also needs the configuration in §8, and the conditions in §9 have to be met first.

## 1. What exists today

| Part | State |
|---|---|
| Accounts | None. No sign-in and no server-side user records. Everything a user saves (dashboards, alerts, watchlist, saved areas, assessments, keys) stays in their own browser, or on their own computer in the desktop app |
| Pro page (`#pgPro`, `renderPro`) | "Coming soon". Lists the planned additions with no prices; teams are pointed to `ENQ` (`enquiries@constraintiq.uk`) |
| Entitlement switch | `isPro()` is always `false` |
| Free limits in code | Compare days 31 days (`cmpMax`); Owners over a period 184 days (`ownMax`); Battery revenue 92 days (`brMax`); watchlist 3 stations (`WATCH_FREE`); data product downloads locked on the public site (`DL_LOCK`: chart, schema and the first 100 rows shown) |
| Other caps (product choices, not commercial) | Saved areas 10 (`AR_SAVE_MAX`); saved site assessments 6 (`SCR_CMP_MAX`); batteries side by side 5 (`BRC`); Europe zones compared 5 (`EU_CMP_MAX`); alert history 200 (`AL_KEEP`) |
| Europe downloads | Locked on the public site whatever the tier (`lockedFor`), because of ENTSO-E's terms |
| Earlier payment build | Stripe Checkout plus Ed25519-signed keys checked in the page, no database (`worker/pay.mjs`, commit `92fa16a` on branch `pro`). Taken out on 20 December 2026, with its terms of sale |
| Server | One Cloudflare Worker: static page, daily pages from the `snapshots` branch, the Europe proxy (rate limited) and the visit counter. No database |

**A limit set in the browser is a product choice, not access control.** The page is public and fetches Elexon and NESO itself, so anyone can read its code or call the same sources. A paid tier has to sell what the browser can't do alone:
- history kept and served by the site;
- downloads and an API served from the site's own store;
- alerts that run while the browser is closed;
- shared team workspaces;
- support and custom work.

Lifting a browser cap for paying users is a convenience to them, not a lock on everyone else.

## 2. Proposed tiers

The tiers follow the work package. The **Change from today** column marks where the package's list would take something away from free users. Under the package's own rule ("do not change existing user entitlements without explicit approval"), each of those rows needs the owner's decision. The recommendation is in §3.

### Free

| Feature | Today | Proposed | Change from today |
|---|---|---|---|
| Public market summaries: Command Centre, daily brief, day pages, league pages, RSS | Free | Free | None |
| Basic charts: every dashboard chart, interactive, with image and citation | Free | Free | None |
| Educational content: Balancing and your bill, the guide, glossary, About | Free | Free | None |
| Selected historical analysis: Compare days, Owners over a period, Battery revenue | Free, with the caps in §1 | Free, same caps | None |
| Insights, What needs fixing, Where to build, Your area, Live grid, 48h forecasts, Europe | Free | Free | None |
| Data products: catalogue, chart, schema, 100-row sample | Free | Free | None |
| Full data product downloads | Locked on the public site (email to ask), except battery data for the last 30 days, free since 28 December 2026; open in the desktop app and local copies | Professional on the public site; desktop and local copies unchanged | None (already locked) |

### Professional (one person)

| Feature | Today | Proposed for Professional | Change from today |
|---|---|---|---|
| Advanced analysis: longer windows | 31 / 184 / 92 days | Compare days a year, Owners over a period three years, Battery revenue a year, served from the site's saved days | Addition only |
| Battery benchmarking | Battery revenue free to 92 days; 5 side by side | Longer windows; benchmark against the fleet over a year; more side by side | Addition only. **Owner decision** if the free page were cut |
| Owner analysis | Rankings, governance and drill-down free | Free view kept; Professional adds owner history over three years and full owner CSVs | Addition only. **Owner decision** if any free view moved |
| Historical comparisons | Two periods side by side free to 31 days a side | Longer periods | Addition only |
| Saved dashboards | Free, unlimited, kept in the browser | Free kept; Professional adds sync across devices and scheduled reports run by the server | Addition only. Moving dashboards behind payment would take them from current users: **not recommended** |
| Exports | Reports and chart images free; data product CSVs locked on the public site | Every Great Britain data product download (not Europe) | Addition only |
| Alerts | Free, run in the browser or desktop app while it is open | Free kept; Professional adds alerts run by the server, by email | Addition only. Moving alerts behind payment: **not recommended** |
| Watchlist | 3 stations | Unlimited | Addition only |

### Enterprise (an organisation)

| Feature | Proposed | Needs |
|---|---|---|
| API access | Keyed REST API over the site's own store (§6) | Accounts, keys, metering, API terms |
| Portfolio monitoring | A named set of stations, owner groups or batteries with daily summaries, alerts and a monthly report | Accounts, server store, the daily job extended |
| Team accounts | Organisation, seats, roles (owner, admin, member), shared dashboards and portfolios | Accounts and a database |
| Custom reporting | Branded or scheduled reports on the standard report frame (`repStd`) | Server-side report runs |
| Bespoke analytical features | By arrangement | Contract and statement of work |

## 3. Recommendation on existing users

Keep everything that is free today free. The package lists saved dashboards, alerts, owner analysis, battery benchmarking, historical comparisons and exports as Professional. All but exports are free now, and people may have dashboards and alerts saved in their browsers.

Recommended approach: Professional adds depth (longer history, server-run alerts and reports, sync, full downloads, unlimited watchlist). It removes nothing. If the owner prefers to move a feature behind payment, the proposal is:
- 60 days' notice on the site;
- what is already saved in a browser keeps working;
- only new use beyond the free level is limited.

This is listed as decision D1 in §10.

## 4. Entitlements in the page

One table in the page, replacing the scattered limits, with today's numbers as the free values, so introducing it changes nothing for anyone:

```
const TIERS_PRO = {cmpDays: 366, ownDays: 1096, brDays: 366, watch: Infinity, dl: true, srvAlerts: true, sync: true, api: false, seats: 1};
const TIERS = {
  free: {cmpDays: 31, ownDays: 184, brDays: 92, watch: 3, dl: false, srvAlerts: false, sync: false, api: false, seats: 1},
  pro:  TIERS_PRO,
  ent:  {...TIERS_PRO, api: true, seats: 'by contract', portfolio: true, customReports: true}
};
const tier = () => ENT?.t || 'free';  // ENT from a verified key or session; 'free' when none
const can = k => !!TIERS[tier()][k], lim = k => TIERS[tier()][k];
```

- `cmpMax`, `ownMax`, `brMax`, `WATCH_FREE`, `DL_LOCK` and `isPro` become `lim(...)` and `can(...)`; `proNote` stays.
- `lockedFor` keeps Europe locked for every tier.
- The desktop app, `file:` and localhost copies keep their current behaviour, `ADMIN_ON` included.
- A test pins `TIERS.free` to today's values, so a change to free use can't slip in.

Proposed numbers above are placeholders for the owner to set (D2).

## 5. Accounts, payments and storage

Two stages, so nothing is built before it is needed.

### Stage 1: Professional with signed keys (no accounts)

Reuses the `92fa16a` design:
- Stripe Checkout;
- the Worker signs an Ed25519 key with tier and expiry;
- the page checks it with the public key, so free visitors make no extra calls;
- the key is refreshed against Stripe near expiry;
- Stripe's portal handles cancellation.

The site keeps no customer record; Stripe holds it.

Covers longer windows, full downloads and the unlimited watchlist; server-served history comes from the `snapshots` branch and its aggregates. It cannot cover alerts run by the server, sync, seats or the API: they need somewhere to keep each customer's settings.

### Stage 2: accounts (for Enterprise and server features)

| Piece | Proposal |
|---|---|
| Store | Cloudflare D1 (SQLite) bound to the Worker; KV for sessions |
| Sign-in | Email magic link (a transactional email provider; Cloudflare's own sending reaches verified addresses only), or sign-in with Google or Microsoft for organisations. No passwords kept |
| Session | Signed, `HttpOnly`, `Secure`, `SameSite=Lax` cookie: the site's first cookie, strictly necessary for signed-in use; the privacy page changes (D5) |
| Payments | Stripe Checkout and Billing; a Stripe webhook updates `subscriptions`; Stripe Tax for VAT if registered |
| Tables | `accounts (id, email, created)`, `orgs (id, name, stripe_customer)`, `members (org, account, role)`, `subscriptions (org, tier, status, period_end, stripe_sub)`, `api_keys (id, org, hash, scopes, created, last_used, revoked)`, `usage (key, day, calls)`, `items (id, owner, kind: dashboard / alert / watchlist / portfolio, body JSON, updated)`, `audit (at, actor, action, target)` |
| Keys | API keys shown once, stored as SHA-256 hashes, scoped (read data, read portfolio), revocable; logged through `redact` |
| Limits | Workers Rate Limiting per key (as `PROXY_RL` per address), plus daily quotas from `usage` |
| Alerts | Cron trigger on the Worker after the daily snapshot (07:40 and 12:40 UTC): evaluates each saved rule with the page's own `alEval` logic (moved into a shared module), sends one email per new finding (`sig` de-duplication as now) |
| Data rights | Each user can export and delete their account and items; deletion removes D1 rows and cancels in Stripe |

The current free site keeps working with no account and no cookie.

## 6. API (Enterprise)

Read-only, versioned, JSON or CSV, served by the Worker from the site's own store:

| Endpoint | From |
|---|---|
| `GET /api/v1/days?from&to` | `snapshots/days/*.json` (headline, totals, brief, owner groups, stations) |
| `GET /api/v1/days/{date}/stations` | the same, per station |
| `GET /api/v1/stations/{key}?from&to` | `stations/<key>.json` |
| `GET /api/v1/owners?from&to` | aggregated from the saved days, split by stake (`OWNERS`, with confidence and source) |
| `GET /api/v1/batteries?from&to` | Battery revenue built server-side (Balancing Mechanism from saved days; NESO's auction results; the wholesale estimate marked ESTIMATED) |
| `GET /api/v1/reference/{owners|locations|pipeline|queue}` | the built-in reference files with their editions |

Every response carries:
- the data status labels (`DQ`) and the dataset ids;
- the credits from `dsCredits` (Elexon's BMRS statement, NESO's);
- `generated` and the edition.

Excluded from the API, and from every paid export:
- ENTSO-E's restricted items;
- Nord Pool messages;
- Octopus tariffs;
- the unsettled European sources;
- products built on Open-Meteo, until a paid plan is in place.

## 7. Proposed commercial restrictions (for approval)

| # | Restriction | Applies to | Why | Status |
|---|---|---|---|---|
| R1 | Longer windows for Compare days, Owners over a period and Battery revenue | Professional and up | Served from the site's saved days | Proposed |
| R2 | Full Great Britain data product downloads on the public site | Professional and up | Already locked for everyone today | Proposed (no change for free) |
| R3 | Europe downloads and API never sold | All tiers | ENTSO-E terms; WP-028 | Already in force |
| R4 | No Nord Pool, Octopus or unsettled European data in paid features | All paid tiers | WP-028 | Proposed |
| R5 | Demand model and forecasts left out of paid features until Open-Meteo is on a paid plan | All paid tiers | Open-Meteo free API is non-commercial | Proposed |
| R6 | Server-run alerts and scheduled reports | Professional and up | Needs storage per customer | Proposed |
| R7 | Unlimited watchlist | Professional and up | Free stays at 3 | Proposed |
| R8 | API access, portfolios, seats, custom reports | Enterprise | Needs accounts | Proposed |
| R9 | One person per Professional subscription; sharing a key breaks the terms | Professional | Keys are bearer tokens | Proposed |
| R10 | API fair use: per-key rate and daily quota | Enterprise | Protects the sources and the Worker | Proposed |
| R11 | Paid outputs carry the source credits and "not affiliated or endorsed" | All tiers | Elexon and NESO licences | Proposed |
| R12 | No free feature removed, and saved data kept, unless the owner decides otherwise with notice | Everyone | Package rule | Proposed |

## 8. What switching on payments would take (not done)

1. Owner decisions D1 to D6 (§10) recorded.
2. Legal review done, and terms of sale, privacy and refunds written (WP-028 §7).
3. Stripe account, products and prices (test mode first).
4. Worker secrets set with `npx wrangler secret put`, never in the repo: `STRIPE_SECRET`, `LICENCE_PRIV`, and for Stage 2 the webhook secret and the email provider's key.
5. Variables set: `PRICE_MONTH`, `PRICE_YEAR`.
6. A configuration flag the owner sets (`PAY_ON = "1"` in `wrangler.toml`). Without it every payment route answers 503 and the page shows "Coming soon", as now.
7. Tests for the tier table, key checks and the webhook, then a staged launch on a preview copy.

## 9. Conditions before charging anyone

From WP-028:
- an Open-Meteo paid plan (or R5);
- consent from Nord Pool, if its messages are ever to come back (taken off 28 December 2026);
- an answer on Octopus;
- a decision on trading as an individual or a company;
- VAT position;
- consumer cancellation rights for digital content;
- a privacy page covering payments, accounts and the session cookie.

## 10. Decisions for the owner

| # | Decision | Recommendation |
|---|---|---|
| D1 | Keep every free feature free, or move some (dashboards, alerts, owner analysis, battery benchmarking) to Professional | **Decided by the owner, 22 December 2026: keep them free.** Professional adds depth only |
| D2 | Professional limits and prices | Set after the legal and licence conditions are met |
| D3 | Stage 1 only (keys, no accounts) first, or go straight to accounts | Stage 1 first; accounts when the first Enterprise customer needs them |
| D4 | Seller: individual or a company | For legal and tax advice |
| D5 | Introduce a session cookie for signed-in users | Only with Stage 2, with the privacy page updated |
| D6 | Paid Open-Meteo plan, or leave the forecasts out of paid features | Decide before Stage 1 |
