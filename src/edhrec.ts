import { z } from "zod";
import { DeckBracketNumber, DeckResolutionDocument } from "./types";
import { createLogger } from "./logger";

const EDHREC_COMMANDER_BASE_URL = "https://edhrec.com/commanders";
const EDHREC_SOURCE = "EDHREC";
const EDHREC_TIMEOUT_MS = 7_000;
const EDHREC_CACHE_TTL_MS = 6 * 60 * 60 * 1000;
const logger = createLogger("edhrec");

const slug = z.string().regex(/^[a-z0-9-]+$/);
const label = z.string().trim().min(1);
const count = z.number().int().nonnegative();
const theme = z.object({ slug, label, count });
const category = z.object({ slug, label });
const recommendation = z.object({
  category: slug,
  name: label,
  cardId: slug,
  synergy: z.number().min(-1).max(1).nullish(),
  inclusion: z.number().min(0).max(1),
  numDecks: count,
  potentialDecks: count.positive(),
}).refine((card) => card.numDecks <= card.potentialDecks);

const commanderPage = z.object({
  route: z.object({
    section: z.literal("commandersFeatured"),
    cardSlug: slug,
    bracket: z.string().optional(),
  }),
  featured: z.object({
    rec: z.object({ cardId: slug, role: z.literal("commander"), numDecks: count.positive() }),
  }),
  optionsFilters: z.object({ tags: z.array(theme.nullable().catch(null)) }),
  gallery: z.object({
    categories: z.array(category),
    recs: z.array(recommendation.nullable().catch(null)),
  }),
});

export interface EdhrecCommanderCard {
  name: string;
  normalizedName: string;
  url: string;
  synergy: number | null;
  inclusion: number;
  numDecks: number;
  potentialDecks: number;
  listTags: string[];
  listHeaders: string[];
}

export interface EdhrecCommanderCardList {
  header: string;
  tag: string;
  cards: EdhrecCommanderCard[];
}

export interface EdhrecCommanderTheme {
  label: string;
  slug: string;
  count: number;
}

export interface EdhrecCommanderInsights {
  source: typeof EDHREC_SOURCE;
  url: string;
  pageLabel: string;
  commanderNames: string[];
  deckCount: number;
  themes: EdhrecCommanderTheme[];
  lists: EdhrecCommanderCardList[];
  cardsByName: Map<string, EdhrecCommanderCard>;
}

const cache = new Map<
  string,
  { expiresAt: number; value: EdhrecCommanderInsights | null }
>();

export async function lookupCommanderEdhrecInsights(
  document: DeckResolutionDocument,
  targetBracket?: DeckBracketNumber,
): Promise<EdhrecCommanderInsights | null> {
  const commanderNames = getCommanderNames(document);

  if (commanderNames.length === 0) {
    return null;
  }

  const baseUrl = `${EDHREC_COMMANDER_BASE_URL}/${buildCommanderSlug(commanderNames)}`;
  if (targetBracket) {
    const filtered = await fetchCommanderInsights(`${baseUrl}/bracket-${targetBracket}`, commanderNames, targetBracket);
    if (filtered) {
      return filtered;
    }
  }
  return fetchCommanderInsights(baseUrl, commanderNames);
}

async function fetchCommanderInsights(
  url: string,
  commanderNames: string[],
  bracket?: DeckBracketNumber,
): Promise<EdhrecCommanderInsights | null> {
  const cached = cache.get(url);
  const now = Date.now();
  if (cached && cached.expiresAt > now) {
    return cached.value;
  }

  let value: EdhrecCommanderInsights | null = null;
  try {
    const response = await fetch(url, {
      headers: {
        Accept: "text/html,application/xhtml+xml",
        "User-Agent": "mtg-deckchecker/1.6.5",
      },
      signal: AbortSignal.timeout(EDHREC_TIMEOUT_MS),
    });
    if (response.ok) {
      value = parseCommanderInsightsHtml(await response.text(), url, commanderNames, bracket);
    }
    if (!value) {
      logger.warn("No matching EDHREC commander data.", { url, status: response.status });
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown EDHREC lookup error.";
    logger.warn("Commander lookup failed.", { url, message });
  }

  cache.set(url, { expiresAt: now + (value ? EDHREC_CACHE_TTL_MS : 60_000), value });
  return value;
}

// Flight text records can span several script tags. Decode data only, never execute scripts.
function* commanderPages(html: string) {
  const chunks: string[] = [];
  for (const match of html.matchAll(/<script\b[^>]*>\s*self\.__next_f\.push\((.*?)\);?\s*<\/script>/gs)) {
    const chunk = JSON.parse(match[1]);
    if (Array.isArray(chunk) && chunk[0] === 1 && typeof chunk[1] === "string") {
      chunks.push(chunk[1]);
    }
  }

  for (const row of chunks.join("").split("\n")) {
    if (!/^[0-9a-f]+:\[/.test(row) || !row.includes('"page"')) {
      continue;
    }
    const element = JSON.parse(row.slice(row.indexOf(":") + 1));
    const result = commanderPage.safeParse(element[3]?.page);
    if (result.success) {
      yield result.data;
    }
  }
}

function parseCommanderInsightsHtml(
  html: string,
  url: string,
  commanderNames: string[],
  bracket?: DeckBracketNumber,
): EdhrecCommanderInsights | null {
  const expectedSlug = buildCommanderSlug(commanderNames);
  const expectedBracket = bracket ? `bracket-${bracket}` : undefined;
  for (const page of commanderPages(html)) {
    // EDHREC may redirect an empty bracket to a different one with HTTP 200.
    if (page.route.cardSlug !== expectedSlug || page.featured.rec.cardId !== expectedSlug ||
        page.route.bracket !== expectedBracket) {
      continue;
    }

    const lists = new Map<string, EdhrecCommanderCardList>();
    for (const { slug, label } of page.gallery.categories) {
      lists.set(slug, { header: label, tag: slug.replaceAll("-", ""), cards: [] });
    }

    const cardsByName = new Map<string, EdhrecCommanderCard>();
    for (const rec of page.gallery.recs) {
      if (!rec) continue;
      const list = lists.get(rec.category);
      if (!list) continue;

      const normalizedName = normalizeText(rec.name);
      const card: EdhrecCommanderCard = cardsByName.get(normalizedName) ?? {
        name: rec.name,
        normalizedName,
        url: `https://edhrec.com/cards/${rec.cardId}`,
        synergy: rec.synergy ?? null,
        inclusion: rec.inclusion,
        numDecks: rec.numDecks,
        potentialDecks: rec.potentialDecks,
        listTags: [],
        listHeaders: [],
      };
      if (!card.listTags.includes(list.tag)) {
        card.listTags.push(list.tag);
        card.listHeaders.push(list.header);
        list.cards.push(card);
        cardsByName.set(normalizedName, card);
      }
    }

    if (cardsByName.size > 0) {
      return {
        source: EDHREC_SOURCE,
        url,
        pageLabel: bracket ? `Bracket ${bracket}` : "All",
        commanderNames,
        deckCount: page.featured.rec.numDecks,
        themes: page.optionsFilters.tags.filter((tag) => tag !== null),
        lists: [...lists.values()].filter((list) => list.cards.length > 0),
        cardsByName,
      };
    }
  }
  return null;
}

function getCommanderNames(document: DeckResolutionDocument) {
  const seen = new Set<string>();
  const names: string[] = [];

  for (const card of document.result.resolvedCards) {
    if (card.section !== "commander") {
      continue;
    }

    const normalizedName = normalizeText(card.card.name);
    if (seen.has(normalizedName)) {
      continue;
    }

    seen.add(normalizedName);
    names.push(card.card.name);
  }

  return names;
}

function buildCommanderSlug(names: string[]) {
  return names.map(slugify).join("-");
}

function slugify(value: string) {
  return value
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/&/g, " and ")
    .replace(/['’]/g, "")
    .replace(/[^a-zA-Z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .toLowerCase();
}

function normalizeText(value: string) {
  return value
    .normalize("NFKD")
    .replace(/[^\w\s]/g, "")
    .trim()
    .toLowerCase();
}
