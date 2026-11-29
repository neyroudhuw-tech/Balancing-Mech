# BM Winners

Who got paid to balance the GB grid. A small Windows app that pulls Elexon's public Balancing Mechanism data for any day and shows:

- what NESO paid to turn plant up (offers) and down (bids), by station, lead party, fuel and owner group
- NESO trades by interconnector and counterparty
- stations paid well above the market index, and units running only on NESO's instruction
- owner-group totals over any period, such as winter to date
- a map of where the money went, for a day or a period, plus a live view (every 5 minutes) of which units NESO is turning up and down, interconnector flows and how full the main grid boundaries are
- a morning alert when yesterday was expensive
- a plain-English guide for households: how balancing works, how it reaches electricity bills (with a calculator) and why prices rise and fall
- data products: each chart and table has its own page, reached from the left-hand menu, with a description of every column, filters (date, time, region, owner, fuel, lead party and more), a preview, and downloads of the full detail and the summed-up chart numbers
- an Admin page to manage the data behind it: owner groups, station locations and names, BSUoS rates, grid boundaries, caches and the error log

Data comes from the Elexon Insights Solution API (data.elexon.co.uk), which is public and needs no key. Figures are indicative settlement.

## Run it

```
npm install
npm start
```

`npm test` runs the page headless against a fake API. `npm run dist` builds the Windows installer (run on Windows).

If something goes wrong, right-click the tray icon and choose **Open error log**.

Inter and Space Grotesk are bundled in `app/fonts` under the SIL Open Font License (see the `OFL-*.txt` files there).

## Owner mapping

`data/owners.csv` maps each station to its owner groups and equity stakes, with a source for each. After editing it, run `npm run owners` to update the app.

## Admin page

The **Admin** tab edits owner groups and stakes, station locations (click the map to place one), station names, the BSUoS rates used by the guide and the grid boundaries on the live map. It also checks the data, shows coverage, clears caches and shows the error log.

Changes apply straight away and are kept on this computer (`overrides.json` in the settings folder, or the browser's storage). Export and Import move them between computers. When the app runs from source (`npm start`), **Write to repo** puts them into `data/owners.csv`, `data/locations.csv` and `data/config.json` and runs the sync scripts; then run `npm test` and commit.

## Station locations

`data/locations.csv` gives each station's latitude and longitude. Most rows come from the [Power Station Dictionary](https://github.com/OSUKED/Power-Station-Dictionary) (MIT licence, see `data/locations-LICENSE.txt`). Rows marked `approximate` were placed by hand at the town or substation in the unit's name. After editing it, run `npm run locations`. The coastline is from [Natural Earth](https://www.naturalearthdata.com/) (public domain).

## Batteries

`data/batteries.csv` lists every battery in the Balancing Mechanism with its power rating, linked where possible to its site, operator and planning status in the government's [Renewable Energy Planning Database](https://www.gov.uk/government/publications/renewable-energy-planning-database-quarterly-extract) (Open Government Licence v3.0) and to its grid connection in NESO's [TEC register](https://www.neso.energy/data-portal/transmission-entry-capacity-tec-register). The registers share no ID with Elexon, so links are matched by name, size and region; `data/batteries-review.csv` records links checked by hand. `npm run batteries` downloads the latest registers and re-links; `npm run batteries:sync` updates the app. See `data/batteries-SOURCES.txt`.
