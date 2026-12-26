import assert from "node:assert/strict";
import test from "node:test";
import { analyzeBudget, budgetSchema, DEFAULT_LIMITS, PriceQuote } from "./budgetAnalysis";
import { analyzeDeckBracket } from "./bracketAnalysis";
import { analyzeDeckGameChangers } from "./gameChangerAnalysis";
import { lookupPaperPrices } from "./scryfall";
import type { DeckBracketNumber, DeckPowerAnalysis, DeckResolutionDocument, DeckSection, DeckWinConditionAnalysis } from "./types";

type Row = [string, number | null, number?, DeckSection?, string?];

function deck(rows: Row[]) {
  const prices = new Map<string, PriceQuote>();
  const resolvedCards = rows.map(([name, cents, quantity = 1, section = "mainboard", rarity]) => {
    if (cents !== null) prices.set(name, { cents, set: "abc", checkedAt: "2026-12-26" });
    return { quantity, section, requestedName: name, originalLine: name, lineNumber: 1,
      card: { id: name, oracle_id: name, name, rarity, type_line: "Artifact", cmc: 1,
        layout: "normal", color_identity: [], keywords: [], scryfall_uri: "" } };
  });
  const document: DeckResolutionDocument = {
    format: "edh", parse: { errors: [], entries: [], warnings: [], totalCards: 100, uniqueCards: rows.length },
    result: { resolvedCards, unresolvedCards: [], resolvedCount: rows.length, unresolvedCount: 0 },
  };
  return { document, prices };
}

function scan(rows: Row[], score = 5, targetBracket: DeckBracketNumber = 3) {
  const { document, prices } = deck(rows);
  return analyzeDeckBracket({
    document, targetBracket,
    power: { powerScore: score, dimensions: [] } as unknown as DeckPowerAnalysis,
    winConditions: { combos: { lookupStatus: "ok", exact: [], exactCount: 0 } } as unknown as DeckWinConditionAnalysis,
    gameChangers: analyzeDeckGameChangers(document),
    budget: { prices, limits: DEFAULT_LIMITS },
  });
}

test("Exhibition is exempt, not an escape hatch for other decks", () => {
  const exhibition = scan([["Premium", 200000]], 2, 1);
  assert.equal(exhibition.recommendedBracket, 1);
  assert.equal(exhibition.budget?.plan, null);
  assert.equal(exhibition.budget?.exempt, true);
  assert.equal(scan([["Premium", 200000]], 2, 3).recommendedBracket, 1);
  const higher = scan([["Premium", 200000]], 5, 1);
  assert.equal(higher.recommendedBracket, 5);
  assert.equal(higher.budget?.baseBracket, 2);
  assert.equal(higher.targetAlignment, "above");
  assert.equal(higher.budget?.targetLimit, null);
  assert.equal(scan([["Mana Vault", 200]], 2, 2).recommendedBracket, 4);
});

test("limits are inclusive and both deck and card caps apply", () => {
  for (const [price, quantity, expected] of [
    [1200, 1, 2], [1201, 1, 3], [3000, 1, 3], [3001, 1, 4], [10000, 1, 4], [10001, 1, 5],
    [150, 100, 2], [151, 100, 3], [350, 100, 3], [351, 100, 4], [1000, 100, 4], [1001, 100, 5],
  ]) {
    assert.equal(scan([["Copies", price, quantity]]).recommendedBracket, expected);
  }
  assert.equal(scan([["Premium", 200000]], 5, 5).budget?.plan, null);
  assert.equal(budgetSchema.safeParse(DEFAULT_LIMITS.slice().reverse()).success, false);
});

test("410 and 360 EUR at Clash select only the necessary 25 EUR cards", () => {
  for (const extra of [6000, 1000]) {
    const result = scan([["A", 2500], ["B", 2500], ["C", 2500], ["D", 2500],
      ["Lands", 1000, (25000 + extra) / 1000]]);
    assert.equal(result.targetAlignment, "above");
    assert.equal(result.rulesFloor, 1);
    assert.equal(result.adjustedByRules, false);
    assert.equal(result.budget?.baseBracket, 2);
    assert.equal(result.budget?.over, extra);
    assert.equal(result.budget?.plan?.count, extra === 6000 ? 4 : 1);
    assert.equal(result.budget?.plan?.replacement, extra === 6000 ? 4000 : 1000);
    assert.equal(result.budget?.plan?.perCard, 1000);
    assert.equal(result.budget?.plan?.maximum, extra === 6000 ? 4000 : 1500);
    assert.match(result.targetSummary!, /house budget/);
    assert.doesNotMatch(result.targetSummary!, /rules floor/);
  }
});

test("mandatory commander and companion swaps come first and count only once", () => {
  const budget = scan([
    ["Commander", 5000, 1, "commander"], ["Companion", 4000, 1, "companion"],
    ["Other", 2500, 4], ["Basics", 1000, 22], ["Excluded", 100000, 1, "sideboard"],
  ]).budget!;
  assert.equal(budget.total, 41000);
  assert.deepEqual(budget.plan?.swaps.map(s => [s.name, s.quantity, s.aboveLimit]),
    [["Commander", 1, true], ["Companion", 1, true], ["Other", 1, false]]);
  assert.equal(budget.plan?.removed, 11500);
  assert.equal(budget.plan?.replacement, 4600);
  const expensive = scan([["Single", 20000]]).budget!;
  assert.equal(expensive.plan?.replacement, 3000);
});

test("partial quotes never imply that unpriced cards are free", () => {
  const { document, prices } = deck([["Unknown", null, 2], ["Known", 2500]]);
  document.result.unresolvedCards.push({ section: "mainboard", requestedName: "Missing", quantity: 1,
    originalLine: "Missing", lineNumber: 3, reason: "not found" });
  const budget = analyzeBudget(document, prices, 2, 2);
  assert.equal(budget.total, 2500);
  assert.equal(budget.complete, false);
  assert.equal(budget.floor, 3);
  assert.deepEqual(budget.missing.map(m => m.name).sort(), ["Missing", "Unknown"]);
  assert.equal(scan([["No prices", null]]).recommendedBracket, 2);
});

test("rarity estimates use quantities and leave unknown rarities out", () => {
  const budget = scan([
    ["A", null, 2, "mainboard", "common"], ["B", null, 3, "mainboard", "uncommon"],
    ["C", null, 1, "companion", "rare"], ["D", null, 1, "commander", "mythic"],
    ["E", null, 1, "mainboard", "special"], ["F", 38, 2, "mainboard", "mythic"],
    ["G", null, 3, "sideboard", "rare"],
  ]).budget!;
  assert.equal(budget.priced, 2);
  assert.equal(budget.estimatedCopies, 7);
  assert.equal(budget.estimatedTotal, 1150);
  assert.equal(budget.total, 1226);
  assert.equal(budget.complete, false);
  assert.deepEqual(budget.missing, [{ name: "E", quantity: 1 }]);
  assert.deepEqual(budget.fallbackCards.map(c => c.cents), [500, 250, 100, 50]);
});

test("rarity estimates affect floors and swaps but never raise Exhibition", () => {
  const rows: Row[] = [["New card", null, 71, "mainboard", "mythic"]];
  const result = scan(rows);
  const budget = result.budget!;
  assert.equal(result.recommendedBracket, 4);
  assert.equal(result.targetAlignment, "above");
  assert.equal(budget.total, 35500);
  assert.equal(budget.complete, true);
  assert.equal(budget.provisional, true);
  assert.equal(budget.plan?.swaps[0].source, "rarity");
  assert.equal(budget.plan?.count, 2);
  assert.equal(budget.plan?.replacement, 400);
  assert.match(result.summary, /Rarity estimates/);
  assert.equal(scan(rows, 2).recommendedBracket, 1);
  assert.equal(scan(rows, 2).budget?.plan, null);
});

test("real nonfoil EUR outranks rarity during a lookup outage; promos do not", () => {
  const { document, prices } = deck([
    ["Regular", null, 1, "mainboard", "rare"],
    ["Promo", null, 1, "mainboard", "rare"],
    ["Compared", 80, 1, "mainboard", "rare"],
  ]);
  for (const { card } of document.result.resolvedCards) {
    Object.assign(card, { prices: { eur: "1.20" }, nonfoil: true, promo: card.name === "Promo",
      oversized: false, set: "tst", games: ["paper"] });
  }
  const budget = analyzeBudget(document, prices, 3, 2, DEFAULT_LIMITS, true);
  assert.equal(budget.lookupIncomplete, true);
  assert.equal(budget.priced, 2);
  assert.equal(budget.estimatedCopies, 1);
  assert.equal(budget.total, 450);
  assert.deepEqual(budget.fallbackCards.map(c => c.source), ["rarity", "single"]);
});

test("paper lookup batches Oracle IDs, ignores foil/default prices, and tolerates outages", async t => {
  const ids = [1, 2, 3].map(i => "00000000-0000-0000-0000-00000000000" + i);
  const cards = ids.map(oracle_id => ({ oracle_id, prices: { eur: "99.99" } }));
  const calls: string[] = [];
  t.mock.method(globalThis, "fetch", async (url: string) => {
    calls.push(new URL(url).searchParams.get("q")!);
    if (calls.length > 1) throw new Error("Offline");
    return Response.json({ data: [
      { oracle_id: ids[0], set: "aaa", prices: { eur: "1.05", eur_foil: "0.01" } },
      { oracle_id: ids[1], set: "bbb", prices: { eur: null, usd: "1.00" } },
    ] });
  });
  const quotes = await lookupPaperPrices([cards[0], cards[0], cards[1]]);
  assert.match(calls[0], /game:paper is:nonfoil -is:promo -is:oversized eur>0 prefer:eur-low/);
  assert.equal(quotes.prices.get(ids[0])?.cents, 105);
  assert.equal(quotes.prices.has(ids[1]), false);
  assert.equal(quotes.lookupIncomplete, false);
  const partial = await lookupPaperPrices(cards);
  assert.equal(calls.length, 2);
  assert.equal(partial.prices.size, 1);
  assert.equal(partial.lookupIncomplete, true);
  assert.equal(partial.prices.get(ids[0])?.cents, 105);
});
