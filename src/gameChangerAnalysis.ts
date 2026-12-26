import { normalizeLookupKey } from "./decklist";
import {
  DeckGameChangerAnalysis,
  GameChangerCategory,
  DeckResolutionDocument,
  DeckSection,
  DeckStructureFinding,
  ResolvedDeckCard,
} from "./types";

// https://magic.wizards.com/en/news/announcements/commander-brackets-beta-update-december-14-2026
const GAME_CHANGERS: Record<GameChangerCategory, string[]> = {
  Disruption: [
    "Aura Shards", "Braids, Cabal Minion", "Cyclonic Rift", "Drannith Magistrate",
    "Farewell", "Fierce Guardianship", "Force of Will", "Glacial Chasm",
    "Grand Arbiter Augustin IV", "Humility", "Narset, Parter of Veils", "Notion Thief",
    "Opposition Agent", "Orcish Bowmasters", "Teferi's Protection", "Tergrid, God of Fright",
    "The Tabernacle at Pendrell Vale",
  ],
  Tutors: [
    "Crop Rotation", "Demonic Consultation", "Demonic Tutor", "Enlightened Tutor",
    "Entomb", "Gamble", "Gifts Ungiven", "Imperial Seal", "Intuition", "Mystical Tutor",
    "Natural Order", "Survival of the Fittest", "Tainted Pact", "Vampiric Tutor", "Worldly Tutor",
  ],
  "Resource Advantage": [
    "Bolas's Citadel", "Field of the Dead", "Griselbrand", "Jeska's Will", "Mana Drain",
    "Necropotence", "Rhystic Study", "Seedborn Muse", "Smothering Tithe", "Sylvan Primordial",
    "The One Ring",
  ],
  "Permanent Fast Mana": [
    "Ancient Tomb", "Chrome Mox", "Gaea's Cradle", "Gemstone Caverns", "Grim Monolith",
    "Lion's Eye Diamond", "Mana Vault", "Mishra's Workshop", "Mox Amber", "Mox Diamond",
    "Mox Opal", "Serra's Sanctum",
  ],
  "Combo Pieces": ["Ad Nauseam", "Displacer Kitten", "Thassa's Oracle", "Underworld Breach"],
};

const GAME_CHANGER_MAP = new Map<string, { matchedName: string; category: GameChangerCategory }>();
for (const category of Object.keys(GAME_CHANGERS) as GameChangerCategory[]) {
  for (const matchedName of GAME_CHANGERS[category]) {
    GAME_CHANGER_MAP.set(normalizeLookupKey(matchedName), { matchedName, category });
  }
}

const BRACKET_THREE_GAME_CHANGER_CAP = 3;
const BRACKET_FOUR_GAME_CHANGER_CAP = 6;
const BRACKET_FOUR_FAST_MANA_CAP = 3;

export function analyzeDeckGameChangers(
  document: DeckResolutionDocument,
): DeckGameChangerAnalysis {
  const deckCards = document.result.resolvedCards.filter(
    (card) =>
      card.section === "commander" ||
      card.section === "mainboard" ||
      card.section === "companion",
  );
  const taggedCards = deckCards
    .map((card) => {
      const matched = findMatchedGameChanger(card);
      if (!matched) {
        return null;
      }

      return {
        name: card.card.name,
        quantity: card.quantity,
        section: card.section,
        ...matched,
      };
    })
    .filter((card): card is NonNullable<typeof card> => card !== null)
    .sort(compareTaggedCards);

  const uniqueMatched = new Set(taggedCards.map((card) => normalizeLookupKey(card.matchedName)));
  const counts = {
    permanentFastMana: taggedCards.reduce(
      (sum, card) => sum + (card.category === "Permanent Fast Mana" ? card.quantity : 0), 0,
    ),
    total: taggedCards.reduce((sum, card) => sum + card.quantity, 0),
    unique: uniqueMatched.size,
    commander: sumSection(taggedCards, "commander"),
    mainboard: sumSection(taggedCards, "mainboard"),
    companion: sumSection(taggedCards, "companion"),
  };
  const bracket = {
    bracketOneTwoLegal: counts.total === 0,
    bracketThreeLegal: counts.total <= BRACKET_THREE_GAME_CHANGER_CAP && counts.permanentFastMana === 0,
    bracketThreeCap: BRACKET_THREE_GAME_CHANGER_CAP,
    bracketFourLegal: counts.total <= BRACKET_FOUR_GAME_CHANGER_CAP &&
      counts.permanentFastMana <= BRACKET_FOUR_FAST_MANA_CAP,
    bracketFourCap: BRACKET_FOUR_GAME_CHANGER_CAP,
    bracketFourFastManaCap: BRACKET_FOUR_FAST_MANA_CAP,
  };
  const findings = buildFindings(counts, bracket);

  return {
    summary: findings[0].message,
    counts,
    bracket,
    findings,
    taggedCards,
  };
}

function findMatchedGameChanger(card: ResolvedDeckCard) {
  const candidates = collectCardNameCandidates(card);

  for (const candidate of candidates) {
    const matched = GAME_CHANGER_MAP.get(candidate);
    if (matched) {
      return matched;
    }
  }

  return null;
}

function collectCardNameCandidates(card: ResolvedDeckCard) {
  const names = new Set<string>();
  names.add(normalizeLookupKey(card.card.name));
  names.add(normalizeLookupKey(card.requestedName));

  for (const face of card.card.card_faces ?? []) {
    names.add(normalizeLookupKey(face.name));
  }

  return names;
}

function buildFindings(
  counts: DeckGameChangerAnalysis["counts"],
  bracket: DeckGameChangerAnalysis["bracket"],
): DeckStructureFinding[] {
  const findings: DeckStructureFinding[] = [];

  const clear = counts.total === 0;
  findings.push({
    code: clear ? "game_changers_clear" : bracket.bracketThreeLegal ? "game_changers_present" : "game_changers_over_cap",
    title: clear ? "No Game Changers detected" : "Game Changers and bracket limits",
    status: clear ? "good" : bracket.bracketThreeLegal ? "warning" : "risk",
    message: summarizeGameChangers(counts, bracket),
  });

  if (counts.commander > 0) {
    findings.push({
      code: "game_changers_in_command_zone",
      title: "A Game Changer sits in the command zone",
      status: "warning",
      message: "At least one Game Changer is always available from the command zone, so table expectations should account for that immediately.",
    });
  }

  if (counts.companion > 0) {
    findings.push({
      code: "game_changers_in_companion",
      title: "Companion counts too",
      status: "note",
      message: "A companion Game Changer still counts toward the bracket cap even though it sits outside the 99.",
    });
  }

  return findings;
}

function summarizeGameChangers(
  { total, permanentFastMana }: DeckGameChangerAnalysis["counts"],
  bracket: DeckGameChangerAnalysis["bracket"],
) {
  if (!total) return "No official Game Changers were detected.";

  const count = `${total} Game Changer${total === 1 ? "" : "s"} (${permanentFastMana} Permanent Fast Mana)`;
  if (!bracket.bracketFourLegal) {
    return `${count}: above the Bracket 4 limits of ${bracket.bracketFourCap} total and ${bracket.bracketFourFastManaCap} Permanent Fast Mana. Bracket 5 only.`;
  }
  if (!bracket.bracketThreeLegal) {
    return `${count}: Bracket 3 allows up to ${bracket.bracketThreeCap} and no Permanent Fast Mana. Bracket 4 or higher.`;
  }
  return `${count}: within the Bracket 3 limit of ${bracket.bracketThreeCap}. Brackets 1 and 2 allow none.`;
}

function sumSection(
  taggedCards: DeckGameChangerAnalysis["taggedCards"],
  section: DeckSection,
) {
  return taggedCards
    .filter((card) => card.section === section)
    .reduce((sum, card) => sum + card.quantity, 0);
}

function compareTaggedCards(
  left: DeckGameChangerAnalysis["taggedCards"][number],
  right: DeckGameChangerAnalysis["taggedCards"][number],
) {
  const sectionOrder: Record<DeckSection, number> = {
    commander: 0,
    companion: 1,
    mainboard: 2,
    sideboard: 3,
    maybeboard: 4,
    attraction: 5,
    sticker: 6,
  };

  return (
    sectionOrder[left.section] - sectionOrder[right.section] ||
    left.matchedName.localeCompare(right.matchedName) ||
    left.name.localeCompare(right.name)
  );
}
