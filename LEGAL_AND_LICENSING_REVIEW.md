# Legal and licensing review (WP-028)

Prepared 21 December 2026 for ConstraintIQ (constraintiq.uk) and its desktop app.

**This is a technical and product report, not legal advice.** It sets out what the site does, what each source's published terms say (quoted or summarised from the source, with the date checked) and where the two may not line up. It does not decide whether anything is lawful. Every item marked **Legal review** needs a qualified solicitor before it is relied on, and before anything is sold.

## 1. Summary

| Area | Where it stands | Needs |
|---|---|---|
| Existing terms (About page, `#terms`) | Written 20 December 2026; never reviewed by a solicitor | Legal review before any paid tier |
| Privacy | No cookies unless the visitor agrees to Google Analytics (28 December 2026), no accounts, no customer records; a hashed daily count of visits, pages opened and whether somebody used them; keys kept in the browser | Legal review of the UK GDPR points in §3 |
| Elexon and NESO (the core GB data) | Both licences allow commercial use with a credit and no suggestion of endorsement. All 10 NESO datasets used carry the NESO Open Data Licence (checked today) | Credit now carried in every data product download (changed in this package) |
| Open-Meteo | The free API is for non-commercial use only | A paid plan, or a decision, before any subscription or advertising |
| Nord Pool UMM | Its terms forbid making the content available on a website without written consent | Settled 28 December 2026: the panel, data product and proxy route were removed everywhere. Bringing them back needs Nord Pool's consent |
| Octopus Energy | No API terms; its website terms forbid redistributing content without consent | Legal review or Octopus's consent |
| ENTSO-E | Restricted items fetched only with each user's own token; downloads locked on the public site | Keep as is; legal review before any republishing |
| Other European sources | Several unsettled (Elia, ODRÉ/RTE, REE, TenneT, Netztransparenz) | Check each before commercial use |
| Derived data | Owner map, sites, links, models and findings are ConstraintIQ's own work; upstream credits must pass on | Legal review of how outputs are licensed to others |
| Subscription terms | None: Pro is "coming soon", nothing is sold | Terms of sale, cancellation, refunds and VAT before launch (Legal review) |
| API access | No API of its own beyond the public daily pages and `/data/index.json` | Terms and upstream pass-through before any paid API |
| Customer information | None held | A payments and accounts privacy section before Pro |
| Liability | Excluded as far as the law allows, capped at £100, with the statutory carve-outs; operator is an individual | Legal review of enforceability and personal exposure |

## 2. Existing terms

Source: About page, "Terms of use and disclaimer", last updated 20 December 2026 (`app/index.html`, `#terms`). Ten sections: who runs the site; information only, not advice; no warranty; people and companies named; liability; other people's data; using and quoting; fair use; privacy; changes and governing law (England and Wales).

What the product does that the terms need to cover, and does:
- Names companies, owner groups and stations next to payments, rankings, "market checks" and scores. Section 4 says naming reports public data and implies no wrongdoing, and points to corrections. The market checks carry "Why it can happen" on every record (WP-008).
- Commentary written by Claude in the dashboard builder is marked as such (section 3).
- Downloads, images and reports carry `STAMP` and, where they are built from Elexon or NESO data, the sources' own credit lines (section 7 asks reusers to keep them).

**Legal review:**
1. Whether the terms are incorporated and enforceable for a free site with no sign-up (browse-wrap), for consumers and for business users.
2. Whether the £100 cap and the exclusions pass the reasonableness test for business users (Unfair Contract Terms Act 1977) and are fair for consumers (Consumer Rights Act 2015).
3. Defamation exposure from naming companies beside payments, high-price flags and rankings, and whether the wording of section 4, the market checks and the Insights is enough.
4. The financial promotion and "not advice" wording (section 2), given that Where to build, Battery revenue and the screening reports are aimed at investors. The site never recommends a trade or investment, but a lawyer should confirm the wording is enough.
5. Running the site as an individual "in a personal capacity": the operator carries any liability personally. Whether to trade through a company and hold insurance is a decision for the owner with advice.
6. The section 1 statement that the site is unconnected with any employer or client of the operator: the owner should confirm this matches their employment contract.

## 3. Privacy policy

Source: About page, "Privacy". What the code does, checked against the page (see also `SECURITY_REVIEW.md`):

| What | Where it goes | Kept |
|---|---|---|
| Choices, dashboards, alerts, saved areas | localStorage and IndexedDB in the browser | Until cleared |
| Visit count: path, country, bot flag, SHA-256 of a secret salt, the date, IP and user agent, cut to 16 characters | Cloudflare Workers Analytics Engine | About three months (as the page says) |
| People or robots (added December 2026, `worker/visitors.mjs`): the same code, country, kind of device, the name of the site they came from, the menu pages opened, that somebody tapped, clicked, typed or scrolled, and whether the visit looks like a robot's | Cloudflare Workers Analytics Engine; read by the owner at `/visitors` | About three months |
| IP address | Every data source the browser fetches from (as on any website), Cloudflare | By each provider |
| Postcode | postcodes.io, only when typed | Your area keeps the council; the site assessment keeps the sector, rounded to 0.01° |
| ENTSO-E token, national keys, Claude key | The browser (not encrypted; can be session-only); the desktop app encrypts with Windows where it can | Until removed |
| Tile settings and summed-up figures (AI help) | Anthropic, with the user's own key | Anthropic's terms |
| Correction and enquiry emails | Cloudflare Email Routing forwards `corrections@constraintiq.uk` and `enquiries@constraintiq.uk` to the owner | In the owner's mailbox; the About page says they are deleted within 12 months of the last one |

Points where the product and the law meet (stated as facts about the product, not conclusions):
- The hashed visitor code is made from an IP address and user agent. Under UK GDPR, pseudonymised data can still be personal data. The page does not name a lawful basis. Since December 2026 the code also ties together the pages one visitor opens in a day, so the point matters more. A solicitor should also say whether the message the page sends when it is used counts as access to the visitor's device under the Privacy and Electronic Communications Regulations; it stores nothing there.
- The operator is named at the top of the About page since December 2026, with two email addresses, and the privacy text points there. UK GDPR asks a controller to give its identity and contact details; a solicitor should confirm that this is enough without a postal address.
- Cloudflare (a US company) processes the visit counts and forwarded emails; the page names Cloudflare but does not discuss transfers.
- localStorage, sessionStorage and IndexedDB are storage on the user's device. The site sets no cookies unless the visitor agrees to Google Analytics (opt-in banner, two equal buttons, six months, withdrawal in the menu), and otherwise stores only what the user chose, but the Privacy and Electronic Communications Regulations cover device storage, not just cookies.
- Google Analytics (opt-in, 28 December 2026): Google processes the data for the operator, possibly outside the UK. A solicitor should confirm the banner and the About page's wording, and that accepting Google's data processing terms in the property is enough for transfers.
- No rights section (access, deletion, complaint to the ICO). The site holds almost nothing it could link to a person, but the page does not say how to ask.
- Whether the operator must pay the ICO data protection fee.

**Legal review:** all seven points above.

## 4. Data source licences

Checked 21 December 2026 unless dated otherwise. "Credit in product" means the credit line the site already carries.

| Source | Licence or terms | Commercial use | Credit required | Credit in product | Status |
|---|---|---|---|---|---|
| Elexon Insights (BMRS) | BMRS data licence (non-BSC parties): copy, publish, distribute, adapt and "exploit … including commercially"; sub-licences must carry the same attribution; no suggestion of endorsement; no misrepresenting the data | Allowed | "Contains BMRS data © Elexon Limited copyright and database right [year]", and a link to the licence where possible | About page, footers, daily pages, reports' sources, and now every data product CSV and schema | OK. Elexon's general website disclaimer says "all commercial use is prohibited", but that covers the Elexon website's own content; the BMRS licence covers the data |
| Elexon Open Settlement Data (System Period Data) | BMRS data licence, by Elexon's own list of these files (checked 28 December 2026). The by-unit P114 items are under a restricted licence and are not used | Allowed | As Elexon Insights | Settled totals, product `settled` | OK |
| NESO data portal | NESO Open Data Licence (based on OGL v3): copy, publish, adapt, commercial use; no suggestion of endorsement; per dataset | Allowed | "Supported by National Energy SO Open Data" | Same places as Elexon | OK. All 10 datasets used (daily balancing costs, constraint breakdown, BSUoS fixed tariffs, day-ahead constraint flows and limits, day-ahead demand forecast performance, 1-day-ahead demand forecast, embedded wind and solar forecasts, EAC auction results, TEC register, DNO licence area boundaries) show "NESO Open Data Licence" in `package_show` today |
| SSEN Distribution (capacity heat maps) | CC BY 4.0, in each file's own `rights` (checked 2026-12-27) | Allowed | Publisher, title, date, licence link; no logo | Where to build, site report, About page, product downloads | OK |
| Northern Powergrid (heat map table, national Embedded Capacity Register) | Northern Powergrid Open Data Licence v1.0 (read 2026-12-27): use "commercially and non-commercially"; no suggestion of endorsement | Allowed | "Supported by Northern Powergrid Open Data", prominent, with a link where possible | Same places | OK. The register names customers: only battery totals by area are kept. It repeats other companies' registers: UK Power Networks', SP Energy Networks' and SSEN's are CC BY 4.0 and are credited; National Grid's rows are never read |
| UK Power Networks, SP Energy Networks, Electricity North West (heat maps) | CC BY 4.0 in each dataset's metadata (checked 2026-12-27); a free account and key needed | Allowed | Credit | Not used yet | Accounts needed |
| National Grid Electricity Distribution (headroom, capacity register) | Labelled open in one place and "Shared" in its own assessment; its Shared Data Licence is for non-commercial use (read 2026-12-27) | Not clear | – | **Not used** | Needs a written answer from National Grid first |
| Carbon Intensity API | CC BY 4.0 (checked 2026-12-14) | Allowed | Credit | About page, daily pages | OK |
| Open-Meteo | Data CC BY 4.0; **the free API is for non-commercial use only** (fewer than 10,000 calls a day). Its terms list "sites or apps with subscriptions or ads" and "commercial products" as commercial | Needs a paid plan | "Weather data by Open-Meteo.com" | About page, and now product downloads built on it | **Gap if Pro launches**: the demand model, the Forecasts page and the daily forecast job all call the free API |
| ONS System Average Price of gas (from National Gas data) | Open Government Licence v3.0 (the statement on ONS's pages) | Allowed | OGL statement | About page | OK |
| Low Carbon Contracts Company: Contracts for Difference payments, portfolio and unit mapping | Open Government Licence v3.0 (each dataset's page on its data portal, 28 December 2026; its general website terms are stricter, but say unless otherwise stated) | Allowed | OGL statement | About page, Wind subsidies | OK; the daily job stops if a dataset's licence changes |
| Ofgem's Renewable Electricity Register: Renewables Obligation stations and certificates | Ofgem's site notice puts its material under the Open Government Licence (read 31 December 2026). The register's own site carries no separate licence, so this rests on the general notice | Allowed on that reading | OGL statement | Compare wind farms (`data/wind-ro.csv`: rates and dates by station, no names of certificate holders) | In use on that reading; a line from Ofgem confirming it covers the register would settle it |
| Figures behind Bill outlook: OBR (October 2026 forecast), DESNZ (fossil fuel prices), LCCC (levy forecasts), Ofgem (price cap workbooks) | Open Government Licence v3.0 (read 31 December 2026) | Allowed | OGL statement | Bill outlook (`data/bills*.csv`) |
| NESO's tariff and constraint cost documents (PDFs, not data portal files) | No open licence on the documents | Figures quoted with a link; tables are not republished whole | Link to each document | Bill outlook, Balancing and your bill |
| Ofgem price cap, DESNZ REPD, ONS boundaries, postcodes.io data | Open Government Licence v3.0 (OS and Royal Mail notices for postcodes and boundaries) | Allowed | OGL statement, OS notice | About page, reports | OK |
| Power Station Dictionary | MIT (`data/locations-LICENSE.txt`) | Allowed | Keep the notice | About page, repo | OK |
| Natural Earth | Public domain | Allowed | None | Credited anyway | OK |
| Inter, Space Grotesk | SIL Open Font License | Allowed | Keep the licence with the fonts | `app/fonts/` | OK |
| Octopus Energy API | No published API terms. Its website terms: you must not "sell, licence, distribute or otherwise make available the content of our website" without consent | Unclear | None stated | Named on About page | **Legal review**: each visitor's browser fetches the tariffs, nothing is stored or resold, but the site shows them |
| Nord Pool UMM | REMIT UMM services general terms (19 Nov 2024): access by agreement; content may be used for trading and analysis or research, but not republished or made "available on any website or service" without written consent | Not without consent | Not used | None needed | **Not used since 28 December 2026**: the site and the desktop app no longer fetch or show the messages |
| ENTSO-E | Free re-use list (18 Oct 2023) items CC BY 4.0; day-ahead prices, actual load, generation and outages need the primary owner's agreement to re-use | Partly | CC BY credit | About page, Europe page | OK as built: fetched with each user's own token for their own viewing; Europe downloads are locked on the public site (`lockedFor`); not in the daily pages. **Legal review** before any screenshot, report or paid feature republishes the restricted items |
| Energinet, SMARD, Fingrid | CC BY 4.0 (checked 2026-12-14) | Allowed | Their credit lines | About page | OK |
| Elia, ODRÉ/RTE éCO2mix, REE, TenneT, Netztransparenz | Not settled (checked 2026-12-14) | Unknown | | Named on About page | Check each before commercial use |
| Anthropic (Claude API) | The user's own key and account | The user's terms | | Privacy section | OK: ConstraintIQ is not a party |
| Cloudflare, GitHub | Hosting, Pages, Actions | Service terms | | | Not reviewed here |

## 5. Commercial redistribution restrictions

What the site redistributes, and on what basis:
- **Daily pages, RSS, `/data/index.json`, league tables** (served by the Worker from the `snapshots` branch): built only from Elexon, NESO and Carbon Intensity data, all of which allow redistribution with credit. Every page carries the credits.
- **Data product downloads** (GB): locked on the public site (`DL_LOCK`), with a note asking visitors to email for access. The note, and Pro's planned "every Great Britain data product download", make the downloads part of a possible commercial offer. Products built on Open-Meteo (`demand`, `demfc`, the forecasts) would then be commercial use of the free API.
- **Europe**: never part of Pro, and downloads stay locked on the public site, because of ENTSO-E's terms. The unsettled national sources are shown on the public site through the proxy (see §4).
- **Octopus tariffs**: shown on the public site, fetched by each browser.

**Legal review:** whether showing Octopus's tariffs on the public site is allowed without consent, and whether "fetched by the visitor's own browser, stored by no one" changes that. Product options, for the owner to choose after advice: ask Octopus for consent; show the tariffs only in the desktop app; or remove them. (Nord Pool's messages were removed on 28 December 2026.)

## 6. Derived-data rights

- What is ConstraintIQ's own work (About page, "What is theirs and what is ours"): the owner-group map (`data/owners.csv`, with sources and change history), station sites placed by hand, battery links, the co-location score, battery revenue per MW, the demand model and its track record, the what-if replays, the daily brief and written findings.
- Terms section 7 claims the design, text, code, analysis and derived figures, lets people quote and share with credit, and asks them to ask before bulk copying, republishing or selling.
- Upstream conditions follow the derived data: Elexon's licence requires any sub-licence to carry the same attribution and require it of further sub-licensees; OGL, NESO and CC BY sources require their credits; derived figures must not be presented as official figures (both Elexon and NESO forbid suggesting endorsement or misrepresenting the data).
- The repository is public on GitHub with no licence file, so the code and the data files in it have no stated reuse licence.

**Legal review:** whether the owner map and the other hand-built files attract database right or copyright, what licence (if any) to put on the repository and on downloads, and how a customer licence for paid downloads would pass on Elexon's sub-licence attribution.

## 7. Subscription terms

None exist. Pro (`#pgPro`) says "Coming soon", lists what it is planned to add and names no prices; `isPro()` is always false. A Stripe checkout and terms of sale were built and removed (commit 92fa16a on the `pro` branch; `docs/gate2-plan.md`).

Before anything is sold, the product needs (each **Legal review**):
- Terms of sale: who sells (an individual or a company), what is supplied, the licence to use the data, renewal and cancellation, refunds, changes to the service, ending access.
- Consumer cancellation rights for digital content, and the rules on subscription contracts and automatic renewal.
- VAT treatment of digital services sold to UK and overseas customers.
- A payments section in Privacy (Stripe sees the customer; the site would keep a key).
- Upstream: an Open-Meteo paid plan (or removing weather from the paid products), and no Europe data in paid features.

## 8. API access

The site has no API of its own. The "API and examples" tab (`API_OWN`) lists the public addresses: `/data/index.json`, `/day/<date>`, `/station/<key>`, `/league`, `/rss.xml`, `/sitemap.xml`, `/og/day/<date>.png` and the app's own link parameters, plus the public source requests the page makes. The proxy (`/proxy/*`) is not an API for others: it answers only the site's own pages and is rate limited (120 calls a minute per address).

A paid API, if ever offered, would need (**Legal review**): API terms with usage limits, key handling, the customer licence (§6), the upstream pass-through (Elexon attribution, NESO credit), and the exclusion of sources that do not allow it (Nord Pool, ENTSO-E's restricted items, Open-Meteo's free tier, the unsettled ones).

## 9. Customer information

None is held: no accounts, no payments, no mailing list. Alerts' email is a `mailto:` draft the user's own mail program sends; the address is kept only in the user's browser. The locked-download note and Pro send people to `enquiries@constraintiq.uk` by email (corrections have their own address), which reaches the owner's mailbox through Cloudflare Email Routing.

Enquiries about data access arrive in a personal mailbox. Since 26 December 2026 the privacy text says so, that addresses are used only to reply or to say when Pro opens, and that emails are deleted within 12 months of the last one; the owner has to keep to that. **Legal review** of the period and the wording. Pro would add customer records (Stripe) and need its own section.

## 10. Liability provisions

Terms section 5: use at own risk; exclusion of liability in contract, tort (including negligence), statutory duty and misrepresentation "to the fullest extent the law allows"; total liability capped at £100; nothing limits liability for death or personal injury from negligence, fraud, or what cannot lawfully be excluded; consumer rights preserved; business users agree the limits are reasonable for a free service. Section 3 disclaims accuracy, completeness and availability, and names the site's own matching and modelling as possible sources of error.

The sources disclaim their data in the same way (Elexon, NESO "as is"; Nord Pool limits its liability to gross negligence or wilful misconduct).

**Legal review:** as §2, points 2, 3 and 5; and whether the cap and exclusions would need to change for paying customers.

## 11. Changes made in this package

- Every data product CSV now carries a `# Credits:` line, and the schema JSON a `credit` per dataset, with the exact statements the sources' licences ask for (`dsCredits`, from each product's datasets in `PROD_DS`): Elexon's BMRS statement, NESO's, OGL, OS, Open-Meteo, the CC BY sources and the Power Station Dictionary. Before, product downloads carried only the generic `STAMP`.
- The year in Elexon's credit follows the current year (`ELX_YR`, `data-elxyr` on the About page and footer, the committee brief), so it no longer needs changing by hand each January.
- A `DATA_LOG` row, "Legal and licensing review".

Nothing else in the product was changed: the findings above are for the owner to decide with advice.

## 12. Not done

- No solicitor has read the terms, the privacy page or this report.
- Chart and table images carry "Source: ConstraintIQ (constraintiq.uk) · Derived from Elexon and NESO data" (`IMG_FOOT`), not Elexon's full statement; Elexon asks for the statement "where possible". Left for a decision, as the footer has little room.
- Cloudflare's and GitHub's service terms, and trade mark checks on the name ConstraintIQ, were not reviewed.
- The unsettled European sources' terms were not re-checked today (last checked 2026-12-14).
- Elexon Insights API usage terms beyond the BMRS data licence: none found published.

## Sources checked

- Elexon, [Copyright licence for BMRS data](https://www.elexon.co.uk/bsc/operations-settlement/bsc-central-services/balancing-mechanism-reporting-agent/copyright-licence-bmrs-data/) and [Copyright, disclaimer and reservation of rights](https://www.elexon.co.uk/disclaimer-and-reservation-of-rights/)
- NESO, [NESO Open Licence](https://www.neso.energy/data-portal/neso-open-licence); dataset licences from `api.neso.energy/api/3/action/package_show`
- Open-Meteo, [Terms and privacy](https://open-meteo.com/en/terms)
- Nord Pool, [REMIT UMM services general terms, 19 November 2024](https://www.nordpoolgroup.com/49aff4/globalassets/download-center/remit/remit-umm-services-general-terms-19.11.2024.pdf)
- Octopus Energy, [Terms of use](https://octopus.energy/policies/terms-of-use/)
- Earlier checks (14 December 2026) recorded in `CLAUDE.md`, Going live, Source terms
