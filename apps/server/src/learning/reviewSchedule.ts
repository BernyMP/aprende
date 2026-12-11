import type {
  LearnerReturnCadence,
  LearningProblemOutcome,
  LearningReview,
} from "@aprende/contracts";
import * as DateTime from "effect/DateTime";

import {
  type Grade,
  initialState,
  intervalDays,
  nextState,
  retrievability,
  stabilityForInterval,
} from "./fsrs.ts";

// How often the learner comes back sets how much they should still recall when an idea falls due,
// and the first wait. A learner who has not said keeps Leitner's default, daily.
const CADENCE: Record<
  LearnerReturnCadence,
  { readonly retention: number; readonly firstDays: number }
> = {
  daily: { retention: 0.9, firstDays: 1 },
  fewTimesAWeek: { retention: 0.88, firstDays: 2 },
  weekly: { retention: 0.85, firstDays: 5 },
  occasionally: { retention: 0.8, firstDays: 10 },
};
const cadenceOf = (cadence: LearnerReturnCadence | undefined) => CADENCE[cadence ?? "daily"];

// Leitner's first wait before FSRS; each box doubled it.
const LEITNER_BASE_DAYS: Record<LearnerReturnCadence, number> = {
  daily: 1,
  fewTimesAWeek: 2,
  weekly: 7,
  occasionally: 14,
};
const MAX_INTERVAL_DAYS = 180;
const DAY_MS = 24 * 60 * 60 * 1000;
const SPACED_MS = 12 * 60 * 60 * 1000;

/** From this many days before a notebook's exam through the exam day, its reviews hold more. */
export const EXAM_WINDOW_DAYS = 21;
const EXAM_RETENTION = 0.95;

/**
 * How much the learner should still recall when an idea falls due: the cadence's, or the exam's
 * while `examSoon`, for an idea in a notebook whose exam window is open.
 */
export const desiredRetention = (cadence: LearnerReturnCadence | undefined, examSoon: boolean) =>
  examSoon ? Math.max(EXAM_RETENTION, cadenceOf(cadence).retention) : cadenceOf(cadence).retention;

/**
 * `stability` is null until the first review. `difficulty` is null until the first graded one
 * (Again or Good), and `reps` counts those. `box` is Leitner's, still written for older builds.
 */
export interface ReviewRow {
  readonly box: number;
  readonly stability: number | null;
  readonly difficulty: number | null;
  readonly reps: number;
  readonly lapses: number;
  readonly lastReviewedAt: string | null;
  readonly lastLapseAt: string | null;
  readonly snoozedUntil: string | null;
  readonly implicitBoosts?: number | undefined;
  readonly lastImplicitAt?: string | null | undefined;
}

/** A proposition with no row has never been reviewed. */
export const NEW_REVIEW: ReviewRow = {
  box: 0,
  stability: null,
  difficulty: null,
  reps: 0,
  lapses: 0,
  lastReviewedAt: null,
  lastLapseAt: null,
  snoozedUntil: null,
  implicitBoosts: 0,
  lastImplicitAt: null,
};

/**
 * The FSRS state for a row last reviewed under Leitner, with the stability whose interval is the
 * box's wait, so its due date stays where it was. Null when the row needs none, including one
 * never reviewed (snoozed or not), which stays without state.
 */
export function migrateLeitner(
  row: ReviewRow,
  cadence: LearnerReturnCadence | undefined,
): ReviewRow | null {
  if (row.stability !== null || row.lastReviewedAt === null) return null;
  const days = Math.min(LEITNER_BASE_DAYS[cadence ?? "daily"] * 2 ** row.box, MAX_INTERVAL_DAYS);
  // Box 0 lapsed or never moved up: its next graded review restarts difficulty and reps, keeping this stability if larger.
  return {
    ...row,
    stability: stabilityForInterval(days, cadenceOf(cadence).retention),
    difficulty: row.box === 0 ? null : initialState("good").difficulty,
    reps: row.box,
  };
}

/**
 * When the wait started, the stability it decays with, and its length in days. Stability never
 * depends on the retention asked for; the wait does, so an exam window shortens every wait,
 * the cadence's first one too (but never below a day), and its end lengthens them again.
 */
function scheduleOf(
  row: ReviewRow,
  createdAt: string,
  cadence: LearnerReturnCadence | undefined,
  examSoon: boolean,
) {
  const { retention: cadenceRetention, firstDays } = cadenceOf(cadence);
  const retention = desiredRetention(cadence, examSoon);
  const firstStability = stabilityForInterval(firstDays, cadenceRetention);
  const first =
    retention === cadenceRetention
      ? firstDays
      : Math.max(1, intervalDays(firstStability, retention));
  if (row.stability === null || row.lastReviewedAt === null)
    return { from: Date.parse(createdAt), stability: firstStability, days: first };
  // Only before a lapse, so a missed first review comes back on its FSRS interval and a later
  // Good can only push it out.
  const floor = row.lapses === 0 && row.reps <= 1 ? first : 1;
  return {
    from: Date.parse(row.lastReviewedAt),
    stability: row.stability,
    days: Math.min(Math.max(intervalDays(row.stability, retention), floor), MAX_INTERVAL_DAYS),
  };
}

/**
 * Computed on read, so a new return cadence or exam window applies to every proposition at once. Reviews fall
 * due at the start of the learner's day, so the hour they last studied does not matter. A row
 * reviewed under Leitner must go through `migrateLeitner` first, here and in `nextReview`.
 */
export function reviewView(input: {
  readonly propositionId: string;
  readonly createdAt: string;
  readonly row: ReviewRow;
  readonly cadence: LearnerReturnCadence | undefined;
  /** It is in a notebook whose exam window is open. */
  readonly examSoon?: boolean | undefined;
  /** Live upstream premises whose memory is due or fading. */
  readonly fragilePremiseIds?: ReadonlyArray<string> | undefined;
  readonly nowMs: number;
  readonly zone: DateTime.TimeZone;
}): LearningReview {
  const { row } = input;
  const { from, stability, days } = scheduleOf(
    row,
    input.createdAt,
    input.cadence,
    input.examSoon === true,
  );
  const snoozed =
    row.snoozedUntil === null ? Number.NEGATIVE_INFINITY : Date.parse(row.snoozedUntil);
  const dueAt = DateTime.toEpochMillis(
    DateTime.startOf(
      DateTime.makeZonedUnsafe(Math.max(from + Math.round(days * DAY_MS), snoozed), {
        timeZone: input.zone,
      }),
      "day",
    ),
  );
  const boosts = row.implicitBoosts ?? 0;
  const fragile = input.fragilePremiseIds ?? [];
  return {
    propositionId: input.propositionId,
    dueAt: DateTime.formatIso(DateTime.makeUnsafe(dueAt)),
    due: dueAt <= input.nowMs,
    retrievability: retrievability((input.nowMs - from) / DAY_MS, stability),
    lastReviewedAt: row.lastReviewedAt,
    snoozedUntil: row.snoozedUntil,
    ...(boosts > 0 ? { implicitBoosts: boosts } : {}),
    ...(row.lastImplicitAt ? { lastImplicitAt: row.lastImplicitAt } : {}),
    ...(fragile.length > 0 ? { fragilePremiseIds: [...fragile] } : {}),
  };
}

/**
 * The next review state after a practice problem on this proposition, or null for no change.
 * A named failed target, or the sole target of a miss, lapses (Again) at most once in 12 hours;
 * a clean solve that produced the answer is Good once 12 hours have passed since the last review;
 * a partial, hinted or picked solve holds a due review; a retest's clean solve changes nothing.
 */
export function nextReview(input: {
  readonly row: ReviewRow;
  readonly createdAt: string;
  readonly due: boolean;
  readonly outcome: LearningProblemOutcome;
  readonly hintsUsed: number;
  readonly isRetest: boolean;
  /** Picked from given options, like a match: recognising, not retrieving. */
  readonly recognition: boolean;
  readonly targetCount: number;
  /** Set when the verdict names failed targets: whether it named this one. */
  readonly failedTarget?: "failed" | "unlisted" | undefined;
  readonly cadence: LearnerReturnCadence | undefined;
  readonly now: string;
}): ReviewRow | null {
  const { row } = input;
  const nowMs = Date.parse(input.now);
  const reviewed = (changes: Partial<ReviewRow>): ReviewRow => ({
    ...row,
    ...changes,
    lastReviewedAt: input.now,
    snoozedUntil: null,
  });
  const graded = (grade: Grade) => {
    const first = initialState(grade);
    // A held or migrated wait already set is never shortened by a correct answer.
    const memory =
      row.reps === 0 || row.stability === null || row.difficulty === null
        ? grade === "good"
          ? { ...first, stability: Math.max(first.stability, row.stability ?? 0) }
          : first
        : nextState(
            { stability: row.stability, difficulty: row.difficulty },
            (nowMs - Date.parse(row.lastReviewedAt ?? input.createdAt)) / DAY_MS,
            grade,
          );
    return reviewed({ ...memory, reps: row.reps + 1 });
  };

  const lapsed =
    input.failedTarget === "failed" ||
    (input.outcome === "missed" && input.failedTarget === undefined && input.targetCount === 1);
  if (lapsed) {
    if (row.lastLapseAt !== null && nowMs - Date.parse(row.lastLapseAt) < SPACED_MS) return null;
    return { ...graded("again"), box: 0, lapses: row.lapses + 1, lastLapseAt: input.now };
  }
  if (input.outcome === "missed") return null;
  const clean = input.outcome === "solved" && input.hintsUsed === 0;
  if (clean && input.isRetest) return null;
  if (clean && !input.recognition) {
    const since = Date.parse(row.lastReviewedAt ?? input.createdAt);
    return nowMs - since < SPACED_MS ? null : { ...graded("good"), box: row.box + 1 };
  }
  if (!input.due) return null;
  const { retention, firstDays } = cadenceOf(input.cadence);
  return reviewed({ stability: row.stability ?? stabilityForInterval(firstDays, retention) });
}

/** How a proposition stands for review: the notebook's topic label and the session briefing. */
export type ReviewFreshness = "due" | "fading" | "untested" | "fresh";

/** The share of a wait after which a reviewed idea is fading. */
const FADING_FROM = 2 / 3;

/**
 * Due when its review is due; untested until its first review; fading in the last third of the
 * wait since its last review, or below its target recall while a snooze holds it; else fresh.
 * So an idea just answered is fresh, whatever the cadence or an exam window asks.
 */
export function reviewFreshness(input: {
  readonly row: ReviewRow;
  readonly view: LearningReview;
  readonly retention: number;
  readonly nowMs: number;
}): ReviewFreshness {
  const { row, view } = input;
  if (view.due) return "due";
  if (row.lastReviewedAt === null) return "untested";
  const from = Date.parse(row.lastReviewedAt);
  const elapsed = (input.nowMs - from) / (Date.parse(view.dueAt) - from);
  return elapsed >= FADING_FROM || view.retrievability < input.retention ? "fading" : "fresh";
}
