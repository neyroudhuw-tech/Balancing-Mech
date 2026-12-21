# ConstraintIQ: development risks (WP-001)

Audited at commit `a61d868`. Severity: **High** (could break production, mislead users or block a work package),
**Medium** (slows work or erodes trust), **Low** (housekeeping).

## 1. Architecture and change risks

| # | Risk | Severity | Evidence | Mitigation |
|---|---|---|---|---|
| A1 | **Every work package edits one 2 MB file.** All UI, logic and about 1 MB of generated data live in `app/index.html` in one global scope. Parallel work collides, diffs are hard to review, and a stray global can break unrelated pages. | High | 8,659 lines; 456 named functions plus arrow consts; 17 pages share globals (`MODEL`, `PF`, `PAGE`…) | One work package at a time (as the master plan says). Small, well-named commits. Do not reorganise the file as a side effect of a feature. If a split is ever wanted, propose it as its own work package with the trade-offs (the lone-file and `file:` desktop modes depend on it). |
| A2 | **Push to `main` deploys production with no test gate on Cloudflare.** Workers Builds deploys constraintiq.uk on every push to `main`; only the GitHub Pages workflow runs `npm test`. | High | `pages.yml` runs tests; Workers Builds is configured in Cloudflare, outside the repo | Always work on a branch and merge by pull request after `npm test` passes; use the Cloudflare preview copy of the branch to check before merging. Consider a required status check on `main` (repository setting, owner decision). |
| A3 | **No backend, accounts or server storage.** Several later packages need them: WP-012 "receive updates", WP-017 share and scheduled reporting, WP-021 email alerts, WP-029 subscriptions, WP-020 search over saved items across devices. | High | No database, no auth, `isPro()` always false | Owner decision before Phase 5: either build those features browser-only (saved in localStorage, no email), or add a backend (e.g. Cloudflare D1/KV plus an auth provider), which is a new architecture and a new privacy and terms position. Do not build placeholders. |
| A4 | **Two money bases.** Headline £ and owner groups use indicative cashflows; prices, × market, system-flag shares, half-hour charts and zero-PN use stack volume × original price. WP-004 forbids conflicting definitions. | High | `compute` (line 2159): `offCF`/`bidCF` vs `offCost`/`spOff` | Document both precisely (WP-023) before WP-004 relabels anything. Label which base each figure uses; never add one to the other. Do not change either silently. |
| A5 | **Admin "authorised administrators" has no authentication behind it.** Admin is hidden on public hosts by hostname (`ADMIN_ON`) and only changes the visitor's own browser or a local repo. | Medium | line 5438 | Keep it that way in WP-002 (the requirement is already met in effect: there is no public admin endpoint). Real roles only arrive with A3. |
| A6 | **Pro locks are client-side.** Locked downloads and free limits are courtesy, not access control; the data is computed in the visitor's browser from public APIs. | Medium | `DL_LOCK`, `lockedFor`, `cmpMax` | Any paid tier that must be enforced needs server-side work (A3). Note in WP-029. |
| A7 | **Global functions with side effects on page change.** `showPage` runs `renderArea()` on every page change because of a missing brace: `if(PAGE==='siting')renderSiting();renderArea();`. Harmless today (it renders into a hidden page) but costs time and is easy to copy. | Low | line 5482 | Fix in WP-002 (navigation) with a test, as a deliberate change. |
| A8 | **The URL contract is wide.** 13 query keys plus aliases (`battrev`, `products`, `thr`) are shared by links in the wild, daily pages and the RSS feed. | Medium | ROUTE_INVENTORY.md §3 | WP-002 must keep every key and alias working; add a test per alias before moving menu items. |

## 2. Data integrity risks

| # | Risk | Severity | Evidence | Mitigation |
|---|---|---|---|---|
| D1 | **Indicative settlement moves.** All BM figures are indicative; final runs (SF, R1…) change them, and cached days (≥ 3 days old) are kept as first fetched. | High | `loadDay`, `putLight` | WP-024: label figures INDICATIVE with the run date; WP-026: decide when cached days are refreshed. |
| D2 | **Ownership has no effective dates.** `owners.csv` (`station_key, station, owner_group, share, basis, source, note`) holds today's ownership only, so a period in the past is attributed to current owners. WP-011 forbids that silently. | High | `data/owners.csv` header | WP-025 schema change (effective from/to), its sync script, Admin editor and tests; until then, state "current ownership" on period views. |
| D3 | **Lead-party fallback is inference.** Unmapped stations fall back to `LEAD_OWNER` regexes; "basis = lead party" rows are not separately checked. | Medium | `ownersOf`, owners.csv `basis` | Map these to WP-011's confidence levels (checked → Verified; lead party → Inferred; none → Unmapped) without inventing a "High confidence" level that has no basis in the data. |
| D4 | **Approximate locations.** Some `locations.csv` rows are placed by hand at a town (`basis = approximate`); some battery links are `probable`. | Medium | `data/locations.csv`, `data/batteries.csv` | Keep showing the basis; WP-005 station detail and WP-019 profiles must carry it. |
| D5 | **Missing data as zero.** The code mostly guards this (failed parts named; trades shown as a dash), but new aggregations can easily sum missing days as 0. | Medium | `missing trades show as a dash…` test | Every new period measure needs a coverage count and a test with a failed day. |
| D6 | **Estimated figures beside measured ones.** Battery wholesale is an estimate from PNs × MID; replays and the sandbox are models. | Medium | `brWsDay`, `simRun` | WP-024 labels (ESTIMATED / modelled) in tables, charts and exports. |
| D7 | **Hand-maintained reference values go stale.** BSUoS rates, bank holidays (`BANKHOL`), boundary names (NESO renames groups), the price cap, REPD and TEC editions, the Elexon credit year. | Medium | CLAUDE.md "Keep it current" notes; Admin health checks one of them | WP-018 freshness monitoring should cover each, with the edition date shown. |

## 3. Security and privacy risks

| # | Risk | Severity | Evidence | Mitigation |
|---|---|---|---|---|
| S1 | **Plaintext keys in browser copies.** ENTSO-E token, national source keys and the Anthropic key are kept in localStorage (`bmw_entsoe`, `bmw_eukeys`, `bmw_aikey`); the page says so. Any XSS would expose them. | Medium | `webBridge`, `aiAsk` | WP-027: consider session-only storage by default with an opt-in "remember", and keep the desktop's encrypted store. |
| S2 | **`script-src 'unsafe-inline'`.** Needed by the single-file design; relies on consistent escaping (`esc()`) of every external string put into `innerHTML`. | Medium | CSP meta tag | WP-027: audit `innerHTML` sinks fed by external data (Nord Pool messages, warnings, REPD names). |
| S3 | **Proxy is open to non-browser callers.** Requests with no `Origin` are allowed; the in-memory rate limiters are per Worker isolate; the Workers rate limit is per IP. | Low | `proxy.js#allowed` | Add the Cloudflare WAF rule for `/proxy/*` (already advised in CLAUDE.md). |
| S4 | **Desktop app is unsigned with no auto-update.** | Low | CLAUDE.md "Not yet done" | Owner decision; outside the website packages. |

## 4. Licensing and commercial risks

| # | Risk | Severity | Mitigation |
|---|---|---|---|
| L1 | **Open-Meteo's free API is non-commercial.** The demand model and forecasts depend on it; a paid tier would breach the terms. | High (for WP-029) | Paid Open-Meteo plan or another source before charging. |
| L2 | **ENTSO-E prices, load, generation and outages are not freely re-usable.** | Medium | Keep Europe out of Pro and exports (already so); review in WP-028. |
| L3 | **Several European source terms are unsettled** (Nord Pool UMM, Octopus, Elia, ODRÉ/RTE, REE, TenneT, Netztransparenz). | Medium | WP-028, qualified review. |
| L4 | **Terms of use were not reviewed by a solicitor;** a paid tier needs terms of sale. | Medium | WP-028. |

## 5. Delivery and verification risks

| # | Risk | Severity | Mitigation |
|---|---|---|---|
| V1 | **Live data cannot be checked from this cloud session.** `data.elexon.co.uk` (and the other API hosts) are not on the session's network allow-list, so "verify in the running application" with real data is impossible here. Pages open and show their failure states. | High (for WP-004 onwards) | Allow `data.elexon.co.uk` and `api.neso.energy` (at least) in the project's cloud environment network settings, or verify on the owner's machine or the Cloudflare preview copy of each branch. |
| V2 | **Tests use fakes only.** 137 tests pass against fake upstreams; real-API shape changes are caught only by the daily jobs. | Medium | Keep fakes in step; add a smoke check that runs the daily job on a branch before merging large changes. |
| V3 | **The test suite takes about 3.5 minutes** and is one 264 KB file. | Low | Run only the failing tests while fixing; whole suite before each commit. |
| V4 | **No browser, accessibility or visual tests.** WP-002/003/033 need responsive and keyboard checks. | Medium | Use the pre-installed Playwright for ad hoc checks per work package; consider a small Playwright suite later (adds no runtime dependency). |
| V5 | **Master work package vs existing design rules.** Some asks conflict with standing rules in CLAUDE.md: e.g. WP-004 "AI-generated commentary" vs the neutral generated briefs; WP-008 alert thresholds vs "never a cause"; WP-002 menu pages that do not exist yet. | Medium | Treat CLAUDE.md's neutrality and "no placeholders" as binding; raise conflicts at the start of each package. |
| V6 | **Desktop release versioning has lapsed.** `package.json` is still 1.1.0 although CLAUDE.md asks for a bump each release. | Low | Decide whether website releases bump it; at least bump before the next installer. |

## 6. Defects observed during the audit (not fixed; no code was changed)

1. `showPage` calls `renderArea()` on every page change (missing braces, line 5482). Low impact.
2. Insights writes `ins=` (empty) to the address when no piece has been chosen yet. Cosmetic.
3. A direct `?p=admin` link opens the Command Centre even on localhost. This is by design
   ("never reopened at start-up"), but it means admin links cannot be shared, which WP-030 may want to revisit.
