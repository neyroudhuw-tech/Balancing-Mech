# ConstraintIQ: calculation register

WP-023, 21 December 2026. This register lists every place in `app/index.html` that calculates one of the measures in
[FINANCIAL_DATA_DICTIONARY.md](FINANCIAL_DATA_DICTIONARY.md). It also records where implementations differed and
what was done about it. Functions are named rather than given line numbers, because line numbers move.

Canonical helpers sit beside `FIN`: `finDay`, `upOf`, `downOf`, `downUnits`, `recvOf`, `accPrice` and `perMWyr`.
A new page should call these helpers rather than writing its own sum.

## 1–3b. Gross offers, gross bids, net BM, NESO trades, BM and trades

| Where | Function | Before WP-023 | Now |
|---|---|---|---|
| Day model | `compute` | `cfOff`, `cfBid` summed from unit cashflows; `trdCost` from DISBSAD | Source of `finDay` |
| Hero comparisons | `renderVs` | Inline `{off, bid, net, trd}` | `finDay` (same values) |
| Daily settlement hero | `renderAll` | `bmNet + M.trdCost` (trades 0 when they did not load) | `finDay(M).bmt` (same values) |
| Command Centre brief and figures | `ccFacts` | `bm + (trdOk ? trdCost : 0)` | `finDay` |
| Lens figures (Policy, My bill) | `lensFigs` | Same expression, twice | `finDay` |
| Daily brief and snapshots | `dayBrief`, `daySnap` | Same expression; the snapshot's field is named `total` | `finDay(M).bmt`. The field name `total` is kept so saved snapshots and `/data/index.json` still read |
| Household share of the day | `renderGuide` | Same expression | `finDay` |
| Morning alert | `checkDay` | Same expression | `finDay` |
| Day cache (light days) | `loadLight` | `off`, `bid`, `trd`, `trdOk` per day, from the same cashflows | Unchanged. The live check matched it to the full day to the pound (20 Dec 2026: £7,507k and −£1,582k) |
| Compare days, product `compare` | `renderCmp`, `pDays` | `total = off + bid + trd` per day, shown as "BM + trades", NaN where trades did not load | Unchanged. The label is already the `FIN` term |
| Two periods | `cp2Agg`, `cp2Compare` | Per-day averages; trades only over days they loaded | Unchanged |
| Owner groups | `byOwner` | Station money × stake | Unchanged |
| Days with NESO's intertrip service armed, beside similar days (added 26 December 2026) | `watchPairs`, `watchDiff`, `watchRes`; `armedDays`, `paidDown`, `mwhDown` in `scripts/intertrip-daily.mjs` | `cp2Compare` compares two periods as averages, with no matching | Each day with a unit armed for an hour or more is paired with the closest day without (within 60 days, 1.5 GW of forecast wind, 2 GW of demand; no day twice). Turn-down is Scottish stations' bids above zero, as everywhere, and the MWh of Scottish wind bids accepted. The difference is the average over the pairs, with a 95% range from redrawing whole months; a range that includes zero is no clear difference |
| 80% range on a forecast, and how often it held (added 26 December 2026) | `rngFor`, `rngHeld`; `rangeMaker`, `score` in `scripts/ranges-daily.mjs` | `errStats` gives the average miss, not a range | The 10th and 90th percentiles of actual minus forecast over the 60 days to two days before the forecast, by hours ahead and time of day (demand), hours ahead and size (wind) or time of day and size (solar), added to the forecast. Held = half-hours inside ÷ half-hours tested, on days not used to set the range |
| What needs fixing (added 26 December 2026) | `evFindings`; `findingDay`, `findingSums` in the daily job | Money by region added up in `periodRegions` only | From the daily record: each station's bids above zero (paid to turn down) and offers above zero (paid to turn up) that day, by region. The winter's totals match League tables. `fndSums` counts the days a rule held, as `findingSums` does |
| Better or worse on a finding (added 27 December 2026) | `evDir`, `EV_DIR`, `label` in `evFindings` | The measures under What would show improvement, unchanged | The two 30-day periods of `fndTrend` or `costTrend`; under 10% is little change, and an answer that changes when any one day is left out is not given. Definition: `find-label` in `CALCS` |
| How we check figures (added 26 December 2026) | `ckFigure`, `ckDay` | Not there | No sum of its own: units' `spOffCF` and `offCF` from `compute`, stakes from `ownersOf`, the day from `finDay`. `ckDay` compares `finDay` with the stations, the owner groups and `offCost` (accepted volume × price), and passes the last within 2% |

There is no difference in value. The only inconsistency was that the same sum was written out in seven places, and
all seven now call `finDay`.

## 4–5. Total balancing expenditure, constraint expenditure

| Where | Function | Basis |
|---|---|---|
| Command Centre | `ccNesoTot`, `#ccTot` | NESO's published daily total (`COSTS.d[].tot`). "Not published yet" until NESO publishes |
| Balancing costs | `renderCosts`, `costSpan`, `costGauge` | NESO categories (`COST_CATS`) and constraint breakdown |
| Insights (12 months, last full month, constraints piece) | `pieceCosts`, `insMonths`, `insCons` | NESO's constraints category, by month. The constraints piece puts NESO's figure beside the BM turn-down it adds up and never merges the two |
| Two periods | `cp2Agg` | NESO's total and constraint cost, only where both sides have published days |
| Gate 2 briefing | `g2Card` | `costSpan(365)` |

These were consistent. ConstraintIQ's own sums are never labelled constraint expenditure. The day Insight sets
Scotland turn-down beside turn-up in England and Wales only above its stated threshold, and gives no reason for either.

## 5a. Paid to turn down

| Where | Function | Basis |
|---|---|---|
| Command Centre, evidence page, lens | `evNorthSouth` | Unit: positive `bidCF` per unit, Scotland. Now `downOf` |
| Where to build, Your area, site screening (from a day) | `sitSource` | Unit: was an inline `reduce(max(0, bidCF))`, now `downUnits` |
| Evidence "What would help" (from a day) | `renderEvidence` | Unit: now `downUnits` |
| Owners over a period, Insights, Two periods, League tables | the `#ownForm` submit handler, `insWeekLoad`, `cp2Agg` | Station and day: `bb > 0` per station per day (`down`) |
| Alerts (region) | `alEval` | Station and day, from light days |
| Snapshots `/league` | `scripts/snapshot-daily.mjs`, `worker/pages.mjs` | Days where the station's bids came to more than zero |

Difference: unit basis against station basis. They differ only when one station's units bid in opposite directions
on the same day. A loaded day can use units; a period cannot, because the day cache holds station totals. Both are
kept, the dictionary says which applies where, and the test checks unit ≥ station on the same day. On 20 December
2026 both were £241k.

The map's profile view sizes by `|bid|` (`turnDown`). That measures how far a station moved, not what it was paid,
and it is documented as a different measure.

## 6. Payments received (generator receipts)

| Where | Function | Before | Now |
|---|---|---|---|
| League tables, payments per MW | `ownRanking` (`posPay`) | `max(0, off over the period) + down` | `recvOf` |
| Two periods, payments received | `cp2Compare` (`rec`) | Same | `recvOf` |
| Where to build (stations with no location) | `siting` | `(down) + max(0, off)` | `recvOf` |
| Alerts (owner), top stations | `alRecv`, `alRecvTop` | **`max(0, off)` each day** + `max(0, bid)` each day | `recvOf` over the span (period offers, daily positive bids) |

Standardised: alerts now use the same rule as League tables and Two periods. This is recorded in `DATA_LOG`. On
real data (7 days to 19 Dec 2026, 215 stations) the old and new rules gave identical figures. Stored alert history
is not recalculated.

## 7–9. Battery revenue, wholesale estimate, per MW

| Where | Function | Basis |
|---|---|---|
| Battery revenue page, products `battrev`, `battrevgrp` | `brBuild` | BM net + response and reserve + wholesale estimate; `T.permw` via `perMWyr` |
| Over time | `brTrend` | Per MW a year for each day, week or month via `perMWyr` |
| Wholesale estimate | `brWsDay` | PN MWh × APX market index for the half-hour |
| Battery skip rates | `skFetch`, `skBuild` (`skRate`) | MWh, not money: NESO's MWh skipped ÷ MWh in merit at stage 5, both added up |
| Response and reserve | `brAnc`, `brAncQ` | MW × clearing price × hours (`BR_SVC`); the below-zero part is kept as `neg` |
| Asset profile, Insight "What batteries earned", screening | `assetProfile`, `pieceBattery`, `siteAssess` | Read `BR.X` and never recalculate |
| Dashboard batteries (one day), batteries against gas | `battDay` | The battery's own BM units only (`battOwn`), also where it shares a station key with other plant; other units there count by their own fuel. BM net ÷ export MW for the day, not annualised. Labelled "net per MW" and never called revenue. The lens multiplies it by 365 and says "at this rate" |
| League tables | `ownRanking` | Payments per MW (`recvOf` ÷ registered capacity × 365 ÷ days). Called payments, not revenue |
| Where to build | `siting` (`perMW`) | Turn-down ÷ storage MW, "not a revenue" |

These were consistent. Only the batteries' measure is called revenue.

## 10–11. Accepted volume and accepted price

| Where | Function | Basis |
|---|---|---|
| Day model | `compute` | Stack rows (`offVol`, `bidVol`, per half-hour `spOffV`, `spBidV`). Unit price is `accPrice(offCost, offVol)` |
| Stations, owner groups | `groupUnits`, `byOwner` | `accPrice(cost, vol)` |
| Product `rank` (by group) | rows of `rank` | `avg_offer_price` via `accPrice` |
| NESO trades by link or party | product `trades` | `cost ÷ mwh` of the trades (a trade price, not the BM stack) |
| One half-hour | `spiRows` | Unit stack volume and price |
| Gas link | `glSum`, `glFit`, `glWind`; `gasRows` in the daily job | Elexon's market index price and ONS's gas price by gas day: wholesale prices, not balancing payments |
| Gas link, what NESO paid gas plants | `gupRows`, `gupSum` (`accPrice`) | Unit stack volume and price for gas units, from the daily record. Fuel = gas price ÷ 50% (assumed), an estimate. The difference is never called profit |
| Try a battery, wind farms turned down | `bidVolCf`, `simDay`, `curtHtml` | Indicative volumes (DISPTAV) with cashflows |
| Wasted wind, the Fuel mix line, product `windco2` | `wwDay`, `wwSum` (`wwPack` in the daily job) | MWh, not money: accepted offers and bids by unit and half-hour. CO₂ = MWh × the Carbon Intensity API's average rate by type (`CO2F`), an estimate. `r` matches wind with turn-up in the same half-hour; `n` is all turn-up less all turn-down |
| Grid limits, the Daily settlement line, product `gridlimits` | `boundDays` in the daily job; `lmSum`, `lmMatch` | MW and MWh, not money: NESO's day-ahead limit against the middle one of the 365 days before; the forecast flow over the limit, split by whether the usual limit would have held it |
| Wind subsidies, the asset profile's Subsidy contract, product `windcfd` | `build`, `farmDays`, `turnedDown` in the daily job; `cfSum` | Two separate sums, never added: LCCC's contract payment (above zero to the farm, below zero paid back) and the net indicative bid cashflow at the same units (above zero NESO paid) over accepted bid MWh from the stack |
| Compare wind farms, product `windfarms` | `farmDay` in the daily job; `wfRow`, `wfGroups` | Metered MWh on days with complete readings (B1610, settled runs) ÷ (size × 24 h × those days) is the load factor; share turned down is accepted bid MWh ÷ (metered + accepted bid MWh) on the same days. Contract payment and net bid cashflow are two sums, never added. Renewables Obligation support is certificates per MWh (`build-ro.mjs`: those issued ÷ the MWh they stand for, latest 12 months) × metered MWh of the units that earn them × buy-out price, an estimate |
| Bill outlook, product `bills` | `billRun`, `blPrice`; `scripts/build-bills.mjs` for the base year | Ofgem's price cap by quarter for 2026/27, then each cost moved by a published figure: price × Ofgem's cost ÷ index; £bn or £m ÷ MWh × losses; VAT by quarter; cash ÷ CPI. An illustration, never a forecast. |
| Planned output against the meter | `pmBuild` (`pmFetch`) | MWh, not money: final PN plus indicative accepted volumes, against B1610 metered volumes, settled runs only |

These were consistent. Price is always stack value ÷ stack volume, and the indicative-volume pages say they use a
different Elexon dataset.

Settled totals (`stOf`, `stGap`, `stSum`, `stMoves`; `totals` in `scripts/settled-daily.mjs`) set Elexon's Total System BM
Cashflow, added up by day and run, beside the site's `cfOff + cfBid`: the whole system only, before NESO's trades.
