import type {
  LearnerReturnCadence,
  LearningProblemOutcome,
  LearningReview,
} from "@aprende/contracts";
import * as DateTime from "effect/DateTime";

// Leitner boxes: each box doubles the wait, starting from how often the learner comes back.
const BASE_DAYS: Record<LearnerReturnCadence, number> = {
  daily: 1,
  fewTimesAWeek: 2,
  weekly: 7,
  occasionally: 14,
};
const MAX_INTERVAL_DAYS = 180;
const DAY_MS = 24 * 60 * 60 * 1000;

const intervalDays = (box: number, cadence: LearnerReturnCadence | undefined) =>
  Math.min(BASE_DAYS[cadence ?? "daily"] * 2 ** box, MAX_INTERVAL_DAYS);

export interface ReviewRow {
  readonly box: number;
  readonly lastReviewedAt: string | null;
  readonly snoozedUntil: string | null;
}

/** A proposition with no row has never been reviewed: box 0, counted from when it was taught. */
export const NEW_REVIEW: ReviewRow = { box: 0, lastReviewedAt: null, snoozedUntil: null };

/**
 * Computed on read, so a new return cadence applies to every proposition at once. Reviews fall
 * due at the start of the learner's day, so the hour they last studied does not matter.
 */
export function reviewView(input: {
  readonly propositionId: string;
  readonly createdAt: string;
  readonly row: ReviewRow;
  readonly cadence: LearnerReturnCadence | undefined;
  readonly nowMs: number;
  readonly zone: DateTime.TimeZone;
}): LearningReview {
  const { row } = input;
  const from = Date.parse(row.lastReviewedAt ?? input.createdAt);
  const scheduled = from + intervalDays(row.box, input.cadence) * DAY_MS;
  const snoozed =
    row.snoozedUntil === null ? Number.NEGATIVE_INFINITY : Date.parse(row.snoozedUntil);
  const dueAt = DateTime.toEpochMillis(
    DateTime.startOf(
      DateTime.makeZonedUnsafe(Math.max(scheduled, snoozed), { timeZone: input.zone }),
      "day",
    ),
  );
  return {
    propositionId: input.propositionId,
    box: row.box,
    dueAt: DateTime.formatIso(DateTime.makeUnsafe(dueAt)),
    due: dueAt <= input.nowMs,
    lastReviewedAt: row.lastReviewedAt,
    snoozedUntil: row.snoozedUntil,
  };
}

/**
 * The next review state after a practice problem on this proposition, or null for no change.
 * Moving up needs a clean, due, non-retest solve, so early practice cannot skip boxes. A named
 * failed target drops to box 0; an unattributed miss drops only a problem's sole target.
 */
export function nextReview(input: {
  readonly row: ReviewRow;
  readonly due: boolean;
  readonly outcome: LearningProblemOutcome;
  readonly hintsUsed: number;
  readonly isRetest: boolean;
  readonly targetCount: number;
  /** Set when the verdict names failed targets: whether it named this one. */
  readonly failedTarget?: "failed" | "unlisted" | undefined;
  readonly now: string;
}): ReviewRow | null {
  const reviewed = (box: number): ReviewRow => ({
    box,
    lastReviewedAt: input.now,
    snoozedUntil: null,
  });
  if (input.failedTarget === "failed") return reviewed(0);
  if (input.outcome === "missed") {
    if (input.failedTarget === "unlisted") return null;
    return input.targetCount === 1 ? reviewed(0) : null;
  }
  const clean = input.outcome === "solved" && input.hintsUsed === 0;
  if (clean && input.isRetest) return null;
  if (!input.due) return null;
  return reviewed(clean ? input.row.box + 1 : input.row.box);
}
