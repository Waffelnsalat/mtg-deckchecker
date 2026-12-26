import assert from "node:assert/strict";
import test from "node:test";
import { analyzeDeckBracket } from "./bracketAnalysis";
import { analyzeDeckGameChangers } from "./gameChangerAnalysis";
import { readFileSync } from "node:fs";

test("December 2026 recommendations, target names and the website choices agree", () => {
  const html = readFileSync("public/index.html", "utf8");
  const choices = [...html.matchAll(/data-target-bracket-choice="(\d)">\s*<span>Bracket (\d)<\/span>\s*<strong>([^<]+)<\/strong>/g)];
  assert.equal(choices.length, 5);
  const regular = ["Entomb", "Griselbrand", "Mana Drain", "Displacer Kitten", "Demonic Tutor", "Tainted Pact", "Sylvan Primordial"];
  const fast = ["Mox Amber", "Mox Opal", "Chrome Mox", "Gemstone Caverns"];
  const names = ["Exhibition", "Battlecruiser", "Clash", "High-Power", "Unlimited"];
  const pace = ["nine", "eight", "seven", "five", "no"];
  for (const [cards, expected, fastCount] of [
    [[], 1, 0], [["Sol Ring"], 2, 0], [regular.slice(0, 3), 3, 0],
    [regular.slice(0, 4), 4, 0], [fast.slice(0, 1), 4, 1],
    [[...regular.slice(0, 3), ...fast.slice(0, 3)], 4, 3],
    [regular, 5, 0], [fast, 5, 4],
  ] as const) {
    const document = createDocument(cards.map(name => createResolvedCard("mainboard", name, "Artifact", "")));
    const result = analyzeDeckBracket({
      document,
      power: createPowerAnalysis(expected === 1 ? 2 : 5, {
        speed: 50, consistency: 50, interaction: 50, resilience: 50, closing: 50, mana: 50,
      }),
      gameChangers: analyzeDeckGameChangers(document),
      winConditions: createWinConditions(),
      targetBracket: expected,
    });
    const name = names[expected - 1];
    assert.deepEqual(choices[expected - 1].slice(1), [String(expected), String(expected), name]);
    assert.equal(result.signals.permanentFastMana, fastCount);
    assert.equal(result.recommendedBracket, expected);
    assert.equal(result.rulesFloor, expected === 2 ? 1 : expected);
    assert.equal(result.recommendedName, name);
    assert.equal(result.targetName, name);
    assert.equal(result.targetAlignment, "aligned");
    assert.ok(result.summary.includes(`${result.recommendedLabel} (${name})`));
    assert.ok(result.summary.includes(`${pace[expected - 1]} setup`));
    assert.doesNotMatch(result.summary, /cEDH gate|before turn six|Upgraded|Optimized/);
  }
});

test("one extra turn is fine, multiple planned turns override target 3", () => {
  for (const quantity of [1, 2]) {
    const document = createDocument([
      { ...createResolvedCard("mainboard", "Time Warp", "Sorcery", "Target player takes an extra turn after this one."), quantity },
      createResolvedCard("sideboard", "Time Walk", "Sorcery", "Take an extra turn after this one."),
    ]);
    const result = analyzeDeckBracket({
      document,
      power: createPowerAnalysis(5, { speed: 50, consistency: 50, interaction: 50, resilience: 50, closing: 50, mana: 50 }),
      gameChangers: analyzeDeckGameChangers(document),
      winConditions: createWinConditions(),
      targetBracket: 3,
    });
    assert.equal(result.signals.extraTurns, quantity);
    assert.equal(result.rulesFloor, quantity === 1 ? 1 : 4);
    assert.equal(result.recommendedBracket, quantity === 1 ? 2 : 4);
  }
});

test("distinguishes mass denial, targeted removal, and guaranteed versus variable extra turns", () => {
  for (const [text, floor] of [
    ["Nonbasic lands are Mountains.", 5],
    ["As long as this artifact is untapped, players can't untap more than one land during their untap steps.", 5],
    ["Destroy all artifacts, creatures, and lands.", 5],
    ["Destroy target land.", 1],
    ["Take two extra turns after this one.", 4],
    ["Flip five coins. Take an extra turn after this one for each coin that comes up heads.", 1],
  ] as const) {
    const document = createDocument([createResolvedCard("mainboard", "Example", "Artifact", text)]);
    const result = analyzeDeckBracket({
      document,
      power: createPowerAnalysis(5, { speed: 50, consistency: 50, interaction: 50, resilience: 50, closing: 50, mana: 50 }),
      gameChangers: analyzeDeckGameChangers(document),
      winConditions: createWinConditions(),
      targetBracket: 4,
    });
    assert.equal(result.rulesFloor, floor, text);
    if (floor === 5) assert.equal(result.targetAlignment, "above");
  }
});

test("analyzeDeckBracket keeps fair low-power decks in the lower brackets", () => {
  const analysis = analyzeDeckBracket({
    document: createDocument([]),
    power: createPowerAnalysis(4.4, {
      speed: 42,
      consistency: 48,
      interaction: 44,
      resilience: 45,
      closing: 47,
      mana: 51,
    }),
    gameChangers: createGameChangerAnalysis(0),
    winConditions: createWinConditions(),
  });

  assert.equal(analysis.recommendedBracket, 2);
  assert.equal(analysis.adjustedByRules, false);
});

test("analyzeDeckBracket keeps fair mid-score precon-like shells in bracket 2", () => {
  const analysis = analyzeDeckBracket({
    document: createDocument([]),
    power: createPowerAnalysis(6.1, {
      speed: 51,
      consistency: 47,
      interaction: 41,
      resilience: 63,
      closing: 58,
      mana: 49,
    }),
    gameChangers: createGameChangerAnalysis(0),
    winConditions: createWinConditions(),
  });

  assert.equal(analysis.recommendedBracket, 2);
  assert.equal(analysis.recommendedModifier, "+");
  assert.equal(analysis.adjustedByRules, false);
});

test("analyzeDeckBracket keeps focused six-power shells in bracket 2 until they clear upgraded power", () => {
  const analysis = analyzeDeckBracket({
    document: createDocument([]),
    power: createPowerAnalysis(6.4, {
      speed: 55,
      consistency: 75,
      interaction: 76,
      resilience: 59,
      closing: 74,
      mana: 58,
    }),
    gameChangers: createGameChangerAnalysis(0),
    winConditions: createWinConditions(),
  });

  assert.equal(analysis.recommendedBracket, 2);
  assert.equal(analysis.recommendedModifier, "+");
  assert.equal(analysis.adjustedByRules, false);
});

test("analyzeDeckBracket still gives bracket 3 to clearly upgraded fair shells", () => {
  const analysis = analyzeDeckBracket({
    document: createDocument([]),
    power: createPowerAnalysis(7.05, {
      speed: 60,
      consistency: 56,
      interaction: 46,
      resilience: 59,
      closing: 65,
      mana: 61,
    }),
    gameChangers: createGameChangerAnalysis(0),
    winConditions: createWinConditions(),
  });

  assert.equal(analysis.recommendedBracket, 3);
  assert.equal(analysis.adjustedByRules, false);
  assert.match(analysis.summary, /\n- Power read: Bracket 3/);
  assert.match(analysis.summary, /\n- Main drivers:/);
  assert.match(analysis.summary, /\n- Ceiling: Not Bracket 4/);
  assert.ok(analysis.findings.some((finding: any) => finding.code === "bracket_not_higher"));
});

test("analyzeDeckBracket keeps barely upgraded fair shells as bracket 2 plus", () => {
  const analysis = analyzeDeckBracket({
    document: createDocument([]),
    power: createPowerAnalysis(6.9, {
      speed: 60,
      consistency: 56,
      interaction: 46,
      resilience: 59,
      closing: 65,
      mana: 61,
    }),
    gameChangers: createGameChangerAnalysis(0),
    winConditions: createWinConditions(),
    targetBracket: 2,
  });

  assert.equal(analysis.recommendedBracket, 2);
  assert.equal(analysis.recommendedModifier, "+");
  assert.equal(analysis.adjustedByRules, false);
});

test("analyzeDeckBracket still raises barely upgraded shells when hard bracket pressure is present", () => {
  const analysis = analyzeDeckBracket({
    document: createDocument([]),
    power: createPowerAnalysis(6.9, {
      speed: 60,
      consistency: 56,
      interaction: 46,
      resilience: 59,
      closing: 65,
      mana: 61,
    }),
    gameChangers: createGameChangerAnalysis(1),
    winConditions: createWinConditions(),
    targetBracket: 2,
  });

  assert.equal(analysis.recommendedBracket, 3);
  assert.equal(analysis.adjustedByRules, false);
});

test("analyzeDeckBracket raises the floor to bracket 3 when game changers are present", () => {
  const analysis = analyzeDeckBracket({
    document: createDocument([]),
    power: createPowerAnalysis(4.6, {
      speed: 44,
      consistency: 50,
      interaction: 46,
      resilience: 45,
      closing: 48,
      mana: 52,
    }),
    gameChangers: createGameChangerAnalysis(1),
    winConditions: createWinConditions(),
  });

  assert.equal(analysis.recommendedBracket, 3);
  assert.equal(analysis.recommendedModifier, "-");
  assert.equal(analysis.adjustedByRules, true);
});

test("analyzeDeckBracket promotes a slower two-card combo to bracket 4", () => {
  const analysis = analyzeDeckBracket({
    document: createDocument([]),
    power: createPowerAnalysis(5.8, {
      speed: 60,
      consistency: 66,
      interaction: 52,
      resilience: 48,
      closing: 74,
      mana: 63,
    }),
    gameChangers: createGameChangerAnalysis(0),
    winConditions: createWinConditions({
      exact: [
        {
          cardNames: ["Thassa's Oracle", "Demonic Consultation"],
        },
      ],
    }),
  });

  assert.equal(analysis.signals.twoCardCombos, 1);
  assert.equal(analysis.recommendedBracket, 4);
  assert.equal(analysis.rulesFloor, 4);
  assert.match(analysis.summary, /\n- Power read: Bracket 2/);
  assert.match(analysis.summary, /exact two-card combo/);
  assert.match(analysis.summary, /Not Bracket 5/);
  assert.ok(analysis.findings.some((finding: any) => finding.code === "bracket_two_card_combo"));
});

test("analyzeDeckBracket places two-card lockouts in bracket 4", () => {
  const analysis = analyzeDeckBracket({
    document: createDocument([]),
    power: createPowerAnalysis(5.8, {
      speed: 50,
      consistency: 56,
      interaction: 52,
      resilience: 48,
      closing: 64,
      mana: 52,
    }),
    gameChangers: createGameChangerAnalysis(0),
    winConditions: createWinConditions({
      exact: [
        {
          cardNames: ["Brine Elemental", "Vesuvan Shapeshifter"],
          lineType: "engine",
          outcomeNames: ["Opponents skip their untap steps", "Lock"],
          description: "Repeat infinitely to keep opponents from untapping.",
        },
      ],
    }),
  });

  assert.equal(analysis.signals.twoCardCombos, 1);
  assert.equal(analysis.rulesFloor, 4);
});

test("analyzeDeckBracket flags compact infinite-mana engines as bracket 4", () => {
  const analysis = analyzeDeckBracket({
    document: createDocument([]),
    power: createPowerAnalysis(5.8, {
      speed: 55,
      consistency: 58,
      interaction: 52,
      resilience: 48,
      closing: 68,
      mana: 58,
    }),
    gameChangers: createGameChangerAnalysis(0),
    winConditions: createWinConditions({
      exact: [
        {
          cardNames: ["Basalt Monolith", "Rings of Brighthearth"],
          lineType: "engine",
          outcomeNames: ["Infinite colorless mana"],
        },
      ],
    }),
  });

  assert.equal(analysis.signals.twoCardCombos, 1);
  assert.equal(analysis.rulesFloor, 4);
});

test("analyzeDeckBracket can still reach Unlimited on power alone", () => {
  const analysis = analyzeDeckBracket({
    document: createDocument([]),
    power: createPowerAnalysis(9.4, {
      speed: 84,
      consistency: 87,
      interaction: 74,
      resilience: 63,
      closing: 88,
      mana: 82,
    }, "cEDH-Adjacent"),
    gameChangers: createGameChangerAnalysis(3),
    winConditions: createWinConditions({
      exact: [
        {
          cardNames: ["Thassa's Oracle", "Demonic Consultation"],
        },
        {
          cardNames: ["Underworld Breach", "Lion's Eye Diamond"],
        },
      ],
    }),
  });

  assert.equal(analysis.recommendedBracket, 5);
  assert.equal(analysis.powerBracket, 5);
});

test("analyzeDeckBracket treats bracket 5 barometers as context when bracket 5 is the target", () => {
  const analysis = analyzeDeckBracket({
    document: createDocument([]),
    power: createPowerAnalysis(
      9.7,
      {
        speed: 90,
        consistency: 91,
        interaction: 72,
        resilience: 68,
        closing: 92,
        mana: 86,
      },
      "cEDH-Adjacent",
    ),
    gameChangers: createGameChangerAnalysis(23),
    winConditions: createWinConditions({
      exact: [
        {
          cardNames: ["Thassa's Oracle", "Demonic Consultation"],
        },
        {
          cardNames: ["Underworld Breach", "Lion's Eye Diamond"],
        },
      ],
    }),
    targetBracket: 5,
  });

  const readFinding = analysis.findings.find((finding: any) => finding.code === "bracket_read");
  const gameChangerFinding = analysis.findings.find(
    (finding: any) => finding.code === "bracket_game_changers",
  );
  const comboFinding = analysis.findings.find(
    (finding: any) => finding.code === "bracket_two_card_combo",
  );

  assert.equal(analysis.recommendedBracket, 5);
  assert.equal(readFinding?.status, "good");
  assert.equal(gameChangerFinding?.status, "note");
  assert.equal(comboFinding?.status, "note");
});

test("analyzeDeckBracket treats optimized barometers as context when bracket 4 is the target", () => {
  const analysis = analyzeDeckBracket({
    document: createDocument([]),
    power: createPowerAnalysis(6.4, {
      speed: 56,
      consistency: 55,
      interaction: 44,
      resilience: 60,
      closing: 64,
      mana: 58,
    }),
    gameChangers: createGameChangerAnalysis(4),
    winConditions: createWinConditions({
      exact: [
        {
          cardNames: ["Basalt Monolith", "Rings of Brighthearth"],
        },
      ],
    }),
    targetBracket: 4,
  });

  const readFinding = analysis.findings.find((finding: any) => finding.code === "bracket_read");
  const rulesFloorFinding = analysis.findings.find(
    (finding: any) => finding.code === "bracket_rules_floor",
  );
  const gameChangerFinding = analysis.findings.find(
    (finding: any) => finding.code === "bracket_game_changers",
  );
  const comboFinding = analysis.findings.find(
    (finding: any) => finding.code === "bracket_two_card_combo",
  );

  assert.equal(analysis.recommendedBracket, 4);
  assert.equal(readFinding?.status, "good");
  assert.equal(rulesFloorFinding?.status, "note");
  assert.equal(gameChangerFinding?.status, "note");
  assert.equal(comboFinding?.status, "note");
  assert.match(rulesFloorFinding?.title ?? "", /support/);
  assert.match(gameChangerFinding?.title ?? "", /support/);
});

test("analyzeDeckBracket treats extra-turn and mass-land-denial context as notes when bracket 5 is the target", () => {
  const analysis = analyzeDeckBracket({
    document: createDocument([
      createResolvedCard(
        "mainboard",
        "Temporal Manipulation",
        "Sorcery",
        "Target player takes an extra turn after this one.",
      ),
      createResolvedCard(
        "mainboard",
        "Time Warp",
        "Sorcery",
        "Target player takes an extra turn after this one.",
      ),
      createResolvedCard(
        "mainboard",
        "Armageddon",
        "Sorcery",
        "Destroy all lands.",
      ),
    ]),
    power: createPowerAnalysis(7.65, {
      speed: 70,
      consistency: 66,
      interaction: 48,
      resilience: 59,
      closing: 81,
      mana: 70,
    }),
    gameChangers: createGameChangerAnalysis(0),
    winConditions: createWinConditions(),
    targetBracket: 5,
  });

  const extraTurnFinding = analysis.findings.find(
    (finding: any) => finding.code === "bracket_extra_turns",
  );
  const massLandDenialFinding = analysis.findings.find(
    (finding: any) => finding.code === "bracket_mass_land_denial",
  );

  assert.equal(analysis.recommendedBracket, 5);
  assert.equal(extraTurnFinding?.status, "note");
  assert.equal(massLandDenialFinding?.status, "note");
  assert.match(extraTurnFinding?.title ?? "", /support/);
  assert.match(massLandDenialFinding?.title ?? "", /support/);
});

test("analyzeDeckBracket keeps all relevant bracket findings when several barometers are present", () => {
  const analysis = analyzeDeckBracket({
    document: createDocument([
      createResolvedCard(
        "mainboard",
        "Temporal Manipulation",
        "Sorcery",
        "Target player takes an extra turn after this one.",
      ),
      createResolvedCard(
        "mainboard",
        "Time Warp",
        "Sorcery",
        "Target player takes an extra turn after this one.",
      ),
      createResolvedCard(
        "mainboard",
        "Armageddon",
        "Sorcery",
        "Destroy all lands.",
      ),
    ]),
    power: createPowerAnalysis(6.2, {
      speed: 54,
      consistency: 55,
      interaction: 43,
      resilience: 54,
      closing: 64,
      mana: 58,
    }),
    gameChangers: createGameChangerAnalysis(5),
    winConditions: createWinConditions({
      exact: [
        {
          cardNames: ["Thassa's Oracle", "Demonic Consultation"],
        },
      ],
    }),
    targetBracket: 4,
  });

  const codes = new Set(analysis.findings.map((finding: any) => finding.code));
  assert.equal(analysis.findings.length, 9);
  assert.ok(codes.has("bracket_read"));
  assert.ok(codes.has("bracket_expected_pace"));
  assert.ok(codes.has("bracket_target_fit"));
  assert.ok(codes.has("bracket_rules_floor"));
  assert.ok(codes.has("bracket_not_higher"));
  assert.ok(codes.has("bracket_game_changers"));
  assert.ok(codes.has("bracket_two_card_combo"));
  assert.ok(codes.has("bracket_extra_turns"));
  assert.ok(codes.has("bracket_mass_land_denial"));
});

test("analyzeDeckBracket treats overwhelming cEDH power as bracket 5 even without combo lookup hits", () => {
  const analysis = analyzeDeckBracket({
    document: createDocument([]),
    power: createPowerAnalysis(9.7, {
      speed: 91,
      consistency: 93,
      interaction: 72,
      resilience: 66,
      closing: 92,
      mana: 88,
    }, "cEDH-Adjacent"),
    gameChangers: createGameChangerAnalysis(0),
    winConditions: createWinConditions(),
  });

  assert.equal(analysis.recommendedBracket, 5);
  assert.equal(analysis.recommendedModifier, "");
  assert.equal(analysis.powerBracket, 5);
  assert.equal(analysis.adjustedByRules, false);
});

test("analyzeDeckBracket keeps lower cEDH-adjacent reads at bracket 4 without cEDH pressure", () => {
  const analysis = analyzeDeckBracket({
    document: createDocument([]),
    power: createPowerAnalysis(9.4, {
      speed: 91,
      consistency: 93,
      interaction: 72,
      resilience: 66,
      closing: 92,
      mana: 88,
    }, "cEDH-Adjacent"),
    gameChangers: createGameChangerAnalysis(0),
    winConditions: createWinConditions(),
  });

  assert.equal(analysis.recommendedBracket, 4);
  assert.match(analysis.summary, /Not Bracket 5/);
  assert.match(analysis.summary, /fast combo or Game Changer pressure/);
});

test("analyzeDeckBracket detects extra turns and mass land denial as higher-bracket barometers", () => {
  const analysis = analyzeDeckBracket({
    document: createDocument([
      createResolvedCard(
        "mainboard",
        "Temporal Manipulation",
        "Sorcery",
        "Target player takes an extra turn after this one.",
      ),
      createResolvedCard(
        "mainboard",
        "Armageddon",
        "Sorcery",
        "Destroy all lands.",
      ),
    ]),
    power: createPowerAnalysis(5.2, {
      speed: 55,
      consistency: 54,
      interaction: 50,
      resilience: 44,
      closing: 57,
      mana: 58,
    }),
    gameChangers: createGameChangerAnalysis(0),
    winConditions: createWinConditions(),
  });

  assert.equal(analysis.signals.extraTurns, 1);
  assert.equal(analysis.signals.massLandDenial, 1);
  assert.equal(analysis.recommendedBracket, 5);
  assert.equal(analysis.rulesFloor, 5);
  assert.match(analysis.summary, /Mass land denial: Bracket 5/);
  assert.doesNotMatch(analysis.summary, /cEDH gate/);
});

test("analyzeDeckBracket keeps high-scoring but fair shells in bracket 3 when optimized signals are missing", () => {
  const analysis = analyzeDeckBracket({
    document: createDocument([]),
    power: createPowerAnalysis(7.4, {
      speed: 74,
      consistency: 61,
      interaction: 37,
      resilience: 72,
      closing: 79,
      mana: 80,
    }, "High Power"),
    gameChangers: createGameChangerAnalysis(0),
    winConditions: createWinConditions(),
  });

  assert.equal(analysis.recommendedBracket, 3);
  assert.equal(analysis.recommendedModifier, "");
  assert.equal(analysis.adjustedByRules, false);
  assert.match(analysis.summary, /Not Bracket 4/);
  assert.match(analysis.summary, /power score 7\.4 is below 8\.05/);
  assert.match(analysis.summary, /consistency 61 is below 66/);
});

test("analyzeDeckBracket explains above-target reads without awkward trimming language", () => {
  const analysis = analyzeDeckBracket({
    document: createDocument([]),
    power: createPowerAnalysis(7.25, {
      speed: 55,
      consistency: 75,
      interaction: 76,
      resilience: 59,
      closing: 74,
      mana: 58,
    }),
    gameChangers: createGameChangerAnalysis(0),
    winConditions: createWinConditions(),
    targetBracket: 2,
  });
  const targetFinding = analysis.findings.find(
    (finding: any) => finding.code === "bracket_target_fit",
  );

  assert.equal(analysis.targetAlignment, "above");
  assert.match(analysis.summary, /Target fit: Not Bracket 2 \(Battlecruiser\) because to fit Bracket 2/);
  assert.match(analysis.summary, /power score would need to stay below 6\.8/);
  assert.match(analysis.summary, /consistency or closing power would need to fall below 60 \/ 64; currently 75 \/ 74/);
  assert.match(analysis.summary, /interaction or consistency would need to fall below 54 \/ 56; currently 76 \/ 75/);
  assert.ok(targetFinding);
  assert.match(targetFinding.message, /current read is Bracket 3/);
  assert.match(targetFinding.message, /Either accept the higher bracket or use lower-pressure swaps/);
  assert.doesNotMatch(targetFinding.message, /trimming speed/);
});

test("analyzeDeckBracket explains why below-target decks are not at the selected bracket yet", () => {
  const analysis = analyzeDeckBracket({
    document: createDocument([]),
    power: createPowerAnalysis(5.7, {
      speed: 49,
      consistency: 51,
      interaction: 41,
      resilience: 48,
      closing: 55,
      mana: 50,
    }),
    gameChangers: createGameChangerAnalysis(0),
    winConditions: createWinConditions(),
    targetBracket: 3,
  });
  const targetFinding = analysis.findings.find(
    (finding: any) => finding.code === "bracket_target_fit",
  );

  assert.equal(analysis.targetAlignment, "below");
  assert.match(analysis.summary, /Target fit: Not Bracket 3 \(Clash\) yet because/);
  assert.match(analysis.summary, /speed 49 and consistency 51 are below Clash pacing/);
  assert.ok(targetFinding);
  assert.match(targetFinding.message, /Recommendations can focus on those gaps/);
});

test("analyzeDeckBracket lets near-miss optimized shells read as bracket 4 minus", () => {
  const analysis = analyzeDeckBracket({
    document: createDocument([]),
    power: createPowerAnalysis(7.95, {
      speed: 80,
      consistency: 72,
      interaction: 58,
      resilience: 63,
      closing: 84,
      mana: 78,
    }, "High Power"),
    gameChangers: createGameChangerAnalysis(1),
    winConditions: createWinConditions({
      exact: [
        {
          cardNames: ["A", "B", "C"],
        },
      ],
    }),
  });

  assert.equal(analysis.recommendedBracket, 4);
  assert.equal(analysis.recommendedModifier, "-");
  assert.equal(analysis.adjustedByRules, false);
});

test("analyzeDeckBracket lets near-miss upgraded shells read as bracket 3 minus", () => {
  const analysis = analyzeDeckBracket({
    document: createDocument([]),
    power: createPowerAnalysis(6.72, {
      speed: 57,
      consistency: 54,
      interaction: 51,
      resilience: 52,
      closing: 63,
      mana: 52,
    }, "Focused"),
    gameChangers: createGameChangerAnalysis(0),
    winConditions: createWinConditions(),
  });

  assert.equal(analysis.recommendedBracket, 3);
  assert.equal(analysis.recommendedModifier, "-");
  assert.equal(analysis.adjustedByRules, false);
});

test("analyzeDeckBracket uses a combined dimension-gap budget for near-miss bracket reads", () => {
  const analysis = analyzeDeckBracket({
    document: createDocument([]),
    power: createPowerAnalysis(7.92, {
      speed: 72,
      consistency: 64,
      interaction: 44,
      resilience: 61,
      closing: 76,
      mana: 75,
    }, "High Power"),
    gameChangers: createGameChangerAnalysis(0),
    winConditions: createWinConditions(),
  });

  assert.equal(analysis.recommendedBracket, 4);
  assert.equal(analysis.recommendedModifier, "-");
});

test("analyzeDeckBracket keeps target bracket when combined over-gap is still small", () => {
  const analysis = analyzeDeckBracket({
    document: createDocument([]),
    power: createPowerAnalysis(6.9, {
      speed: 58,
      consistency: 54,
      interaction: 52,
      resilience: 54,
      closing: 63,
      mana: 52,
    }, "Focused"),
    gameChangers: createGameChangerAnalysis(0),
    winConditions: createWinConditions(),
    targetBracket: 2,
  });

  assert.equal(analysis.recommendedBracket, 2);
  assert.equal(analysis.recommendedModifier, "+");
  assert.equal(analysis.targetAlignment, "aligned");
});

test("analyzeDeckBracket does not promote decks that miss the next bracket by more than a little", () => {
  const analysis = analyzeDeckBracket({
    document: createDocument([]),
    power: createPowerAnalysis(7.82, {
      speed: 68,
      consistency: 62,
      interaction: 42,
      resilience: 60,
      closing: 74,
      mana: 72,
    }, "High Power"),
    gameChangers: createGameChangerAnalysis(0),
    winConditions: createWinConditions(),
  });

  assert.equal(analysis.recommendedBracket, 3);
  assert.equal(analysis.recommendedModifier, "+");
});

test("analyzeDeckBracket keeps barely optimized fair shells as bracket 3 plus when bracket 3 is targeted", () => {
  const analysis = analyzeDeckBracket({
    document: createDocument([]),
    power: createPowerAnalysis(8.15, {
      speed: 76,
      consistency: 68,
      interaction: 50,
      resilience: 63,
      closing: 80,
      mana: 78,
    }, "High Power"),
    gameChangers: createGameChangerAnalysis(0),
    winConditions: createWinConditions(),
    targetBracket: 3,
  });

  assert.equal(analysis.recommendedBracket, 3);
  assert.equal(analysis.recommendedModifier, "+");
  assert.equal(analysis.targetAlignment, "aligned");
});

test("analyzeDeckBracket keeps barely optimized shells in bracket 4 when hard optimized pressure is present", () => {
  const analysis = analyzeDeckBracket({
    document: createDocument([]),
    power: createPowerAnalysis(8.15, {
      speed: 76,
      consistency: 68,
      interaction: 50,
      resilience: 63,
      closing: 80,
      mana: 78,
    }, "High Power"),
    gameChangers: createGameChangerAnalysis(0),
    winConditions: createWinConditions({
      exact: [
        {
          cardNames: ["Thassa's Oracle", "Demonic Consultation"],
        },
      ],
    }),
    targetBracket: 3,
  });

  assert.equal(analysis.recommendedBracket, 4);
  assert.equal(analysis.targetAlignment, "above");
});

test("analyzeDeckBracket still gives bracket 4 to truly optimized non-cEDH shells", () => {
  const analysis = analyzeDeckBracket({
    document: createDocument([]),
    power: createPowerAnalysis(8.2, {
      speed: 80,
      consistency: 72,
      interaction: 58,
      resilience: 63,
      closing: 84,
      mana: 78,
    }, "High Power"),
    gameChangers: createGameChangerAnalysis(1),
    winConditions: createWinConditions({
      exact: [
        {
          cardNames: ["A", "B", "C"],
        },
      ],
    }),
  });

  assert.equal(analysis.recommendedBracket, 4);
  assert.equal(analysis.adjustedByRules, false);
});

function createPowerAnalysis(
  powerScore: number,
  dimensions: Record<string, number>,
  powerTier = "Focused",
) {
  return {
    powerScore,
    powerIndex: powerScore * 10,
    powerTier,
    summary: "",
    strengths: [],
    weaknesses: [],
    findings: [],
    dimensions: [
      createDimension("speed", "Speed", dimensions.speed),
      createDimension("consistency", "Consistency", dimensions.consistency),
      createDimension("interaction", "Interaction", dimensions.interaction),
      createDimension("resilience", "Resilience", dimensions.resilience),
      createDimension("closing", "Closing Power", dimensions.closing),
      createDimension("mana", "Mana Quality", dimensions.mana),
    ],
  } as any;
}

function createDimension(key: string, label: string, score: number) {
  return {
    key,
    label,
    score,
    summary: "",
  };
}

function createGameChangerAnalysis(total: number) {
  const cards = total ? [{ ...createResolvedCard("mainboard", "Farewell", "Sorcery", ""), quantity: total }] : [];
  return analyzeDeckGameChangers(createDocument(cards));
}

function createWinConditions(
  overrides: {
    exact?: Array<{
      cardNames: string[];
      lineType?: "finisher" | "engine";
      outcomeNames?: string[];
      description?: string;
    }>;
  } = {},
) {
  const exact = (overrides.exact ?? []).map((combo, index) => ({
    id: `combo-${index}`,
    comboValue: 1.4,
    lineType: combo.lineType ?? "finisher",
    cardNames: combo.cardNames,
    outcomeNames: combo.outcomeNames ?? ["Win the game"],
    description: combo.description ?? "",
    bracketTag: "S",
    variantCount: 1,
    commanderInvolved: false,
  }));

  return {
    finisherScore: 0,
    summary: "",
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
      source: "test",
      lookupStatus: "ok",
      exactCount: exact.length,
      finisherCount: exact.length,
      engineCount: 0,
      nearMissCount: 0,
      exact,
    },
  } as any;
}

function createDocument(resolvedCards: any[]) {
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
      resolvedCards,
      unresolvedCards: [],
      resolvedCount: resolvedCards.length,
      unresolvedCount: 0,
    },
  } as any;
}

function createResolvedCard(
  section: string,
  name: string,
  typeLine: string,
  oracleText: string,
) {
  return {
    quantity: 1,
    section,
    requestedName: name,
    originalLine: `1 ${name}`,
    lineNumber: 1,
    card: {
      id: `${name}-id`,
      name,
      cmc: 4,
      type_line: typeLine,
      oracle_text: oracleText,
      color_identity: [],
      keywords: [],
      layout: "normal",
      scryfall_uri: "https://scryfall.com/card/test",
    },
  };
}
