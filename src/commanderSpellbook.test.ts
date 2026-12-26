import assert from "node:assert/strict";
import test from "node:test";
import { lookupDeckInfiniteCombos } from "./commanderSpellbook";
import { lookupRecommanderRecommendations } from "./recommander";
import { DeckResolutionDocument } from "./types";

test("a successful HTTP response without usable source data is not a successful lookup", async (t) => {
  const original = globalThis.fetch;
  t.after(() => { globalThis.fetch = original; });
  globalThis.fetch = async () => Response.json({ result_code: "success", data: { recommendations: [] } });
  const document = { result: { resolvedCards: Array.from({ length: 7 }, (_, i) => ({
    section: i ? "mainboard" : "commander", quantity: 1, card: { name: "Schema Test " + i },
  })) } } as DeckResolutionDocument;
  assert.equal((await lookupDeckInfiniteCombos(document)).lookupStatus, "unavailable");
  assert.equal(await lookupRecommanderRecommendations(document), null);
});

test("concurrent and repeated combo lookups share one Spellbook request", async () => {
  const originalFetch = globalThis.fetch;
  let requests = 0;
  globalThis.fetch = async () => {
    requests += 1;
    await new Promise((resolve) => setTimeout(resolve, 10));
    return new Response(JSON.stringify({ results: { included: [] } }), { status: 200 });
  };

  const document = {
    result: {
      resolvedCards: [{
        section: "commander",
        quantity: 1,
        requestedName: "Cache Test Commander",
        card: { name: "Cache Test Commander" },
      }],
    },
  } as DeckResolutionDocument;

  try {
    const [first, second] = await Promise.all([
      lookupDeckInfiniteCombos(document),
      lookupDeckInfiniteCombos(document),
    ]);
    const repeated = await lookupDeckInfiniteCombos(document);
    assert.equal(requests, 1);
    assert.deepEqual(first, second);
    assert.deepEqual(first, repeated);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
