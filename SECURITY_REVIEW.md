# ConstraintIQ security review (WP-027)

Reviewed 21 December 2026 against the code on `main` (after WP-026): `app/index.html`, `main.js`, `preload.js`,
`europe.js`, `ai.js`, `proxy.js`, `worker/`, `wrangler.toml`, the GitHub workflows and the dependencies.
Key handling for Europe was reviewed separately in `docs/europe-keys.md` (WP-013); this review builds on it.

## What the site is, for security purposes

- A static single page (`app/index.html`) with no server-side accounts, no database and no customer data. Everything a
  visitor saves (watchlist, dashboards, alerts, saved areas, keys) stays in their own browser or, in the desktop app,
  their own settings folder.
- A Cloudflare Worker that serves the page, the daily pages and a stateless proxy for European sources without CORS.
- A Windows desktop app (Electron) that adds a tray, notifications, an error log and encrypted key storage.
- Two GitHub Actions jobs that write public data (snapshots, forecast record) to orphan branches.

## Findings and what was done

| Area | Finding | Done in WP-027 |
|---|---|---|
| API keys in source | No real key, token or private key in the shipped files or the git history (searched for Claude, AWS, GitHub, Stripe and private-key patterns; the only hits are the tests' fake keys). The Worker's secrets (`VISIT_SALT`) and Cloudflare's API token live in Cloudflare and the shell, never the repo. | A test now fails if a secret pattern appears in any shipped file. |
| Keys in logs | The ENTSO-E token travels in a query string (`securityToken=`), so an error message carrying the URL could have reached the console, the desktop error log or the freshness tab's list. Nothing does so today, but nothing stopped it. | `redact()` (page) and `europe.redact()` (main process, proxy) remove the token, Claude keys, bearer tokens and key values from every log line and every proxy error. Tested to give the same result on both sides. |
| Browser storage | The ENTSO-E token, national keys and the Claude key are kept in `localStorage`, unencrypted, in the browser copy (the page says so). The ENTSO-E token already had a session-only option. | The Claude key (the one that can run up a bill) can now be kept for the tab only (`sessionStorage`, "Forget it when I close this tab"). The national keys stay as they are: they are free, read-only keys and the desktop app is the recommended place for them. |
| Desktop: bridge | `contextIsolation`, `sandbox` and no Node in the page were already set; new windows are denied and navigation away from the app's file is blocked; links open only if `https:`. But the IPC handlers did not check who was calling. | Every channel goes through `handle`/`on`, which answer only the main window's top frame on a `file:` address and log anything refused. A test checks no channel is registered without it. |
| Desktop: permissions | Electron grants web permissions by default. | Only notifications and clipboard writes are allowed; anything else (camera, location and so on) is refused. |
| Desktop: PDF window | The report HTML is laid out with JavaScript off, but it could still have fetched remote images or styles. | The PDF window uses its own session that cancels every network request, so a report can't call out. |
| Page CSP | `default-src 'self'`, scripts and styles only inline or from the site, `connect-src` limited to the listed hosts. `script-src 'unsafe-inline'` is needed because the page is one self-contained file. | Added `object-src 'none'` and `base-uri 'none'`. |
| Cross-site scripting | Data from the APIs and from links is escaped (`esc`) before it is written to the page. A probe with a script payload in every link parameter that reaches the page (`dash`, `asset`, `area`, `ins`, `zone`, `st`, `prod`, `owner`, `window`, `tech`, `sp`, `vs`) created no element and ran nothing. Shared dashboards (`dash=`) pass through `bldClean`, which keeps only known products, fields and choices. | No change needed. The probe was a one-off, not a permanent test. |
| Authentication and authorisation | The site has no accounts, so there is nothing to sign in to or escalate. The proxy answers only allowed origins (its own, localhost, the GitHub Pages copy) and is rate-limited (120 calls a minute per IP, `PROXY_RL`). | No change. Accounts (and with them authorised sharing, emailed reports and Pro) remain an open decision; they will need their own review. |
| Admin routes | One, read-only, added December 2026: `/visitors` (the owner's visitor counts), shut until the secret `VISITORS_KEY` (16 characters or more) is set, HTTP Basic over https, compared as fingerprints in constant time, 120 tries a minute per address, `no-store`, `noindex`, no scripts; the query is fixed text. The Admin page is a client-side editor of the visitor's own local overrides; it is removed from the public copies (`ADMIN_ON`), and even if opened it can only change that browser's own view. Write to repo exists only in the desktop app run from source (`repoOk`). | No change. |
| Customer data | None is collected, except by Google Analytics for visitors who agree to it (28 December 2026: nothing loads before a yes; the policy allows that one script by its exact path; Google's script runs with the page's rights, so it could read a key typed there, which the About page says). Visits are counted with a daily salted hash (no cookies, no address stored), with the pages opened and whether somebody used them (`/visit`: same origin only, 200 bytes, known page names only). Postcodes go only to postcodes.io and are kept as a sector at most. AI requests send schemas and summed-up figures, never detail rows or keys beyond the header. | No change. |
| Export permissions | "Locked" downloads on the public site (`DL_LOCK`) are a product choice, not a security control: the data is public and the sample is already on the page. Europe downloads are locked because of ENTSO-E's terms (`lockedFor`). | No change; recorded here so nobody relies on it as access control. |
| Logging | The desktop error log is in the user's own settings folder and rolls over at 1 MB; the page keeps the visit's last 50 problems in memory only. | Both now go through `redact`. |
| Dependencies | `npm audit --omit=dev` finds nothing in what ships. The dev tools had a critical advisory in `cross-spawn` (Windows command injection), fixed by `npm audit fix` (7.0.6 → 7.1.2). Remaining advisories are in dev-only tools (jsdom's `parse5`, electron-builder's `tar`, `plist`, `minimatch`, `semver`) and need major upgrades. | `cross-spawn` updated. The rest is listed below. |
| CI and the daily jobs | Jobs run with `contents: write` only, on public data, with no secrets beyond the built-in token. | No change. |

## Not done, and why

- **electron-builder's advisories**: jsdom is now on 31, which clears `parse5`. What `npm audit` still lists is inside
  electron-builder (`tar`, `plist`, `minimatch`, `semver`), which runs only when the installer is built, on our own files.
  The fix is its version 27, still in alpha on 23 December 2026: take it when it is released, with a Windows build.
- **Encrypting keys in the browser**: anything the page can decrypt, a script on the page can too. The real fixes are
  the desktop app (Windows encryption) or a server-held key, which needs the accounts decision.
- **Removing `'unsafe-inline'`** from the CSP would need the scripts split out of the single file or hashed on every
  build; the page has no build step by design.
- **Code signing and auto-update** for the desktop app (already listed in `CLAUDE.md` under not yet done).
- The Electron changes were checked by syntax and by tests of the source; they have not been run on a Windows machine yet.

## Security phase (from 23 December 2026)

A second review checked a list of outside recommendations against the code and the live site. The work is six steps, one
pull request each. Each row is added when its step is done.

| Step | Done |
|---|---|
| 1. https only | The Worker sends plain http to https (308) before serving anything. Cloudflare's Always Use HTTPS setting should be on as well, for files the Worker doesn't serve. |
| 2. Tests before merging | `tests.yml` runs the whole suite on every pull request to `main` with a read-only token. A ruleset on `main` (a repository setting) should require its `tests` job. A test that failed in the first minute of any half-hour was corrected, so it can't block merges at random. |
| 3. Only our scripts run | The page's policy names its four scripts by fingerprint instead of allowing any inline script, refuses `on…` attributes, and names the site's own `workers.dev` address instead of all of them. This replaces WP-027's "Removing 'unsafe-inline'" under Not done. |
| 4. Safer keys | In a browser, the ENTSO-E token, the national keys and the Claude key are forgotten when the tab closes unless the user ticks "Remember on this device". One button clears every saved key, in other open tabs too. The page warns about shared computers and extensions. Keys saved before keep working until removed. The desktop app is unchanged. This replaces the "Browser storage" row above. |
| 5. Fairer proxy | Each visitor has their own share of the proxy's limits, so one can't hold up the rest. Only the site's own pages may use it, not pages on localhost. Large requests are refused, a source can't redirect a key to another address, a ZIP answer has a size cap, and request logs are off. The GitHub Pages copy is retired: its address sends visitors on to constraintiq.uk. The rate rule for `/proxy/*` in Cloudflare is a dashboard setting. |

## Review of 28 December 2026

The code, the live site, the dependencies and everything added since 23 December (the visitors page, saved days, the grid
map, films, free downloads, local plans, headroom, the case study) were checked again. Every menu page was opened on the
live site with hostile text in every link setting: nothing ran and nothing became markup.

| Area | Finding | Done |
|---|---|---|
| Links | A link setting was checked against tables that also answer to names every JavaScript object has, so a made-up one could be accepted and remembered. | Those tables (`bare`) now hold only what they list, for links and for choices saved earlier. |
| Films | The Worker read a whole film into memory to answer for part of it. A Worker has 128 MB for everybody it is serving. | It passes the part on as it reads (`part` in `worker/films.mjs`). |
| Downloads | Words from a source could begin with a character a spreadsheet runs as a formula. | `csvSafe` puts an apostrophe first; figures are unchanged. |
| Daily jobs | Packages' install scripts ran in jobs that can write to the repository, with the token left on disk. | No install scripts, and only the step that pushes is given the token. |
| Reporting a fault | There was no standard place saying where to report one. | `/.well-known/security.txt`. A test fails two weeks before it goes out of date. |
