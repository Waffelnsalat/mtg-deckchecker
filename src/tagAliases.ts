export const TAG_STAT_ALIASES: Record<string, string> = {
  delayed_draw: "Delayed Draw",
  edict_removal: "Forced Sacrifice",
  self_replay: "Self Replay",
  station: "Station",
  named_search: "Same-Name Search",
  impulse_access: "Impulse Access",
  library_denial: "Library Denial",
  library_removal: "Library Removal",
  exile_recovery: "Exile Recovery",
  draw: "Draw",
  card_draw: "Draw",
  direct_draw: "Draw",
  repeatable_draw: "Repeatable Draw",
  repeatable_advantage: "Repeatable Draw",
  card_selection: "Selection",
  selection: "Selection",
  card_flow: "Card Flow",
};

export function normalizeTagStatAlias(tag: string) {
  const normalizedTag = tag
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, "_");

  return TAG_STAT_ALIASES[normalizedTag] ?? tag;
}
