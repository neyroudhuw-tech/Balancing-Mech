# End-to-end user journeys (WP-032)

Tested 22 December 2026; journey F added 26 December 2026. The five journeys in the master work package were walked through the site page by page, with the controls a user would use, first to find where a step had no way through, then as tests.

## How they are tested

| Layer | What it is | Where |
|---|---|---|
| Headless | One test per journey, driving clicks through the page in jsdom against the fake APIs | `test/headless.test.mjs`, tests named `journey A (WP-032)` to `journey E`, and `journey F` |
| Browser, live data | The same journeys in Chromium against the real Elexon, NESO, Carbon Intensity, Octopus and Open-Meteo APIs, with downloads read back and a screenshot at the end of each | `node scripts/regress-journeys.mjs <folder> [date]` (needs Playwright; `NODE_USE_ENV_PROXY=1` behind a proxy) |

Run on 22 December 2026 for settlement day 20 December: **35 of 35 steps passed** after the fixes below (33 of 35 on the first run: the two failures were the script's own check for report headings, which was stricter than the site's standard; see "What the first run found").

## What was missing, and what was added

Before this package each journey could be done only by leaving the page and finding the next one in the menu, and three steps had no way through at all.

| Journey | Step | Gap | Added |
|---|---|---|---|
| A | 5 to 7: owner to League tables | The asset profile named the owner but did not lead anywhere | "Compare … with other owner groups" in the profile's Owner section (`data-apown`, `ownCompare`): opens League tables ranked by owner group with that owner marked (`ORK.hl`, `#ownHl`, `#ownHlRow`), its rank in words, and shown even when it is outside the top rows. With nothing added up yet, the status line says to add up a period and the button has focus. |
| A | 8: export a report | The profile had no report | "Download the profile (HTML)" and "Save as PDF" (`assetReport`, through `repStd`: what it is, owner with how each stake was mapped, the loaded day and the days saved by month, constraints around it) |
| B | 6: compare relevant assets | Battery revenue had no way to keep to one region, so the batteries "there" had to be picked out of the whole fleet | A Region filter on the batteries table (`BR.reg`, `bmw_brreg`), set by the region links from Where to build, and "Compare the top 5 here" (`data-brcmptop`). A battery whose units carry no grid region is now placed in the region its site is in, as Where to build places stations (DATA_LOG, 22 Dec); totals do not change. |
| C | 2 to 4: risk to the Live grid | 48h forecasts listed each boundary's fullest half-hour but did not lead to the map | "Live grid" on each boundary row (`data-f48b`, `liveFocus`: opens the Live grid and centres it on the boundary once the map is drawn). Search's boundary results use the same. |
| C | 7: save an alert | Alerts could only be made from the Alerts page | `alStart(type, target)` and `data-alnew="type|target"`: a filled-in form on the Alerts page that the user checks and saves. Nothing is watched until they press Save, so only alerts the user set up run (WP-021). Offered from: the asset profile (station or battery), the League tables mark (owner), Where to build's region screen (region), Your area (planning in the council), 48h forecasts (NESO's warnings) and the market checks (high prices, the day's cost). |
| D | 5: create a dashboard | Compare days and the Dashboard builder were not connected | "Make a dashboard from these days" under Compare days (`bldFromCmp`, `BLD_CMP`): four ordinary tiles on the Compare days product (net by day, offers, bids and trades by day, the totals, the station paid most each day), named for the dates and numbered if the name is taken. |
| D | 6: export a PDF | Already there (WP-022) | – |
| E | all | Already there (WP-012) | "Set an alert on planning here" beside the committee brief |

## Each journey as it now runs

**A. Generator research.** Command Centre → the top cost driver's profile button → asset profile (units, technology, location, owner with confidence and source, the loaded day, the days saved by month, constraints around it) → Download the profile → Compare the owner with other owner groups → League tables, owner marked with its rank → Download report (the period report) or Save as PDF.

**B. Battery investment research.** Where to build → Screen a region (the region select) → turn-down and turn-up money and the boundaries → storage built, building and planned, batteries in the queue → "Add it up, by region" → Battery revenue filtered to the region → a quick period → Compare the top 5 here → back to Where to build (region remembered, what batteries there earned now in the screen) → Save to compare → Download the screening report or Save as PDF.

**C. Market monitoring.** 48h forecasts → the boundary forecasts and NESO's warnings → Live grid on a boundary → the boundary bar and the units turned up and down → What needs fixing → the market checks with why each can happen → Set an alert on high prices → Save the alert.

**D. Research reporting.** Compare days → From and To → the day table → Two periods side by side, any two periods (the first date against the second) → the difference, where the change came from, payments received by owner group → Make a dashboard from these days → Dashboard builder → Download report (HTML) or Save as PDF.

**E. Local intelligence.** Your area → a council or a full postcode → generation nearby, battery storage, planning, constraint history → How it compares (rank and median in its main grid region and in GB) → Save this area (never a postcode) → Set an alert on planning here.

**F. The worked example (battery developers).** Home, "Battery and site developers" → Worked example → Where to build, turn-down money and storage by region with North Scotland marked → Screen a region → Battery revenue, the batteries there → the connection queue, batteries dated 2031 to 2035 → Download the screening report → the Pro page: each step's figure, what it leaves open and what Pro would add. A bar at the foot of the page leads from step to step; every step has its own link (`ex=1` to `5`), Back works, and the visitor's own choices on those pages are put back at the end. No account, no recommendation and no figure for what a new battery would earn. Walked on live data at desktop and phone size on 26 December 2026: 18 of 18 checks passed.

## What the first live run found

- Every journey went through. 33 of 35 steps passed; the two "failures" were the period report and the screening report, which carry their method and caveats under their own headings ("Method and caveats"; "Calculation methodology" and "Known data gaps") rather than the standard shell's. The site's own check (`repAudit`) accepts those headings; the script's check was made to match it.
- League tables opened from a profile in a fresh browser shows the form with nothing added up. It now says what to do ("Add up a period to see where SSE ranks …") and puts focus on Add up.
- Real numbers from the run (20 December 2026): Seabank was the top cost driver; SSE ranked 1st of 15 owner groups by offer receipts over 18 to 20 December; five batteries in North Scotland had revenue over 15 to 21 December; NESO's forecast for B6 (SCOTEX) was at 177% of its limit at 23:30 on 22 December, with 31 of 33 half-hours at 95% or more.

## What wasn't tested

- A full postcode in Journey E on live data: postcodes.io is not reachable from the test machine, so the live run types a council (the headless journey uses a postcode against a fake postcodes.io, and the WP-012 tests cover the lookup).
- The desktop app's Save as PDF (Electron `printToPDF`) was not run on Windows. The live run prints the dashboard report to A4 with Chromium instead (121 KB, every page), which is the same engine.
- Journeys on a phone: the WP-031 page pass covers every page at phone size, but journeys A to E were run at desktop size only (F at both).
- Journeys with saved days already in the browser (a returning user): covered headlessly (Journey A seeds ten saved days), not live.
- Europe is in no journey.
