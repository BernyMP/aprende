import {
  planNodeMastery,
  type LearningThreadState,
  type ScopedThreadRef,
} from "@aprende/contracts";
import { FolderIcon } from "lucide-react";
import { useEffect, useState } from "react";

import { observeResize } from "~/lib/observeResize";
import { requestWorkspaceFocus } from "~/lib/workspaceFocus";
import { useRightPanelStore } from "../../rightPanelStore";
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

function PlanSection(props: { readonly state: LearningThreadState }) {
  const { plan, currentNodeId, questions, problems } = props.state;
  const [width, setWidth] = useState<number | null>(null);
  if (plan === null) return null;
  const mastery = planNodeMastery(questions, problems);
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
          <PlanMap plan={plan} currentNodeId={currentNodeId} mastery={mastery} fitWidth={width} />
        )}
      </div>
    </section>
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
