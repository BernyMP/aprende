import {
  planNodeMastery,
  type LearningPlanNode,
  type LearningPlanNodeMastery,
  type LearningThreadState,
  type ScopedThreadRef,
} from "@aprende/contracts";
import { FolderIcon, XIcon } from "lucide-react";
import { useEffect, useState } from "react";

import { observeResize } from "~/lib/observeResize";
import { requestWorkspaceFocus } from "~/lib/workspaceFocus";
import { useRightPanelStore } from "../../rightPanelStore";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import { ideaReviewText } from "./lesson.logic";
import { PlanMap, PlanStatus, PlanStrip } from "./PlanMap";
import { StartingPointDisclosure } from "./StartingPoint";
import { useLearningThread, useLessonHasPlan } from "./useLearningThread";

const EYEBROW = "font-semibold font-ui text-kicker text-muted-foreground uppercase";
// Widths settle to this step, so dragging the panel's edge re-lays the map now and then, not per pixel.
const WIDTH_STEP = 16;

const LESSON_PANEL = "[data-lesson-panel]";

/** Moves focus to the Lesson panel, scrolled to the top, where the map leads. */
export function showLessonMap() {
  document.querySelector(LESSON_PANEL)?.scrollTo({ top: 0 });
  requestWorkspaceFocus({ area: "panel", selector: LESSON_PANEL });
}

/** The lesson beside the conversation: the path, what it recorded, where it started. */
export function LessonCompanion(props: {
  readonly threadRef: ScopedThreadRef;
  /** The notebook's folder name, when the lesson is in a notebook with one. */
  readonly notebookFolder: string | null;
}) {
  const state = useLearningThread(props.threadRef);
  if (state === null) return null;
  return (
    <div
      data-workspace-focus-default
      data-lesson-panel
      tabIndex={0}
      aria-label="Lesson"
      className="scrollbar-gutter-both min-h-0 flex-1 overflow-y-auto outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
    >
      <div className="flex flex-col gap-6 px-4 py-4 text-sm">
        <PlanSection state={state} />
        <IdeasSection ideas={state.ideas} />
        {state.assessment === null ? null : (
          <StartingPointDisclosure assessment={state.assessment} />
        )}
        {props.notebookFolder === null ? null : (
          <section className="flex flex-col gap-2" aria-label="Materials">
            <p className={EYEBROW}>Materials</p>
            <div>
              <Button
                size="sm"
                variant="press-outline"
                onClick={() => useRightPanelStore.getState().open(props.threadRef, "files")}
              >
                <FolderIcon aria-hidden />
                {props.notebookFolder}
              </Button>
            </div>
          </section>
        )}
      </div>
    </div>
  );
}

const MASTERY_LABEL: Record<LearningPlanNodeMastery, string> = {
  verified: "Verified",
  answered: "Answered",
  shaky: "Needs repair",
  started: "Started",
  ahead: "Ahead",
};

const MASTERY_BADGE_VARIANT: Record<
  LearningPlanNodeMastery,
  "success" | "secondary" | "error" | "info" | "outline"
> = {
  verified: "success",
  answered: "secondary",
  shaky: "error",
  started: "info",
  ahead: "outline",
};

function PlanSection(props: { readonly state: LearningThreadState }) {
  const { plan, currentNodeId, questions, problems } = props.state;
  const [width, setWidth] = useState<number | null>(null);
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  if (plan === null) return null;
  const mastery = planNodeMastery(questions, problems);
  const selectedNode =
    selectedNodeId === null
      ? null
      : (plan.nodes.find((node) => node.id === selectedNodeId) ?? null);
  const measure = (element: HTMLDivElement | null) => {
    if (element === null) return;
    return observeResize(element, () =>
      setWidth(Math.floor(element.clientWidth / WIDTH_STEP) * WIDTH_STEP),
    );
  };
  return (
    <section className="flex flex-col gap-2" aria-label="Your path">
      <p className={EYEBROW}>Your path</p>
      <PlanStrip plan={plan} currentNodeId={currentNodeId} mastery={mastery} />
      <PlanStatus plan={plan} currentNodeId={currentNodeId} mastery={mastery} />
      <div ref={measure}>
        {width === null ? null : (
          <PlanMap
            plan={plan}
            currentNodeId={currentNodeId}
            mastery={mastery}
            fitWidth={width}
            selectedNodeId={selectedNode?.id ?? null}
            onSelectNode={(nodeId) =>
              setSelectedNodeId((current) => (current === nodeId ? null : nodeId))
            }
          />
        )}
      </div>
      {selectedNode === null ? null : (
        <StepDetailCard
          node={selectedNode}
          mastery={mastery.get(selectedNode.id) ?? "ahead"}
          current={selectedNode.id === currentNodeId}
          checkCount={
            questions.filter(
              (question) => question.planNodeId === selectedNode.id && question.purpose === "check",
            ).length
          }
          problemCount={problems.filter((problem) => problem.planNodeId === selectedNode.id).length}
          onClose={() => setSelectedNodeId(null)}
        />
      )}
    </section>
  );
}

function StepDetailCard(props: {
  readonly node: LearningPlanNode;
  readonly mastery: LearningPlanNodeMastery;
  readonly current: boolean;
  readonly checkCount: number;
  readonly problemCount: number;
  readonly onClose: () => void;
}) {
  const { node, mastery, current, checkCount, problemCount } = props;
  const summary = node.summary?.trim();
  return (
    <div
      role="region"
      aria-label={`Step details: ${node.title}`}
      className="flex flex-col gap-2 rounded-2xl border border-border bg-card p-3.5 shadow-sheet"
    >
      <div className="flex items-start justify-between gap-2">
        <p className="min-w-0 font-medium text-foreground text-sm leading-snug break-words">
          {node.title}
        </p>
        <Button
          size="icon-xs"
          variant="ghost-muted"
          aria-label="Close step details"
          onClick={props.onClose}
        >
          <XIcon aria-hidden />
        </Button>
      </div>
      <div className="flex flex-wrap items-center gap-1.5">
        <Badge size="sm" variant={MASTERY_BADGE_VARIANT[mastery]}>
          {MASTERY_LABEL[mastery]}
        </Badge>
        {node.approach === undefined ? null : (
          <Badge size="sm" variant={node.approach === "problem" ? "accent" : "secondary"}>
            {node.approach === "problem" ? "Problem first" : "Worked example"}
          </Badge>
        )}
        {current ? (
          <Badge size="sm" variant="info">
            Current step
          </Badge>
        ) : null}
      </div>
      {summary === undefined || summary.length === 0 ? null : (
        <p className="text-muted-foreground text-xs leading-relaxed break-words">{summary}</p>
      )}
      <p className="text-muted-foreground text-xs tabular-nums">
        {checkCount} {checkCount === 1 ? "check" : "checks"}
        {" · "}
        {problemCount} {problemCount === 1 ? "problem" : "problems"}
      </p>
    </div>
  );
}

function IdeasSection(props: { readonly ideas: LearningThreadState["ideas"] }) {
  if (props.ideas.length === 0) return null;
  return (
    <section className="flex flex-col gap-2" aria-label="Ideas from this lesson">
      <p className={EYEBROW}>Ideas from this lesson</p>
      <ul className="flex flex-col gap-1.5">
        {props.ideas.map((idea) => (
          <li key={idea.id} className="flex flex-col">
            <span>{idea.name}</span>
            <span
              className={
                idea.due ? "font-medium text-foreground text-xs" : "text-muted-foreground text-xs"
              }
            >
              {ideaReviewText(idea)}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}

/**
 * Opens the Lesson panel once, when this thread's plan arrives while the learner is on it. A
 * lesson that already had a plan when it was opened is left as the learner arranged it. Keyed by
 * thread, so each thread starts over.
 */
export function LessonPanelAutoOpen(props: { readonly threadRef: ScopedThreadRef }) {
  const { threadRef } = props;
  const hasPlan = useLessonHasPlan(threadRef);
  const [sawNoPlan, setSawNoPlan] = useState(false);
  if (hasPlan === false && !sawNoPlan) setSawNoPlan(true);
  const planArrived = sawNoPlan && hasPlan === true;
  // oxlint-disable-next-line aprende/no-unreasoned-state-sync -- writes to the persisted panel store, outside React, the moment the plan arrives
  useEffect(() => {
    if (planArrived) useRightPanelStore.getState().autoOpenLesson(threadRef);
  }, [planArrived, threadRef]);
  return null;
}
