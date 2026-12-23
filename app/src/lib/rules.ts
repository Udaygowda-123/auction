/** Mirror of the backend's increment tiers, used only for display and quick-bid buttons. The server re-validates every bid. */
export const INCREMENT_TIERS = [
  { from: 0, to: 999, increment: 10 },
  { from: 1_000, to: 4_999, increment: 50 },
  { from: 5_000, to: 9_999, increment: 100 },
  { from: 10_000, to: 49_999, increment: 250 },
  { from: 50_000, to: null, increment: 500 },
] as const;

export function bidIncrement(price: number): number {
  let increment: number = INCREMENT_TIERS[0].increment;
  for (const tier of INCREMENT_TIERS) if (price >= tier.from) increment = tier.increment;
  return increment;
}

export function quickBids(minimum: number): number[] {
  const first = minimum;
  const second = first + bidIncrement(first);
  const third = second + bidIncrement(second) * 2;
  return [first, second, third];
}
