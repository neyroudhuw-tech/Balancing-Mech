# Ownership mapping governance (WP-025)

How ConstraintIQ's owner map is kept, changed and traced. The map assigns each station (Elexon station key) to one
or more owner groups with equity stakes. It splits payments by stake on League tables, Battery revenue, Insights and
the owner CSVs.

## Files

| File | What it holds | Edited by |
|---|---|---|
| `data/owners.csv` | The map as it stands: `station_key, station, owner_group, share, basis, source, note, effective_from, effective_to`, one row per stake | Hand, or the Admin page's "Write to repo" |
| `data/owners-changes.csv` | Its change history: every row added, changed or removed, with `date`, `by` and `reason` | `npm run owners:log -- --log "why"`, or the Admin page automatically |
| `app/index.html` (`OWNERS:BEGIN` block) | `OWNERS`, `OWNER_VIA_LEAD`, `OWNER_SRC`, `OWNER_REF` (each row's source and note), `OWNER_LOG`, `OWNER_ED` | `npm run owners` only |

The history starts with the map's first publication on 27 November 2026 (commit 2d39403, 86 rows). It was rebuilt
from the repository's own history, so it records only what git shows.

## Requirements and where they are met

| Requirement | How |
|---|---|
| Ownership history | `effective_from` / `effective_to` per stake (`ownersOf(key, lead, D)` takes the stakes in force on D); `data/owners-changes.csv` records how the map itself changed |
| Effective dates | As above. None is recorded yet: there are no verified dates. The page says "dates not recorded" rather than guessing |
| Source references | `source` per row, carried into the page (`OWNER_REF`), the drill-down, the asset profile and the owner CSVs |
| Joint venture percentages | `share` per row. Shares must add to 1 on every date (`sync-owners.mjs` checks) |
| Confidence levels | `OWN_CONF`: verified (checked against `source`), high (in the map by lead party: UNVERIFIED), inferred (lead-party name rule: INFERRED), unmapped |
| Correction workflow | See below |
| Change history | `data/owners-changes.csv`, required to match `owners.csv` (`checkLog`, run by `npm run owners` and the test) |
| Unmapped asset reporting | League tables, "Unmapped stations and the owner map" (`ownGovHtml`, `unmappedRows`): stations paid in the period with no owner group, their share of the money, a CSV and "Suggest an owner"; Admin's "Needs an owner" list |

## Tracing an assignment

`ownTrace(h)` gives each stake's method:

- **Verified**: "Checked against its source: <link>."
- **High**: "In the owner map because the lead party belongs to <group>; ownership not separately checked." (and its
  source where one is recorded)
- **Inferred**: "Not in the owner map: the lead party "<name>" matches the rule <regex> for <group>." (`LEAD_OWNER`)
- **Unmapped**: "Not in the owner map, and the lead party matches no rule."
- A station changed on the Admin page but not yet written to the repo says so.

It is shown in the owner drill-down (hover on the confidence), the asset profile, and the `method` column of the
owner CSVs. "Download the owner map with sources" gives every row with its method.

## Reproducing an earlier analysis

- Every owner CSV records the edition it used: `# Owner map as recorded on <date> (<rows> rows, <changes> changes
  in its history)`.
- `npm run owners:log -- --at YYYY-MM-DD --out owners-then.csv` rebuilds `owners.csv` as it was recorded at the end
  of that date. Put it in place of `data/owners.csv`, run `npm run owners`, and the page uses that map.
- Effective dates and recorded dates are different things: effective dates say when ownership changed in reality
  (so a period uses the stakes in force on its last day); recorded dates say when the map learnt of it.

## Correction workflow

1. A correction arrives: "Suggest an owner" on League tables or "Suggest a correction" in a station's profile opens
   an email to `corrections@constraintiq.uk` with the station, what is shown now and the edition, asking for the
   groups, stakes, date and a published source.
2. Check the source. Only a published document makes a row `checked`; otherwise `lead party` with a note.
   For batteries (28 December 2026): the company that trades a battery is not its owner. The Capacity Market register
   (NESO Open Data Licence) names each unit's company and its parent, and some component IDs are the BM unit itself; a
   parent there can be out of date, so look for later sales. Where co-owners are known but their shares are not
   published, name them together as one group ("… and … (split not published)") rather than guess a split. Where
   evidence is thin or conflicts, leave the battery unmapped.
3. Change `data/owners.csv` (or use the Admin page). Date the stakes if the change has a date: close the old row
   with `effective_to` and add the new one with `effective_from`, so earlier periods keep the old owner.
4. Record it: `npm run owners:log -- --log "what and why, with the source" --by "name"`. The Admin page's "Write to
   repo" does this itself with the reason typed in its confirmation.
5. `npm run owners`, then `npm test` (fails if the history doesn't account for every row), then commit both files
   and the page together.
