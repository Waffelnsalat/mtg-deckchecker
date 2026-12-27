// Narrow Commander-specific overrides for effects whose scope spans multiple clauses.
// Oracle IDs cover reprints. An exception must never be matched by a card name.
interface Review {
  add?: string;
  exclude?: string;
  reason: string;
}

export const reviewedExceptions: Readonly<Record<string, Review>> = {
  // Jiang Yanggu, Never Alone
  "4ba661d7-1cb8-4fec-bfaa-5f2797235fcf": {
    exclude: "kindred_support",
    reason: "The untap effect checks for tokens, not Dogs.",
  },
  // Nivea, Beloved Battlemage
  "2a5376aa-8996-476e-9ee8-1426b0944091": {
    exclude: "self_protection",
    reason: "Protection belongs to the created Akroma, not its source.",
  },
  // Tolabow, Loch Rascal
  "56d71eda-4037-45fb-9e98-1725147af6fc": {
    exclude: "copy_support",
    reason: "The trigger creates an Otter, not a copy of the spell.",
  },
  // Olinda the Oblivious
  "6ec8a9b8-233f-4de5-8f4c-3d677fbf2f30": {
    add: "damage_engine group_slug",
    reason: "Opposing creatures cause recurring upkeep life loss while marked.",
  },
  // Thomil, the Destroyer
  "fd769cfb-668c-4557-a907-c6c17539c96a": {
    exclude: "temporary_body",
    reason: "The token can require another sacrifice but does not expire.",
  },
  // Joven and Chandler
  "11db8545-eca6-43f5-b9e8-f302acef53a5": {
    exclude: "hate_piece stax_piece",
    reason: "Temporary artifact theft does not prevent artifact use.",
  },
  // The Unluckiest Planeswalker
  "c7ea2ce7-f684-44a2-94b2-d4aa7353f6fc": {
    exclude: "artifact_support",
    reason: "The casting trigger cares about Auras, not artifacts.",
  },
  // Itazura, Lingering Wick
  "55b45ac9-9ce7-4d17-9efb-3c0c51482950": {
    exclude: "temporary_body",
    reason: "The auction grants access to a spell, not a temporary creature.",
  },
  // Andromedan Automatons
  "2da322e6-a8e2-4d7a-bd34-54a3dfa85940": {
    add: "named_search",
    exclude: "direct_tutor tutor",
    reason: "Only searches for itself; there is no second copy in a singleton deck.",
  },
  // The Inner Light
  "0de3aad2-5f4c-4437-b0b3-4b867309528d": {
    add: "draw",
    exclude: "card_selection repeatable_advantage",
    reason: "Chapter II grants combat-based draw for one turn only, without filtering.",
  },
  // Mohiam, Imperial Truthsayer
  "6d920b96-eb3e-447a-b6c1-34c3d9cb1403": {
    add: "mill_support damage_engine",
    exclude: "cost_reduction",
    reason: "Can put a library card in a graveyard; repeated life loss plots cards for their owners.",
  },
};
