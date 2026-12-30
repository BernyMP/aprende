import type { LearningChain } from "@aprende/contracts";
import * as Schema from "effect/Schema";

import { NEW_REVIEW, type ReviewRow } from "./reviewSchedule.ts";

/** A proposition that was merged into another or deleted; every other one is live as it is. */
export interface LifecycleRow {
  readonly id: string;
  readonly createdAt: string;
  readonly deletedAt: string | null;
  readonly mergedInto: string | null;
}

export interface Lifecycle {
  /** The idea an id stands for now: itself, or the idea it was merged into, through any chain of merges. */
  readonly canonical: (id: string) => string;
  /** False for a deleted idea and for every idea merged into one. */
  readonly isLive: (id: string) => boolean;
  readonly isMergedAway: (id: string) => boolean;
  /** The id and every id merged into it, directly or through another merge. */
  readonly members: (id: string) => ReadonlyArray<string>;
  /** An idea is as old as the oldest idea merged into it, so a merge never pushes back a first review. */
  readonly createdAt: (id: string, own: string) => string;
}

export function makeLifecycle(rows: ReadonlyArray<LifecycleRow>): Lifecycle {
  const byId = new Map(rows.map((row) => [row.id, row]));
  const children = Map.groupBy(
    rows.filter((row) => row.mergedInto !== null),
    (row) => row.mergedInto!,
  );
  const canonical = (id: string) => {
    const seen: Array<string> = [];
    let current = id;
    while (true) {
      const next = byId.get(current)?.mergedInto ?? null;
      if (next === null) return current;
      seen.push(current);
      // A cycle has no survivor; every id in it resolves to the same one.
      const cycleStart = seen.indexOf(next);
      if (cycleStart !== -1) return seen.slice(cycleStart).toSorted()[0]!;
      current = next;
    }
  };
  const members = (id: string) => {
    const found = [id];
    for (let index = 0; index < found.length; index += 1)
      for (const child of children.get(found[index]!) ?? [])
        if (!found.includes(child.id)) found.push(child.id);
    return found;
  };
  return {
    canonical,
    isLive: (id) => (byId.get(canonical(id))?.deletedAt ?? null) === null,
    isMergedAway: (id) => (byId.get(id)?.mergedInto ?? null) !== null,
    members,
    createdAt: (id, own) => {
      let earliest = own;
      for (const member of members(id)) {
        const created = byId.get(member)?.createdAt;
        if (created !== undefined && created < earliest) earliest = created;
      }
      return earliest;
    },
  };
}

/**
 * Chains as they read now: each end resolved to the idea it stands for, a chain touching a deleted
 * idea hidden, one that concludes one of its own premises dropped, and repeats dropped by their
 * premises and conclusion, keeping the first.
 */
export function canonicalChains(
  chains: ReadonlyArray<LearningChain>,
  lifecycle: Lifecycle,
): ReadonlyArray<LearningChain> {
  const seen = new Set<string>();
  return chains.flatMap((chain) => {
    const ends = [...chain.premises, chain.conclusion];
    if (!ends.every(lifecycle.isLive)) return [];
    const conclusion = lifecycle.canonical(chain.conclusion);
    const premises = [...new Set(chain.premises.map(lifecycle.canonical))];
    if (premises.includes(conclusion)) return [];
    const key = JSON.stringify([premises.toSorted(), conclusion]);
    if (seen.has(key)) return [];
    seen.add(key);
    return [{ ...chain, premises, conclusion }];
  });
}

/** One idea's review, null when it has no row, and when it falls due as read now. */
export interface ReviewEntry {
  readonly row: ReviewRow | null;
  readonly dueAtMs: number;
}

const reviewed = (row: ReviewRow) => row.stability !== null && row.lastReviewedAt !== null;
const latest = (times: ReadonlyArray<string | null>) =>
  times.reduce<string | null>(
    (last, time) => (time !== null && (last === null || time > last) ? time : last),
    null,
  );

/**
 * The review of ideas merged into one. An idea never reviewed says nothing about memory, so those
 * reviewed decide it: never due later than the earliest of them, with that idea's last review and
 * snooze, the lowest stability, the highest difficulty and the most repetitions. Every lapse is
 * kept. When none was reviewed neither is the merged one, and null when none has a row.
 */
export function mergeReviews(entries: ReadonlyArray<ReviewEntry>): ReviewRow | null {
  if (entries.every((entry) => entry.row === null)) return null;
  const all = entries.map((entry) => ({ row: entry.row ?? NEW_REVIEW, dueAtMs: entry.dueAtMs }));
  const known = all.filter((entry) => reviewed(entry.row));
  const earliest = (known.length > 0 ? known : all).reduce((first, entry) =>
    entry.dueAtMs < first.dueAtMs ? entry : first,
  ).row;
  const rows = all.map((entry) => entry.row);
  const counters = {
    box: Math.max(...rows.map((row) => row.box)),
    reps: Math.max(...rows.map((row) => row.reps)),
    // One solution can reinforce both ideas. Like explicit repetitions, keep the
    // larger count. Keep the latest touch separately for the spacing check.
    implicitBoosts: Math.max(...rows.map((row) => row.implicitBoosts ?? 0)),
    lastImplicitAt: latest(rows.map((row) => row.lastImplicitAt ?? null)),
    lapses: rows.reduce((sum, row) => sum + row.lapses, 0),
    lastLapseAt: latest(rows.map((row) => row.lastLapseAt)),
    snoozedUntil: earliest.snoozedUntil,
  };
  // Its next review is graded as a first one; lapses stay, so a lapse is not repeated within hours.
  if (known.length === 0)
    return {
      ...counters,
      reps: 0,
      stability: null,
      difficulty: null,
      lastReviewedAt: null,
    };
  const difficulties = rows.flatMap((row) => (row.difficulty === null ? [] : [row.difficulty]));
  return {
    ...counters,
    stability: Math.min(...known.map((entry) => entry.row.stability!)),
    difficulty: difficulties.length === 0 ? null : Math.max(...difficulties),
    lastReviewedAt: earliest.lastReviewedAt,
  };
}

const StoredReviewRow = Schema.Struct({
  box: Schema.Number,
  stability: Schema.NullOr(Schema.Number),
  difficulty: Schema.NullOr(Schema.Number),
  reps: Schema.Number,
  lapses: Schema.Number,
  lastReviewedAt: Schema.NullOr(Schema.String),
  lastLapseAt: Schema.NullOr(Schema.String),
  snoozedUntil: Schema.NullOr(Schema.String),
  // Snapshots saved before indirect practice was tracked have neither field.
  implicitBoosts: Schema.optional(Schema.Int),
  lastImplicitAt: Schema.optional(Schema.NullOr(Schema.String)),
});

/**
 * Kept on a merged-away idea so the merge can be undone: when it happened (`order` among the
 * ideas merged in one go) and the survivor's review row just before it, null when it had none.
 */
export const MergeSnapshot = Schema.Struct({
  mergedAt: Schema.String,
  order: Schema.Int,
  survivorReviewBefore: Schema.NullOr(StoredReviewRow),
});
export type MergeSnapshot = typeof MergeSnapshot.Type;
const MergeSnapshotJson = Schema.fromJsonString(MergeSnapshot);
export const decodeMergeSnapshot = Schema.decodeUnknownSync(MergeSnapshotJson);
export const encodeMergeSnapshot = Schema.encodeSync(MergeSnapshotJson);

/** Whether merge `left` happened before merge `right`. */
export const mergedBefore = (left: MergeSnapshot, right: MergeSnapshot) =>
  left.mergedAt < right.mergedAt || (left.mergedAt === right.mergedAt && left.order < right.order);

/**
 * The survivor's review once one merge into it is undone, and the snapshots the merges after it
 * need from then on. A survivor reviewed since the undone merge keeps its review, which already
 * counts what it learned; otherwise its review is rebuilt from before the undone merge, merging
 * again each idea merged into it later, oldest first.
 */
export function unmergeReviews(input: {
  readonly current: ReviewRow | null;
  readonly undone: MergeSnapshot;
  /** Ideas merged into the same survivor after the undone one and still merged. */
  readonly later: ReadonlyArray<{
    readonly id: string;
    readonly snapshot: MergeSnapshot;
    readonly entry: ReviewEntry;
  }>;
  /** When the survivor would fall due with this review. */
  readonly survivorDueAtMs: (row: ReviewRow | null) => number;
}): {
  readonly survivor:
    | { readonly keep: true }
    | { readonly keep: false; readonly row: ReviewRow | null };
  readonly snapshots: ReadonlyArray<{ readonly id: string; readonly snapshot: MergeSnapshot }>;
} {
  const later = input.later.toSorted((left, right) =>
    mergedBefore(left.snapshot, right.snapshot) ? -1 : 1,
  );
  // A merge can hand the survivor the merged idea's last review date, which is never after that
  // merge. So the row held after each merge shows a review of the survivor only when it is dated
  // after the merge that made it.
  const merges = [input.undone, ...later.map((merge) => merge.snapshot)];
  const rowsAfter = [...later.map((merge) => merge.snapshot.survivorReviewBefore), input.current];
  const reviewedSince = rowsAfter.some((row, index) => {
    const lastReviewedAt = row?.lastReviewedAt ?? null;
    return lastReviewedAt !== null && lastReviewedAt > merges[index]!.mergedAt;
  });
  if (reviewedSince) return { survivor: { keep: true }, snapshots: [] };
  let running = input.undone.survivorReviewBefore;
  const snapshots: Array<{ readonly id: string; readonly snapshot: MergeSnapshot }> = [];
  for (const merge of later) {
    snapshots.push({
      id: merge.id,
      snapshot: { ...merge.snapshot, survivorReviewBefore: running },
    });
    running = mergeReviews([
      { row: running, dueAtMs: input.survivorDueAtMs(running) },
      merge.entry,
    ]);
  }
  return { survivor: { keep: false, row: running }, snapshots };
}
