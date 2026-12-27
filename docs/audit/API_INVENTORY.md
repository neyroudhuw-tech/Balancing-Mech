# ConstraintIQ: API and data source inventory (WP-001)

Audited at commit `a61d868`. "Called from" says who makes the request: **page** (the visitor's browser or the
desktop window), **main** (Electron main process), **proxy** (Cloudflare Worker or `npm run web`), **job** (GitHub
Actions daily job, which runs the page in jsdom), **build** (a developer running a `build-*` script).

Licences and terms are summarised from CLAUDE.md "Source terms" (checked by the owner on 2026-12-14); they were not
re-checked in this audit and need qualified review in WP-028.

## 1. Live data sources used by the page

### 1.1 Elexon Insights Solution API: `https://data.elexon.co.uk/bmrs/api/v1` (public, no key, CORS open)

Wrapper `get()` (line 1424): 60 s timeout, three retries. Data status: **indicative settlement** unless stated.

| Endpoint | Used for | Loader |
|---|---|---|
| `/balancing/settlement/indicative/cashflows/all/{offer\|bid}/{date}` | Headline offer and bid £ by unit (about 3.3 MB a day each) | `loadDay`, `loadLight`, `brBmUnits` (`?bmUnit=`), `bidVolCf` |
| `/balancing/settlement/indicative/volumes/all/bid/{date}` | Accepted bid volumes for wind units (Try a battery, trapped power) | `simDay`, `bidVolCf` |
| `/balancing/settlement/stack/all/{offer\|bid}/{date}/{sp}` | Acceptance volumes, original prices, `soFlag` (100 calls a day) | `loadDay` |
| `/balancing/settlement/system-prices/{date}` | System buy price, start times | `loadDay` |
| `/balancing/pricing/market-index` (APXMIDP) | Market index price, × market, wholesale estimate | `loadDay`, `brWsDay` |
| `/balancing/physical?dataset=PN&dataset=MELS` | PN and MELS for top 12 offer earners (zero-PN check) | `loadDay` → `holdback` |
| `/datasets/DISBSAD` | NESO trades (`getDis`: D plus D-1 22:00–23:59) | `getDis` |
| `/datasets/FUELHH` | Half-hourly generation by fuel | `loadDay`, `buildMix` |
| `/datasets/FUELINST` | 5-minute generation and interconnector flows | `loadLive` |
| `/datasets/BOALF` | Live acceptances | `loadLive` |
| `/datasets/PN` | Plans per settlement period (live) | `loadLive` |
| `/datasets/PN/stream` | Battery PNs (wholesale estimate) | `brWsDay` |
| `/datasets/SYSWARN` | System warnings | `loadDay` |
| `/system/frequency` | Frequency (live) | `loadLive` |
| `/generation/actual/per-type/wind-and-solar` | Solar estimate (AGWS) | `loadDay`, `loadSolar`, `elexonWeeks` |
| `/forecast/generation/wind-and-solar/day-ahead` | Day-ahead solar (DGWS) | `loadSolar`, lab |
| `/forecast/generation/wind/history?publishTime=` | Day-ahead wind forecast (09:00 D-1) | `loadDay` |
| `/forecast/system/loss-of-load` | De-rated margin, LoLP | `loadDay` |
| `/demand/outturn` | INDO / ITSDO by half-hour | `loadDay`, `loadDemand` |
| `/demand/outturn/daily` | Daily demand for £/MWh | `loadCosts` |
| `/forecast/demand/day-ahead/history?publishTime=` | NESO day-ahead national demand forecast | `loadDemand` |
| `/reference/bmunits/all` | Lead party, fuel, GSP group, loss factor (cached 7 days, `bmw_ref`) | `loadRef`; also `build-batteries.mjs` |

### 1.2 NESO data portal: `https://api.neso.energy/api/3/action` (CKAN; public, no key)

`getNeso` (SQL), `nesoAction` (`package_show`), `nesoYears` (finds the latest yearly resources by name; `UNION` is
refused with 403, so one query per year).

| Dataset / resource | Used for | Loader |
|---|---|---|
| Day-ahead constraint flows and limits, resource `38a18ec1-9e40-465d-93fb-301e80fd1352` (`BOUND_RES`) | Boundary flow and limit (live map, daily brief) | `loadLive`, `bndSql`/`bndDay` |
| `daily-balancing-costs-balancing-services-use-of-system` | Daily balancing cost by category | `loadCosts` |
| `constraint-breakdown` | Constraint cost breakdown | `loadCosts` |
| 24-month constraint cost forecast `28b85d3f-a1cc-4bb9-80af-600f2cca266a` and limits `3c359e33-3dac-4bdd-87d1-efbf4cbc2f07` | What NESO expects constraints to cost (Where to build) | `loadC24` |
| `bsuos-fixed-tariffs` | BSUoS tariffs, early warning gauge | `loadCosts` |
| Day Ahead Half Hourly Demand Forecast Performance, `08e41551-80f8-4e28-a416-ea473a695db9` | NESO's 09:30 forecast record (NESO, corrected) | `loadNesoHist` |
| `embedded-wind-and-solar-forecasts` (archives) and current `db6c038f-98af-4570-ab60-24d71ebd0ae5` (`EMB_NOW`) | Embedded solar and wind forecasts (demand model v4/v5) | `loadEmb` |
| `eac-auction-results` ("NESO Response-Reserve Results By Unit") | Battery response and reserve revenue | `brAnc` |

### 1.3 Other GB and weather sources (page)

| Host | Used for | Key | Notes |
|---|---|---|---|
| `api.carbonintensity.org.uk` | Carbon intensity by half-hour (`carbonDay`) | none | CC BY 4.0 |
| `api.octopus.energy/v1` | Flexible and Agile tariffs (`octGet`, `loadAgile`) | none | No published API terms |
| `archive-api.open-meteo.com`, `api.open-meteo.com`, `previous-runs-api.open-meteo.com` | Weather for the demand model (`omGet`, `omSpan`) | none | Data CC BY 4.0; **free API is non-commercial only** |
| `api.postcodes.io` | Postcode → council on Your area (`pcCouncil`) | none | Only a full postcode is sent |
| `raw.githubusercontent.com` (this repo's `forecasts` branch) | Forecast track record (`TRACK_URL`, `trackRows`) | none | |
| Worker `/data/index.json` | Saved days for the brief's history line (`loadBriefHist`) | none | constraintiq.uk and workers.dev only |
| `api.anthropic.com` | Dashboard builder AI help (`aiAsk`) | **user's own key** | Desktop: via main process (`ai.claudeFetcher`, `cleanBody`); browser: direct with `anthropic-dangerous-direct-browser-access`, key in localStorage `bmw_aikey` |

### 1.4 European sources

| Source | Host | Called from | Key | Allow-list |
|---|---|---|---|---|
| ENTSO-E Transparency Platform | `web-api.tp.entsoe.eu` | main or proxy | **user's token** (`entsoe.json` encrypted on desktop; `bmw_entsoe` plaintext in browser) | `europe.js` `DOCS`, `KEYS`; 300/min, 6 at a time |
| Energinet Energi Data Service | `api.energidataservice.dk` | main or proxy | none | `OPEN`; 120/min |
| Nord Pool UMM | `ummapi.nordpoolgroup.com` | main or proxy | none | `OPEN` |
| Elia Open Data | `opendata.elia.be` | page (`directJson`) | none | CSP |
| RTE éCO2mix (ODRÉ) | `odre.opendatasoft.com` | page | none | CSP |
| Red Eléctrica REData | `apidatos.ree.es` | page | none | CSP |
| SMARD | `www.smard.de` | page | none | CSP |
| Fingrid | `data.fingrid.fi` | main or proxy | user's key (`keys.json` / `bmw_eukeys`) | `KEYED`; 25/min, 1 at a time |
| TenneT | `api.tennet.eu` | main or proxy | user's key | `KEYED` |
| Netztransparenz | `identity.netztransparenz.de`, `ds.netztransparenz.de` | main or proxy | user's OAuth client credentials | `KEYED` |

## 2. Offline and build-time sources (developer runs a script; results are committed in `data/`)

| Source | Script | Output | Refresh |
|---|---|---|---|
| DESNZ Renewable Energy Planning Database (gov.uk content API) | `build-batteries`, `build-pipeline`, `build-areas` | `batteries.csv`, `battery-pipeline.csv`, `area-projects.csv` | Quarterly |
| NESO TEC register (`transmission-entry-capacity-tec-register`) | `build-tec`, `build-batteries` | `tec-queue.csv` | About twice a week (re-run when it matters) |
| Elexon BM unit reference | `build-batteries` | `batteries.csv` | With the above |
| NESO GB DNO licence areas (`gis-boundaries-for-gb-dno-license-areas`) and ONS LADs (ArcGIS search) | `build-shapes` | `shapes.json` | When boundaries change |
| Natural Earth 1:50m map units (GitHub) | `build-map`, `build-europe-map` | `MAP`, `EUMAP` blocks | Rarely |
| Ofgem default tariff cap workbook | `build-pricecap` | `pricecap.csv` | Each cap announcement |
| SSEN Distribution capacity heat maps (`data-api.ssen.co.uk`), Northern Powergrid heat map table and national Embedded Capacity Register (`northernpowergrid.opendatasoft.com`) | `build-headroom` | `headroom.csv`, `headroom-meta.json` | SSEN each May and November; the others through the year |
| Power Station Dictionary (MIT) and REPD coordinates | by hand | `locations.csv` | As needed |
| Ownership research (gem.wiki, company reports) | by hand | `owners.csv`, `eu-owners.csv` | As needed |
| NESO BSUoS rates and boundary names | by hand / Admin | `config.json` | April and October |

## 3. Data published by ConstraintIQ

| Output | Where | Contents |
|---|---|---|
| Daily pages | `/day/`, `/station/`, `/league`, RSS, sitemap | Derived figures from `daySnap` (Elexon and NESO derived) |
| `snapshots` branch | raw.githubusercontent.com (public repo content) | Per-day JSON of derived figures and station totals |
| `forecasts` branch | raw.githubusercontent.com | Our demand forecasts, NESO's, and actuals |
| Downloads in the page | CSV, schema JSON, Jupyter notebook, HTML reports, PNG images | Each carries `STAMP`; GB downloads locked on public site (`DL_LOCK`) |

## 4. Content Security Policy (`connect-src`)

`'self' http://localhost:* http://127.0.0.1:* https://*.workers.dev https://api.postcodes.io https://data.elexon.co.uk
https://api.carbonintensity.org.uk https://api.octopus.energy https://api.neso.energy https://archive-api.open-meteo.com
https://api.open-meteo.com https://previous-runs-api.open-meteo.com https://raw.githubusercontent.com
https://api.anthropic.com https://opendata.elia.be https://odre.opendatasoft.com https://apidatos.ree.es https://www.smard.de`

`script-src 'self' 'unsafe-inline'` (required by the single-file design). Any new host must be added here, in the
proxy allow-lists if it lacks CORS, and on the About page's credits.

## 5. Terms that constrain later work packages

- **Elexon BMRS licence:** commercial use allowed with the credit line; must not suggest endorsement.
- **NESO Open Licence:** per dataset; credit "Supported by National Energy SO Open Data".
- **Open-Meteo:** free API non-commercial only. A paid ConstraintIQ tier (WP-029) would need an Open-Meteo paid plan
  or another weather source for the demand model.
- **ENTSO-E:** day-ahead prices, actual load, generation and outages are not on the free re-use list; the page
  fetches them only with each user's token and stores nothing. Europe downloads are already excluded from Pro
  (`lockedFor`). Reports or screenshots of those must not be republished without checking.
- **Not settled:** Nord Pool UMM, Octopus, Elia, ODRÉ/RTE éCO2mix, REE, TenneT, Netztransparenz.
