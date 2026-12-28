# ConstraintIQ: financial data dictionary

WP-023, 21 December 2026. One canonical definition for each money and volume measure the site publishes. The page
implements each one once (`app/index.html`, block "canonical calculations (WP-023)" beside `FIN`); where it is
calculated is in [CALCULATION_REGISTER.md](CALCULATION_REGISTER.md) and the tests that pin it are in
[CALCULATION_TESTS.md](CALCULATION_TESTS.md). The same definitions appear on the site under Data products and specs,
Calculations tab (`CALCS`), and on the Command Centre under "How these money figures are defined" (`FIN`).

General rules:

- **Settled net BM cost.** Elexon's Total System BM Cashflow for the day in its latest billed run (SF or later): the whole system only, shown beside net BM cashflow, never in place of it.
- **Indicative settlement.** Every Balancing Mechanism (BM) figure comes from Elexon's indicative settlement data.
  Later settlement runs (SF, R1 and on) move it.
- **Signs.** A cashflow above zero is money NESO paid the unit. A cashflow below zero is money the unit paid NESO.
- **Payments, not revenue.** Settlement cashflows are payments for balancing actions. They are never called revenue or
  profit. The one exception is batteries, where revenue is built from several named streams (see 7).
- **Two money bases.** The site uses two bases that are never added together:
  - cashflows (Elexon's indicative settlement cashflows), which drive every money total;
  - the settlement stack (accepted volume × price), which is used for prices, volumes and the system-action split.
- **Missing is never zero.** A part that did not load is named as missing and left out, never counted as nothing.

| # | Measure (site label) | Unit | Canonical definition | Function |
|---|---|---|---|---|
| 1 | Gross offer payments | £ | Sum of Elexon's indicative settlement cashflows for accepted offers (units turning up) over the settlement day's half-hours (46, 48 or 50) | `finDay(M).off` (`M.cfOff`, from `compute`) |
| 2 | Gross bid payments | £ | Sum of indicative settlement cashflows for accepted bids (units turning down). Below zero means generators paid NESO, net, to turn down | `finDay(M).bid` (`M.cfBid`) |
| 3 | Net BM cashflow | £ | Gross offer payments + gross bid payments | `finDay(M).net` |
| 3a | NESO trades | £ | NESO's balancing trades outside the BM (Elexon DISBSAD), net. NaN, never 0, when they did not load | `finDay(M).trd` |
| 3b | Balancing Mechanism and trades | £ | Net BM cashflow + NESO trades. When trades did not load it is the BM alone, and every caller says so (`trdOk`). Never called "total" | `finDay(M).bmt` |
| 4 | Total balancing expenditure | £ | NESO's own published daily balancing cost, all categories (energy imbalance, frequency control, positive and negative reserve, constraints, other). Not published until after the day | `ccNesoTot(D)`, `COSTS.d[].tot` |
| 5 | Constraint expenditure | £ | NESO's published constraints category, with NESO's breakdown. ConstraintIQ never calls its own BM sums constraint expenditure: the BM does not label constraint actions. Its own measure is "paid to turn down" (5a) | `COSTS.d[].c[3]` (`COST_CATS` "Constraints"), breakdown `COSTS.d[].k` |
| 5a | Paid to turn down | £ | Bid cashflows above zero (NESO paid). Day: unit basis (each unit's positive bid). Period: station basis, day by day (each station's positive daily bid total), because the day cache holds station totals | `downUnits(units)`; period `down` from the day cache via `downOf` |
| 6 | Generator receipts ("payments received") | £ | Offer cashflows over the span, counted when above zero, plus bids NESO paid for (5a, day by day). Split by equity stake for owner groups | `recvOf(off, down)` |
| 7 | Battery revenue | £ | For a battery in `BATT` over a period: BM net (offers + bids for its own units) + response and reserve (MW × clearing price × hours: 4 h for response EFA blocks, ½ h for quick, slow and balancing reserve; can be below zero) + wholesale estimate (8). Each stream is labelled measured or estimate; a missing stream is shown missing | `brBuild` (`x.total = x.bm + x.anc + x.ws`) |
| 8 | Estimated wholesale revenue | £ | Each battery unit's physical notification (PN) MWh per half-hour (exports above zero, charging below) × the APX market index price for that half-hour. Always marked as an estimate | `brWsDay` |
| 9 | Revenue per MW | £/MW/yr | Battery revenue ÷ export MW (`BATT[k].mw`) × 365 ÷ days in the period. Related measures with their own names (not revenue): payments per MW on League tables (`recvOf` ÷ registered generation capacity, a year's worth); turn-down per MW of storage on Where to build; batteries' BM net per MW for one day on the Command Centre lens | `perMWyr(v, mw, days)` |
| 10 | Accepted volume | MWh | From Elexon's settlement stack: accepted offers (above zero) and bids (below zero), BSAD lines (numeric `id`) and rows with a null `id` left out. Where indicative volumes (DISPTAV) are used instead (Try a battery, wind farms turned down), the most negative of the four data types per half-hour | `compute` (`offVol`, `bidVol`, `spOffV`, `spBidV`), `bidVolCf` |
| 11 | Accepted price | £/MWh | Stack value ÷ stack volume, a volume-weighted average for a unit, station or group. NaN with no volume. Not cashflow ÷ volume, because the two come from different datasets | `accPrice(cost, vol)` |

Related terms already defined in `FIN`:

- **System cost (flagged)**: stack value of actions NESO flagged as system actions. It splits the money and is never
  added to it.
- **Estimated revenue / actual revenue**: estimated revenue is always marked as an estimate. Actual revenue is not
  shown anywhere on the site.
- **× market**: accepted price (11) ÷ the day's volume-weighted market index price.

## Known differences kept on purpose

- **Paid to turn down, day against period (5a).** A loaded day works per unit; a period works per station and day.
  The two differ only when a station's units bid in opposite directions on the same day. On 20 December 2026 they
  were equal: £241k on both bases.
- **The map's "turn down" (profile view).** The map sizes markers by the size of bids in either direction (`|bid|`),
  not by what NESO paid. It shows how much a station was moved, not what it was paid, and the legend says "turn down
  larger". It is not payments received.
- **Owner groups' "offers" in tables.** These are the gross offer cashflows split by stake, and can include negative
  days. They are not receipts (6).

## Change made by WP-023

Owner alerts (WP-021) counted offers above zero day by day. League tables and Two periods side by side counted the
span's offers when above zero. Alerts now use `recvOf` like the others; this is recorded in the site's version
history (`DATA_LOG`). Over the 7 days to 19 December 2026 the two gave the same figure for all 215 stations
(£92.1m), and alert history already stored is unchanged.
