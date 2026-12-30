import {
  planNodeMastery,
  type LearningFieldGuide,
  type LearningSequenceView,
  type ScopedThreadRef,
} from "@aprende/contracts";
import { BookOpenIcon, LayersIcon, MapIcon, SparklesIcon, XIcon } from "lucide-react";
import { type ReactNode, useState } from "react";

import { cn } from "~/lib/utils";
import type { ExpandedImagePreview } from "../chat/ExpandedImagePreview";
import { Button } from "../ui/button";
import { FieldGuideCard } from "./FieldGuideCard";
import { Kicker, SHEET_CLASS } from "./Folio";
import { PlanMap, PlanStatus, PlanStrip } from "./PlanMap";
import { planProgress } from "./PlanMap.logic";
import { ProblemCard } from "./ProblemCard";
import { QuestionCard } from "./QuestionCard";
import { SequenceStage } from "./SequenceStage";
import { useLearningThread } from "./useLearningThread";

export type StudioStageMode = "feed" | "focus";
export type StudioStagePanel = "active" | "path" | "guide";

interface ThreadStageSelection {
  readonly mode: StudioStageMode;
  readonly panel: StudioStagePanel;
}

export interface LessonStudioStageProps {
  readonly threadRef: ScopedThreadRef;
  readonly markdownCwd: string | undefined;
  readonly onImageExpand?: ((preview: ExpandedImagePreview) => void) | undefined;
  readonly onNextProblem?: (() => Promise<void>) | undefined;
  readonly renderSequence?: ((sequence: LearningSequenceView) => ReactNode) | undefined;
  readonly renderFieldGuide?: ((guide: LearningFieldGuide) => ReactNode) | undefined;
}

const PANEL_TITLE: Record<StudioStagePanel, string> = {
  active: "Active card",
  path: "Your path",
  guide: "Field guide",
};

export function LessonStudioStage(props: LessonStudioStageProps) {
  const state = useLearningThread(props.threadRef);
  const [selectionByThread, setSelectionByThread] = useState<Record<string, ThreadStageSelection>>(
    {},
  );

  if (state === null) return null;

  const openProblem = state.problems.findLast((problem) => problem.status === "open") ?? null;
  const openQuestion = state.questions.findLast((question) => question.status === "open") ?? null;
  const openSequence =
    (state.sequences ?? []).findLast((sequence) => sequence.status === "open") ?? null;
  const plan = state.plan;
  const fieldGuide = state.fieldGuide ?? null;

  const hasActiveCard = openProblem !== null || openQuestion !== null || openSequence !== null;
  const availablePanels: StudioStagePanel[] = [];
  if (hasActiveCard) availablePanels.push("active");
  if (plan !== null) availablePanels.push("path");
  if (fieldGuide !== null) availablePanels.push("guide");

  const defaultPanel = availablePanels[0];
  if (defaultPanel === undefined) return null;

  const threadKey = `${props.threadRef.environmentId}:${props.threadRef.threadId}`;
  const saved = selectionByThread[threadKey];
  const mode: StudioStageMode = saved?.mode ?? "feed";
  const resolvedPanel: StudioStagePanel =
    saved !== undefined && availablePanels.includes(saved.panel) ? saved.panel : defaultPanel;

  const mastery = plan !== null ? planNodeMastery(state.questions, state.problems) : null;
  const progress = plan !== null && mastery !== null ? planProgress(plan.nodes, mastery) : null;

  const updateSelection = (next: ThreadStageSelection) => {
    setSelectionByThread((current) => ({
      ...current,
      [threadKey]: next,
    }));
  };

  const selectMode = (nextMode: StudioStageMode) => {
    updateSelection({ mode: nextMode, panel: resolvedPanel });
  };

  const togglePanel = (panel: StudioStagePanel) => {
    if (mode === "focus" && resolvedPanel === panel) {
      updateSelection({ mode: "feed", panel });
      return;
    }
    updateSelection({ mode: "focus", panel });
  };

  return (
    <section
      aria-label="Lesson studio"
      data-lesson-studio-stage="true"
      data-studio-mode={mode}
      className={cn(
        "peer bg-background",
        mode === "focus" ? "flex min-h-0 flex-1 flex-col" : "shrink-0 border-b border-border/70",
      )}
    >
      <div className="chat-content-lane flex flex-wrap items-center justify-between gap-2 px-4 py-2 sm:px-6">
        <div role="group" aria-label="Lesson view mode" className="flex items-center gap-1">
          <Button
            size="xs"
            variant={mode === "focus" ? "secondary" : "ghost-muted"}
            aria-pressed={mode === "focus"}
            onClick={() => selectMode("focus")}
          >
            <LayersIcon aria-hidden />
            Focus stage
          </Button>
          <Button
            size="xs"
            variant={mode === "feed" ? "secondary" : "ghost-muted"}
            aria-pressed={mode === "feed"}
            onClick={() => selectMode("feed")}
          >
            Feed
          </Button>
        </div>

        <div
          role="group"
          aria-label="Lesson stage items"
          className="flex flex-wrap items-center gap-1.5"
        >
          {hasActiveCard ? (
            <Button
              size="xs"
              variant={mode === "focus" && resolvedPanel === "active" ? "outline" : "ghost-muted"}
              aria-pressed={mode === "focus" && resolvedPanel === "active"}
              onClick={() => togglePanel("active")}
            >
              <SparklesIcon aria-hidden />
              Active card
            </Button>
          ) : null}
          {plan !== null && progress !== null ? (
            <Button
              size="xs"
              variant={mode === "focus" && resolvedPanel === "path" ? "outline" : "ghost-muted"}
              aria-pressed={mode === "focus" && resolvedPanel === "path"}
              onClick={() => togglePanel("path")}
            >
              <MapIcon aria-hidden />
              Path · {progress.checked}/{progress.steps}
            </Button>
          ) : null}
          {fieldGuide !== null ? (
            <Button
              size="xs"
              variant={mode === "focus" && resolvedPanel === "guide" ? "outline" : "ghost-muted"}
              aria-pressed={mode === "focus" && resolvedPanel === "guide"}
              onClick={() => togglePanel("guide")}
            >
              <BookOpenIcon aria-hidden />
              Field guide
            </Button>
          ) : null}
        </div>
      </div>

      {mode === "focus" ? (
        <div
          data-lesson-studio-panel={resolvedPanel}
          className="min-h-0 flex-1 overflow-y-auto border-t border-border/50 bg-muted/20"
        >
          <div className="chat-content-lane flex flex-col gap-2.5 px-4 pt-3 pb-36 sm:px-6">
            <div className="flex items-center justify-between gap-2">
              <Kicker>Pinned · {PANEL_TITLE[resolvedPanel]}</Kicker>
              <Button size="xs" variant="ghost-muted" onClick={() => selectMode("feed")}>
                <XIcon aria-hidden />
                Back to feed
              </Button>
            </div>

            {resolvedPanel === "active" ? (
              openProblem !== null ? (
                <ProblemCard
                  problem={openProblem}
                  threadRef={props.threadRef}
                  markdownCwd={props.markdownCwd}
                  onNextProblem={props.onNextProblem}
                  onImageExpand={props.onImageExpand}
                />
              ) : openQuestion !== null ? (
                <QuestionCard
                  question={openQuestion}
                  threadRef={props.threadRef}
                  markdownCwd={props.markdownCwd}
                  onImageExpand={props.onImageExpand}
                />
              ) : openSequence !== null ? (
                props.renderSequence !== undefined ? (
                  props.renderSequence(openSequence)
                ) : (
                  <SequenceStage
                    sequence={openSequence}
                    threadRef={props.threadRef}
                    markdownCwd={props.markdownCwd}
                  />
                )
              ) : null
            ) : resolvedPanel === "path" && plan !== null && mastery !== null ? (
              <section
                className={cn(SHEET_CLASS, "flex flex-col gap-3 px-5 py-4 text-sm sm:px-6 sm:py-5")}
                aria-label="Your path"
              >
                <PlanStrip plan={plan} currentNodeId={state.currentNodeId} mastery={mastery} />
                <PlanStatus plan={plan} currentNodeId={state.currentNodeId} mastery={mastery} />
                <PlanMap plan={plan} currentNodeId={state.currentNodeId} mastery={mastery} />
              </section>
            ) : resolvedPanel === "guide" && fieldGuide !== null ? (
              props.renderFieldGuide !== undefined ? (
                props.renderFieldGuide(fieldGuide)
              ) : (
                <FieldGuideCard
                  guide={fieldGuide}
                  environmentId={props.threadRef.environmentId}
                  threadRef={props.threadRef}
                  markdownCwd={props.markdownCwd}
                />
              )
            ) : null}
          </div>
        </div>
      ) : null}
    </section>
  );
}
