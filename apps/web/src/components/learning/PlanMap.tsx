import type { LearningPlan, LearningPlanNodeMastery } from "@aprende/contracts";

import { cn } from "~/lib/utils";
import { planProgress, planProgressText } from "./PlanMap.logic";

/** Where the learner is on the path, in one line. */
export function PlanStatus(props: {
  readonly plan: Pick<LearningPlan, "nodes">;
  readonly currentNodeId: string | null;
  readonly mastery: ReadonlyMap<string, LearningPlanNodeMastery>;
}) {
  const progress = planProgress(props.plan.nodes, props.mastery);
  const current = props.plan.nodes.find((node) => node.id === props.currentNodeId);
  const untouched = progress.checked === 0 && progress.shaky === 0;
  return (
    <p className="text-pretty">
      {current === undefined ? (
        untouched ? (
          `${progress.steps} ${progress.steps === 1 ? "step" : "steps"} from your starting point to your goal.`
        ) : (
          `${planProgressText(progress)}.`
        )
      ) : (
        <>
          You are here: <span className="font-medium">{current.title}</span>
          <span className="text-muted-foreground">
            {" · "}
            {planProgressText(progress)}
          </span>
        </>
      )}
    </p>
  );
}

const STRIP_CLASS: Record<LearningPlanNodeMastery, string> = {
  verified: "bg-correct",
  answered: "bg-correct/60",
  shaky: "bg-wrong-pick",
  started: "bg-muted-foreground/40",
  ahead: "bg-border",
};

/** The path as one segmented bar, a segment per step. PlanStatus says the same in words. */
export function PlanStrip(props: {
  readonly plan: Pick<LearningPlan, "nodes">;
  readonly currentNodeId: string | null;
  readonly mastery: ReadonlyMap<string, LearningPlanNodeMastery>;
}) {
  return (
    <div aria-hidden className="flex gap-1">
      {props.plan.nodes.map((node) => {
        const mastery = props.mastery.get(node.id) ?? "ahead";
        const current = node.id === props.currentNodeId;
        return (
          <span
            key={node.id}
            className={cn(
              "h-1.5 min-w-2 flex-1 rounded-full transition-colors duration-300",
              current && (mastery === "ahead" || mastery === "started")
                ? "bg-info"
                : STRIP_CLASS[mastery],
            )}
          />
        );
      })}
    </div>
  );
}
