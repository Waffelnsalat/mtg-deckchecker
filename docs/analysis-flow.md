# Analysis Flow

This document explains how a submitted EDH decklist moves through the app, how the final analysis is assembled, and where the current weak spots are likely to be.

## Request Flow

```mermaid
flowchart TD
  Browser[Browser UI<br/>public/*.js] --> AnalyzeEndpoint[POST /api/edh/decklists/analyze<br/>src/app.ts]
  AnalyzeEndpoint --> ValidateBody[Validate request body<br/>zod schema]
  ValidateBody --> ResolveDocument[resolveDecklistForAnalysis<br/>src/deckExport.ts]
  ResolveDocument --> ParseDecklist[parseDecklist<br/>src/decklist.ts]
  ParseDecklist --> Scryfall[resolveDeckEntries<br/>src/scryfall.ts]
  Scryfall --> ValidateDeck[validateEdhDeck<br/>src/deckValidation.ts]
  ValidateDeck -->|valid| AnalysisPipeline[Analysis pipeline<br/>src/app.ts]
  ValidateDeck -->|soft validation issues| LimitedAnalysis[Limited analysis<br/>validation returned with results]
  LimitedAnalysis --> AnalysisPipeline
  ValidateDeck -->|hard parse/resolve failure| Error400[400/502 no analysis]
  AnalysisPipeline --> Sources[Build source status<br/>Scryfall + EDHREC + Spellbook + Recommander]
  Sources --> Response[Return document + validation + sources + analysis]
  Response --> Render[Render results<br/>public/*.js]
```

Important detail: `/api/edh/decklists/analyze` now uses a lenient resolver. Soft EDH validation issues are returned with the analysis so the UI can show a clear "Analysis Limited" warning. Strict flows such as `/api/edh/decklists/resolve` and `/api/edh/decklists/export` still reject invalid EDH decks.

## Analysis Dependency Graph

```mermaid
flowchart TD
  Document[DeckResolutionDocument<br/>resolved cards + parse data]

  Document --> Draw[drawAnalysis]
  Document --> WinConditions[winConditionAnalysis]
  WinConditions --> Spellbook[Commander Spellbook lookup]

  Document --> EDHREC[EDHREC lookup]
  Draw --> Consistency[consistencyAnalysis]
  WinConditions --> Consistency

  Document --> Strategy[strategyAnalysis]
  WinConditions --> Strategy
  EDHREC --> Strategy

  Document --> WinStrategy[winStrategyAnalysis]
  Strategy --> WinStrategy
  WinConditions --> WinStrategy

  Document --> Commander[commanderAnalysis]
  Strategy --> Commander
  WinStrategy --> Commander
  WinConditions --> Commander

  Document --> GameChangers[gameChangerAnalysis]
  Document --> Structure[deckAnalysis]
  Document --> LandBase[landBaseAnalysis]
  Document --> Ramp[rampAnalysis]
  Document --> Protection[protectionAnalysis]
  Document --> Recursion[recursionAnalysis]
  Document --> Removal[interactionAnalysis: removal]
  Document --> SpellInteraction[interactionAnalysis: stack/stax/graveyard]
  Document --> AdvancedRoles[advancedCardScan]

  Commander --> Power[powerAnalysis]
  Structure --> Power
  LandBase --> Power
  Ramp --> Power
  Draw --> Power
  Consistency --> Power
  GameChangers --> Power
  Protection --> Power
  Recursion --> Power
  WinConditions --> Power
  Removal --> Power
  SpellInteraction --> Power
  Strategy --> Power
  WinStrategy --> Power

  Document --> Bracket[bracketAnalysis]
  Power --> Bracket
  GameChangers --> Bracket
  WinConditions --> Bracket

  Document --> SourceStatus[Source status metadata]
  EDHREC --> SourceStatus
  Spellbook --> SourceStatus
  Recommander --> SourceStatus

  Document --> Recommendations[recommendationAnalysis]
  Commander --> Recommendations
  Bracket --> Recommendations
  Power --> Recommendations
  Strategy --> Recommendations
  WinStrategy --> Recommendations
  Structure --> Recommendations
  LandBase --> Recommendations
  Ramp --> Recommendations
  Draw --> Recommendations
  Consistency --> Recommendations
  Protection --> Recommendations
  Recursion --> Recommendations
  WinConditions --> Recommendations
  Removal --> Recommendations
  SpellInteraction --> Recommendations
  EDHREC --> Recommendations
  Recommander[Recommander lookup] --> Recommendations

  Power --> Weaknesses[weaknessAnalysis]
  Strategy --> Weaknesses
  WinStrategy --> Weaknesses
  Structure --> Weaknesses
  Ramp --> Weaknesses
  Draw --> Weaknesses
  Consistency --> Weaknesses
  Protection --> Weaknesses
  Recursion --> Weaknesses
  WinConditions --> Weaknesses
  Removal --> Weaknesses
  SpellInteraction --> Weaknesses
  AdvancedRoles --> Weaknesses
```

## Result Calculation

| Result area | Main source file | Main inputs | Output role |
| --- | --- | --- | --- |
| `document` | `src/deckExport.ts` | raw decklist, commander options, Scryfall cards, validation | The canonical resolved deck object used by every later step. |
| `sources` | `src/app.ts` | document, EDHREC, Commander Spellbook, Recommander, recommendations | Reports whether each external source was ready, partial, or failed, and which result areas may be affected. |
| `structure` | `src/deckAnalysis.ts` | resolved deck cards | Counts lands, card types, curve, average mana value, and baseline shell health. |
| `landBase` | `src/landBaseAnalysis.ts` | resolved deck cards | Scores land count, tapped lands, fixing, fetches, utility lands, and risky lands. |
| `ramp` | `src/rampAnalysis.ts` | resolved deck cards | Finds stable ramp, burst mana, land acceleration, fixing, and cost reduction. |
| `draw` | `src/drawAnalysis.ts` | resolved deck cards | Finds draw, card selection, and repeatable card advantage. |
| `consistency` | `src/consistencyAnalysis.ts` | document, draw, strategy, win conditions | Scores tutors, access effects, selection support, and combo consistency. |
| `protection` | `src/protectionAnalysis.ts` | resolved deck cards | Finds broad protection, targeted protection, bounce, flicker, and equipment protection. |
| `recursion` | `src/recursionAnalysis.ts` | resolved deck cards | Scores graveyard, hand, replay, mass, and library recursion. |
| `removal` | `src/interactionAnalysis.ts` | resolved deck cards | Scores targeted removal, sweepers, tempo answers, and hand attack. |
| `spellInteraction` | `src/interactionAnalysis.ts` | resolved deck cards | Scores counterspells, stack interaction, stax pieces, and graveyard hate. |
| `winConditions` | `src/winConditionAnalysis.ts` | document, Commander Spellbook | Finds finishers and exact combo lines. |
| `strategy` | `src/strategyAnalysis.ts` | document, win conditions, EDHREC, user strategy preference | Detects the main archetype, sub-strategies, key cards, and synergy. |
| `winStrategy` | `src/winStrategyAnalysis.ts` | document, strategy, win conditions | Explains how the deck is expected to win. |
| `commander` | `src/commanderAnalysis.ts` | document, strategy, win strategy, win conditions | Scores command-zone impact, dependency, ceiling, roles, and commander involvement in combos. |
| `power` | `src/powerAnalysis.ts` | most analysis modules | Combines dimensions into power index, power score, tier, strengths, and weaknesses. |
| `bracket` | `src/bracketAnalysis.ts` | document, power, game changers, win conditions, target bracket | Turns the power read and bracket rule signals into the recommended Commander bracket. |
| `recommendations` | `src/recommendationAnalysis.ts` | most analysis modules, power, bracket, EDHREC, Recommander | Suggests upgrade or downshift cards based on gaps, target bracket, and the dimension blocking the requested bracket. |
| `weaknesses` | `src/weaknessAnalysis.ts` | power, strategy, win strategy, structure, role modules, advanced roles | Explains which opposing plans and hate pieces are likely to pressure the deck. |

## Power Score Shape

`src/powerAnalysis.ts` does not simply average all module scores. It builds six weighted dimensions first:

```mermaid
flowchart LR
  Ramp --> Speed
  LandBase --> Speed
  Structure --> Speed
  WinStrategy --> Speed
  Consistency --> Speed
  Commander --> Speed
  GameChangers --> Speed
  WinConditions --> Speed

  Consistency --> ConsistencyDim[Consistency]
  Draw --> ConsistencyDim
  Strategy --> ConsistencyDim
  WinStrategy --> ConsistencyDim
  Commander --> ConsistencyDim
  WinConditions --> ConsistencyDim

  Removal --> Interaction
  SpellInteraction --> Interaction
  Commander --> Interaction

  Protection --> Resilience
  Recursion --> Resilience
  Strategy --> Resilience
  Commander --> Resilience

  WinConditions --> Closing
  Strategy --> Closing
  WinStrategy --> Closing
  Consistency --> Closing
  Commander --> Closing

  LandBase --> Mana
  Structure --> Mana
  Ramp --> Mana
  Commander --> Mana

  Speed --> PowerScore
  ConsistencyDim --> PowerScore
  Interaction --> PowerScore
  Resilience --> PowerScore
  Closing --> PowerScore
  Mana --> PowerScore
```

The final `powerScore` is derived from an internal `powerIndex`. After the weighted dimensions are combined, extra adjustments are applied for combo pressure, commander impact, game changers, plan clarity, weak ramp, weak draw, weak interaction, and weak mana.

High-power shells also get hand-selection context. Low-curve, tutor-heavy, combo-focused decks are expected to mulligan more aggressively, so the power read can add a small amount of leverage when the opening-hand quality is structurally better than a casual keep-any-seven deck.

Category targets are not hard caps. If a deck plays more draw, ramp, protection, recursion, or interaction than the baseline asks for, the overflow is dampened instead of treated as a direct failure. This keeps intentional redundancy from collapsing a category score just because it exceeds the expected count.

## Bracket Calculation Shape

```mermaid
flowchart TD
  PowerScore[Power score + dimensions] --> PowerBracket[Power bracket read]
  GameChangers[Total Game Changers and Permanent Fast Mana subset] --> RulesFloor[Rules floor]
  TwoCardCombos[Exact two-card combos] --> RulesFloor
  ExtraTurns[Extra turn count] --> RulesFloor
  LandDenial[Mass land denial count] --> RulesFloor
  PowerBracket --> Base[Bracket without budget]
  RulesFloor --> Base
  Base --> FinalBracket[Recommended bracket]
  Base --> Budget[Optional house budget for brackets 2-4]
  Prices[Scryfall EUR estimates] --> Budget
  Budget --> FinalBracket
  TargetBracket[Optional user target bracket] --> TargetComparison[Target fit explanation]
  FinalBracket --> TargetComparison
```

The recommendation is the higher of the estimated power bracket and the detected floor. See the [Wizards update of December 14, 2026](https://magic.wizards.com/en/news/announcements/commander-brackets-beta-update-december-14-2026) and the [two Commander unbans](https://magic.wizards.com/en/news/announcements/commander-banned-and-restricted-december-14-2026). Commander legality comes from Scryfall, not the Game Changer list.

| Bracket | Approximate setup turns | Game Changers | Of which Permanent Fast Mana |
| --- | --- | --- | --- |
| 1 Exhibition | 9 | 0 | 0 |
| 2 Battlecruiser | 8 | 0 | 0 |
| 3 Clash | 7 | 3 | 0 |
| 4 High-Power | 5 | 6 | 3 |
| 5 Unlimited | No target | Unlimited | Unlimited |

Only the official Permanent Fast Mana category counts for the subset (not Sol Ring or general ramp tags). Planned two-card combos and multiple extra turns point to at least 4. Mass land denial points to 5. Unlimited includes cEDH but does not certify competitive strength. The numeric score thresholds and +/- modifiers are local estimates, not Wizards rules.

The optional house budget is applied **after** power and rules. Exhibition is exempt only when the baseline is 1. Otherwise, take the higher of the baseline and the first bracket satisfying both caps: 2 (EUR 150 / 12), 3 (350 / 30), 4 (1,000 / 100), then 5 (unlimited). The selected target controls the swap plan, not the minimum price bracket. For the analysis API, omit `budgetLimits` for defaults, use `null` to disable or send three nondecreasing `{deck, card}` pairs for 2-4 in integer euro cents.

Scryfall searches group Oracle IDs with `game:paper is:nonfoil -is:promo -is:oversized eur>0 prefer:eur-low`. This compares [Cardmarket-based estimates](https://scryfall.com/docs/faqs/where-do-scryfall-prices-come-from-7), not seller listings. Quotes are cached for six hours. Count commander(s), mainboard and companion with quantities. If no comparison quote is available, use a verified regular paper printing's EUR price, then a labeled estimate per copy based on the resolved printing (common EUR 0.50, uncommon 1, rare 2.50, mythic 5). These provisional values participate in both caps and swaps. Other unpriced rarities and unresolved cards remain excluded. A failed lookup is flagged separately from a successful search without prices.

Replace every over-limit copy first, then add the most expensive remaining copies until the savings cover the gap after reserving 40% for replacements (subject to both caps). At EUR 410 targeting 350, four EUR 25 cards free EUR 100, with EUR 40 for replacements. At EUR 360, one EUR 25 card is enough: EUR 15 maximum, EUR 10 planned.

Before pricing, `src/bracketAnalysis.ts` applies target-aware soft boundaries:

- Near misses can read as `3-`, `4-`, or the matching bracket when the score is close and the combined gate gap is still small.
- If the user expected Bracket 2 or Bracket 3 and the deck is only slightly over, the read can stay at `2+` or `3+`.
- The current near-score margins are 0.24 for Bracket 3, 0.36 for Bracket 4, and 0.24 for Bracket 5.
- The current combined gate-gap budgets are 14 for Bracket 3, 16 for Bracket 4, and 12 for Bracket 5.
- The current over-target tolerance is 0.36 for Bracket 2 and Bracket 3.

Target tolerance never lowers the floor. The tool uses exact Commander Spellbook matches as evidence of intended two-card combos and checks for multiple extra-turn cards or an explicit grant of several turns. Missing data, accidental combos and repeated use of a single spell need manual review. Setup turns are expectations, not predicted wins.

## Key Weak Spots

| Area | Why it can be fragile | Where to inspect first |
| --- | --- | --- |
| Limited-analysis confidence | Invalid or incomplete decks can now receive partial analysis, but those results are less reliable and must stay clearly marked in the UI. | `src/deckExport.ts`, `src/app.ts`, `public/app.js`, `public/deck-identity.js`, focused `public/*.js` renderers |
| External service dependence | Scryfall is required for card resolution. Commander Spellbook, EDHREC, and Recommander can change or fail independently. The `sources` result must make that visible immediately. | `src/scryfall.ts`, `src/commanderSpellbook.ts`, `src/edhrec.ts`, `src/recommander.ts`, `src/app.ts` |
| Regex-based card role detection | Many effects are inferred from oracle text patterns. New card wording can be missed or misclassified. | `src/advancedCardScan.ts`, `src/drawAnalysis.ts`, `src/rampAnalysis.ts`, `src/interactionAnalysis.ts` |
| Large strategy rules file | Strategy detection has many overlapping archetype rules, so small changes can affect many decks. | `src/strategyAnalysis.ts`, `src/strategyAnalysis.test.ts` |
| Large recommendation rules file | Recommendations combine static cards, bracket target, EDHREC, Recommander, and weak-topic logic. Priority bugs can be subtle. | `src/recommendationAnalysis.ts`, `src/recommendationAnalysis.test.ts` |
| Score explainability | Power score is weighted and then adjusted, so a surprising final number may require checking several modules. | `src/powerAnalysis.ts`, `src/bracketAnalysis.ts` |
| Frontend response coupling | The browser expects many specific analysis fields. Backend response changes can silently break rendering. | `public/app.js`, focused `public/*.js` renderers, `src/types.ts` |

## Debugging A Suspicious Result

1. Check `document.result.resolvedCards` first. Bad card resolution poisons every later result.
2. Check validation issues and commander section assignment. Wrong commander identity changes color profile, strategy, and recommendations.
3. Inspect the focused module result before looking at power. For example, debug `ramp` before debugging `power.speed`.
4. Inspect `strategy` and `winStrategy` before `commander`, `power`, `bracket`, and `recommendations`, because several later modules depend on them.
5. If bracket looks too high, inspect `bracket.signals` for Game Changers, exact two-card combos, extra turns, and mass land denial.
6. Check `sources` before trusting a surprising result. If EDHREC, Commander Spellbook, or Recommander is limited, the affected strategy, combo, bracket, or recommendation sections may be less complete.
7. If recommendations look odd, inspect target bracket, weak topic scores, EDHREC context, and whether Recommander cards were classified into a topic.

## Fast Orientation

For the normal analyze endpoint, the exact orchestration order is in `src/app.ts` inside `POST /api/edh/decklists/analyze`. The best tests for understanding intended behavior are usually the matching `*.test.ts` files next to each module.
