/**
 * Central auction rules. Change increments here; every validation path uses this module.
 * Each tier applies while the current price is >= `from`.
 */
export const BID_INCREMENT_TIERS: ReadonlyArray<{ from: number; increment: number }> = [
  { from: 0, increment: 10 },
  { from: 1_000, increment: 50 },
  { from: 5_000, increment: 100 },
  { from: 10_000, increment: 250 },
  { from: 50_000, increment: 500 },
];

export function bidIncrement(price: number): number {
  let increment = BID_INCREMENT_TIERS[0]!.increment;
  for (const tier of BID_INCREMENT_TIERS) if (price >= tier.from) increment = tier.increment;
  return increment;
}

/** Lowest acceptable next bid. The first bid may equal the starting price. */
export function minimumBid(currentPrice: number, hasLeader: boolean): number {
  return hasLeader ? currentPrice + bidIncrement(currentPrice) : currentPrice;
}

/** True when there is no reserve, or a leading bid has reached it. The reserve value itself stays private. */
export function reserveMet(currentPrice: number, reservePrice: number | null | undefined, hasLeader = true): boolean {
  if (reservePrice == null) return true;
  return hasLeader && currentPrice >= reservePrice;
}

/** Anti-sniping: a public price change inside the window extends the end, up to the cap. */
export function shouldExtendAuction(now: Date, endTime: Date, extensionCount: number, maximumExtensions: number, windowSeconds: number): boolean {
  const remaining = endTime.getTime() - now.getTime();
  return extensionCount < maximumExtensions && remaining > 0 && remaining <= windowSeconds * 1_000;
}
