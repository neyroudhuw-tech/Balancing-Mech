# Europe: key handling and data access (WP-013 review)

Reviewed 21 December 2026 against the code in `europe.js`, `proxy.js`, `worker/` and `app/index.html`.

## How keys are handled now

| Where | ENTSO-E token | National keys (Fingrid, TenneT, Netztransparenz) | Claude API key |
|---|---|---|---|
| Desktop app | `entsoe.json` in the settings folder, encrypted with Electron `safeStorage` (Windows DPAPI) when available; plain JSON when not (the page says which) | `keys.json`, same rule | `ai.json`, same rule |
| Browser copy | `sessionStorage` `bmw_entsoe`, gone when the tab closes; `localStorage`, not encrypted, only if "Remember on this device" is ticked | The same, `bmw_eukeys` | The same, `bmw_aikey` |
| Proxy (Cloudflare Worker, `npm run web`) | Received per request in the POST body, passed only to ENTSO-E, never stored or logged | Same, each key only to its own host (`KEYED` allow-list) | Not used: the page calls the Claude API directly |

Checks already in place:

- The token and keys are checked for shape before they are saved (`TOKRE`, `KEYRE`, `tokenStore`).
- The proxy allows only the document types, parameters, hosts and paths in `europe.js` (`DOCS`, `KEYS`, `OPEN`, `KEYED`), answers only allowed origins, and is rate-limited (`PROXY_RL`, 120 calls a minute per IP address).
- `logErr` and the error log never include the token or keys; tests check each key goes only to its own host.
- Requests go over HTTPS; the page's CSP limits `connect-src` to the listed hosts.

## Risks that remain

- In a browser, `localStorage` is readable by anyone using the same browser profile and by extensions with access to the site. Keeping a key for the tab only (the default since the security phase) shortens how long it is kept; it does not protect against an extension.
- Where Windows offers no `safeStorage`, the desktop app writes the token in plain JSON in the user's own settings folder.
- A token is sent to the proxy in the request body over HTTPS. Cloudflare terminates TLS, so the token passes through Cloudflare's network (not stored).

## Options considered

1. **Session-only storage in the browser** (done in WP-013, the default for every key since the security phase): kept in `sessionStorage` and gone when the tab closes.
2. **Server-side token held by the site** (one token in a Worker secret, used for every visitor): not recommended. ENTSO-E's terms tie the API to registered users, and most of the data the page shows (day-ahead prices, actual load, generation, outages) is not on ENTSO-E's free re-use list. Serving it to the public from one token would be republishing it without the primary owners' agreement.
3. **Server-side cache of open data only** (physical flows, imbalance prices and volumes, load forecasts are on the free re-use list, CC BY 4.0): possible later, with the credit line, if the site wants no-token cross-border flows. Needs a store (Workers KV or R2) and a scheduled fetch; not built.
4. **Accounts with keys encrypted server-side**: depends on the open decision about a backend and accounts. Not built.

## Licensing

- Each visitor fetches ENTSO-E data with their own token; the site stores nothing on a server.
- Downloads of Europe data products stay locked on the public site (`lockedFor`).
- The day summaries kept for "Against an earlier day" stay in the visitor's own browser and are not republished.
- Don't publish screenshots or reports of day-ahead prices, load, generation or outages without checking ENTSO-E's terms.
