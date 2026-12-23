import { bidIncrement } from "../auctions/auction.rules";

/**
 * Explainable fraud scoring. Each signal is a simple, documented rule with a weight. A bidder is
 * only alerted when the combined score reaches the threshold, so one unusual behaviour on its own
 * (a bidding war, a shared office IP, a loyal customer) does not label anyone fraudulent.
 */

export const ALERT_THRESHOLD = 50;

export type FraudCategory = "shill_bidding" | "rapid_bidding" | "collusion" | "last_second_pattern";

export interface BidSignalInput {
  bidderId: string;
  amount: number;
  bidType: "manual" | "auto";
  createdAt: Date;
}

export interface AuctionInput {
  auctionId: string;
  sellerId: string;
  startTime: Date;
  endTime: Date;
  ended: boolean;
  winnerId: string | null;
  startingPrice: number;
  bids: BidSignalInput[];
}

export interface BidderInput {
  userId: string;
  sharesSignupIpWithSeller: boolean;
  /** Other bidders in this auction who registered from the same IP. */
  linkedParticipants: string[];
  /** Distinct auctions this bidder has bid in recently (including this one). */
  auctionsTotal: number;
  auctionsWithSeller: number;
  endedAuctionsWithSeller: number;
  winsWithSeller: number;
}

export interface Signal {
  code: string;
  weight: number;
  category: FraudCategory;
  detail: string;
  evidence: Record<string, number | string | boolean>;
}

export interface FraudFinding {
  userId: string;
  category: FraudCategory;
  riskScore: number;
  signals: Signal[];
  explanation: string;
}

export const SIGNAL_WEIGHTS = {
  sellerLink: 45,
  sellerConcentration: 25,
  neverWinsForSeller: 15,
  pricePushing: 20,
  earlyExit: 10,
  rapidBidding: 40,
  extremeRapidBidding: 60,
  linkedBidders: 30,
  alternation: 20,
  lastSecond: 15,
} as const;

function peakBidsInWindow(times: number[], windowMs: number): number {
  let peak = 0;
  for (let right = 0, left = 0; right < times.length; right += 1) {
    while (times[right]! - times[left]! > windowMs) left += 1;
    peak = Math.max(peak, right - left + 1);
  }
  return peak;
}

/** Longest run of consecutive manual bids alternating strictly between the same two bidders. */
function longestAlternation(bids: BidSignalInput[], a: string, b: string): number {
  let best = 0;
  let run = 0;
  let last: string | null = null;
  for (const bid of bids) {
    if (bid.bidType !== "manual") continue;
    if (bid.bidderId !== a && bid.bidderId !== b) { run = 0; last = null; continue; }
    run = last !== null && last !== bid.bidderId ? run + 1 : 1;
    last = bid.bidderId;
    best = Math.max(best, run);
  }
  return best;
}

export function evaluateAuction(auction: AuctionInput, bidders: Map<string, BidderInput>): FraudFinding[] {
  const bids = [...auction.bids].sort((x, y) => x.createdAt.getTime() - y.createdAt.getTime());
  const duration = Math.max(1, auction.endTime.getTime() - auction.startTime.getTime());
  const findings: FraudFinding[] = [];

  for (const [userId, info] of bidders) {
    if (userId === auction.sellerId) continue;
    const own = bids.filter((bid) => bid.bidderId === userId);
    if (!own.length) continue;
    const manual = own.filter((bid) => bid.bidType === "manual");
    const signals: Signal[] = [];
    const isWinner = auction.winnerId === userId;

    if (info.sharesSignupIpWithSeller) signals.push({
      code: "seller_link", weight: SIGNAL_WEIGHTS.sellerLink, category: "shill_bidding",
      detail: "Registered from the same IP address as the seller of this auction.",
      evidence: { sharedSignupIpWithSeller: true },
    });

    const share = info.auctionsTotal ? info.auctionsWithSeller / info.auctionsTotal : 0;
    if (info.auctionsWithSeller >= 3 && share >= 0.7) signals.push({
      code: "seller_concentration", weight: SIGNAL_WEIGHTS.sellerConcentration, category: "shill_bidding",
      detail: `${info.auctionsWithSeller} of this bidder's ${info.auctionsTotal} recent auctions (${Math.round(share * 100)}%) belong to this seller.`,
      evidence: { auctionsWithSeller: info.auctionsWithSeller, auctionsTotal: info.auctionsTotal },
    });

    if (info.endedAuctionsWithSeller >= 3 && info.winsWithSeller === 0) signals.push({
      code: "never_wins_for_seller", weight: SIGNAL_WEIGHTS.neverWinsForSeller, category: "shill_bidding",
      detail: `Bid in ${info.endedAuctionsWithSeller} finished auctions from this seller and never won one.`,
      evidence: { endedAuctionsWithSeller: info.endedAuctionsWithSeller, wins: 0 },
    });

    // Price pushing: manual bids placed at exactly the minimum increment over the price at that moment.
    let minimumSteps = 0;
    for (const bid of manual) {
      const index = bids.indexOf(bid);
      const before = index > 0 ? bids[index - 1]!.amount : null;
      if (before !== null && bid.amount === before + bidIncrement(before)) minimumSteps += 1;
    }
    if (!isWinner && manual.length >= 3 && minimumSteps / manual.length >= 0.75) signals.push({
      code: "price_pushing", weight: SIGNAL_WEIGHTS.pricePushing, category: "shill_bidding",
      detail: `${minimumSteps} of ${manual.length} manual bids raised the price by exactly the minimum increment, and the bidder did not win.`,
      evidence: { minimumIncrementBids: minimumSteps, manualBids: manual.length },
    });

    const lastOwn = own.at(-1)!.createdAt.getTime();
    if (auction.ended && !isWinner && manual.length >= 3 && lastOwn < auction.startTime.getTime() + duration * 0.85) signals.push({
      code: "early_exit", weight: SIGNAL_WEIGHTS.earlyExit, category: "shill_bidding",
      detail: "Bid actively, then stopped before the final 15% of the auction without winning.",
      evidence: { lastBidAtPercent: Math.round(((lastOwn - auction.startTime.getTime()) / duration) * 100) },
    });

    const peak = peakBidsInWindow(manual.map((bid) => bid.createdAt.getTime()), 60_000);
    if (peak >= 10) signals.push({
      code: "rapid_bidding", weight: peak >= 15 ? SIGNAL_WEIGHTS.extremeRapidBidding : SIGNAL_WEIGHTS.rapidBidding, category: "rapid_bidding",
      detail: `${peak} manual bids within 60 seconds, far above normal human bidding frequency.`,
      evidence: { manualBidsIn60s: peak },
    });

    if (info.linkedParticipants.length) signals.push({
      code: "linked_bidders", weight: SIGNAL_WEIGHTS.linkedBidders, category: "collusion",
      detail: `Registered from the same IP as ${info.linkedParticipants.length} other bidder(s) in this auction.`,
      evidence: { linkedBidders: info.linkedParticipants.length },
    });

    let bestAlternation = 0;
    for (const other of bidders.keys()) {
      if (other === userId) continue;
      bestAlternation = Math.max(bestAlternation, longestAlternation(bids, userId, other));
    }
    if (bestAlternation >= 6) signals.push({
      code: "alternation", weight: SIGNAL_WEIGHTS.alternation, category: "collusion",
      detail: `${bestAlternation} consecutive manual bids alternated with the same other account.`,
      evidence: { alternatingBids: bestAlternation },
    });

    const lateBids = manual.filter((bid) => bid.createdAt.getTime() >= auction.endTime.getTime() - 10_000).length;
    if (lateBids >= 3) signals.push({
      code: "last_second", weight: SIGNAL_WEIGHTS.lastSecond, category: "last_second_pattern",
      detail: `${lateBids} manual bids in the final 10 seconds.`,
      evidence: { bidsInFinal10s: lateBids },
    });

    const score = Math.min(100, signals.reduce((sum, signal) => sum + signal.weight, 0));
    if (score < ALERT_THRESHOLD) continue;
    // Category = the category contributing the most weight.
    const byCategory = new Map<FraudCategory, number>();
    for (const signal of signals) byCategory.set(signal.category, (byCategory.get(signal.category) ?? 0) + signal.weight);
    const category = [...byCategory.entries()].sort((x, y) => y[1] - x[1])[0]![0];
    findings.push({
      userId, category, riskScore: score, signals,
      explanation: `Risk ${score}/100 (alert threshold ${ALERT_THRESHOLD}). ${signals.map((signal) => signal.detail).join(" ")}`,
    });
  }
  return findings;
}
