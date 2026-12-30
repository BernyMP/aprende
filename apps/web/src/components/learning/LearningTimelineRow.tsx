import type { LearningThreadState } from "@aprende/contracts";
import { createContext, use } from "react";

import { Button } from "../ui/button";

import { TimelineRowCtx, type TimelineRow } from "../chat/timelineRowContext";
import { FieldGuideCard } from "./FieldGuideCard";
import { OutlineProposalCard } from "./OutlineProposalCard";
import { ProblemCard } from "./ProblemCard";
import { QuestionCard } from "./QuestionCard";
import { SequenceStage } from "./SequenceStage";
import { StartingPoint } from "./StartingPoint";
import { waitingCard } from "./lesson.logic";
import { useLearningThreadQuery } from "./useLearningThread";

export const CurrentStepContext = createContext<{
  readonly tool: Extract<TimelineRow, { kind: "learning" }>["tool"];
  readonly recordId: string;
  readonly show: (() => void) | undefined;
} | null>(null);

export function LearningTimelineRow({ row }: { row: Extract<TimelineRow, { kind: "learning" }> }) {
  const ctx = use(TimelineRowCtx);
  const { data: state, error, refresh } = useLearningThreadQuery(ctx.threadRef);
  if (ctx.threadRef === null) return null;
  if (state === null) return <RecordUnavailable error={error !== null} retry={refresh} />;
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
    if (problem === undefined || problem.status === "queued") return null;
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
    return question === undefined || question.status === "queued" ? null : (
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
    return sequence === undefined || sequence.status === "queued" ? null : (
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

  if (row.tool === "set_map") {
    // Your path shows the topics and offers Undo; history only marks where the path changed.
    const change = row.latest ? (state.mapChange ?? null) : null;
    return change === null ? null : (
      <p className="px-1 py-2 text-muted-foreground text-sm">
        {change.first ? "Your path is ready." : "Path updated."} {change.reason}
      </p>
    );
  }

  if (!row.latest || state.plan === null) {
    return <p className="px-1 text-muted-foreground text-sm">The plan changed.</p>;
  }
  return <PlanRow state={state} />;
}

// The map rail shows the steps; the row keeps the path's status line where it changed.
/** History records that the path was laid out; Your path is the one place that tracks progress. */
function PlanRow(props: { readonly state: LearningThreadState }) {
  const steps = props.state.plan?.nodes.length ?? 0;
  if (steps === 0) return null;
  return (
    <p className="px-1 py-2 text-muted-foreground text-sm">
      Your tutor laid out {steps} {steps === 1 ? "step" : "steps"} to your goal, shown under Your
      path.
    </p>
  );
}

/** A card whose record has not arrived keeps its place, so a failed read never reads as no work. */
function RecordUnavailable(props: { readonly error: boolean; readonly retry: () => void }) {
  return props.error ? (
    <div role="alert" className="flex items-center gap-3 px-1 py-2 text-muted-foreground text-sm">
      <span>This card couldn’t load.</span>
      <Button size="xs" variant="outline" onClick={props.retry}>
        Try again
      </Button>
    </div>
  ) : (
    <p role="status" className="px-1 py-2 text-muted-foreground text-sm">
      Loading this card…
    </p>
  );
}
