import { z } from "zod";
import type { DeckBracketNumber, DeckResolutionDocument, ScryfallCard } from "./types";

// Integer cents throughout, including the API. Only brackets 2 through 4 have limits.
const limit = z.object({
  deck: z.number().int().positive().max(100_000_000),
  card: z.number().int().positive().max(100_000_000),
});
export const budgetSchema = z.tuple([limit, limit, limit]).refine(
  rows => rows.every((row, i) => !i ||
    (row.deck >= rows[i - 1].deck && row.card >= rows[i - 1].card)),
  "Budget limits must not decrease across brackets.",
);
export type BudgetLimits = z.infer<typeof budgetSchema>;
export const DEFAULT_LIMITS: BudgetLimits = [
  { deck: 15000, card: 1200 },
  { deck: 35000, card: 3000 },
  { deck: 100000, card: 10000 },
];

export interface PriceQuote {
  cents: number;
  set: string;
  checkedAt: string;
}

const rarityCents = new Map([
  ["common", 50], ["uncommon", 100], ["rare", 250], ["mythic", 500],
]);

type PricedCard = { name: string; quantity: number; cents: number } & (
  | { source: "comparison" | "single"; set: string }
  | { source: "rarity"; rarity: string }
);

function fallbackPrice(card: ScryfallCard, quantity: number): PricedCard | null {
  const eur = card.prices?.eur;
  // Only use a resolved print when we can verify it meets the same paper filters.
  if (eur && /^\d+(\.\d{1,2})?$/.test(eur) && card.set && card.games?.includes("paper") &&
      card.nonfoil && card.promo === false && card.oversized === false) {
    const cents = Math.round(Number(eur) * 100);
    if (Number.isSafeInteger(cents) && cents > 0) {
      return { name: card.name, quantity, cents, source: "single", set: card.set };
    }
  }
  const rarity = card.rarity?.toLowerCase() ?? "";
  const cents = rarityCents.get(rarity);
  return cents ? { name: card.name, quantity, cents, source: "rarity", rarity } : null;
}

export function budgetCards(document: DeckResolutionDocument) {
  return document.result.resolvedCards.filter(({ section }) =>
    section === "commander" || section === "mainboard" || section === "companion");
}

export function analyzeBudget(
  document: DeckResolutionDocument,
  prices: ReadonlyMap<string, PriceQuote>,
  target: DeckBracketNumber,
  baseBracket: DeckBracketNumber,
  limits = DEFAULT_LIMITS,
  lookupIncomplete = false,
) {
  const rows: PricedCard[] = [];
  const missing = document.result.unresolvedCards
    .filter(({ section }) => section === "commander" || section === "mainboard" || section === "companion")
    .map(({ requestedName, quantity }) => ({ name: requestedName, quantity }));
  let checkedAt: string | null = null;
  for (const { card, quantity } of budgetCards(document)) {
    const quote = card.oracle_id && prices.get(card.oracle_id);
    if (!quote || !Number.isSafeInteger(quote.cents) || quote.cents <= 0) {
      const fallback = fallbackPrice(card, quantity);
      if (fallback) rows.push(fallback);
      else missing.push({ name: card.name, quantity });
      continue;
    }
    if (!checkedAt || quote.checkedAt < checkedAt) checkedAt = quote.checkedAt;
    rows.push({ name: card.name, quantity, cents: quote.cents, set: quote.set, source: "comparison" });
  }

  rows.sort((a, b) => b.cents - a.cents || a.name.localeCompare(b.name));
  const total = rows.reduce((sum, row) => sum + row.cents * row.quantity, 0);
  const highest = rows[0]?.cents ?? 0;
  const index = limits.findIndex(row => total <= row.deck && highest <= row.card);
  // Exhibition is exempt only if the unadjusted deck is itself Exhibition.
  const exempt = baseBracket === 1;
  const floor = (exempt ? 1 : index < 0 ? 5 : index + 2) as DeckBracketNumber;
  const targetLimit = exempt ? null : limits[target - 2] ?? null;
  const over = targetLimit ? Math.max(0, total - targetLimit.deck) : 0;
  const plan = targetLimit ? planSwaps(rows, targetLimit, total) : null;
  const fallbackCards = rows.filter(row => row.source !== "comparison");
  const estimates = fallbackCards.filter(row => row.source === "rarity");
  const estimatedCopies = estimates.reduce((n, row) => n + row.quantity, 0);
  const estimatedTotal = estimates.reduce((n, row) => n + row.quantity * row.cents, 0);
  const priced = rows.reduce((n, row) => n + row.quantity, 0) - estimatedCopies;
  const complete = rows.length > 0 && missing.length === 0 && !document.parse.errors.length;
  return {
    target, targetLimit, exempt, floor, total, highest, over, plan, missing, priced, checkedAt,
    baseLimit: limits[baseBracket - 2] ?? null,
    complete, lookupIncomplete, fallbackCards, estimatedCopies, estimatedTotal,
    provisional: !complete || lookupIncomplete || fallbackCards.length > 0,
  };
}

function planSwaps(rows: PricedCard[], limits: BudgetLimits[number], total: number) {
  const over = Math.max(0, total - limits.deck);
  const swaps: (PricedCard & { aboveLimit: boolean })[] = [];
  let removed = 0;
  let count = 0;
  // Reserve 40% for replacements, never above the target single-card cap.
  const reserve = (value: number, slots: number) => Math.min(Math.floor(value * 0.4), slots * limits.card);
  for (const row of rows) {
    const aboveLimit = row.cents > limits.card;
    if (!aboveLimit && removed - reserve(removed, count) >= over) break;
    let quantity = row.quantity;
    if (!aboveLimit) {
      // Select only as many copies as needed, even for a large basic-land stack.
      let low = 1;
      while (low < quantity) {
        const mid = Math.floor((low + quantity) / 2);
        const value = removed + row.cents * mid;
        if (value - reserve(value, count + mid) >= over) quantity = mid;
        else low = mid + 1;
      }
    }
    swaps.push({ ...row, quantity, aboveLimit });
    count += quantity;
    removed += quantity * row.cents;
  }
  if (!count) return null;
  const maximum = Math.min(count * limits.card, removed + limits.deck - total);
  const replacement = Math.min(reserve(removed, count), maximum);
  return { swaps, count, removed, maximum, replacement, perCard: Math.floor(replacement / count) };
}
