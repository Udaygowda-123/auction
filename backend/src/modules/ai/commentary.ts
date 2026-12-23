/**
 * Pure commentary helpers: deterministic templates and the validator that every
 * AI-written line must pass before it can be broadcast. Kept I/O-free so it is unit tested.
 */

export type CommentaryKind =
  | "opened" | "new_bid" | "heating_up" | "reserve_met" | "extended"
  | "going_once" | "going_twice" | "sold" | "unsold" | "cancelled";

/** Verified facts taken from a committed auction event. The AI sees nothing else. */
export interface CommentaryFacts {
  kind: CommentaryKind;
  title: string;
  price?: number;
  leaderLabel?: string | null;
  secondsAdded?: number;
  reserveMet?: boolean;
}

/** Commentary kinds where the model may phrase the line; the rest are always templated. */
export const AI_ELIGIBLE: ReadonlySet<CommentaryKind> = new Set(["opened", "new_bid", "heating_up", "reserve_met", "sold", "unsold"]);

export function formatUsd(value: number): string {
  return `$${value.toLocaleString("en-US")}`;
}

export function templateCommentary(facts: CommentaryFacts): string {
  const price = facts.price != null ? formatUsd(facts.price) : "";
  switch (facts.kind) {
    case "opened": return `Bidding is open on ${facts.title}. Starting at ${price}.`;
    case "new_bid": return `New high bid: ${price}${facts.leaderLabel ? ` from ${facts.leaderLabel}` : ""}.`;
    case "heating_up": return `The bidding is heating up! Now at ${price}.`;
    case "reserve_met": return `${price} and the reserve has been met. This lot will sell!`;
    case "extended": return `Late bid at ${price}! ${facts.secondsAdded ?? 30} seconds added to the clock.`;
    case "going_once": return `Going once at ${price}...`;
    case "going_twice": return `Going twice at ${price}... last chance!`;
    case "sold": return `Sold for ${price}${facts.leaderLabel ? ` to ${facts.leaderLabel}` : ""}. The auction has closed!`;
    case "unsold": return facts.price != null
      ? `The auction has closed at ${price}. The reserve was not met, so the lot is unsold.`
      : "The auction has closed with no winning bid. The lot is unsold.";
    case "cancelled": return "This auction has been cancelled by the auction house.";
  }
}

const NUMBER_PATTERN = /\d[\d,]*(?:\.\d+)?/g;
const LABEL_PATTERN = /Bidder [A-F0-9]{6}/g;

/** Phrases that assert an event. Each is allowed only when the facts say it happened. */
const CLAIMS: Array<{ pattern: RegExp; allowed: (facts: CommentaryFacts) => boolean }> = [
  { pattern: /\bsold\b/i, allowed: (f) => f.kind === "sold" || f.kind === "unsold" || f.kind === "reserve_met" },
  { pattern: /\bunsold\b|\bno sale\b|\bpassed\b/i, allowed: (f) => f.kind === "unsold" },
  { pattern: /going once|going twice|fair warning|last call/i, allowed: (f) => f.kind === "going_once" || f.kind === "going_twice" },
  { pattern: /\breserve\b/i, allowed: (f) => f.kind === "reserve_met" || f.kind === "unsold" || (f.kind === "sold" && f.reserveMet === true) },
  { pattern: /\b(closed|ended|over|hammer|gavel)\b/i, allowed: (f) => f.kind === "sold" || f.kind === "unsold" || f.kind === "cancelled" },
  { pattern: /\b(extended|extension|added|extra time|more time)\b/i, allowed: (f) => f.kind === "extended" },
  { pattern: /\b(winner|won|wins)\b/i, allowed: (f) => f.kind === "sold" },
  { pattern: /\b(open|opened|underway|begun|begins)\b/i, allowed: (f) => f.kind === "opened" || f.kind === "heating_up" || f.kind === "new_bid" },
];

export function validateCommentary(text: string, facts: CommentaryFacts): { valid: true } | { valid: false; reason: string } {
  const trimmed = text.trim();
  if (trimmed.length < 4 || trimmed.length > 160) return { valid: false, reason: "length" };
  if (/[\r\n]/.test(trimmed)) return { valid: false, reason: "multiline" };

  for (const label of trimmed.match(LABEL_PATTERN) ?? []) {
    if (label !== facts.leaderLabel) return { valid: false, reason: `unverified bidder ${label}` };
  }
  // Bidder labels and the item title are verified facts that may contain digits; check the rest.
  // Models often shorten a title ("Leica M6"), so model-number tokens from the title are verified too.
  let numericText = trimmed.replace(LABEL_PATTERN, " ").split(facts.title).join(" ");
  for (const token of facts.title.split(/\s+/).filter((t) => /[A-Za-z]/.test(t) && /\d/.test(t))) {
    numericText = numericText.split(token.replace(/[^\w-]/g, "")).join(" ");
  }
  const allowedNumbers = new Set<number>();
  if (facts.price != null) allowedNumbers.add(facts.price);
  if (facts.secondsAdded != null) allowedNumbers.add(facts.secondsAdded);
  const numbers = numericText.match(NUMBER_PATTERN) ?? [];
  for (const match of numbers) {
    const value = Number(match.replace(/,/g, ""));
    if (!allowedNumbers.has(value)) return { valid: false, reason: `unverified number ${match}` };
  }
  if (facts.price != null && ["new_bid", "heating_up", "reserve_met", "sold"].includes(facts.kind)) {
    const mentionsPrice = numbers.some((m) => Number(m.replace(/,/g, "")) === facts.price);
    if (!mentionsPrice) return { valid: false, reason: "missing verified price" };
  }
  if (/\b(bidder|paddle|buyer)\s+(#?\d+|[a-z]+\d)/i.test(trimmed) && !(trimmed.match(LABEL_PATTERN) ?? []).length) {
    return { valid: false, reason: "invented bidder reference" };
  }
  for (const claim of CLAIMS) {
    if (claim.pattern.test(trimmed) && !claim.allowed(facts)) return { valid: false, reason: `unsupported claim ${claim.pattern.source}` };
  }
  return { valid: true };
}
