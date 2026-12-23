import { bidIncrement, minimumBid, shouldExtendAuction } from "../auctions/auction.rules";

/**
 * Pure bid engine. No I/O: given the auction state and one bid, it returns either a
 * rejection or the complete new state plus the public bid records to persist.
 * The service layer serialises calls per auction, so this function sees a consistent state.
 *
 * Model (eBay-style proxy bidding):
 *  - Every bidder has at most one private maximum. A manual bid of X also raises the
 *    bidder's maximum to at least X, and is a firm public bid at exactly X.
 *  - The leader is the highest maximum; ties go to the maximum set earlier (lower priority).
 *  - The public price is the lowest amount that beats the runner-up by one increment,
 *    never above the leader's maximum, and jumps to the reserve when the leader's maximum covers it.
 */

export interface MaximumEntry {
  bidderId: string;
  amount: number;
  /** Lower value = set earlier = wins ties. */
  priority: number;
}

export interface EngineState {
  status: "scheduled" | "live" | "ended" | "cancelled";
  startTime: Date;
  endTime: Date;
  startingPrice: number;
  currentPrice: number;
  leaderId: string | null;
  reservePrice: number | null;
  extensionCount: number;
  maximumExtensions: number;
  version: number;
  maxima: MaximumEntry[];
}

export interface BidAction {
  bidderId: string;
  amount: number;
  kind: "manual" | "max";
}

export interface EngineConfig {
  extensionWindowSeconds: number;
  extensionSeconds: number;
}

export interface PublicBidRecord {
  bidderId: string;
  amount: number;
  bidType: "manual" | "auto";
}

export type EngineResult =
  | { ok: false; status: number; code: string; message: string }
  | {
    ok: true;
    currentPrice: number;
    leaderId: string;
    endTime: Date;
    extended: boolean;
    extensionCount: number;
    maximum: MaximumEntry;
    records: PublicBidRecord[];
    /** True when the bidder is leading after this action. */
    leading: boolean;
  };

function reject(status: number, code: string, message: string): EngineResult {
  return { ok: false, status, code, message };
}

export function rankMaxima(maxima: MaximumEntry[]): MaximumEntry[] {
  return [...maxima].sort((a, b) => b.amount - a.amount || a.priority - b.priority);
}

/** Price the leader pays given the ranked maxima, before floors. */
function competitivePrice(winner: MaximumEntry, runnerUp: MaximumEntry | undefined): number | null {
  if (!runnerUp) return null;
  if (runnerUp.amount === winner.amount) return winner.amount;
  return Math.min(winner.amount, runnerUp.amount + bidIncrement(runnerUp.amount));
}

function applyReserveJump(price: number, winner: MaximumEntry, reservePrice: number | null): number {
  if (reservePrice != null && winner.amount >= reservePrice && price < reservePrice) return reservePrice;
  return price;
}

export function applyBid(state: EngineState, action: BidAction, now: Date, config: EngineConfig): EngineResult {
  if (!Number.isInteger(action.amount) || action.amount <= 0) return reject(422, "invalid_amount", "Bid amount must be a positive whole number");
  if (state.status !== "live" || now < state.startTime || now >= state.endTime) {
    return reject(409, "not_accepting", "This auction is not accepting bids");
  }

  const hasLeader = state.leaderId !== null;
  const isLeader = state.leaderId === action.bidderId;
  const nextMinimum = minimumBid(state.currentPrice, hasLeader);
  const existing = state.maxima.find((entry) => entry.bidderId === action.bidderId);

  let newMaximumAmount: number;
  let floor: number;
  if (action.kind === "manual") {
    if (isLeader) return reject(409, "already_leading", "You are already the highest bidder");
    if (action.amount < nextMinimum) return reject(422, "too_low", `Bid must be at least ${nextMinimum}`);
    newMaximumAmount = Math.max(existing?.amount ?? 0, action.amount);
    floor = action.amount;
  } else {
    if (isLeader) {
      const currentCap = Math.max(existing?.amount ?? 0, state.currentPrice);
      if (action.amount <= currentCap) return reject(422, "max_not_higher", "Your new maximum must be higher than your current maximum");
      floor = state.currentPrice;
    } else {
      if (action.amount < nextMinimum) return reject(422, "too_low", `Maximum bid must be at least ${nextMinimum}`);
      floor = nextMinimum;
    }
    newMaximumAmount = action.amount;
  }

  const raised = !existing || newMaximumAmount > existing.amount;
  const maximum: MaximumEntry = {
    bidderId: action.bidderId,
    amount: newMaximumAmount,
    priority: raised ? state.version + 1 : existing!.priority,
  };
  const maxima = [...state.maxima.filter((entry) => entry.bidderId !== action.bidderId), maximum];
  const [winner, runnerUp] = rankMaxima(maxima) as [MaximumEntry, MaximumEntry | undefined];

  let price = competitivePrice(winner, runnerUp) ?? (hasLeader ? state.currentPrice : state.startingPrice);
  if (hasLeader) price = Math.max(price, state.currentPrice);
  if (winner.bidderId === action.bidderId) price = Math.max(price, floor);
  price = applyReserveJump(price, winner, state.reservePrice);
  price = Math.min(price, winner.amount);

  const records: PublicBidRecord[] = [];
  const winnerIsBidder = winner.bidderId === action.bidderId;
  if (action.kind === "manual") {
    records.push({ bidderId: action.bidderId, amount: action.amount, bidType: "manual" });
    if (!winnerIsBidder) records.push({ bidderId: winner.bidderId, amount: price, bidType: "auto" });
  } else if (winnerIsBidder) {
    // The bidder now leads (or a leader's raised cap pulled the price up to the reserve).
    if (!isLeader || price > state.currentPrice) records.push({ bidderId: action.bidderId, amount: price, bidType: "auto" });
  } else {
    // The new maximum was beaten. Its amount stays private; only the leader's response is public.
    records.push({ bidderId: winner.bidderId, amount: price, bidType: "auto" });
  }

  const publicChange = records.length > 0;
  const extended = publicChange && shouldExtendAuction(now, state.endTime, state.extensionCount, state.maximumExtensions, config.extensionWindowSeconds);
  return {
    ok: true,
    currentPrice: price,
    leaderId: winner.bidderId,
    endTime: extended ? new Date(state.endTime.getTime() + config.extensionSeconds * 1_000) : state.endTime,
    extended,
    extensionCount: state.extensionCount + (extended ? 1 : 0),
    maximum,
    records,
    leading: winnerIsBidder,
  };
}

/**
 * Recompute price and leader from scratch, used after an admin cancels a bidder's bids.
 * `highestFirmBid` maps bidder -> highest remaining accepted bid, which the leader must still honour.
 */
export function recomputeState(input: {
  startingPrice: number;
  reservePrice: number | null;
  maxima: MaximumEntry[];
  highestFirmBid: Map<string, number>;
}): { currentPrice: number; leaderId: string | null } {
  const [winner, runnerUp] = rankMaxima(input.maxima);
  if (!winner) return { currentPrice: input.startingPrice, leaderId: null };
  let price = competitivePrice(winner, runnerUp) ?? input.startingPrice;
  price = Math.max(price, input.startingPrice, input.highestFirmBid.get(winner.bidderId) ?? 0);
  price = applyReserveJump(price, winner, input.reservePrice);
  return { currentPrice: Math.min(price, winner.amount), leaderId: winner.bidderId };
}
