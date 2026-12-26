# Card Role Audit

## Release scan: 2026-12-26

The former set snapshot was retrieved on 2026-08-03. It included previews, not complete
releases (for example 15 HOB worksheet rows and one TRC row). The refreshed
[set catalog](../data/scryfall-sets.json) contains 1,070 records, including future products.
The [scan](../data/release-scans/2026-12-26/roles.tsv) includes all 29 dated 2026 sets
through December 26 other than tokens and memorabilia, plus FDC (Scryfall dates the set
to 2024; [Wizards released the decks in October 2026](https://magic.wizards.com/en/news/announcements/foundations-commander-decklists)).
The other list covers new paper cards in ongoing products, not all reprints or all extras.
The scan uses the default Scryfall card search, one entry per Oracle ID per set, not per variant.

- 4,800 rows, 4,119 distinct IDs, 3,876 Commander-legal IDs. No legal card was left
  without a detected role. Eight rows without roles are outside Commander legality.
- 1,016 legal IDs have no entry in the prior ledger. The scan is automatic, **not**
  a manual sign-off or a check of every synergy, deck score, combo or rule.
- [Name-only files](../data/release-scans/2026-12-26/) accompany the results.
  The progress command compares scanned IDs with the ledger, superseding old preview
  counts without overwriting worksheets. Other sets still use existing worksheet counts.
- Scope: Lorwyn Eclipsed, TMNT, Secrets of Strixhaven, Marvel Super Heroes,
  [The Hobbit](https://magic.wizards.com/en/news/feature/the-hobbit-release-notes),
  [Reality Fracture](https://magic.wizards.com/en/news/feature/reality-fracture-release-notes),
  [Mystery Booster Commander Edition](https://magic.wizards.com/en/news/feature/mystery-booster-commander-edition-release-notes),
  [Star Trek](https://magic.wizards.com/en/news/feature/star-trek-release-notes),
  [Star Trek Commander](https://magic.wizards.com/en/news/announcements/star-trek-commander-decklists),
  related Commander/Eternal sets, promos and other sets listed in the command below.
- The Commander validator distinguishes format legality from eligibility to lead the deck.
  [Vehicle and Spacecraft eligibility](https://magic.wizards.com/en/news/announcements/edge-of-eternities-update-bulletin)
  requires power and toughness. Rulebreaker exceptions use English Oracle wording, not names.
  They change validation, not mana-base or recommendation heuristics. The extra spell color
  is inferred from the first applicable spell. Format legality uses Scryfall when available.

```bash
npm run audit:cards -- refresh-sets
npm run audit:cards -- scan 2026-01-01 2026-12-26 pf26 pw26 ecc ecl pecl yecl pl26 pza tmc tmt psos soa soc sos ysos msc msh hob hoc slz fra frc fdc pfra mbc trk trc sds punk yfra
npm run audit:cards -- progress
```

### Integration checks

Snapshot, not uptime guarantees. Scryfall collection and paper EUR search returned
12 cards and 12 quotes. Named exact and fuzzy searches resolved Pure Energy and
Lightning Bolt, and image delivery returned JPEG data. Set search used pagination
and honored a rate-limit pause. Commander Spellbook found Heliod, Sun-Crowned plus
Walking Ballista. Recommander returned 167 ranked suggestions. Archidekt deck
7184014 imported 100 entries. Moxfield returned HTTP 403: use a text export instead.
EDHREC is covered by the 1.6.1 regression tests and the release smoke test.
Local report and export routes are not external services.

This workflow reviews Magic cards set by set, oldest first, so wording gaps and missing mechanics can be found once and kept covered by tests.

## Files

- `data/scryfall-sets.json`: generated list of every Scryfall set, sorted by release date.
- `data/card-role-set-progress.json`: generated progress state for every set.
- `data/card-role-set-progress.tsv`: generated readable progress table for every set.
- `data/card-name-lists/<set>-card-names.txt`: generated card-name-only lists for reviewed sets.
- `data/card-name-lists-index.tsv`: generated index of card-name-only lists.
- `data/card-role-audit.json`: manual review ledger, keyed by `oracleId`.
- `data/card-role-worksheets/<set>-role-review.tsv`: generated manual review worksheets.
- `docs/card-role-todo.md`: larger follow-up list for tag taxonomy and analyzer design work.
- `scripts/card-role-audit.ts`: CLI for refreshing set data and finding the next open set.

## Commands

```bash
npm run audit:cards -- refresh-sets
npm run audit:cards -- summary
npm run audit:cards -- next-set
npm run audit:cards -- set lea
npm run audit:cards -- worksheet lea
npm run audit:cards -- import-worksheet lea
npm run audit:cards -- progress
npm run audit:cards -- names reviewed
```

## Review Rule

Review each `oracle_id` once. Reprints are skipped automatically unless Oracle wording changes require a new decision later.

The normal loop is:

1. Run `npm run audit:cards -- next-set`.
2. Run `npm run audit:cards -- worksheet <set>` to create a TSV review file.
3. Review the listed cards in Scryfall and in the worksheet.
4. Fill `auditStatus`, `expectedRoles`, `needsCodeChange`, `tagDecision`, and `manualNotes` in the worksheet.
5. Run `npm run audit:cards -- import-worksheet <set>` to copy reviewed rows into `data/card-role-audit.json`.
6. For `missing` or `wrong` entries, add or adjust analyzer tags and tests.
7. Rerun the audit command until the set has no open cards.
8. Run `npm run audit:cards -- progress` to refresh the edition progress overview.
9. Run `npm run audit:cards -- names reviewed` to refresh plain card-name lists for reviewed editions.

The worksheet is for human review and can be imported after editing. The ledger is the source of truth for completed decisions. Do not regenerate a worksheet over manual edits before importing it.

## Set Progress

The progress command marks every tracked Scryfall set as:

- `done`: worksheet exists and every unique oracle ID in the set is reviewed.
- `in_progress`: at least one card is reviewed, but open cards remain.
- `pending`: no reviewed cards are known locally yet.

`progressKnown` is `true` when a worksheet exists for the set, because the command can count total unique oracle IDs from that worksheet. Without a worksheet, progress can only use existing ledger entries.

## Card Name Lists

The names command writes simple one-name-per-line lists. By default it only writes sets that have local review progress.

- `npm run audit:cards -- names reviewed`: writes lists for reviewed or in-progress sets.
- `npm run audit:cards -- names lea`: writes one specific set.
- `npm run audit:cards -- names all`: writes every tracked Scryfall set.

The list removes duplicate names inside a set, so alternate print variants do not appear multiple times.

## Statuses

- `covered`: current analyzer output matches the expected role decision.
- `missing`: a role should exist but is not detected yet.
- `wrong`: the analyzer assigns a misleading role.
- `intentional_ignore`: the card is not strategically relevant for this analyzer.
- `needs_decision`: the card needs human review before code changes.
- `unsupported`: accepted gap for later work.

## Tag Decisions

When a card exposes a missing mechanic, record the decision before coding it:

```json
{
  "oracleId": "...",
  "name": "Fastbond",
  "firstSet": "lea",
  "releasedAt": "1993-08-05",
  "expectedRoles": ["land_acceleration", "extra_land_play"],
  "actualRoles": [],
  "status": "missing",
  "needsCodeChange": true,
  "tagDecisions": [
    {
      "tag": "extra_land_play",
      "action": "add_new",
      "layer": "mechanic",
      "note": "Extra land plays should support land acceleration scoring."
    }
  ]
}
```

If a new tag is added, wire it into the right layer:

- Core score tags affect module scores and recommendations.
- Strategy tags help identify archetypes.
- Mechanic tags preserve wording/mechanic knowledge and may later feed scores.

In the worksheet, write tag decisions as `tag:action:layer:note`. Multiple decisions can be separated with ` | `.

Example:

```text
extra_land_play:add_new:mechanic:Extra land wording is not covered yet | land_acceleration:use_existing:coreScore:Should count as ramp support
```
