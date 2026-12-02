import { describe, expect, it } from "@effect/vitest";

import {
  type Grade,
  type MemoryState,
  initialState,
  intervalDays,
  nextState,
  retrievability,
  stabilityForInterval,
} from "./fsrs.ts";

// Produced by running py-fsrs v6.3.4 (cb8b14e) with no learning or relearning steps and no fuzz:
// each review's [days since the last, grade, stability, difficulty], then the whole-day intervals
// `Scheduler._next_interval` gave at desired retention 0.9 and 0.8.
const reference: ReadonlyArray<{
  readonly name: string;
  readonly reviews: ReadonlyArray<readonly [number, Grade, number, number]>;
  readonly intervals: { readonly 0.9: ReadonlyArray<number>; readonly 0.8: ReadonlyArray<number> };
}> = [
  {
    name: "good, good, good",
    reviews: [
      [0, "good", 2.3065, 2.11810397],
      [3, "good", 13.82690369, 2.11121424],
      [10, "good", 47.45203373, 2.10433139],
      [30, "good", 132.1682132, 2.09745543],
    ],
    intervals: { 0.9: [2, 14, 47, 132], 0.8: [8, 46, 157, 438] },
  },
  {
    name: "again first",
    reviews: [
      [0, "again", 0.212, 6.4133],
      [1, "good", 1.88678762, 6.40211507],
      [2, "good", 6.26916132, 6.39094132],
    ],
    intervals: { 0.9: [1, 2, 6], 0.8: [1, 6, 21] },
  },
  {
    name: "good, again, good",
    reviews: [
      [0, "good", 2.3065, 2.11810397],
      [5, "again", 0.68259825, 7.39450274],
      [1, "good", 2.51633179, 7.38233661],
      [4, "good", 8.26797383, 7.37018264],
    ],
    intervals: { 0.9: [2, 1, 3, 8], 0.8: [8, 2, 8, 27] },
  },
  {
    name: "a good long overdue",
    reviews: [
      [0, "good", 2.3065, 2.11810397],
      [60, "good", 45.34237118, 2.11121424],
    ],
    intervals: { 0.9: [2, 45], 0.8: [8, 150] },
  },
  {
    name: "two agains in a row",
    reviews: [
      [0, "good", 2.3065, 2.11810397],
      [2, "good", 10.96433234, 2.11121424],
      [7, "again", 1.46891949, 7.39223813],
      [2, "again", 0.4306757, 9.12807478],
      [3, "good", 1.88828724, 9.11417507],
    ],
    intervals: { 0.9: [2, 11, 1, 1, 2], 0.8: [8, 36, 5, 1, 6] },
  },
  {
    // Stability divided by e^(w17 * w18) is the smaller of the two after a lapse this late.
    name: "again, then again 400 days later",
    reviews: [
      [0, "again", 0.212, 6.4133],
      [400, "again", 0.20176634, 8.80630447],
    ],
    intervals: { 0.9: [1, 1], 0.8: [1, 1] },
  },
];

describe("FSRS-6 against py-fsrs", () => {
  it.each(reference)("$name", ({ reviews, intervals }) => {
    let state: MemoryState | null = null;
    const states: Array<MemoryState> = [];
    for (const [days, grade] of reviews) {
      state = state === null ? initialState(grade) : nextState(state, days, grade);
      states.push(state);
    }
    states.forEach((reached, index) => {
      const [, , stability, difficulty] = reviews[index]!;
      expect(reached.stability).toBeCloseTo(stability, 6);
      expect(reached.difficulty).toBeCloseTo(difficulty, 6);
    });
    for (const retention of [0.9, 0.8] as const)
      expect(
        states.map((reached) =>
          Math.max(1, Math.round(intervalDays(reached.stability, retention))),
        ),
      ).toEqual(intervals[retention]);
  });

  it("matches py-fsrs retrievability after a first good", () => {
    const { stability } = initialState("good");
    expect([0, 1, 2, 5, 10, 30].map((days) => retrievability(days, stability))).toEqual(
      [1, 0.9468474994, 0.909493256, 0.8388614268, 0.7743669168, 0.6675263339].map((r) =>
        expect.closeTo(r, 9),
      ),
    );
  });

  it("inverts the interval", () => {
    expect(intervalDays(stabilityForInterval(14, 0.85), 0.85)).toBeCloseTo(14, 9);
  });
});
