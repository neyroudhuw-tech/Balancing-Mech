# ConstraintIQ: calculation tests

WP-023, 21 December 2026. These are the tests that pin each measure in
[FINANCIAL_DATA_DICTIONARY.md](FINANCIAL_DATA_DICTIONARY.md). They all live in `test/headless.test.mjs` and run with
`npm test`. A focused run is
`node --test --test-name-pattern="WP-023" test/headless.test.mjs`.

## The WP-023 test

"canonical calculations (WP-023): one definition per money and volume measure, and every page agrees on the loaded
day". It runs on the fake Elexon day and checks the following.

| Measure | What is checked |
|---|---|
| 1 Gross offer payments | `finDay(M).off` equals the sum of every unit's offer cashflow |
| 2 Gross bid payments | `finDay(M).bid` equals the sum of every unit's bid cashflow |
| 3 Net BM cashflow | `net = off + bid`; stations add up to it; owner groups add up to it (stakes sum to 1) |
| 3a NESO trades | Trades that did not load are NaN, never 0 |
| 3b BM and trades | Equals net + trades when trades loaded, and net alone with `trdOk` false when they did not (worked examples) |
| 5a Paid to turn down | `downOf`/`upOf` clip at zero; `downUnits` equals the units' positive bids; unit basis ≥ station basis on the same day; Where to build's day source uses the unit basis; Scotland's figure is part of it |
| 6 Payments received | `recvOf` worked examples (negative offers over the span count as zero); alerts' `alRecv` follows the same rule on a two-day example where the old per-day rule gave a different answer |
| 9 Per MW a year | `perMWyr` worked examples; NaN without MW or days |
| 10–11 Accepted volume and price | `accPrice` worked example, NaN with no volume; every station's and unit's price is stack value ÷ stack volume |
| Products | The `rank` product's offers add up to `finDay(M).off` |
| Catalogue | Each new measure is a `CALCS` entry; the change to payments received is the latest `DATA_LOG` row |

## Earlier tests that also pin these measures

| Measure | Test (name begins) | What it pins |
|---|---|---|
| 3–3b | "command centre:" and "owners over a period: totals reconcile" | The four figures and `FIN` labels; BM and trades never called total |
| 3–3b | "compare days" (three tests, including "compare days: two periods side by side") | Day totals, per-day averages, offers + bids + trades = the change, missing days never zero |
| 4–5 | "balancing costs and your bill" (`openPage({costs: true})`) | NESO's categories and constraint breakdown; the error path |
| 5a | "period against a year earlier" | Paid to turn down counts positive bids only, day by day (`periodRegions`) |
| 5a, 6 | "insights: written pieces" and "insights expansion" | Stakes add up to the whole Scottish turn-down |
| 6 | "league tables: rankings with defined metrics" | Payments per MW, the `ORK_MINMW` floor, the confidence mix |
| 6 | "central alerts (WP-021)" | Owner alerts against the period before |
| 7, 10 | "batteries sharing a station key with other plant" | A £1m gas unit on a battery's site: gas volume goes to gas, and only the battery's £30k and −£20k count on the dashboard, saved day, product, map, market checks and alerts |
| 7–9 | "battery revenue" (`openPage({battrev: true})`) | Each stream, coverage, per MW a year, wholesale estimate (Coalburn 1: 400 MWh in at £40, out at £140) |
| 10–11 | "daily settlement: one half-hour in detail" | Stack volume and price per unit, never added to cashflow |
| – | `test/intertrip.test.mjs` and "intertrip service" | Each of NESO's five yearly layouts gives the same record, and an unknown one stops the job; overlapping units count once and a night is split between its days; pairs are closest first with no day used twice; of 40 made-up records with no real difference at most 4 are called clear, and a real one is found every time; too few pairs give no comparison. Checked by hand on 26 December 2026: Scotland's turn-down on the 61 days from 1 October 2026 is £76,751,284 here and £76,751,285 in the daily record behind the findings; and with arming made up on the 1,505 real days that had none, the difference was called clear in 14 to 16 of 200 tries (7% to 8%, against the 5% a 95% range implies) |
| – | `test/ranges.test.mjs` and "forecasts: a tested range" | A fixed set of misses gives a known range (190 to 910) and a known hit rate (8 of 10); changing what happened after the forecast was made changes no range; too few days gives none; holidays use earlier holidays only; the page shows no range where a case held 60%, and says which |
| 5a, 7, 11 | "findings record" (`test/pages.test.mjs`) and "findings: six parts" | Each rule on made-up days: at a limit exactly, a missing day, a day with no prices, a revised day, a run across a month end, and the same file whatever the order; the page counts as the job does; every number in the CSV is on the page, and the report's link gives the same findings back |
| 1–3 | "how we check figures" (two tests) | One station's offers recalculated from the fake records alone, by unit and half-hour, to its owners and the day; each automatic check passing and failing; every count against the data |
| – | "gas link: what NESO paid gas plants" | Three made-up days added up by hand, weighted by MWh; a day with no gas price and a day with no record left out of the sums. On real data (74 days to 13 December 2026) a separate sum in Python agreed: £1,162.6m paid, 3,769 GWh, £549.0m of fuel |
| 10–11 | "wasted wind" and `carbon.json` in `test/pages.test.mjs` | Four units with known volumes, added up by hand: wind saves no CO₂, matching never uses more than was turned up, up less down; two saved days with one missing. On real data (88 days to 27 December 2026) a separate sum in Python agreed, and Scotland's wind to 25 December is the Case study's 3,821 GWh |
| – | `test/limits.test.mjs` and "grid limits" | A day 3,000 MW over its limit and 1,000 over the usual one splits 72,000 MWh exactly; stand-in limits, a day published twice, the October hour and a missing day; exactly 25% counts and 24.98% doesn't. On real data (to 25 December 2026) a separate sum in Python gave the same days for all six boundaries |
| Catalogue | "data catalogue (WP-018)" | Every `CALCS` entry names real datasets and products; every `FIN` term is a calculation |

## Hand-worked answers (29 December 2026)

Thirty sums were broken on purpose, one at a time, in a copy of the page; the tests noticed 10. The eight tests whose
names begin "hand-worked:" cover the other 20, each against an answer worked out in the test's comments. Each of the 20
was then broken again, on its own, and the new tests noticed every one. No figure on the site was found to be wrong.

| Sum | Worked answer |
|---|---|
| Average market price | 100 MWh at £50 and 300 at £90 is £80, by volume |
| A day's cost per home: guide, Command Centre, My bill view, day pages | £9.9m over 600,000 MWh is £16.50/MWh, 13.2p for a home using 8 kWh |
| NESO's cost per MWh against the BSUoS rate | From the day the rate began; only days with demand; a day of fewer than 46 half-hours left out; VAT added |
| Battery revenue by owner group | A 60/40 battery splits both its money and its MW |
| Reserve and response hours | Response × 4; quick, slow and balancing reserve × ½ |
| A region's battery revenue | Per MW, made yearly |
| Wholesale estimate | A ramp counts at the average of its two ends |
| A battery sharing its site | Only Elexon's latest run of a half-hour counts |
| North and south | Interconnectors left out |
| Payments at many times the market price | Split by stake |
| Agile's evening peak | The six half-hours from 16:00 to 18:30 |
| Gas link averages | Weighted by half-hours |

Run them with `node --test --test-name-pattern="hand-worked" test/headless.test.mjs` (about 10 seconds).

## Checked on real data (not in the suite)

Run on 21 December 2026 against the real Elexon API (settlement day 20 December 2026), with a throwaway jsdom script
that is not in the repo:

- `finDay`: offers £7.507m, bids −£1.582m, net £5.925m, trades £0.467m, BM and trades £6.392m. Stations add up to
  the same offers and bids.
- Day cache (`loadLight`) against the full day: equal to the pound.
- Paid to turn down: unit basis £241k, station basis £241k.
- Payments received over the 7 days to 19 December: the old alert rule and `recvOf` gave £92.092m both ways, with no
  station different (215 stations).
- Settled totals: the daily job against a separate Python sum of the same files, 4,915 day and run totals, no differences;
  early figures against a separate sum of the indicative cashflows, no differences. `test/settled.test.mjs` covers repeated
  rows, runs made again, missing half-hours and clock changes.
- Wind subsidies: the daily job against a separate Python sum of the same files, contract payments (−£22,629,467 net) and
  turn-down (1,231,519 MWh, −£24,255,343) the same; payments equal generation × (strike − market price) to £13; contract
  generation 96% to 99% of metered output at eight farms. `test/cfd.test.mjs` covers joined phases, blanks and repeats.
- Compare wind farms: `test/windfarms.test.mjs` covers missing and doubled readings, the list of farms, when Renewables Obligation support ends and certificates per MWh; the headless
  `compare wind farms:` test works out load factor, share turned down, prices and support by hand for five made-up farms.
- Bill outlook: the headless `bill outlook:` tests check the base year against `data/pricecap.csv`, and wholesale, transmission, balancing, Sizewell C, constraints, the high case and every choice against sums worked by hand.
