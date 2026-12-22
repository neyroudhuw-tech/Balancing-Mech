# Page-by-page regression testing (WP-031)

Run on 22 December 2026 against the code on `main` after WP-030, with the settlement day 20 December 2026.

## How it was tested

Three layers, each repeatable:

1. **`npm test`**: the jsdom suite (168 tests). It runs the page against fake APIs, so it checks behaviour and sums
   but not layout or CSS. A new test walks every menu page (below).
2. **`node scripts/regress-pages.mjs <folder> [date]`**: every menu page in a real Chromium, on a desktop screen
   (1366 × 900) and a phone (iPhone 13), against the live APIs. It reached each page through the menu, as a visitor
   does, and recorded script errors, failed requests, whether the page is wider than the screen, the visible `h1`,
   charts, tables, buttons, controls without a name, and a screenshot.
3. **`node scripts/regress-actions.mjs <folder> [date]`**: the controls, in Chromium against the live APIs: the day's
   figure against Elexon's own data, date controls, search, a chart's readout, the station table's search, a product
   CSV and filter, the empty states, Elexon refusing every request, the phone menu, and the public copy's permissions
   (Admin hidden, downloads locked) on a host that is not this computer.

The browser scripts need Playwright installed on the machine (it is not a dependency of the app). Requests to the data
sources go through Node, so they keep this computer's certificate checks; set `NODE_USE_ENV_PROXY=1` behind a proxy.

## Results

| Layer | Result |
|---|---|
| Browser, every page, desktop and phone | 40 of 40 page checks pass after the fix below: no page wider than the screen, no control without a name, one visible `h1` |
| Browser, controls | 23 of 23 checks pass |
| jsdom suite | 168 of 168 pass |

### Found and fixed

- **Live grid, League tables and Compare days had no visible page heading.** The CSS that shows only one section in
  those views hid the screen-reader heading (`#viewH`) as well. Fixed; the browser script now fails a page without one.
- **The WP-021 alerts test failed now and then in the full run.** Cause: the fake system warning took a new publish
  time ("90 minutes ago") on every request, so a second check a second later saw a "new" warning. A published warning
  keeps its time, so the fake now does too (`WARN_AT`). Shown by adding a one-second wait: it failed before the fix and
  passes after.

- **Three tests depended on today's date** (asset profiles, one half-hour in detail, the weekly Insights piece). They
  expected the money of the day they were written on (the fake data scales with the day of the month), so they started
  failing on 22 December 2026, and the GitHub Pages job for the WP-030 merge failed with them (the Cloudflare site is
  deployed separately and was not affected). They now work the expected figure out from the loaded day.

### Seen, not a fault in the page

- **Open-Meteo answered 429 "Daily API request limit exceeded"** for some requests. This environment shares its
  outgoing address with other users; the page's retries got every piece through on the third try, and a piece that
  still fails is named in the status line. A first visit asks for about 14 weather requests covering two years and
  seven places, which Open-Meteo counts as several hundred calls; with the free API's limit of 10,000 a day per
  address, a heavy user or a shared office address could reach it. The commercial plan (WP-028) would lift it.
- **SMARD (Germany's live data) and Nord Pool** are not reachable from this environment, so those Europe panels
  showed their "did not load" messages, as designed. They were checked against the real services on 6 December 2026.
- **ENTSO-E** needs each user's own token; none is held here, so Europe's main data was checked with the fake API only
  (last checked live on 7 December 2026).

## Coverage by page

J = the jsdom suite, B = the browser page pass, A = the browser controls pass. A dash means not tested; the reason is
under the table.

| Page | Loading | Navigation | Data | Dates | Filters | Search | Charts | Tables | Exports | Empty | Errors | Mobile | Permissions | Accuracy |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| Command Centre | J B | J B | J A | J A | J | J A | J | J | J | J | J A | B | n/a | J A |
| Live grid | J B | J B | J | J (playback) | J (chips) | n/a | J | J | J | J | J | B | n/a | J |
| Daily settlement | J B | J B | J | J A | J | J A | J A | J A | J | J | J | B | n/a | J |
| 48h forecasts | J B | J B | J | n/a | n/a | n/a | J | J | J | J | J | B | n/a | J |
| What needs fixing | J B | J B | J | J | J (checks) | n/a | J | J | J | J | J | B | n/a | J |
| Where to build | J B | J B | J | J | J | J (place) | J | J | J | J | J | B A | n/a | J |
| Your area | J B | J B | J | n/a | J | J (postcode) | J | J | J | J | J | B | n/a | J |
| Battery revenue | J B | J B | J | J | J | n/a | J | J | J | J A | J | B | n/a | J |
| League tables | J B | J B | J | J | J | J | J | J | J | J A | J | B | n/a | J |
| Europe | J B | J B | J (fake) | J | J | n/a | J | J | J | J | J B | B | J (token) | — |
| Insights | J B | J B | J | n/a | n/a | n/a | J | J | J | J | J | B | n/a | J |
| Balancing and your bill | J B | J B | J | J | J | n/a | n/a | J | — | J | J | B | n/a | J |
| Compare days | J B | J B | J | J | J | n/a | J | J | J | J | J | B | n/a | J |
| Dashboard builder | J B | J B | J | J | J | n/a | J | J | J | J A | J | B | J (key) | J |
| Data products and specs | J B | J B | J | J | J A | J | J | J | J A | J | J | B | J A | J |
| Pro | J B | J B | n/a | n/a | n/a | n/a | n/a | n/a | n/a | J | n/a | B | J | n/a |
| About | J B | J B | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | B | n/a | J (credits) |
| Admin | J B | J B | J | n/a | n/a | J | n/a | J | J | J | J | B | J A | J |

Notes on the dashes:
- Europe accuracy: the real ENTSO-E data needs a token this environment does not have.
- Balancing and your bill exports: the guide has no download; its figures are covered by the WP-016 test.

## Not tested here

- The Windows desktop app itself (tray, notifications, start with Windows, the PDF save dialog, `safeStorage`): it
  needs a Windows machine. The page's desktop paths are tested with stand-ins for `window.bmw`.
- Screen readers and keyboard-only use beyond the checks above (headings, names, chart keys and Escape).
- Browsers other than Chromium (Safari and Firefox).
- Printing a report to PDF from a browser (it opens the browser's print dialog).
