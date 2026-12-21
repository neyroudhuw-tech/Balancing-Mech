# ConstraintIQ: route inventory (WP-001)

Audited at commit `a61d868`. Every in-page route below was opened in headless Chromium against `npm run web`
during the audit; the "Checked" column records what was seen.

## 1. How in-page routing works

- One page, `app/index.html`. The page shown is chosen by `?p=<key>` (read once at start-up, line ~8200) and
  then by `showPage(p)` (line 5465) and `go(key)`.
- URL keys differ from internal page ids in two places (`URL_PAGE`, `PAGE_URL`): `batteries` ↔ `battrev`,
  `data` ↔ `products`. The dashboard's five views (`DVIEWS`) are routes of their own.
- `navKey()` maps the current page back to its URL key; `syncUrl()` writes the address (`replaceState`, or
  `pushState` after a menu click). `popstate` handles Back and Forward.
- The Command Centre leaves `p` out (`?p=overview` still works). An unknown `p` falls back to the Command Centre.
- With no query and nothing remembered, the page opens on Home. Without `p` but with dashboard keys (`date`, `flag`,
  `thr`, `map`, `st`, `lens`, `tab`) it opens the Command Centre. Otherwise the last page (`bmw_page`) reopens.

## 2. In-page routes (`?p=`)

| `?p=` | Menu label (group) | Internal page / view | Container (line) | Main renderer | Checked |
|---|---|---|---|---|---|
| `home` (or no query on first visit) | Home | `home` | `#pgHome` (1316) | `renderHome` (7008) | Opens Home; title "ConstraintIQ: GB electricity constraint intelligence" |
| `overview` (or `p` omitted) | Command Centre (Constraint intelligence) | `data` / `overview` | `#pgData` (766) | `renderCC` (7072), `renderAll` (2706) | Opens; address drops `p` |
| `live` | Live grid | `data` / `live` | `#pgData` | `renderMap`, `loadLive` (1967) | Opens; forces `map=live` |
| `day` | Daily settlement | `data` / `day` | `#pgData` | `renderAll` | Opens |
| `forecasts` | 48h forecasts | `forecasts` | `#pgForecasts` (1212) | `renderForecasts` (3606) | Opens |
| `owners` | League tables | `data` / `owners` | `#pgData` (`#ownSec`) | `renderOwn` (5205), `ownAuto` (5196) | Opens |
| `compare` | Compare days | `data` / `compare` | `#pgData` (`#cmpSec`) | `cmpAuto` (5132) | Opens |
| `evidence` | What needs fixing | `evidence` | `#pgEvidence` (1322) | `renderEvidence` (4805) | Opens |
| `siting` | Where to build (Market opportunities) | `siting` | `#pgSiting` (1218) | `renderSiting` (4088) | Opens |
| `batteries` (alias `battrev`) | Battery revenue | `battrev` | `#pgBattRev` (1224) | `renderBr` (7357) | Both open; `battrev` is rewritten to `batteries` |
| `area` | Your area | `area` | `#pgArea` (1221) | `renderArea` (4511) | Opens |
| `europe` | Europe: one market day | `europe` | `#pgEurope` (1325) | `openEurope`, `loadEurope` (6003) | Opens; adds `zone=` |
| `guide` | Balancing and your bill (Grid explained) | `guide` | `#pgGuide` (1035) | `renderGuide` (5523) | Opens |
| `insights` | Insights | `insights` | `#pgInsights` (1215) | `renderInsights` (3876) | Opens; writes `ins=` (empty when no piece chosen yet) |
| `builder` | Dashboard builder (Workspace and tools) | `builder` | `#pgBuild` (1379) | `renderBuilder` (7576) | Opens |
| `data` (alias `products`) | Data products and specs | `products` | `#pgProducts` (1373) | `renderCatalog` (7210) | Opens; 40 product cards in 4 groups |
| `product` | (one data product; no menu item) | `product` | `#pgProduct` (1376) | `renderProduct` (6891) | Opens the last product (`bmw_prod`, default `rank`) |
| `pro` | Pro (footer) | `pro` | `#pgPro` (1319) | `renderPro` (6936) | Opens |
| `about` | About (footer) | `about` | `#pgAbout` (1241) | static plus `[data-contact]` fill | Opens |
| `admin` | Admin (footer, only where `ADMIN_ON`) | `admin` | `#pgAdmin` (1192) | `openAdmin` (8561) | By design never reopened at start-up, so a direct `?p=admin` link opens the Command Centre even on localhost; reached from the menu |
| anything else | n/a | `data` / `overview` | | | Falls back to Command Centre |

Other entry points that are not `?p=` routes:

- The **Specification** download (`#specBtn`, `specDoc` 7935) in the footer.
- The **morning alert / desktop app** dialog (`#alertsBtn`, `alertsOpen`) in the header.
- The **Sandbox** full-window dialog on Where to build (`openSbx`).
- The **map full-window** mode (`setMax`).

## 3. Query parameters (shareable state)

Written by `urlState` (8177), read at start-up (~8200). All must be preserved by WP-002 onwards.

| Key | Pages | Meaning | Validation on read |
|---|---|---|---|
| `p` | all | Page or dashboard view | Unknown → Command Centre |
| `date` | all | Settlement date | `YYYY-MM-DD`, 2016-01-01 to today |
| `flag` (old `thr`) | dashboard | × market flag threshold (default 5, omitted) | 1–50 |
| `tab` | Command Centre | Explorer tab (`cost` default, omitted; `units`, `batteries`, `bids`, `trades`, `system`) | `CC_TABS` |
| `map` | dashboard | Day map tab (`pro` default, omitted; `off`, `bid`, `net`, `live`) | `MAPV` keys |
| `st` | dashboard | Selected station on the day map (e.g. `st:SEAB`) | Held in `URLSEL` until the map draws |
| `lens` | dashboard | Lens (`all` default; `trading`, `assets`, `policy`, `bill`) | `LENSES` |
| `prod` | product | Data product id | `PRODUCTS` |
| `owner` | product | Owner filter | free text (120 chars) |
| `area` | area | Council name | `AREA.A` |
| `ins` | insights | Insight piece (`constraints`, `costs`, `day`, `demand`) | `INS_PIECES` |
| `view=gate2`, `window`, `tech` | siting | Connection queue view and chips | `G2_W`, `G2_T` |
| `zone` | europe | Bidding zone id | `EUZ` |

## 4. Server routes (Cloudflare Worker, constraintiq.uk)

Defined in `worker/visits.mjs#route` and `worker/pages.mjs`.

| Route | Method | Handler | Returns |
|---|---|---|---|
| `/`, `/index.html` | GET | `route` → `env.ASSETS` (Worker runs first to count the load; `og:` tags rewritten by `withPreview`) | The app |
| other static files (`/fonts/*`, `/og.png`) | GET | `env.ASSETS` directly | Files from `app/` |
| `/day`, `/day/` | GET | `pages.mjs` | Latest saved day page (HTML) |
| `/day/<YYYY-MM-DD>` | GET | `pages.mjs` | One day page |
| `/og/day/<YYYY-MM-DD>.png` | GET | `pages.mjs` | Day preview card (site card if none) |
| `/station/<key>` | GET | `pages.mjs` | Station this winter, day by day |
| `/league`, `/league/` | GET | `pages.mjs` | League tables this winter |
| `/sitemap.xml` | GET | `pages.mjs` | Sitemap |
| `/rss.xml`, `/feed.xml` | GET | `pages.mjs` | Last 30 days |
| `/data/index.json` | GET | `pages.mjs` | Saved days' headlines (used by the dashboard brief) |
| `/robots.txt` | GET | `pages.mjs` | Disallows `/proxy/` |
| `/proxy/ping` | GET/POST | `proxy.handle` | `{ok, v}` (never rate-limited) |
| `/proxy/entsoe` | POST | `proxy.handle` → `europe.query` | ENTSO-E documents (user's token in body) |
| `/proxy/open` | POST | `proxy.handle` → `europe.openJson` | Energinet, Nord Pool |
| `/proxy/keyed` | POST | `proxy.handle` → `europe.keyedFetcher` | Fingrid, TenneT, Netztransparenz (user's key in body) |

`npm run web` (`scripts/serve.mjs`) serves `app/` and `/proxy/*` on localhost:8787 but not the daily pages.

## 5. Desktop IPC channels (`main.js`, exposed by `preload.js`)

`bmw:show`, `bmw:getLogin`, `bmw:setLogin`, `bmw:version`, `bmw:log`, `bmw:adminLoad`, `bmw:adminSave`,
`bmw:repoStatus`, `bmw:repoRead`, `bmw:repoWrite`, `bmw:readLog`, `bmw:clearLog`, `bmw:openLog`, `bmw:openSettings`,
`bmw:euStatus`, `bmw:euSetKey`, `bmw:euQuery`, `bmw:euOpen`, `bmw:euKeys`, `bmw:euSetKeys`, `bmw:euKeyed`,
`bmw:aiStatus`, `bmw:aiSetKey`, `bmw:aiAsk`, plus the main → page `onCheck` (morning alert).

## 6. Routes named in the master work package

| Work package route | Exists? | Notes |
|---|---|---|
| `?p=overview` (WP-004) | Yes | The app writes it as no `p` |
| `?p=live` (WP-005) | Yes | |
| `?p=day` (WP-006) | Yes | |
| `?p=forecasts` (WP-007) | Yes | |
| `?p=evidence` (WP-008) | Yes | |
| `?p=siting` (WP-009) | Yes | |
| `?p=batteries` (WP-010) | Yes | |
| `?p=owners` (WP-011) | Yes | |
| `?p=area` (WP-012) | Yes | |
| `?p=europe` (WP-013) | Yes | |
| `?p=insights` (WP-014) | Yes | |
| `?p=compare` (WP-015) | Yes | |
| `?p=guide` (WP-016) | Yes | |
| `?p=builder` (WP-017) | Yes | |
| `?p=data` (WP-018) | Yes | |
| `?p=admin` (WP-030) | Yes | Local copies only |
| Saved Assets, Saved Searches, Alerts, Reports, Methodology (WP-002) | **No** | Would be new pages; the morning alert exists only as the header bell dialog (desktop), and methodology text lives inside each page and the specification download |
