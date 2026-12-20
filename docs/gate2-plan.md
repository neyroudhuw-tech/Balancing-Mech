# Gate 2 Phase 2 pause and the paid tier: audit and plan

18 December 2026. Website only (constraintiq.uk); nothing here touches `main.js`, `preload.js` or the tray.

## How the site is built (what the plan has to fit)

- One page, `app/index.html`: HTML, CSS and JS inline, no build step. Pages are `<main id="pg…">` blocks switched by `showPage(p)`; the menu is `#pgTabs`; `data-pg-go="<page>"` on any button opens a page.
- Links: `urlState()` / `syncUrl()` write `?p=<page>&date=…` and a few page settings; the start-up reader takes them back. Page ids are `siting` (Where to build), `battrev`, `evidence`, `area` and so on, not `wheretobuild`.
- Maps: hand-drawn SVG. Where to build's map is `sitMapSvg(X, layers, colours, {vb, z, tips})` with `wireZoom`; layers are chips remembered as `bmw_sit`. Regions are the 14 GSP groups (`SHAPES.R`), boundaries are `BOUNDS`.
- Data: Elexon and NESO are fetched by the browser on demand; reference data is built offline into blocks in the page (`PIPE` from REPD, `BATT` from Elexon, REPD and the TEC register, `AREA`, `SHAPES`, `CFG`). The daily job saves day snapshots to the `snapshots` branch, which the Worker serves.
- Themes: light by default, `data-theme` on `<html>` with Light, Dark or Auto, colours on CSS variables (`--ink`, `--card`, `--offer`, `--bid`, `--q0`…`--q5`). Canvas drawing reads them with `cssCol`.
- Images: every interactive chart already has Copy image and Copy citation (`chartImage`, `chartCite`), with constraintiq.uk at the foot.

## Phase 1

| Task | Files | What |
|---|---|---|
| 1.1 Banner | `app/index.html` | `#newsG2` above the lens chips on the dashboard: what was paused (from NESO's connections reform timeline, 18 Dec 2026), links to Where to build's curtailed wind farms, Battery revenue and the briefing card. Dismissed with ×, remembered as `bmw_news_g2`; stops showing after 31 March 2027. No network calls. |
| 1.2 Queue vs constraints | `scripts/build-tec.mjs` (new), `data/tec-queue.csv` (new), `scripts/sync-tec.mjs` (new), `app/index.html` | Built (see "How the two questions were settled" below). A build script like `build-pipeline.mjs` turns NESO's TEC register into a block in the page (`TEC:BEGIN`…`TEC:END`); Where to build gets window and technology chips (`?p=siting&view=gate2&window=2031-2035&tech=wind`) and a card per area: queued MW against turn-down paid. |
| 1.3 Curtailed wind farms | `app/index.html` | On Where to build (`#sitCurt`): transmission-connected wind farms paid most to turn down in the period, with Elexon's accepted bid volumes worked out on request (GWh turned down, £ NESO paid, £/MWh, share of half-hours turned down) and a co-location score (0–100) whose formula is on the page. The stations are already on the map as turn-down circles. |
| 1.4 Briefing card | `app/index.html` | A first card on What needs fixing: what is paused and what isn't, the 12-month constraint cost worked out from NESO's data (not a quoted figure), and what it may mean for operating batteries, with links. |
| 1.5 Copy as image | `app/index.html` | `tableImage`: any table with `data-cardimg` can be copied as a PNG (title, the table, the source line), in the current theme. On the curtailed wind farms, the region table and Battery revenue's ranking. Charts keep their Copy image. |

### Changed from the package, and why

- Wording is neutral, as the rest of the site: the banner says what was paused and links to the data, not "why DESNZ hit the brakes". Ministers cited the queue and costs; the data shows where the constraint money goes, not why a policy was made.
- The Connections Accelerator Service pause is left out until it is confirmed from an official source; NESO's timeline confirms only the Phase 2 offers and that no next window will be announced during the review.
- "£1.9bn" is not hard-coded: the card works out the last 12 months' constraint cost from NESO's own data on the day it is read.
- "Reduced fleet cannibalisation" is a forecast the data can't support; the card says what operating batteries earn now and that fewer post-2030 connections could mean less new competition, as a possibility.
- "Skipped-battery detection" (listed as a paid analytic) is not built: the site's rule is never to call a battery skipped, since the data can't show a battery was free and passed over.
- 12 months: the curtailed wind table uses the period added up under Owners over a period (up to 184 days; a winter is best), because the volumes come from Elexon per day in the browser. A full year would come from the daily job instead (see Phase 2).

## Phase 2 as built (December 2026)

- 20 December 2026: set to "coming soon". The page announces Pro and what it is planned to include; the Stripe routes, keys and terms of sale were taken out (they are in commit 92fa16a if wanted later). The watchlist (three stations) and Europe staying out of paid downloads were kept.

- Built: Stripe Checkout and signed keys in the Worker (`worker/pay.mjs`, no database, no webhook: Stripe is asked when a key is claimed or renewed), the Pro page, the unlocks and notes by each cap and on the locked downloads, the watchlist (three free), terms of sale and the payments paragraph in Privacy. All of it stays dormant until the Worker's secrets are set.
- Changed from the plan: no Stripe webhook (the key expires a few days after the paid period and is renewed against Stripe, so a cancelled subscription simply stops renewing); Europe's downloads stay out of Pro; the siting dossier stays free (the brief already exists); Team is "email us" (seats can't be enforced with keys kept in the browser).
- Not built: cloud alerts (a KV store of webhooks is personal data and changes the privacy promise), seats.

## Phase 2 (the original plan)

| Task | Files | What |
|---|---|---|
| 2.1 Upgrade prompts | `app/index.html` | A one-line note by the caps that already exist (Compare days 31, Owners 184, Battery revenue 92 days) and on the locked downloads. |
| 2.1 Cloud alerts | `worker/alerts.mjs` (new), `wrangler.toml` (cron trigger, a KV or D1 binding) | A scheduled Worker that checks thresholds and posts to Slack or Teams webhooks or sends email. Needs storage for each subscriber's webhook, which is personal data: the About page and the privacy promise change. |
| 2.1 Watchlist | `app/index.html` | Star up to 3 stations or owner groups in localStorage; more with a key. |
| 2.1 Siting dossier | `app/index.html` | Builds on `sitReport` and `arReport`, which already exist (free today). |
| 2.2 Licence key | `worker/licence.mjs` (new), `wrangler.toml` (secret `LICENCE_KEY`) | Stripe Checkout, then a Stripe webhook to the Worker, which signs a key (Ed25519 or HMAC) the page keeps in localStorage. The page checks the signature itself with the public key, so free visitors make no extra calls. |

### Before charging anyone

- Open-Meteo's free API is for non-commercial use: a paid site needs its paid plan (the demand model and forecasts use it).
- ENTSO-E prices, load, generation and outages can't be republished without the owners' agreement; keep Europe out of paid exports.
- Nord Pool, Octopus, Elia, RTE, REE, TenneT and Netztransparenz terms are not settled (see CLAUDE.md, Source terms).
- Elexon's licence allows commercial use with its credit and no suggestion of endorsement; NESO's Open Licence likewise.
- Stripe needs a business account and terms of sale, a refund policy and VAT handling; the About page's privacy section would need a payments section (Stripe sees the customer, the site keeps only the key).
- Cloud alerts and seats mean keeping customers' details, which ends "we keep nothing about you" for paying users.

## How the two questions for 1.2 were settled

- Phase: the register's `Gate` column does not mark Phase 1 or 2, so the queue is split by connection date (by 2030, 2031 to 2035, 2036 on) and the register's Gate figure is shown beside it. The page never says which projects are frozen.
- Location: three areas by transmission owner (SHET, SPT, NGET), which are North Scotland, South Scotland, and England and Wales: the same split the constraint money uses. A substation lookup to the 14 regions is a later job.

## The TEC register

There is no local TEC file: `build-batteries.mjs` downloads the latest from NESO's data portal (`transmission-entry-capacity-tec-register`). The 17 December 2026 edition has 2,195 rows and these columns:

`Project Name, Customer Name, Connection Site, Stage, MW Connected, MW Increase / Decrease, Cumulative Total Capacity (MW), MW Effective From, Project Status, Agreement Type, HOST TO, Plant Type, Project ID, Project Number, Gate`

- `Gate` is `1` (1,004 rows), `2` (192) or blank (999). Nothing says Phase 1 or Phase 2.
- `MW Effective From` is a date (dd/mm/yyyy); `Plant Type` can list several technologies (`Energy Storage System;PV Array (Photo Voltaic/solar)`).
- There is no location: only `Connection Site` (1,259 different substation names) and `HOST TO` (SHET, SPT, NGET, OFTO).
