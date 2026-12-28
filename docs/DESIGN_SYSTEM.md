# ConstraintIQ design system

Established in WP-003 (December 2026) from what the page already used. It names the existing pieces so new work
reuses them; it is not a redesign. All of it lives in `app/index.html`: the main `<style>` block, then the `LOOK`
block (which wins where both set something), then the design-system tokens at the top of `LOOK`.

## Principles

1. The finding first, then the figures, then the evidence (the page's own "voice" note).
2. Plain labels; any term of art gets a jargon note (`JT`, `data-jt`).
3. Money is always £ with its unit and basis (indicative, estimate, forecast) stated near it.
4. Neutral wording: describe what lined up, never a cause or a motive.
5. One y-axis per chart; colours only from the tokens below.
6. Nothing decorative that carries no information.

## Tokens

| Token | Use | Notes |
|---|---|---|
| `--canvas`, `--card`, `--bg` | Page background, cards (`.band`), plain background | |
| `--ink`, `--ink2` (`--muted`) | Body text, secondary text | `--ink2` meets AA on cards and canvas in light; in dark use for secondary text only |
| `--line`, `--axis` | Borders and chart gridlines, axis lines | |
| `--mist` | Selected or hover backgrounds | |
| `--green`, `--deep` | Brand and the hero gradient | Not for small text on white (3.1:1) |
| `--greenD` | Behind white text: primary buttons (`button.go`), the current page's menu icon (WP-033) | 5.4:1 with white |
| `--link` | Link-style buttons (`.linkbtn`), links in the guide | AA in both themes |
| `--crit-ink` (`--bad`) | Error text (`.err`), "worse" figures in tables | AA in both themes |
| `--ok` (`--good`) | "Available", "better" markers where the page already judged so | AA in both themes; do not use to imply a market outcome is good |
| `--crit`, `--serious` | Alert marks and dots (graphics, not text) | |
| `--offer`, `--bid`, `--trade`, `--total` | Series colours: turn up, turn down, NESO trades, totals | Graphics only; `--bid` is under 3:1 on white, so never use it for text |
| `--f-*` | Fuel colours (gas, wind, nuclear…) | Fuel mix and maps |
| `--q0`…`--q5`, `--sea`, `--near`, `--landc`, `--coast`, `--edge`, `--placec`, `--waterc` | Map shading scale and base map | |

Themes: light by default; `data-theme="dark"` or `"auto"` on `<html>` sets `color-scheme`, and every `light-dark()`
token follows. A test checks every `var(--…)` the page uses is defined and that the text tokens meet 4.5:1.

Type: Space Grotesk for headings and big figures, Inter for everything else (self-hosted, `app/fonts`). Tabular
figures (`.num`, `font-variant-numeric: tabular-nums`) in tables.

## Components (existing classes and functions)

| Component | How to make one | Notes |
|---|---|---|
| Page opening | `ph(kick, h1, lede, {art, keys})` (`.ph`; `.phs` where the page is mostly a tool) | Deep green, one `h1` per page. The picture is drawn from the page's own loaded data, with a sentence saying what it shows; no data, no picture. Text reaches 4.5:1 against the brightest green (`#0b563d`), marks 3:1. The Command Centre's `h1` is `#ccH`, the other views' `#viewH` |
| Findings | `ptCards(L)` (`.ptc`) | The first amount in each sentence stands above it, by the style sheet only |
| Section heading | `h2` inside a `section.band` with an `id` (lenses and tabs place sections by id); `data-tab` on dashboard sections | |
| KPI cards | `.kpi` with `.kl` (label), `.kn` (figure), `.ks` (line under); `.mfig` / `.fig-l` / `.mfn` in pages and reports | Loading: `.kpi.skel` and `aria-busy` on the container |
| Data tables | `<div class="scroll"><table>` with `.num` cells; sortable headers where the table already sorts | Table images: `cardImgBtn` |
| Charts | `drawLines`, `drawCols`, `drawMix`, `drawStackBars`, `drawScatter` through `icWire`; `mount(id, draw)` | Toolbar, readout, zoom, overlay, copy image and citation come with it. Don't restyle working charts |
| Figures line | `p.numline[data-for=<chart id>]` (`chartNums`) | What the numbers were, never why |
| Filters | Labelled controls `.f` (label wrapping input/select); chips `.pchip` with `aria-pressed` | Every filter must change the data shown |
| Date selection | The header form: `#prevDay`, `#date`, `#nextDay`, `#go` | Pages that need a period use their own from/to with quick periods (`data-cmppre`, `data-brpre`) |
| Tabs | Buttons with `role="tab"` / `aria-selected` in a `role="tablist"` (`.instab`, `#ccTabs`, map tabs) | Remember the choice in `bmw_*` and the URL where it changes the view |
| Modals | `#alertsBand` (`alertsOpen`), the sandbox (`openSbx`), map full window (`setMax`) | Escape closes; focus returns to the opener |
| Step bar | `#exBar` (`.exbar`), for the worked example only | Sticky at the foot of the content, white on deep green, under the menu drawer and the asset profile. Shorter on a phone; not printed. A guided path is one bar, not a set of pop-ups |
| Tooltips | `data-tip` (charts, maps; `#tip`), jargon notes `jt()` / `data-jt` | Shown on hover and keyboard focus |
| Status indicators | `.tag` (e.g. "Indicative settlement"), menu dots `.ndot` (`navDots`), live pulse `#pulse` | |
| Loading | The status line and bar (`#statusText`, `#progbar`), `.skel`, "Loading …" text in place | Say what is loading and from where |
| Errors | `.err` text; the words from `failWords(e)` in "X did not load: …." | Name what failed, say what still shows, offer a retry where one exists (`data-act=…-retry`). Log with `logErr` |
| Empty states | `.empty`, or the product's `need` text (`pCovers`) | Say what is needed to fill it and link to the step; never show zero for "no data" |
| Export controls | `.btnrow` buttons: CSV (`csv()`, ends with `STAMP`), schema JSON, notebook, HTML report, image (`chartImage`, `tableImage`) | Exports reflect the filters on screen |

## Layout and responsiveness

- Desktop: menu (`#side`) beside the content; collapses to a 64 px icon rail (`bmw_rail`). Each page
  has one line icon (`#ni-<page key>`, 24 px grid, 1.7 stroke, `currentColor`), used in the menu and on Home; no initials.
- Under 900 px the header is one row (Menu, name, bell) above the day's controls; under 768 px the menu is a drawer.
- From 901 px the header is one line: search, the day, Options and the bell. Options opens the rest of the day's controls.
- The menu is deep green in both themes.
- Breakpoints in use: 640, 700, 760, 767, 820, 860, 900, 1000, 1100, 1280 px. Check new layouts at 390, 1024, 1280
  and 1440 px wide.
- `prefers-reduced-motion` turns animation off.

## Accessibility checklist for new work

- Every control is a real `button`, `a`, `input` or `select`, reachable by Tab, with a visible focus outline.
- Every chart has `data-iclabel` (or an `aria-label`) and a keyboard route (`icWire` gives one).
- Text colours from the token table only; check 4.5:1 for text, 3:1 for graphics.
- One `h1`; headings in order; no empty headings.
- Status changes that matter go to a `role="status"` region.
