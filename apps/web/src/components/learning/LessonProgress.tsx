import { planNodeMastery, type ScopedThreadRef } from "@aprende/contracts";

import { Button } from "../ui/button";
import { mapSteps } from "./lessonMap.logic";
import { StepTile } from "./StepTile";
import { useLearningThread } from "./useLearningThread";

/** The lesson's place on its path, one tile per step, and the honest way out of it. */
export function LessonProgress(props: {
  readonly threadRef: ScopedThreadRef;
  readonly onWrapUp: (() => void) | undefined;
}) {
  const state = useLearningThread(props.threadRef);
  if (state === null) return null;
  const steps =
    state.plan === null
      ? []
      : mapSteps(state.plan, planNodeMastery(state.questions, state.problems), state.currentNodeId);
  const started = state.questions.length > 0 || state.problems.length > 0;
  if (steps.length === 0 && !started) return null;
  const here = steps.findIndex((step) => step.current);
  return (
    <div
      data-lesson-progress
      className="flex shrink-0 items-center gap-3 text-muted-foreground text-xs"
    >
      {steps.length > 0 ? (
        <>
          <span aria-hidden className="hidden items-center gap-1 md:flex">
            {steps.map((step) => (
              <StepTile
                key={step.id}
                level={step.current ? "now" : step.state}
                className="size-3.5"
              />
            ))}
          </span>
          <span className="font-medium tabular-nums whitespace-nowrap">
            {here >= 0 ? `Step ${here + 1} of ${steps.length}` : `${steps.length} steps`}
          </span>
        </>
      ) : null}
      {started && props.onWrapUp ? (
        <Button size="xs" variant="outline" onClick={props.onWrapUp}>
          Wrap up
        </Button>
      ) : null}
    </div>
  );
}
