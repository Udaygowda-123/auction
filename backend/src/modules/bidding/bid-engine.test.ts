import { describe, expect, it } from "vitest";
import { bidIncrement } from "../auctions/auction.rules";
import { applyBid, rankMaxima, recomputeState, type BidAction, type EngineState } from "./bid-engine";

const now = new Date("2026-06-01T12:00:00Z");
const config = { extensionWindowSeconds: 30, extensionSeconds: 30 };

function auction(overrides: Partial<EngineState> = {}): EngineState {
  return {
    status: "live",
    startTime: new Date(now.getTime() - 60_000),
    endTime: new Date(now.getTime() + 600_000),
    startingPrice: 1_000,
    currentPrice: 1_000,
    leaderId: null,
    reservePrice: null,
    extensionCount: 0,
    maximumExtensions: 3,
    version: 0,
    maxima: [],
    ...overrides,
  };
}

/** Apply a sequence of bids, threading state like the service does. */
function run(initial: EngineState, actions: BidAction[], at = now) {
  let state = initial;
  const results = [];
  for (const action of actions) {
    const result = applyBid(state, action, at, config);
    results.push(result);
    if (result.ok) {
      state = {
        ...state,
        currentPrice: result.currentPrice,
        leaderId: result.leaderId,
        endTime: result.endTime,
        extensionCount: result.extensionCount,
        version: state.version + 1,
        maxima: [...state.maxima.filter((m) => m.bidderId !== result.maximum.bidderId), result.maximum],
      };
    }
  }
  return { state, results };
}

describe("manual bids", () => {
  it("accepts the starting price as the first bid", () => {
    const { state, results } = run(auction(), [{ bidderId: "A", amount: 1_000, kind: "manual" }]);
    expect(results[0]).toMatchObject({ ok: true, currentPrice: 1_000, leaderId: "A" });
    expect(state.currentPrice).toBe(1_000);
  });

  it("rejects bids below the increment for the current price range", () => {
    const { results } = run(auction(), [
      { bidderId: "A", amount: 1_000, kind: "manual" },
      { bidderId: "B", amount: 1_040, kind: "manual" },
    ]);
    expect(results[1]).toMatchObject({ ok: false, code: "too_low", message: "Bid must be at least 1050" });
  });

  it("prevents bidding against yourself", () => {
    const { results } = run(auction(), [
      { bidderId: "A", amount: 1_000, kind: "manual" },
      { bidderId: "A", amount: 2_000, kind: "manual" },
    ]);
    expect(results[1]).toMatchObject({ ok: false, code: "already_leading" });
  });

  it("rejects bids when the auction is not live or has ended", () => {
    expect(applyBid(auction({ status: "scheduled" }), { bidderId: "A", amount: 1_000, kind: "manual" }, now, config).ok).toBe(false);
    expect(applyBid(auction({ endTime: now }), { bidderId: "A", amount: 1_000, kind: "manual" }, now, config).ok).toBe(false);
  });
});

describe("automatic maximum bidding", () => {
  it("one maximum bidder leads at the starting price and keeps the maximum private", () => {
    const { results } = run(auction(), [{ bidderId: "A", amount: 5_000, kind: "max" }]);
    expect(results[0]).toMatchObject({ ok: true, currentPrice: 1_000, leaderId: "A", leading: true });
    if (results[0]!.ok) expect(results[0]!.records).toEqual([{ bidderId: "A", amount: 1_000, bidType: "auto" }]);
  });

  it("two competing maximums: the higher wins one increment above the lower (5,000 vs 7,000)", () => {
    const { state, results } = run(auction(), [
      { bidderId: "A", amount: 5_000, kind: "max" },
      { bidderId: "B", amount: 7_000, kind: "max" },
    ]);
    expect(state.leaderId).toBe("B");
    expect(state.currentPrice).toBe(5_000 + bidIncrement(5_000));
    // Neither the loser's nor the winner's maximum appears in public records.
    const publicAmounts = results.flatMap((r) => (r.ok ? r.records.map((rec) => rec.amount) : []));
    expect(publicAmounts).not.toContain(5_000);
    expect(publicAmounts).not.toContain(7_000);
  });

  it("the existing leader defends automatically when a lower maximum arrives", () => {
    const { state, results } = run(auction(), [
      { bidderId: "A", amount: 7_000, kind: "max" },
      { bidderId: "B", amount: 5_000, kind: "max" },
    ]);
    expect(state).toMatchObject({ leaderId: "A", currentPrice: 5_100 });
    expect(results[1]).toMatchObject({ ok: true, leading: false });
    if (results[1]!.ok) expect(results[1]!.records).toEqual([{ bidderId: "A", amount: 5_100, bidType: "auto" }]);
  });

  it("equal maximums: the earlier maximum wins at that amount", () => {
    const { state } = run(auction(), [
      { bidderId: "A", amount: 5_000, kind: "max" },
      { bidderId: "B", amount: 5_000, kind: "max" },
    ]);
    expect(state).toMatchObject({ leaderId: "A", currentPrice: 5_000 });
  });

  it("a manual bid equal to an earlier maximum loses the tie", () => {
    const { state, results } = run(auction(), [
      { bidderId: "A", amount: 3_000, kind: "max" },
      { bidderId: "B", amount: 3_000, kind: "manual" },
    ]);
    expect(state).toMatchObject({ leaderId: "A", currentPrice: 3_000 });
    if (results[1]!.ok) expect(results[1]!.records).toEqual([
      { bidderId: "B", amount: 3_000, bidType: "manual" },
      { bidderId: "A", amount: 3_000, bidType: "auto" },
    ]);
  });

  it("a manual bid above the leader's maximum takes the lead at exactly that amount", () => {
    const { state } = run(auction(), [
      { bidderId: "A", amount: 2_000, kind: "max" },
      { bidderId: "B", amount: 4_000, kind: "manual" },
    ]);
    expect(state).toMatchObject({ leaderId: "B", currentPrice: 4_000 });
  });

  it("updating an existing maximum: the leader raises it without moving the price", () => {
    const { state, results } = run(auction(), [
      { bidderId: "A", amount: 2_000, kind: "max" },
      { bidderId: "B", amount: 1_500, kind: "manual" },
      { bidderId: "A", amount: 9_000, kind: "max" },
    ]);
    expect(state).toMatchObject({ leaderId: "A", currentPrice: 1_550 });
    expect(results[2]).toMatchObject({ ok: true });
    if (results[2]!.ok) expect(results[2]!.records).toEqual([]);
    expect(state.maxima.find((m) => m.bidderId === "A")?.amount).toBe(9_000);
  });

  it("rejects a leader's new maximum that is not higher than the current one", () => {
    const { results } = run(auction(), [
      { bidderId: "A", amount: 2_000, kind: "max" },
      { bidderId: "A", amount: 1_500, kind: "max" },
    ]);
    expect(results[1]).toMatchObject({ ok: false, code: "max_not_higher" });
  });

  it("rejects a maximum below the current next bid", () => {
    const { results } = run(auction(), [
      { bidderId: "A", amount: 2_000, kind: "manual" },
      { bidderId: "B", amount: 2_000, kind: "max" },
    ]);
    expect(results[1]).toMatchObject({ ok: false, code: "too_low", message: "Maximum bid must be at least 2050" });
  });

  it("multiple competing bidders resolve from the top two maximums", () => {
    const { state } = run(auction(), [
      { bidderId: "A", amount: 5_000, kind: "max" },
      { bidderId: "B", amount: 7_000, kind: "max" },
      { bidderId: "C", amount: 9_000, kind: "max" },
      { bidderId: "D", amount: 3_000, kind: "max" },
    ]);
    expect(state).toMatchObject({ leaderId: "C", currentPrice: 7_100 });
  });

  it("caps the price at the leader's maximum when the runner-up is within one increment", () => {
    const { state } = run(auction(), [
      { bidderId: "A", amount: 5_020, kind: "max" },
      { bidderId: "B", amount: 5_000, kind: "manual" },
    ]);
    expect(state).toMatchObject({ leaderId: "A", currentPrice: 5_020 });
  });
});

describe("reserve price", () => {
  it("does not reveal or reach the reserve with low bids (reserve not met)", () => {
    const { state } = run(auction({ reservePrice: 8_000 }), [
      { bidderId: "A", amount: 1_000, kind: "manual" },
      { bidderId: "B", amount: 2_000, kind: "manual" },
    ]);
    expect(state.currentPrice).toBe(2_000);
    expect(state.currentPrice).toBeLessThan(8_000);
  });

  it("jumps to the reserve when the leader's maximum covers it", () => {
    const { state } = run(auction({ reservePrice: 8_000 }), [
      { bidderId: "A", amount: 10_000, kind: "max" },
    ]);
    expect(state).toMatchObject({ leaderId: "A", currentPrice: 8_000 });
  });

  it("a leader raising their maximum above the reserve pulls the price to the reserve", () => {
    const { state, results } = run(auction({ reservePrice: 8_000 }), [
      { bidderId: "A", amount: 3_000, kind: "max" },
      { bidderId: "A", amount: 9_000, kind: "max" },
    ]);
    expect(state.currentPrice).toBe(8_000);
    if (results[1]!.ok) expect(results[1]!.records).toEqual([{ bidderId: "A", amount: 8_000, bidType: "auto" }]);
  });
});

describe("anti-sniping", () => {
  const ending = (secondsLeft: number, extensionCount = 0) =>
    auction({ endTime: new Date(now.getTime() + secondsLeft * 1_000), extensionCount });

  it("extends by 30 seconds when a bid lands in the last 30 seconds", () => {
    const result = applyBid(ending(10), { bidderId: "A", amount: 1_000, kind: "manual" }, now, config);
    expect(result).toMatchObject({ ok: true, extended: true, extensionCount: 1 });
    if (result.ok) expect(result.endTime.getTime()).toBe(now.getTime() + 40_000);
  });

  it("extends exactly at the 30 second boundary but not at 31", () => {
    expect(applyBid(ending(30), { bidderId: "A", amount: 1_000, kind: "manual" }, now, config)).toMatchObject({ extended: true });
    expect(applyBid(ending(31), { bidderId: "A", amount: 1_000, kind: "manual" }, now, config)).toMatchObject({ extended: false });
  });

  it("stops extending at the configured cap", () => {
    expect(applyBid(ending(5, 3), { bidderId: "A", amount: 1_000, kind: "manual" }, now, config)).toMatchObject({ ok: true, extended: false, extensionCount: 3 });
  });

  it("a second bid right after an extension does not extend again (window has moved)", () => {
    const { state, results } = run(ending(5), [
      { bidderId: "A", amount: 1_000, kind: "manual" },
      { bidderId: "B", amount: 1_010, kind: "manual" },
    ]);
    expect(results.map((r) => r.ok && r.extended)).toEqual([true, false]);
    expect(state.extensionCount).toBe(1);
  });

  it("does not extend when a leader silently raises a maximum (no public change)", () => {
    const { results } = run(ending(5), [{ bidderId: "A", amount: 1_000, kind: "manual" }]);
    const state2 = ending(5);
    const leaderState = { ...state2, leaderId: "A", maxima: [{ bidderId: "A", amount: 1_000, priority: 1 }], version: 1, extensionCount: 1 };
    expect(results[0]).toMatchObject({ ok: true });
    expect(applyBid(leaderState, { bidderId: "A", amount: 5_000, kind: "max" }, now, config)).toMatchObject({ ok: true, extended: false });
  });
});

describe("recompute after admin cancellation", () => {
  it("promotes the next maximum and respects firm bids", () => {
    const result = recomputeState({
      startingPrice: 1_000,
      reservePrice: null,
      maxima: [{ bidderId: "B", amount: 4_000, priority: 2 }, { bidderId: "C", amount: 2_000, priority: 3 }],
      highestFirmBid: new Map([["B", 3_000]]),
    });
    expect(result).toEqual({ leaderId: "B", currentPrice: 3_000 });
  });

  it("returns to the starting price when nobody remains", () => {
    expect(recomputeState({ startingPrice: 1_000, reservePrice: 5_000, maxima: [], highestFirmBid: new Map() })).toEqual({ leaderId: null, currentPrice: 1_000 });
  });
});

describe("randomised invariants", () => {
  // Small deterministic PRNG so failures are reproducible.
  function rng(seed: number) {
    return () => { seed = (seed * 1_664_525 + 1_013_904_223) % 2 ** 32; return seed / 2 ** 32; };
  }

  it("holds across 300 random bid sequences", () => {
    for (let trial = 0; trial < 300; trial += 1) {
      const random = rng(trial + 1);
      const reservePrice = random() < 0.5 ? 2_000 + Math.floor(random() * 8_000) : null;
      let state = auction({ reservePrice });
      for (let step = 0; step < 40; step += 1) {
        const bidderId = `U${Math.floor(random() * 5)}`;
        const kind = random() < 0.5 ? "manual" : "max";
        const base = state.leaderId ? state.currentPrice + bidIncrement(state.currentPrice) : state.startingPrice;
        const amount = base + Math.floor(random() * 3) * bidIncrement(base) * (kind === "max" ? 4 : 1) - (random() < 0.1 ? 1 : 0);
        const result = applyBid(state, { bidderId, amount, kind }, now, config);
        if (!result.ok) continue;
        // Price never decreases; the leader holds the highest maximum; price never exceeds it.
        expect(result.currentPrice).toBeGreaterThanOrEqual(state.currentPrice);
        const maxima = [...state.maxima.filter((m) => m.bidderId !== result.maximum.bidderId), result.maximum];
        const ranked = rankMaxima(maxima);
        expect(result.leaderId).toBe(ranked[0]!.bidderId);
        expect(result.currentPrice).toBeLessThanOrEqual(ranked[0]!.amount);
        // Public records are ordered, and the last one is the leader at the new price.
        for (let i = 1; i < result.records.length; i += 1) expect(result.records[i]!.amount).toBeGreaterThanOrEqual(result.records[i - 1]!.amount);
        const last = result.records.at(-1);
        if (last) expect(last).toMatchObject({ bidderId: result.leaderId, amount: result.currentPrice });
        // No public record ever exposes a non-leading bidder's private maximum from a max bid.
        if (kind === "max" && !result.leading) expect(result.records.some((r) => r.bidderId === bidderId)).toBe(false);
        state = { ...state, currentPrice: result.currentPrice, leaderId: result.leaderId, version: state.version + 1, maxima };
      }
    }
  });
});
