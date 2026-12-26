import test from "node:test";
import assert from "node:assert/strict";
import { parseDecklist } from "./decklist";
import { validateEdhDeck } from "./deckValidation";
import { DeckResolutionDocument, ScryfallCard } from "./types";

test("parseDecklist can promote the first card to commander by default", () => {
  const result = parseDecklist(
    `
1 Delina, Wild Mage
99 Mountain
`,
    { assumeFirstCardAsCommander: true },
  );

  assert.equal(result.entries[0]?.section, "commander");
});

test("validateEdhDeck accepts a simple mono-red EDH deck", () => {
  const commanderCard = createCard({
    name: "Delina, Wild Mage",
    type_line: "Legendary Creature — Elf Shaman",
    color_identity: ["R"],
    legalities: { commander: "legal" },
  });
  const mountainCard = createCard({
    name: "Mountain",
    type_line: "Basic Land — Mountain",
    color_identity: ["R"],
    legalities: { commander: "legal" },
    oracle_text: "({T}: Add {R}.)",
  });

  const document: DeckResolutionDocument = {
    format: "edh",
    parse: {
      entries: [
        {
          lineNumber: 1,
          originalLine: "1 Delina, Wild Mage",
          quantity: 1,
          name: "Delina, Wild Mage",
          section: "commander",
        },
        {
          lineNumber: 2,
          originalLine: "99 Mountain",
          quantity: 99,
          name: "Mountain",
          section: "mainboard",
        },
      ],
      errors: [],
      warnings: [],
      totalCards: 100,
      uniqueCards: 2,
    },
    result: {
      resolvedCards: [
        {
          quantity: 1,
          section: "commander",
          requestedName: "Delina, Wild Mage",
          originalLine: "1 Delina, Wild Mage",
          lineNumber: 1,
          card: commanderCard,
        },
        {
          quantity: 99,
          section: "mainboard",
          requestedName: "Mountain",
          originalLine: "99 Mountain",
          lineNumber: 2,
          card: mountainCard,
        },
      ],
      unresolvedCards: [],
      resolvedCount: 2,
      unresolvedCount: 0,
    },
  };

  const validation = validateEdhDeck(document);

  assert.equal(validation.isValid, true);
  assert.equal(validation.issues.length, 0);
});

test("validateEdhDeck accepts multiple snow-covered basic lands", () => {
  const commanderCard = createCard({
    name: "Aesi, Tyrant of Gyre Strait",
    type_line: "Legendary Creature — Serpent",
    color_identity: ["G", "U"],
    legalities: { commander: "legal" },
  });
  const snowIslandCard = createCard({
    name: "Snow-Covered Island",
    type_line: "Basic Snow Land — Island",
    color_identity: ["U"],
    legalities: { commander: "legal" },
    oracle_text: "({T}: Add {U}.)",
  });
  const snowForestCard = createCard({
    name: "Snow-Covered Forest",
    type_line: "Basic Snow Land — Forest",
    color_identity: ["G"],
    legalities: { commander: "legal" },
    oracle_text: "({T}: Add {G}.)",
  });

  const validation = validateEdhDeck(
    createDocument([
      createResolvedCard(1, "commander", "Aesi, Tyrant of Gyre Strait", commanderCard),
      createResolvedCard(2, "mainboard", "Snow-Covered Island", snowIslandCard, 49),
      createResolvedCard(3, "mainboard", "Snow-Covered Forest", snowForestCard, 50),
    ]),
  );

  assert.equal(validation.isValid, true);
  assert.equal(validation.issues.length, 0);
});

test("validateEdhDeck accepts a commander-legal planeswalker", () => {
  const commanderCard = createCard({
    name: "Aminatou, the Fateshifter",
    type_line: "Legendary Planeswalker — Aminatou",
    color_identity: ["W", "U", "B"],
    legalities: { commander: "legal" },
    oracle_text:
      "+1: Draw a card, then put a card from your hand on top of your library.\nAminatou, the Fateshifter can be your commander.",
  });
  const plainsCard = createCard({
    name: "Plains",
    type_line: "Basic Land — Plains",
    color_identity: ["W"],
    legalities: { commander: "legal" },
    oracle_text: "({T}: Add {W}.)",
  });

  const validation = validateEdhDeck(
    createDocument([
      createResolvedCard(1, "commander", "Aminatou, the Fateshifter", commanderCard),
      createResolvedCard(2, "mainboard", "Plains", plainsCard, 99),
    ]),
  );

  assert.equal(validation.isValid, true);
  assert.equal(validation.issues.length, 0);
});

test("validateEdhDeck accepts a commander-legal legendary vehicle", () => {
  const commanderCard = createCard({
    name: "Adrestia",
    power: "4", toughness: "3",
    type_line: "Legendary Artifact — Vehicle",
    color_identity: ["U"],
    legalities: { commander: "legal" },
    oracle_text:
      "Islandwalk\nWhenever Adrestia attacks, if an Assassin crewed it this turn, draw a card. Adrestia becomes an Assassin in addition to its other types until end of turn.\nCrew 1",
  });
  const islandCard = createCard({
    name: "Island",
    type_line: "Basic Land — Island",
    color_identity: ["U"],
    legalities: { commander: "legal" },
    oracle_text: "({T}: Add {U}.)",
  });

  const validation = validateEdhDeck(
    createDocument([
      createResolvedCard(1, "commander", "Adrestia", commanderCard),
      createResolvedCard(2, "mainboard", "Island", islandCard, 99),
    ]),
  );

  assert.equal(validation.isValid, true);
  assert.equal(validation.issues.length, 0);
});

test("validateEdhDeck accepts a commander-legal legendary spacecraft", () => {
  const commanderCard = createCard({
    name: "Dawnsire, Sunstar Dreadnought",
    power: "20", toughness: "20",
    type_line: "Legendary Artifact — Spacecraft",
    color_identity: ["W"],
    legalities: { commander: "legal" },
    oracle_text:
      "Station\n4+ | Flying, lifelink\n9+ | Other creatures you control get +1/+1 and have flying and lifelink.",
  });
  const plainsCard = createCard({
    name: "Plains",
    type_line: "Basic Land — Plains",
    color_identity: ["W"],
    legalities: { commander: "legal" },
    oracle_text: "({T}: Add {W}.)",
  });

  const validation = validateEdhDeck(
    createDocument([
      createResolvedCard(1, "commander", "Dawnsire, Sunstar Dreadnought", commanderCard),
      createResolvedCard(2, "mainboard", "Plains", plainsCard, 99),
    ]),
  );

  assert.equal(validation.isValid, true);
  assert.equal(validation.issues.length, 0);
});

test("validateEdhDeck does not treat a back-face vehicle as a legal commander on its own", () => {
  const commanderCard = createCard({
    name: "Balamb Garden, SeeD Academy // Balamb Garden, Airborne",
    type_line: "Land — Town // Legendary Artifact — Vehicle",
    color_identity: ["W", "U"],
    legalities: { commander: "legal" },
    card_faces: [
      {
        name: "Balamb Garden, SeeD Academy",
        type_line: "Land — Town",
        oracle_text: "{T}: Add {W} or {U}.",
      },
      {
        name: "Balamb Garden, Airborne",
        type_line: "Legendary Artifact — Vehicle",
        oracle_text: "Flying\nCrew 3",
      },
    ],
  });
  const islandCard = createCard({
    name: "Island",
    type_line: "Basic Land — Island",
    color_identity: ["U"],
    legalities: { commander: "legal" },
    oracle_text: "({T}: Add {U}.)",
  });

  const validation = validateEdhDeck(
    createDocument([
      createResolvedCard(1, "commander", "Balamb Garden, SeeD Academy // Balamb Garden, Airborne", commanderCard),
      createResolvedCard(2, "mainboard", "Island", islandCard, 99),
    ]),
  );

  assert.equal(validation.isValid, false);
  assert.match(
    validation.issues.map((issue) => issue.code).join(","),
    /illegal_commander/,
  );
});

test("validateEdhDeck accepts a legal partner pair with a 98-card mainboard", () => {
  const firstPartner = createCard({
    name: "Kraum, Ludevic's Opus",
    type_line: "Legendary Creature — Zombie Horror",
    color_identity: ["U", "R"],
    legalities: { commander: "legal" },
    keywords: ["Partner"],
    oracle_text: "Flying, haste\nPartner",
  });
  const secondPartner = createCard({
    name: "Tymna the Weaver",
    type_line: "Legendary Creature — Human Cleric",
    color_identity: ["W", "B"],
    legalities: { commander: "legal" },
    keywords: ["Partner"],
    oracle_text: "Lifelink\nPartner",
  });
  const plainsCard = createCard({
    name: "Plains",
    type_line: "Basic Land — Plains",
    color_identity: ["W"],
    legalities: { commander: "legal" },
    oracle_text: "({T}: Add {W}.)",
  });

  const validation = validateEdhDeck(
    createDocument([
      createResolvedCard(1, "commander", "Kraum, Ludevic's Opus", firstPartner),
      createResolvedCard(2, "commander", "Tymna the Weaver", secondPartner),
      createResolvedCard(3, "mainboard", "Plains", plainsCard, 98),
    ]),
    {
      commanderName: "Kraum, Ludevic's Opus",
      partnerName: "Tymna the Weaver",
    },
  );

  assert.equal(validation.isValid, true);
  assert.equal(validation.issues.length, 0);
  assert.equal(validation.commanders?.length, 2);
});

test("validateEdhDeck accepts a legal commander plus background pair", () => {
  const commanderCard = createCard({
    name: "Wilson, Refined Grizzly",
    type_line: "Legendary Creature — Bear Warrior",
    color_identity: ["G"],
    legalities: { commander: "legal" },
    oracle_text: "Choose a Background",
  });
  const backgroundCard = createCard({
    name: "Candlekeep Sage",
    type_line: "Legendary Enchantment — Background",
    color_identity: ["U"],
    legalities: { commander: "legal" },
    oracle_text: "Commander creatures you own have \"Whenever this creature enters or leaves the battlefield, draw a card.\"",
  });
  const islandCard = createCard({
    name: "Island",
    type_line: "Basic Land — Island",
    color_identity: ["U"],
    legalities: { commander: "legal" },
    oracle_text: "({T}: Add {U}.)",
  });

  const validation = validateEdhDeck(
    createDocument([
      createResolvedCard(1, "commander", "Wilson, Refined Grizzly", commanderCard),
      createResolvedCard(2, "commander", "Candlekeep Sage", backgroundCard),
      createResolvedCard(3, "mainboard", "Island", islandCard, 98),
    ]),
    {
      commanderName: "Wilson, Refined Grizzly",
      backgroundName: "Candlekeep Sage",
    },
  );

  assert.equal(validation.isValid, true);
  assert.equal(validation.issues.length, 0);
  assert.deepEqual(
    validation.commanders?.map((entry) => entry.role),
    ["commander", "background"],
  );
});

test("validateEdhDeck accepts a legal Doctor's companion pair", () => {
  const doctorCard = createCard({
    name: "The Thirteenth Doctor",
    type_line: "Legendary Creature â€” Time Lord Doctor",
    color_identity: ["G", "U", "R"],
    legalities: { commander: "legal" },
    oracle_text: "Paradox â€” Whenever you cast a spell from anywhere other than your hand, put a +1/+1 counter on target creature.",
  });
  const companionCard = createCard({
    name: "Yasmin Khan",
    type_line: "Legendary Creature â€” Human",
    color_identity: ["G", "U", "R"],
    legalities: { commander: "legal" },
    keywords: ["Doctor's companion"],
    oracle_text: "Doctor's companion\nYou may look at the top card of your library any time.",
  });
  const forestCard = createCard({
    name: "Forest",
    type_line: "Basic Land â€” Forest",
    color_identity: ["G"],
    legalities: { commander: "legal" },
    oracle_text: "({T}: Add {G}.)",
  });

  const validation = validateEdhDeck(
    createDocument([
      createResolvedCard(1, "commander", "The Thirteenth Doctor", doctorCard),
      createResolvedCard(2, "commander", "Yasmin Khan", companionCard),
      createResolvedCard(3, "mainboard", "Forest", forestCard, 98),
    ]),
    {
      commanderName: "The Thirteenth Doctor",
      additionalCommanderName: "Yasmin Khan",
    },
  );

  assert.equal(validation.isValid, true);
  assert.equal(validation.issues.length, 0);
  assert.deepEqual(
    validation.commanders?.map((entry) => entry.role),
    ["commander", "doctor_companion"],
  );
});

test("validateEdhDeck rejects two commanders that are not a legal pair", () => {
  const firstCommander = createCard({
    name: "Delina, Wild Mage",
    type_line: "Legendary Creature — Elf Shaman",
    color_identity: ["R"],
    legalities: { commander: "legal" },
  });
  const secondCommander = createCard({
    name: "Grolnok, the Omnivore",
    type_line: "Legendary Creature — Frog",
    color_identity: ["G", "U"],
    legalities: { commander: "legal" },
  });
  const mountainCard = createCard({
    name: "Mountain",
    type_line: "Basic Land — Mountain",
    color_identity: ["R"],
    legalities: { commander: "legal" },
    oracle_text: "({T}: Add {R}.)",
  });

  const validation = validateEdhDeck(
    createDocument([
      createResolvedCard(1, "commander", "Delina, Wild Mage", firstCommander),
      createResolvedCard(2, "commander", "Grolnok, the Omnivore", secondCommander),
      createResolvedCard(3, "mainboard", "Mountain", mountainCard, 98),
    ]),
  );

  assert.equal(validation.isValid, false);
  assert.match(
    validation.issues.map((issue) => issue.code).join(","),
    /invalid_commander_pair/,
  );
});

test("validateEdhDeck accepts a legal companion outside the 100-card deck", () => {
  const commanderCard = createCard({
    name: "Atraxa, Praetors' Voice",
    type_line: "Legendary Creature — Phyrexian Angel Horror",
    color_identity: ["W", "U", "B", "G"],
    legalities: { commander: "legal" },
  });
  const forestCard = createCard({
    name: "Forest",
    type_line: "Basic Land — Forest",
    color_identity: ["G"],
    legalities: { commander: "legal" },
    oracle_text: "({T}: Add {G}.)",
  });
  const companionCard = createCard({
    name: "Jegantha, the Wellspring",
    type_line: "Legendary Creature — Elemental Elk",
    color_identity: ["R", "G"],
    legalities: { commander: "legal" },
    keywords: ["Companion"],
    oracle_text: "Companion — No card in your starting deck has more than one of the same mana symbol in its mana cost.",
  });

  const validation = validateEdhDeck(
    createDocument([
      createResolvedCard(1, "commander", "Atraxa, Praetors' Voice", commanderCard),
      createResolvedCard(2, "mainboard", "Forest", forestCard, 99),
      createResolvedCard(0, "companion", "Jegantha, the Wellspring", companionCard),
    ]),
    {
      companionName: "Jegantha, the Wellspring",
    },
  );

  assert.equal(validation.isValid, true);
  assert.equal(validation.issues.length, 0);
});

test("validateEdhDeck accepts attraction and sticker supplemental sections outside the 100-card deck", () => {
  const commanderCard = createCard({
    name: "The Most Dangerous Gamer",
    type_line: "Legendary Creature â€” Human Gamer Guest",
    color_identity: ["B", "G"],
    legalities: { commander: "legal" },
  });
  const forestCard = createCard({
    name: "Forest",
    type_line: "Basic Land â€” Forest",
    color_identity: ["G"],
    legalities: { commander: "legal" },
    oracle_text: "({T}: Add {G}.)",
  });
  const attractionCard = createCard({
    name: "Haunted House",
    type_line: "Artifact â€” Attraction",
    color_identity: [],
    legalities: { commander: "legal" },
  });
  const stickerCard = createCard({
    name: "Eldrazi Guacamole Tightrope",
    type_line: "Sticker",
    color_identity: [],
    legalities: { commander: "legal" },
  });

  const validation = validateEdhDeck(
    createDocument([
      createResolvedCard(1, "commander", "The Most Dangerous Gamer", commanderCard),
      createResolvedCard(2, "mainboard", "Forest", forestCard, 99),
      createResolvedCard(102, "attraction", "Haunted House", attractionCard),
      createResolvedCard(103, "sticker", "Eldrazi Guacamole Tightrope", stickerCard),
    ]),
  );

  assert.equal(validation.isValid, true);
  assert.equal(validation.issues.length, 0);
});

test("validateEdhDeck warns when attraction support cards have no attraction deck", () => {
  const commanderCard = createCard({
    name: "The Most Dangerous Gamer",
    type_line: "Legendary Creature â€” Human Gamer Guest",
    color_identity: ["B", "G"],
    legalities: { commander: "legal" },
  });
  const forestCard = createCard({
    name: "Forest",
    type_line: "Basic Land â€” Forest",
    color_identity: ["G"],
    legalities: { commander: "legal" },
    oracle_text: "({T}: Add {G}.)",
  });
  const attractionSupportCard = createCard({
    name: "Deadbeat Attendant",
    type_line: "Creature â€” Vampire Employee",
    color_identity: ["B"],
    legalities: { commander: "legal" },
    oracle_text: "When Deadbeat Attendant enters the battlefield, open an Attraction.",
  });

  const validation = validateEdhDeck(
    createDocument([
      createResolvedCard(1, "commander", "The Most Dangerous Gamer", commanderCard),
      createResolvedCard(2, "mainboard", "Forest", forestCard, 98),
      createResolvedCard(100, "mainboard", "Deadbeat Attendant", attractionSupportCard),
    ]),
  );

  assert.equal(validation.isValid, false);
  assert.ok(
    validation.issues.some(
      (issue) =>
        issue.code === "missing_attraction_deck" &&
        issue.message ===
          "Attraction synergy was detected, but no Attraction Deck section was provided. Add an [ATTRACTION DECK] section if this deck is meant to use Attractions." &&
        !issue.cardName,
    ),
  );
});

test("validateEdhDeck warns when sticker support cards have no sticker sheets", () => {
  const commanderCard = createCard({
    name: "The Most Dangerous Gamer",
    type_line: "Legendary Creature â€” Human Gamer Guest",
    color_identity: ["B", "G"],
    legalities: { commander: "legal" },
  });
  const forestCard = createCard({
    name: "Forest",
    type_line: "Basic Land â€” Forest",
    color_identity: ["G"],
    legalities: { commander: "legal" },
    oracle_text: "({T}: Add {G}.)",
  });
  const stickerSupportCard = createCard({
    name: "_____ Goblin",
    type_line: "Creature â€” Goblin Guest",
    color_identity: ["B"],
    legalities: { commander: "legal" },
    oracle_text: "When this creature enters the battlefield, you get {TK}, then you may put a sticker on a nonland permanent you own.",
  });

  const validation = validateEdhDeck(
    createDocument([
      createResolvedCard(1, "commander", "The Most Dangerous Gamer", commanderCard),
      createResolvedCard(2, "mainboard", "Forest", forestCard, 98),
      createResolvedCard(100, "mainboard", "_____ Goblin", stickerSupportCard),
    ]),
  );

  assert.equal(validation.isValid, false);
  assert.ok(
    validation.issues.some(
      (issue) =>
        issue.code === "missing_sticker_sheets" &&
        issue.message ===
          "Sticker synergy was detected, but no Sticker Sheets section was provided. Add a [STICKER SHEETS] section if this deck is meant to use sticker cards." &&
        !issue.cardName,
    ),
  );
});

test("validateEdhDeck accepts attraction and sticker support when supplemental sections are present", () => {
  const commanderCard = createCard({
    name: "The Most Dangerous Gamer",
    type_line: "Legendary Creature â€” Human Gamer Guest",
    color_identity: ["B", "G"],
    legalities: { commander: "legal" },
  });
  const forestCard = createCard({
    name: "Forest",
    type_line: "Basic Land â€” Forest",
    color_identity: ["G"],
    legalities: { commander: "legal" },
    oracle_text: "({T}: Add {G}.)",
  });
  const attractionSupportCard = createCard({
    name: "Deadbeat Attendant",
    type_line: "Creature â€” Vampire Employee",
    color_identity: ["B"],
    legalities: { commander: "legal" },
    oracle_text: "When Deadbeat Attendant enters the battlefield, open an Attraction.",
  });
  const stickerSupportCard = createCard({
    name: "_____ Goblin",
    type_line: "Creature â€” Goblin Guest",
    color_identity: ["B"],
    legalities: { commander: "legal" },
    oracle_text: "When this creature enters the battlefield, you get {TK}, then you may put a sticker on a nonland permanent you own.",
  });
  const attractionCard = createCard({
    name: "Haunted House",
    type_line: "Artifact â€” Attraction",
    color_identity: [],
    legalities: { commander: "legal" },
  });
  const stickerCard = createCard({
    name: "Eldrazi Guacamole Tightrope",
    type_line: "Sticker",
    color_identity: [],
    legalities: { commander: "legal" },
  });

  const validation = validateEdhDeck(
    createDocument([
      createResolvedCard(1, "commander", "The Most Dangerous Gamer", commanderCard),
      createResolvedCard(2, "mainboard", "Forest", forestCard, 97),
      createResolvedCard(99, "mainboard", "Deadbeat Attendant", attractionSupportCard),
      createResolvedCard(100, "mainboard", "_____ Goblin", stickerSupportCard),
      createResolvedCard(101, "attraction", "Haunted House", attractionCard),
      createResolvedCard(102, "sticker", "Eldrazi Guacamole Tightrope", stickerCard),
    ]),
  );

  assert.equal(validation.isValid, true);
  assert.equal(validation.issues.length, 0);
});

function validateRelease(commander: Partial<ScryfallCard>, others: Partial<ScryfallCard>[], size = 100) {
  const entries = [
    createResolvedCard(1, "commander", "Leader", createCard({
      type_line: "Legendary Creature", legalities: { commander: "legal" }, ...commander,
    })),
    createResolvedCard(2, "mainboard", "Wastes", createCard({ name: "Wastes", type_line: "Basic Land" }), size - 1 - others.length),
    ...others.map((card, i) => createResolvedCard(i + 3, "mainboard", "Card " + i, createCard({ name: "Card " + i, ...card }))),
  ];
  return validateEdhDeck(createDocument(entries)).issues.map(issue => issue.code);
}

test("format legality alone does not qualify a planeswalker or an uncrewed station as commander", () => {
  for (const type_line of ["Legendary Planeswalker", "Legendary Artifact - Spacecraft"]) {
    assert.deepEqual(validateRelease({ type_line }, []), ["illegal_commander"]);
  }
  for (const commander of ["banned", "not_legal"]) {
    assert.deepEqual(validateRelease({}, [{ legalities: { commander } }]), ["illegal_mainboard_card"]);
  }
});

test("Rulebreaker grants only its specified exceptions, not a new commander identity", () => {
  const basic = { type_line: "Basic Land", color_identity: ["B"] };
  const land = { type_line: "Land", color_identity: ["B"] };
  for (const [condition, type_line] of [
    ["Angel", "Creature - Angel"], ["Aura", "Enchantment - Aura"], ["Phyrexian", "Creature - Phyrexian"],
    ["artifact creature and Equipment", "Artifact Creature"], ["artifact creature and Equipment", "Artifact - Equipment"],
    ["creature cards with mana value 7 or greater", "Creature"],
  ]) {
    const clause = condition.includes("mana value") ? condition : condition + " cards";
    const commander = { oracle_text: "Rulebreaker - A deck with this commander can have " + clause + " of any color identity and any basic land cards." };
    assert.deepEqual(validateRelease(commander, [basic, { type_line, cmc: 7, color_identity: ["R"] }]), []);
    assert.deepEqual(validateRelease(commander, [land, { type_line: "Creature", cmc: 6, color_identity: ["R"] }]),
      ["color_identity_mismatch", "color_identity_mismatch"]);
  }
  assert.deepEqual(validateRelease({ oracle_text: "A deck with this commander can have any land cards." }, [land]), []);
  const spellRule = { oracle_text: "The color identity of instant and sorcery cards in your deck can include one color of your choice." };
  assert.deepEqual(validateRelease(spellRule, [
    { type_line: "Instant", color_identity: ["G"] }, { type_line: "Sorcery", color_identity: ["R"] },
  ]), ["color_identity_mismatch"]);
  const sizeRule = { oracle_text: "A deck with this commander has no maximum deck size." };
  assert.deepEqual(validateRelease(sizeRule, [], 201), []);
  assert.deepEqual(validateRelease(sizeRule, [], 99), ["mainboard_size", "deck_size"]);
});

function createDocument(resolvedCards: DeckResolutionDocument["result"]["resolvedCards"]): DeckResolutionDocument {
  const totalCards = resolvedCards.reduce((sum, card) => sum + card.quantity, 0);

  return {
    format: "edh",
    parse: {
      entries: resolvedCards.map((card) => ({
        lineNumber: card.lineNumber,
        originalLine: card.originalLine,
        quantity: card.quantity,
        name: card.requestedName,
        section: card.section,
      })),
      errors: [],
      warnings: [],
      totalCards,
      uniqueCards: resolvedCards.length,
    },
    result: {
      resolvedCards,
      unresolvedCards: [],
      resolvedCount: resolvedCards.length,
      unresolvedCount: 0,
    },
  };
}

function createResolvedCard(
  lineNumber: number,
  section: DeckResolutionDocument["result"]["resolvedCards"][number]["section"],
  requestedName: string,
  card: ScryfallCard,
  quantity = 1,
) {
  return {
    quantity,
    section,
    requestedName,
    originalLine: `${quantity} ${requestedName}`,
    lineNumber,
    card,
  } as const;
}

function createCard(overrides: Partial<ScryfallCard>): ScryfallCard {
  return {
    id: overrides.id ?? "card-id",
    power: overrides.power,
    toughness: overrides.toughness,
    name: overrides.name ?? "Card Name",
    cmc: overrides.cmc ?? 0,
    type_line: overrides.type_line ?? "Creature",
    color_identity: overrides.color_identity ?? [],
    keywords: overrides.keywords ?? [],
    layout: overrides.layout ?? "normal",
    oracle_text: overrides.oracle_text,
    colors: overrides.colors,
    legalities: overrides.legalities,
    prices: overrides.prices,
    produced_mana: overrides.produced_mana,
    image_uris: overrides.image_uris,
    card_faces: overrides.card_faces,
    mana_cost: overrides.mana_cost,
    oracle_id: overrides.oracle_id,
    scryfall_uri: overrides.scryfall_uri ?? "https://scryfall.com/card/test",
  };
}
