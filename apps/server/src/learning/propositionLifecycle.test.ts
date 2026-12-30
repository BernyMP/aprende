import { ThreadId, type LearningChain } from "@aprende/contracts";
import { describe, expect, it } from "@effect/vitest";
import * as DateTime from "effect/DateTime";

import {
  canonicalChains,
  decodeMergeSnapshot,
  encodeMergeSnapshot,
  makeLifecycle,
  mergeReviews,
  type MergeSnapshot,
  unmergeReviews,
} from "./propositionLifecycle.ts";
import { applyImplicitReview } from "./fire.ts";
import { NEW_REVIEW, type ReviewRow, reviewView } from "./reviewSchedule.ts";

const created = "2026-11-01T00:00:00.000Z";
const lifecycle = makeLifecycle([
  { id: "a", createdAt: "2026-10-01T00:00:00.000Z", deletedAt: null, mergedInto: "b" },
  { id: "b", createdAt: created, deletedAt: null, mergedInto: "c" },
  { id: "gone", createdAt: created, deletedAt: "2026-11-02T00:00:00.000Z", mergedInto: null },
  { id: "hidden", createdAt: created, deletedAt: null, mergedInto: "gone" },
  { id: "x", createdAt: created, deletedAt: null, mergedInto: "y" },
  { id: "y", createdAt: created, deletedAt: null, mergedInto: "x" },
]);

describe("makeLifecycle", () => {
  it("follows merges to the idea that survives, safely around a cycle", () => {
    expect(["a", "b", "c", "free", "x", "y"].map(lifecycle.canonical)).toEqual([
      "c",
      "c",
      "c",
      "free",
      "x",
      "x",
    ]);
    expect(lifecycle.members("c")).toEqual(["c", "b", "a"]);
    expect(lifecycle.createdAt("c", created)).toBe("2026-10-01T00:00:00.000Z");
    expect(lifecycle.createdAt("free", created)).toBe(created);
  });

  it("hides a deleted idea and every idea merged into it", () => {
    expect(["a", "c", "free", "gone", "hidden"].map(lifecycle.isLive)).toEqual([
      true,
      true,
      true,
      false,
      false,
    ]);
    expect(["a", "c", "gone"].map(lifecycle.isMergedAway)).toEqual([true, false, false]);
  });
});

describe("canonicalChains", () => {
  const chain = (
    id: string,
    premises: ReadonlyArray<string>,
    conclusion: string,
  ): LearningChain => ({
    id,
    premises,
    conclusion,
    sourceThreadId: ThreadId.make("thread"),
    createdAt: created,
  });

  it("reads each end as the idea it stands for, dropping loops, repeats and deleted ideas", () => {
    expect(
      canonicalChains(
        [
          chain("kept", ["a", "free"], "other"),
          chain("repeat", ["free", "c", "b"], "other"),
          chain("loop", ["a"], "c"),
          chain("deleted", ["free"], "hidden"),
        ],
        lifecycle,
      ),
    ).toEqual([chain("kept", ["c", "free"], "other")]);
  });
});

describe("mergeReviews", () => {
  const reviewedRow = (changes: Partial<ReviewRow>): ReviewRow => ({
    ...NEW_REVIEW,
    box: 1,
    stability: 4,
    difficulty: 5,
    reps: 1,
    lastReviewedAt: "2026-11-02T00:00:00.000Z",
    ...changes,
  });

  it("keeps the earliest-due idea's review with the weakest memory and every lapse", () => {
    expect(
      mergeReviews([
        {
          row: reviewedRow({ stability: 10, difficulty: 3, reps: 4, lapses: 1, box: 3 }),
          dueAtMs: 20,
        },
        {
          row: reviewedRow({
            stability: 6,
            difficulty: 7,
            reps: 2,
            lapses: 2,
            lastReviewedAt: "2026-11-03T00:00:00.000Z",
            lastLapseAt: "2026-11-03T00:00:00.000Z",
            snoozedUntil: "2026-11-04T00:00:00.000Z",
          }),
          dueAtMs: 10,
        },
        { row: null, dueAtMs: 30 },
      ]),
    ).toEqual({
      box: 3,
      implicitBoosts: 0,
      lastImplicitAt: null,
      stability: 6,
      difficulty: 7,
      reps: 4,
      lapses: 3,
      lastReviewedAt: "2026-11-03T00:00:00.000Z",
      lastLapseAt: "2026-11-03T00:00:00.000Z",
      snoozedUntil: "2026-11-04T00:00:00.000Z",
    });
  });

  it("keeps the most recent reinforcement without moving the next review back", () => {
    const last = "2026-11-07T00:00:00.000Z";
    const early = reviewedRow({ implicitBoosts: 3, lastImplicitAt: created });
    const recent = reviewedRow({ implicitBoosts: 2, lastImplicitAt: last, lastReviewedAt: last });
    const combined = mergeReviews([
      { row: recent, dueAtMs: 20 },
      { row: early, dueAtMs: 10 },
    ]);
    expect(combined).toEqual({ ...early, lastImplicitAt: last });
    const touch = { row: combined!, createdAt: created, weight: 0.1, cadence: "daily" as const };
    expect(applyImplicitReview({ ...touch, now: "2026-11-07T06:00:00.000Z" })).toBeNull();
    expect(applyImplicitReview({ ...touch, now: "2026-11-08T06:00:00.000Z" })?.implicitBoosts).toBe(
      4,
    );
  });

  it("lets the reviewed ideas decide, and stays unreviewed or without a row when none was", () => {
    const known = reviewedRow({ stability: 60, reps: 5 });
    expect(
      mergeReviews([
        { row: known, dueAtMs: 20 },
        { row: null, dueAtMs: 10 },
        { row: { ...NEW_REVIEW, lapses: 1, snoozedUntil: "2026-11-09T00:00:00.000Z" }, dueAtMs: 5 },
      ]),
    ).toEqual({ ...known, lapses: 1 });
    expect(
      mergeReviews([
        { row: { ...NEW_REVIEW, snoozedUntil: "2026-11-09T00:00:00.000Z" }, dueAtMs: 20 },
        { row: null, dueAtMs: 10 },
      ]),
    ).toEqual(NEW_REVIEW);
    expect(
      mergeReviews([
        { row: null, dueAtMs: 20 },
        { row: null, dueAtMs: 10 },
      ]),
    ).toBeNull();
  });

  it("never makes the merged idea due later than the earliest reviewed one, or the earliest when none was", () => {
    const utc = DateTime.zoneMakeOffset(0);
    const nowMs = Date.parse("2026-11-20T12:00:00.000Z");
    const rows: ReadonlyArray<ReviewRow | null> = [
      null,
      { ...NEW_REVIEW, snoozedUntil: "2026-11-25T00:00:00.000Z" },
      ...[0.5, 3, 30].flatMap((stability) =>
        ["2026-11-02T00:00:00.000Z", "2026-11-18T00:00:00.000Z"].flatMap((lastReviewedAt) =>
          [null, "2026-11-30T00:00:00.000Z"].map((snoozedUntil) =>
            reviewedRow({ stability, lastReviewedAt, snoozedUntil, reps: stability > 1 ? 3 : 1 }),
          ),
        ),
      ),
    ];
    const createdAts = ["2026-10-01T00:00:00.000Z", "2026-11-15T00:00:00.000Z"];
    const dueAt = (row: ReviewRow | null, createdAt: string, examSoon: boolean) =>
      Date.parse(
        reviewView({
          propositionId: "p",
          createdAt,
          row: row ?? NEW_REVIEW,
          cadence: "weekly",
          examSoon,
          nowMs,
          zone: utc,
        }).dueAt,
      );
    for (const left of rows)
      for (const right of rows)
        for (const [leftCreated, rightCreated] of [
          [createdAts[0]!, createdAts[1]!],
          [createdAts[1]!, createdAts[0]!],
        ])
          for (const examSoon of [false, true]) {
            const entries = [
              { row: left, dueAtMs: dueAt(left, leftCreated!, examSoon) },
              { row: right, dueAtMs: dueAt(right, rightCreated!, false) },
            ];
            const merged = mergeReviews(entries);
            // The survivor is as old as the oldest idea and held to any exam either is in.
            const mergedDue = dueAt(merged, createdAts[0]!, examSoon);
            const known = entries.filter((e) => (e.row?.stability ?? null) !== null);
            expect(mergedDue).toBeLessThanOrEqual(
              Math.min(...(known.length > 0 ? known : entries).map((e) => e.dueAtMs)),
            );
          }
  });
});

describe("unmergeReviews", () => {
  const before: ReviewRow = { ...NEW_REVIEW, stability: 9, reps: 2, lastReviewedAt: created };
  const snapshot = (mergedAt: string, order: number, row: ReviewRow | null): MergeSnapshot => ({
    mergedAt,
    order,
    survivorReviewBefore: row,
  });

  it("round trips reinforcement history and still loads older snapshots", () => {
    const row = { ...before, implicitBoosts: 3, lastImplicitAt: created };
    const saved = snapshot("2026-11-05T00:00:00.000Z", 0, row);
    expect(decodeMergeSnapshot(encodeMergeSnapshot(saved))).toEqual(saved);
    const legacy = JSON.stringify(saved, (key, value) =>
      key === "implicitBoosts" || key === "lastImplicitAt" ? undefined : value,
    );
    expect(decodeMergeSnapshot(legacy).survivorReviewBefore?.lastReviewedAt).toBe(created);
  });

  it("restores the review from before the merge, merging again any idea merged in later", () => {
    const undone = snapshot("2026-11-05T00:00:00.000Z", 0, before);
    const merged: ReviewRow = {
      ...before,
      stability: 2,
      lastReviewedAt: "2026-11-04T00:00:00.000Z",
    };
    const later: ReviewRow = { ...before, stability: 5, lapses: 1 };
    expect(
      unmergeReviews({ current: merged, undone, later: [], survivorDueAtMs: () => 0 }),
    ).toEqual({ survivor: { keep: false, row: before }, snapshots: [] });

    const result = unmergeReviews({
      current: merged,
      undone,
      later: [
        {
          id: "later",
          snapshot: snapshot("2026-11-05T00:00:00.000Z", 1, merged),
          entry: { row: later, dueAtMs: 0 },
        },
      ],
      survivorDueAtMs: () => 1,
    });
    expect(result.survivor).toEqual({ keep: false, row: { ...before, stability: 5, lapses: 1 } });
    expect(result.snapshots).toEqual([
      { id: "later", snapshot: snapshot("2026-11-05T00:00:00.000Z", 1, before) },
    ]);
  });

  it("keeps a review made after the merge, also when a later merge moved its date back", () => {
    const undone = snapshot("2026-11-05T00:00:00.000Z", 0, null);
    const reviewedAfter = { ...before, lastReviewedAt: "2026-11-06T00:00:00.000Z" };
    expect(
      unmergeReviews({ current: reviewedAfter, undone, later: [], survivorDueAtMs: () => 0 }),
    ).toEqual({ survivor: { keep: true }, snapshots: [] });
    expect(
      unmergeReviews({
        current: { ...before, lastReviewedAt: "2026-11-03T00:00:00.000Z" },
        undone,
        later: [
          {
            id: "later",
            snapshot: snapshot("2026-11-07T00:00:00.000Z", 0, reviewedAfter),
            entry: { row: before, dueAtMs: 0 },
          },
        ],
        survivorDueAtMs: () => 1,
      }),
    ).toEqual({ survivor: { keep: true }, snapshots: [] });
  });

  it("does not take a later-merged idea's review for one of the survivor", () => {
    // Never reviewed itself, the survivor took `first`'s review, then `second`'s newer date.
    const first: ReviewRow = { ...before, stability: 60, lapses: 2 };
    const second: ReviewRow = {
      ...before,
      stability: 3,
      lastReviewedAt: "2026-11-06T00:00:00.000Z",
    };
    const laterMerge = snapshot("2026-11-07T00:00:00.000Z", 0, first);
    expect(
      unmergeReviews({
        current: { ...second, lapses: 2 },
        undone: snapshot("2026-11-05T00:00:00.000Z", 0, null),
        later: [{ id: "second", snapshot: laterMerge, entry: { row: second, dueAtMs: 0 } }],
        survivorDueAtMs: () => 1,
      }),
    ).toEqual({
      survivor: { keep: false, row: second },
      snapshots: [{ id: "second", snapshot: { ...laterMerge, survivorReviewBefore: null } }],
    });
  });
});
