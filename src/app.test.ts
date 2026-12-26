import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { runInNewContext } from "node:vm";
import { buildAnalysisSources } from "./app";
import { analyzeDeckAdvancedRoles } from "./advancedCardScan";

test("buildAnalysisSources marks unresolved cards and unavailable services as limited", () => {
  const sources = buildAnalysisSources({
    document: createDocument({ unresolvedCount: 1, mainboardCount: 6 }),
    validation: { isValid: true, issues: [] },
    edhrec: null,
    recommander: null,
    recommendations: {
      summary: "Test recommendations.",
      topics: [],
    },
    winConditions: {
      finisherScore: 0,
      summary: "No finishers.",
      counts: {
        core: 0,
        combat: 0,
        direct: 0,
        alternate: 0,
        repeatable: 0,
        combo: 0,
      },
      recommendations: {
        coreTarget: 0,
        combatTarget: 0,
        directTarget: 0,
      },
      findings: [],
      taggedCards: [],
      combos: {
        source: "Commander Spellbook",
        lookupStatus: "unavailable",
        error: "timeout",
        exactCount: 0,
        finisherCount: 0,
        engineCount: 0,
        nearMissCount: 0,
        exact: [],
      },
    },
  });

  assert.equal(sources.scryfall.status, "partial");
  assert.equal(sources.edhrec.status, "failed");
  assert.equal(sources.commanderSpellbook.status, "failed");
  assert.equal(sources.recommander.status, "failed");
});

test("buildAnalysisSources reports ready optional sources when data is present", () => {
  const input: Parameters<typeof buildAnalysisSources>[0] = {
    document: createDocument({ unresolvedCount: 0, mainboardCount: 6 }),
    validation: { isValid: true, issues: [] },
    edhrec: {
      source: "EDHREC",
      url: "https://edhrec.com/commanders/test-commander",
      pageLabel: "All",
      commanderNames: ["Test Commander"],
      deckCount: 10,
      themes: [],
      lists: [{ header: "Top Cards", tag: "topcards", cards: [] }],
      cardsByName: new Map(),
    },
    recommander: {
      source: "Recommander",
      url: "https://api.recommander.cards/public-release/api/decks/recommend/top",
      commanderName: "Test Commander",
      partnerName: null,
      cards: [],
      cardsByName: new Map(),
    },
    recommendations: {
      summary: "Test recommendations.",
      topics: [],
    },
    winConditions: {
      finisherScore: 0,
      summary: "No finishers.",
      counts: {
        core: 0,
        combat: 0,
        direct: 0,
        alternate: 0,
        repeatable: 0,
        combo: 0,
      },
      recommendations: {
        coreTarget: 0,
        combatTarget: 0,
        directTarget: 0,
      },
      findings: [],
      taggedCards: [],
      combos: {
        source: "Commander Spellbook",
        lookupStatus: "ok",
        exactCount: 0,
        finisherCount: 0,
        engineCount: 0,
        nearMissCount: 0,
        exact: [],
      },
    },
  };

  const sources = buildAnalysisSources(input);
  assert.equal(sources.scryfall.status, "ok");
  assert.equal(sources.edhrec.status, "ok");
  assert.match(sources.edhrec.summary, /All brackets: 10 decks/);
  const fallback = buildAnalysisSources({ ...input, targetBracket: 2 });
  assert.equal(fallback.edhrec.status, "partial");
  assert.equal(fallback.edhrec.used, true);
  assert.match(fallback.edhrec.detail ?? "", /Bracket 2.*unfiltered/);
  assert.equal(sources.commanderSpellbook.status, "ok");
  assert.equal(sources.recommander.status, "ok");
});

test("the visible release badge, config, package and changelog refer to the same release", () => {
  const { version } = JSON.parse(readFileSync("package.json", "utf8"));
  const lock = JSON.parse(readFileSync("package-lock.json", "utf8"));
  const html = readFileSync("public/index.html", "utf8");
  const badge = html.match(/<a\s+id="version-badge"[^>]*>\s*(.*?)\s*<\/a>/);
  const sandbox = { window: {} as { MtgDeckcheckerFrontendConfig?: { appVersion: string; releaseNotesUrl: string } } };
  runInNewContext(readFileSync("public/frontend-config.js", "utf8"), sandbox);
  const config = sandbox.window.MtgDeckcheckerFrontendConfig;
  const release = readFileSync("CHANGELOG.md", "utf8").match(/^## (\d+\.\d+\.\d+) - (\d{4}-\d{2}-\d{2})/m);
  assert.equal(release?.[1], version);
  assert.equal(lock.version, version);
  assert.equal(lock.packages[""].version, version);
  assert.equal(badge?.[1], `v${version}`);
  assert.ok(config);
  assert.equal(config.appVersion, version);
  assert.ok(config?.releaseNotesUrl.endsWith(`CHANGELOG.md#${version.replaceAll(".", "")}---${release?.[2]}`));
  assert.ok(badge?.[0].includes(`href="${config.releaseNotesUrl}"`));
});

test("the initial view avoids continuous card animation and native scrolling needs no JS redraw", () => {
  const css = readFileSync("public/styles.css", "utf8");
  const deckInput = readFileSync("public/deck-input.js", "utf8");
  const html = readFileSync("public/index.html", "utf8");
  assert.doesNotMatch(css, /backdrop-filter:|ambient-card-drift|hero-card-float/);
  assert.doesNotMatch(deckInput, /addEventListener\(["']scroll["']/);
  assert.doesNotMatch(html, /id="recommendations-list"/);
  assert.match(html, /id="recommendations-list-advanced"/);
});

test("tilted background cards stay decorative and reuse only local hero artwork", () => {
  const css = readFileSync("public/styles.css", "utf8");
  const html = readFileSync("public/index.html", "utf8");
  assert.match(html, /class="ambient-card-background" aria-hidden="true"/);
  const rules = css.match(/\.ambient-card-background[^{]*\{[^}]*\}/g)?.join("\n") ?? "";
  assert.match(rules, /rotate\(-\d+deg\)/);
  assert.match(rules, /rotate\(\d+deg\)/);
  assert.doesNotMatch(rules, /animation|filter:|mix-blend-mode|will-change/);
  const images = Array.from(rules.matchAll(/url\("([^"]+)"\)/g), match => match[1]);
  assert.ok(images.length > 0);
  for (const image of images) {
    assert.ok(image.startsWith("/assets/") && html.includes(`src="${image}"`));
  }
});

test("advanced UI smoke anchors and card breakdown data stay wired", () => {
  const html = readFileSync("public/index.html", "utf8");
  const frontendConfig = readFileSync("public/frontend-config.js", "utf8");

  assert.match(html, /id="advanced-analysis"/);
  assert.match(html, /data-advanced-tab="matchups"/);
  assert.match(html, /id="matchup-exposure-list"/);
  assert.match(html, /id="opening-hand-draw-button"/);
  assert.match(html, /id="opening-hand-body"/);
  assert.match(html, /id="salt-risk-box"/);
  assert.match(html, /id="salt-score"/);
  assert.match(html, /id="salt-findings-list"/);
  assert.match(html, /data-advanced-tab="cards"/);
  assert.match(html, /id="card-breakdown-body"/);
  assert.match(html, /id="card-breakdown-tag-stats"/);
  assert.match(html, /id="composition-chart"/);
  assert.match(html, /href="\/privacy\.html"/);
  assert.match(html, /href="\/terms\.html"/);
  assert.match(html, /href="\/contact\.html"/);
  assert.match(frontendConfig, /tagStatAliases/);

  const advancedRoles = analyzeDeckAdvancedRoles({
    ...createDocument({ unresolvedCount: 0, mainboardCount: 0 }),
    result: {
      resolvedCards: [
        createResolvedCard("Test Commander", "commander"),
        createResolvedCard(
          "Smoke Draw",
          "mainboard",
          "When Smoke Draw enters the battlefield, draw a card.",
        ),
        createResolvedCard(
          "Smoke Ramp",
          "mainboard",
          "{T}: Add one mana of any color.",
        ),
      ],
      unresolvedCards: [],
      resolvedCount: 3,
      unresolvedCount: 0,
    },
  } as any);

  assert.ok(advancedRoles.taggedCards.length >= 2);
  assert.ok(advancedRoles.taggedCards.some((card) => card.name === "Smoke Draw"));
  assert.ok(advancedRoles.taggedCards.some((card) => card.hits.some((hit) => hit.tag === "draw")));
});

test("static content and policy pages stay available", () => {
  const pages = [
    "public/about.html",
    "public/how-it-works.html",
    "public/privacy.html",
    "public/terms.html",
    "public/contact.html",
  ];

  for (const page of pages) {
    const html = readFileSync(page, "utf8");
    assert.match(html, /MTG Deckchecker/);
    assert.match(html, /href="\/styles\.css"/);
    assert.match(html, /href="\//);
  }

  assert.match(readFileSync("public/privacy.html", "utf8"), /Cookies and advertising/);
  assert.match(readFileSync("public/terms.html", "utf8"), /Unofficial tool/);
});

test("decklist intake removes copied sideboard blocks without dropping supplemental decks", () => {
  const sandbox = { window: {} as any };
  runInNewContext(readFileSync("public/decklist-intake.js", "utf8"), sandbox);

  const sanitized = sandbox.window.MtgDeckcheckerDecklistIntake.sanitizeDecklistInput([
    "[COMMANDER]",
    "1 The Most Dangerous Gamer",
    "",
    "[DECK]",
    "99 Forest",
    "",
    "[SIDEBOARD]",
    "1 Dispel",
    "1 Chaos Warp",
    "",
    "[ATTRACTION DECK]",
    "1 Haunted House",
    "",
    "[MAYBEBOARD]",
    "1 Cyclonic Rift",
    "",
    "[STICKER SHEETS]",
    "1 Eldrazi Guacamole Tightrope",
  ].join("\n"));

  assert.equal(
    sanitized,
    [
      "1 The Most Dangerous Gamer",
      "",
      "99 Forest",
      "",
      "[ATTRACTION DECK]",
      "1 Haunted House",
      "",
      "[STICKER SHEETS]",
      "1 Eldrazi Guacamole Tightrope",
    ].join("\n"),
  );
});

function createDocument(input: { unresolvedCount: number; mainboardCount: number }) {
  return {
    format: "edh",
    parse: {
      entries: [],
      errors: [],
      warnings: [],
      totalCards: input.mainboardCount + 1,
      uniqueCards: input.mainboardCount + 1,
    },
    result: {
      resolvedCards: [
        createResolvedCard("Test Commander", "commander"),
        ...Array.from({ length: input.mainboardCount }, (_, index) =>
          createResolvedCard(`Test Card ${index + 1}`, "mainboard"),
        ),
      ],
      unresolvedCards: Array.from({ length: input.unresolvedCount }, (_, index) => ({
        quantity: 1,
        section: "mainboard",
        requestedName: `Missing Card ${index + 1}`,
        originalLine: `1 Missing Card ${index + 1}`,
        lineNumber: index + 10,
        reason: "not found",
      })),
      resolvedCount: input.mainboardCount + 1,
      unresolvedCount: input.unresolvedCount,
    },
  } as any;
}

function createResolvedCard(name: string, section: "commander" | "mainboard", oracleText = "") {
  return {
    quantity: 1,
    section,
    requestedName: name,
    originalLine: `1 ${name}`,
    lineNumber: 1,
    card: {
      id: name.toLowerCase().replace(/\s+/g, "-"),
      name,
      cmc: 1,
      type_line: section === "commander" ? "Legendary Creature" : "Creature",
      oracle_text: oracleText,
      color_identity: [],
      keywords: [],
      layout: "normal",
      scryfall_uri: "https://scryfall.com/card/test",
    },
  };
}
