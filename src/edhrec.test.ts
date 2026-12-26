import assert from "node:assert/strict";
import test from "node:test";
import { lookupCommanderEdhrecInsights } from "./edhrec";

function commanderHtml(slug: string, bracket?: number, overrides = {}) {
  const rec = {
    cardId: "frantic-search", category: "top-cards", name: "Frantic Search",
    synergy: 0.43, lift: 2.51, inclusion: 0.66, numDecks: 66, potentialDecks: 100,
  };
  const page = {
    route: { section: "commandersFeatured", cardSlug: slug, bracket: bracket && `bracket-${bracket}` },
    featured: { rec: { numDecks: 100, role: "commander", cardId: slug } },
    optionsFilters: { tags: [{ slug: "spellslinger", label: "Spellslinger", count: 25 }] },
    gallery: {
      categories: [
        { slug: "top-cards", label: "Top Cards" },
        { slug: "instants", label: "Instants" },
        { slug: "high-lift-cards", label: "High Lift" },
      ],
      recs: [
        rec, { ...rec, category: "instants" },
        { ...rec, category: "high-lift-cards", name: "Opt", cardId: "opt", synergy: -0.02 },
        { ...rec, name: "Invalid", cardId: "../invalid" },
      ],
    },
    ...overrides,
  };
  const row = '0:{"c":[]}\n4f:' + JSON.stringify(["$", "$L40", null, { page }]) + "\n";
  return [row.slice(0, 44), row.slice(44)]
    .map((part) => `<script>self.__next_f.push(${JSON.stringify([1, part])})</script>`)
    .join("");
}

test("reads split EDHREC records and keeps lift separate from synergy", async (t) => {
  const urls: string[] = [];
  t.after(mockFetch((input) => {
    urls.push(String(input));
    return textResponse(commanderHtml("kess-dissident-mage", 4));
  }));
  const result = await lookupCommanderEdhrecInsights(createDocument("Kess, Dissident Mage"), 4);
  assert.deepEqual(urls, ["https://edhrec.com/commanders/kess-dissident-mage/bracket-4"]);
  assert.ok(result);
  assert.equal(result.pageLabel, "Bracket 4");
  assert.equal(result.deckCount, 100);
  assert.deepEqual(result.themes, [{ slug: "spellslinger", label: "Spellslinger", count: 25 }]);
  assert.equal(result.cardsByName.size, 2);
  const card = result.cardsByName.get("frantic search");
  assert.equal(card?.synergy, 0.43);
  assert.equal(card?.inclusion, 0.66);
  assert.equal(card?.numDecks, 66);
  assert.equal(card?.potentialDecks, 100);
  assert.equal(card?.url, "https://edhrec.com/cards/frantic-search");
  assert.deepEqual(card?.listTags, ["topcards", "instants"]);
  assert.deepEqual(result.cardsByName.get("opt")?.listTags, ["highliftcards"]);
  assert.equal(result.cardsByName.get("opt")?.synergy, -0.02);
});

test("rejects a bracket 1 redirect to bracket 2 and marks the unfiltered fallback", async (t) => {
  const urls: string[] = [];
  t.after(mockFetch((input) => {
    urls.push(String(input));
    return textResponse(commanderHtml("teysa-karlov", urls.length === 1 ? 2 : undefined));
  }));
  const result = await lookupCommanderEdhrecInsights(createDocument("Teysa Karlov"), 1);
  assert.deepEqual(urls, [
    "https://edhrec.com/commanders/teysa-karlov/bracket-1",
    "https://edhrec.com/commanders/teysa-karlov",
  ]);
  assert.equal(result?.pageLabel, "All");
  assert.equal(result?.url, urls[1]);
});

test("uses the base page after HTTP failure but never accepts a mismatched commander", async (t) => {
  const urls: string[] = [];
  t.after(mockFetch((input) => {
    urls.push(String(input));
    return urls.length === 1 ? textResponse("missing", 404) : textResponse(commanderHtml("other"));
  }));
  assert.equal(await lookupCommanderEdhrecInsights(createDocument("Kenrith, the Returned King"), 3), null);
  assert.deepEqual(urls, [
    "https://edhrec.com/commanders/kenrith-the-returned-king/bracket-3",
    "https://edhrec.com/commanders/kenrith-the-returned-king",
  ]);
});

test("empty, broken and unrequested bracket pages do not count as usable data", async (t) => {
  const responses = [
    commanderHtml("empty", 5, { gallery: { categories: [], recs: [] } }),
    '<script>self.__next_f.push([1,broken])</script>',
    commanderHtml("wrong", 2),
    "<html>no recommendations</html>",
  ];
  t.after(mockFetch(() => textResponse(responses.shift()!)));
  assert.equal(await lookupCommanderEdhrecInsights(createDocument("Empty"), 5), null);
  assert.equal(await lookupCommanderEdhrecInsights(createDocument("Wrong")), null);
  assert.equal(await lookupCommanderEdhrecInsights(createDocument("Missing")), null);
  assert.equal(responses.length, 0);
});

function createDocument(commanderName: string) {
  return {
    format: "edh",
    parse: {
      entries: [],
      errors: [],
      warnings: [],
      totalCards: 100,
      uniqueCards: 100,
    },
    result: {
      resolvedCards: [
        {
          quantity: 1,
          section: "commander",
          requestedName: commanderName,
          originalLine: `1 ${commanderName}`,
          lineNumber: 1,
          card: {
            id: `${encodeURIComponent(commanderName)}-id`,
            name: commanderName,
            cmc: 4,
            type_line: "Legendary Creature - Wizard",
            color_identity: ["U", "B", "R"],
            keywords: [],
            layout: "normal",
            scryfall_uri: "https://scryfall.com/card/test",
          },
        },
      ],
      unresolvedCards: [],
      resolvedCount: 1,
      unresolvedCount: 0,
    },
  } as any;
}

function mockFetch(
  implementation: (
    input: string | URL | Request,
    init?: RequestInit,
  ) =>
    | PromiseLike<{ ok: boolean; status: number; text(): Promise<string> }>
    | { ok: boolean; status: number; text(): Promise<string> },
) {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = ((input: string | URL | Request, init?: RequestInit) =>
    Promise.resolve(implementation(input, init))) as typeof fetch;

  return () => {
    globalThis.fetch = originalFetch;
  };
}

function textResponse(payload: string, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    async text() {
      return payload;
    },
  };
}
