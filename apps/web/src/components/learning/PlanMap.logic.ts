import type { LearningPlanNodeMastery } from "@aprende/contracts";

export interface PlanProgress {
  readonly steps: number;
  /** Verified, or answered in the learner's own words. A prediction or a miss is not checked. */
  readonly checked: number;
  readonly shaky: number;
}

export function planProgress(
  nodes: ReadonlyArray<{ readonly id: string }>,
  mastery: ReadonlyMap<string, LearningPlanNodeMastery>,
): PlanProgress {
  const states = nodes.map((node) => mastery.get(node.id) ?? "ahead");
  return {
    steps: nodes.length,
    checked: states.filter((state) => state === "verified" || state === "answered").length,
    shaky: states.filter((state) => state === "shaky").length,
  };
}

export function planProgressText(progress: PlanProgress): string {
  const checked = `${progress.checked} of ${progress.steps} ${progress.steps === 1 ? "step" : "steps"} checked`;
  if (progress.shaky === 0) return checked;
  return `${checked}, ${progress.shaky} ${progress.shaky === 1 ? "needs" : "need"} repair`;
}
