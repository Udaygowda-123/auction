import { bidIncrement } from "../auctions/auction.rules";
import { SOLD_ITEMS, type SoldItem } from "./sold-items";

const CONDITION_FACTOR: Record<string, number> = { new: 1.1, excellent: 1.0, good: 0.85, fair: 0.7 };

function tokens(text: string): Set<string> {
  return new Set(text.toLowerCase().replace(/[^a-z0-9\s-]/g, " ").split(/\s+/).filter((word) => word.length > 2));
}

function similarity(a: Set<string>, b: Set<string>): number {
  let shared = 0;
  for (const word of a) if (b.has(word)) shared += 1;
  return shared / Math.max(1, Math.min(a.size, b.size));
}

function roundToIncrement(value: number): number {
  const step = bidIncrement(value);
  return Math.max(step, Math.round(value / step) * step);
}

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid]! : Math.round((sorted[mid - 1]! + sorted[mid]!) / 2);
}

export interface PriceSuggestion {
  suggestedStartingPrice: number;
  suggestedReservePrice: number;
  estimatedValue: { low: number; median: number; high: number };
  comparables: Array<{ id: string; title: string; condition: string; soldPrice: number; soldOn: string }>;
  explanation: string;
  method: "ai_selected_comparables" | "keyword_matched_comparables";
}

/**
 * Deterministic pricing from the seeded sold-items dataset. The model may choose WHICH
 * comparables are most similar (validated ids), but the arithmetic is always done here,
 * so a price can never be invented by the model.
 */
export function suggestPrice(input: { category: string; title: string; attributes: string[]; condition: string; aiSelectedIds?: string[] }): PriceSuggestion {
  const inCategory = SOLD_ITEMS.filter((item) => item.category.toLowerCase() === input.category.toLowerCase());
  const pool = inCategory.length ? inCategory : SOLD_ITEMS;
  const validAi = (input.aiSelectedIds ?? []).map((id) => pool.find((item) => item.id === id)).filter((item): item is SoldItem => !!item);

  let chosen: SoldItem[];
  let method: PriceSuggestion["method"];
  if (validAi.length >= 2) {
    chosen = validAi.slice(0, 5);
    method = "ai_selected_comparables";
  } else {
    const query = tokens(`${input.title} ${input.attributes.join(" ")}`);
    chosen = pool
      .map((item) => ({ item, score: similarity(query, tokens(`${item.title} ${item.keywords.join(" ")}`)) }))
      .sort((a, b) => b.score - a.score)
      .slice(0, 5)
      .map((entry) => entry.item);
    method = "keyword_matched_comparables";
  }

  // Normalise each sale to "excellent" condition, then apply this item's condition.
  const normalised = chosen.map((item) => item.soldPrice / (CONDITION_FACTOR[item.condition] ?? 1));
  const conditionKey = Object.keys(CONDITION_FACTOR).find((key) => input.condition.toLowerCase().includes(key)) ?? "good";
  const factor = CONDITION_FACTOR[conditionKey]!;
  const mid = Math.round(median(normalised) * factor);
  const low = Math.round(Math.min(...normalised) * factor);
  const high = Math.round(Math.max(...normalised) * factor);
  const start = roundToIncrement(mid * 0.6);
  const reserve = roundToIncrement(mid * 0.85);

  return {
    suggestedStartingPrice: start,
    suggestedReservePrice: Math.max(start, reserve),
    estimatedValue: { low, median: mid, high },
    comparables: chosen.map(({ id, title, condition, soldPrice, soldOn }) => ({ id, title, condition, soldPrice, soldOn })),
    explanation: `Median of ${chosen.length} comparable sales (${method === "ai_selected_comparables" ? "chosen by the AI as most similar" : "matched by keywords"}) from the seeded demo dataset, adjusted for "${conditionKey}" condition: about $${mid.toLocaleString("en-US")}. Suggested start is 60% of that to attract early bids; suggested reserve is 85%. The dataset is illustrative demo data, not real market research.`,
    method,
  };
}
