# BM Winners

Windows desktop app (Electron) that shows who got paid to balance the GB grid: Balancing Mechanism offers and bids by station, lead party, fuel and owner group, plus NESO trades, from Elexon's public Insights API. A Europe page covers the other European bidding zones from the ENTSO-E Transparency Platform. Owner: Huw Neyroud (BA, GB energy market data).

The website is **ConstraintIQ** (constraintiq.uk; called BM Winners until December 2026, which the About page says). Everything visitors see, reports, downloads and file names say ConstraintIQ. The desktop app, its settings folder (`BM Winners`), the repo, `bmw_` storage keys, `window.bmw` and the dashboards export kind (`bm-winners-dashboards`) keep the old name so nothing saved breaks.

## Layout

- `app/index.html`: the whole UI in one file (HTML, CSS and JS inline, no framework, no build step). Also works opened straight in a browser.
- `main.js`: Electron main process. Single instance, tray icon, close-to-tray, start with Windows (`--hidden`), and it sets the Start menu shortcut's app ID so Windows notifications work.
- `europe.js`: Europe queries for the main process (no Electron imports, so the tests load it): ENTSO-E's allowed parameters, the token store, a rate limiter and a ZIP reader; the open sources' allow-list (`OPEN`); and the keyed sources' allow-list, key store and fetcher (`KEYED`, `keyStore`, `keyedFetcher`). See Europe.
- `ai.js`: the Claude API for the dashboard builder's AI help (no Electron imports): the request check (`cleanBody`: model, fields and sizes the builder uses), the fetcher that adds the user's key (`claudeFetcher`) and the key store's sources (`SOURCES`, used with `europe.keyStore`). See Dashboard builder.
- `preload.js`: exposes `window.bmw` (`desktop`, `show`, `getLogin`, `setLogin`, `version`, `onCheck`, `logError`, `europe`: `status`, `setKey`, `query`, `fetchJson`, `keys`, `setKeys`, `fetchKeyed`, `ai`: `status`, `setKey`, `ask`, and `admin`: `load`, `save`, `repoStatus`, `repoRead`, `repoWrite`, `readLog`, `clearLog`, `openLog`, `openSettings`). The page must keep working when `window.bmw` is undefined.
- `app/og.png`: the link preview card (1200 × 630) named by the `og:` and `twitter:` tags in the page's head, which point at `https://constraintiq.uk/`. Made by screenshotting an HTML card (the GB outline from `GB.land` on the hero green) with Edge headless; remake it if the name or tagline changes.
- `app/fonts/`: Inter and Space Grotesk (variable woff2, latin and latin-ext, SIL OFL), so nothing loads from Google. A lone copy of `index.html` falls back to system fonts.
- `data/owners.csv`: station → owner group mapping, one row per owner stake. This is the source of truth.
- `scripts/sync-owners.mjs`: writes the owner map into `app/index.html` between `OWNERS:BEGIN` and `OWNERS:END`. Never hand-edit that block.
- `data/locations.csv`: station → latitude and longitude, one row per station key. `basis` is `site` (from the Power Station Dictionary, MIT licence in `data/locations-LICENSE.txt`, or from REPD where `source` is `REPD <id>`; those keys become `LOC_REPD`) or `approximate` (placed by hand at the town or substation in the unit's name; not checked).
- `scripts/sync-locations.mjs`: writes `LOC` and `LOC_APPROX` between `LOCATIONS:BEGIN` and `LOCATIONS:END`. It warns on coordinates outside GB and on duplicate keys.
- `data/batteries.csv`: one row per battery station (from Elexon's unit list) with proposed links to REPD and the TEC register; see Batteries. Built by `scripts/build-batteries.mjs`; `data/batteries-review.csv` holds verdicts on single links; `data/batteries-meta.json` the register editions; `data/batteries-SOURCES.txt` the licences.
- `data/battery-pipeline.csv`: every GB battery project in REPD that is operating, under construction, consented or in planning, with its site (`data/pipeline-meta.json` the edition). Built by `scripts/build-pipeline.mjs`; never hand-edit it. `scripts/sync-pipeline.mjs` writes `PIPE` between `PIPELINE:BEGIN` and `PIPELINE:END`. See Where to build.
- `data/area-projects.csv`: every renewable and storage project in REPD of 1 MW or more (and every battery) that is operating, under construction, consented or in planning, with the council its site is in (from `data/shapes.json`) and the planning authority that decided it (`data/areas-meta.json` the edition). Built by `scripts/build-areas.mjs`; never hand-edit it. `scripts/sync-areas.mjs` writes `AREA` between `AREAS:BEGIN` and `AREAS:END`. See Your area.
- `scripts/sync-batteries.mjs`: writes `BATT` and `BATT_META` between `BATTERIES:BEGIN` and `BATTERIES:END`, with only links marked `reviewed` or `confident`.
- `scripts/build-map.mjs`: writes the GB outline (`GB`: projected SVG paths, projection constants and the maps' wider frame `fx`, `fw`; `near` is the neighbouring land in the frame: Ireland, the Isle of Man, France, the Low Countries, Germany, Norway, the Channel Islands, clipped to it) between `MAP:BEGIN` and `MAP:END`, from Natural Earth's 1:50m map units GeoJSON. You only need to run it if the outline or the map's extent changes.
- `data/shapes.json`: the 14 grid regions (NESO's GB DNO licence areas, one per GSP group, `_A`…`_P`; NESO Open Data Licence, from British National Grid) and Great Britain's 350 councils (ONS Local Authority Districts, May 2026, BGC; OGL v3, contains OS data © Crown copyright), projected like the outline and simplified (rings as flat integer arrays in tenths of a map unit). Built by `scripts/build-shapes.mjs` (downloads both, or `--dno f --lad f [--lad f…]`); never hand-edit it. `scripts/sync-shapes.mjs` writes `SHAPES` (`{R: {_A: [path, x, y]…}, L: [[code, name, path, x, y]…]}`) between `SHAPES:BEGIN` and `SHAPES:END`. Run it when ONS or NESO publish new boundaries, then `npm run areas` (councils come from it).
- `scripts/build-europe-map.mjs`: writes the Europe outline (`EUMAP`) between `EUMAP:BEGIN` and `EUMAP:END`, from the same Natural Earth file, clipped to the view. Run it only if the outline or the extent changes (`npm run europe-map -- <geojson>`).
- `data/eu-owners.csv`: European owner groups, one row per regular expression matched against a company name (`applies_to` `company`: Nord Pool's market participant) or a plant or unit name (`plant`: ENTSO-E units, German redispatch). `basis` is `name` (the group is in the company's name), `known` (widely published ownership; needs a `source`) or `tso` (a grid operator).
- `data/pricecap.csv`: Ofgem's price cap, one row per period (from 2019-01-01), payment method (`dd`, `sc`, `ppm`) and fuel (`elec`, `gas`): typical kWh, typical bill, standing charges a year, unit rate (p/kWh), standing charge (p/day), and the bill split into wholesale, network, policy, operating, margin, adjustment and VAT. Built by `scripts/build-pricecap.mjs` from Ofgem's default tariff cap level workbook. Never hand-edit it.
- `scripts/sync-pricecap.mjs`: writes `CAP` between `PRICECAP:BEGIN` and `PRICECAP:END`, and warns if a row's parts don't add up to its bill.
- `scripts/sync-eu-owners.mjs`: writes `EU_OWNERS` between `EUOWNERS:BEGIN` and `EUOWNERS:END`, and warns on bad patterns or a `known` row with no source.
- `test/headless.test.mjs`: runs the page in jsdom against a fake Elexon API (with `fake-indexeddb`). It sets `window.__bmwTest` before the page runs to shorten timeouts, skip retry waits and reach internal functions (`stationKey`, `compute`, `holdback`, `dayCache` and so on); the page exposes nothing unless that object exists.
- `data/config.json`: extra station names, BSUoS rates (`bsuos`) and the live map's grid boundaries (`bounds`).
- `scripts/sync-config.mjs`: validates `config.json` and writes `CFG` between `CONFIG:BEGIN` and `CONFIG:END`. `BSUOS` and `BOUNDS` in the page are `CFG.bsuos` and `CFG.bounds`.
- `scripts/admin-write.mjs`: `mergeChanges` folds the Admin page's changes into the three data files (rows replaced in place, CSV line endings kept); `writeRepo` writes them and runs the three sync scripts. `main.js` calls it only when running from source.
- `proxy.js`: the BM Winners proxy for the browser copy (see Browser copy). `worker/visits.mjs` counts page loads on the Worker (see Browser copy, Visits). Stateless; reuses `europe.js`'s allow-lists. Runs from `scripts/serve.mjs` (`npm run web`) or as the Cloudflare Worker `balancing-mech` (`wrangler.toml` at the top, `worker/index.js`), which also serves `app/` as static files. Cloudflare's Workers Builds deploys it from GitHub on every push to `main`, so `wrangler.toml` must stay at the top of the repo and keep the name `balancing-mech`. Branches other than `main` get a preview copy (`wrangler preview`), which needs the `[previews]` block in `wrangler.toml`; its page loads go to the dataset `bmw_visits_preview`.
- `.github/workflows/pages.yml`: on every push to `main`, runs `npm test` and publishes `app/` to GitHub Pages.
- `.github/workflows/forecast.yml` and `scripts/forecast-daily.mjs`: the daily demand forecast track record (see Forecasts).
- `.github/workflows/snapshot.yml`, `scripts/snapshot-daily.mjs` and `worker/pages.mjs`: the daily pages (see Daily pages).
- `installer.nsi`: hand-written NSIS installer, used only when building on Linux (see Build).

## Commands

```
npm install          # first time
npm start            # run the app from source
npm test             # headless page tests plus owner-map check
npm run owners       # after editing data/owners.csv
npm run locations    # after editing data/locations.csv
npm run config       # after editing data/config.json
npm run batteries    # re-download REPD, the TEC register and Elexon units and re-link batteries
npm run batteries:sync   # after editing data/batteries.csv or the review file
npm run pipeline     # re-download REPD and rebuild data/battery-pipeline.csv (each quarter), then:
npm run pipeline:sync
npm run tec          # re-download NESO's TEC register and rebuild data/tec-queue.csv (the connection queue), then:
npm run tec:sync
npm run areas         # re-download REPD and rebuild data/area-projects.csv (each quarter, with the pipeline), then:
npm run areas:sync
npm run shapes        # re-download NESO's grid regions and ONS's council boundaries (when they change), then:
npm run shapes:sync
npm run europe-map -- <ne_50m_admin_0_map_units.geojson>   # only if the Europe outline changes
npm run eu-owners    # after editing data/eu-owners.csv
npm run pricecap -- <default-tariff-cap-level.xlsx> <url>   # after each Ofgem cap announcement
npm run pricecap:sync    # after editing data/pricecap.csv
npm run report -- <from> <to> [folder]   # the period report (HTML) and owners CSV, against the real Elexon API
npm run dist         # Windows installer via electron-builder (run on Windows)
npm run web          # browser copy with the proxy at http://localhost:8787
npm run visits [-- 7]   # visits to the Cloudflare copy (needs CF_ACCOUNT_ID and CF_API_TOKEN)
node scripts/forecast-daily.mjs <forecasts.csv>   # forecast tomorrow and score earlier days (the daily job does this)
npm run snapshot -- <folder> [date…]   # save days for the daily pages, against the real APIs (the daily job does this)
```

`npm start` runs as "BM Winners (dev)", with its own settings, cache and tray icon, so it can run beside the installed app. It never registers itself to start with Windows.

Run `npm test` before every commit. Bump `version` in `package.json` (and `installer.nsi` if used) for each release.

## Windows setup (once)

In PowerShell:

```
winget install -e --id Git.Git
winget install -e --id OpenJS.NodeJS.LTS
winget install -e --id Anthropic.ClaudeCode
```

Then open a new PowerShell window so the new commands are on the path, and run:

```
cd $HOME\Documents
git clone https://github.com/neyroudhuw-tech/Balancing-Mech
cd Balancing-Mech
npm install
npm test
claude
```

## Data: Elexon Insights API

Base `https://data.elexon.co.uk/bmrs/api/v1`. Public, no key, CORS open. The page's CSP allows `connect-src https://data.elexon.co.uk https://api.neso.energy` (plus the Europe, carbon, Octopus, Open-Meteo and Claude API hosts) (NESO only for the live boundary flows) and fonts from `'self'`, so any new host must be added there.

Live view: `/datasets/FUELINST` (5-minute generation and interconnector flows), `/datasets/BOALF` (acceptances), `/datasets/PN?settlementDate=&settlementPeriod=` (all units' plans for one period, about 2,800 rows), `/system/frequency`.

- `/balancing/settlement/indicative/cashflows/all/{offer|bid}/{date}`: per-unit cashflows, about 3.3 MB a day each. These drive the offer and bid totals.
- `/balancing/settlement/stack/all/{offer|bid}/{date}/{sp}`: acceptances for volumes, prices and the system flag. Rows with a numeric `id` are BSAD (NESO trade) lines: skip them. About 10 rows a day have a null `id`: skip those too.
- `/datasets/DISBSAD?from=&to=`: NESO trades. The range must sit within one calendar date, so a day is fetched as D 00:00–23:59 plus D-1 22:00–23:59 (`getDis`).
- `/balancing/physical?dataset=PN&dataset=MELS`: use `MELS`; `MEL` is rejected.
- `/reference/bmunits/all`: lead party, fuel, loss factor, GSP group, interconnector. Cached for 7 days in localStorage (`bmw_ref`).
- Transmission units have no GSP group. Region comes from the most common GSP group among embedded units sharing the same loss factor.
- Interconnector BM units map to a link from the first three characters of the asset code (IFG→IFA, I2G→IFA2, ILG→ElecLink, ING→Nemo, IBG→BritNed, IVG→Viking, ISG→NSL).
- All figures are indicative settlement. Final runs (SF, R1 and later) will move them.

Station key: `stationKey(ngu)` strips the trailing unit number (`SEAB-1` → `SEAB`, `DIDCB5` → `DIDCB`). Owner mapping and the station tables both use this key.

## Owner groups

- Each `station_key` can have several rows. Shares must add to 1; the sync script warns if not.
- `basis` is `checked` (ownership verified against `source`) or `lead party` (the lead party is in the owner group; not separately checked).
- In the app, stations not in the CSV fall back to the `LEAD_OWNER` regex list (RWE Generation, SSE Generation/Thermal/Battery, Drax Power/Pumped, SP Renewables, VPI, Zenobē, Pivoted Power). Anything else is "Not mapped".
- Known caveats:
  - Marchwood is tolled to SSE.
  - TRIG's 17.5% of Beatrice is being sold to Equitix.
  - Sutton Bridge's ultimate owner is not confirmed.
  - Uniper is about 99% owned by the German state.
  - Cashflow is not profit.
- Reference workbook with winter 2026/27 totals and sources: https://claude.ai/artifact/U1D4dLejf9D397CBLx27H3

## Fetching and errors

- `get()` abandons a request after 60 s (headers and body) and retries up to three times, so a stalled connection can't freeze a load or the morning alert.
- Partial data is never silent: failed stack half-hours (`M.stackFail`), physical notifications (`M.pnFail`) and context datasets (`M.failed`) are named in the status line. A day with any of these missing is not kept in the in-memory cache, so loading it again retries.
- `logErr(where, err)` writes to the console and, in the desktop app, to `error.log` in the settings folder (`%APPDATA%\BM Winners\`, or `BM Winners (dev)` from source). It rolls over to `error.log.1` at 1 MB. The tray menu has "Open error log". Use `logErr` in any new `catch` that would otherwise swallow an error.
- If the page process crashes, `main.js` logs it and reloads the window.

## Data products

- `PRODUCTS` lists one product per chart and table: 14 for the loaded day, plus Compare days, demand forecast misses, Owners over a period, and its week-by-week and by-region products. Each has `about`, `source`, `notes`, `filters`, a `summary` (the summed-up numbers behind the chart) and a `detail` (full detail). Each of those has a `grain`, `fields` (column name, label, type and a plain-English description) and `rows(p, M)`. Most products also have `draw` for the chart.
- `renderProduct` draws the page: what it covers, the filters, the chart redrawn from the filtered summary, the downloads (summary CSV, detail CSV, schema JSON), a preview (first 100 rows) and the schema for the chosen table.
- Filters live in `PF` and are shared between products, but each product only applies the ones in its `filters` list. The kinds are `date` (loads that day), `time`, `region`, `owner`, `fuel`, `lead`, `link`, `party`, `by` (what to add up by), `days` (within compared days) and `period` (adds up a new period). The chart, preview and downloads all use the same filtered rows (`PDATA`).
- An owner filter keeps stations the group has any stake in, with whole-station figures; only "add up by owner group" splits by stake. NESO trades are dropped from the half-hour product once it is filtered by station attributes.
- Each product also gets a "Data product: …" link under its chart or table on the dashboard (`anchor`, or `host` where the link should go elsewhere). The last product opened is remembered (`bmw_page` = `product`, `bmw_prod`).
- **Locked downloads on the public site** (`DL_LOCK` = not `ADMIN_ON`): a product's page shows the chart, the first 100 rows as a sample and the schema, but the four downloads (summary CSV, detail CSV, schema JSON, Python notebook) are marked locked. Choosing one, or "Unlock downloads", opens a note (`lockHtml`, `#pLock`, state `PLOCK`) asking the visitor to email `CONTACT` to find out how to get access, with a `mailto:` naming the product (`lockMail`). The desktop app, `file:` and localhost copies and the tests keep the downloads.
- **Data products page** (`#pgProducts`, `renderCatalog`, `CAT_GROUPS`, menu entry "Data products", `bmw_page` = `products`): every product as a card with its name, `about` and what it covers now (`pCovers`, marked ready when `pAvail`), grouped Great Britain one day, over a period, Reference and Europe. A card opens the product's page (`openProduct`), which has "‹ All data products" back (`data-pg-go`). The menu lists no products itself.
- To add a product, add an entry to `PRODUCTS` with a description for every field. Its card and dashboard link appear by themselves, and the test checks every column has a description.
- **Download specification** (menu, About; `#specBtn`, `SPEC`, `specDoc`): saves `bm-winners-specification.html`, a plain breakdown of the pages, dashboard sections, data products (from `PRODUCTS`) and data sources, with caveats. Update `SPEC` when a page, section or data source is added.

## Insights

- Page **Insights** (`#pgInsights`, `renderInsights`, menu entry under Dashboard, `bmw_page` = `insights`; the chosen piece is `bmw_ins`): short written pieces, each built from data already in the app into one shape (`{ready, kick, title, stand, keys, parts: [{h, ps, bars, table}], cant, method, file}`), drawn by `insHtml`. A piece that isn't ready says what it needs and offers the step (`act`).
- Pieces (`INS_PIECES`):
  - **Who earned what from constraints, by owner group** (`pieceCons`, `insCons`): from the period under "Owners over a period" (`OWN`; "Add up winter to date" fills the form and runs it). Turn-down paid (positive bids, day by day) in North and South Scotland by owner group, split by stake, with wind's share, the year earlier where added up, the top stations, NESO's own constraint cost for the published days (`COSTS`), and turn-up in England and Wales (other 12 regions, no interconnectors) with gas's share. Station fuel is the most common fuel of its units (`stFuel`). The title says "winter 2026/27 to date" when the period starts on 1 October (`perTitle`).
  - **What balancing cost over the last 12 months** (`pieceCosts`): `costSpan(365)`, constraints by month, categories, the household figure and the early warning.
  - **The day in balancing** (`pieceDay`): the loaded day: owner groups by money paid to turn up, Scotland turn-down (called constraints only when it is £100k or more and at least a tenth of turn-up south), high prices, batteries against gas, and the fuel mix findings.
  - **How close NESO's demand forecasts get** (`pieceDemand`): from `DEM`.
- "Download as a report (HTML)" (`insReport`: inline styles, no scripts) and "Copy as text" (`insText`, clipboard; says so where there is none).
- The commentary is generated from the numbers. Keep it neutral, and keep "What the data can't show" with each piece (cashflow is not profit; a wind farm's bid often reflects the subsidy it gives up; the BM does not label constraint actions).
- To add a piece, add a builder to `INS_PIECES` and call `renderInsights` wherever its data changes.

## The daily brief

- Up to four takeaways under the hero's figures (`#brief`, `renderBrief`), worked out by `dayBrief(M, hist)`, a pure function of the loaded day (and of earlier days' headlines). The daily job calls it through `daySnap(M, hist)`, so the dashboard and the day pages say the same thing. Each line is `{k, h, fig, t}`:
  - `spread`: the volume-weighted price of turn-up NESO flagged as system actions (`soFlag`) against flagged turn-down (per half-hour `offSysV`, `bidSysV` from the stack), and the gap between them. Not a matched cost: the data doesn't pair actions.
  - `bound`: NESO's day-ahead forecast of each boundary's flow and limit (`BOUND_RES`, one query per day with the day load, `bndSql`, `bndDay`, `M.bnd`) for the boundaries in `BOUNDS`; the one whose half-hours at 95% of its limit or more (`BRIEF_TIGHT`) carried the most flagged money, with that share. Boundaries tight in exactly the same half-hours are named together. The forecast is of flow before NESO's actions; the line says the timing lines up, not that the boundary caused the actions. If the forecasts fail, `M.bnd` is null, the line is left out and the brief and the snapshot's `fail` say so.
  - `tight`: wind outturn against Elexon's day-ahead wind forecast (published 09:00 the day before), how much of the money for actions not flagged as system actions fell in the quarter of half-hours with the largest misses, the lowest de-rated margin, and half-hours whose average accepted offer was 5× the market index or more (`BRIEF_T`).
  - `hist`: the day's total against the median of the saved days in the 30 before it (10 or more), and the median of the five earlier days with the closest average wind and demand (`dayWD`). In the dashboard the saved days come from `/data/index.json` (the Worker), so this line appears only on constraintiq.uk and workers.dev (`loadBriefHist`).
- Not in it yet: NESO's demand forecast error (the day load doesn't fetch it; `DEM` loads later), and "Zero-PN dependency" and how many units competed in a region per half-hour (phase 2). Keep the lines neutral: never "skipped batteries", never a cause.

## Daily pages

- Plain HTML pages that search engines and link previews read, served by the Worker (`worker/pages.mjs`, called from `route` before `env.ASSETS`): `/day/` (the latest day), `/day/<date>`, `/station/<key>` (this winter, day by day), `/league` (wind farms paid most to turn down this winter, stations paid most to turn up, highest £/MWh this month with 500 MWh or more), `/sitemap.xml`, `/rss.xml` (the last 30 days; also `/feed.xml`), `/data/index.json` (the saved days' headlines, for the dashboard's brief), `/robots.txt` and `/og/day/<date>.png` (the day's preview card; the site card where there is none). No scripts but a JSON-LD description, their own CSP (`PAGE_CSP`; `secured` keeps it), the Elexon and NESO credits and the caveats on every page. The dashboard's own `og:` tags are rewritten to the day a link opens on (`?date=`), else the latest day (`withPreview`).
- The data comes from the orphan branch `snapshots` on raw.githubusercontent.com (`SNAP_URL` in tests), cached at the edge for 10 minutes (a missing file for 30 seconds, `SNAP_TTL`, so a new day appears soon after it is saved). `.github/workflows/snapshot.yml` runs `scripts/snapshot-daily.mjs` at 07:40 and 12:40 UTC (or by hand with dates): the dashboard in jsdom against the real APIs, one day at a time through the form, saving `T.daySnap(M)` (the page's own figures: headline, finding, the brief, totals, average wind and demand (`windMW`, `demMW`), Scotland turn-down, gas and batteries, carbon, top 12 owner groups, every station paid £1 or more with fuel, region, owner and lead party) as `days/<date>.json`. Days are done oldest first, each compared with the days saved before it. It redoes the last three days, fills up to 100 missing days since 1 October 2026 (`all` redoes every saved day, after the snapshot's contents change), keeps an earlier snapshot over one with failed parts, then writes `index.json`, `league.json`, `stations.json` and `stations/<key>.json` (`aggregate`; turn-down counts days the bids came to more than zero) and draws each card with headless Chrome (`cardHtml`; skipped with a warning where there is none). The branch is replaced each run (one commit). A day takes about 4 s.
- In the page: "Page for this day" in the hero (`#dayPg`, `dayPageLink`) and "League tables" in the menu (`#leagueLnk`), only where the Worker serves them (`DAYPAGES`: constraintiq.uk and workers.dev).
- Keep the wording neutral, as in the Insights. Tests: `test/pages.test.mjs` (the sums, and every route through `route` with a fake branch) and the headless `daySnap` test.

## Lenses

- Chips above the dashboard's hero (`#lensBar`): Everything, Trading, Assets and investment, Policy and media, My bill (`LENSES`, `LENS`, remembered as `bmw_lens`, in links as `lens=`). The data and the page stay the same; a lens only changes the view.
- `applyLens` moves the lens's sections (`order`, by section id: `moneySec`, `rankSec`, `mapSec`, `downSec`, `trdSec`, `holdSec`, `sysSec`, `cmpSec`, `ownSec`, `costSec`, `demSec`, `tarSec`, `battSec`, `mixSec`, `alertsBand`) straight after the hero, then the rest in their usual order (`LENS_HOME`). Nothing is hidden, so links into sections still work; the DOM order changes, so the tab order follows.
- `renderLens` adds four headline figures to the hero (`#lensFigs`, `lensFigs(M, k)`: `[label, figure, line, section]`, each with "See the detail" to its section) and "Go deeper" links to pages (`pages`). Called from `renderAll`, `renderTariffs` (Agile) and `applyLens`.
  - Trading: system buy price over the market index, lowest de-rated margin, money in half-hours with no plan to run (`M.hold`, the units checked), stations at the × market threshold.
  - Assets: gas's share of the turn-up MWh taken from gas and batteries (not a "skip rate": the data can't show a battery was free and passed over), batteries' net £ per MW, turn-down paid in Scotland, turn-up in England and Wales (`evNorthSouth`).
  - Policy: the day's balancing cost, Scotland turn-down, the largest owner group, carbon intensity.
  - My bill: the home's share of the day, the BSUoS rate now, Agile's 16:00–19:00 average, the cleanest half-hour.
- Trading and Assets are `dense`: `#pgData.lens-dense` folds every `p.why` behind a "? Why this matters" button (`wrapWhy`, `.whyt`, `aria-expanded`).
- A new dashboard section needs an id on its `section.band` to be placed by a lens. Keep the figures neutral.

## Explanations on the data page

- **Comparisons** (`loadVs`, `renderVs`, `VS`): after a day loads, the hero figures for offers, bids, BM net and NESO trades get ▲/▼ against the day before and the average of the 7 days before. They come from `loadLight`, one day at a time, in the background. Days still being revised are kept in memory for an hour (`LMEM`), so loading a day again does not refetch them. The tests switch comparisons on only with `openPage({compare: true})`, so request counts elsewhere are unaffected.
- **Jargon notes** (`JT`, `jt(text, key)`): dotted-underlined terms with a `data-tip`, shown on hover and on keyboard focus (Escape hides). Static HTML uses `data-jt="key"`, filled by `fillJt`. Add new terms to `JT` rather than writing tips inline.
- **Summaries:** `#bidSum` (turn-down totals), `#rgSum` (`regionSentence`: "most" at 50% or more, otherwise "the biggest share") and the "Why this matters" notes under each system chart.
- **Station table** (`renderStationRank`, `RS`): search across name, code, lead party and owner; sort from the select or the column headers (remembered as `bmw_rsort`); an Owner column; the top three by money paid are marked 1, 2 and 3 whatever the order.
- `ticks()` always extends past the data, so the top and bottom of every chart have a label.

## Interactive charts

- `drawLines`, `drawCols`, `drawMix`, `drawStackBars`, `drawScatter` and the builder's `drawBars` share one layer, `icWire`, called after drawing with what was drawn (`{n, a, N, x, at, plot, tip, legend, ovl, detail}`). It adds:
  - a toolbar before the chart (`.icbar`): legend chips (`data-ick`) that show or hide a series (they replace a static `.legend` just before the chart, which is hidden), the overlay select, "Reset zoom" and a hint
  - a readout (`.icread`) with every series at the pointer, and a crosshair (`.icx`)
  - drag across the plot to zoom (`.icsel`; the stretch in view is `icWin`; the y axis rescales to it)
  - click a point, or Enter, for the rows behind it in a panel after the chart (`.icdet`, `icDetailFor`): a tile's or chart's own `o.detail`, then on a data product's page that product's full-detail rows for the point (`icProdDetail`, matched on `sp`, `start`, `date`…), then on a chart of the loaded day the half-hour's figures and the units paid most (`icDayDetail`, with "Open this half-hour as data", `data-ichh`), else the series values
  - keyboard: the chart is focusable; ← → move, Home and End, + and − zoom around the point, 0 resets, Enter opens the detail, Escape closes it (then resets the zoom)
- **Overlay** (charts of the loaded day only: `data-icday` on the element, or a day product on its page): another half-hourly measure of the day from `OVL` (system buy price, market index, demand, wind, interconnectors, margin, offers, bids, NESO trades, gas and wind generation, carbon intensity), drawn dashed and scaled to fit the chart's own axis, so every chart keeps one y-axis. Its real values are in the readout and its range in the toolbar.
- State per chart is in `ICS[id]` (`hide`, `z`, `ovl`, `cur`, `det`), kept while the page is open; `mount` records each chart's redraw in `MDRAW[id]`. `data-iclabel` names the chart for screen readers.
- **Copy image** and **Copy citation** end every toolbar (`.icshare`, `data-icimg`, `data-iccite`). `chartImage` draws the chart on a canvas at 2× (`chartSvg` inlines computed styles) with its title (`chartTitle`), the day, the legend and "constraintiq.uk" at the foot, and copies it as PNG, or saves `constraintiq-<chart>-<date>.png` where the clipboard can't take images. `chartCite` gives `ConstraintIQ, "<title>", <day>. … <link> (accessed <today>).` with the link the address bar would share.
- **Tables as images** (`tableRows`, `tableCanvas`, `tableImage`, `pngOut`; the button is `cardImgBtn(selector, title, what it covers)`, `data-cardimg`): a table drawn on a canvas in the page's colours with its title, what it covers, up to 30 rows (station codes and buttons left out) and `IMG_FOOT` ("Source: ConstraintIQ (constraintiq.uk) · Derived from Elexon and NESO data", also at the foot of chart images). On Where to build's region table and wind farms, and Battery revenue's ranking. A chart that isn't interactive (the waterfall `#wf`) gets `data-svgimg`, which calls `chartImage`.
- Only elements with an id in the document are interactive. Charts drawn into a stand-in object (the period report, the siting brief) come out as before, with `data-tip` hit areas.
- Tests: `sized(el)` gives a jsdom element a size, `placed(el)` a position for pointer events; then `T.MDRAW[id]()`.

## Dashboard builder

- Page **Dashboard builder** (`#pgBuild`, `renderBuilder`, menu entry after Data products, `bmw_page` = `builder`): named dashboards of tiles, kept in localStorage `bmw_dash` (`{v:1, cur, boards: {name: {tiles}}}`, `BLD`). New, rename, delete (asks once more), Export and Import (JSON, `kind: 'bm-winners-dashboards'`; import merges and numbers clashing names, `bldImport`).
- A tile (`bldClean` keeps only known products, fields and choices): `{id, title, product, table ('summary' | 'detail'), chart ('line', 'bar', 'stack', 'scatter', 'table', 'number'), x, y [number fields], series (a text field to split by, top 10), agg (sum, avg, min, max, count), filters [{f, op: eq|ne|gt|lt|has, v}], sort (x, desc, asc), limit, index, wide, note, noteAt}`.
- `bldData(t)` takes the product's rows as its page shows them with no filters (`bldRows` sets `PF` to no filters and puts it back; cached per render in `BROWS`), applies the tile's filters, groups by x (and series) and adds up. Numbers and dates on x are sorted; text is kept in order unless sorted by size. `index` shows each series as a percentage of its own largest value, so measures in different units can share the one axis (the tile says so when they are mixed). A tile whose product isn't ready says what it needs (`pCovers`).
- Tiles are drawn with the interactive charts (`bldDraw`; a point's detail is the product rows behind it, `bldDetail`). Each tile can move up and down, go wide, be edited (`BED`, the editor with a live preview), be removed, give its points as CSV (`bldPoints`) and be explained by the AI.
- **AI help** (`BAI`, `aiHtml`, `aiAsk`): the Claude API (`claude-opus-5-5`, API version `2026-10-21`, structured output through `output_config.format` JSON schemas `AI_TILES` and `AI_NOTE`, effort `medium`, `fallbacks: 'default'` with the beta `server-side-fallback-2026-07-01`). Raw `fetch`, not the SDK: the page has no build step.
  - "Suggest tiles" (`aiSuggest`, `AI_SYS_TILES`) sends the request and `aiCatalogue()`: each product's id, name, description, whether it is ready, what it covers, and per table the grain and every field's name, label, type and description; for ready products also the values each text column takes (15 or fewer) and up to three summed-up (summary) rows. Never detail rows. Proposals that name a product or field the app doesn't have are dropped; the user adds them one by one or all.
  - "Explain (AI)" (`aiExplain`, `AI_SYS_NOTE`) sends the tile's spec, the product's description and notes, the columns used and the summed-up points it draws (200 at most), and keeps the neutral commentary and its caveat in the tile (`note`).
  - The key: in the desktop app it goes to the main process (`window.bmw.ai.setKey`) and is kept in `ai.json` in the settings folder with `europe.keyStore` (encrypted with `safeStorage` where Windows allows); the page only sends request bodies (`window.bmw.ai.ask` → `bmw:aiAsk` → `ai.claudeFetcher`, which checks them with `cleanBody`, adds the key and retries 429 and 5xx twice). In a browser copy the key is kept in localStorage `bmw_aikey`, not encrypted (the page says so), and the page calls `https://api.anthropic.com` itself with `anthropic-dangerous-direct-browser-access` (the API allows it, so the proxy isn't needed and the key goes to no one else). Neither path logs the key.
  - Without a key the builder works fully and the AI box says it needs one.
- Keep the AI wording neutral, like the Insights: it describes, it doesn't explain causes. The tile says the commentary was written by Claude from its numbers.
- Tests: `openPage({claude})` with `fakeClaude` (checks the key is only in the header and that no detail rows are sent); the desktop path with `opts.bmw` `{ai}`; the `ai.js` module test covers `cleanBody`, the key store and `claudeFetcher`.

## Fuel mix

- Dashboard section **Fuel mix: what kept the lights on** (`#mixSec`, `renderMix`, `mixPoints`, `drawMix`) and the product `fuelmix` (`MIX_PRODUCT`). `buildMix(D, raw, M)` runs in `loadDay` and gives `M.mix`: per half-hour MW by group (`MIXG`: FUELHH codes to gas, nuclear, wind, solar, biomass, hydro, pumped storage, coal, oil, other, imports; colours `--f-*`), exports and pumping kept apart, day totals in MWh, carbon intensity, and balancing by group (`bm`: each unit's `fuelOf` mapped through `BMG`).
- Sources: FUELHH (already part of the day load), Elexon's solar estimate (`/generation/actual/per-type/wind-and-solar`, `sol`; FUELHH has no solar) and the Carbon Intensity API (`api.carbonintensity.org.uk/intensity/date/{D}`, `ci`, `carbonDay`; CORS open, in the CSP). Carbon is matched to settlement periods on the system prices' start times. Either can fail without stopping the day; it is named in the status line.
- Findings (`mixPoints`, keep them neutral): the biggest source and its peak, the low-carbon share and its range, gas's share of generation against its share of turn-up money, wind turned down as a share of what it could have generated, turn-up cost in the 10 gassiest half-hours against the 10 least gassy, imports and exports, and carbon intensity.
- Tests: the fake API serves FUELHH, solar and carbon (`noCarbon` to fail it). jsdom has no layout, so the chart is checked by calling `drawMix` on a sized stand-in.

## Demand and forecasts

- Dashboard section **Demand: profiles and forecasts** (`#demSec`, `renderDemand`, `DEM`), before Tariffs. Loaded once per session after the first day (`loadDemand`), like costs; in the tests only with `openPage({demand: true})` (`demDays`, `demFc` shorten it; `fakeMeteo` and the fake `/demand/outturn` and `/forecast/demand/day-ahead/history`).
- Sources:
  - Elexon `/demand/outturn` (INDO, `initialDemandOutturn`; at most 28 days a call), two years (`DEM_DAYS`), plus today so far (`DEM.part`, for the level correction; never in `DEM.act`, which holds complete days).
  - NESO's day-ahead national demand forecast (NDF, `nationalDemand`) from `/forecast/demand/day-ahead/history?publishTime=`: for day D, the one published by noon UTC on D−1, for the last 60 days (`DEM_FC`), plus the latest for tomorrow (shown, and corrected, only once it covers the whole day: NESO's morning updates cover only part of tomorrow until about noon). NESO's record of its 09:30 forecasts for the year (`DEM.nh`, see NESO, corrected).
  - Elexon solar (`loadSolar`): the estimate (AGWS) and the day-ahead forecast (DGWS) for the two years and tomorrow, into `LAB.sol`/`LAB.solf`.
  - Open-Meteo (no key, CORS open, all hosts in the CSP): `archive-api` up to five days ago, `api` (`past_days=10&forecast_days=3`) for the rest and tomorrow, and `previous-runs-api` (`_previous_day1`, the weather as forecast a day ahead, which v5 is fitted on) for the two years, into `LAB.pwx`, with the latest forecast laid over it from the current hour on. Long ranges go in four-month pieces, three at a time, each retried once (`omSpan`): two years in one request took about 37 s. Temperature, sunshine, wind at 100 m and cloud for seven points weighted by population (`WX_PTS`), averaged per UTC hour (`omGet`). 18 points tested no better (better in December and July, worse in February).
- Day types (`dayType`, `DTYPE`): weekday, Saturday, Sunday or holiday (England and Wales bank holidays in `BANKHOL`, plus 24 December to 1 January). Add each year's bank holidays to `BANKHOL`.
- Model v5 (`SPEC_V5`, `demSpec`, `demFit`, `demPredict`; `DEM_V` 5) is v4 fitted on the weather as forecast a day ahead (`'fc'`) over two years, plus three input groups: `temp2` (cold snaps: heating degrees squared, below 10°C, below 5°C), `sunel` (sunshine × the sun's height, and the height) and `trend` (years from 2026, so older days help despite demand drifting). Two fitting options in `mkSpec`: `sk` (45: days at the same time of year in earlier years count too, `wt = max(recency, exp(−(days apart in the year / sk)²))`) and `ad` (0.6: the forecast is moved by 60% of the model's average miss from midnight to 10:00 the day before, known by noon; `levelMiss`, shown in `labExplain` as "Level"). `demSpec` falls back to v4 (`SPEC_V4`, weather as it happened) when the forecast weather doesn't load, and v3 without NESO's embedded forecasts. NESO, corrected is `SPEC_C5` (v5's inputs, forecast weather, `hl` 90, `sk` 45, no `ad`) through `corrSpec()`, else `SPEC_C`.
- Why v5 (tested 2026-12-10 with three years downloaded offline): v4 ran about 270 MW too low on average, and two-thirds of its miss was the whole day's level rather than the shape; the level miss carries over one day (correlation 0.5) but not two. Fitting on the weather that happened and forecasting on forecast weather cost about 20 MW for our model and 80 for the corrected one. Three years equally weighted was worse than one year until the trend was added; with it, two years is as good as three and better than one.
- Model v4 (`SPEC_V4`) is v3 plus NESO's forecasts of embedded (rooftop and local) solar and wind (`emb`, `loadEmb`, `DEM.emb`): from the NESO data portal dataset "Embedded Wind and Solar Forecasts", whose yearly archives (found by name through `package_show`) keep every hourly forecast with its `Forecast_Datetime`; one `DISTINCT ON` query per year takes, for each half-hour, the latest published between 18:00 and 12:00 before the day, i.e. by noon the day before (one day in 13 months had none). If tomorrow isn't in the archive yet, the current resource (`EMB_NOW`) is used. If the archive doesn't load, the dashboard falls back to v3 (`demVer`) and names it in the status line. The archives go back to 2019.
- Model v3 (`SPEC_V3`): one ridge least-squares fit per settlement period on heating and cooling degrees (now and over the last 24 hours), sunshine, cloud in daylight (`cloud`: cloud cover × a daylight factor from the sun's elevation, `sunEl`; lighting load), wind and its square, Elexon's solar, day type, time of year, the latest same-type day at least two days back and the day a week before (each with how the weather differed). Recent days weigh more (half weight after 60 days, `hl`). Trained only on days before the cut-off; Christmas is left out. The dashboard gives it the weather that happened, and says so.
- **NESO, corrected** (`SPEC_C`, `demCorr`): NESO's forecast plus half (`RES_K`) of a correction fitted per half-hour on the same inputs and NESO's forecast itself, against how NESO's forecasts missed (half weight after 90 days). It learns from NESO's own record of its day-ahead forecasts (published about 09:30 the day before; NESO data portal resource `08e41551-…`, "Day Ahead Half Hourly Demand Forecast Performance", one SQL query, `loadNesoHist`, `DEM.nh`) and is applied to the noon forecast (`nesoAt`). It needs a year of history: with 120 days it did no better than NESO.
- Why NESO's own forecast is closer than ours: weather from over 250 places refreshed every three hours, its own forecasts of embedded solar (about 17 GW) and wind (about 6.6 GW), and forecasters adjusting it through the day. NESO's day-ahead forecast is on the same basis as INDO.
- How v5 tested (2026-12-10, in the page against the real APIs, forecast weather, refitted day by day): 697 MW over 28 days and 724 over 56, against v4's 827 and 831 and NESO's 602 and 623; NESO, corrected (v5) 567 and 586. Offline, in six 56-day windows (to 8 Dec, 5 Oct, 1 Jul, 20 Apr and 10 Feb 2026 and 8 Dec 2025) v5 beat v4 in each by 6–21% and NESO, corrected beat NESO in each by 5–12%. Our model alone is still behind NESO's in most windows (it came within 5% in the summer and spring ones): NESO's edge is its weather and its forecasters, which a public model can't copy.
- How earlier versions tested (2026-12-08, forecast weather, refitted day by day): v2 1,011 MW over 28 days and 1,002 over 56; v3 862 and 926; v4 838 and 859 (offline, v4 beat v3 in four separate 56-day windows, by 6–9%); NESO, corrected 579 and 602, against NESO's 606 and 635. In an offline check over three separate 56-day windows (to 7 Dec, 5 Oct and 1 Jul 2026) the corrected forecast beat NESO in each (about 4–6%), and v3 beat v2 in each. NESO's embedded forecasts did not help the corrected forecast (NESO's own forecast already uses them), so `SPEC_C` stays on v3's inputs. Tried and not kept: NESO's effective temperature and wind cooling power (better in winter, worse in summer; in the lab as `te` and `cp`), yesterday morning's demand level, rain.
- The section: the loaded day against a typical day (`demTypical`: the median of the same day type in the four weeks before), NESO's forecast and the model (`demDay`, `demPoints`); an average weekday by season (`demSeasons`); tomorrow; the 28-day backtest (`demBacktest`); and NESO's daily forecast miss against its balancing cost (`demErrCost`, from `COSTS`, scatter `drawScatter`). Keep it neutral: going together is not causing.
- Products `demand` (day) and `demfc` (period), need `dem`.

## Forecasts

- Page **Forecasts** (`#pgForecasts`, `renderForecasts`, menu entry after Insights, `bmw_page` = `forecasts`): the demand model opened up. Opening it loads demand (`loadDemand`), the lab's extra data (`loadLab`) and the track record (`loadTrack`). Nothing renders from `DEM` while `DEM.busy` (`DEM.act` is set before NESO's forecasts arrive).
- The model is a spec, `{g, wx, hl, res, sk, ad, key}` from `mkSpec(groups, 'act'|'fc', {hl, res, sk, ad})`: feature groups `FGROUPS` (temp, sun, wind, cal, recent, week, cloud, te, cp, emb, solar, temp2, sunel, trend; `featX0` must push them in this order, each with input names and a description), built per half-hour by `featX` (cached in `XC`), fitted by `fitS(before, S)` (ridge per half-hour on days before `before`, Christmas left out, cached in `LMOD`) and run by `predictS`. With `hl`, days are weighted by half-life; with `res`, the fit is to actual minus NESO's forecast and the forecast is NESO's plus `RES_K` of it. The dashboard's model is `demSpec()` (`SPEC_V5`; see Demand and forecasts for the fallbacks); `demFit`, `demPredict` and `demX` go through it. The lab has "Fitting" (recency weighting, the same time of year (`FS.sk`), the morning level correction (`FS.ad`)) and "Correct NESO's forecast instead", and "Try NESO, corrected" (`corrSpec`). `bmw_fspec` carries `v5: 1`; older saved choices are dropped for v5's.
- **Test a model** (`labTest(S, n)`): each of the last n days is predicted from a fit on the days up to two before it (`before` = D−1), the way the dashboard and the daily job use it, and scored against the actual and NESO's noon-before forecast, plus an equal blend, drawn against the actual for every half-hour of the test days (`fcBlendRows`, `#cFcBlend`) and added to the by-half-hour and one-day charts. `labGroups` splits the miss by day type, temperature band and sunshine tercile; `labExplain` lists each input × weight for one half-hour. Choices are remembered as `bmw_fspec` (`FS`); every test is logged in `bmw_flog` (`logRun`, CSV download).
- Lab data (`LAB`, loaded by `loadDemand` since v5; `loadLab` only fills in what is missing): Open-Meteo's previous-runs API (`previous-runs-api.open-meteo.com`, variables with `_previous_day1`: the forecast made a day ahead; in the CSP) for the "as forecast" weather; Elexon solar (the dashboard loads the year's estimate), actual (AGWS, `/generation/actual/per-type/wind-and-solar`) and day-ahead (DGWS, `/forecast/generation/wind-and-solar/day-ahead?processType=day%20ahead`), fetched 6 days a call by `elexonWeeks` (7 at most, and the last day of a range comes back with one half-hour). Elexon published no solar for 28 Nov to 3 Dec 2026; `solAt` fills gaps from sunshine (`solFit`, per half-hour) and `solNote` says how many test days that covers.
- Versions: `DEM_LOG` records each change to the dashboard's model with how it tested; `DEM_V` is the current one. When the dashboard's model changes, add a row (test with forecast weather too) and bump `DEM_V`. v5 (2026-12-10) is the current one. The offline bench (three years of demand, NESO's forecasts, weather per point, solar and embedded forecasts in one file, walk-forward tests by window) is not in the repo.
- **Track record**: `.github/workflows/forecast.yml` runs `scripts/forecast-daily.mjs` daily at 13:15 UTC (after NESO's noon forecast). It runs the page in jsdom (`__bmwTest` `{demand, lab}`, the page's own day load answered with nothing), forecasts tomorrow with `demPredict`, and keeps `forecasts.csv` (`date, sp, model, ours_mw, neso_mw, actual_mw, made_at, corr_mw`; `corr_mw` from v3) on the orphan branch `forecasts`, committed by github-actions. A day's forecast is never rewritten; NESO's figure becomes the noon-before one and the actual is added once the day is complete. The page reads it from `raw.githubusercontent.com` (`TRACK_URL`, in the CSP; 404 means not started) with `trackRows`.
- **Fitting without freezing the page**: fitting the model on two years froze the page for 13 to 15 s on every visit (measured 2026-12-14 in Chrome on the Cloudflare copy). `fitS` is split into `fitSp` (one half-hour); on the page `renderDemand`, `renderForecasts` and `renderInsights` go through `lazyRender` → `afterFits`, which runs the renderer with `FIT_LAZY` set, so a missing fit throws `FitNeed` instead of fitting; `fitSA` then fits it in steps, handing the page back after about 25 ms of work (`pageTurn`), and the renderer is run again from the start. Renderers must build everything before writing to the page. `FITGEN` drops a fit whose data changed meanwhile. The dashboard's demand section waits until it is within 1,200 px of the screen (`DEM_SEEN`, `IntersectionObserver`; straight away where there is none, as in jsdom). Everything else (the daily job, the data products, the tests' own calls) still fits synchronously. After the change the longest task on a visit was 1.7 s (working out the day), and the longest demand task 0.34 s.
- Tests: `openPage({demand: true, lab: true})` (fake Open-Meteo honours the `_previous_day1` suffix; fake AGWS and DGWS take a range, `SOLAR_GAP` drops days) and a unit test of `update` in `forecast-daily.mjs`.

## Python notebooks

- Every data product's page has **Open in Python (notebook)** (`data-pact="dl-python"`, `notebook`): a Jupyter notebook (nbformat 4) with the summary and the detail as CSV inside it (read with `pd.read_csv(io.StringIO(...))`), the column descriptions, the notes and a first look in pandas. Nothing else to fetch, so it opens in Jupyter, VS Code or Colab.
- Not done: running Python in the page itself (Pyodide).

## Tariffs and the price cap

- Dashboard section **Tariffs and the price cap** (`#tarSec`, `renderTariffs`, `TAR`), after Balancing costs; region (`bmw_treg`, GSP group) and payment method (`bmw_tpay`) are remembered. Products `pricecap` (need `cap`, always available) and `tariffs` (need `tar`), both in the Reference group (`TAR_PRODUCTS`).
- **Price cap** (`CAP`, `capAt`, `capParts`): Ofgem's GB average from sheet "1b Historical level tables" of the default tariff cap level workbook. Unit rate = (cap at typical use − cap at nil use) ÷ typical kWh; standing charge = nil ÷ 365. Typical kWh per period from the Notes sheet (3,100 / 12,000 to Dec 2025, 2,700 / 11,500 to Jun 2026, then 2,500 / 9,500), so typical bills either side of those dates are not like for like. Before the levelisation allowance (since April 2024), so standing charges are about 1p a day under Ofgem's quoted rates; unit rates match Ofgem's (checked 2026-12-07: Jan–Mar 2027 32.69p and 10.96p). Oct 2022 to Jun 2023 households paid the Energy Price Guarantee instead.
- **Keep it current:** after each cap announcement (late Feb, May, Aug, Nov) download the new workbook, run `npm run pricecap -- <file> <url>` then `npm run pricecap:sync`, `npm test`, commit.
- **Octopus Energy** (`api.octopus.energy/v1`, public, no key, CORS open, in the CSP; `octGet` follows `next` pages): products are found by `display_name` (`Flexible Octopus`, `Agile Octopus`, import, not prepay), because Octopus versions the codes. Flexible: unit rates and standing charges for electricity and gas, tariff code `E-1R-{code}-{letter}` / `G-1R-…` where the letter is the GSP group without `_`; payment `DIRECT_DEBIT` or `NON_DIRECT_DEBIT` (none shown for prepayment). Agile (`loadAgile`): the London day's half-hours in time order; a day before the current product's `available_from` looks up `/products/?available_at=`. Loaded once per session after the first day, like costs (`TEST.tariffs` in the tests, `openPage({tariffs: true})` with `fakeOctopus`).
- Findings (`agilePoints`, neutral): Agile's day average against the cap, cheapest and dearest half-hours, the 16:00–19:00 peak, half-hours at or below zero, and how closely it moved with the system buy price.

## A period against a year earlier

- "Owners over a period" has a tick box, **Against the same days a year earlier** (`#oYoY`, remembered as `bmw_oyoy`). With it on, the add-up also loads the same dates a year before (`yearBefore`; 29 February has none) into `OWN.prev`. Each side keeps day totals (`byDay`) and, per station, `down`: bids added up only on days they were above zero (NESO paid the station to turn down).
- The owners table gains "Net, a year earlier" and "Change" (`times`: a ratio only when both are above zero). The block under it (`#ownRep`, `renderOwnRep`): the period against a year earlier (a change only where both have the same sign), week by week from the first day (`periodWeeks`, drawn with `drawLines`), turn-down paid, turn-up, net and battery MW by region north to south (`periodRegions`, `REG_ORDER`), and "What would help, and where" (`helpNotes`).
- **Download report (HTML)** (`#ownRepBtn`, `periodReport`): a standalone page with inline styles and no scripts (headline, the year-earlier table, week chart, owner groups, top 15 stations, a static map with boundaries, battery sites and turn-up and turn-down circles on one £ scale, regions, what would help, method). `npm run report -- <from> <to>` (`scripts/period-report.mjs`) drives the page in jsdom against the real API and saves the same report plus the owners CSV in `reports/` (git-ignored).
- Products `oweeks` and `oregions` (group period, need `own`, links under `#ownRepLinks`).
- "What would help" is pointers from where the money went (grid across the Scotland–England boundaries, storage north of them and near the turned-up plant south of them, demand and flexible supply that would gain), not a network model. Keep it neutral.

## Station map

- The day view has a map section, and "Owners over a period" shows one under its table once a period has been added up. Both use `renderMapInto`, with Offers, Bids and Net tabs that share one remembered setting (`bmw_mapm`).
- `placeStations` decides where each station goes:
  1. its site in `LOC`
  2. otherwise, for interconnector units (keyed per trader and link, e.g. `EAD-FRAN`), the link's GB landing point in `LANDING`
  3. otherwise one dashed circle per region, at the median position of that region's located stations
  4. otherwise it is counted as having no location

  The coverage line under the map gives each share, so nothing drops off silently.
- Projection: longitude scaled by cos 54.5°; GB is 621 × 1115 map units covering 8°W–2.7°E and 49.8–60.95°N. `mapXY` in the page and `build-map.mjs` share the constants through the `GB` block. Every map's frame (`FR`, viewBox −157 0 935 1115, about 10.7°W–5.4°E) is wider than GB, so there is sea either side; `mapBox`, `clampMap` and the zooms work in it, and the map boxes are 935/1115 (`.839`) wide for their height. The Admin map keeps GB's own frame.
- **Look** (after web maps such as ElectraLink's Net Zero Data Explorer): `mapBase` draws the sea, the neighbouring land and GB in white (the coast again over any shading), `mapNames` the sea and country names and towns by zoom (`SEAS`, `LANDS`, `PLACES`), under the marks. Areas are shaded on a stepped scale (`qScale`: breaks at the fifths of the values above zero, rounded to two figures; grey for none; colours `--q0`…`--q5`) with white edges (`areaPaths`), and a legend card (`mLegend`, `.mlegend`, top right; bottom left on narrow screens) says by what. Colours for the page (`MAPC_PAGE`, CSS variables, dark mode included) and for the reports (`MAPC_REP`, hex; legends there use `.lgc` from `LGC_CSS`). Zoom buttons sit bottom right; the hover tip (`#tip`) is a card with its first line bold.
- **Grid regions** (`regionLayer`, clipped to the coast): the station maps shade them by what the view adds up from its markers in the current filter (`regFill`, `REGT`: turn up plus turn down, offers, bids, net either way, or battery MW), switched off by the Shade regions chip (`st.rf`), not in Live; Where to build by turn-down (`sitRegDown`, layer `rf`); the period report by turn-down. `regionAt` now takes the region whose shape a point is in (`regionShapeAt`), else the nearest located station's.
- Views (tabs, remembered as `bmw_mapm`): **Profile** (the default), Offers, Bids and Net.
  - Profile sizes each circle by turn up plus turn down (offers plus the size of bids) and colours it by the larger: `--offer` where turn up was larger, `--bid` where turn down was (`prof`, `PROF`).
  - The profile chips (All / Turn up larger / Turn down larger, each with a count and £) filter the map and the list in every view (`st.flt`, not remembered).
  - The detail panel shows the profile and the up/down split.
- The full-window button (top of the map controls) pins the section's `.mapwrap` (heading, tabs, map, chips, panel, list) over the whole window (`setMax`, `MAXST`). The page behind stops scrolling, and `--mh` sizes the map to the window height. Escape closes an open panel first, then leaves full-window.
- **Grid boundaries** and **Battery sites** chips (`st.bnd`, `st.bsite`, on by default for the period map, off for the day map; not shown in Live, which draws its own boundaries): `staticBounds` draws `BOUNDS` as dashed lines with their short names; `battSites` draws every `BATT` station with a site as a square sized by export MW, paid or not.
- **Live** (day map only; the period map shows Profile instead) is in megawatts, not £ (`fmtMW`, `mapFmt`, `mapMin`).
  - `loadLive` refreshes every 5 minutes while the tab is open on the data page and the window is visible (`liveTimer`). Nothing live is fetched otherwise.
  - Units: BOALF acceptances from the last 30 minutes. Each unit's latest acceptance level is compared with its PN at the same moment (`liveUnits`, `levelAt`). PN is fetched per settlement period touched. Units back on plan (within 1 MW) are dropped.
  - Interconnector arrows: FUELINST flows per link (positive means importing), drawn from `LANDING` towards the link's far end (`FAR`).
  - Boundaries (`BOUNDS`): NESO's day-ahead forecast flow and limit for the current London half-hour (`londonSlot`), from the NESO data portal (`api.neso.energy`, SQL on resource `38a18ec1-…`). These are forecasts before balancing actions, not measurements. The lines were traced by hand from NESO's October 2026 network diagrams. NESO renames groups with outage plans, so check the names if a boundary stops appearing.
  - The live bar shows generation by fuel, imports and exports, frequency and each boundary's percentage of its limit. Failed parts are named there and logged.
- Circle area is proportional to £ (`MAPV`). Names keep clear of each other and of the bigger circles. Names are drawn for the biggest markers in view, skipping any that would overlap (7 at full view, more when zoomed in).
- Each map keeps its own state in `MAPS` (zoom `z`, centre `cx`/`cy`, selected marker `sel`). Zoom narrows the viewBox (1× to 16×). Circles shrink in map units as `z^0.75`, so they grow only a little on screen; strokes use `vector-effect: non-scaling-stroke`.
- Controls:
  - the + / − / reset buttons, double-click, and Ctrl (or ⌘) + scroll. A plain scroll still scrolls the page and shows a hint.
  - drag to pan; pinch with two pointers on a touch screen
  - a click that didn't move selects a marker
  - the top-ten list beside the map is the keyboard route: Enter selects an entry, centres the map on it and zooms to at least 3×. Escape closes the panel.
- The detail panel (`renderMapPanel`) shows turn up (offers), turn down (bids) and net.
  - A site in the day view adds volumes, £/MWh, × market, its system-flag share, a half-hour chart from the stack (`spOff`/`spBid` per unit) and a unit table.
  - In the period view it gives totals and a daily average.
  - Region and interconnector markers list the stations or trading units inside them.
  - The selection survives tab changes and reloads while that station is still on the map.
- `LOC_NAMES` (from `locations.csv`, skipping combined names) is a fallback name where Elexon's unit name is only a code.
- To place more stations, add rows to `data/locations.csv` (most money first), then run `npm run locations`.

## Shareable links

- The address carries what is on screen, so a link opens the same view (`urlState`, `syncUrl`): `p` (page, left out for the dashboard), `date`, and on the dashboard `thr` (when not 5), `map` (the day map's tab, when not Profile) and `st` (its chosen station, e.g. `st:SEAB`); `prod` and `owner` on a data product's page; `area` on Your area; `ins` on Insights; `zone` on Europe.
- At start-up a link wins over what the browser remembers and becomes what it remembers; anything that doesn't match (an unknown page, council or tab, a date outside 2016 to today) is ignored. A chosen station waits in `URLSEL` until the day map is first drawn.
- After that the address follows the page: `store.set` calls `URLHOOK` (= `syncUrl`, set once the page is ready), as do `selectMap`, a loaded day and a data product's filters. `history.replaceState`, so Back leaves the site instead of stepping through clicks. Only on http(s): the desktop app's `file:` page keeps its address.
- A new remembered choice that changes the view should go into `urlState` and the start-up reader.

## Guide tab

- The left-hand menu (`#side`) groups the pages under headings inside `#pgTabs` (one `nav` each): **Great Britain** (Dashboard `#pgData`, Forecasts, Insights), **Deep dives** (What needs fixing, Where to build, Your area, Battery revenue), **Europe**, **For households** (Guide: balancing and your bill, `#pgGuide`) and **Tools and data** (Data products `#pgProducts`, then each product's `#pgProduct`; Dashboard builder; Admin `#pgAdmin`, see below), then About and Appearance. A new page goes in the group it fits. Below 900 px wide it slides in from a Menu button. The guide is a plain-English guide for households. The choice is remembered as `bmw_page` (`showPage`).
- The guide explains balancing, offers and bids, constraints, how BSUoS reaches bills, why prices rise and fall, what households can do, common questions, a glossary and sources. Buttons with `data-goto` (and `data-mapm`) jump to a section of the data tab.
- The calculator multiplies yearly kWh (default 2,700, Ofgem's typical value, remembered as `bmw_kwh`) by a BSUoS rate from `BSUOS`, and adds 5% VAT.
- "Your share of one day" divides the loaded day's BM net plus NESO trades by that day's transmission demand (ITSDO MW × 0.5 h), then scales it to the household's daily kWh (`renderGuide`, called from `renderAll`).
- **Keep it current:** NESO sets BSUoS every April and October. Update `bsuos` in `data/config.json` (final rates replace drafts; or use the Admin page and Write to repo), the rate quoted in "The short version", and the "Figures checked" date. The 2024/25 cost figures, Ofgem's typical consumption and the sources are dated too.

## Admin page

- A page, **Admin** (`#pgAdmin`), with sections Owners, Locations, Names, BSUoS rates, Boundaries and Health (`ADS.tab`). It is never reopened at start-up.
- Shown only where `ADMIN_ON`: the desktop app, `file:` and localhost copies (`npm run web`), and the tests (unless `TEST.publicWeb`). The public web copies (GitHub Pages, Cloudflare) remove the menu entry and `showPage('admin')` goes to the dashboard.
- Local changes (`ADMIN`: `{v:1,owners,locations,names,bsuos,bounds}`) are kept in `overrides.json` in the settings folder (desktop) or localStorage `bmw_admin` (browser). `loadAdmin` runs before the first load.
- `BASE` is a snapshot of the built-in data. `applyAdmin` puts `BASE` back and lays `ADMIN` over it (`OWNERS`, `OWNER_VIA_LEAD`, `LOC`, `LOC_APPROX`, `LOC_NAMES`, `NAMES`, `BSUOS`, `BOUNDS`), then clears `KEYINFO`, `REGC` and `SNAMES`. `refreshViews` redraws the day, the period, the live view and the guide. Never edit those objects any other way at run time.
- Owners: shares must be above 0 and add up to 1; `basis` is `checked` or `lead party`. Locations must sit within 49.8–61°N and 8.7°W–2.7°E. The "Needs an owner" and "Needs a location" lists come from the loaded period or day.
- Boundaries: "Check against NESO" lists the groups in NESO's latest published day, so renamed groups show as "not found".
- Health: data checks (`adChecks`, including a BSUoS rate more than six months old), coverage, cached days, reference data, version and (desktop) the error log.
- Write to repo appears only when `repoStatus().source` is true (from source, with `data/` present). It asks to confirm, writes through `admin-write.mjs`, folds the changes into `BASE` and clears the local changes. Run `npm test` and commit afterwards.
- Export and Import move `ADMIN` as JSON; import merges.

## Batteries

- Battery stations are Elexon units named as batteries (batt, bess, storage), plus code-only units whose code ends in B, that can import and whose fuel is empty or OTHER. Pumped storage is excluded. They are grouped by `stationKey`.
- Neither REPD (DESNZ Renewable Energy Planning Database, quarterly, OGL v3) nor NESO's TEC register shares an ID with Elexon. `build-batteries.mjs` scores each pair:
  - name: IDF-weighted word overlap after dropping words like battery, storage and energy
  - MW: smaller ÷ larger
  - region: Elexon GSP group against the REPD region; transmission units have no GSP group, so their region counts as unknown
  - planning or TEC status
  It then keeps the best one-to-one pairs, each labelled `confident`, `probable` or `none` with the reasons in `*_why`.
- `data/batteries-review.csv` (`station_key, register, id, verdict, note, by`): `yes` fixes a link as `reviewed`; `no` stops the script proposing it again, so the next candidate can surface (review those too). The 2026-11-29 review used the registers' own fields only (operator against lead party, county against region, connection site), not site visits.
- Only `reviewed` and `confident` links reach the app. REPD coordinates (British National Grid, converted to WGS84 in the script) for those were added to `data/locations.csv` as `site` rows with `source` `REPD <id>`.
- Dashboard section "Batteries" (`#battSec`, `renderBatt`, `battDay`): totals, turn-up MWh by half-hour for batteries against gas (CCGT and OCGT; per-unit `spOffV` from the stack), and the top 10 by net £ per MW of export power with "use" (MWh accepted up plus down ÷ MW). Products `battgas` and `batteries` back it.
- The map's "Batteries only" chip (`st.bat`, `battOnly`, not remembered) filters every view, including Live. With it on, "Size by MW" (`st.bmw`, `byMW`, `battMW`) sizes and ranks markers by battery export MW instead of money; colour still shows the profile. Battery markers note their MW in the list and tooltip in every view.
- Admin, Owners: "Batteries with a suggested owner" lists BATT stations with no owner row whose REPD entry names an operator; the editor offers "Use … as the owner" (`suggestOwner`: an existing group with the same first word, otherwise the cleaned first name). It only fills the form; nothing is saved until Save.
- The app shows a Battery section in the map's detail panel (`battBlock`) and a "Battery stations" data product in the menu's Reference group (`need: 'ref'`: available without a loaded day; money is added when one is loaded). Neither source gives energy capacity (MWh).

## Where to build

- Page **Where to build** (`#pgSiting`, `renderSiting`, menu entry after the evidence page, `bmw_page` = `siting`): for investors and planners, where storage, flexible supply or new demand would meet the constraints. From the period added up under Owners over a period (`sitSource`), otherwise the loaded day; "Add up winter to date" runs the owners form.
- `siting(src)`: per region (GSP groups, north to south) turn-down paid (`down`, of which wind), turn-up paid (of which gas; fuel from `stFuel`, which returns labels such as "Gas (CCGT)"), and REPD storage MW by status (`o` operating, `c` under construction, `a` consented, `p` in planning), with turn-down £ per MW operating or building (`perMW`: how much of the constraint is already being met, not a revenue). Plus the 15 stations paid most to turn down and the 10 in England and Wales paid most to turn up, each with storage within 20 km (`storageNear`, `SIT_KM`); offshore wind farms are placed at sea, and the page says so.
- `PIPE` (`{ed, built, ops, rows}`; a row is `[REPD id, site, operator index, MW, status, lat, lon, co-located id]`), `pipeProjects` gives each project the region of the nearest located station with one (approximate near edges; needs `REF`).
- The map (`sitMapSvg`) is plain SVG with colours passed in (`SIT_C_PAGE`, `SIT_C_REP`), so the page and the brief share it: turn-down and turn-up circles on one £ scale over the layers switched on, storage squares by MW (solid built or building, outlined consented, dashed planning), boundaries. Layers are remembered as `bmw_sit`. On the page it is zoomable (`wireZoom`, state `SMAP`: the station map's controls, + / − / reset, Ctrl + scroll, double-click, drag, pinch; `sitMapSvg(X, lay, C, {vb, z, tips})` draws only what is in view and shrinks marks as `z^0.75`) with hover details (`data-tip`: a station's fuel, region, £ both ways and the storage within 20 km, cached in `X.nearC`; a project's MW, status, operator, region and REPD id). The brief gets the whole map with plain `<title>`s.
- **Sandbox** (`#sbx`, a full-window dialog opened from the `.sbxcall` box under the map, `openSbx`, `renderSbx`, `SBX`; assets and the rule remembered as `bmw_sbx`): place batteries (MW, hours), flexible demand (MW) or flexible generation (MW, £/MWh) on a zoomable map (`+ Battery` etc. then click; `sbxAdd`, region from the nearest located station, `regionAt`), then play back the loaded day (`sbxPlay`, slider `#sbxSp`, `sbxStep`, readout `#sbxNow`). `sbxData(M)` builds the day from the settlement stack (`spBid`/`spBidV`, `spOff`/`spOffV` per unit; `spBidV` was added for it): wind turned down by region per half-hour `[£ NESO paid per MWh, MWh]` and turn-up in England and Wales, dearest first, plus each located station's MWh and £ for the map (circles by MWh, since on many days the wind farms pay NESO to turn down). `sbxRun(Dt, assets, mode, eff)`: assets act in the order placed; a battery charges from its region's turn-down (paid only, or all) until full and, with no wind turned down there, gives energy back in place of the dearest turn-up; demand uses up to its MW of turn-down; generation runs only in place of turn-up dearer than its price and only when no wind in its region is turned down (`blocked` half-hours otherwise). The whole-day table, words (`sbxText`) and chart (`#cSbx`) follow. A replay of one day, not a network model; keep the wording neutral.
- Findings (`sitPoints`) and "What the data can't show" (`SIT_CANT`) are generated and neutral: turn-down money is what NESO paid generators to stop, not what storage would earn; turn-up is not all because of constraints; REPD is planning status, not connection dates.
- **Try a battery** (`simHtml`, `#simSec`, `SIM`, remembered as `bmw_simb`): a replay of the period (or day) with a battery added in a chosen region. `simUnits` takes the region's **wind** units with bids (turning gas, hydro or pumped storage down saves fuel or water, so nothing is wasted); `simDay` loads, per day, Elexon's indicative volumes (`/balancing/settlement/indicative/volumes/all/bid/{date}?bmUnit=…`, DISPTAV: four data types per half-hour, take the most negative) and cashflows for those units (40 a call, about 8 KB per unit-day compressed), kept in memory in `SIMD` (`region|date` → per half-hour `[£ NESO paid per MWh, MWh]`, dearest first). Positive cashflow means NESO paid; many CfD wind farms bid to pay NESO instead.
- `simRun(series, mw, h, eff, mode)`: charges at up to MW × ½ h per half-hour, dearest turn-down first, until full (round trip 88%, split evenly); in `paid` mode (the default) only from turn-down NESO paid for, as a battery in the BM would only be called when it is the dearer choice; `all` takes every wind farm. It discharges at full power in half-hours with no wind turned down in the region (a stand-in for the boundary having room), starts empty and carries energy across days. Gives wind saved, NESO's payments for it, energy given back, full charges, and paid-for turn-down while full; `SIM_SIZES` runs seven other sizes. Not a network model: no constraints inside a region, no check that the boundary had room.
- On real data (1 Oct to 7 Dec 2026, North Scotland, paid rule): 2,493 GWh of wind turned down (75% of it paid for). 50 MW / 2 h saves 2,435 MWh (0.1%), £56k of NESO's payments, and is full for 930 hours with turn-down still going; 200 MW / 8 h saves 27.1 GWh (£737k, £4k a MW). The limit is how rarely the boundary has room for it to empty, so duration (or local demand) matters more than power.
- "Download the brief (HTML)" (`sitReport`: inline styles, no scripts; runs the chosen battery in the two regions with the most wind turned down, plus the one chosen on the page, loading their turn-down first: `sitBrief`, `briefRegions`, `simEnsure`, `simBriefHtml`). Products `siting` (group period, `need: 'sit'`) and `pipeline` (Reference, `need: 'pipe'`, always available).
- **Keep it current:** REPD is quarterly; run `npm run pipeline` and `npm run pipeline:sync` with each edition (and `npm run batteries` for the links).
- On real data (1 Oct to 7 Dec 2026): £79.5m paid to turn down, 98% in Scotland (97% of that to wind); North Scotland £37k per MW of storage built or building against South Scotland's £5k; £1.17bn paid to turn up in England and Wales, 91% to gas.

## The Gate 2 Phase 2 pause (December 2026)

- On 18 December 2026 ministers asked NESO and the network companies to stop issuing Gate 2 Phase 2 connection offers (about 2031 to 2035); Phase 1 (mostly to 2030) goes ahead (NESO's connections reform timeline, `G2_SRC`). The plan for the rest of the work package, the paid tier included, is in `docs/gate2-plan.md`.
- **Banner** (`#newsG2`, `newsShow`): above the lens chips on the dashboard until hidden (`bmw_news_g2`) or until `NEWS_END` (31 March 2027). It fetches nothing. "Wind farms paid to turn down" (`data-news="curt"`) opens Where to build at `#sitCurt`.
- **Briefing card** (`g2Card`, `#evG2`): first on the evidence page. The constraint cost is worked out from `COSTS` (`costSpan(365)`), never quoted.
- **Where trapped power sits** (`curtHtml`, `CURT`, `CURTD`, `loadCurt`): on Where to build, the 25 (`CURT_N`) transmission-connected (`T_` units) wind farms with the most turn-down money in `sitSource()` (paid by NESO, or paid to NESO: ranked by the larger of `down` and −`bid`). "Work out the volumes" loads Elexon's accepted bid volumes and cashflows for their units day by day (`bidVolCf`, shared with `simDay`; 4 days at a time), kept per day in `CURTD`. Per farm: MWh turned down, NESO paid (net), £/MWh, share of half-hours with any turned down. `curtScore`: 100 × (0.5 × MWh ÷ the largest + 0.3 × share ÷ the largest + 0.2 × price rank, lowest first); it ranks the list against itself only. Sort remembered as `bmw_curts`.
- **The connection queue against the constraints** (`g2Html`, `#sitG2`, `G2`, `g2Queue`, `g2Points`): on Where to build, before the wind farms. `TECQ` (`{ed, built, rows: [area, tech, window, gate, MW, entries]}`) is NESO's TEC register added up by `scripts/build-tec.mjs` into `data/tec-queue.csv` (`data/tec-meta.json` the edition; never hand-edit) and written between `TEC:BEGIN` and `TEC:END` by `scripts/sync-tec.mjs` (`npm run tec`, then `npm run tec:sync`; re-run when the register matters again, it is reissued about twice a week).
  - Area is the register's `HOST TO`: SHET is North Scotland (`_P`), SPT South Scotland (`_N`), NGET England and Wales, which is the constraint money's own split. The register has no coordinates; a substation lookup to the 14 regions was not built. OFTO rows (built offshore wind links) are left out of the areas.
  - Window: `built` (MW Connected of projects with status Built, once per project), else the year of `MW Effective From` for each row's `MW Increase / Decrease`: `to2030` (dates already passed included), `2031-2035`, `later`. The register's `Gate` column (1, 2 or blank) does not say Phase 1 or 2, so it is shown as "Marked Gate 2" and the page never says which projects are frozen.
  - Tech from `Plant Type` (`techOf`): batt, wind, solar, demand, mixed (more than one), other. On the 17 December 2026 edition no row is demand alone, so there is no demand chip.
  - Chips are remembered as `bmw_g2`; in links as `view=gate2&window=…&tech=…` on `p=siting` (written once a chip is used or a link or the banner opened it, `G2.on`; `G2.go` scrolls to the section after the page has data).
  - On the 17 December 2026 edition: 81.7 GW built, 146.8 GW dated by 2030, 300.1 GW dated 2031 to 2035 (54.9 North Scotland, 32.9 South Scotland, 212.3 England and Wales; 3.1 GW of it marked Gate 2), 147.5 GW later.
- **Terms of use and disclaimer** (`#terms` on the About page; every footer links to it, `data-goabout="terms"`): the operator is an individual in a personal capacity; information only, not advice; no warranty; naming a company implies no wrongdoing, with the corrections route; liability excluded as far as the law allows, capped at £100, with the carve-outs the law requires (death or personal injury by negligence, fraud, consumer rights); reuse with credit; England and Wales law. Not reviewed by a solicitor. Update its date when it changes; a paid tier needs terms of sale as well.
- The paid tier: see ConstraintIQ Pro (coming soon).

## ConstraintIQ Pro (coming soon)

- Pro is announced, not sold: the Pro page (`#pgPro`, `renderPro`, `p=pro`, menu Tools and data) says "Coming soon" and lists what it is planned to add (longer history in Compare days, Owners over a period and Battery revenue, every Great Britain data product download, an unlimited watchlist). No prices, no Stripe, no keys, no calls, nothing kept; teams are pointed to `CONTACT`.
- `isPro()` is always false; the free limits stay (`cmpMax` 31, `ownMax` 184, `brMax` 92, three watched stations), and each mentions Pro (`proNote`; the locked-downloads note and the watchlist too). Europe's downloads are never part of it (`lockedFor`: ENTSO-E's terms).
- **Watchlist** (`#watchSec`, `WATCH`, `bmw_watch`, `starBtn`, `renderWatch`): stars in the station table; the starred stations for the loaded day above it.
- A Stripe Checkout with Ed25519-signed keys was built and then taken out (commit 92fa16a on the `pro` branch has it) when Pro was set to "coming soon". The terms of sale went with it; add them back before anything is sold. See `docs/gate2-plan.md`.
- Test: the headless `pro:` test.

## Your area

- Page **Your area** (`#pgArea`, `renderArea`, `AR`, menu entry after Where to build, `bmw_page` = `area`; the council is remembered as `bmw_area`): for council planners. Pick a council (typed, matched on the start of its name) or one from the table of councils with the most consented and planned.
- Data (`AREA`, `{ed, built, A: councils, T: technologies, rows}`; a row is `[REPD id, site, technology index, council index, MW, status, lat, lon, 1 if decided nationally]`): `build-areas.mjs` keeps REPD projects operating, under construction, consented or in planning in GB, 1 MW or more (`MIN_MW`) and every battery, in the council whose boundary its site is in (`councilAt`, point in polygon on `data/shapes.json`; a site just off the generalised coast takes the nearest), and REPD's planning authority as `decided_by` (`councilName` drops "Council" and the like). Offshore wind, tidal and wave sit in no council and are left out. Projects decided by a national body (`NATIONAL`: the Planning Inspectorate, Scottish Government section 36, Welsh Government, Marine Scotland, DECC and the like) are marked. On the October 2026 edition 118 of the 6,122 council-decided projects fall in another council than the one that decided them, mostly sites on a boundary, a few wrong grid references in REPD. REPD's odd repeated id keeps its first row. Battery rows already in `PIPE` carry no name in `AREA` (`areaProjects` takes it, and the operator, from `PIPE`), so the page holds it once.
- `area(c)`: totals by status and by technology group (`AR_G`, `arGroup`: solar, onshore wind, batteries, hydro and pumped storage, bioenergy and waste, other), ranks among councils (`areaTotals`), the grid regions its projects sit in (`regionAt`, needs `REF`), and from `sitSource()` (the period added up, otherwise the loaded day) what NESO paid in those regions and to stations within `AR_KM` (10 km) of its projects.
- The map (`arMapSvg` with `wireZoom`): every council shaded by the measure chosen on the map (`AR_M`: pipeline, consented and in planning; built, operating and under construction; batteries consented and in planning; `AR.mm`, remembered as `bmw_arm`), with the search box and the measure floating on it (`.mfloat`, `.msearch`, `.mseg`) and the legend card. With no council chosen it shows all of GB (`AR.all`) beside the table of councils; clicking a council (`data-ar` on its shape) opens it. An open council is white and outlined, the rest faded, fitted by `arFit` (`AR.map`), with its projects and the stations paid nearby as faint circles.
- The page: figures, findings (`arPoints`, neutral), the map, by technology, stations nearby, every project, `AR_CANT`, and **Download the committee brief (HTML)** (`arReport`: inline styles, no scripts). Product `area` (Reference group, `need: 'area'`).
- Not yet: grid headroom at local substations (the distribution network operators' heat maps and embedded capacity registers), local demand and fuel poverty (DESNZ sub-national statistics).

## Battery revenue

- Page **Battery revenue** (`#pgBattRev`, `renderBr`, `BR`, menu entry after Where to build, `bmw_page` = `battrev`): what each battery in `BATT` earned over a period of up to 92 days (`BR_MAX`; defaults to the last 30), in £ and per MW of export power a year (total ÷ `BATT[k].mw` × 365 ÷ days). Rank by per MW or total (`bmw_brsort`), add up by owner group (split by stake), route to market (lead party) or region (`brGroups`, `bmw_brby`), the fleet day by day (`#cBr`, per MW a year), units outside the list, findings (`brPoints`, neutral), `BR_CANT` and method.
- `loadBr(a, b)` → `brBuild(days, L, W, anc, info)` → `BR.X` `{a, b, days, yr, list, T, daily, other, ws, anc}`. Three streams:
  - **Balancing Mechanism**: offers plus bids from the day cache (`loadLight`). Where a battery shares its station key with other plant (`brMixed`: West Burton B), `brBmUnits` fetches the battery units' cashflows alone (`?bmUnit=`, latest run per half-hour).
  - **Response and reserve** (`brAnc`): NESO data portal package `eac-auction-results`, every resource named "NESO Response-Reserve Results By Unit" (the current one and the yearly archives), one SQL query per resource per 31 days, summed per unit, service and day where `technologyType` is `Batteries`. £ = MW × clearing price × hours (`BR_SVC`: 4 for Response, EFA blocks; ½ for Quick, Slow and Balancing Reserve). Auction units match batteries by `stationKey`; the rest (aggregated `AG-…` units and batteries not in `BATT`) are listed in `X.other` and left out of the totals. Checked 2026-12-10: results run to the next day; about 6,800 rows for 30 days.
  - **Wholesale (estimate)** (`brWsDay`, `BRW` per day while the page is open; the tick box `bmw_brws`): every `BATT` unit's PN from `/datasets/PN/stream` (40 units a call, about 1.5 MB a day in all), MWh per segment valued at the APX market index price for its half-hour (`/balancing/pricing/market-index?dataProviders=APXMIDP`; a half-hour with no volume takes the one before). Exports positive, charging negative. An estimate: batteries trade ahead at other prices.
- Left out: the Capacity Market (the register on the NESO data portal has no BM unit IDs), and storage hours (Elexon gives MW only).
- On real data (9 Nov to 8 Dec 2026, checked 2026-12-10): 90 batteries, 6.9 GW, £36.4m; £63k per MW a year across the fleet, the middle battery £66k; BM net −£3.9m (batteries paid NESO for energy taken in after selling it ahead), response and reserve £14.7m, wholesale estimate £25.6m; £11.9m of response and reserve to 98 units outside the list. 30 days take about 15 s with nothing cached.
- Products `battrev` (per battery; detail per battery per day) and `battrevgrp` (filter `by`; detail the fleet per day), group period, `need: 'brev'`.
- Tests: `openPage({battrev: true})` (fake NESO results by unit; `'fail'` refuses them) with `BR_CF` for extra cashflows; the fake PN stream and market index give Coalburn 1 a day of 400 MWh in at £40 and out at £140.

## Balancing costs and the evidence page

- **Balancing costs and your bill** (`#costSec`, `loadCosts`, `renderCosts`, `COSTS`): 12 months of NESO's daily balancing costs by category (`COST_CATS`), its constraint breakdown and the BSUoS fixed tariffs, all from the NESO data portal, plus Elexon's daily demand (`/demand/outturn/daily`). Loaded once per session after the first day (or when the evidence page opens).
  - NESO adds a resource per financial year, so `nesoYears` finds the latest two by name through `package_show`. NESO's SQL endpoint refuses `UNION` (HTTP 403), so each year is queried separately.
  - Ranges of 30 days, 90 days or 12 months (`bmw_crange`). A household figure is £/MWh × the guide's kWh (`homeKwh`) × 1.05 VAT.
  - Early warning (`costGauge`): cost per MWh since the current fixed tariff began, against the rate, and the next published rate (final, else draft, else initial forecast) with its effect on a household. Read the direction, not the exact gap: the rate covers other costs and a different demand base.
  - In the tests it loads only with `openPage({costs: true})` (fake NESO in `fakeCosts`); `costsFail` checks the error path.
- **What needs fixing: the evidence** (`#pgEvidence`, `renderEvidence`, menu entry): six findings, each with a number from the data, "What it points to" and "What the data can't show", plus what the data can't settle. Constraints (12 months, NESO), north–south on the loaded day (`evNorthSouth`), batteries vs gas (`battDay`), payments at the station table's × market threshold or more by owner group (`evHigh`), the household figure, and "What would help, and where" (`periodRegions` and `helpNotes`, from the period added up under Owners over a period, otherwise the loaded day). A finding with no data for the day is left out, and headings follow the numbers. Keep the wording neutral: the findings point, they don't prove.
- The `costs` data product (group period, `need: 'costs'`) gives the cost by category and by day for the chosen range.

## Europe (ENTSO-E)

- Page **Europe** (`#pgEurope`, menu entry under Dashboard): one market day (midnight to midnight Brussels time, `euDay`; 23 or 25 hours when the clocks change) for the 45 bidding zones in `EU_ZONES` (id, name, EIC code, marker position). GB is left out: ENTSO-E has had no GB data since 2021.
- Source: the ENTSO-E Transparency Platform (`https://web-api.tp.entsoe.eu/api`). It needs a personal security token and sends no CORS headers, so the page never calls it. `window.bmw.europe.query(params)` goes to `europe.js` in the main process, which:
  - accepts only the document types and parameters the app uses (`DOCS`, `KEYS`)
  - adds the token, kept in `entsoe.json` in the settings folder, encrypted with Electron's `safeStorage` where Windows allows
  - stays under 300 requests a minute and 6 at a time (ENTSO-E allows 400 a minute and blocks the token for 10 minutes beyond that)
  - unpacks ZIP answers (imbalance and outage documents) and treats "No matching data found" as no data
  - returns `{texts}` or `{error, code}` (`NOKEY`, `BADKEY`)
- Without `window.bmw` (a browser copy) the page explains that it needs the desktop app. With no token it shows how to get one (register, email transparency@entsoe.eu with the subject "Restful API access", generate the token under My Account Settings) and a box to paste it in.
- Overview (`loadEurope`): per zone, day-ahead prices (A44), generation per production type (A75; series with only `outBiddingZone_Domain` are pumping or charging, not generation) and load (A65). Where a zone publishes two resolutions the finer one is used (`finest`); curve type A03 gaps are filled forward (`euSeries`); everything is averaged to CET hours (`hourly`).
- Zone detail (`loadZone`, on choosing a zone): units of 100 MW or more (A73), imbalance prices (A85, split by category A04 long / A05 short where published) and volumes (A86), outages of generation units (A80; latest revision per notice, cancelled A09 and withdrawn A13 dropped), and physical flows (A11, both directions) with each neighbour in `EU_BORDERS`.
- Price splits (`euSplits`): a border's hourly prices differing by 50 cents/MWh or more. In coupled markets that means the link was full. Drawn as red lines on the map (`renderEuMap`, views Price, Wind and solar, Imports and exports, remembered as `bmw_eum`).
- "Signs of strain" (`euWhy`) lists what the data shows for the zone (price range, negative hours, splits, demand minus generation, forced outages, imbalance peak). Keep it neutral: signs, not causes.
- Seven data products in the menu's Europe group (`EU_PRODUCTS`, `need: 'eu'` or `'eudet'`, filters `eudate`, `zone`, `zsel`). They carry their own note (`sysNote`) instead of the Elexon one. Prices are in € (`eur` type), times in CET (`cet` type).
- Failures are named in the status line (`EU.fail`, zone detail `d.fail`) and logged; a refused token stops the load (`EU.stop`).
- Not cached between sessions yet: each load refetches (about 135 requests for the overview, 10 to 30 per zone). Against the real API the overview takes about 5 minutes (A75 alone is about 3 MB a day) and a zone 30 to 90 seconds.
- What the real data needed (checked 2026-12-07 with a real token, market days 2 and 6 December):
  - Germany, Austria and Denmark West publish a second auction under A44 with contract type A01 (`classificationSequence_AttributeInstanceComponent.position` 2, most likely EXAA). `euPrice` keeps the lowest position, which is the European day-ahead coupling price.
  - Germany publishes unit output (A73) and imbalance volumes (A86) per grid operator's control area, not for the bidding zone, so `EU_AREAS` lists the four areas and `areasOf` queries each; volumes are summed (`sumImbV`). Germany publishes no imbalance price (A85).
  - Unit output (A73) is published up to five days after the event, so a recent day is empty or partial. The units table says how far it goes (`end` per unit) and leaves out the share of generation when partial.
  - Outage reasons often come as codes only; `EU_REASON` gives the words. `euWhen` adds the year when it differs from the market day's.
  - Not published: day-ahead prices for Bosnia (no market), generation by fuel (A75) for DK1 and DK2 (the Energinet live panel covers Denmark), load (A65) for IE-SEM (only Ireland publishes, so SEM's net is left blank).
  - Price splits are real: with 15-minute day-ahead prices, about 70 of 83 borders differed by €0.50 or more in some hours on a tight winter day, and most by several euros.
- Tests: `openPage({europe: true, bmw: …})` with `fakeEntsoe`; the `europe.js` test covers parameters, ZIP, acknowledgements and the token store.

### Europe without a token: national operators and Nord Pool (phase 2)

- The zone detail has two panels that need no ENTSO-E token, loaded by `loadExtras(id)` when a zone is chosen (state per zone in `EX[id]`: `nat`, `umm`):
  - **Live now from the national system operator** (`#euNat`, `NAT`, `loadNat`, `renderNat`, refreshed every 5 minutes while shown, `NAT_EVERY`). Each adapter returns `{src, link, asOf, scope, figs, chart, mix, ex, exNote}`:
    - DK1, DK2: Energinet Energi Data Service (`PowerSystemRightNow` per minute, `ImbalancePrice`). Exchanges above zero are into Denmark. Generation and carbon are for Denmark as a whole.
    - BE: Elia Open Data (Opendatasoft `ods162` quarter-hour imbalance prices, `ods169` minute system imbalance; above zero means the grid was long).
    - FR: RTE éCO2mix from ODRE (`eco2mix-national-tr`): consumption against forecast, mix, scheduled commercial exchanges (above zero into France).
    - ES: Red Eléctrica REData `demanda-tiempo-real` (Real, Forecasted, Programmed, 5-minute).
    - DE-LU: SMARD chart data (`index_quarterhour.json` then a week file per series; MWh per quarter-hour ×4 gives MW; price filter 4169). Fuels publish at different lags, so the mix is taken at the latest time every fuel has a value. Nuclear (1224) is left out: its files stopped in 2023.
  - **Outage messages by company (Nord Pool)** (`#euUmm`, `loadUmm`, `ummRows`, `renderUmm`, `ummWhy`): REMIT urgent market messages from `ummapi.nordpoolgroup.com/messages` for the chosen market day (types 1–5, `Status=1`, `Limit=200`), filtered to periods that overlap the day. This gives the company names (the "who"). Italy is one area there (`ummArea`). The no-token "why" list uses it too.
- Calls: Elia, ODRE, REE and SMARD send CORS headers, so the page calls them itself (`directJson`; hosts added to the CSP `connect-src`). Energinet and Nord Pool don't, so they go through the main process: `window.bmw.europe.fetchJson(src, path, q)` → `bmw:euOpen` → `europe.openJson`, which only allows the hosts, paths and parameters in `OPEN` (rate-limited to 120 a minute, 4 at a time). In a browser copy those two panels say they need the desktop app (`proxyJson` throws `NODESK`).
- Without a token the Load button reads "Load outage messages" and loads only the Nord Pool messages for the day.
- Products `eu-umm` (need `umm`: by company, and per asset) and `eu-live` (need `nat`) carry `EX_NOTE`.
- Tests: `openExtras({zone, noDesktop, key})` with `fakeOpenProxy` and `fakeOpenDirect`. On 2026-12-06 every adapter and Nord Pool was also run once against the real APIs with a throwaway jsdom script (not in the repo).

### Europe with the user's own free keys (phase 3)

- Three optional sources, each needing a free key the user registers for. The keys are entered on the Europe page under "Keys for national sources" (`#euKeys`, `renderEuKeys`, `KEYSRC`), kept in `keys.json` in the settings folder (encrypted with `safeStorage` where Windows allows; per source, `keyStore`) and only sent to their own host. The page asks through `window.bmw.europe.fetchKeyed(src, path, q)` → `bmw:euKeyed` → `keyedFetcher`, which allows only the hosts, paths and parameters in `KEYED` and runs one request at a time, 25 a minute (Fingrid allows one every two seconds). It returns `{json}` or `{text}`, or `{error, code}` with `NOKEY` or `BADKEY`.
  - **Fingrid** (FI, `NAT.FI`): one `/api/data?datasets=…` call with header `x-api-key` for datasets 192 generation, 193 consumption, 181 wind, 188 nuclear, 191 hydro, 319 imbalance price, and 87 / 89 / 180 / 187 flows to SE1, SE3, Estonia and NO4. Fingrid's flows are positive out of Finland; the panel flips them so above zero is into Finland. "Other" in the mix is generation minus wind, nuclear and hydro.
  - **TenneT** (NL, `NAT.NL`): CSV from `api.tennet.eu/publications/v1/` with header `apikey`. `settlement-prices` for today (`date_from`/`date_to` as dd-mm-yyyy HH:mm:ss; ISP n starts at midnight + (n−1) × 15 min; Price Shortage, Price Surplus, Regulation State 0/1/−1/2), and `balance-delta-high-res/latest` for the aFRR in use.
  - **Netztransparenz** (DE-LU, `loadRd`, `rdRows`, `rdPlants`, `renderRd`, `rdWhy`, section `#euRdWrap` shown only for DE-LU): OAuth2 client credentials at `identity.netztransparenz.de/users/connect/token` (token cached until a minute before it expires), then `ds.netztransparenz.de/api/v1/data/redispatch/{from}/{to}` in UTC (yyyy-MM-ddTHH:mm:ss). Semicolon CSV with decimal commas; times are date, time and time zone (UTC, MEZ/CET or MESZ/CEST). Directions, reasons and fuels are translated (`RD_FUEL`, `RD_WHY`, `rdDir`); an instruction crossing midnight counts for the part inside the day. Volumes only: German redispatch is paid at cost.
  - ESIOS (Spain) was left out: its indicator numbers can't be checked without a token. RTE's own API was left out: éCO2mix already covers France.
- **European owner map** (`EU_OWNERS`, `euOwner(name, kind)`): plant names try `plant` rows, then `company` rows; company names only `company` rows. Used for the Owner group column in Nord Pool messages, ENTSO-E units and redispatch, and in the products `eu-umm`, `eu-units` and `eu-redispatch`. On 2026-12-06 it matched 290 of 330 Nord Pool rows across 12 zones; the rest are mostly municipal utilities, paper mills and wind farms.
- A missing key is not an error: the panel names the key it needs (`keyNote`) and nothing is logged.
- Tests: `openKeyed({zone, keys})` with `fakeKeyed`; the `europe.js` test covers `keyedUrl`, `keyStore` and `keyedFetcher` (one sign-in, each key only to its own host, 401 as `BADKEY`).

## Browser copy

- The page runs in any browser. GB data (Elexon, NESO), the guide, Admin (kept in localStorage) and the CORS-open European sources need nothing else. Desktop-only: notifications, start with Windows, the error log file, Write to repo.
- The Europe sources without CORS go through the **BM Winners proxy** (`proxy.js`): routes `/proxy/ping`, `/proxy/entsoe` `{params, token}`, `/proxy/open` `{src, path, q}` and `/proxy/keyed` `{src, path, q, key}`, POSTed as `text/plain` JSON so there is no preflight. It runs `europe.query`, `openJson` and `keyedFetcher` with their allow-lists and rate limits, stores nothing, and answers only pages on localhost or in `DEFAULT_ORIGINS` (the GitHub Pages address), plus `ALLOWED_ORIGINS` (Worker) or `BMW_ORIGINS` (`npm run web`).
- In the page (`WEB`, `webBridge`, `webProxy`, `webForget`): with no `window.bmw`, a page served over http(s) looks for the proxy at its own origin (localhost, `*.workers.dev`, a domain of its own; on GitHub Pages that quietly finds nothing) (the proxy always allows its own origin); elsewhere the user gives the address under **Proxy address** on the Europe page (`#euProxyForm`, remembered as `bmw_proxy`). Once it answers, `window.bmw = {europe: webBridge()}` (with `web: true`; no `desktop`), so every Europe path works as in the app. The token and keys are kept in localStorage (`bmw_entsoe`, `bmw_eukeys`), not encrypted, and the page says so.
- The CSP's `connect-src` allows `'self'`, `http://localhost:*`, `http://127.0.0.1:*` and `https://*.workers.dev` for the proxy. A proxy on another host would need adding there.
- GitHub Pages: `.github/workflows/pages.yml` publishes `app/`. Pages has to be switched on once (Settings > Pages > Source: GitHub Actions), and needs a public repository or a paid plan.
- Tests: `openPage({url, proxy})` sends `/proxy/` calls through the real `proxy.handle` with a fake upstream (`fakeUpstream`, `viaProxy`); the proxy and `serve.mjs` have their own tests.
- **Visits** (Cloudflare copy only): `wrangler.toml` runs the Worker first for the page itself (`run_worker_first` `/` and `/index.html`; fonts are served straight from `app/`), and `worker/visits.mjs` (`route`) serves it from `env.ASSETS` and writes one Workers Analytics Engine data point per page load (dataset `bmw_visits`, binding `VISITS`): path, country, a visitor hash and person or bot. The hash is SHA-256 of the secret `VISIT_SALT`, the date, the IP address and the user agent, cut to 16 characters: unique visitors a day without cookies, nothing added to the page and no address stored. Without the secret, visits are counted but not people. `npm run visits` (`scripts/visits.mjs`) reads them through Cloudflare's SQL API with `CF_ACCOUNT_ID` and `CF_API_TOKEN` (Account Analytics Read), never committed. "Just now" is page loads in the last 5 minutes. A failing counter never stops the page. Tests: `test/visits.test.mjs`.
- The Worker needs `nodejs_compat` for `Buffer` and `zlib`; checked with `wrangler dev` against the real ENTSO-E API, including ZIP answers (2026-12-07).

## Going live

- **Security headers**: the Worker adds `SECURITY` (`worker/visits.mjs`: HSTS, `nosniff`, no framing, referrer and permissions policies, COOP) to everything it serves; `app/_headers` sets the same for files served without the Worker (fonts). The page's own CSP stays in the meta tag (it also covers the desktop app and GitHub Pages); a test keeps `_headers` and `SECURITY` the same.
- **Proxy limit**: `PROXY_RL` in `wrangler.toml` (Workers Rate Limiting) allows 120 proxy calls a minute per IP address (`limit` in `proxy.handle`, 429 with code `RATE`; `/proxy/ping` is never limited). It protects the sources from abuse through the proxy, but refused calls still count as Worker requests, so on a domain of its own also add a rate-limiting rule for `/proxy/*` in the Cloudflare dashboard (Security, WAF, Rate limiting rules; the free plan has one rule).
- **About page** (`#pgAbout`, menu "Privacy, terms and sources" under About, `bmw_page` = `about`): privacy (no cookies, the hashed daily visit count, the proxy, keys kept in the browser, the AI help), what the figures are and aren't, corrections, and every data source with its credit. The dashboard footer carries Elexon's credit line and links to it (`data-goabout`). `CONTACT` (an email address or a web page) must be set before going live; empty, the page says one is to be added. Update the Elexon credit's year each January, and the page when a data source is added.
- **A domain of its own**: put the domain on Cloudflare's DNS, uncomment `routes` in `wrangler.toml` with it (`custom_domain = true`) and push to main. The page finds its proxy there by itself. Decide whether the `workers.dev` address and the GitHub Pages copy stay (the GitHub Pages address is in the proxy's `DEFAULT_ORIGINS`). Set the secret `VISIT_SALT` if it isn't, or unique visitors aren't counted.
- **Source terms** (checked 2026-12-14; the credits on the About page follow them):
  - Elexon: its own BMRS data licence allows commercial use; the statement "Contains BMRS data © Elexon Limited copyright and database right [year]", a link to the licence where possible, and nothing suggesting Elexon endorses the site.
  - NESO: "Supported by National Energy SO Open Data" (NESO Open Licence, per dataset).
  - Open-Meteo: data CC BY 4.0, but the free API is for non-commercial use only (under 10,000 calls a day); a commercial site needs a paid plan.
  - ENTSO-E: the list of data for free re-use (18 Oct 2023) is CC BY 4.0 and includes physical flows (12.1.g), imbalance prices and volumes (17.1.g/h) and load forecasts (6.1.b–e); it does not include day-ahead prices (12.1.d), actual load (6.1.a), generation (14, 16) or outages (15), whose re-use needs the primary owner's agreement. The page fetches those only with each user's own token and stores nothing; don't republish them (reports, screenshots) without checking.
  - CC BY 4.0 with their credit lines: Carbon Intensity API, SMARD ("Bundesnetzagentur | SMARD.de"), Energinet, Fingrid ("Source Fingrid / data.fingrid.fi, license CC 4.0 BY").
  - Not settled: Nord Pool's UMM API (its terms speak of registered users), Octopus (no published API terms), Elia, ODRÉ/RTE (Licence Ouverte for some datasets; éCO2mix not confirmed), REE, TenneT, Netztransparenz.
- Corrections go to `CONTACT`, `corrections@constraintiq.uk`: Cloudflare Email Routing on the domain forwards it to the owner, so the owner's own address isn't on the page.
- **The domain**: the site is live at `constraintiq.uk` (`routes` in `wrangler.toml`, a custom domain on the Worker). The `workers.dev` and GitHub Pages copies still run.

## Caching

- The day cache for "Compare days" and "Owners over a period" (day totals plus offers and bids by station) lives in IndexedDB: database `bmw`, object store `l2`, keyed by date. Where IndexedDB is unavailable it falls back to localStorage `bmw_l2_<date>`, where `putLight` evicts the oldest days if storage fills.
- On start-up, any `bmw_l2_` days left in localStorage by 1.1.0 are moved into IndexedDB.
- Only days three or more days old are cached, since recent days are still being revised.
- Changing the cache shape means a new object store (and localStorage prefix), with the old one cleared on start-up (as `bmw_light_` was).

## Conventions

- British English, £m with one decimal in tables, plain labels, no jargon in the UI without a note in the footer.
- Keep `app/index.html` self-contained, and keep the page working with no `window.bmw` (browser copy).
- Where the page keeps things, say so with `HERE` ("on this computer" in the desktop app, "in this browser" on the web; static HTML uses `<span data-here>`), not a fixed phrase.
- Everything that leaves the page carries `STAMP` ("Source: ConstraintIQ (constraintiq.uk), from public data…"): `csv()` adds it as a last line starting with `#` (pandas: `comment='#'`), and the reports, the specification, Insights' "Copy as text" and the day's "Copy summary" end with it.
- **Look**: light by default whatever Windows is set to; the menu's Appearance switch (`#themeSw`) offers Light, Dark or Auto (follows the system), remembered as `bmw_theme` and applied before the first paint (`data-theme` on `<html>`, which sets `color-scheme`, so every `light-dark()` colour follows). Sections (`.band`) are cards on a soft canvas (`--canvas`); the finding (`.band.hero`) sits on a deep green gradient with white text. The look's rules are in the `LOOK` style block, after the main one.
- Charts are hand-drawn SVG. Keep a single y-axis per chart and keep colours on the existing CSS variables. New time-axis charts go through `icWire` (see Interactive charts).
- Commits and documents are authored by Huw. Commit messages are plain, with no co-author or tool attribution lines.

## Not yet tested or done

- ENTSO-E was checked with a real token on 2026-12-07 for the overview (all 45 zones) and zone detail for DE-LU, FR, NL, NO2 and AT (see Europe). Not yet checked: the A80 200-document limit, A85/A86 for the Italian, Nordic and Baltic zones, and caching the day between sessions.
- Europe phase 2 sign conventions were checked only against what the live figures looked like on one evening, not against each operator's documentation: Elia's system imbalance, Energinet's exchanges, éCO2mix exchanges. Nord Pool's 200-message limit is not paged (`Skip`), so a busy zone could be cut short. Other REMIT platforms (EEX, EPEX) are not read.
- Europe phase 3 was built from open-source clients' code and probes of the live endpoints (which confirmed the hosts, paths and how each key is sent), not with real keys. Check with real keys: Fingrid's `/data` response shape and dataset ids, TenneT's CSV column names and whether "Power In" is upward, Netztransparenz's direction and reason wording and the time-zone labels.
- ESIOS (Spain) and a fuller European owner map: more `known` rows with sources, and owners for wind and solar farms.

- Tray, notifications and start-with-Windows on a real Windows machine.
- Mapping more owners: batteries and aggregated units, where the lead party is a route-to-market provider.
- Checking the remaining `approximate` rows in `data/locations.csv` against site plans.
- The 13 `probable` battery links left in `data/batteries.csv` (Thurrock, Iron Acton, Brentwood, Hutton and others), and the 21 code-only battery stations nothing matched (SHETB, NWPTB, PINFB, DANKB and others).
- Code signing and auto-update.
