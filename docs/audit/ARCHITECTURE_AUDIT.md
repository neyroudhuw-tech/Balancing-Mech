# ConstraintIQ: architecture audit (WP-001)

Audited at commit `a61d868` (main, 21 December 2026). Nothing in the application was changed for this audit.
Line numbers refer to `app/index.html` at that commit; function names are the stable reference.

## 1. Summary

ConstraintIQ is one self-contained web page (`app/index.html`, about 2.0 MB, 8,659 lines) with no framework and
no build step. The same file runs in three hosts:

| Host | How the page is served | What the host adds |
|---|---|---|
| Desktop app "ConstraintIQ" (Electron 45, Windows) | `main.js` loads `app/index.html` from disk (`file:`) | `window.bmw` (via `preload.js`): tray, notifications, start with Windows, error log file, encrypted key store, Europe and Claude calls from the main process, Admin "Write to repo" |
| constraintiq.uk (Cloudflare Worker `balancing-mech`) | `worker/index.js` serves `app/` as static assets | Server-rendered daily pages (`worker/pages.mjs`), the Europe proxy (`proxy.js`), visit counting (`worker/visits.mjs`), security headers |
| GitHub Pages copy | `.github/workflows/pages.yml` publishes `app/` | Nothing (Europe needs a proxy address) |

There is no application server, no database and no user accounts. All analysis runs in the visitor's browser
against public APIs (mainly Elexon Insights and the NESO data portal), with results cached in the browser.

## 2. Repository structure

| Path | Role |
|---|---|
| `app/index.html` | The whole UI: HTML (lines 1–1383), three `<style>` blocks (22–693), one main `<script>` (1384–8659). Lines 1480–1522 hold about 1 MB of generated reference data. |
| `app/fonts/` | Inter and Space Grotesk, self-hosted (SIL OFL). |
| `app/og.png`, `app/_headers` | Link-preview card; security headers for files served without the Worker. |
| `main.js`, `preload.js` | Electron main process and the `window.bmw` bridge. |
| `europe.js` | ENTSO-E and European source allow-lists, rate limiter, ZIP reader, token and key stores (no Electron imports, so tests and the Worker can load it). |
| `ai.js` | Claude API request checker and fetcher for the Dashboard builder's AI help. |
| `proxy.js` | Stateless proxy for European sources without CORS (used by the Worker and `npm run web`). |
| `worker/` | Cloudflare Worker: `index.js` (entry), `visits.mjs` (routing, page-load counting, security headers), `pages.mjs` (daily HTML pages, sitemap, RSS, OG images). |
| `data/` | Source-of-truth CSV/JSON reference data (owners, locations, batteries, pipeline, areas, TEC queue, price cap, shapes, config, EU owners). |
| `scripts/` | `build-*` (download and rebuild data from registers), `sync-*` (write data into the page between markers), daily jobs (`snapshot-daily.mjs`, `forecast-daily.mjs`), `period-report.mjs`, `serve.mjs`, `visits.mjs`, `admin-write.mjs`. |
| `test/` | `headless.test.mjs` (126 tests, jsdom against fake APIs), `pages.test.mjs` (6), `visits.test.mjs` (5). |
| `.github/workflows/` | `pages.yml` (test and publish), `snapshot.yml` (daily pages data), `forecast.yml` (forecast track record). |
| `wrangler.toml` | Worker config: assets, Analytics Engine, rate limiting, custom domain, preview copies. |
| `installer.nsi`, `build/` | Hand-written NSIS installer (Linux builds) and icons. |
| `docs/gate2-plan.md` | Plan for the Gate 2 work and the paid tier. |
| `CLAUDE.md`, `README.md` | Detailed developer and user documentation (CLAUDE.md is about 120 KB and is accurate against the code checked in this audit). |

## 3. Frontend

- **Framework:** none. Plain DOM with template strings (`innerHTML`) and an `esc()` helper for escaping.
  About 456 named `function`s plus many `const` arrow functions, all in one global script scope.
- **Entry point:** the main `<script>` at line 1384. Start-up order: constants and generated data, `store`
  (localStorage wrapper), the link reader (line ~8200, reads `?p=` and other keys once), `loadAdmin`, then the first
  `showPage` and the first day load.
- **Pages:** 17 `<section id="pg…">` containers toggled by `showPage(p)` (line 5465). The dashboard (`#pgData`) has
  five views (`DVIEW`: overview, day, live, compare, owners) shown by CSS on `#pgData[data-view]`. See
  ROUTE_INVENTORY.md.
- **Reusable components (functions, not components in a framework sense):**
  - Charts: `drawLines`, `drawCols`, `drawMix`, `drawStackBars`, `drawScatter`, `drawWaterfall`, the builder's
    `drawBars`, all wired by `icWire` (line 2358) for legend chips, zoom, overlay, readout, keyboard and detail panels;
    `mount(id, draw)` re-draws on resize (`ResizeObserver`).
  - Maps: `renderMapInto` (1869), `placeStations` (1594), `mapBase`, `mapNames`, `regionLayer`, `qScale`,
    `wireZoom`; Where to build and Your area use plain SVG builders (`sitMapSvg`, `arMapSvg`).
  - Data products: `PRODUCTS` registry (40 products), `renderProduct` (6891), `renderCatalog` (7210), `csv()` (5030),
    `notebook` (6787).
  - Jargon tips: `JT`, `jt()`, `fillJt`. Copy-as-image and citation: `chartImage` (2448), `tableImage`, `chartCite`.
  - Reports: `insReport`, `periodReport`, `sitReport`, `arReport`, `specDoc` (standalone HTML, inline styles, no scripts).
- **Styling conventions:** CSS custom properties (colours `--offer`, `--bid`, `--trade`, `--total`, fuel colours
  `--f-*`, map scale `--q0…--q5`, `--canvas`, `--card`, `--ink`, `--line`…), `light-dark()` for themes, a `LOOK` style
  block applied after the main one, `.band` cards, `.hero` gradient. Light by default; Light/Dark/Auto switch
  (`bmw_theme`). 23 media queries (breakpoints at 640, 760, 900, 1000, 1100, 1280 px) and `prefers-reduced-motion`.
  184 `aria-` attributes in static HTML plus many in generated markup.
- **State:** module-level globals (`MODEL`, `PAGE`, `DVIEW`, `PF`, `OWN`, `BR`, `EU`, `DEM`, `LAB`, `ADMIN`, …).
  Remembered choices in localStorage (`bmw_*`, about 45 keys) and reflected in the URL (`urlState`, `syncUrl`).

## 4. Backend

There is no application backend. Server-side code is limited to:

1. **Cloudflare Worker** (`worker/index.js` → `worker/visits.mjs#route`): serves `app/` via `env.ASSETS`; routes
   `/proxy/*` to `proxy.handle`; routes daily pages to `worker/pages.mjs`; counts page loads in Workers Analytics
   Engine; adds security headers; per-IP rate limit on proxy calls (`PROXY_RL`, 120/min).
2. **Daily pages** (`worker/pages.mjs`): reads JSON from the orphan `snapshots` branch on raw.githubusercontent.com
   (edge-cached 10 minutes) and renders plain HTML for `/day/`, `/station/`, `/league`, sitemap and RSS.
3. **Electron main process** (`main.js`): IPC handlers (`bmw:*`) for keys, Europe, Claude, admin, logs.
4. **GitHub Actions jobs** that run the page in jsdom against the real APIs and commit results to orphan branches.

## 5. Data fetching

- `get(path)` (line 1424): Elexon Insights wrapper, 60 s timeout on headers and body, up to three retries.
  `pool(tasks, n)` limits concurrency (8 for the 100 settlement-stack calls of a day).
- NESO data portal: CKAN `datastore_search_sql` and `package_show` (`getNeso`, `nesoAction`, `nesoYears`).
- `loadDay(D)` (line 2110) fetches 12 context datasets plus 100 stack calls plus 12 PN calls, then `compute()`
  (line 2159) builds the day model `M`. See DATA_FLOW_DIAGRAM.md.
- Other loaders run on demand: `loadCosts`, `loadDemand`, `loadLab`, `loadTrack`, `loadTariffs`, `loadBr`,
  `loadLive`, `loadEurope`, `loadZone`, `loadNat`, `loadUmm`, `loadRd`, `simDay`, `loadCurt`, `loadVs`,
  `loadBriefHist`.
- European sources without CORS go through `window.bmw.europe.*` (desktop IPC) or `webBridge` → `/proxy/*` (browser).
- Partial failures are recorded (`M.failed`, `M.stackFail`, `M.pnFail`) and named in the status line; incomplete
  days are not cached.

## 6. Storage

| Store | Where | What | Notes |
|---|---|---|---|
| In-memory day cache | `CACHE` (12 days) | Full day models | Recent days (< 3 days old) expire after 1 hour |
| `LMEM` | memory | Light day totals for recent days | 1 hour |
| IndexedDB `bmw` / store `l2` | browser | Light day totals and station offers/bids for Compare days and Owners over a period | Only days ≥ 3 days old; localStorage fallback `bmw_l2_<date>` with eviction |
| localStorage `bmw_ref` | browser | Elexon BM unit reference | 7 days |
| localStorage `bmw_*` | browser | Choices, dashboards (`bmw_dash`), watchlist, admin overrides (`bmw_admin`), keys in browser copy (`bmw_entsoe`, `bmw_eukeys`, `bmw_aikey`, not encrypted), experiment log | About 45 keys |
| Settings folder (`%APPDATA%\ConstraintIQ\`, or the older `BM Winners` where there is one) | desktop | `entsoe.json`, `keys.json`, `ai.json` (encrypted with `safeStorage` where Windows allows), `overrides.json`, `error.log` | |
| Orphan branch `snapshots` | GitHub | `days/<date>.json`, `index.json`, `league.json`, `stations*.json`, OG cards | Replaced on every run (single commit) |
| Orphan branch `forecasts` | GitHub | `forecasts.csv` track record | Append-only by design |
| Workers Analytics Engine | Cloudflare | Page loads (`bmw_visits`, `bmw_visits_preview`) | Hashed visitor id, no IP stored |
| Repository `data/` | git | Reference data (source of truth), synced into the page | |

There is no relational database and no server-side store of user data.

## 7. Background jobs

| Job | Schedule | What |
|---|---|---|
| `snapshot.yml` → `scripts/snapshot-daily.mjs` | 07:40 and 12:40 UTC | Runs the page in jsdom against Elexon/NESO, saves `daySnap(M)` per day, aggregates league and stations, draws OG cards, force-replaces the `snapshots` branch |
| `forecast.yml` → `scripts/forecast-daily.mjs` | 13:15 UTC | Forecasts tomorrow's demand with the page's model, scores past days, appends to the `forecasts` branch |
| `pages.yml` | on push to `main` | `npm test`, then publish `app/` to GitHub Pages |
| Cloudflare Workers Builds | on push to `main` (and preview on other branches) | Deploys the Worker and assets to constraintiq.uk. Configured in Cloudflare, not in this repo; it does **not** wait for `npm test` |
| In-page timers | while open | Live map refresh every 5 min (`liveTimer`), national operator panels every 5 min (`NAT_EVERY`), morning alert in the desktop app |

## 8. Authentication and authorisation

- **No user authentication exists.** There are no accounts, sessions or roles.
- **Admin gating** is by host, client-side: `ADMIN_ON` (line ~5440) is true for the desktop app, `file:`, localhost
  and tests; on public hosts the menu entry is removed and `showPage('admin')` falls back to the dashboard. Admin
  changes only ever affect the visitor's own browser (`bmw_admin`) or, from source in the desktop app, the local
  repository (`admin-write.mjs`). There is no server-side admin endpoint to protect.
- **Pro:** `isPro()` always returns false; locked downloads (`DL_LOCK`, `lockedFor`) are a client-side courtesy,
  not access control (the data is computed in the browser).
- **Proxy:** origin allow-list plus per-IP rate limit; requests without an `Origin` header (e.g. curl) are allowed.
- **Third-party keys** belong to each user (ENTSO-E token, Fingrid/TenneT/Netztransparenz keys, Anthropic key).

## 9. Desktop application dependencies

- Electron 45.5.0, electron-builder 26.18.0; `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`,
  window-open and navigation handlers send external links to the system browser.
- Single instance, tray, close-to-tray, `--hidden` start with Windows, Start menu AppUserModelID for notifications.
- `window.bmw` surface: `desktop`, `show`, `getLogin`, `setLogin`, `version`, `onCheck`, `logError`, `europe.*`,
  `ai.*`, `admin.*`. The page must work when it is undefined (browser copies), and it does (checked in this audit).
- The desktop app and the website share the same `index.html`; there is no sync between them. Desktop-only
  features: notifications and morning alert, start with Windows, error log file, encrypted key storage, Write to
  repo, Europe without a proxy.
- Desktop release discipline: `package.json` version is still 1.1.0; code signing and auto-update are not done.

## 10. Tests

- `npm test` = `node --test` over `test/*.test.mjs`: **137 tests, 137 pass** (run in this audit, 3 min 23 s).
- `headless.test.mjs` loads the real page in jsdom with `fake-indexeddb` and fake upstreams (Elexon, NESO,
  Open-Meteo, Octopus, ENTSO-E, national operators, Claude, postcodes.io). `window.__bmwTest` exposes internals.
- Data-consistency tests check every generated block matches its `data/` file. All ten `sync-*` scripts were also run
  in this audit and reported "no change".
- There are no tests against the real APIs in CI apart from the two daily jobs, no browser (Playwright) tests, no
  visual or accessibility tests, and no type checking or lint.

## 11. Deployment

- Push to `main` deploys production twice: Cloudflare Workers Builds (constraintiq.uk, workers.dev) and GitHub
  Pages. Other branches get a Cloudflare preview copy (`[previews]` in `wrangler.toml`).
- Secrets: `VISIT_SALT` (Worker secret), `CF_ACCOUNT_ID` and `CF_API_TOKEN` (only for `npm run visits`, local).
  None are in the repository (checked: no keys or tokens in tracked files).
- Desktop: `npm run dist` on Windows produces the NSIS installer; not part of CI.

## 12. Verification done in this audit

- `npm ci` and `npm test`: 137/137 pass.
- All ten `sync-*` scripts: generated data in the page matches `data/`.
- `npm run web` plus headless Chromium: every `?p=` key in ROUTE_INVENTORY.md opens the expected page, sets the
  menu's current item and the tab title, with no script errors. Live data could not be checked from this cloud
  session because `data.elexon.co.uk` is not on its network allow-list; the pages showed their failure states.
