# ConstraintIQ: project status

Maintained after each work package of `CONSTRAINTIQ_MASTER_WORK_PACKAGE.md`.

Last updated: 2 January 2027, with A week of wind approved for the site.

**A week of wind (2 January 2027, approved by the owner):** a sixth film on Insights and a full-screen 3D page, `/wind-week`, show the
real wind over Britain from 22 to 28 October 2026, with the wind power turned down and the gas power turned up. The figures are fixed
and a test works each one out from the page's data. No existing calculation or address changed. Outstanding: not tried on a real phone.

**A ready-made site comparison (2 January 2027, waiting for the owner's yes on pictures):** Home's developer route, the Pro page,
Where to build, search and the plain pages open Keith, Selby and Didcot side by side (`?p=siting&compare=example`), on the latest
saved figures. Outstanding: not tried on a real phone or in the Windows app.

**Places side by side on Where to build (2 January 2027, PR 143, live):** saved places now
show what is within 20 km of each, where before 10 of 11 rows were regional and two places in one region looked the same. Three fit
on a screen, each figure carries its data status or says it is missing and why, and the comparison opens from a link and downloads
as a report. Room on the local network is its own part of an assessment, so "8 of 8 parts" no longer hides that it is missing.
`?p=gas` and `?p=forecast` open Gas link and 48h forecasts. Tests that failed on the 2nd of a month, or after the turn of the year,
were fixed. Outstanding: not tried on a real phone or in the Windows app.

**Visual dashboards (1 January 2027, merged, PR 142):** one new page with five boards of charts
and maps and almost no words: My bill, Batteries, Market, Wind and grid, and My area. Choosing a mark narrows the whole board, and
any picture opens large with its table and a link to the page behind it. Every figure comes from data the site already holds.
Checked in Chromium at desktop and phone size, light and dark. Outstanding: not tried on a real phone or in the Windows app.

**Settled totals job at the turn of the year (1 January 2027, merged, PR 140):** the daily job stopped because Elexon has no file for
2027 yet and answers as if access were refused. It now carries on with 2026 and says so. A file refused that should be there, or no
2027 file by February, still fails the step. Run against Elexon's files: first bill figures for 6 and 7 December came through.

**Every menu page readable by Google (PR 139, live 1 January 2027):** the 16 menu pages that were nearly empty to a search engine
(Your area, Gas link, Wasted wind, Case study, 48h forecasts, Insights and others) now have a full plain version at an address of
their own, such as `/your-area`, made each day from what the page itself says. Old links still open the same pages. Seven pages
that already had one gained names missing from some tables (regions and substations on Where to build). Live grid, Compare days,
Dashboard builder, Alerts and Europe are tools, so their versions are short. The daily job has run and all
23 pages were checked live. Outstanding: Google takes its own time to read the pages again; not tried on a real phone.

**Why are energy bills rising (PR 138, live 1 January 2027; in the left-hand menu, with a menu of its own, PR 141):** a page of its own for people who search that question, a card on Home
with what the grid adds to a bill for the electricity you use, plain-English boxes at the top of day and station pages, and a page
for each month. Balancing and your bill and Bill outlook now have full plain copies for Google, which reads only the first 2 MB of
a page. Station pages with fewer than 10 paid days are left out of search results. The suggestion that constraints caused the
January rise did not hold: 91% of it was wholesale energy. Outstanding: not tried
on a real phone. Two tests that assumed 2026 were fixed.

**Bill outlook (31 December 2026, approved and put live the same day):** a new page shows one home's electricity bill each year to
2031/32, cost by cost, with the Sizewell C levy and grid constraints. An illustration from published forecasts. NESO's final balancing
rates for 2027/28 (£33.07 and £28.75) replace its drafts across the site. OBR's levies were checked against its spreadsheet.

**The sitemap (31 December 2026):** `/sitemap.xml` now lists every menu page by its own address, 19 more than before (Wind
subsidies, Compare wind farms, Case study, Wasted wind, Gas link and others). A new page is listed once it has its title in `META`.
Outstanding: Google picks the new addresses up in its own time; Search Console has not been checked.

**The slogan (29 December 2026):** "See where Britain's grid runs out of room." is Home's headline and is on the picture shown
when a link to Home is shared, which was the latest day's card (that card stays on links to a day). The Google title is
unchanged. Outstanding: the UK trade mark register has not been searched, and X and WhatsApp may show the old picture for a while.

**Thought pieces (29 December 2026):** Insights has three pieces on the claim that cheap British power goes to France while
bill payers pay gas plants to run: the claim tested, the £50m days, and four ways to fix it, with a narrated film. Figures are
fixed at 1 October to 26 December 2026 and were worked out twice, in Node and in Python, with the same results. Outstanding:
the film has not been tried in Safari, on a real phone or in the Windows app.

**Planned output against the meter (28 December 2026):** every station's profile, and How we check figures for the largest
batteries and wind farms, compare plan plus NESO's instructions with metered output (Elexon B1610) over the latest seven
settled days. Checked against live data and a separate calculation for Seagreen, Coalburn and Beatrice. Outstanding: whether
Battery revenue's wholesale estimate should use meters, which would lower it.

**The old name (28 December 2026):** BM Winners is gone from the site, the desktop app, its installer, downloads and the
ownership history's notes. Hidden names that hold saved data stay (`bmw_` keys, visit datasets, the app's ID, an existing
settings folder), and old dashboard exports still import. Outstanding: the renamed desktop app has not been installed on a
Windows computer.

## Current position

| Work package | Status |
|---|---|
| WP-001 Repository and architecture discovery | Complete, approved 21 December 2026 |
| WP-002 Navigation restructuring | Complete |
| WP-003 Visual design system | Complete |
| WP-004 Command Centre | Complete, merged to main (PR 31) |
| WP-005 Live Grid | Complete, merged to main (PR 32) |
| WP-006 Daily Settlement | Complete, merged to main (PR 33) |
| WP-007 48-hour forecasts | Complete, merged to main (PR 34) |
| WP-008 What Needs Fixing | Complete, merged to main (PR 35) |
| WP-009 Where to Build | Complete, merged to main (PR 36) |
| WP-010 Battery Revenue | Complete, merged to main (PR 37) |
| WP-011 League Tables | Complete, merged to main (PR 38) |
| WP-012 Your Area | Complete, merged to main (PR 39) |
| WP-013 Europe | Complete, merged to main (PR 40) |
| WP-014 Insights expansion | Complete, merged to main (PR 41) |
| WP-015 Compare Days enhancements | Complete, merged to main (PR 42) |
| WP-016 Balancing and Your Bill | Complete, merged to main (PR 43) |
| WP-017 Dashboard Builder | Complete, merged to main (PR 44) |
| WP-018 Data Products and Specs | Complete, merged to main (PR 45) |
| WP-019 Universal Asset Profiles | Complete, merged to main (PR 46) |
| WP-020 Universal Search | Complete, merged to main (PR 47) |
| WP-021 Central Alerts | Complete, merged to main (PR 48) |
| WP-022 Consistent Exports and Reporting | Complete, merged to main (PR 49) |
| WP-023 Central Financial Data Dictionary | Complete, merged to main (PR 50) |
| WP-024 Data Quality and Provenance | Complete, merged to main (PR 51) |
| WP-025 Ownership Mapping Governance | Complete, merged to main (PR 52) |
| WP-026 Data Pipeline Reliability | Complete, merged to main (PR 53) |
| WP-027 Security Review | Complete, merged to main (PR 54) |
| WP-028 Legal and Licensing Review | Complete, merged to main (PR 55); legal review by a solicitor still needed |
| WP-029 Commercial Subscription Architecture | Proposal merged to main (PR 56); D1 decided 22 Dec (keep today's free features free); D2 to D6 open; nothing switched on |
| WP-030 Admin Improvements | Complete, merged to main (PR 57) |
| WP-031 Page-by-page Regression Testing | Complete, merged to main (PR 58) |
| WP-032 End-to-end User Journeys | Complete, merged to main (PR 59) |
| WP-033 Performance and Accessibility | Complete, merged to main (docs/PERFORMANCE_AND_ACCESSIBILITY.md) |

## Completed tasks

### The new look (28 December 2026)

- Every page opens like Home: deep green, a short headline, its main figures and, where the page holds the data, a picture drawn from it. Deep green menu, one-line header, one green for links, findings as cards.
- No page, control, figure or note was taken away. The day's extra controls are under Options, and the Command Centre's loading details under "About this data".
- Checked with live data at desktop, phone, tablet and wide sizes, light and dark. Not checked: a real phone, the Windows app.

### Free battery downloads (28 December 2026)

- Battery earnings (in total and day by day) and skip rates can be downloaded free for the last 30 days, from Battery
  revenue and the three battery data products. Dates further back stay locked, for Pro, and the page says so.
- The skip rates' monthly history since December 2024 stays on the chart; the free file has the months the dates fall in.
- The lock is in the page only, as before: it is a product choice, not access control.

### Room on the local network (27 December 2026)

- Where to build shows what the local network companies say each substation has room for, to export, to import and for a
  battery (which needs both): 1,650 substations in 4 of the 14 grid regions (North Scotland and Southern from SSEN
  Distribution, Northern and Yorkshire from Northern Powergrid). The region screen, the assessment and the site report
  carry the nearest substations.
- Batteries connected to local networks and with an accepted offer, for 9 regions, from the national capacity register.
- Every region is listed, and the missing ones say so and why.
- Outstanding: UK Power Networks, SP Energy Networks and SP Electricity North West (6 regions) publish under CC BY 4.0
  behind a login, so they need free accounts; National Grid (4 regions) needs a written answer on its licence.

### Home as a flight over Britain (28 December 2026)

- Home opens on a 3D flight between seven views: what the site is, power turned down in Scotland, turned up in England and Wales, the cost day by day, owner groups, battery earnings and the connection queue. All from this winter's saved figures; the loaded day's where there are none.
- The page is about half as long. Nothing was removed: the film, the daily brief, every page and the worked example are one line each until opened, and the flight's figures are also there as plain charts.
- Live 28 December 2026 (PRs 112 and 113). Then made one unbroken, automatic turn: nothing but the pause button stops it, and it also plays, as fading still views, on devices set to reduce motion.
- Not checked: a real phone, the Windows app.

### Battery skip rates (27 December 2026)

- Battery revenue shows how often NESO skipped batteries that were cheap enough to use, turning up and down, beside gas,
  by month since December 2024 and by battery, from NESO's skip rates (stage 5, post system action). New data product.
- Checked against NESO's files: 27 November to 26 December 2026, 93,378 of 184,195 MWh turning up (51%) and 64,742 of
  132,070 MWh turning down (49%); Thurrock 65% and 56%.
- Known limits: NESO's method ignores a battery's charge and the reserve it holds; 87 battery units (31,377 MWh skipped)
  are not in the battery list, so they count in the Great Britain figures only.
- Next: NESO's skips behind constraints, by boundary; then local grid headroom on Where to build.

### Local plans and NESO's 24-month forecast (27 December 2026)

- Where to build has two new parts: what NESO's first regional energy plan has on local networks in 231 areas, beside the projects in planning there, and NESO's own two-year forecast of constraint costs and weekly boundary limits.
- The site report, the region screen, three data products and the data catalogue carry them.
- Outstanding: NESO gives no regional split of its cost forecast; headroom at local substations is still not in the data; the plan is replaced when NESO publishes its full regional plans (due by the end of 2028).

### Small print (26 December 2026)

- Cut about 25 notes on how the page downloads, saves or avoids fetching data, how to zoom a map, and repeated descriptions. The welcome film's note is now "Figures to 24 December 2026, may be revised."
- Kept: licence credits, "indicative" labels, "cashflow is not profit", what the data can't show, and where keys, addresses and saved areas are kept.
- Tests: the full suite, with three tests updated for the new wording, and a new `small print:` test. Six pages checked in Chromium.

### Hornsea 1, 2 and 3 (23 December 2026)

- Names, owner groups split by stake (sources in `data/owners.csv`) and sites for all three wind farms. Hornsea 3's
  units have no fuel in Elexon's list, so `fuels` in `data/config.json` counts them as wind until Elexon gives one.
- Outstanding: the buyer of 1.95% of Hornsea 1 (sold by Greencoat UK Wind in 2025) is not named in the sources checked;
  Hornsea 3's position is approximate; saved daily pages keep their old owner and name until they are redone.

### Gas link page (23 December 2026)

- New page (`?p=gaslink`, Research) and data product: the power price beside the gas price since 2019, half-hours when power
  was too cheap to cover a gas plant's fuel, how far power moved for each £1 on gas by year, wholesale's share of a bill,
  and the stages of the government's plan with sources. No existing figure, page or link changed.
- New source: the System Average Price of gas from ONS, read by a step in the daily pages job (`scripts/gaslink-daily.mjs`).
- Outstanding: whether ONS answers GitHub's servers is only known once the job runs there; if not, new days wait for a gas
  price and the job says so. The plan and options tables are kept by hand. No carbon price is included.

### WP-001 (21 December 2026, audited at commit `a61d868`)

Deliverables in `docs/audit/`:

- `ARCHITECTURE_AUDIT.md`: hosts, structure, frontend, backend, data fetching, storage, jobs, auth, desktop, tests,
  deployment.
- `EXISTING_FEATURE_INVENTORY.md`: every page's features with their implementation location and tests, and the
  register of existing calculations.
- `ROUTE_INVENTORY.md`: all 22 `?p=` keys and aliases, 13 query parameters, Worker routes, desktop IPC channels, and
  the work package routes checked against them.
- `API_INVENTORY.md`: every live, build-time and published data source, with loaders, keys and terms.
- `DATA_FLOW_DIAGRAM.md`: Mermaid diagrams for the system, reference data, a day load, periods, daily jobs, Europe.
- `DEVELOPMENT_RISKS.md`: architecture, data integrity, security, licensing and delivery risks, and defects seen.

No application code, data or configuration was changed.

### WP-002 (21 December 2026)

- *(25 December 2026: on constraintiq.uk, League tables open on this winter and Battery revenue on the last 30 days, already added up by
  the daily job; on phones the dates fold behind a button.)*
- *(25 December 2026: on narrow screens the top bar is one row with the day behind a button; pages that never use the loaded day hide
  its controls at every width; the connection offers news is one line that opens.)*
- *(Replaced on 25 December 2026 by Home and four groups that open one at a time: Today, Opportunities, Explained, Tools and data. The
  "I'm here for" choice moved to Daily settlement and the specification download to Data products. No page or address changed.)*
- The menu is now Home, then **Overview** (Command Centre, Live grid), **Grid intelligence** (Daily settlement, 48h forecasts,
  What needs fixing), **Investment intelligence** (Where to build, Battery revenue, League tables), **Research** (Europe,
  Insights, Compare days), **My workspace** (Your area, Dashboard builder, Alerts), **Data and documentation** (Data products
  and specs, Balancing and your bill, the specification download, About) and **Administration** (Admin, only where Admin is
  available). Pro and Appearance stay in the footer.
- The heading of the group holding the current page is marked, as well as the page itself.
- "Alerts" in My workspace opens the existing desktop app and morning alert dialog (the header bell still does too).
- Not added, because they don't exist yet: Saved assets, Saved searches, Reports, a Methodology page. They go in when built
  (no placeholders). "Balancing and your bill", which the master plan didn't place, sits in Data and documentation.
- Fixed audit defect 1: `showPage` no longer redraws Your area on every page change.
- Every `?p=` key and alias still works; no page removed. Files: `app/index.html`, `test/headless.test.mjs`, `CLAUDE.md`.
- Tests: full suite 137/137 pass; the menu test now checks every group and its order, that no page is missing or listed
  twice, the group marker, the Alerts item, and old links (`battrev`, `products`, `thr`). Checked in Chromium at
  1440 × 900 (menu, keyboard Tab order, Enter on a link), the 64 px rail, and the phone drawer at 390 × 844 (it closes
  after choosing a page).

### WP-003 (21 December 2026)

- `docs/DESIGN_SYSTEM.md`: the tokens, the components already in use (page headings, KPI cards, tables, charts, filters,
  date selection, tabs, modals, tooltips, status, loading, error, empty and export controls), layout breakpoints and an
  accessibility checklist. It names what exists; nothing was redesigned and no chart was changed.
- Text colour tokens that meet WCAG AA in light and dark: `--link`, `--crit-ink`, `--ok`, plus `--muted`, `--good`,
  `--bad`, which the page used but never defined. Error text and link-style buttons used series colours that were below
  4.5:1 on white (`--crit` 4.4, `--offer` 4.1); they now use the AA tokens.
- The header: from 901 px the alert bell stays on the date controls' row instead of wrapping onto a row of its own.
- Errors: a failed load reads "X did not load: reason." with one full stop, and a browser network failure ("Failed to
  fetch") is named as a connection failure (`failWords`). The evidence page had run the error into the next sentence.
- The empty, visually hidden view heading on the Command Centre is no longer announced to screen readers.
- Tests: full suite 138/138 (new design-system test: every colour variable is defined, text tokens meet 4.5:1 on cards,
  canvas and mist in both themes, error wording). Checked in Chromium at 390, 1024, 1280, 1440 and 1920 px, light and
  dark. Files: `app/index.html`, `test/headless.test.mjs`, `docs/DESIGN_SYSTEM.md`, `CLAUDE.md`.

### WP-004 (21 December 2026)

- **Money terms in one place** (`FIN`): gross offer payments, gross bid payments, net Balancing Mechanism cashflow,
  NESO trades, Balancing Mechanism and trades, total balancing expenditure (NESO's own published daily cost), system
  cost (flagged, the stack basis), estimated revenue and actual revenue, each with its source. Listed on the Command
  Centre under "How these money figures are defined". No calculation changed.
- The first figure was "Total balancing spend", which was the Balancing Mechanism plus NESO trades, not NESO's total.
  It is now "Balancing Mechanism and trades", and NESO's own total for the day is shown beside it once NESO has
  published it ("not published yet" until then). The brief's first sentence starts "Balancing Mechanism and trades £…".
  The stack-based "share flagged as system actions" says it is on the stack basis.
- **Data status** (`#ccStatus`): the settlement date, indicative settlement, when Elexon created the data, whether
  every part loaded or which did not (context datasets, acceptance half-hours, physical notifications, boundary
  forecasts), the comparison window, and whether NESO's total is published. A failed load says so there, and that an
  earlier day is still on screen.
- **Today's Grid Intelligence** (`#ccToday`, `ccFinds`): up to six findings: change in spend against the day before
  and the seven-day average, the highest-cost half-hour, generator activity, battery participation, the regional
  pattern and forecast risk. Each has its figure, source, how it is worked out and a link to its section. Neutral
  wording. Battery participation gives the day only: a day-on-day change needs battery history the site doesn't keep.
- The work package's 13-part structure maps onto what is there: heading and explanation, date and status, the brief
  (three findings), the four figures and total expenditure at the top; cost by half-hour, generators and owners,
  batteries, regions, interconnectors, generation and demand, forecasts and warnings in the explorer tabs and the
  intelligence tabs, each with links to deeper pages.
- Tests: full suite 138/138 (the command centre test now checks the status strip, the findings with sources and links,
  the nine definitions with no duplicates, the relabelled figure, and the half-hour and forecast-risk findings on a
  modified day). Checked in Chromium at 1440 and 390 px: with no Elexon access here, only the failed-load state could
  be seen; the loaded state is covered by the headless tests. Files: `app/index.html`, `test/headless.test.mjs`,
  `CLAUDE.md`, `PROJECT_STATUS.md`.

### WP-005 (21 December 2026)

- **Boundary monitoring**: each boundary now gives NESO's forecast flow, its limit, how full it is, the headroom left
  (or how far over) and the direction, from the sign of NESO's figure (positive taken as southward, as the code already
  assumed; into the South East for LE1). A boundary without a NESO limit is left out: no limit is ever assumed.
- **System warnings**: NESO's warnings published in the 24 hours to the time shown, the latest three listed, margin and
  capacity notices marked. Timestamps added for frequency and the latest acceptance.
- **Playback** ("Play back this day" in the live bar): an earlier day, one settlement half-hour at a time, with a day
  picker, previous and next, a slider, Play and Pause, and Back to live. Each half-hour loads the acceptances in it, every
  unit's plan for it (compared at its midpoint), the last five-minute generation and interconnector reading, NESO's
  day-ahead boundary forecast for it and the warnings to its end. Half-hours are the finest step all of these share.
  The live refresh stops while playing back. Playback is always labelled "Playback, not live" (bar, map heading,
  coverage line, panel); frequency is not played back. Days with 46 or 50 periods are handled.
- **Station detail** (live and playback): station and key, BM units, owner group, lead party, technology, installed
  capacity only where held (batteries' export MW; otherwise "not held"), instructed against planned by unit, actual
  output stated as not available live, data status, and links to the station's winter page (where served) and to the
  station on the loaded settlement day. The universal asset profile (WP-019) will replace these links.
- Tests: the live test checks headroom, direction and warnings, and the panel; a new playback test checks the label,
  stepping, the slider, Play and Pause, Back to live, a future day refused, 46/50-period days and that no limit is
  assumed. Full suite: see Test results. In Chromium only the failed-load state could be seen (no Elexon or NESO access
  here). Files: `app/index.html`, `test/headless.test.mjs`, `CLAUDE.md`, `PROJECT_STATUS.md`.

### WP-006 (21 December 2026)

- **One half-hour in detail** (new section on Daily settlement, in the Cost tab): pick any settlement period (it opens
  on the dearest turn-up half-hour) and see, from data the day load already fetches: accepted offers and bids
  (MWh, stack value, the part NESO flagged as system actions), the gross offer and bid payments from the indicative
  cashflows for that half-hour, NESO trades, the market index and system buy price. The stack value and the cashflow
  are shown side by side and never added together; a note says why they differ.
- **Compare two half-hours**: a second period adds its column and the change.
- **Units table**: every unit accepted in the half-hour with station, owner group, lead party, side, MWh, price,
  × market (offers), stack value and cashflow (blank where there is none), searchable by unit, station, owner or lead
  party and filterable by side; top 150 shown, all in the CSV download.
- **Data status**: names a failed stack half-hour (new `M.stackFailSp`), failed context datasets and a missing market
  index or system price for the period.
- **Ways in**: "Investigate this half-hour" in every day chart's point detail, "The units in it" on the Command
  Centre's highest-cost finding, and links (`sp=`, `vs=`) that reopen the same comparison. Existing URLs unchanged.
- `compute()` now also keeps cashflows per unit per half-hour (`spOffCF`, `spBidCF`). No new requests.
- Tests: the compute test checks the per-half-hour cashflows and sums; a new test checks the section with a failed
  stack half-hour, the comparison, the link, the searches, the side filter, the CSV and the chart's way in. Real data
  not checked here (no Elexon access). Files: `app/index.html`, `test/headless.test.mjs`, `CLAUDE.md`, `PROJECT_STATUS.md`.

### WP-007 (21 December 2026)

- **The next 48 hours** (top of `?p=forecasts`): national demand (NESO), wind (Elexon, metered), solar (Elexon day-ahead),
  de-rated margin (NESO, shortest lead time), each with range, the half-hour to watch, where the forecast stops and when it
  was published; NESO's boundary forecasts (fullest half-hour, half-hours at 95% or more; limits never assumed) and system
  warnings from the last 24 hours; a chart of the forecasts. Interconnector flows: stated as not forecast in the sources
  used. No confidence ranges, because none of these forecasts is published with one.
- **Forecast accuracy**: mean absolute error, % error and bias, by lead time (wind from the publish times in the data;
  NESO's 09:30 and noon demand runs) and by technology (demand, metered wind, wind onshore, offshore and solar, each against
  an actual on the same basis), plus forecast against actual for the last week (actual solid, forecast dashed) and a
  per-day table. Only complete days and half-hours with both values are scored; a day with no actual says so.
- Wind onshore and offshore are now kept from the solar answers already fetched (no new requests for that); the 48-hour
  block and the wind accuracy fetch about 45 small requests when the page opens.
- Tests: new forecasts test (window, margin horizon, boundaries, wording, every error figure, the missing-actual case).
  Real data not checked here. Files: `app/index.html`, `test/headless.test.mjs`, `CLAUDE.md`, `PROJECT_STATUS.md`.

### WP-008 (21 December 2026)

- **Market checks** on `?p=evidence`, a card after the Gate 2 briefing: records flagged on the loaded day, each with check,
  date, settlement period, asset, owner, observed figure, what it was compared with, threshold, data confidence (with the
  reason), why it can happen, source and a link to the analysis (the half-hour in detail, the station table, batteries,
  turn-downs or Where to build).
- Checks kept: paid with no plan to run (zero final PN; now with the half-hours), high accepted price against the market
  index (the existing × market threshold). Added: concentration of offer money in one owner group (with HHI), unusual
  change in a station's activity and in battery activity (against the median of the 7 days before), wind forecast misses
  in the day's costliest half-hours, repeated turn-down in Scotland and stations repeatedly paid to turn down (8 days).
  Each comparing check says how many earlier days it had; fewer than 7 lowers its confidence.
- Thresholds can be changed and are kept in the browser; reset restores the defaults. The checks are a pure function of
  the data and thresholds, sorted the same way each time; the flags download as CSV. Wording never implies misconduct.
- Not built: checks that need data the app doesn't load (submitted bid-offer prices, final settlement runs).
- Tests: new market-checks test (every check, fields, thresholds, repeatability, confidence, filter, CSV); the evidence test
  counts the new card. Files: `app/index.html`, `test/headless.test.mjs`, `CLAUDE.md`, `PROJECT_STATUS.md`.

### WP-009 (21 December 2026)

- **Site assessment** on `?p=siting`, built into "Screen a region" (the region screen is kept as it was): choose a region,
  or type a place (a full postcode, looked up on postcodes.io; a station code; a REPD id; or latitude, longitude), and the
  page assesses it in ten numbered parts: constraint money (the region, and within 20 km of a place), the nearest main
  boundaries with the loaded day's forecast tightness, battery capacity (REPD and BM-registered), generation (REPD
  operating and BM stations by fuel), the connection queue by technology and date for the transmission area, planning
  applications (REPD consented and in planning), network developments (not in the data: said so, with references),
  battery revenue (when added up), data completeness and data confidence (per part, with the reason).
- **No combined score**: "How it compares, factor by factor" ranks each factor on its own against the 14 regions and says
  why no weighting is applied. Nothing is presented as a forecast of returns.
- **Compare**: "Save to compare" keeps an assessment's figures and basis in the browser (up to 6); a side-by-side table
  warns when the bases differ, and downloads as CSV.
- **Investment screening report** (HTML, inline styles, no scripts): location, geographic coverage, existing assets,
  constraint history, regional market information, development pipeline, factors, known data gaps, supporting
  references, calculation methodology and data editions.
- The same data gives the same assessment (a test checks it). Not done: network reinforcement data and local substation
  headroom (not in any source the app loads); a map pin for the place.
- Tests: new site-assessment test (ten parts, each place type, postcode privacy, compare, CSV, report sections).
  Files: `app/index.html`, `test/headless.test.mjs`, `CLAUDE.md`, `PROJECT_STATUS.md`.

### WP-010 (21 December 2026)

- **Revenue breakdown** on `?p=batteries` (the page `battrev`; `?p=battrev` still opens it): every stream on its own line (Balancing Mechanism offers and bids, Dynamic Containment, Dynamic
  Moderation, Dynamic Regulation, quick, slow and balancing reserve, wholesale), each marked measured or estimate, in £ and
  per MW a year. Response is split by the product NESO names on each result; if NESO refuses that column, the old query
  runs and response stays one line (tested).
- **Capacity**: export MW and import MW per battery; duration (MWh) is not in any source loaded, and the page says so.
- **Coverage**: each battery is Complete or Partial with what is missing (Balancing Mechanism days at shared stations,
  NESO's results, the wholesale estimate, no PN found); missing streams show as "missing, not zero" and the total leaves
  them out. A battery whose first active day is a week or more into the period is flagged (per MW a year understates it).
- **Comparisons**: batteries side by side (up to 5; flagged when coverage differs or one started late), by owner group,
  route to market and region (with how many are partial), by stream, over the chosen period.
- **Trends**: by day, week or month, per MW a year by stream (Balancing Mechanism, response, reserve, wholesale), with
  partial weeks and months marked and the change in composition between the first and last whole period.
- Retained: the three streams, the methodology, the mixed-station rule (no double counting), units outside the list kept
  apart. Data products gain the split, import MW and coverage columns.
- Not checked against real NESO results here (network); the product column name is from NESO's data dictionary.
- Tests: the battery revenue test extended (split, coverage, trends, compare, product columns); the failure test checks
  missing streams; a new test for NESO refusing the product column. Files: `app/index.html`, `test/headless.test.mjs`,
  `CLAUDE.md`, `PROJECT_STATUS.md`.

### WP-011 (21 December 2026)

- **Rankings** on `?p=owners` under the owner table, each with its metric defined on the page and in the CSV: highest
  offer receipts, highest bid receipts (what NESO paid to turn down), largest net BM cashflow, highest payments per MW
  (registered generation capacity from Elexon's unit list, now kept with the unit list; stations under 10 MW left out
  and counted), highest balancing activity (gross £, since the period cache keeps no volumes) and biggest year-on-year
  changes (needs the year earlier). By owner group (split by stake) or by station (whole).
- **Ownership confidence**: Verified, High confidence, Inferred, Unmapped, defined on the page; per stake in the
  drill-down (with the source link) and the CSVs, and as the share of each owner group's money in the rankings.
- **Effective dates**: `data/owners.csv` gains `effective_from` and `effective_to`; the sync script checks dated stakes add
  up on every date. No dates were added (none verified here), so every stake reads "dates not recorded" and the page says
  that sales are not reflected until dated. Days use their own date, periods their last day, the year earlier its own
  last day, and a change inside a period is named. Historical ownership is never silently replaced once dated.
- **Joint ventures** documented on the page: stakes multiply each station's figures, so owner groups add up to the
  stations (tested).
- Retained: owner aggregation, JV split, drill-down, CSVs (new columns added at the end), year-earlier comparison, map.
- Tests: new league-tables test (each ranking, confidence, dated stakes, CSV headers, drill-down) and a sync-script test
  for dated stakes. Files: `app/index.html`, `data/owners.csv`, `scripts/sync-owners.mjs`, `scripts/admin-write.mjs`,
  `test/headless.test.mjs`, `CLAUDE.md`, `PROJECT_STATUS.md`.

### WP-012 (21 December 2026)

- **Local profile** on `?p=area` for a council: the local authority and its grid region(s) with each one's share of the
  council's MW (from NESO's licence-area shapes, so it works before a day loads); how it compares with the other
  councils whose projects sit mostly in the same region and with every council in REPD (rank and median for capacity
  built, pipeline, batteries built and planned, project count); generation nearby (BM units with a known site in the
  council or within 10 km of its projects, with fuel and registered MW); battery storage (REPD operating or being built
  plus BM-registered batteries nearby); planning (everything consented or in planning, decided by whom); constraint
  history by month from the days saved in this browser (stations within reach and the region(s); nothing fetched).
- **Saved areas** (up to 10, kept in this browser as `bmw_arsave`): save a council, reopen it, see what changed in REPD
  since it was last seen (new projects, status moves, projects gone), mark as seen, compare saved areas side by side
  with a CSV and an HTML report. The menu's dot on Your area marks a saved area that changed. With no accounts,
  "updates" are shown on return; nothing is emailed.
- **Privacy**: Your area keeps only the council, never a postcode (tested). The site assessment (WP-009) used to keep a
  typed postcode; it now keeps and shows only the postcode sector, with the point rounded to two decimals (about 1 km),
  in `bmw_scrp`, the saved comparisons and the report. The extra geographic processing (point in council and region
  shapes, 10 km distances) runs in the page and is listed on the About page.
- Coverage limits on the page: BM units only for generation nearby, the history only covers days saved here, REPD has
  no application references or dates.
- Retained: the council map, search, postcode lookup, technology table, projects table, committee brief (now with the
  profile), product `area`, `?area=` links.
- Tests: new your-area test (profile, comparison, history from seeded days, save, changes, compare, reports); the
  postcode tests check nothing is kept. Files: `app/index.html`, `test/headless.test.mjs`, `CLAUDE.md`,
  `PROJECT_STATUS.md`.

### WP-013 (21 December 2026)

- **Onboarding**: three steps at the top of the Europe page (a way to reach ENTSO-E, your token, checked against
  ENTSO-E), each marked done or not. The browser copy can keep the token for the session only.
- **Error messages** in plain words (no token, token refused, rate limit, ENTSO-E's own problem, timeout), with the
  reason in the status line.
- **What was published**: per zone and part (prices, generation, demand, and flows once a zone is opened): published,
  not published (known gaps at the source, with why), none for this day, or did not load. Never shown as zero.
- **Compare countries**: up to five zones side by side (prices, range, hours below zero, generation, wind and solar and
  fossil shares, largest source, demand and peak, implied imports, measured flows), prices and wind and solar share by
  hour, price spreads between the zones and across Europe hour by hour, and an earlier market day (summaries of loaded
  days kept in the browser; another day can be loaded for the compared zones only).
- **Security**: `docs/europe-keys.md` reviews how tokens and keys are stored and sent, and the options (session-only
  storage, done; a site-held token, not recommended under ENTSO-E's terms; an open-data cache; accounts). About page
  updated.
- Not checked against the real ENTSO-E API here (network). Retained: every existing Europe panel, products, locked
  downloads, `?zone=` links.
- Tests: new Europe comparison test; the refused-token and browser-copy tests extended. Files: `app/index.html`,
  `test/headless.test.mjs`, `docs/europe-keys.md`, `CLAUDE.md`, `PROJECT_STATUS.md`.

### WP-014 (21 December 2026)

- **Categories**: the Insights page groups its pieces under the seven categories in the work package: daily market
  findings, weekly constraint reports, monthly market analysis, battery performance, owner activity, regional
  opportunities and forecast performance.
- **Standard format** for every piece, on the page, in the HTML report and in the copied text: headline, summary, key
  figures, why it matters, supporting evidence, relevant charts (numbered, plus links to the interactive ones),
  data sources (with links), methodology, what the data can't show, related pages and "Reproduce it" (what the piece was
  built from, when, and a link). A new "Download the numbers (CSV)" gives every figure behind a piece.
- **New pieces**: constraints this week (the last 7 complete days against the 7 before, from saved days where
  possible), the last full month of NESO's balancing costs (against the month before and a year earlier, with NESO's
  constraint breakdown), what batteries earned (from Battery revenue), owner group rankings (from League tables, with how
  sure the ownership is) and where storage could help by region (from Where to build). The demand forecast piece adds
  Elexon's wind forecast accuracy when it has been loaded.
- Nothing is invented: every figure comes from data the page already loads; a piece without its data says what it
  needs and offers the step. Not checked against the real APIs here (network). Retained: the four earlier pieces, their
  reports and text, `?ins=` links.
- Tests: new insights expansion test; the earlier insights test unchanged. Files: `app/index.html`,
  `test/headless.test.mjs`, `CLAUDE.md`, `PROJECT_STATUS.md`.

### WP-015 (21 December 2026)

- **Two periods side by side** under Compare days: year on year, winter against summer (the latest whole winter month
  against the latest whole summer month), before and after an event (date, days each side, a note), or any two periods.
- **Consistent definitions**: every measure is a day's average over the days with data on each side, using the money
  terms defined in WP-004, so periods of different lengths compare. NESO's published cost is compared only where both
  sides have published days.
- **Missing data handled explicitly**: the days left out on each side are listed with the reason; trades that did not
  load are left out of the trades average only; nothing missing is counted as zero; a percentage is left blank where it
  would mislead.
- **Added**: difference and % change per measure, a difference chart by day and difference bars, where the change came
  from (offers, bids and trades add up to it), payments received by owner group and by station, and a CSV.
- Retained: the day-by-day table, quick ranges, its CSV and data product, top station and lead party per day.
  Not checked against the real APIs here (network).
- Tests: new two-periods test. Files: `app/index.html`, `test/headless.test.mjs`, `CLAUDE.md`, `PROJECT_STATUS.md`.

### WP-016 (21 December 2026)

- **Wholesale, balancing and network charges separated**: a new section splits the price cap's electricity bill at
  Ofgem's typical use into wholesale, balancing (BSUoS, estimated as typical kWh × NESO's rate and taken out of the
  network allowance that includes it), the rest of networks, government schemes, supplier costs, adjustments and VAT,
  for any cap period and payment method, plus the visitor's own year.
- **BSUoS explained**: what it pays for, who pays, how the rate is set, how it reaches a bill and what it is not.
- **Dates shown**: every BSUoS rate with the dates it applies, NESO's status (final or draft) and its source; the cap
  period on every cap figure; "Figures checked on 21 December 2026".
- **VAT corrected**: domestic electricity has been zero-rated since 1 October 2026 (HMRC; to 31 March 2027 in law,
  extended to 30 June 2027 in the Budget of 28 October 2026). The calculator, the balancing costs section, the lens and
  the costs product added 5% throughout; they now use the rate in force (`ELEC_VAT`). The default use is now Ofgem's
  typical figure in the cap in force (2,500 kWh, was 2,700).
- **Monthly and annual illustrations**: the next 12 months (BSUoS rate, VAT and cap in force each month; caps not yet
  published are shown as not published) and a year at each of the last eight caps.
- **Assumptions listed** beside the calculator; "Technical detail" links to the costs, tariffs and definitions sections,
  the evidence page and the `costs`, `pricecap` and `tariffs` data products.
- Retained: the short version, every explanation, the calculator, the day share, common questions and the glossary.
- Tests: new WP-016 test; guide, costs and tariffs tests updated for 0% VAT and 2,500 kWh.

### WP-017 (21 December 2026)

- **Five role templates**: battery developer, energy trader, renewable developer, generator owner, market analyst,
  beside the three starter dashboards. Checked against live data on 21 December 2026: 20 of the 24 tiles drew real rows
  straight away; the other 4 (projects by council, owner groups over a period, compared days, demand forecast misses)
  say what they need until that data is added up on its own page.
- **Added**: duplicate, export one dashboard, a share link (the layout only: no data, notes or keys; the person opening it
  adds it to their own dashboards), a dashboard-level date (loads that day when the dashboard opens, or follows the
  loaded day), "About this data" under every tile (source, coverage, grain, each column used), a report download
  (HTML, charts and numbers, no scripts) and a scheduled report.
- **Not possible without a backend**: sharing limited to authorised people (there are no accounts, so a link is open to
  whoever has it) and emailed reports. A scheduled report is prepared when the dashboard is next opened and due, and the
  menu marks it. Both would need the backend and accounts decision.
- Retained: save, rename, delete, import, export all, tiles, editor, AI help. Dashboards stay in `bmw_dash` and survive
  a restart (tested by reopening the page with the same storage).
- Tests: new WP-017 test; the starter test now covers all eight templates.

### WP-018 (21 December 2026)

- **Data catalogue** on the Data products page (`?p=data`), as tabs beside the products (`cat=` in links): Datasets,
  Data dictionary, Calculations, API and examples, Version history, Data freshness. The products tab is unchanged.
- **Datasets** (37): every source with name, provider, source address, update frequency, historical coverage (what the
  site uses), format, licence (with its link), transformation in the page, known limitations, last successful update
  and the products and calculations that use it; the register downloads as CSV. Grouped as live GB sources, reference
  data built into the page, ConstraintIQ's own daily records, and Europe.
- **Provenance**: every data product names its datasets (with when each last loaded) and calculations on its page and
  in its schema JSON (`provenance`); every link opens the dataset or calculation in the catalogue.
- **Data dictionary**: every column of every product (642), searchable, as CSV.
- **Calculations** (30): the `FIN` money terms plus × market, station key, stake split, region, paid with no plan to run,
  paid to turn down, a home's share, BSUoS on a bill, VAT, battery payments per MW and their streams, turn-down per MW
  of storage, the co-location score, boundary at its limit, forecast error, demand model v5, two periods, HHI and owner
  payments per MW; each with its inputs, where it shows and its products.
- **API and examples**: the site's own addresses (`/data/index.json` with every field, day, station, league, RSS,
  sitemap, preview cards, link parameters), the requests the page makes for the loaded day (Elexon, NESO SQL), Python
  examples, and an example CSV from any product (real rows once it has data, else the header only).
- **Version history**: dated changes to the data and methods, the demand model's versions, and the editions built in.
- **Freshness monitoring**: each request the page makes records when its dataset last loaded or failed (`dsMark`,
  kept in `bmw_dsok`, so it is per browser); each dataset shows loaded, failed, behind (older than ConstraintIQ's own
  threshold, not a source promise) or not loaded yet. "Check now" asks Elexon for today's system prices, loads NESO's
  costs, and reads the saved days and the forecast record (it reports days missing NESO's figure).
- Live check (21 December 2026): 23 datasets loaded from a day load plus Check now, no failures; Elexon's system prices
  ran to period 33 of 21 December; NESO's costs latest 15 December; the rest are loaded by pages not opened
  (Europe, Battery revenue, Forecasts) or by the Worker (saved days, constraintiq.uk only).
- Not done: a server-side monitor (there is no backend; freshness is what a browser has seen) and an API of the site's
  own beyond the static addresses.
- Tests: new WP-018 test and a link test.

### WP-019 (21 December 2026)

- **Asset profile**: one panel for any station (by station key), opened over the page it was opened from, so the
  investigation underneath (page, view, tab, map, filters, period) is untouched; close or Escape returns focus to the
  button that opened it. The address carries `asset=<key>`, so a link opens the same profile.
- Sections: **What it is** (name, technology, lead party, capacity from Elexon's unit list and, for batteries, export
  and import MW, location with site or approximate basis, council and grid region, BM units table); **Owner** (every
  stake with ownership confidence, effective dates or "dates not recorded", and the source link); **Activity** (the
  loaded day's gross offer and bid payments and net cashflow, accepted offers, paid with no plan to run, then the days
  saved in this browser by month); **Revenue** (batteries: Battery revenue's period by stream with coverage, or a link
  to add one up; other plant: payments received are not revenue); **Constraints around it** (its region's turn-down and
  turn-up on the loaded day and the station's share, the three nearest boundaries with their forecast half-hours at
  95% of the limit or more, and its market checks), described as what lines up, never a cause; **Data sources** (each
  opens the WP-018 catalogue). Copy link, Show on the day map, and the station's winter page on constraintiq.uk.
- Entry points ("Profile" buttons): Command Centre top cost drivers, the station table (Daily settlement), the day
  map's station panel, the Live grid's station panel, League tables' rankings at station level, Battery revenue's
  table, and Where to build's station tables and wind farms.
- Fetches nothing of its own except Elexon's unit list if it is not loaded yet; history comes from the day cache.
- Live check (21 December 2026, day 20 December): seven stations (five gas, two batteries) opened with units, lead
  party, capacity, site, region, owners, the day's figures, boundaries and market checks; no script errors. West Burton B
  now reads "Gas (CCGT) and battery storage" (it shares a station key).
- Not done: revenue for non-battery plant (no source beyond settlement cashflows), ownership effective dates (none
  recorded, WP-025), an asset search box (WP-020).
- Tests: two new WP-019 tests (every entry point, link, focus, sections; battery revenue in the profile).

### WP-020 (21 December 2026)

- **Search box** in the header on every page (`/` or Ctrl+K from anywhere). Suggestions as you type, grouped under
  clear headings (Generators, Batteries, BM units, Owner groups, Lead parties, Grid regions, Local authorities, Grid
  boundaries, Insights, Reports, Data products, Pages, Saved), at most 5 per heading and 40 in all.
- **What it finds and opens**: a generator, battery or BM unit opens its asset profile (WP-019); an owner group or lead
  party opens "Who got paid to turn up" filtered to it; a region opens Where to build's screen on that region; a council
  opens Your area; a boundary opens the Live grid centred on it; an Insight opens that piece; a report goes to the page
  and button that makes it; a data product opens; a page opens; a full postcode opens its council (sent to
  postcodes.io only when chosen). Supplier, demand and aggregator units with no fuel are found as BM units, not as
  generators.
- **Relevance**: exact code or name first, then names starting with the query, codes starting with it, every word
  starting a word of the name, then anywhere in the name or description; ties go to the shorter name.
- **No duplicates**: each entity is held once (watchlist stations and saved councils are marked in their own entry).
- **Keyboard and screen readers**: ARIA combobox and listbox, up and down (wrapping), Enter, Escape (closes, then
  clears); the result count is announced.
- **Empty and no-result states**: an empty box shows what can be searched, recent choices (kept in this browser,
  `bmw_qrecent`) and saved items (watchlist, saved areas, dashboards with tiles, saved assessments); no results says
  what to try and that substations are not in the data held.
- Fetches nothing while typing; the index is built from what the page holds and rebuilt when that changes.
- Live check (21 December 2026): 4,414 entities (337 generators, 113 batteries, 3,106 BM units, 401 lead parties,
  29 owner groups, 329 councils), built in about 50 ms, each search under 10 ms; "Drax", "DRAXX-1", "Seagreen",
  "North Scotland", "Moray" and "B6" each put the expected entity first.
- Not done: substations (no substation data is held: the TEC register is held added up by area, and the distribution
  operators' registers are not loaded) and searching inside report text.
- Tests: new WP-020 test.

### WP-021 (21 December 2026)

- **Alerts page** (`?p=alerts`, My workspace; the header bell opens it in a browser). Create, edit, switch off and
  on, and delete (asks once more) alert rules; thresholds for each; a monitoring period of the day or the 7 days to it.
- **Alert types**: high balancing expenditure (offers + bids + NESO trades a day), expensive accepted offers (× market
  and £, from the full day), a selected station, owner payment changes (payments received split by stake, against the
  period before), battery revenue changes (Balancing Mechanism net, one battery or all, against the period before),
  regional constraint activity (turn-down paid in a region), forecast warnings (NESO's system warnings in the last
  24 hours) and new planning applications (REPD projects new to a council, or whose status moved, since the rule was
  set up or last alerted).
- **Evidence**: each alert carries the figures behind it, the stations or days, the thresholds, the period, notes
  (days that did not load, "not NESO's total", cashflow not profit, the BM does not label constraints) and a link to
  the page that shows it. Money labels use `FIN`.
- **No duplicates**: each finding has a signature; a check that finds it again records "already alerted" on the rule
  and adds nothing.
- **History**: newest first, up to 200, unread marked (and a dot on the menu), Mark as read, CSV.
- **When checks run**: Check now; on opening the page (once a day, on by default); on opening the site (once a day,
  if chosen); each morning in the desktop app after the morning alert's time, with a Windows notification if the rule
  asks.
- **Email delivery**: an address the user saves only after ticking that it is their own; an alert set to email gets an
  "Email it" button that opens a draft with the evidence. The site sends nothing itself: automatic email needs the
  backend and accounts decision. Rules can't arrive by link or import, so only alerts the user set up run.
- Live check (21 December 2026, day 20 December): eight rules, one of each type, checked in 8 s; cost (£11.4m a day
  over 7 days), Seabank (£2.19m), batteries, North Scotland turn-down (£231k) and a simulated new REPD project fired;
  owner (SSE down 5%) and price (none at 5×) stayed below their thresholds; no NESO warning in the last 24 hours.
- Not done: email or push sent by the site (needs a server), alerts on Europe data.
- Tests: new WP-021 test; the menu test now expects Alerts as a page.

### WP-022 (21 December 2026)

- **One report shell** (`repStd`): every report (Insights, the home brief, Where to build's brief, the site screening
  report, Your area's committee brief, saved areas compared, the period report, dashboard reports) now opens with the
  ConstraintIQ header and a facts box: report, dates, what is shown (filters), when it was generated (London time and
  ISO) and a link back to the view; and ends with data sources (from the catalogue's `DATASETS`, with licences),
  methodology and data limitations where the report did not already carry them. `REP_PARTS` lists the ten parts the
  work package asks for; `repAudit` checks a report for them. Added where missing: key findings and a bar chart for
  saved areas compared, key figures for dashboard reports (each tile's largest value and any AI commentary), a
  "Key findings" heading on the period report, and the map on the site screening report.
- **PDF**: every report button has a "Save as PDF" twin (`data-fmt="pdf"`, `repOut`, `reportPdf`). In the desktop app
  the main process lays the report out in a hidden window with JavaScript off, prints it to A4 (`printToPDF`) and asks
  where to save it (`bmw:pdf`, `window.bmw.pdf`). In a browser the report is printed from a hidden frame and the print
  window's "Save as PDF" makes the file (no PDF library: the page has no build step). Reports carry A4 print rules
  (`@page`, no breaks inside tables, charts or figures, colours kept).
- **CSV**: every CSV ends with `#` lines before `STAMP`: export, dates, filters, generated, and the link to the view
  (`csvMeta`). The station table's CSV now follows its search and "paid with no plan to run" filter and order;
  market checks follow the type shown; the data dictionary follows its search. Other formats (JSON, notebooks, PNG)
  are unchanged.
- Live check (21 December 2026, day 20 December): the day insight, Where to build brief, North Scotland screening
  report, a committee brief and saved areas compared all carried every part with no blanks; printed to A4 in
  Chromium as 3 to 7 pages.
- Not done: PDF made inside a browser without the print window (would need a PDF library), and the specification
  download (documentation rather than a report) keeps its own layout.
- Tests: new WP-022 test; the period, saved areas and dashboard report tests check every standard part.

### WP-023 (21 December 2026)

- **Dictionary** (`FINANCIAL_DATA_DICTIONARY.md`): one definition, unit, basis and function for each of the eleven
  measures (gross offer and bid payments, net BM cashflow, total balancing expenditure, constraint expenditure,
  generator receipts, battery revenue, estimated wholesale revenue, revenue per MW, accepted volume, accepted
  price), plus paid to turn down, NESO trades and BM and trades, and the differences kept on purpose.
- **Register** (`CALCULATION_REGISTER.md`): every function that calculates each measure, before and after.
- **One implementation each** (beside `FIN`): `finDay` (the day's money terms, called by seven places that each
  wrote the sum out), `upOf`/`downOf`/`downUnits` (paid to turn up and down), `recvOf` (payments received),
  `accPrice` (stack value ÷ volume) and `perMWyr` (per MW a year). Values unchanged.
- **Standardised without silent change**: owner alerts counted offers above zero day by day, while League tables
  and Two periods counted the span's offers; alerts now follow the same rule, logged in `DATA_LOG`. On real data
  (7 days to 19 December, 215 stations) both rules gave £92.1m. Kept on purpose and documented: paid to turn down
  is per unit on a loaded day and per station and day over a period (the day cache holds station totals; £241k both
  ways on 20 December); the map's profile sizes by the size of bids, not by what NESO paid.
- New `CALCS` entries: payments received, constraint expenditure, accepted volume, accepted price. Two periods'
  "revenue comparison" wording now says payments.
- **Tests** (`CALCULATION_TESTS.md`): a new WP-023 test pins each measure with worked examples and checks the
  loaded day adds up the same way on every page; the file lists the earlier tests that pin them too.

### WP-024 (21 December 2026)

- **Six labels** (`DQ`, `dqTag`): ACTUAL, INDICATIVE, ESTIMATED, FORECAST, INFERRED, UNVERIFIED, each with one
  meaning, drawn the same way everywhere (text colours from the design system; dashed for INFERRED and UNVERIFIED).
- **Every dataset labelled** (`DS_ST`: the labels its records can carry, each with why, taken from the dataset's own
  frequency and limitations); **every data product** inherits its datasets' labels plus its own (`PROD_DQ`: battery
  revenue's wholesale estimate, the demand model, regions taken from the nearest station). Shown on the product page,
  in the schema JSON (`provenance.status`), in every product CSV (`# Data status`), on each dataset, in the register
  CSV (`data_status_labels`), and in every report's facts box (`data-rep="status"`, from its datasets).
- **Record metadata** (`dqRec`, `dqHtml`): source, source timestamp, fetched (ingestion) time, status, confidence,
  transformation, known limitations, for the loaded day (`dayRec`: Elexon's latest `createdDateTime`; `M.got`), NESO's
  balancing costs (`costRec`: NESO gives no publish time, so none is claimed) and the next 48 hours (the latest
  publish time). The Command Centre's status line now says INDICATIVE, when the day was fetched and, once NESO
  publishes the day, ACTUAL beside its total.
- **On the figures**: owner map rows by lead party read UNVERIFIED and owners taken from a lead party's name
  INFERRED (station table, owner detail, asset profile); approximate sites UNVERIFIED; battery revenue's streams
  INDICATIVE (BM cashflows), ACTUAL (NESO's auction results) and ESTIMATED (wholesale); forecast cards FORECAST.
- **Confidence not assigned arbitrarily**: shown only where the data already carries a scheme (ownership, location
  basis, battery links, market checks, site assessment parts); every other record says it has none.
- Live check (21 December 2026, day 20 December): source time 21:14 (Elexon), fetched 21:41; of 119 stations paid to
  turn up, 13 UNVERIFIED and 2 INFERRED owners; NESO's costs ACTUAL with no source time claimed; no errors.
- Not done: labels on every individual chart point (a chart carries its product's labels), and a server-side
  ingestion log (there is no server; fetch times are per browser).

### WP-025 (21 December 2026)

- **Change history** (`data/owners-changes.csv`, `scripts/owner-log.mjs`, `npm run owners:log`): every row of the owner
  map as added, changed or removed, with date, who and why, rebuilt from git from its first publication (27 November
  2026, 86 rows). It must replay to `owners.csv` exactly (`checkLog`; the sync script warns and the test fails
  otherwise). `--at DATE` rebuilds the map as recorded on any date, so an earlier owner analysis can be reproduced;
  every owner CSV records the edition it used.
- **Traceable assignments** (`ownTrace`): each stake's source (now per row, `OWNER_REF`), or the lead-party rule that
  inferred it, or that nothing matched. In the drill-down, the asset profile, and a `method` column in the owner
  CSVs; "Download the owner map with sources" gives every row.
- **Unmapped asset reporting** (League tables, `#ownGov`): stations paid in the period with no owner group, their
  share of the money, a CSV and "Suggest an owner"; plus how many are inferred.
- **Correction workflow**: "Suggest an owner" and the asset profile's "Suggest a correction" open an email to the
  corrections address with the station, what is shown and the edition; the Admin page's Write to repo records each
  owner change in the history with a reason. The steps are in `OWNERSHIP_GOVERNANCE.md`.
- Effective dates and joint venture shares were already in place (WP-011); no date is recorded yet because none has
  been verified.
- Live check (20 December 2026): 167 stations paid; 39 stakes verified, 23 high, 9 inferred, 113 stations unmapped
  (10.7% of the money either way, mostly batteries traded by route-to-market companies: Welbar, Arenko, BGI, BP);
  every assignment has a trace; no errors.
- Not done: no stake was changed or dated (that needs verified sources); the unmapped list is a to-do for mapping
  batteries, not filled in here.

### WP-026 (21 December 2026)

Review of the ingestion (what was already in place: Elexon's `get()` with a 60 s timeout and three tries; partial days named
in the status line and not cached; the day cache in IndexedDB from D+3; per-dataset freshness from WP-018; the desktop
error log). What changed:

- **Found and fixed in the daily forecast job**: since 18 December Elexon gives NESO's day-ahead forecast as null and the
  page falls back to NESO's NDF dataset, but the job only let the page reach the old address, so `neso_mw` (and the
  corrected forecast) were blank for 19 to 22 December. The job now allows NDF; a local run against the real APIs refilled
  NESO's figure for 19 and 20 December, and the next scheduled run fills the rest. The corrected forecast for those days
  can't be remade (a day's forecast is never rewritten).
- **Retries**: NESO, Octopus, Open-Meteo, the CORS-open European operators, the forecast record and the saved days index
  now retry a busy server, a timeout, a dropped connection or a reply cut short, as Elexon already did (`fetchRT`).
- **Missing never zero**: a day Elexon has not published (no cashflow rows) is "No data" in Compare days, not £0.
- **Missing periods and monitoring**: the Data freshness tab lists saved days missing since 1 October 2026, whether the
  saved days and the forecast record are behind, days without NESO's figure and complete days not scored, plus the
  problems the page met during the visit (with a CSV). The daily jobs now raise GitHub warnings for days that did not
  load, saved with parts missing or are still missing, and for a forecast run without NESO's figure.
- **Stale or current**: a recent day (still being revised) fetched over an hour ago says so in the Command Centre's status.
- **Historical storage**: checked that Elexon's indicative cashflows are created by D+2 and not revised afterwards, so the
  day cache's rule (saved from D+3) is sound; no change needed.
- Live check (21 December 2026): day 20 December loaded with nothing failed; NESO's costs through the new retry (624 days);
  tomorrow reads as not published (`none`); 81 saved days since 1 October, none missing; no errors.
- Not done: no server-side monitor or alerting (the site has no backend; GitHub's warnings and the freshness tab are what
  there is), and no retry for the ENTSO-E and keyed sources, which have their own rate limiters in `europe.js`.

### WP-027 (21 December 2026)

Audit of API keys, browser storage, authentication, authorisation, admin routes, customer data, logging, export
permissions and desktop integration, written up in `SECURITY_REVIEW.md`. No real secret is in the source or the git
history, and there are no accounts, admin routes on the server or customer data to protect. Changes:

- Secrets are removed from every log line and proxy error (`redact`), in the page and the main process alike.
- The desktop bridge answers only the app's own page; web permissions beyond notifications and the clipboard are
  refused; the PDF window loads nothing from the network.
- The page's CSP adds `object-src 'none'` and `base-uri 'none'`.
- In a browser the Claude key can be kept for the tab only.
- `cross-spawn` (dev tools, critical advisory) updated; what ships has no known advisory.
- A probe with a script payload in every link parameter ran nothing (all output is escaped).
- Not done: major upgrades of jsdom and electron-builder (dev-only advisories), code signing; the Electron changes are
  not yet run on Windows.

### WP-028 (21 December 2026)

Technical and product report in `LEGAL_AND_LICENSING_REVIEW.md` (not legal advice): existing terms, privacy, data
source licences, commercial redistribution, derived-data rights, subscription terms, API access, customer information
and liability, each with what needs a qualified solicitor. Findings for the owner to decide:

- Elexon and NESO allow commercial use with their credit; all 10 NESO datasets used carry the NESO Open Data Licence.
- Nord Pool's UMM terms forbid making its messages available on a website without written consent; the Europe page
  showed them on the public site through the proxy (taken off 28 December 2026).
- Open-Meteo's free API is for non-commercial use only: a paid Pro would need its paid plan (or no weather in Pro).
- Octopus publishes no API terms; its website terms forbid redistributing content without consent.
- The privacy page does not name the operator, a lawful basis or how to exercise rights; the repository is public with
  no licence file; no subscription terms exist (nothing is sold).

Changes: product CSVs carry a `# Credits:` line and the schema a credit per dataset with the statements the licences
ask for (`dsCredits`); the year in Elexon's credit follows the calendar. Not done: no solicitor has read anything;
chart images keep the short source line.

### WP-029 (21 December 2026)

Design only, in `docs/SUBSCRIPTION_ARCHITECTURE.md`: today's Pro page and limits reviewed; every feature mapped to Free,
Professional or Enterprise with the change from today marked; a single entitlement table with today's numbers as the
free tier; Stage 1 signed keys without accounts (the earlier Stripe build), Stage 2 accounts on Cloudflare D1 for the
API, seats, portfolios and server-run alerts; a read-only API over the saved days, excluding sources that don't allow
it; twelve proposed restrictions and six owner decisions. No payment, entitlement or page change was made, so no test
changed. The work package's Professional list includes features that are free today (saved dashboards, alerts, owner
analysis, battery benchmarking); the proposal recommends keeping them free and decision D1 asks the owner.

### WP-030 (21 December 2026)

The Admin page (`?p=admin`, still shown only in the desktop app, `file:` and localhost copies) gains:
- **Audit log** (new tab): every change made on the page (staged, changed, undone, reviewed, imported, exported, written
  to the repo) with the value before and after, kept in the browser or app (`bmw_adlog`, the latest 500), with a CSV.
  `saveAdmin` works out what each save changed (`adDiff`), so every way of changing data is logged without each editor
  having to remember.
- **Change history** in the owner and location editors: this page's log for the station plus, for owners, the repo's
  `data/owners-changes.csv` entries.
- **Checks** on every staged change (`adValidate`): errors (shares not adding up to 1, a location outside GB, two BSUoS
  rates on one day, a boundary with fewer than two points…) and warnings for the reviewer (checked with no source, a code
  not in Elexon's reference data). Imports are checked first and refused whole if any change fails.
- **Review before writing** (new tab): each staged change beside the built-in value, its checks, and a Reviewed tick.
  Write to repo needs every change reviewed, no errors and a reason (now required for every write, not only owners); a
  change edited after review has to be reviewed again. Writes are logged with the reason.
- **Health** adds source monitoring (every dataset's status from the Data freshness register, with failed and behind
  sources named and their error), missing parts of the loaded day, the daily jobs and this visit's problems.

What it is not: there are no accounts, so one person makes and approves a change in the page; the second check is the
commit and pull request in the repo (a second approver in the page needs WP-029's Stage 2). The audit log is kept per
browser or computer, not centrally. Changes already applied immediately to the local copy and still do (that is the
preview); "staged" means they reach no one else until written, committed and published.
- Protection: a test now also checks that `?p=admin` on a public copy does not open the page; Admin has no server
  route, and the desktop app's IPC stays limited to the main window (WP-027).
- Tests: new WP-030 test (log, history, review gating, required reason, import checks, validation, Health). Full suite at the time
  166 of 167: the WP-021 alerts test failed once in the full run (a second check found one more alert) and passed on
  its own three times, with and without this change. WP-031 found the cause in the test's fake data and fixed it.

### WP-031 (22 December 2026)

Every menu page tested in three layers, written up in `docs/REGRESSION_TESTING.md` with a page-by-check coverage table:
- `npm test`, plus a new test that walks every menu page from the menu (address, date kept, one page shown, an `h1`,
  its own tab title, Back, no errors).
- `scripts/regress-pages.mjs`: every page in a real Chromium on desktop and phone against the live APIs. 40 of 40 pass.
- `scripts/regress-actions.mjs`: the controls in Chromium against the live APIs. 23 of 23 pass, including the
  Command Centre's offer figure against Elexon's own cashflows (£7.51m both, 20 December 2026), Elexon refusing every
  request, the phone menu, and the public copy's Admin and locked downloads.
- Fixed: Live grid, League tables and Compare days hid their screen-reader heading (CSS). Fixed: the alerts test's
  fake warning changed its publish time on each request, so it failed now and then in the full run. Fixed: three
  tests expected the figures of the day they were written on and began failing on 22 December, which failed the
  GitHub Pages job for the WP-030 merge (Cloudflare was unaffected).
- Seen and not changed: Open-Meteo's daily limit on this environment's shared address (the page retried and got
  through; a first visit counts as several hundred calls against the free tier's 10,000 a day); SMARD and Nord Pool are
  not reachable from this environment. Not tested: the Windows app itself, Safari and Firefox, screen readers.
- Tests: full suite 168 of 168.

### WP-032 (22 December 2026)

The five journeys (generator research, battery investment research, market monitoring, research reporting, local
intelligence) walked page by page, written up in `docs/USER_JOURNEYS.md`:
- Gaps closed: the asset profile leads to League tables with its owner marked and ranked, and downloads as a report or
  PDF; Battery revenue filters to one region and compares the top batteries there (batteries with no region on their
  units are placed by their site, as Where to build does; totals unchanged, DATA_LOG); 48h forecasts lead to the Live
  grid on each boundary; an alert can be started from the profile, League tables, a region, a council, the forecasts'
  warnings and the market checks, always filled in for the user to save (nothing is watched until they do); Compare
  days makes a dashboard of its days.
- Tests: one headless test per journey; `scripts/regress-journeys.mjs` runs them in Chromium against the live APIs,
  reads back each download and prints the dashboard report to A4. 35 of 35 steps passed for 20 December 2026 (the
  first run was 33 of 35: the script's report check was stricter than the site's; fixed in the script).
- Not tested: a postcode on live data (postcodes.io is not reachable from this environment), the desktop app's PDF on
  Windows, the journeys at phone size, Europe.
- Tests: full suite 173 of 173.

### WP-033 (22 December 2026)

Performance and accessibility checked in Chromium against the live APIs for 20 December 2026
(`scripts/regress-a11y.mjs`), written up in `docs/PERFORMANCE_AND_ACCESSIBILITY.md`:
- Fixed: a skip link and a main landmark for the dashboard; a darker green (`--greenD`, 5.4:1) behind white text;
  boundary pills' text contrast; interactive charts given a role, and every chart picture a name; the map and Admin
  lists made listboxes; words for empty table headers; keyboard stops for scrolling tables; unique landmark names;
  heading order on Pro and Admin, and Forecasts' heading while the model fits; focus returns to the station's button
  when an asset profile closes; a focus ring for links and other focusable elements.
- Results after the fixes: axe-core found no violations on any of 56 page checks (desktop, dark theme, tablet, phone);
  no page wider than a tablet; the day loaded in 4.9 s with no task over 125 ms; memory and DOM size steady over five
  rounds of the menu; 30 days on Compare days in 31.7 s; slow and failed APIs named in the status line with no £0
  figures and no page errors; reload and a new session restored the page and lens; every Tab stop checked had a focus
  ring; chart text 10 px or more and at least 5.9:1.
- Not checked: a real screen reader, Safari and Firefox, the desktop app on Windows, the longest periods on Owners
  over a period and Battery revenue, Europe with a token.
- Tests: a headless accessibility test (axe-core's no-layout rules on every page). Full suite: 174 tests, 173 passed;
  the one failure was the 48h forecast test at a half-hour boundary (08:30 UTC), known since WP-025, which passed when
  run again. The run before it had 2 failures from this package's chart-name change (charts drawn for reports have no
  attributes); fixed, and both passed when run again.

## Live data check (21 December 2026)

Network access to Elexon, NESO, Carbon Intensity, Octopus and Open-Meteo was allowed on 21 December 2026, so the page
was run against the real APIs for the first time in this work (jsdom, about 5 minutes for every part below).

| Part | Live result |
|---|---|
| Day load (20 Dec 2026), Command Centre, data status | Every part loaded; stack offers £7.50m against cashflows £7.51m |
| Daily snapshot job (18 Dec 2026) | Saved, 176 stations, no failed parts; brief lines all present |
| NESO balancing costs and BSUoS tariffs | 624 days to 15 Dec 2026; NESO's tariffs match `data/config.json` (13.74, 12.49, drafts 21.67 and 18.42) |
| WP-006 one half-hour | Renders from the real stack |
| WP-007 next 48 hours | **Bug found and fixed**: NESO's demand forecast was blank (see below); wind, solar, margin, boundaries and warnings loaded |
| WP-007 forecast accuracy | Loaded, no failed parts |
| WP-008 market checks | 27 flags on 20 Dec 2026, 7 of 7 earlier days compared |
| WP-010 battery revenue (7 days) | 90 batteries, 6,958 MW, every stream for every day; NESO's `auctionProduct` query accepted |
| WP-014 Insights week | Loaded |
| WP-015 two periods | Both periods 7 of 7 days; offers + bids + trades add up to the change |
| WP-016 guide | As designed; the cap's split adds up to the bill |
| Octopus tariffs and Agile | Loaded |

**Found by the live check**: since 18 December 2026 Elexon's `/forecast/demand/day-ahead/history` returns
`nationalDemand` as null (transmission demand only), while the `/datasets/NDF` dataset still carries it. The 48-hour
view showed no demand forecast, and the daily track record (`forecasts.csv`) has no NESO figure for 19 December
onwards. `demFcHist` now falls back to the NDF dataset. Not re-checked live: Europe (needs a token), Your area and
Where to build (use built-in data), the Live grid map (BOALF and PN loaded as part of the day).

## Test results

| Check | Result |
|---|---|
| `npm test` (166 tests after WP-028) | 166 pass, 0 fail (about 7 min) |
| `npm test` (174 tests after WP-033) | 173 pass, 1 fail: the 48h forecast test at a half-hour boundary; passed when run again |
| `scripts/regress-a11y.mjs`, live, 20 Dec 2026 | axe-core: no violations on 56 page checks; speed, memory, failures, reload, keyboard and charts as in docs/PERFORMANCE_AND_ACCESSIBILITY.md |
| All ten `sync-*` scripts | "no change": generated blocks match `data/` |
| Every `?p=` route in headless Chromium against `npm run web` | Each opens the expected page, marks the menu item and sets the title; no script errors |
| Real API data | Checked 21 December 2026 (see Live data check) |

## After the work packages: Your area's map as the flagship (22 December 2026)

- The map now leads Your area: filters (technology, stage, size), shading by MW, number of projects or largest technology,
  councils or the 14 grid regions, a profile for whichever area is chosen, zoom, reset, an extended view and full screen.
- Kept: the quick views (Pipeline, Built, Batteries), search and postcodes, every table, the committee brief, saved areas,
  the data product, and old links (`?p=area&area=…`).
- Decisions: one filtered set feeds the shading, the count and the profile; a council's or region's rank follows the filters;
  no new data source and no change to any published figure. Neighbouring land was redrawn in a wider frame from the same
  Natural Earth file (13 KB more).
- Not checked: the desktop app on Windows (full screen there fills the window, as its permission rules refuse the browser's
  own full screen) and a real iPhone or iPad.
- Tests: 175 across the suites pass, `regress-actions` 23 of 23 and `regress-journeys` 34 of 35 live (League tables step A6 fails on `main` too: the
  script does not escape an owner name with brackets). The headless `your area: the map explorer` test covers filters, regions, profiles and links.

## The Command Centre and Live grid maps (22 December 2026)

- Both maps (and the Daily settlement and period maps, which share the code) now move as Your area's does: smooth zoom and
  drag, flying to a chosen station or boundary, the keyboard, an extended view and true full screen.
- An icon and colour for each type of plant, which also filter the map; a ring and an arrow say turned up or down. The type
  comes from Elexon's fuel or the battery list, and reads "Type not published" where neither says.
- Live: every other placed station as a small dot by type, regions tinted by net change from plan, interconnectors named
  with their flow, and a pulse on units instructed in the last 10 minutes. The live bar is shorter: every boundary and the
  warnings are one click away.
- No new data source and no change to any published figure. Small markers are drawn big enough to read, so their area is not
  to scale; the key says so. Interconnector far ends are approximate, as before.
- Tests: 176 across the suites pass; live, `regress-actions` 23 of 23 and `regress-journeys` 34 of 35 (A6, as above). axe
  found nothing on the map section in dark, light and phone views. Not checked: the Windows desktop app and a real phone.

## Outstanding tasks

- Owner approval of the audit and of the recommended order below.
- Owner decisions listed under "Decisions needed".

## Known defects (from the audit, not fixed)

1. ~~`showPage` runs `renderArea()` on every page change~~ fixed in WP-002.
2. Insights writes an empty `ins=` to the address before a piece is chosen. Cosmetic.
3. `?p=admin` links never open Admin directly (by design). Note for WP-030.

## Architectural decisions (recorded, not changed)

- Keep the single-file, no-build page; it is what makes the desktop `file:` mode, the GitHub Pages copy and the
  lone-file copy work. Any split would be its own proposal.
- No backend or accounts exist. Features that need them wait for an owner decision (see below).
- CLAUDE.md's standing rules (neutral wording, no placeholders, "what the data can't show", `STAMP` on exports,
  British English) apply to every work package.

## Decisions needed from the owner

1. **Backend and accounts.** Saved items across devices, email alerts, sharing, scheduled reports and an enforceable
   paid tier all need a server store and sign-in. Browser-only versions are possible for saving and alerts without
   email. Needed before WP-012's "receive updates", WP-017, WP-020's saved items, WP-021 and WP-029.
2. **Network access for verification.** Allow at least `data.elexon.co.uk` and `api.neso.energy` in the project's
   cloud environment, or accept verification on the Cloudflare preview copy of each branch.
3. **Deploy gate.** Whether to require `npm test` to pass before anything reaches `main` (a repository setting).

## Recommended implementation order

The master order holds, with these adjustments found by the audit:

| Step | Work package | Why here |
|---|---|---|
| 1 | **WP-023 (documentation part only)**: FINANCIAL_DATA_DICTIONARY.md and CALCULATION_REGISTER.md, no code change | WP-004 must standardise financial terms and avoid conflicting definitions; the two money bases (cashflows vs stack) need defining first |
| 2 | WP-002 Navigation | Regroup existing destinations only; keep every `?p=` key and alias; add Saved Assets, Searches, Alerts, Reports or Methodology only when they exist (no placeholders); fix defect 1 |
| 3 | WP-003 Visual design system | Builds on the existing CSS variables and `LOOK` block |
| 4 | WP-004 Command Centre | Uses step 1's terms |
| 5 | **WP-019 Universal asset profiles** (moved up) | WP-005 station detail, WP-011, WP-019 entry points and WP-020 all depend on it |
| 6 | WP-005 to WP-008 | Core market intelligence |
| 7 | WP-024 provenance labels (moved up, partial) | Labels ACTUAL / INDICATIVE / ESTIMATED are needed by WP-009 and WP-010 |
| 8 | WP-009, WP-010, WP-011 (with WP-025 ownership dates), WP-012 | WP-011's "historical ownership not replaced" needs WP-025's schema |
| 9 | WP-013 to WP-016 | Research and Europe |
| 10 | WP-017, WP-018 | Browser-only parts first unless decision 1 adds a backend |
| 11 | WP-020 to WP-022 | Search, alerts, exports |
| 12 | WP-023 (tests), WP-026 | Calculation tests and pipeline reliability |
| 13 | WP-027 to WP-029 | Security, legal, commercial (WP-029 depends on decision 1 and the Open-Meteo licence) |
| 14 | WP-030, then WP-031 to WP-033 | Admin and final QA |

## Next recommended task

All 33 work packages are done. Next, in the owner's order: the open decisions (D2 to D6 in
`docs/SUBSCRIPTION_ARCHITECTURE.md`, a solicitor's review of
`LEGAL_AND_LICENSING_REVIEW.md`); a screen-reader pass (NVDA or VoiceOver) and a check of the desktop app on Windows;
and making the 48h forecast test independent of the clock.

## Icons on Home's three ways in (22 December 2026)

- Each of the 12 pages linked under Constraint intelligence, Market opportunities and Grid explained has its own line icon, as does each card's heading, in the card's colour (green, blue, amber). The words stay, so the icons are hidden from screen readers.
- Fixed on the same card: the system-action figure read "–" on days when flagged money nets below zero (21 December 2026: £1.93m net paid to NESO). It now shows both sums. The connection queue's label no longer has doubled brackets.
- All 176 tests pass (165 headless, 11 pages and visits). Checked in Chromium in dark, light and phone layouts with live data; not on a real phone or in the Windows app.

## Battery figures at shared stations (22 December 2026)

- Defect: batteries were found by station key, so every unit at a station a battery shares was counted as a battery. Two of the battery list's stations are shared: West Burton B (three gas units, 1,410 MW, beside a 62 MW battery) and Brigg Battery (four other Centrica units).
- Affected: the Batteries section, the gas and battery figures on the Command Centre, Home, the lenses, What needs fixing and the Insights day piece, the `battgas` and `batteries` products, the Batteries only map, the battery market check, battery alerts, and `batMWh`, `batGbp`, `gasMWh`, `gasGbp` in the saved days (the daily pages and `gas` in `index.json`). Not affected: Battery revenue, and station, owner group, region and day totals.
- Fixed: batteries count their own BM units (`battOwn`, `battLight`, `battRaw`). Saved days carry `batBasis: 'units'`.
- Outstanding: days saved before the fix keep the old split until the Daily pages workflow is run by hand with `all` (the owner's decision; the scheduled run redoes only the last three days). Units missing from the battery list since it was built (Benthead, Stella, Drum Farm and Whitelaw Brae on 22 December 2026) count as neither until `npm run batteries` is run.

## Films on Insights (23 December 2026)

- The five showcase films are at the top of Insights, each with its length, the date its data stops, a summary, what to know, links to the matching pages, its text written out and its sources. A film downloads only when pressed; a link can open one (`film=`), and search finds them.
- Re-encoded from 96 MB to 39 MB. The largest is 11.7 MB, against Cloudflare's limit of 25 MiB a file. "Every dot is £50,000" is 864 × 1080; the others keep 1080 × 1350.
- Found while building: Workers' static files ignore Range requests (checked with `wrangler dev`), which Safari needs to play video. The Worker now answers them for `/films/*`.
- The £50 a year for 2027/28 in two films uses NESO's draft BSUoS rates. When the final rates go into `data/config.json`, the page says what they give instead; the films themselves would still show £50 until remade.
- Not checked: a real iPhone or Safari, and the desktop app (which plays the films from constraintiq.uk, so only once this is live).

## Every visit opens on Home (23 December 2026)

- Opening the plain address (or the desktop app) now shows Home, not the last page viewed. Links that name a page, a day or a dashboard setting open there as before, and so does a refresh, because the address carries the page. Back and forward are unchanged.
- Filters, saved areas, dashboards and the other choices are still remembered.

## Security phase (from 23 December 2026)

Six steps, approved 23 December 2026, one pull request each: https only; tests on every pull request; script
fingerprints in the content policy; safer key storage; a fairer proxy; a permanent hostile-text test and the supply
chain. Done so far: step 1 (`toHttps` in `worker/visits.mjs`; PR 67, live), step 2 (`tests.yml`, and the 48h forecast
test at a half-hour boundary; PR 68), step 3 (`scripts/sync-csp.mjs`: script fingerprints in the page's policy; PR 69), step 4 (`WKEY`: browser keys kept for the tab unless remembered; PR 71) and step 5 (proxy shares per visitor, own pages only; GitHub Pages copy retired) and
step 6 (two hostile-text tests over every page; workflows on exact action versions; `.github/dependabot.yml`; jsdom 31 and
Electron 45.8.2, not tried on Windows). The hostile-text test also found that a data product with nothing loaded yet
(battery revenue, projects by council) broke its page; fixed. Decided by the owner: browser keys are forgotten
by default (step 4), the GitHub Pages copy is retired, Admin stays as it is. Left for
the owner: the GitHub and Cloudflare switches, and electron-builder's next major version when it is out of alpha.

## Three speed fixes (23 December 2026)

- The page no longer freezes for about 2 seconds while the solar history is worked out: each day's clock offset is worked out once instead of once per half-hour. The answers are the same (tested across the clock changes).
- A day's acceptances are asked for 16 half-hours at a time instead of 8.
- The demand and forecast data (about 360 requests, 4.6 MB) is fetched only by a view that shows it, not on every visit. Those views show "loading" for some seconds the first time they are opened in a visit.
- Not done: keeping the demand data between visits, so it is fetched again on each visit that needs it.

## Returning visitors and the demand section (23 December 2026)

- A returning browser is told when the page has not changed, instead of being sent it again (0.84 MB). Visits are still counted. To check once live: whether Cloudflare passes on `Last-Modified` on a page it adds its bot script to; it is documented to remove the `ETag`.
- The demand section's sources load together, not one after another.
- Not done: keeping past days of demand, weather and NESO's archive in the browser, so a second visit needs only the new days.

## Pro preview (24 December 2026)

- The Pro page is now a "coming soon" preview built around the forecast by region and 3-hour block: a labelled sample from a past test beside what happened, test results, limits, indicative prices and what Pro would add. Home's Pro box points to it.
- Interest is registered by email from the visitor's own app. No form, no payment, nothing stored. Prices are not settled.

## Every Command Centre figure explains itself (25 December 2026)

- Under each of the four figures, NESO's total, the six findings and the three intelligence tabs, "Explain this" says what it means, why it matters and how to use it, with links to the next page or a ready-filled alert. The four figures add the day's own numbers. "Explain every figure" opens them all, is remembered and is kept in shared links (`explain=1`).
- No figure, calculation or source changed. The wording is general guidance written for the site, not advice.
- All 197 tests pass (183 headless, 14 others). Checked in Chromium at desktop and phone sizes with live data for 23 December 2026; not on a real phone or in the Windows app.
- Not covered: the charts in the tabs below the map, which have their own "Why this matters" notes.

## Visitors: people or robots (25 December 2026)

- A private page for the owner, `/visitors`: real people, not sure and likely robots by day, the pages people opened, the sites they came from, countries and devices. It stays shut until the secret `VISITORS_KEY` is set in Cloudflare.
- The page now tells the site which of its pages was opened and, once, that somebody used it. No cookies, nothing kept in the browser, and nothing typed or searched for is sent. The About page says so.
- The split starts on 25 December 2026. Earlier days come from the older count, in a section of their own marked rough, because it can't tell people from hidden robots. `npm run visits` and its older counts are unchanged.
- Once live, the password and the SQL binding worked, but Cloudflare refused `MAX` on this kind of dataset. The query now uses `APPROX_MAX`, as its message asks.

## Shorter pages and a Next link (25 December 2026)

- The Command Centre and Where to build are about half as long on a phone (40 screens to 20, 26 to 16). Long tables open on their first rows with "Show all", and the full site assessment and the notes on method are folded. Nothing was removed; downloads and reports still hold every row.
- Where to build starts with a row of links to its parts, and the Command Centre's tabs slide in one row on a phone.
- Every page but Admin ends with one Next link.

## Welcome film on Home (25 December 2026)

- A 44-second film sits under Home's opening, as a picture that plays, with music, when pressed: real station payments rising from a map of Britain, then the site's own pages. The music was made for it. Its text is written out beside it, and its figures stop at 24 December 2026.

## Days open from a saved copy (26 December 2026)

- The daily job already fetched every day; it now also keeps the rows a day is worked out from, and constraintiq.uk opens on them. The calculations are the same code. Every figure was compared for 23 and 25 December 2026: totals differ by less than a penny.
- In a desktop browser, with the saved files served locally: the day showed in about 1.1 seconds against 7.3 to 8.1 on the live site, with 27 requests against about 180 and 1.3 MB against about 10. One run each, not measured on the live site yet.
- The job now runs four times a day instead of two. The first run after the merge fills in the days since 1 October 2026; until a day has a copy it loads from Elexon as before.
- Not covered: days before 1 October 2026 and the Windows app, which load from Elexon as before.

## Explainer film on the Pro page (26 December 2026)

- A two-minute narrated film near the top of the Pro page shows how ConstraintIQ Pro will work: the forecast by region and 3-hour block, how it did in a past test and where it missed, what it would do for a battery, a flexible site and maintenance planning, the £30m warning, and what it can't tell you. Captions and the full text come with it.
- Every figure in it is already on the Pro page. It gives no prices, because they aren't settled. The narration is a computer voice and the music was made for it.

## Easier to adopt: the first four changes (26 December 2026)

From an outside review of the site, ranked and approved by the owner. Live since 26 December 2026 (PR 93).

- **Winter by default.** What needs fixing and Where to build open on this winter so far instead of the latest single day, with the day a press away (kept in links as `basis=day`). Each headline figure gives its dates and says whether it is a total, a daily average or money per MW over the period.
- **Findings first.** What needs fixing starts with its six findings. The flagged records follow, five at first, then "Show all"; none was removed and the CSV still has them all.
- **Home.** Four routes by who is reading. The settlement date and flag controls no longer show there. The "Live grid" link in the day's card can be read. If the day doesn't load, the card says so and offers to try again.
- **Wider wording.** The title, description, link preview and preview image describe constraints, costs and opportunities, not only who got paid. The page as sent now holds Home's headline and routes; before, anything that didn't run the script read the Command Centre's.
- The Where to build brief now covers the winter by default, and loading its battery replay takes about two minutes, so a button saves it without the battery.
- Checked in Chromium at desktop and phone sizes, light and dark, with live data for 1 October to 25 December 2026; axe found nothing on the three pages. Not checked: a real phone or the Windows app. The Windows app has no saved winter file, so there the two pages open on days already loaded, or on the latest day, as before.
- Findings 3 (batteries and gas) and 4 (high prices) still cover one day, and say so.

## Clearer wording, one set of names, mapped owners and an enquiries address (26 December 2026)

Tasks 1 to 4 of the second adoption package, chosen by the owner. Live since 26 December 2026 (PR 94).

- **What the data shows, not why.** About 35 sentences and headings that gave a reason for turn-down payments now say what NESO paid. The payment records hold no reason. Renamed: "Who earned what from constraints" (Insights), "Where trapped power sits", "Where constraints bite", "Constraint history" and the data product "Constraints by region" (its address is unchanged). NESO's own constraint cost keeps its name.
- **One name per page.** Home's cards now use the menu's four groups and are built from the menu, so the two can't drift apart. The menu's two-letter initials are now line icons, the same ones as on Home. The Command Centre's tab title, the 48h forecasts and guide headings and several links now use the menu's name. No address changed.
- **Mapped owners.** Headline owner figures and tables carry one MAPPED label with how much of the money is with owners checked against a source. This winter to 25 December it is 83% checked and 17% by lead party, with 10% of the total not mapped to an owner. Every owner CSV says the same.
- **Enquiries.** Data access and Pro emails go to `enquiries@constraintiq.uk`, with a subject; corrections keep their own address. The About page says what happens to the emails. It must not go live until the address has been set up in Cloudflare Email Routing and a test email has arrived.
- New tests: `neutral wording:`, `names:`, `mapped owners:` and `contact:`. No figure or calculation changed.
- Not checked: a real phone or the Windows app. The films keep their own words, as they are fixed.

## A worked example for battery developers (26 December 2026)

Task 7 of the second adoption package, approved by the owner. Live since 26 December 2026 (PR 95).

- **Five steps over the free pages**, all opening on North Scotland (paid most to turn down this winter): the region table, Screen a region, what the batteries there earned, the connection queue, and the screening report. A bar at the foot of the page says what to look for and leads on. Each step has its own link (`ex=1` to `5`), and the visitor's own choices on those pages are put back afterwards.
- **What it adds up to**, on the Pro page: each step's live figure, what it leaves open and what Pro would add. Two steps say nothing extra is planned. Pro still reads "coming soon" and "not on sale yet".
- It is an example, not a recommendation, and gives no figure for what a new battery would earn. The five batteries' figure is what they took in over 30 days, with the wholesale part marked as an estimate.
- Ways in: Home (the developers' route and "From a constraint to a decision"), Where to build, search and the Pro page. No page address or download name changed, and there is no new calculated figure.
- New tests: the headless `journey F`, and journey F in `scripts/regress-journeys.mjs`, walked on live data at desktop and phone size (18 of 18 checks passed).
- Not checked: a real phone or the Windows app. The Windows app has no saved winter, so there the steps show the days already loaded, or the latest day.

## How we check figures (26 December 2026)

Task 6 of the second adoption package, approved by the owner. Live since 26 December 2026 (PR 96).

- **A new page, How we check figures** (`?p=checks`, last in Explained). It follows one station's money from Elexon's
  records to the screen, to the penny, with a link to each record, so a reader can repeat it. "Check it against Elexon
  now" asks Elexon again and compares. Then: what is checked automatically, matched by hand, estimated, missing and
  corrected. Every count on it is worked out from the data.
- **Four checks run on the day shown**: every part loaded; stations add up to the day; owner groups add up to it; and
  Elexon's payments agree with its accepted volumes times prices within 2%. On the 86 saved days from 1 October to
  25 December 2026 those two were never more than 1.36% apart, half of them within 0.4%.
- **Links in**: the menu, search, Home, About, the footer, the day pages' footer and the Calculations tab.
- **Fixed on the way**: a date before 2016 opened an empty day marked "Every part loaded". Dates before 2016 and after
  today are now refused, and a day with no payments says so. The button "Open its profile" now reads its own words to a
  screen reader.
- **Scripts**: `regress-a11y.mjs` had stopped working since the page's script fingerprints came in, because the policy
  refused the way it loaded axe. It works again. It and `regress-journeys.mjs` take a list of parts, so they can run
  side by side.
- **Tests**: 202 page tests and 20 others pass, three of them new. In Chromium on 23 December 2026's data: 44 of 44
  page checks, 23 of 23 controls, axe clean on the new page in light and dark at desktop and phone size, and 51 of 53
  journey steps. The other two steps need a boundary from NESO's day-ahead forecasts, and NESO had published none for
  26 to 28 December; the live site showed none either.
- **Not checked**: a real phone, the Windows app.

## Who runs ConstraintIQ (26 December 2026)

Task 5 of the second adoption package, approved by the owner. Live since 26 December 2026 (PR 97).

- **About opens with who runs the site**: the owner's name, that it is independent and run in a personal capacity, that
  it is free with no advertising and Pro is only planned, where to write, and how to credit a figure. Kept brief, with no
  job role, as the owner asked. The rest of the page follows as before, with links to its four parts.
- **One name, in one place.** The terms of use (dated 26 December 2026) and the privacy text point to it instead of
  "an individual".
- **Footers**: the dashboard, Europe and the day, station and league pages link to it. Links to privacy, corrections and
  sources now open at that part of the page instead of its top.
- Not reviewed by a solicitor.
- No address, figure or download name changed.

## What needs fixing: a daily record, six parts and a report (26 December 2026)

Tasks 8, 9 and 10 of the second adoption package, approved by the owner. Live since 26 December 2026 (PR 98).

- **A daily record** (`/data/findings.json`): for each saved day since 1 October 2026, the money by region, gas against
  batteries, the stations over the price rule, and whether each finding held. On the 86 days to 25 December 2026:
  finding 2 (more than £100k down in Scotland and more than £1m up in England and Wales) held on 58 days, at most 10 in
  a row; 3 (gas over batteries) on all 86; 4 (a station at five times the market price) on 9, at most 2 in a row; 6
  (Scotland took more than half of the turn-down money) on 74, at most 22 in a row. No day was missing.
- **The limits were set with those days in view.** The page says so, and from 26 December it also counts the days since.
- **Six parts on every finding**, in one order, each with its dates. A part with no data says why. Findings 3 and 4 moved
  from one day to the winter. What would show improvement is always a number: the last 30 days beside the 30 before, or
  beside a year earlier for NESO's costs.
- **A report** (HTML or PDF), **a CSV** and **a citation**, from the same numbers as the page. Their link opens the page on
  the same dates, also after more days are added.
- No page address, download name or saved item changed. The page is longer on a phone; the row of buttons at the top
  still leads to each part, and the first finding still starts on the first screen.
- Not checked: a real phone, the Windows app. The Windows app and copies elsewhere have no daily record, so How often is
  left out there and says so.

## Forecasts with a tested range (26 December 2026)

Task 11 of the second adoption package, approved by the owner. Live since 26 December 2026 (PR 99).

- **48h forecasts shades an 80% range** around NESO's demand forecast and Elexon's wind and solar forecasts, worked out
  from how far the same forecasts missed over the last 60 days at the same number of hours ahead. Tomorrow's peak shows
  its range too.
- **Every range is tested on days not used to set it**, on forecasts published four times a day from 15 October 2022 to
  23 December 2026. The page gives the share that held, the average width and the number of half-hours, by time of day,
  hours ahead, season and size, with a CSV.
- **What held** (the target was 75% to 85%): demand 78.4% overall, 78 to 79% in every three-hour block and 77 to 80% in
  every season; wind 78.4%, 78 to 79% at every lead time; solar 77.2%.
- **What did not, so no range is shown**: wind forecasts of 20 GW or more (69.7%), solar in winter (74.4%), and demand
  from 09:00 to 15:00 a day and a half ahead (71 to 73%). The page names the test that failed.
- **Christmas and bank holidays** held only 67% with ordinary ranges, so they use the misses of earlier holidays, which
  held 78%.
- **Found on the way**: NESO's record of its own day-ahead forecasts no longer matches what Elexon published since
  18 December 2026. The ranges use Elexon's archive. "NESO, corrected" still learns from that record; not yet looked at.
- ConstraintIQ's own demand forecast has no range yet: its record starts on 10 December 2026.
- No page address, download name or saved item changed.
- Not checked: a real phone, the Windows app.

## An intervention to watch: NESO's intertrip service (26 December 2026)

Task 12 of the second adoption package, the last, approved by the owner. Live since 26 December 2026 (PR 100).

- **What needs fixing has a section on NESO's intertrip service**: wind farms in Scotland paid to be ready to switch off
  automatically after a fault, so the boundary to England can carry more before one. NESO's record has 1,060 armings
  from April 2022 to November 2026, at £15.5m, with units armed for an hour or more on 190 of 1,705 days.
- **Those days beside similar days without**: matched on forecast wind, demand and the time of year; 150 of the 190 have
  one. The page gives both groups' days, wind, demand, average, middle day and middle half, a 95% range on the
  difference, a chart of every day and a CSV. The limits for a match were set before any result was looked at.
- **What it shows**: more turn-down on the days with units armed, 42.2 GWh a day against 33.5 GWh (95% range on the
  difference 3.6 to 14.0 GWh) and £1.85m against £1.48m (£83k to £639k). Matched on NESO's forecast of the boundary as
  well (88 days, from 2023), the energy is still higher and the money shows no clear difference.
- **It does not show what the service did**, and the page says so beside the figures: NESO chooses the days, and may
  choose those when it expects most trouble at the boundary.
- **Checked**: Scotland's turn-down for October and November 2026 matches the daily record behind the findings to £1 in
  £76.8m; with made-up arming on real days that had none, 7% to 8% of tries were called clear.
- **To recheck by 30 September 2027**, when NESO's current contracts end. The same method can watch a grid project, such
  as Eastern Green Link 2, once it opens.
- No page address, download name or saved item changed.
- Not checked: a real phone, the Windows app.

## Five changes from the full review (27 December 2026)

Approved by the owner on 27 December. Live since 27 December 2026 (PR 101), and checked on the live site at desktop and phone
size; not on a real phone or in the Windows app.

- **Five main pages can be found and read without the page's script**: Where to build, What needs fixing, Battery revenue,
  How we check figures and Pro each have a title, description, preview and plain address of their own, with the page's own
  words and figures. Every other page has its own title and description. No `?p=` address changed.
- **The site report always has battery revenue**, adding it up first if it must. Saved places show what has changed since
  they were saved, and a seventh is refused with a reason instead of dropping the first.
- **Small corrections**: the live map gives its own date, links to How we check figures, "indicative" on headline figures,
  one name for the single imbalance price, and NESO, corrected no longer learns from a NESO record that stopped matching
  the published forecast on 19 December (861 MW average miss becomes 859).
- **Daily settlement on a phone** goes from 51 screens to 27, with every row, chart and download still there.
- **An example site report** for Keith, Moray, opens from Where to build and Pro, with "Ask for a demo" as an email.
- **A fault found on the way**: battery projects took the region of the nearest station, which put 242 of 2,128 (14.3 GW of
  131.3 GW) in the region next door. They now count where their site is. North Scotland's storage built or being built goes
  from 1,429 MW to 929 MW, and turn-down money per MW of it this winter from £44k to £67k.
- **Still open**: six stations near an edge count in the region next door, because Elexon's loss factor points there. Two
  matter: Carrington (£38m to turn up this winter, counted in Merseyside and North Wales, sited in the North West) and
  Enfield (£25m, counted in London, sited in Eastern). Moving them would change saved days and rankings by region.
- Not checked: a real phone, the Windows app.

## Changes from the change review (27 December 2026)

Approved by the owner on 27 December, from a review of the changes made on 26 December. All live the same day: the first in
PR 103, the other four in PR 104.

- **Home says when NESO published no boundary forecast** instead of reading as if no boundary was near its limit. NESO
  published none from 26 December 2026.
- **The site report opens with a one-page summary**: the main figures with the status of each, what stands out, what to weigh
  against it and what the report can't tell you. What is built is drawn apart from what is only planned. Its link, and the
  page's own address, open the same region, place and dates; the daily job keeps the winter as it stood on each saved day.
- **Pro's test results show the counts**: 576 of 599 high-chance calls came true one day ahead (96%), 546 of 591 two days
  ahead and 542 of 605 three days ahead, with when they were less reliable and how the £30m warning did.
- **Findings say better or worse**, by a rule: the last 30 days against the 30 before (a year earlier for NESO's costs), at
  least 10% apart, and still true leaving out any one day.
- **Totals name their place**: Great Britain, Scotland or the region, where one could be taken for another.
- No page address, download name or saved item changed.
- Not checked: a real phone, the Windows app.

## Changes from the homepage and Pro page review (27 December 2026)

From a review of the page's text, which could not say what a visitor sees. Checked on the live site first: the day controls
are never shown on Home, and the day's figures replace the loading message in about a third of a second, but a slow phone
showed the message for nearly 7 seconds.

- **Home arrives with the latest day's figures**: the daily job saves the card and the Worker sends it with the page.
- **The day controls and loading words are out of the page's text**, so search and AI tools meet the page's own words first.
- **Pro shows its calls in one table**: made, right, false alarms and missed, for the wind forecast and the £30m warning.
- **The Team plan is defined** (owner's decision): up to five named people, each with their own watchlist, and help by email.
  Shared watchlists are not included. Prices stay indicative and nothing is on sale.
- Live since 27 December 2026, 10:53. The check afterwards found the Command Centre's header growing by 47 pixels on a
  computer as the page opened, because its day controls arrived late. They are now in place before the page is first drawn.
- Not checked: a real phone, the Windows app.

## Full-screen grid map (27 December 2026)

A dark, full-screen map of the GB grid with the real routes of the transmission lines, at
constraintiq.uk/grid-map and linked from the Live grid page. Tried first on a test link, then approved by the owner. The Live
grid page keeps everything it had.

- `app/grid-map.html`, `grid-map.js` and `grid-map.json`. It reads Elexon and NESO directly every 5 minutes, and replays the
  last 24 hours or any day since 2019. A feed that fails is named and its figures say so, never zero.
- Lines take a colour only at a boundary NESO has published a forecast for. Nobody publishes live flow on each line.
- NESO published no boundary forecasts for 26 to 28 December 2026, so the page says "No forecast published".
- Not checked: a real phone, Safari, the Windows app.

## Case study page (28 December 2026)

One real problem followed from start to finish, at constraintiq.uk/?p=case: 64% of the power Seagreen offshore wind farm
planned over 86 days of winter 2026/27 was turned down. The page shows what happened, what lined up with it, a replay that
tests grid room, flexible demand and batteries, and what each fix needs. It downloads as a report.

- The half-hours come from Elexon and NESO and are kept in `data/case-seagreen.csv`, so anyone can repeat the sums.
- It says what lined up, not why NESO acted, and that naming the wind farm implies no wrongdoing.
- A narrated guide film (2 minutes 44 seconds, a computer voice) opens the page, with captions and its words. A test checks
  each figure it says against the page's own sums.
- Not checked: a real phone, the Windows app.

## Google Analytics, opt-in (28 December 2026)

The owner asked for Google Analytics, for the "no cookies" promise to go, and for an opt-in banner.

- Nothing loads from Google and no cookie is set until a visitor says yes. No is as easy as yes, the answer lasts six months,
  and it can be changed from the menu or the About page.
- The page sends its menu name and ten kinds of action, never a council, station, search or date.
- In the Google Analytics property, Enhanced measurement must be off (the owner's step).
- Checked in Chromium with a stand-in for Google's script. Not checked: the real Google service, a real phone.

## Wasted wind and its carbon cost (28 December 2026)

A page that puts the wind turned down (MWh) beside an estimate of the CO₂ of what NESO turned up and down, for this winter,
the last 30 days or one day. Linked from Home, the Fuel mix section and the menu.

- CO₂ is an estimate from the Carbon Intensity API's average for each type of plant, not a marginal rate, and the page says so.
- Not all turn-up replaces wind, so the wind's figure and all balancing's are shown apart.
- The battery replay on Where to build now uses the same rate for gas (394 grams, was 370), so its CO₂ is about 6% higher.
- Not checked: a real phone, the Windows app.

## Battery owners (28 December 2026)

Batteries with no owner went from 93 of 113 to 25, and from 73% to 6% of what batteries earned from 28 November to
27 December 2026. Nothing about the payments changed, only which owner group they are shown under.

- Sources: the Capacity Market register (NESO Open Data Licence), the owners' own announcements and trade press, and
  Companies House for facts about companies. The company that trades a battery was never taken as its owner.
- Statera and Ares are one joint group for Thurrock and Dollymans, because Ares's stake is not published.
- Left unmapped, with the reason: Clay Tye, Contego and Holes Bay (FRV's and its partner's shares not published), Larks Green
  (joint venture, a sale pending), KXP Immingham, Nursling, Tollgate and Cuxton (evidence conflicts or is partial), Redfield
  Road, GRFLB and Hutton (only the trader is known), Swangate and smaller units.
- To recheck: the TagEnergy sale, the Larks Green sale, and who owns Bess Holdco Limited (40% of Chapel Farm and Jamesfield).

## Grid limits (28 December 2026)

The owner asked for transmission outages. They are not public, so this shows their nearest visible effect: days when NESO's
day-ahead limit on a main boundary was 25% or more below its usual level. A page, and a line on Daily settlement.

- In the 12 months to 25 December 2026 the Scotland to England limit was well below usual on 75 of 340 days.
- 18% of the power forecast over that limit would have fitted under the usual one; the rest was over the usual limit too.
- On days with a low limit, less Scottish wind was turned down than on similar days, not more.
- It never says why a limit was low. NESO has published no limits after 25 December, and the page says so.
- The page needs `limits.json`, which the daily job makes: run "Daily pages" once after merging.
- Not checked: a real phone, the Windows app.

## Gas price against the turn-up price (28 December 2026)

Gas link sets what NESO paid gas plants to turn up beside an estimate of their fuel cost, day by day since 1 October 2026.
The Command Centre shows the latest gas price, its date and its change over a week, with a link to today's market price.

- Fuel assumes a plant that turns 50% of the gas into power. Carbon, start and running costs are left out: no free daily carbon price was found.
- ONS publishes the gas price some days late, so the latest days have a price paid and no fuel cost.
- Trading Economics is linked, never copied: its prices are all rights reserved.
- Not checked: a real phone, the Windows app.

## Settled totals and labels (28 December 2026)

- Each day shows Elexon's settled net Balancing Mechanism cost for the whole system beside the site's early figure, run by run, with an INDICATIVE or SETTLED label.
- Over 336 days (1 January to 2 December 2026) the early figures were 0.4% under the first bills.
- Station and owner figures stay indicative: Elexon's by-unit settlement is under a restricted licence.
- Put right: the site said its early figures were the first settlement run and that later runs would revise them.
- Not checked: a real phone, the Windows app. Elexon plans a shorter settlement timetable from April 2027; the run timings in `ST_RUNS` will need changing.

## Nord Pool's outage messages taken off (28 December 2026)

The owner's decision: Nord Pool's terms ask for its written consent to show its outage messages on a website, and
ConstraintIQ does not have it.

- Gone from the site and the desktop app's code: the panel, its line under Signs of strain, the data product, the dataset,
  the credit, and the proxy and desktop routes that fetched them. The Europe page says they are not available.
- An old link to the data product opens that note. Every other European source is unchanged.
- Desktop copies installed before this still fetch them until updated.

## Wind subsidies (29 December 2026)

A page that sets what wind farms on Contracts for Difference were paid, or paid back, beside what NESO paid them to turn
down, farm by farm and day by day since 1 October 2026. Also on each of those farms' asset profiles, and a data product.

- Source: the Low Carbon Contracts Company's data portal. All three datasets are under the Open Government Licence v3.0,
  which allows commercial use with credit. The daily job stops if a licence changes.
- 1 October to 15 December 2026: £166.9m paid to 29 wind farms, £189.5m paid back. Those farms paid NESO £24.3m net to
  turn down 1.23 TWh.
- Checked: contract generation is 96% to 99% of Elexon's metered output at eight farms (Benbrack 85%); payments equal
  generation × (strike − market price); a separate sum in Python agreed on every total.
- **The Renewables Obligation is not covered**, and the page says so.
- Corrected: Where to build said a low or negative turn-down price usually means a farm gives up a subsidy when it stops.
  The contract data shows the reverse this winter for most farms that paid NESO.
- `data/cfd.json` is the copy used until the daily job has run. After merging, run "Daily pages" once and check that LCCC
  answers GitHub's servers; that is not proven yet.
- Not checked: a real phone, the Windows app.

## Page titles and Google descriptions (29 December 2026)

- Titles and descriptions that said only "constraints", "grid limits" or "when the grid will turn power down" now say GB grid
  constraint costs or name the transmission grid, so people looking for help with a site's own connection aren't misled. No address changed.
- Put right: once a page had loaded, its script replaced the full title with the menu's words ("Grid limits"), and Google can
  read the title after the script has run. The full title now stays while that page is showing.
- The example site report's new title appears after the next daily run. Google shows new wording only once it has read the pages again.

## Visible loading notices (29 December 2026)

- Every page that is still loading shows a notice with a turning ring that names what is on its way, and the same ring beside
  the words where the content will appear. Before, it was one line of small grey text, often below the first screen.
- Put right: on 48h forecasts and What needs fixing, figures waiting for data said "Load a day" or "NESO's forecast does not
  cover the whole day yet". They now say they are loading. If the day does not load, no page goes on saying that it is loading.
- Not changed: how long pages take. 48h forecasts' demand model still needs two years of data on each visit.
- Not checked: a real phone, the Windows app.

## Hand-worked tests for the money sums (29 December 2026)

- Thirty money sums were broken on purpose in a copy of the page: the tests noticed 10. Eight new tests cover the other 20,
  each against an answer worked out by hand (list in `CALCULATION_TESTS.md`). Broken again one at a time, all 20 were noticed.
- No figure was found to be wrong, and nothing on the site changed. 310 of 310 tests pass.
- Still open: the tests use made-up data, so they can't tell when a source changes what it sends; page layout in a real
  browser is checked by hand.

## Compare wind farms (31 December 2026)

A page that sets up to four of 145 wind farms (27 GW) side by side for the same dates: size, owner, contract price, metered
output, load factor, wind turned down and what NESO paid, with totals by kind of support and a table of every farm.

- 1 October to 7 December 2026: 13.77 TWh metered. Highest load factor Hornsea 1, 53%; largest share turned down Moray
  East, 86%. 166 farm-days are left out for missing or doubled readings.
- **The Renewables Obligation** covers 92 of the farms, from two files of Ofgem's downloaded by hand (`npm run ro`). Its
  certificates for October and November 2026 came to within 0.3% of the meter readings. What they were worth is an estimate.
- Most wind farms' owners are not in the owner map, so they show as Not mapped.
- `data/windfarms.json` is the copy used until the daily job has run.
- Not checked: a real phone, the Windows app.

## Bill outlook (31 December 2026)

- Asked for by the owner after a call for the government to publish illustrative medium-term bills.
- New: the page (`?p=bills`), its chart, choices, CSV and report, the product `bills`, `data/bills*.csv`, `scripts/build-bills.mjs` and `scripts/sync-bills.mjs`.
- Middle case for 2,500 kWh in 2026/27 money: £894, £1,045, £848, £908, £919, £869. 2031/32 runs from £826 (low) to £958 (high). Sizewell C £12 to £18. Grid constraints £19, highest £62 in 2030/31.
- Cross-check: £1,044 against Ben James's £1,049 for 3,100 kWh in 2030, both in about 2025 prices.
- Changed: BSUoS rates for 2027/28 are NESO's final ones. The film What's wrong still says £50 a year; the note under it says about £77 on the final rates.
- OBR's levies by scheme checked against its spreadsheet (31 December 2026): all agreed to the rounding; its exact figures are now used, and its yearly power under contract.
- Not done: local network charges after March 2028 (nothing published).
