import {
  planNodeMastery,
  type LearningThreadState,
  type ScopedThreadRef,
} from "@aprende/contracts";
import { createContext, use } from "react";

import { selectActiveRightPanelSurface, useRightPanelStore } from "../../rightPanelStore";
import { Button } from "../ui/button";

import { TimelineRowCtx, type TimelineRow } from "../chat/timelineRowContext";
import { FieldGuideCard } from "./FieldGuideCard";
import { Kicker } from "./Folio";
import { showLessonMap } from "./LessonCompanion";
import { OutlineProposalCard } from "./OutlineProposalCard";
import { PlanMap, PlanStatus, PlanStrip } from "./PlanMap";
import { ProblemCard } from "./ProblemCard";
import { QuestionCard } from "./QuestionCard";
import { SequenceStage } from "./SequenceStage";
import { StartingPoint } from "./StartingPoint";
import { waitingCard } from "./lesson.logic";
import { useLearningThread } from "./useLearningThread";

export const CurrentStepContext = createContext<{
  readonly tool: Extract<TimelineRow, { kind: "learning" }>["tool"];
  readonly recordId: string;
  readonly show: (() => void) | undefined;
} | null>(null);

export function LearningTimelineRow({ row }: { row: Extract<TimelineRow, { kind: "learning" }> }) {
  const ctx = use(TimelineRowCtx);
  const state = useLearningThread(ctx.threadRef);
  if (state === null || ctx.threadRef === null) return null;
  const step = use(CurrentStepContext);
  if (step && row.tool === step.tool && row.recordId === step.recordId) {
    return (
      <Button size="sm" variant="outline" disabled={!step.show} onClick={step.show}>
        Return to current step
      </Button>
    );
  }

  if (row.tool === "pose_problem") {
    const problem = state.problems.find((entry) => entry.id === row.recordId);
    if (problem === undefined) return null;
    const send = ctx.onSendAppMessage;
    const canAskNext =
      send !== undefined &&
      problem.status === "concluded" &&
      state.problems.at(-1)?.id === problem.id &&
      waitingCard(state) === null;
    return (
      <div className="min-w-0 px-1">
        <ProblemCard
          problem={problem}
          threadRef={ctx.threadRef}
          markdownCwd={ctx.markdownCwd}
          onNextProblem={canAskNext ? () => send("Next problem.") : undefined}
          onImageExpand={ctx.onImageExpand}
        />
      </div>
    );
  }

  if (row.tool === "ask_question") {
    const question = state.questions.find((entry) => entry.id === row.recordId);
    return question === undefined ? null : (
      <div className="min-w-0 px-1">
        <QuestionCard
          question={question}
          threadRef={ctx.threadRef}
          markdownCwd={ctx.markdownCwd}
          onImageExpand={ctx.onImageExpand}
        />
      </div>
    );
  }

  if (row.tool === "run_sequence") {
    const sequence = (state.sequences ?? []).find((entry) => entry.id === row.recordId);
    return sequence === undefined ? null : (
      <div className="min-w-0 px-1">
        <SequenceStage
          sequence={sequence}
          threadRef={ctx.threadRef}
          markdownCwd={ctx.markdownCwd}
        />
      </div>
    );
  }

  if (row.tool === "publish_field_guide") {
    const guide = state.fieldGuide ?? null;
    if (guide === null) return null;
    if (row.recordId !== null && guide.id !== row.recordId && !row.latest) return null;
    return (
      <div className="min-w-0 px-1">
        <FieldGuideCard
          guide={guide}
          environmentId={ctx.threadRef.environmentId}
          threadRef={ctx.threadRef}
          markdownCwd={ctx.markdownCwd}
        />
      </div>
    );
  }

  if (row.tool === "propose_outline") {
    const proposal = state.proposals.find((entry) => entry.id === row.recordId);
    return proposal === undefined ? null : (
      <div className="min-w-0 px-1">
        <OutlineProposalCard
          proposal={proposal}
          environmentId={ctx.threadRef.environmentId}
          session={state.plan === null ? "setup" : "lesson"}
        />
      </div>
    );
  }

  if (row.tool === "finish_measuring") {
    return row.latest && state.assessment !== null ? (
      <div className="min-w-0 px-1 py-2">
        <StartingPoint assessment={state.assessment} />
      </div>
    ) : null;
  }

  if (!row.latest || state.plan === null) {
    return <p className="px-1 text-muted-foreground text-sm">The plan changed.</p>;
  }
  return <PlanRow threadRef={ctx.threadRef} state={state} />;
}

// The Lesson panel shows the map while it is open, so the row keeps only its status line.
function PlanRow(props: {
  readonly threadRef: ScopedThreadRef;
  readonly state: LearningThreadState;
}) {
  const { threadRef } = props;
  const { plan, currentNodeId, questions, problems } = props.state;
  const inPanel = useRightPanelStore(
    (store) => selectActiveRightPanelSurface(store.byThreadKey, threadRef)?.kind === "lesson",
  );
  if (plan === null) return null;
  const mastery = planNodeMastery(questions, problems);
  return (
    <section className="flex min-w-0 flex-col gap-3 px-1 py-2 text-sm" aria-label="Your path">
      <div className="flex flex-col gap-2">
        <Kicker>Your path</Kicker>
        <PlanStrip plan={plan} currentNodeId={currentNodeId} mastery={mastery} />
        <div className="flex flex-wrap items-baseline gap-x-2">
          <PlanStatus plan={plan} currentNodeId={currentNodeId} mastery={mastery} />
          {inPanel ? (
            <Button size="xs" variant="ghost-muted" onClick={showLessonMap}>
              See the map
            </Button>
          ) : null}
        </div>
      </div>
      {inPanel ? null : <PlanMap plan={plan} currentNodeId={currentNodeId} mastery={mastery} />}
    </section>
  );
}
