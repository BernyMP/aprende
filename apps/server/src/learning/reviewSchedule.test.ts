import type { LearnerReturnCadence } from "@aprende/contracts";
import { describe, expect, it } from "@effect/vitest";
import * as DateTime from "effect/DateTime";

import { initialState, intervalDays, nextState } from "./fsrs.ts";
import {
  desiredRetention,
  migrateLeitner,
  NEW_REVIEW,
  nextReview,
  type ReviewRow,
  reviewFreshness,
  reviewView,
} from "./reviewSchedule.ts";

const now = "2026-11-06T12:00:00.000Z";
const DAY_MS = 24 * 60 * 60 * 1000;
const utc = DateTime.zoneMakeOffset(0);

const view = (input: {
  readonly createdAt: string;
  readonly row: ReviewRow;
  readonly cadence?: LearnerReturnCadence | undefined;
  readonly zone?: DateTime.TimeZone | undefined;
  readonly at?: string;
  readonly examSoon?: boolean;
}) =>
  reviewView({
    propositionId: "p-1",
    createdAt: input.createdAt,
    row: input.row,
    cadence: input.cadence,
    examSoon: input.examSoon,
    nowMs: Date.parse(input.at ?? now),
    zone: input.zone ?? utc,
  });

describe("reviewView", () => {
  it.each([
    {
      name: "a new proposition is due one first interval after it was taught",
      createdAt: "2026-11-05T12:00:00.000Z",
      cadence: undefined,
      dueAt: "2026-11-06T00:00:00.000Z",
      due: true,
    },
    {
      name: "it is due all day, even before the hour it was taught",
      createdAt: "2026-11-05T21:00:00.000Z",
      cadence: undefined,
      dueAt: "2026-11-06T00:00:00.000Z",
      due: true,
    },
    {
      name: "the day is the learner's own",
      createdAt: "2026-11-05T03:00:00.000Z",
      cadence: undefined,
      zone: DateTime.zoneMakeOffset(-8 * 60 * 60 * 1000),
      dueAt: "2026-11-05T08:00:00.000Z",
      due: true,
    },
    {
      name: "a few-times-a-week learner waits two days",
      createdAt: "2026-11-05T12:00:00.000Z",
      cadence: "fewTimesAWeek" as const,
      dueAt: "2026-11-07T00:00:00.000Z",
      due: false,
    },
    {
      name: "a weekly learner waits five days",
      createdAt: "2026-11-05T12:00:00.000Z",
      cadence: "weekly" as const,
      dueAt: "2026-11-10T00:00:00.000Z",
      due: false,
    },
    {
      name: "an occasional learner waits ten days",
      createdAt: "2026-11-05T12:00:00.000Z",
      cadence: "occasionally" as const,
      dueAt: "2026-11-15T00:00:00.000Z",
      due: false,
    },
  ])("$name", ({ createdAt, cadence, dueAt, due, ...rest }) => {
    const zone = "zone" in rest ? rest.zone : undefined;
    expect(view({ createdAt, row: NEW_REVIEW, cadence, zone })).toMatchObject({ dueAt, due });
  });

  it("a snooze pushes a due proposition out and leaves it never reviewed", () => {
    const snoozed = { ...NEW_REVIEW, snoozedUntil: "2026-11-13T12:00:00.000Z" };
    expect(migrateLeitner(snoozed, undefined)).toBeNull();
    expect(view({ createdAt: "2026-10-01T00:00:00.000Z", row: snoozed })).toMatchObject({
      dueAt: "2026-11-13T00:00:00.000Z",
      due: false,
      lastReviewedAt: null,
    });
  });

  it("waits for recall to fall to the cadence's retention, at least a day", () => {
    const reviewed = {
      ...NEW_REVIEW,
      ...nextState(initialState("good"), 3, "good"),
      reps: 2,
      lastReviewedAt: "2026-11-01T12:00:00.000Z",
    };
    const days = (cadence: LearnerReturnCadence) =>
      (Date.parse(view({ createdAt: now, row: reviewed, cadence }).dueAt) -
        Date.parse("2026-11-01T00:00:00.000Z")) /
      DAY_MS;
    // Stability 13.83 days: lower retention waits longer.
    expect([days("daily"), days("fewTimesAWeek"), days("weekly"), days("occasionally")]).toEqual([
      14, 18, 26, 46,
    ]);
    const lapsed = { ...reviewed, ...initialState("again") };
    expect(view({ createdAt: now, row: lapsed }).dueAt).toBe("2026-11-02T00:00:00.000Z");
  });

  it("the first graded review waits at least the first interval", () => {
    const first = { ...NEW_REVIEW, ...initialState("good"), reps: 1, lastReviewedAt: now };
    // Stability 2.31 days would come back in under 8 days at 80% recall.
    expect(intervalDays(first.stability, 0.8)).toBeLessThan(8);
    expect(view({ createdAt: now, row: first, cadence: "occasionally" }).dueAt).toBe(
      "2026-11-16T00:00:00.000Z",
    );
  });

  it("holds recall at 95% in an exam window, first wait included, never under a day", () => {
    const taught = "2026-11-01T12:00:00.000Z";
    const good = nextReview({
      row: NEW_REVIEW,
      createdAt: taught,
      due: true,
      outcome: "solved",
      hintsUsed: 0,
      isRetest: false,
      recognition: false,
      targetCount: 1,
      cadence: "weekly",
      now: "2026-11-02T12:00:00.000Z",
    })!;
    const dueAt = (row: ReviewRow, examSoon: boolean) =>
      view({ createdAt: taught, row, cadence: "weekly", examSoon }).dueAt;
    expect(dueAt(good, false)).toBe("2026-11-07T00:00:00.000Z");
    expect(dueAt(good, true)).toBe("2026-11-03T00:00:00.000Z");
    expect(dueAt(NEW_REVIEW, false)).toBe("2026-11-06T00:00:00.000Z");
    expect(dueAt(NEW_REVIEW, true)).toBe("2026-11-02T00:00:00.000Z");
    expect(view({ createdAt: taught, row: NEW_REVIEW, examSoon: true }).dueAt).toBe(
      "2026-11-02T00:00:00.000Z",
    );
  });

  it("estimates recall, lowest for the most faded", () => {
    const at = (days: number) =>
      view({
        createdAt: "2026-11-01T12:00:00.000Z",
        row: NEW_REVIEW,
        at: DateTime.formatIso(
          DateTime.makeUnsafe(Date.parse("2026-11-01T12:00:00.000Z") + days * DAY_MS),
        ),
      }).retrievability;
    expect(at(0)).toBe(1);
    expect(at(1)).toBeCloseTo(0.9, 9);
    expect(at(5)).toBeLessThan(at(2));
  });
});

describe("migrateLeitner", () => {
  const leitnerDays: Record<LearnerReturnCadence, number> = {
    daily: 1,
    fewTimesAWeek: 2,
    weekly: 7,
    occasionally: 14,
  };
  const lastReviewedAt = "2026-11-01T12:00:00.000Z";

  it.each(
    (["daily", "fewTimesAWeek", "weekly", "occasionally"] as const).flatMap((cadence) =>
      Array.from({ length: 13 }, (_, box) => ({ cadence, box })),
    ),
  )("keeps a $cadence box $box review's due date", ({ cadence, box }) => {
    const leitner = { ...NEW_REVIEW, box, lastReviewedAt };
    const migrated = migrateLeitner(leitner, cadence)!;
    const days = Math.min(leitnerDays[cadence] * 2 ** box, 180);
    const leitnerDueAt = DateTime.formatIso(
      DateTime.startOf(DateTime.makeUnsafe(Date.parse(lastReviewedAt) + days * DAY_MS), "day"),
    );
    expect(view({ createdAt: "2026-01-01T00:00:00.000Z", row: migrated, cadence }).dueAt).toBe(
      leitnerDueAt,
    );
    expect(migrated).toMatchObject({ box, reps: box, lastReviewedAt, lapses: 0 });
    expect(migrated.difficulty === null).toBe(box === 0);
  });

  it("leaves migrated rows and never-reviewed rows alone", () => {
    const migrated = migrateLeitner({ ...NEW_REVIEW, box: 2, lastReviewedAt }, undefined)!;
    expect(migrateLeitner(migrated, "weekly")).toBeNull();
    expect(migrateLeitner(NEW_REVIEW, undefined)).toBeNull();
  });
});

describe("nextReview", () => {
  const lastReviewedAt = "2026-11-01T12:00:00.000Z";
  const memory = nextState(initialState("good"), 2, "good");
  const row: ReviewRow = { ...NEW_REVIEW, box: 2, ...memory, reps: 2, lastReviewedAt };
  const createdAt = "2026-10-01T00:00:00.000Z";
  const base = {
    row,
    createdAt,
    due: true,
    hintsUsed: 0,
    isRetest: false,
    recognition: false,
    targetCount: 1,
    cadence: undefined,
    now,
  };
  const elapsed = (Date.parse(now) - Date.parse(lastReviewedAt)) / DAY_MS;
  const again = {
    ...row,
    ...nextState(memory, elapsed, "again"),
    box: 0,
    reps: 3,
    lapses: 1,
    lastReviewedAt: now,
    lastLapseAt: now,
  };
  const good = {
    ...row,
    ...nextState(memory, elapsed, "good"),
    box: 3,
    reps: 3,
    lastReviewedAt: now,
  };
  const hold = { ...row, lastReviewedAt: now };

  // One row of the Shared Review Outcome Table (issue #36) per group, top to bottom.
  it.each([
    // 1. A miss on the sole target, or a named failed target: Again, due or not, retest or not.
    { name: "a miss lapses", outcome: "missed", expected: again },
    { name: "a miss lapses before it is due", outcome: "missed", due: false, expected: again },
    { name: "a miss on a retest lapses", outcome: "missed", isRetest: true, expected: again },
    {
      name: "a named failed target lapses on a partial answer, due or not",
      outcome: "partial",
      due: false,
      targetCount: 3,
      failedTarget: "failed",
      expected: again,
    },
    {
      name: "a named failed target of a match lapses",
      outcome: "missed",
      targetCount: 3,
      recognition: true,
      failedTarget: "failed",
      expected: again,
    },
    {
      name: "a second lapse within 12 hours changes nothing",
      outcome: "missed",
      row: { ...row, lastLapseAt: "2026-11-06T00:30:00.000Z" },
      expected: null,
    },
    {
      name: "a lapse 12 hours after the last one counts",
      outcome: "missed",
      row: { ...row, lastLapseAt: "2026-11-06T00:00:00.000Z" },
      expected: { ...again, lastLapseAt: now },
    },
    // 2. An unlisted target on a miss that names failed targets.
    {
      name: "a miss that names other targets leaves this one alone",
      outcome: "missed",
      targetCount: 3,
      failedTarget: "unlisted",
      expected: null,
    },
    // 3. A miss on several targets that names none.
    {
      name: "an unattributed miss on several targets changes none of them",
      outcome: "missed",
      targetCount: 3,
      expected: null,
    },
    // 4. Partial, or solved with hints: Hold if due.
    { name: "a partial answer holds a due review", outcome: "partial", expected: hold },
    {
      name: "a solve with hints holds a due review",
      outcome: "solved",
      hintsUsed: 1,
      expected: hold,
    },
    {
      name: "a partial answer that names other targets holds this one when due",
      outcome: "partial",
      targetCount: 3,
      failedTarget: "unlisted",
      expected: hold,
    },
    {
      name: "a retest solved with hints holds a due review",
      outcome: "solved",
      hintsUsed: 1,
      isRetest: true,
      expected: hold,
    },
    {
      name: "a partial answer before it is due changes nothing",
      outcome: "partial",
      due: false,
      expected: null,
    },
    // 5. A clean solve picked from options: Hold if due, never Good.
    {
      name: "a solved match holds a due review",
      outcome: "solved",
      recognition: true,
      expected: hold,
    },
    {
      name: "a solved match before it is due changes nothing",
      outcome: "solved",
      recognition: true,
      due: false,
      expected: null,
    },
    // 6. A clean solve that produced the answer: Good once 12 hours have passed.
    { name: "a clean solve is Good", outcome: "solved", expected: good },
    {
      name: "a clean solve before it is due is Good too",
      outcome: "solved",
      due: false,
      expected: good,
    },
    {
      name: "a clean solve within 12 hours of the last review changes nothing",
      outcome: "solved",
      row: { ...row, lastReviewedAt: "2026-11-06T00:30:00.000Z" },
      expected: null,
    },
    // 7. A clean solve on a retest.
    {
      name: "a clean solve on a retest changes nothing, its snooze included",
      outcome: "solved",
      isRetest: true,
      row: { ...row, snoozedUntil: "2026-11-20T12:00:00.000Z" },
      expected: null,
    },
  ] as const)("$name", ({ name: _, expected, ...input }) => {
    const next = nextReview({ ...base, ...input });
    if (expected === null) return expect(next).toBeNull();
    expect(next).toEqual({
      ...expected,
      stability: expect.closeTo(expected.stability!, 9),
      difficulty: expect.closeTo(expected.difficulty!, 9),
    });
  });

  describe("a never-reviewed proposition", () => {
    const fresh = { ...base, row: NEW_REVIEW, createdAt: "2026-11-05T12:00:00.000Z" };

    it("starts from FSRS's first state for the grade", () => {
      expect(nextReview({ ...fresh, outcome: "solved" })).toEqual({
        ...NEW_REVIEW,
        ...initialState("good"),
        box: 1,
        reps: 1,
        lastReviewedAt: now,
      });
      expect(nextReview({ ...fresh, outcome: "missed" })).toEqual({
        ...NEW_REVIEW,
        ...initialState("again"),
        reps: 1,
        lapses: 1,
        lastReviewedAt: now,
        lastLapseAt: now,
      });
    });

    it("counts a clean solve only 12 hours after it was taught", () => {
      expect(
        nextReview({ ...fresh, createdAt: "2026-11-06T01:00:00.000Z", outcome: "solved" }),
      ).toBeNull();
    });

    it("holds by restarting its first interval, ungraded", () => {
      const held = nextReview({ ...fresh, outcome: "partial", cadence: "weekly" })!;
      expect(held).toMatchObject({ reps: 0, difficulty: null, lastReviewedAt: now });
      expect(view({ createdAt: fresh.createdAt, row: held, cadence: "weekly" }).dueAt).toBe(
        "2026-11-11T00:00:00.000Z",
      );
      // Its first graded review starts difficulty and reps fresh and keeps the held stability.
      expect(
        nextReview({
          ...fresh,
          row: held,
          outcome: "solved",
          now: "2026-11-11T12:00:00.000Z",
        }),
      ).toMatchObject({ stability: held.stability, reps: 1 });
    });
  });

  describe("a clean solve never brings a review sooner", () => {
    const taught = "2026-01-01T12:00:00.000Z";
    const at = (days: number) =>
      DateTime.formatIso(DateTime.makeUnsafe(Date.parse(taught) + days * DAY_MS));
    const cadences = ["daily", "fewTimesAWeek", "weekly", "occasionally"] as const;
    const step = (
      row: ReviewRow,
      cadence: LearnerReturnCadence,
      outcome: "solved" | "partial" | "missed",
      days: number,
    ) =>
      nextReview({
        ...base,
        row,
        createdAt: taught,
        outcome,
        cadence,
        now: at(days),
      }) ?? row;
    const dueOf = (row: ReviewRow, cadence: LearnerReturnCadence, examSoon = false) =>
      Date.parse(view({ createdAt: taught, row, cadence, examSoon }).dueAt);

    it("after a missed first review, under an occasional cadence", () => {
      const missed = step(NEW_REVIEW, "occasionally", "missed", 10);
      const solved = step(missed, "occasionally", "solved", 10.5);
      expect(dueOf(solved, "occasionally")).toBeGreaterThanOrEqual(dueOf(missed, "occasionally"));
    });

    it("after a Leitner box 0 migrated at a weekly cadence", () => {
      const migrated = migrateLeitner({ ...NEW_REVIEW, lastReviewedAt: at(3) }, "weekly")!;
      const solved = step(migrated, "weekly", "solved", 4);
      expect(solved.stability).toBeGreaterThanOrEqual(migrated.stability!);
      expect(dueOf(solved, "weekly")).toBeGreaterThanOrEqual(dueOf(migrated, "weekly"));
    });

    const startsOf = (cadence: LearnerReturnCadence): Record<string, ReviewRow> => ({
      "never reviewed": NEW_REVIEW,
      held: step(NEW_REVIEW, cadence, "partial", 15),
      "good first": step(NEW_REVIEW, cadence, "solved", 1),
      "missed first": step(NEW_REVIEW, cadence, "missed", 1),
      "missed then good": step(step(NEW_REVIEW, cadence, "missed", 1), cadence, "solved", 2),
      "good then missed": step(step(NEW_REVIEW, cadence, "solved", 1), cadence, "missed", 4),
      ...Object.fromEntries(
        [0, 1, 2, 3].map((box) => [
          `Leitner box ${box}`,
          migrateLeitner({ ...NEW_REVIEW, box, lastReviewedAt: at(1) }, cadence)!,
        ]),
      ),
    });

    // Both sides read under the retention in force when the learner answers, inside an exam
    // window or not: the window moves every due date, the answer never moves one sooner.
    it.each(
      cadences.flatMap((cadence) =>
        Object.entries(startsOf(cadence)).flatMap(([start, row]) =>
          [0.5, 1, 2, 4, 9, 30].flatMap((after) =>
            [false, true].map((examSoon) => ({ cadence, start, row, after, examSoon })),
          ),
        ),
      ),
    )(
      "$cadence, $start, solved $after days later, exam window open: $examSoon",
      ({ cadence, row, after, examSoon }) => {
        const last =
          row.lastReviewedAt === null
            ? 0
            : (Date.parse(row.lastReviewedAt) - Date.parse(taught)) / DAY_MS;
        const solved = step(row, cadence, "solved", last + after);
        expect(dueOf(solved, cadence, examSoon)).toBeGreaterThanOrEqual(
          dueOf(row, cadence, examSoon),
        );
      },
    );

    it.each(
      cadences.flatMap((cadence) =>
        Object.entries(startsOf(cadence)).map(([start, row]) => ({ cadence, start, row })),
      ),
    )(
      "$cadence, $start: an exam window brings it sooner, and its end never makes it due sooner",
      ({ cadence, row }) => {
        const inWindow = dueOf(row, cadence, true);
        const after = dueOf(row, cadence, false);
        expect(after).toBeGreaterThanOrEqual(inWindow);
        // Never on the day it was taught or last reviewed.
        const from = Date.parse(row.lastReviewedAt ?? taught);
        expect(
          inWindow - DateTime.toEpochMillis(DateTime.startOf(DateTime.makeUnsafe(from), "day")),
        ).toBeGreaterThanOrEqual(DAY_MS);
      },
    );
  });
});

describe("reviewFreshness", () => {
  const taught = "2026-11-01T12:00:00.000Z";
  const cadences = ["daily", "fewTimesAWeek", "weekly", "occasionally"] as const;
  const freshness = (
    row: ReviewRow,
    cadence: LearnerReturnCadence,
    examSoon: boolean,
    at: string,
  ) =>
    reviewFreshness({
      row,
      view: view({ createdAt: taught, row, cadence, examSoon, at }),
      retention: desiredRetention(cadence, examSoon),
      nowMs: Date.parse(at),
    });
  const solvedAt = (row: ReviewRow, cadence: LearnerReturnCadence, at: string) =>
    nextReview({
      row,
      createdAt: taught,
      due: true,
      outcome: "solved",
      hintsUsed: 0,
      isRetest: false,
      recognition: false,
      targetCount: 1,
      cadence,
      now: at,
    })!;
  const later = (from: string, days: number) =>
    DateTime.formatIso(DateTime.makeUnsafe(Date.parse(from) + days * DAY_MS));

  it.each(cadences.flatMap((cadence) => [false, true].map((examSoon) => ({ cadence, examSoon }))))(
    "$cadence, exam window open: $examSoon: fresh when just answered, fading in the last third of the wait, then due",
    ({ cadence, examSoon }) => {
      for (const start of [NEW_REVIEW, solvedAt(NEW_REVIEW, cadence, later(taught, 1))]) {
        const answered = later(taught, 3);
        const row = solvedAt(start, cadence, answered);
        expect(freshness(row, cadence, examSoon, answered)).toBe("fresh");
        const dueAt = view({ createdAt: taught, row, cadence, examSoon, at: answered }).dueAt;
        const wait = Date.parse(dueAt) - Date.parse(answered);
        const at = (fraction: number) => later(answered, (fraction * wait) / DAY_MS);
        expect(freshness(row, cadence, examSoon, at(0.6))).toBe("fresh");
        expect(freshness(row, cadence, examSoon, at(0.7))).toBe("fading");
        expect(freshness(row, cadence, examSoon, dueAt)).toBe("due");
      }
    },
  );

  it("is untested until a first review, and fading while a snooze holds it past its wait", () => {
    expect(freshness(NEW_REVIEW, "weekly", false, taught)).toBe("untested");
    const row = solvedAt(NEW_REVIEW, "weekly", later(taught, 1));
    const snoozed = { ...row, snoozedUntil: later(taught, 90) };
    expect(freshness(snoozed, "weekly", false, later(taught, 60))).toBe("fading");
  });
});
