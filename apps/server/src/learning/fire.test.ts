import { describe, expect, it } from "vite-plus/test";

import {
  applyImplicitReview,
  compressDueFrontier,
  fragilePremisesByProposition,
  implicitCreditTargets,
} from "./fire.ts";
import { NEW_REVIEW, type ReviewFreshness, type ReviewRow } from "./reviewSchedule.ts";

describe("implicitCreditTargets", () => {
  it("decays credit by graph depth, takes the strongest path, excludes direct targets, and handles cycles", () => {
    const chains = [
      { premises: ["a"], conclusion: "b" },
      { premises: ["b"], conclusion: "c" },
      { premises: ["c"], conclusion: "d" },
      { premises: ["a", "d"], conclusion: "e" },
      // Cycle back from a -> e should never loop or override stronger weights.
      { premises: ["e"], conclusion: "a" },
    ];
    expect(implicitCreditTargets(["e"], chains)).toEqual([
      { propositionId: "a", weight: 0.5 },
      { propositionId: "d", weight: 0.5 },
      { propositionId: "c", weight: 0.25 },
      { propositionId: "b", weight: 0.125 },
    ]);
    // Direct target "d" gets no implicit credit when solved directly alongside "e".
    expect(implicitCreditTargets(["d", "e"], chains)).toEqual([
      { propositionId: "a", weight: 0.5 },
      { propositionId: "c", weight: 0.5 },
      { propositionId: "b", weight: 0.25 },
    ]);
  });
});

describe("applyImplicitReview", () => {
  const createdAt = "2026-12-01T00:00:00.000Z";
  const twoDaysLater = "2026-12-03T00:00:00.000Z";

  it("fractionally extends stability and increments implicitBoosts without changing explicit reps", () => {
    const row: ReviewRow = {
      ...NEW_REVIEW,
      stability: 3,
      difficulty: 5,
      reps: 2,
      lastReviewedAt: createdAt,
    };
    const boosted = applyImplicitReview({
      row,
      createdAt,
      weight: 0.5,
      cadence: "daily",
      now: twoDaysLater,
    });
    expect(boosted).not.toBeNull();
    expect(boosted!.stability).toBeGreaterThan(row.stability!);
    expect(boosted!.reps).toBe(2);
    expect(boosted!.implicitBoosts).toBe(1);
    expect(boosted!.lastImplicitAt).toBe(twoDaysLater);
    expect(boosted!.lastReviewedAt).toBe(twoDaysLater);
  });

  it("skips when touched within 12 hours or recently lapsed", () => {
    const soon = "2026-12-01T06:00:00.000Z";
    expect(
      applyImplicitReview({
        row: { ...NEW_REVIEW, lastReviewedAt: createdAt, stability: 2, difficulty: 5, reps: 1 },
        createdAt,
        weight: 0.5,
        cadence: "daily",
        now: soon,
      }),
    ).toBeNull();
    expect(
      applyImplicitReview({
        row: { ...NEW_REVIEW, lastLapseAt: soon, stability: 1, difficulty: 6, reps: 1, lapses: 1 },
        createdAt,
        weight: 0.5,
        cadence: "daily",
        now: "2026-12-01T12:00:00.000Z",
      }),
    ).toBeNull();
  });
});

describe("fragilePremisesByProposition", () => {
  it("propagates due and fading premises transitively to dependent conclusions", () => {
    const chains = [
      { premises: ["a", "b"], conclusion: "c" },
      { premises: ["c"], conclusion: "d" },
    ];
    const freshness = new Map<string, ReviewFreshness>([
      ["a", "due"],
      ["b", "fresh"],
      ["c", "fresh"],
      ["d", "fresh"],
    ]);
    const fragile = fragilePremisesByProposition(chains, freshness);
    expect(fragile.get("c")).toEqual(["a"]);
    expect(fragile.get("d")).toEqual(["a"]);
    expect(fragile.has("a")).toBe(false);
  });
});

describe("compressDueFrontier", () => {
  it("collapses a due chain to its top frontier root and counts covered due premises", () => {
    const chains = [
      { premises: ["a"], conclusion: "b" },
      { premises: ["b"], conclusion: "c" },
      { premises: ["d"], conclusion: "c" },
    ];
    const result = compressDueFrontier(["a", "b", "c", "d", "standalone"], chains);
    expect(result.frontier.map((entry) => entry.propositionId)).toEqual(["c", "standalone"]);
    expect(result.frontier[0]!.covers.toSorted()).toEqual(["a", "b", "d"]);
    expect(result.coveredCount).toBe(3);
  });

  it("handles mutual cycles deterministically without dropping coverage", () => {
    const chains = [
      { premises: ["x"], conclusion: "y" },
      { premises: ["y"], conclusion: "x" },
    ];
    const result = compressDueFrontier(["x", "y"], chains);
    expect(result.frontier).toHaveLength(1);
    expect(result.frontier[0]!.propositionId).toBe("x");
    expect(result.coveredCount).toBe(1);
  });
});
