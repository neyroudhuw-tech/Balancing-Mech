# BM Winners

Who got paid to balance the GB grid. A small Windows app that pulls Elexon's public Balancing Mechanism data for any day and shows:

- what NESO paid to turn plant up (offers) and down (bids), by station, lead party, fuel and owner group
- NESO trades by interconnector and counterparty
- stations paid well above the market index, and units running only on NESO's instruction
- owner-group totals over any period, such as winter to date
- a map of where the money went, for a day or a period
- a morning alert when yesterday was expensive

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

## Station locations

`data/locations.csv` gives each station's latitude and longitude. Most rows come from the [Power Station Dictionary](https://github.com/OSUKED/Power-Station-Dictionary) (MIT licence, see `data/locations-LICENSE.txt`). Rows marked `approximate` were placed by hand at the town or substation in the unit's name. After editing it, run `npm run locations`. The coastline is from [Natural Earth](https://www.naturalearthdata.com/) (public domain).
