# ConstraintIQ: existing feature inventory (WP-001)

Audited at commit `a61d868`. Locations are functions in `app/index.html` (line numbers at that commit) unless
another file is named. "Tests" names the headless test that covers the feature (from `test/headless.test.mjs`
unless stated). Status is what the audit could establish: **tested** (automated test passes), **opened** (page opened
in a browser during the audit), **not verified live** (needs real API data, which this cloud session cannot reach).

## 1. Features by page

### Home (`?p=home`, `#pgHome`)
| Feature | Location | Tests |
|---|---|---|
| Pitch with the loaded day's card (total, tight boundary, top station, top owner group, carbon) | `renderHome` (7008), `ccFacts` (6970), `homeTight` | `home:` |
| Daily brief as five questions, report and copy | `homeCards`, `insReport`, `STAMP` | `home:` |
| Three ways in, constraint-to-decision steps, Pro teaser | static plus `data-hmgo`, `data-hmact` | `home:` |

### Command Centre (`?p=overview`, `#pgData[data-view=overview]`)
| Feature | Location | Tests |
|---|---|---|
| Three-sentence brief (cost vs 7 days, per home, system-flag share, Scotland vs England and Wales, gas vs batteries at peak) | `ccFacts`, `ccText`, `renderCC` (7072) | `command centre:` |
| Four KPIs with skeleton loading | `#ccKpis` | `command centre:` |
| Intelligence tabs: cost drivers, wind forecast misses, next 48h | `renderCCI`, `CCI`, `ccFind` | `command centre:` |
| Explorer tabs over every dashboard section | `ccTab`, `CC_TABS`, `data-tab` | `command centre:` |
| Daily brief lines (spread, boundary, tight, history) | `dayBrief` (8080), `loadBriefHist` (8127) | `the day snapshot…`, `the day says so when NESO…` |
| Comparisons ▲/▼ against the day before and 7-day average | `loadVs` (2644), `renderVs` (2656), `loadLight` | `main figures compare…` |

### Daily settlement (`?p=day`) — the dashboard sections in order
| Section | Location | Tests |
|---|---|---|
| Hero and finding, Copy summary, Page for this day | `renderAll` (2706), `dayPageLink` | several |
| Where the money went (waterfall, offers vs bids, system vs energy split) | `drawWaterfall`, `M.split` | `compute skips…` |
| Station table (Top N, search, sort, owner column, zero-PN filter, top 3 marked, watchlist stars) | `renderStationRank` (2777), `RS` | `station table:` (two tests) |
| Lead party, fuel and owner tabs (JV split by stake) | `byOwner`, `ownersOf` (1525) | `day view: Owner tab splits joint ventures…` |
| Watchlist | `renderWatch` (7163), `bmw_watch` | `pro:` |
| Map (Profile, Offers, Bids, Net, Live), detail panel, full window, battery chips, boundaries | `renderMapInto` (1869), `placeStations` (1594), `renderMapPanel` | map tests (8) |
| Batteries vs gas, battery top 10 by £/MW | `battDay` (2817), `renderBatt` (2829) | `batteries on the dashboard…` |
| Turn-down side, north–south pattern | `renderBids`, `renderRegions`, `regionSentence` | `summaries above the turn-down lists…` |
| NESO trades (by link and party) | `renderTrades`, `M.links`, `M.parties` | `missing trades show as a dash…` |
| Paid with no plan to run (zero PN) | `holdback` (2259), `renderHold` | `holdback counts offer half-hours…` |
| Fuel mix and carbon | `buildMix` (4915), `mixPoints` (4938), `drawMix` | fuel mix test |
| System charts: wind vs forecast, interconnectors, SBP vs market index, de-rated margin, warnings | `renderContext`, `chartNums` | `charts: a line of the day…` |
| Balancing costs and your bill (12 months NESO) | `loadCosts` (2863), `renderCosts` (2910), `costGauge` (2903) | `balancing costs and your bill…`, `costs do not load…` |
| Demand profiles and forecasts | `loadDemand` (3157), `renderDemand` | demand tests |
| Tariffs and the price cap | `renderTariffs` (3067), `capAt` (2953), `agilePoints` (3053) | tariffs tests |
| Lenses (Trading, Assets, Policy, My bill) | `applyLens` (8006), `renderLens` (8160), `lensFigs` | `lenses put their sections first…` |
| Interactive charts (zoom, overlay, readout, detail, copy image, citation) | `icWire` (2358), `chartImage` (2448), `chartCite` | interactive chart tests |

### Live grid (`?p=live`)
| Feature | Location | Tests |
|---|---|---|
| Units moved from plan (BOALF vs PN), interconnector arrows, boundaries vs limit, frequency, refresh countdown, pause | `loadLive` (1967), `liveUnits` (1948), `levelAt`, `londonSlot`, `liveCount` | `live view:`, `live helpers:` |
| Menu pulse (frequency, fullest boundary, units in BM) | `renderPulse` (7132) | menu test |

### League tables (`?p=owners`) and Compare days (`?p=compare`)
| Feature | Location | Tests |
|---|---|---|
| Owners over a period (≤ 184 days), split by stake, year-earlier comparison, week by week, regions, period map, HTML report | `renderOwn` (5205), `periodWeeks` (5235), `periodRegions` (5226), `helpNotes` (5254), `periodReport` (5288) | `owners over a period…`, `period against a year earlier…` |
| Opens on saved days without fetching | `ownAuto` (5196) | `league tables open on the days already saved…` |
| Compare days (≤ 31), quick periods, auto-open on saved days | `cmpAuto` (5132), `loadLight` (5089), `putLight` (5080) | `compare days…` (two tests) |
| Day cache in IndexedDB | `putLight`, `getLight`, store `l2` | `day cache uses IndexedDB…` |

### 48h forecasts (`?p=forecasts`)
| Feature | Location | Tests |
|---|---|---|
| Risk cards (margin, NESO peak, model vs NESO gap, warnings) | `fcRisk`, `renderForecasts` (3606) | forecasts tests |
| Demand model v5 (ridge per half-hour), NESO corrected | `demSpec`/`demFit`/`demPredict` (3232), `fitS` (3466), `SPEC_V5`, `SPEC_C5` | forecasts tests |
| Model lab: test a model, explain, groups, experiment log | `labTest` (3512), `labExplain`, `labGroups`, `logRun` | forecasts tests |
| Track record from the daily job | `loadTrack` (3570), `scripts/forecast-daily.mjs` | unit test of `update` |
| Non-blocking fitting | `lazyRender`, `afterFits`, `fitSA`, `FitNeed` | forecasts tests |

### What needs fixing (`?p=evidence`)
| Feature | Location | Tests |
|---|---|---|
| Six findings: constraint cost (12 months), north–south, batteries vs gas, × market payments by owner, household figure, what would help | `renderEvidence` (4805), `evNorthSouth` (4775), `evHigh` (4781), `battDay`, `costSpan` (2890), `helpNotes` | `evidence page:` |
| Gate 2 Phase 2 briefing card | `g2Card` | `the Gate 2 Phase 2 news…` |

### Where to build (`?p=siting`)
| Feature | Location | Tests |
|---|---|---|
| Regions: turn-down, turn-up, storage by status, £ per MW of storage | `siting` (3922), `sitSource`, `pipeProjects` | `where to build: turn-down…` |
| Zoomable map with layers and hover detail | `sitMapSvg`, `wireZoom`, `SMAP` | `where to build: the map zooms…` |
| Screen a region (ranks, queue, battery earnings, trust notes) | `regScreen` (3950), `scrRows`, `rankTxt`, `scrText` | `where to build: screen a region…` |
| Try a battery (replay of wind turn-down) | `simDay` (4152), `simRun` (4305), `SIM_SIZES` | `where to build: a battery run…` |
| Sandbox (assets replayed through a day) | `openSbx`, `sbxData`, `sbxRun` (4615) | `sandbox:` |
| Trapped power: wind farms turned down most, score | `curtHtml`, `loadCurt`, `curtScore` (4245) | `where to build: the wind farms…` |
| Connection queue against constraints | `g2Html`, `g2Queue` (4188), `TECQ` | `where to build: the connection queue…`, `the connection queue in the page matches…` |
| Brief download | `sitReport`, `sitBrief` | |

### Battery revenue (`?p=batteries`)
| Feature | Location | Tests |
|---|---|---|
| Per battery and group revenue over ≤ 92 days: BM, response and reserve, wholesale estimate; per MW a year | `loadBr` (7331), `brBuild` (7270), `brAnc` (7232), `brWsDay` (7242), `brBmUnits`, `renderBr` (7357) | battery revenue tests |
| Negative-price response services shown | `neg`, `T.neg`, `BR_CANT` | latest commit |

### Your area (`?p=area`)
| Feature | Location | Tests |
|---|---|---|
| Council picker, postcode lookup, totals and ranks, map, stations nearby, committee brief | `area` (4437), `renderArea` (4511), `pcCouncil` (4556), `arMapSvg`, `arReport` (4539) | `your area:` (two tests), `projects by council…` |

### Europe (`?p=europe`)
| Feature | Location | Tests |
|---|---|---|
| Overview for 45 zones (prices, generation, load, splits, map) | `loadEurope` (6003), `euSplits` (5992), `renderEuMap` | europe tests |
| Zone detail (units, imbalance, outages, flows, signs of strain) | `loadZone` (6021), `euWhy` | europe tests |
| National operators live, Nord Pool messages | `loadNat` (6363), `loadUmm` (6388) | europe tests |
| Keyed sources (Fingrid, TenneT, Netztransparenz redispatch) | `loadRd` (6585), `europe.js` `KEYED` | europe keys tests |
| Browser proxy bridge | `webBridge` (6060), `proxy.js` | browser copy tests, proxy test |
| European owner map | `euOwner`, `EU_OWNERS` | europe owner map test |

### Balancing and your bill (`?p=guide`), Insights (`?p=insights`)
| Feature | Location | Tests |
|---|---|---|
| Plain-English guide, calculator, your share of one day | `renderGuide` (5523), `BSUOS`, `homeKwh` | `guide tab:` |
| Four insight pieces, report and copy | `renderInsights` (3876), `INS_PIECES`, `insReport` (3865), `insText` | covered within other tests |

### Dashboard builder (`?p=builder`)
| Feature | Location | Tests |
|---|---|---|
| Named dashboards of tiles, templates, import/export | `renderBuilder` (7576), `bldData` (7513), `bldClean`, `BLD_TPL` | builder tests |
| AI help (suggest tiles, explain) with user's key | `aiAsk` (7751), `aiSuggest` (7796), `aiExplain`, `ai.js` | builder AI tests, `ai.js` module test |

### Data products (`?p=data`, `?p=product`)
| Feature | Location | Tests |
|---|---|---|
| 40 products (16 one day, 9 over a period, 5 reference, 10 Europe as grouped on the catalogue page) with schema, filters, preview, CSV, schema JSON, notebook | `PRODUCTS`, `renderProduct` (6891), `renderCatalog` (7210), `notebook` (6787), `csv` (5030) | data product tests (5) |
| Locked downloads on the public site | `DL_LOCK`, `lockedFor` (6927), `lockHtml` | `on the public site the data products…` |
| Specification download | `specDoc` (7935), `SPEC` | `the specification download…` |

### Pro, About, Admin
| Feature | Location | Tests |
|---|---|---|
| Pro "coming soon", free limits | `renderPro` (6936), `isPro` (6933), `proNote` | `pro:` |
| About: privacy, terms, sources, corrections | `#pgAbout` | `terms of use…` |
| Admin: owners, locations, names, BSUoS, boundaries, health; Write to repo | `openAdmin` (8561), `applyAdmin` (8253), `adChecks` (8473), `scripts/admin-write.mjs` | admin tests (8) |

### Cross-cutting
| Feature | Location | Tests |
|---|---|---|
| Shareable links and history | `urlState` (8177), `syncUrl` (8195), `popstate` | `a link opens the same view…` |
| Menu, rail, drawer, lens select, status dots | `#side`, `navDots`, `sideLens` | menu test |
| Jargon tips | `JT`, `jt`, `fillJt` | `jargon has plain-English notes…` |
| Error log and status line | `logErr` (1397), `M.failed`, `CTX` | `failed half-hourly pulls…`, `a request that never answers…`, `a day that cannot load…` |
| Morning alert (desktop) | `main.js`, `onCheck` | `morning alert fires…` |
| Daily pages (server) | `worker/pages.mjs`, `scripts/snapshot-daily.mjs`, `daySnap` (8140) | `test/pages.test.mjs` |
| Visit counting, security headers, proxy rate limit | `worker/visits.mjs` | `test/visits.test.mjs` |

## 2. Calculation register (existing methodology, as found)

These are the calculations that later work packages must not silently change. WP-023 should turn this into the
formal FINANCIAL_DATA_DICTIONARY.md and CALCULATION_REGISTER.md.

| Measure | Definition in code | Source | Location |
|---|---|---|---|
| Offer £ (unit, station, day) | Sum of `totalCashflow` from indicative offer cashflows | Elexon cashflows | `compute` (2159): `offCF`, `M.cfOff` |
| Bid £ | Sum of `totalCashflow` from indicative bid cashflows (positive = NESO paid the unit) | Elexon cashflows | `compute`: `bidCF`, `M.cfBid` |
| BM net | `cfOff + cfBid` | derived | hero, `renderAll` |
| NESO trades £ | Sum of DISBSAD `cost` for the day | Elexon DISBSAD | `compute`: `trdCost` |
| Accepted volume | Sum of stack `volume` (offers MWh up; bids negative) | Elexon stack | `compute`: `offVol`, `bidVol` |
| Stack cost | `volume × originalPrice` per acceptance; skips BSAD (numeric id) and null-id rows | Elexon stack | `compute`: `offCost`, `bidCost`, `spOff`, `spBid` |
| Average offer price (£/MWh) | `offCost ÷ offVol` | stack | `u.price`, station `price` |
| Market index (day) | Volume-weighted APXMIDP price over the settlement day | Elexon MID | `compute`: `midAvg` |
| × market | Station average offer price ÷ day `midAvg`; flagged at ≥ threshold (default 5) | derived | `renderStationRank`, `evHigh` (4781) |
| System-flag share | Stack cost with `soFlag` ÷ stack cost | stack | `offSys`, `sysShare`, `M.split` |
| Zero-PN payments | Offer stack £ in half-hours where max(PN levelFrom, levelTo) ≤ 0, for the top 12 offer earners | Elexon PN | `holdback` (2259) |
| Owner group £ | Station £ × owner share from `owners.csv` (or lead-party regex fallback) | `owners.csv` | `byOwner`, `ownersOf` (1525) |
| Region | GSP group; transmission units get the most common GSP group among embedded units with the same loss factor | Elexon reference | `regionOf` |
| Scotland turn-down vs England and Wales turn-up | Positive `bidCF` in `_N`, `_P` vs positive `offCF` elsewhere (no interconnectors) | cashflows | `evNorthSouth` (4775) |
| Batteries vs gas | Offer volume and stack £ from `BATT` stations vs CCGT/OCGT units, 16:00–19:00 | stack | `battDay` (2817) |
| Balancing cost per MWh and per home | NESO daily cost ÷ Elexon daily demand; × home kWh ÷ 1000 × 1.05 VAT | NESO, Elexon | `costSpan` (2890) |
| BSUoS early warning | £/MWh since the current fixed tariff began vs the tariff | NESO | `costGauge` (2903) |
| Your share of one day | (BM net + trades) ÷ (ITSDO MW × 0.5 h) × household daily kWh | derived | `renderGuide` (5523) |
| Battery revenue per MW a year | Total ÷ `BATT[k].mw` × 365 ÷ days | derived | `brBuild` (7270) |
| Response and reserve £ | MW × clearing price × hours (4 h EFA for response; 0.5 h for reserve) | NESO auctions | `brAnc` (7232), `BR_SVC` |
| Wholesale estimate | PN MWh per segment × APX MID for that half-hour (estimate) | Elexon PN, MID | `brWsDay` (7242) |
| Turn-down per MW of storage | Region turn-down £ ÷ REPD storage MW operating or building | derived | `siting` (3922) |
| Trapped-power score | 100 × (0.5 MWh share + 0.3 half-hour share + 0.2 price rank) | derived | `curtScore` (4245) |
| Battery replay | Charge from paid wind turn-down, discharge when none in region, 88% round trip | derived | `simRun` (4305), `sbxRun` (4615) |
| Price cap unit rate and standing charge | (cap at typical − cap at nil) ÷ typical kWh; nil ÷ 365 | Ofgem | `capAt` (2953), `build-pricecap.mjs` |
| Demand model | Ridge least squares per half-hour, v5 features | Elexon, NESO, Open-Meteo | `demSpec`, `fitS` (3466) |
| Europe price split | Neighbouring zones' hourly prices differ by ≥ €0.50/MWh | ENTSO-E | `euSplits` (5992) |

**Two money bases coexist.** Headline offer and bid totals, owner groups and league tables use Elexon's
**indicative cashflows**; prices, × market, system-flag shares, half-hour charts, batteries vs gas and zero-PN use the
**settlement stack** (volume × original price). They are close but not identical. This is the main input to WP-023
and to WP-004's "no conflicting financial definitions".

## 3. Not present (asked for by later work packages)

User accounts, saved assets, saved searches, central alerts and email delivery, a reports library, PDF export (reports
are HTML), a universal asset profile, global search, ownership effective dates and history, provenance labels
(ACTUAL / INDICATIVE / ESTIMATED…) applied consistently, scheduled reporting, dashboard sharing, an API for
enterprise customers, storage hours for batteries, Capacity Market revenue.
