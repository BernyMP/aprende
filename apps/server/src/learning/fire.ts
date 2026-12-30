import type { LearnerReturnCadence } from "@aprende/contracts";

import { initialState, nextState, stabilityForInterval } from "./fsrs.ts";
import type { ReviewFreshness, ReviewRow } from "./reviewSchedule.ts";

/** Exponential decay for FIRe implicit credit by graph distance from a cleanly solved conclusion. */
const FIRE_DEPTH_WEIGHTS = [0.5, 0.25, 0.125] as const;

const DAY_MS = 24 * 60 * 60 * 1000;
const SPACED_MS = 12 * 60 * 60 * 1000;

const FIRST_CADENCE: Record<
  LearnerReturnCadence,
  { readonly retention: number; readonly firstDays: number }
> = {
  daily: { retention: 0.9, firstDays: 1 },
  fewTimesAWeek: { retention: 0.88, firstDays: 2 },
  weekly: { retention: 0.85, firstDays: 5 },
  occasionally: { retention: 0.8, firstDays: 10 },
};

export interface DerivationEdge {
  readonly premises: ReadonlyArray<string>;
  readonly conclusion: string;
}

export interface ImplicitCredit {
  readonly propositionId: string;
  readonly weight: number;
}

/**
 * Walks derivation chains downward from cleanly solved conclusions to find ancestor premises that
 * earn Fractional Implicit Repetition (FIRe) credit. Direct targets are excluded; multiple paths
 * keep the strongest credit (capped at depth 1 = 0.5). Cycle-safe.
 */
export function implicitCreditTargets(
  solvedIds: ReadonlyArray<string>,
  chains: ReadonlyArray<DerivationEdge>,
): ReadonlyArray<ImplicitCredit> {
  if (solvedIds.length === 0 || chains.length === 0) return [];
  const premisesByConclusion = new Map<string, Set<string>>();
  for (const chain of chains) {
    let set = premisesByConclusion.get(chain.conclusion);
    if (set === undefined) {
      set = new Set<string>();
      premisesByConclusion.set(chain.conclusion, set);
    }
    for (const premise of chain.premises) {
      if (premise !== chain.conclusion) set.add(premise);
    }
  }

  const direct = new Set(solvedIds);
  const best = new Map<string, number>();
  const queue: Array<{ readonly id: string; readonly depth: number }> = solvedIds.map((id) => ({
    id,
    depth: 0,
  }));

  while (queue.length > 0) {
    const current = queue.shift()!;
    if (current.depth >= FIRE_DEPTH_WEIGHTS.length) continue;
    const weight = FIRE_DEPTH_WEIGHTS[current.depth]!;
    const premises = premisesByConclusion.get(current.id);
    if (premises === undefined) continue;
    for (const premise of premises) {
      if (direct.has(premise)) continue;
      if ((best.get(premise) ?? 0) >= weight) continue;
      best.set(premise, weight);
      queue.push({ id: premise, depth: current.depth + 1 });
    }
  }

  return [...best.entries()]
    .map(([propositionId, weight]) => ({ propositionId, weight }))
    .toSorted(
      (left, right) =>
        right.weight - left.weight || left.propositionId.localeCompare(right.propositionId),
    );
}

/**
 * Applies a fractional FSRS "good" reinforcement to a prerequisite premise after a higher-level
 * conclusion built on it was solved cleanly. Never shortens stability, never cancels a recent
 * lapse, respects 12h spacing, and keeps explicit `reps` untouched.
 */
export function applyImplicitReview(input: {
  readonly row: ReviewRow;
  readonly createdAt: string;
  readonly weight: number;
  readonly cadence: LearnerReturnCadence | undefined;
  readonly now: string;
}): ReviewRow | null {
  const { row, weight } = input;
  if (!(weight > 0 && weight <= FIRE_DEPTH_WEIGHTS[0])) return null;
  const nowMs = Date.parse(input.now);
  if (row.lastLapseAt !== null && nowMs - Date.parse(row.lastLapseAt) < SPACED_MS) return null;
  const lastTouch = row.lastImplicitAt ?? row.lastReviewedAt ?? input.createdAt;
  const latestTouchMs = Math.max(
    Date.parse(lastTouch),
    row.lastReviewedAt === null ? Number.NEGATIVE_INFINITY : Date.parse(row.lastReviewedAt),
  );
  if (nowMs - latestTouchMs < SPACED_MS) return null;

  const { retention, firstDays } = FIRST_CADENCE[input.cadence ?? "daily"];
  const baseStability = row.stability ?? stabilityForInterval(firstDays, retention);
  const elapsedDays = Math.max(
    0,
    (nowMs - Date.parse(row.lastReviewedAt ?? input.createdAt)) / DAY_MS,
  );
  const fullGood =
    row.reps === 0 || row.stability === null || row.difficulty === null
      ? initialState("good")
      : nextState({ stability: row.stability, difficulty: row.difficulty }, elapsedDays, "good");
  const gain = Math.max(0, fullGood.stability - baseStability);
  const nextStability = baseStability + weight * gain;
  const nextDifficulty =
    row.difficulty === null
      ? null
      : row.difficulty + weight * (fullGood.difficulty - row.difficulty);

  return {
    ...row,
    stability: nextStability,
    difficulty: nextDifficulty,
    lastReviewedAt: input.now,
    snoozedUntil: null,
    implicitBoosts: (row.implicitBoosts ?? 0) + 1,
    lastImplicitAt: input.now,
  };
}

/**
 * For every conclusion in the derivation graph, lists all transitive live upstream premises whose
 * memory is currently due or fading. Cycle-safe.
 */
export function fragilePremisesByProposition(
  chains: ReadonlyArray<DerivationEdge>,
  freshnessById: ReadonlyMap<string, ReviewFreshness>,
): ReadonlyMap<string, ReadonlyArray<string>> {
  const premisesByConclusion = new Map<string, Set<string>>();
  for (const chain of chains) {
    let set = premisesByConclusion.get(chain.conclusion);
    if (set === undefined) {
      set = new Set<string>();
      premisesByConclusion.set(chain.conclusion, set);
    }
    for (const premise of chain.premises) {
      if (premise !== chain.conclusion) set.add(premise);
    }
  }

  const fragile = new Map<string, ReadonlyArray<string>>();
  for (const conclusion of premisesByConclusion.keys()) {
    const visited = new Set<string>([conclusion]);
    const queue = [...(premisesByConclusion.get(conclusion) ?? [])];
    const shaky: Array<string> = [];
    while (queue.length > 0) {
      const id = queue.shift()!;
      if (visited.has(id)) continue;
      visited.add(id);
      const status = freshnessById.get(id);
      if (status === "due" || status === "fading") shaky.push(id);
      const parents = premisesByConclusion.get(id);
      if (parents !== undefined) {
        for (const parent of parents) {
          if (!visited.has(parent)) queue.push(parent);
        }
      }
    }
    if (shaky.length > 0) fragile.set(conclusion, shaky.toSorted());
  }
  return fragile;
}

export interface FrontierTarget {
  readonly propositionId: string;
  /** Distinct due upstream premises within this node's FIRe cone (depth 1..3). */
  readonly covers: ReadonlyArray<string>;
}

/**
 * Compresses a set of due propositions down to its minimal FIRe frontier: the top-level due
 * capabilities whose downward FIRe cones (depth 1..3) implicitly refresh the rest.
 * Preserves the caller's priority order (`dueIds`, least retained first). Cycle-safe.
 */
export function compressDueFrontier(
  dueIds: ReadonlyArray<string>,
  chains: ReadonlyArray<DerivationEdge>,
): {
  readonly frontier: ReadonlyArray<FrontierTarget>;
  readonly coveredCount: number;
} {
  const uniqueDue = [...new Set(dueIds)];
  if (uniqueDue.length === 0) return { frontier: [], coveredCount: 0 };
  const dueSet = new Set(uniqueDue);
  const rank = new Map(uniqueDue.map((id, index) => [id, index]));

  // Each due node's FIRe cone intersected with `dueSet`.
  const coneOf = new Map<string, ReadonlyArray<string>>();
  const coveredBy = new Map<string, Set<string>>();
  for (const id of uniqueDue) {
    const covers = implicitCreditTargets([id], chains)
      .map((entry) => entry.propositionId)
      .filter((premiseId) => dueSet.has(premiseId));
    coneOf.set(id, covers);
    for (const premiseId of covers) {
      let set = coveredBy.get(premiseId);
      if (set === undefined) {
        set = new Set<string>();
        coveredBy.set(premiseId, set);
      }
      set.add(id);
    }
  }

  const chosen = new Set<string>();
  const covered = new Set<string>();
  const select = (id: string) => {
    chosen.add(id);
    covered.add(id);
    for (const premiseId of coneOf.get(id) ?? []) covered.add(premiseId);
  };

  // Pass 1: Every due node not covered by any other due node is an irreducible frontier root.
  for (const id of uniqueDue) {
    if ((coveredBy.get(id)?.size ?? 0) === 0) select(id);
  }

  // Pass 2: Handle mutual cycles where every node in a strongly connected component covers another.
  while (covered.size < uniqueDue.length) {
    let bestId: string | undefined;
    let bestGain = -1;
    for (const id of uniqueDue) {
      if (chosen.has(id)) continue;
      let gain = covered.has(id) ? 0 : 1;
      for (const premiseId of coneOf.get(id) ?? []) {
        if (!covered.has(premiseId)) gain++;
      }
      if (gain > bestGain) {
        bestGain = gain;
        bestId = id;
      }
    }
    if (bestId === undefined || bestGain <= 0) break;
    select(bestId);
  }

  const frontier: Array<FrontierTarget> = [...chosen]
    .toSorted((left, right) => (rank.get(left) ?? 0) - (rank.get(right) ?? 0))
    .map((propositionId) => ({
      propositionId,
      covers: (coneOf.get(propositionId) ?? []).filter((premiseId) => !chosen.has(premiseId)),
    }));
  const coveredSet = new Set<string>();
  for (const entry of frontier) {
    for (const premiseId of entry.covers) coveredSet.add(premiseId);
  }
  return { frontier, coveredCount: coveredSet.size };
}
