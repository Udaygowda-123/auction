import { describe, expect, it } from "vitest";
import { evaluateAuction, type AuctionInput, type BidderInput, type BidSignalInput } from "./fraud-rules";

const start = new Date("2026-06-01T10:00:00Z");
const at = (s: number) => new Date(start.getTime() + s * 1_000);
const end = at(300);

function auction(bids: BidSignalInput[], winnerId: string | null = null): AuctionInput {
  return { auctionId: "A1", sellerId: "seller", startTime: start, endTime: end, ended: true, winnerId, startingPrice: 1_000, bids };
}
function bidder(userId: string, overrides: Partial<BidderInput> = {}): BidderInput {
  return { userId, sharesSignupIpWithSeller: false, linkedParticipants: [], auctionsTotal: 1, auctionsWithSeller: 1, endedAuctionsWithSeller: 1, winsWithSeller: 0, ...overrides };
}
const manual = (bidderId: string, amount: number, s: number): BidSignalInput => ({ bidderId, amount, bidType: "manual", createdAt: at(s) });

describe("fraud rules", () => {
  it("does not flag an ordinary two-person bidding war", () => {
    const bids = [manual("a", 1_000, 10), manual("b", 1_100, 40), manual("a", 1_250, 90), manual("b", 1_400, 150), manual("a", 1_600, 280)];
    expect(evaluateAuction(auction(bids, "a"), new Map([["a", bidder("a")], ["b", bidder("b")]]))).toEqual([]);
  });

  it("does not flag a single weak signal such as a shared household IP", () => {
    const bids = [manual("a", 1_000, 10), manual("b", 1_050, 60)];
    const map = new Map([["a", bidder("a", { linkedParticipants: ["b"] })], ["b", bidder("b", { linkedParticipants: ["a"] })]]);
    expect(evaluateAuction(auction(bids, "b"), map)).toEqual([]);
  });

  it("flags a seller-linked bidder who pushes the price by minimum increments and never wins", () => {
    const bids = [manual("real", 1_000, 5), manual("shill", 1_050, 20), manual("real", 1_200, 50), manual("shill", 1_250, 70), manual("real", 1_400, 100), manual("shill", 1_450, 120), manual("real", 1_600, 250)];
    const findings = evaluateAuction(auction(bids, "real"), new Map([
      ["real", bidder("real")],
      ["shill", bidder("shill", { sharesSignupIpWithSeller: true, auctionsTotal: 5, auctionsWithSeller: 5, endedAuctionsWithSeller: 4 })],
    ]));
    expect(findings).toHaveLength(1);
    expect(findings[0]).toMatchObject({ userId: "shill", category: "shill_bidding" });
    expect(findings[0]!.signals.map((s) => s.code)).toEqual(expect.arrayContaining(["seller_link", "seller_concentration", "never_wins_for_seller", "price_pushing"]));
    expect(findings[0]!.explanation).toContain("same IP address as the seller");
  });

  it("flags extreme bid frequency", () => {
    const bids = Array.from({ length: 16 }, (_, i) => manual("bot", 1_000 + i * 50, 100 + i * 3));
    const findings = evaluateAuction(auction(bids, null), new Map([["bot", bidder("bot")]]));
    expect(findings[0]).toMatchObject({ userId: "bot", category: "rapid_bidding" });
  });

  it("flags a linked pair alternating bids", () => {
    const bids = ["p", "q", "p", "q", "p", "q", "p"].map((who, i) => manual(who, 1_000 + i * 50, 30 + i * 10));
    const map = new Map([["p", bidder("p", { linkedParticipants: ["q"] })], ["q", bidder("q", { linkedParticipants: ["p"] })]]);
    const findings = evaluateAuction(auction(bids, "p"), map);
    expect(findings.map((f) => f.userId).sort()).toEqual(["p", "q"]);
    expect(findings.every((f) => f.category === "collusion")).toBe(true);
  });
});
