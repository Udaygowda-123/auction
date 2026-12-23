import { describe, expect, it } from "vitest";
import { templateCommentary, validateCommentary, type CommentaryFacts } from "./commentary";

const bid: CommentaryFacts = { kind: "new_bid", title: "Leica M6", price: 4_200, leaderLabel: "Bidder 3FA2C1", reserveMet: false };

describe("auctioneer commentary validation", () => {
  it("accepts a line that only uses the verified price and bidder", () => {
    expect(validateCommentary("New high bid of $4,200 from Bidder 3FA2C1!", bid)).toEqual({ valid: true });
    expect(validateCommentary("We're at $4200, who will go higher?", bid)).toEqual({ valid: true });
  });

  it("accepts a shortened title that keeps its model number, but not other numbers", () => {
    const long = { ...bid, title: "Leica M6 Classic 35mm Film Camera" };
    expect(validateCommentary("Leica M6 now at $4,200!", long)).toEqual({ valid: true });
    expect(validateCommentary("Leica M6 now at $4,200, 7 bids so far!", long)).toMatchObject({ valid: false });
  });

  it("rejects a wrong or invented price", () => {
    expect(validateCommentary("New high bid: $4,250!", bid)).toMatchObject({ valid: false });
    expect(validateCommentary("We have $4,200, and a bid of $5,000 in the room!", bid)).toMatchObject({ valid: false });
  });

  it("rejects commentary that omits the price for a bid event", () => {
    expect(validateCommentary("What a bid! Who will go higher?", bid)).toMatchObject({ valid: false, reason: "missing verified price" });
  });

  it("rejects bidders that did not bid", () => {
    expect(validateCommentary("Bidder 999AAA takes the lead at $4,200!", bid)).toMatchObject({ valid: false });
    expect(validateCommentary("Paddle 12 takes the lead at $4,200!", bid)).toMatchObject({ valid: false });
  });

  it("rejects events that did not happen", () => {
    expect(validateCommentary("Sold at $4,200!", bid)).toMatchObject({ valid: false });
    expect(validateCommentary("Going once at $4,200!", bid)).toMatchObject({ valid: false });
    expect(validateCommentary("$4,200 and the reserve is met!", bid)).toMatchObject({ valid: false });
    expect(validateCommentary("$4,200, and the clock has been extended!", bid)).toMatchObject({ valid: false });
  });

  it("allows the reserve claim only on a reserve-met event", () => {
    expect(validateCommentary("$4,200 and the reserve is met!", { ...bid, kind: "reserve_met", reserveMet: true })).toEqual({ valid: true });
  });

  it("every deterministic template passes its own validator", () => {
    const kinds = ["opened", "new_bid", "heating_up", "reserve_met", "extended", "going_once", "going_twice", "sold", "unsold", "cancelled"] as const;
    for (const kind of kinds) {
      const facts: CommentaryFacts = { ...bid, kind, secondsAdded: 30, reserveMet: kind === "sold" || kind === "reserve_met" };
      expect(validateCommentary(templateCommentary(facts), facts), kind).toEqual({ valid: true });
    }
  });
});
