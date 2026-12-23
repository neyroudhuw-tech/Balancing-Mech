# BM Winners

Who got paid to balance the GB grid. A small Windows app that pulls Elexon's public Balancing Mechanism data for any day and shows:

- what NESO paid to turn plant up (offers) and down (bids), by station, lead party, fuel and owner group
- NESO trades by interconnector and counterparty
- stations paid well above the market index, and units running only on NESO's instruction
- owner-group totals over any period, such as winter to date
- the fuel mix each half-hour (gas, nuclear, wind, solar, imports and the rest) with the carbon intensity, and how each fuel's share of the electricity compares with its share of balancing money
- Insights: five short films (silent, with their words written out and the date their figures stop), then short written pieces on what the data shows, with key numbers and a plain commentary, such as who earned what from constraints over the winter by owner group; each can be saved as a report to send on or copied as text
- what households pay: Ofgem's price cap since 2019 (unit rates, standing charges and what the bill pays for), Octopus Energy's Flexible tariff by region against it, and Agile Octopus's half-hourly prices on the day against the system price
- national demand: the day against a typical day of the same kind, an average weekday by season, NESO's day-ahead forecast against a weather-based model of our own, tomorrow's forecast, and whether forecast misses go with dearer balancing
- Forecasts: the demand model opened up, to test changes to it (which inputs, the weather as it happened or as forecast a day ahead, Elexon's solar figures), see where it goes wrong by half-hour, day type, temperature and sunshine, how each input adds up to a forecast, an experiment log and model versions, and a daily track record of forecasts made before the day
- Where to build: for investors and planners, where NESO paid to turn plant down and up by region and station, beside every battery project operating, being built, consented or in planning (from DESNZ's Renewable Energy Planning Database), on a map with the main grid boundaries, with a brief to download
- a map of where the money went, for a day or a period, plus a live view (every 5 minutes) of which units NESO is turning up and down, interconnector flows and how full the main grid boundaries are
- a morning alert when yesterday was expensive
- a plain-English guide for households: how balancing works, how it reaches electricity bills (with a calculator) and why prices rise and fall
- data products: a Data products page lists every chart and table, Great Britain and Europe, with its title and what it covers; each opens its own page with a description of every column, filters (date, time, region, owner, fuel, lead party and more), a preview, downloads of the full detail and the summed-up chart numbers, and "Open in Python": a Jupyter notebook with both tables inside it
- Europe: for every bidding zone in continental Europe, the Nordics, the Baltics and Ireland, one market day's prices, generation by fuel and demand, where prices split between neighbours (a sign of a full link), and for each zone the units that generated, cross-border flows, imbalance prices and power station outages (needs a free ENTSO-E token, see below)
- Battery revenue: what each battery earned over a period, per MW a year, from the Balancing Mechanism, NESO's frequency response and reserve auctions and an estimate of wholesale trading, ranked and added up by owner group, route to market and region (cashflow, not profit; the Capacity Market is not included)
- interactive charts: hover for every series at a point, click a legend entry to show or hide a series, drag to zoom, overlay another measure of the day on the same axis, click a point for the rows behind it, all from the keyboard too
- a Dashboard builder: your own dashboards from any data product (line, bar, stacked, scatter, table or a single number, with your own grouping, filters and sorting), saved by name and exported or imported as JSON; with your own Anthropic API key, Claude can suggest tiles from a plain-English request and write a short neutral commentary on a tile (the key is kept encrypted in the desktop app; in a browser copy it is kept in the browser, not encrypted, and sent only to Anthropic; only descriptions and summed-up figures are sent)
- an Admin page to manage the data behind it: owner groups, station locations and names, BSUoS rates, grid boundaries, caches and the error log

Data comes from the Elexon Insights Solution API (data.elexon.co.uk), which is public and needs no key. Figures are indicative settlement.

## Run it

```
npm install
npm start
```

`npm test` runs the page headless against a fake API. `npm run web` runs the browser copy (below). `npm run dist` builds the Windows installer (run on Windows).

If something goes wrong, right-click the tray icon and choose **Open error log**.

Inter and Space Grotesk are bundled in `app/fonts` under the SIL Open Font License (see the `OFL-*.txt` files there).

## In a browser

The whole app is one page, `app/index.html`, so it also runs in Chrome or any other browser. Two ways:

- **On this computer, with everything:** run `npm run web` and open http://localhost:8787. This serves the page and a small proxy (`proxy.js`) that makes the requests the Europe page can't make from a browser (ENTSO-E, Nord Pool, Energinet and the keyed sources). The page finds the proxy by itself.
- **On the web:** every push to `main` runs the tests and publishes `app/` to GitHub Pages (`.github/workflows/pages.yml`). Turn it on once under the repository's Settings > Pages > Source: GitHub Actions; the address is then https://neyroudhuw-tech.github.io/Balancing-Mech/. GitHub Pages is free only for public repositories (a private one needs a paid plan), and the published site is public. The GB pages, the guide and Belgium, France, Spain and Germany's live data work straight away. For the rest of the Europe page, use the Cloudflare copy below, or paste its address into **Proxy address** on the Europe page.
- **On the web, with everything:** a free Cloudflare Worker (`wrangler.toml`, `worker/index.js`) serves the page and the proxy together, at https://balancing-mech.<your subdomain>.workers.dev. There the page finds the proxy by itself, so only the ENTSO-E token is needed. The Worker is connected to this repository in Cloudflare (Workers Builds), so every push to `main` deploys it; `npx wrangler deploy` at the top of the repo does the same by hand.

In a browser, the ENTSO-E token and the national keys are kept in that browser's storage (not encrypted) and sent with each request to the proxy, which stores nothing and passes each only to its own source. Windows notifications, start with Windows, the error log file and Write to repo stay desktop-only. The Admin page is left out of the public web copies; it is there in the desktop app and with `npm run web`, where its changes are kept in the browser.

### Who is using the Cloudflare copy

The Worker counts page loads without cookies and without adding anything to the page. For each load it keeps the country and a one-way code made from that day's date, the visitor's address and browser, and a secret, so people can be counted per day but the address is never stored and nobody can be followed from day to day. Set the secret once, as any long random text:

```
npx wrangler secret put VISIT_SALT
```

Then, with an API token that can read account analytics (Cloudflare dashboard, My Profile > API Tokens > Create Token, permission Account > Account Analytics > Read) and your account ID:

```
$env:CF_ACCOUNT_ID = "<account id>"
$env:CF_API_TOKEN = "<token>"
npm run visits
```

It prints page loads and unique visitors for each of the last 30 days (`npm run visits -- 7` for a week), loads in the last 5 minutes, and the top countries. Bots and monitoring scripts are counted apart. The GitHub Pages copy and the desktop app are not counted.

## Europe

The Europe page uses the [ENTSO-E Transparency Platform](https://transparency.entsoe.eu/), which needs a free personal security token:

1. Register at transparency.entsoe.eu.
2. Email transparency@entsoe.eu with the subject "Restful API access", giving the email address you registered with.
3. Once they have switched it on, sign in, open My Account Settings and generate a security token.
4. Paste it into the Europe page. It is kept in the app's settings folder (encrypted by Windows) and only sent to ENTSO-E.

Before the token arrives, choosing a zone still shows two things that need no key:

- outage messages from Nord Pool's REMIT platform (which company has which plant or line out, and why), for every zone
- live figures from the national system operator for Denmark (Energinet), Belgium (Elia), France (RTE), Spain (Red Eléctrica) and Germany and Luxembourg (SMARD)

Owner groups for the companies and plants named come from the app's own European owner map (`data/eu-owners.csv`).

Three more sources need a free key of your own, entered on the Europe page under "Keys for national sources". Each key is kept encrypted in the settings folder and only sent to its own source:

- Fingrid (Finland): live generation, consumption, flows and the imbalance price
- TenneT (the Netherlands): imbalance prices per quarter-hour and the automatic reserve in use
- Netztransparenz (Germany): redispatch by power station, meaning which plant the grid operators told to turn up or down, how much and why

ENTSO-E doesn't let web pages call it directly, so it needs the desktop app or the proxy (see In a browser); the same goes for Nord Pool, Energinet and the three keyed sources. Great Britain stays on Elexon and NESO, since ENTSO-E has had no GB data since 2021. The outline of Europe is from Natural Earth (public domain).

## A period against a year earlier

Under "Owners over a period", tick "Against the same days a year earlier" before adding up. The app then loads the same dates a year before and shows, under the owners table, how this period compares, the net cost week by week, what NESO paid stations to turn down and to turn up in each region beside the batteries each region has, and pointers to what would help where (grid, storage, and plant or demand). The map below it can show the main grid boundaries and every battery site. "Download report (HTML)" saves all of it as one page that opens in any browser and can be sent on.

From the command line, the same report against the real Elexon API (it takes a while: about 14 MB a day, twice):

```
npm run report -- 2026-10-01 2026-12-06
```

## Demand and forecasts

The dashboard's demand section loads two years of national demand from Elexon (half-hourly), NESO's day-ahead demand forecast for the last 60 days (as published by noon the day before) and hourly weather from [Open-Meteo](https://open-meteo.com/) (free, no key) for seven points across Great Britain weighted by population, both as it happened and as it was forecast a day ahead. Our own model (v5) fits each half-hour of the day on temperature (with cold snaps), sunshine and the sun's height, cloud in daylight (lighting), wind, Elexon's solar forecast, NESO's own forecasts of rooftop solar and local wind (as published by noon the day before, from NESO's archive), day type, time of year, a trend and recent similar days. It is fitted on the weather as it was forecast the day before, counts recent days and the same time of year in earlier years more, and moves each day by 60% of how far it was out the morning before. It is a benchmark rather than a rival: NESO has weather from over 250 places, its own forecasts of rooftop solar and local wind, and forecasters who adjust it through the day. Beside it is **NESO, corrected**: NESO's forecast plus half of a correction learnt from a year of NESO's own record of its day-ahead forecasts (NESO data portal). Tested day by day on real data to 9 December 2026 with the weather as forecast a day ahead, over 56 days: our model missed by 724 MW a half-hour (v4: 831), NESO by 623 MW and NESO, corrected by 586 MW. In six separate 56-day windows across the year, v5 beat v4 in each and NESO, corrected beat NESO in each.

The **Forecasts** page opens the model up. Choose its inputs (temperature, sunshine, cloud in daylight, NESO's rooftop solar and local wind forecasts, NESO's effective temperature and wind cooling, wind, calendar, recent demand, the week before, and Elexon's solar generation), how much recent days count, whether to correct NESO's forecast instead, and the weather (as it happened, or as Open-Meteo forecast it a day ahead, which is the fair test against NESO), and it is refitted for each of the last 14, 28 or 56 days on the days up to two before and scored against the actual and NESO. It shows where it goes wrong, how each input adds to one half-hour's forecast, and keeps each test in a log in the browser. Over the 28 days to 9 December 2026, with the forecast weather, model v5 missed by 697 MW a half-hour (v4: 827), NESO by 602 MW and NESO, corrected by 567 MW.

A GitHub Actions job (`.github/workflows/forecast.yml`, daily at 13:15 UTC, after NESO's noon forecast) forecasts tomorrow with the dashboard's model and NESO, corrected and records them with NESO's forecast in `forecasts.csv` on the `forecasts` branch, then fills in the actual once Elexon publishes the day. The page reads that file as its track record. Run it by hand with `node scripts/forecast-daily.mjs forecasts.csv`.

Every data product can be downloaded as a Jupyter notebook ("Open in Python"), with the data inside it, so it opens in Jupyter, VS Code or Google Colab with nothing else to fetch.

## Where to build

The **Where to build** page sets where NESO paid to turn plant down (the grid could not carry the power) and up against the battery storage already operating, under construction, consented and in planning in each region and near each station, from DESNZ's Renewable Energy Planning Database (REPD, quarterly, Open Government Licence). It works from a period added up under "Owners over a period" (a winter is best) or the loaded day, and gives turn-down money per MW of storage built or building by region, the stations paid most to turn down with the storage within 20 km, the plant paid most to turn up, and a brief to send on. **Try a battery** replays the period with a battery of your size in a chosen region: half-hour by half-hour it charges from the wind NESO paid to turn down there (from Elexon's turn-down volumes by unit), dearest first, and gives the energy back when no wind there is being turned down. It shows the wind it would have saved, what NESO paid for that turn-down, how often it was full, and the same for seven other sizes. The brief runs that battery in the regions with the most wind turned down, with a day-by-day chart and the other sizes. The map zooms (the + and − buttons, Ctrl + scroll, a double-click or a pinch) and shows each station's and battery project's details on hover. The **sandbox** opens a full-window map where you place your own batteries, flexible demand (such as an electrolyser) or flexible generation, then play back the loaded day half-hour by half-hour: what each would have taken from the wind turned down near it, the energy a battery gives back and the turn-up in England and Wales it could have replaced, and why generation behind a constraint is held off. These are pointers from where the money went, not a network model, and REPD's pipeline is planning status, not connection dates. Refresh it each quarter with `npm run pipeline` then `npm run pipeline:sync`.

## Price cap and tariffs

`data/pricecap.csv` holds Ofgem's price cap for every period since January 2019 (GB average: unit rates, standing charges and the bill split by what it pays for), taken from Ofgem's price cap model. Ofgem announces each new cap in late February, May, August and November and publishes a new "default tariff cap level" workbook on [its price cap page](https://www.ofgem.gov.uk/energy-regulation/domestic-and-non-domestic/energy-pricing-rules/energy-price-cap/energy-price-cap-default-tariff-levels). Download it, then:

```
npm run pricecap -- <default-tariff-cap-level.xlsx> <its URL>
npm run pricecap:sync
```

Octopus Energy's tariffs come live from its public API (api.octopus.energy, no key). Octopus is the only large supplier that publishes its tariffs as open data.

## Owner mapping

`data/owners.csv` maps each station to its owner groups and equity stakes, with a source for each. After editing it, run `npm run owners` to update the app.

## Admin page

The **Admin** tab edits owner groups and stakes, station locations (click the map to place one), station names, the BSUoS rates used by the guide and the grid boundaries on the live map. It also checks the data, shows coverage, clears caches and shows the error log.

Changes apply straight away and are kept on this computer (`overrides.json` in the settings folder, or the browser's storage). Export and Import move them between computers. When the app runs from source (`npm start`), **Write to repo** puts them into `data/owners.csv`, `data/locations.csv` and `data/config.json` and runs the sync scripts; then run `npm test` and commit.

## Station locations

`data/locations.csv` gives each station's latitude and longitude. Most rows come from the [Power Station Dictionary](https://github.com/OSUKED/Power-Station-Dictionary) (MIT licence, see `data/locations-LICENSE.txt`). Rows marked `approximate` were placed by hand at the town or substation in the unit's name. After editing it, run `npm run locations`. The coastline is from [Natural Earth](https://www.naturalearthdata.com/) (public domain).

## Batteries

`data/batteries.csv` lists every battery in the Balancing Mechanism with its power rating, linked where possible to its site, operator and planning status in the government's [Renewable Energy Planning Database](https://www.gov.uk/government/publications/renewable-energy-planning-database-quarterly-extract) (Open Government Licence v3.0) and to its grid connection in NESO's [TEC register](https://www.neso.energy/data-portal/transmission-entry-capacity-tec-register). The registers share no ID with Elexon, so links are matched by name, size and region; `data/batteries-review.csv` records links checked by hand. `npm run batteries` downloads the latest registers and re-links; `npm run batteries:sync` updates the app. See `data/batteries-SOURCES.txt`.
