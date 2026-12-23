import { describe, expect, it } from "vitest";
import { suggestPrice } from "./comparables";

describe("comparable-based price suggestions", () => {
  it("matches similar sold items by keywords and explains the method", () => {
    const result = suggestPrice({ category: "Cameras", title: "Leica M6 rangefinder", attributes: ["35mm film"], condition: "excellent" });
    expect(result.comparables[0]!.id).toBe("c1");
    expect(result.method).toBe("keyword_matched_comparables");
    expect(result.explanation).toContain("not real market research");
    expect(result.suggestedStartingPrice).toBeGreaterThan(0);
    expect(result.suggestedReservePrice).toBeGreaterThanOrEqual(result.suggestedStartingPrice);
  });

  it("uses AI-selected comparables only when the ids are valid", () => {
    const valid = suggestPrice({ category: "Watches", title: "watch", attributes: [], condition: "good", aiSelectedIds: ["w1", "w5", "zzz"] });
    expect(valid.method).toBe("ai_selected_comparables");
    expect(valid.comparables.map((c) => c.id)).toEqual(["w1", "w5"]);
    const invalid = suggestPrice({ category: "Watches", title: "watch", attributes: [], condition: "good", aiSelectedIds: ["nope", "c1"] });
    expect(invalid.method).toBe("keyword_matched_comparables");
  });

  it("prices worse condition lower and keeps suggestions on a valid increment", () => {
    const good = suggestPrice({ category: "Watches", title: "Omega Seamaster", attributes: [], condition: "excellent" });
    const fair = suggestPrice({ category: "Watches", title: "Omega Seamaster", attributes: [], condition: "fair" });
    expect(fair.suggestedStartingPrice).toBeLessThan(good.suggestedStartingPrice);
    expect(good.suggestedStartingPrice % 50).toBe(0);
  });
});
