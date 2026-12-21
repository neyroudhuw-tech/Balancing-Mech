# ConstraintIQ: project status

Maintained after each work package of `CONSTRAINTIQ_MASTER_WORK_PACKAGE.md`.

Last updated: 21 December 2026, after WP-001.

## Current position

| Work package | Status |
|---|---|
| WP-001 Repository and architecture discovery | **Complete, awaiting owner approval** |
| WP-002 onwards | Not started (waiting for approval of the audit) |

## Completed tasks

### WP-001 (21 December 2026, audited at commit `a61d868`)

Deliverables in `docs/audit/`:

- `ARCHITECTURE_AUDIT.md`: hosts, structure, frontend, backend, data fetching, storage, jobs, auth, desktop, tests,
  deployment.
- `EXISTING_FEATURE_INVENTORY.md`: every page's features with their implementation location and tests, and the
  register of existing calculations.
- `ROUTE_INVENTORY.md`: all 22 `?p=` keys and aliases, 13 query parameters, Worker routes, desktop IPC channels, and
  the work package routes checked against them.
- `API_INVENTORY.md`: every live, build-time and published data source, with loaders, keys and terms.
- `DATA_FLOW_DIAGRAM.md`: Mermaid diagrams for the system, reference data, a day load, periods, daily jobs, Europe.
- `DEVELOPMENT_RISKS.md`: architecture, data integrity, security, licensing and delivery risks, and defects seen.

No application code, data or configuration was changed.

## Test results

| Check | Result |
|---|---|
| `npm test` (137 tests: 126 headless, 6 pages, 5 visits) | 137 pass, 0 fail (3 min 23 s) |
| All ten `sync-*` scripts | "no change": generated blocks match `data/` |
| Every `?p=` route in headless Chromium against `npm run web` | Each opens the expected page, marks the menu item and sets the title; no script errors |
| Real API data | **Not checked**: this cloud session cannot reach `data.elexon.co.uk` (network allow-list) |

## Outstanding tasks

- Owner approval of the audit and of the recommended order below.
- Owner decisions listed under "Decisions needed".

## Known defects (from the audit, not fixed)

1. `showPage` runs `renderArea()` on every page change (missing braces, `app/index.html` line 5482). Low.
2. Insights writes an empty `ins=` to the address before a piece is chosen. Cosmetic.
3. `?p=admin` links never open Admin directly (by design). Note for WP-030.

## Architectural decisions (recorded, not changed)

- Keep the single-file, no-build page; it is what makes the desktop `file:` mode, the GitHub Pages copy and the
  lone-file copy work. Any split would be its own proposal.
- No backend or accounts exist. Features that need them wait for an owner decision (see below).
- CLAUDE.md's standing rules (neutral wording, no placeholders, "what the data can't show", `STAMP` on exports,
  British English) apply to every work package.

## Decisions needed from the owner

1. **Backend and accounts.** Saved items across devices, email alerts, sharing, scheduled reports and an enforceable
   paid tier all need a server store and sign-in. Browser-only versions are possible for saving and alerts without
   email. Needed before WP-012's "receive updates", WP-017, WP-020's saved items, WP-021 and WP-029.
2. **Network access for verification.** Allow at least `data.elexon.co.uk` and `api.neso.energy` in the project's
   cloud environment, or accept verification on the Cloudflare preview copy of each branch.
3. **Deploy gate.** Whether to require `npm test` to pass before anything reaches `main` (a repository setting).

## Recommended implementation order

The master order holds, with these adjustments found by the audit:

| Step | Work package | Why here |
|---|---|---|
| 1 | **WP-023 (documentation part only)**: FINANCIAL_DATA_DICTIONARY.md and CALCULATION_REGISTER.md, no code change | WP-004 must standardise financial terms and avoid conflicting definitions; the two money bases (cashflows vs stack) need defining first |
| 2 | WP-002 Navigation | Regroup existing destinations only; keep every `?p=` key and alias; add Saved Assets, Searches, Alerts, Reports or Methodology only when they exist (no placeholders); fix defect 1 |
| 3 | WP-003 Visual design system | Builds on the existing CSS variables and `LOOK` block |
| 4 | WP-004 Command Centre | Uses step 1's terms |
| 5 | **WP-019 Universal asset profiles** (moved up) | WP-005 station detail, WP-011, WP-019 entry points and WP-020 all depend on it |
| 6 | WP-005 to WP-008 | Core market intelligence |
| 7 | WP-024 provenance labels (moved up, partial) | Labels ACTUAL / INDICATIVE / ESTIMATED are needed by WP-009 and WP-010 |
| 8 | WP-009, WP-010, WP-011 (with WP-025 ownership dates), WP-012 | WP-011's "historical ownership not replaced" needs WP-025's schema |
| 9 | WP-013 to WP-016 | Research and Europe |
| 10 | WP-017, WP-018 | Browser-only parts first unless decision 1 adds a backend |
| 11 | WP-020 to WP-022 | Search, alerts, exports |
| 12 | WP-023 (tests), WP-026 | Calculation tests and pipeline reliability |
| 13 | WP-027 to WP-029 | Security, legal, commercial (WP-029 depends on decision 1 and the Open-Meteo licence) |
| 14 | WP-030, then WP-031 to WP-033 | Admin and final QA |

## Next recommended task

On approval: the documentation part of WP-023 (financial data dictionary and calculation register), then WP-002.
If the owner prefers the master order unchanged, start WP-002.
