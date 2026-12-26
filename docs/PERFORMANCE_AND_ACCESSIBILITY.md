# Performance and accessibility (WP-033)

Checked on 22 December 2026, in Chromium (Playwright) against the live Elexon, NESO, Carbon Intensity, Octopus and Open-Meteo APIs, for the settlement day 20 December 2026. The script is `scripts/regress-a11y.mjs`; the headless test is `accessibility (WP-033)` in `test/headless.test.mjs`.

```
node scripts/regress-a11y.mjs <out folder> [date]     # needs Playwright on the machine; writes results.json and summary.md
```

`axe-core` (4.14.1) is a devDependency, used only by the tests and the script. Nothing was added to the page that visitors load.

## What was checked

| Area | How |
|---|---|
| Accessibility rules | axe-core, WCAG 2.0, 2.1 and 2.2 A and AA plus best practice, on every menu page: desktop (1366 × 900) light and dark, tablet (iPad), phone (iPhone 13) |
| Tablet layout | page wider than the screen, and which elements stick out |
| Load speed | the day's load time, long tasks (over 50 ms) on the first load, DOM size |
| Repeated navigation | five rounds of 13 pages through the menu: JavaScript heap after garbage collection, DOM nodes, event listeners; then Back through history |
| Large data | Compare days, last 30 days (about 7 MB of cashflows a day) |
| Slow APIs | every outside request held 4 s: what the page says, whether the menu still answers |
| Failed APIs | Elexon answering 503 to everything; NESO answering 503 to everything |
| Refresh | reload on Where to build with a lens chosen |
| Session recovery | a new browser session from the saved state (localStorage and IndexedDB) |
| Keyboard | first Tab stop, the skip link, 60 Tab stops each with a visible focus ring, a chart (arrows, Enter, Escape), an asset profile (Enter, Escape returns focus) |
| Chart readability | every SVG text in the charts on three pages, light and dark: size on screen and contrast against its card |

## What the first run found, and what changed

| Found | Change |
|---|---|
| No skip link; the dashboard was not a landmark | "Skip to content" is the first Tab stop (`#skipLink`) and focuses the page that is showing; `#pgData` has `role="main"` (every other page was already a `main`) |
| White text on `--green` (#00a862) is 3.1:1 (primary buttons, the current page's menu icon, the locked-downloads button) | `--greenD` (#007a47, 5.4:1) behind white text; `--green` stays for fills and rings |
| Boundary pills over their limit had orange text on white (2.9:1) | the words use `--crit-ink`; the colour stays on the border |
| Interactive chart boxes carried `aria-label` with no role | `icWire` gives them `role="group"` and `aria-roledescription="chart"` (removed again when a chart has no points) |
| Two chart drawers left their SVG unnamed | the label falls back to `data-iclabel`, then "Chart" |
| The station lists beside the maps and Admin's lists were `<li role="button">` in an `<ol>` | `role="listbox"` with `role="option"` and `aria-selected` |
| Tables with empty header cells (bars, actions, row labels; Pro's feature column) | visually hidden words (`<span class="vh">`), or a visible "Feature" |
| A scrolling table with nothing focusable in it could not be scrolled from the keyboard | `scrollStops` (after each change to the page) gives such a box a Tab stop, `role="region"` and a name from the nearest heading (`scrollName`, numbered when two match) |
| Header search and other search forms shared a landmark name | `#qBox` is "Site search" |
| The dashboard's footer counted as a page footer inside the main landmark | it is a labelled group, "Notes on these figures" |
| Pro and Admin jumped from `h1` to `h3`; Forecasts had no `h1` while the model fitted | Pro's heading is an `h2`; each Admin tab starts with a hidden `h2`; Forecasts writes its heading before the fitting note |
| Closing an asset profile lost focus when the page had redrawn the button that opened it | `closeAsset` focuses the redrawn button for the same station |
| Links and other focusable elements had no focus ring of their own | `:where(a,[tabindex],summary):focus-visible` gets a 3 px ring in `--link`; existing rings are unchanged |

## Results after the changes

From the second run (`/tmp/a11y2`, 22 December 2026), the same script and date:

- **axe-core**: no violations on any of the 56 page checks (20 pages on desktop, 20 on the phone, 8 in the dark theme, 8 on the tablet). No page errors.
- **Tablet**: none of the 8 pages checked is wider than the screen.
- **Load**: the day loaded in 4.9 s. The first load had 2 long tasks, the longest 125 ms; 5,746 elements.
- **Repeated navigation**: heap after garbage collection 11.2 MB at the start, then 17.0, 15.6, 19.2, 20.9 and 20.1 MB after each round; DOM nodes steady at 20,522 from the second round; listeners steady (296). The rise in the first round is pages being drawn for the first time; it does not grow after that. Back stepped through six pages, one page each.
- **Compare days, 30 days**: 31.7 s with nothing cached, 30 rows, "Compared 30 days.", no long tasks.
- **Slow APIs** (4 s on every request): the status line said "Fetching Sun, 20 Dec 2026 from Elexon…", the menu answered in 35 ms and the guide opened while the day was loading; the day finished after 70.7 s and the placeholders went.
- **Elexon failing**: "Could not load Sun, 20 Dec 2026: HTTP 503 for /reference/bmunits/all. Check your connection, or try an earlier date." in the status line and the Command Centre's status; no £0 figures; no page errors.
- **NESO failing**: the day loaded from Elexon, and the status named "boundary forecasts did not load"; no page errors.
- **Reload**: Where to build with the Assets lens came back the same.
- **New session from the saved state**: Where to build and the Assets lens came back. The date was the latest settled day (21 December), not the one viewed before, because the date is kept in the address, not in storage.
- **Keyboard**: the first Tab stop is the skip link and it goes to the dashboard; all 60 Tab stops after it had a visible focus ring and were on screen; a chart answered the arrow keys (readout), Enter (the rows behind the point) and Escape (closed); an asset profile opened with focus inside it, and Escape gave focus back to the station's button.
- **Charts**: on the Daily settlement and Forecasts pages, 182 chart texts, none under 10 px on screen; lowest contrast 5.9:1 light and 6.9:1 dark. Battery revenue had no chart drawn (nothing added up), so it was not measured.

## What was not checked

- A real screen reader (NVDA, JAWS, VoiceOver). axe-core checks the markup screen readers rely on; it does not listen.
- Contrast of chart lines and marks against each other (axe and the script check text only). The series colours (`--offer`, `--bid`, the fuel colours) are not used for text, as the design system already says.
- Owners over a period and Battery revenue over their longest periods (184 and 92 days) against the live API; Compare days at 30 days stands in for large data.
- Europe with an ENTSO-E token (none here), and the two Europe sources this environment cannot reach (SMARD, Nord Pool).
- The desktop app on Windows, and Safari and Firefox.
- Long tasks were measured in headless Chromium on this machine; a slower computer will see longer ones.

## Keeping it

- The headless `accessibility (WP-033)` test draws every menu page, then runs the axe rules that jsdom can judge without layout (ARIA, names, lists, tables, landmarks, headings) on all of them at once, and checks the skip link, the landmarks, the darker green, named chart pictures, table headers and that no list item is a button. Colour contrast, scrolling and focus rings need a real browser: run `scripts/regress-a11y.mjs`, whole or by part (`axe-desktop`, `axe-dark`, `axe-tablet`, `axe-phone`, `perf`, `slow`, `failed`, `reload`, `keys`).
- White text goes on `--greenD`, never `--green`. A new table column with no heading gets `<span class="vh">` words. A new chart drawer names its SVG. A new list of choices is a listbox of options or a list of buttons, never `li role=button`.
