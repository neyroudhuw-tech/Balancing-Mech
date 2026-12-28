# Data quality and provenance (WP-024)

How ConstraintIQ says what kind of figure it is showing and where it came from. The code is in `app/index.html`
(`DQ`, `DS_ST`, `PROD_DQ`, `prodDq`, `dqRec`, `dqHtml`); the tests are the headless "data status labels (WP-024)" and "mapped owners" tests.

## The eight labels

| Label | Meaning | Examples |
|---|---|---|
| ACTUAL | Recorded or published by the source for something that has happened, used as published. | NESO's daily balancing costs, metered generation by fuel (FUELHH), demand outturn, auction results, REPD, the TEC register, the price cap |
| INDICATIVE | From an early settlement run: later runs (SF, R1 and on) will revise it. | Every Balancing Mechanism money figure (cashflows), the acceptance stack, system prices, saved daily snapshots |
| ESTIMATED | Worked out from other data or a model, not measured or published as such. | Battery revenue's wholesale stream, Elexon's solar estimate, carbon intensity, past weather |
| FORECAST | Published before the event (a forecast or a plan); not an outturn. | Demand, wind and solar forecasts, de-rated margins, boundary forecasts, physical notifications, draft BSUoS rates |
| MAPPED | Joined to the figures by ConstraintIQ: owner groups come from its owner map, not from Elexon or NESO. | Owner groups, with how they were mapped (checked, by lead party, or from a name) |
| SETTLED | A total Elexon has settled and companies are billed on (run SF or later). | The whole system's net Balancing Mechanism cost, by day. Never a station or an owner |
| INFERRED | Deduced by ConstraintIQ from a rule, not recorded by any source. | Owner groups taken from a lead party's name, transmission units' regions, REPD projects' regions |
| UNVERIFIED | Recorded, but not checked against a source. | Owner map rows by lead party, approximate station sites |

A label is never a score. A dataset or product carries every label its records can carry.

## Where the labels appear

- **Datasets** (Data products, Datasets tab): each dataset's labels with the reason (`DS_ST`), a legend of all eight
  (`dqLegend`, `#dqLeg`), and `data_status_labels` in the register CSV.
- **Data products**: the product page's "Data status" row (its datasets' labels plus `PROD_DQ`), `provenance.status`
  in the schema JSON, and `# Data status:` in every product CSV.
- **Reports**: the facts box of every report (`repStd`) gives the labels of the datasets it names.
- **Records** (`dqHtml`, "About this data"): the loaded day (Command Centre status), NESO's balancing costs and the
  next 48 hours.
- **Figures**: ownership (station table, owner detail, asset profile), approximate sites, battery revenue's streams,
  forecast cards.
- **Headline owner figures** (`ownMapTag`): one MAPPED label for each figure or table on Home, the Command Centre, the
  station and owner tables, League tables and the asset profile, with the share of the money whose owner was checked
  against a source. The hover text gives the rest (by lead party, from a name, no owner mapped). Owner CSVs carry the
  label in `# Data status:` and the same words in a note (`ownMeta`).

## Record metadata

`dqRec({src, srcAt, ingAt, st, conf, tx, lim})`:

| Field | Meaning | Loaded day | NESO costs | Next 48 hours |
|---|---|---|---|---|
| Source | Who published it, which datasets | Elexon Insights | NESO data portal, Elexon demand | NESO and Elexon forecasts |
| Source timestamp | The source's own time | Latest `createdDateTime` in the stack and cashflows | Not given by NESO's datastore, so none is claimed | Latest publish time of the forecasts |
| Fetched | When this browser or the desktop app fetched it (`M.got`, `COSTS.got`, `F48.at`) | ✓ | ✓ | ✓ |
| Data status | Labels | INDICATIVE | ACTUAL (FORECAST while the BSUoS rate in force is not final) | FORECAST, ACTUAL (warnings) |
| Confidence | Only where the data carries a scheme | none | none | none |
| Transformation | What the page does to it | ✓ | ✓ | ✓ |
| Known limitations | What it can't show, plus parts that did not load | ✓ | ✓ | ✓ |

## Confidence

ConstraintIQ shows a confidence level only where the data carries one of its own:

- **Ownership** (`OWN_CONF`): verified (checked against a source; MAPPED only), high (in the owner map by lead
  party: UNVERIFIED), inferred (lead-party name rule: INFERRED), unmapped.
- **Location**: site, or approximate (UNVERIFIED).
- **Battery links**: reviewed or confident reach the app; probable links are not used.
- **Market checks**: each record's `conf`.
- **Site assessment**: each part's completeness and confidence (`Q`).

Everything else says "No confidence level: the source gives none, and ConstraintIQ does not assign one".

## Adding a source or product

A new dataset needs a `DS_ST` entry (the test fails without one); a product that works out an estimate or inference
of its own adds it to `PROD_DQ`. A change to labels needs a `DATA_LOG` row. How we check figures lists every estimated or
inferred dataset and product from these two, so a new one appears there by itself.
