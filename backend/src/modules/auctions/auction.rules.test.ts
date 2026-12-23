import { describe, expect, it } from "vitest";
import { bidIncrement, minimumBid, reserveMet, shouldExtendAuction } from "./auction.rules";

describe("auction bid rules", () => {
  it.each([
    [0, 10], [999, 10], [1_000, 50], [4_999, 50],
    [5_000, 100], [9_999, 100], [10_000, 250], [49_999, 250], [50_000, 500], [1_000_000, 500],
  ])("uses the expected increment at price %i", (price, increment) => {
    expect(bidIncrement(price)).toBe(increment);
  });

  it("allows the starting price for the first bid and steps after that", () => {
    expect(minimumBid(1_000, false)).toBe(1_000);
    expect(minimumBid(1_000, true)).toBe(1_050);
  });

  it("reports reserve status as a boolean without the value", () => {
    expect(reserveMet(900, 1_000)).toBe(false);
    expect(reserveMet(1_000, 1_000)).toBe(true);
    expect(reserveMet(1_000, 1_000, false)).toBe(false);
    expect(reserveMet(900, null)).toBe(true);
  });

  it("extends at the 30 second boundary but stops after the cap or end time", () => {
    const now = new Date("2026-01-01T00:00:00Z");
    expect(shouldExtendAuction(now, new Date(now.getTime() + 30_000), 0, 10, 30)).toBe(true);
    expect(shouldExtendAuction(now, new Date(now.getTime() + 30_001), 0, 10, 30)).toBe(false);
    expect(shouldExtendAuction(now, now, 0, 10, 30)).toBe(false);
    expect(shouldExtendAuction(now, new Date(now.getTime() + 10_000), 10, 10, 30)).toBe(false);
  });
});
