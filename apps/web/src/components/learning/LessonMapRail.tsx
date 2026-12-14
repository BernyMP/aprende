import { planNodeMastery, type ProjectId, type ScopedThreadRef } from "@aprende/contracts";

import { MapIcon } from "lucide-react";
import type { ReactNode } from "react";

import { cn } from "~/lib/utils";
import { Button } from "../ui/button";
import { Popover, PopoverPopup, PopoverTrigger } from "../ui/popover";
import { Kicker } from "./Folio";
import {
  MAP_STEP_STATE_LABEL,
  MAP_TOPIC_STATE_LABEL,
  mapSteps,
  mapTopics,
  type MapStep,
  type MapStepState,
  type MapTopicState,
} from "./lessonMap.logic";
import { MapNotice, useMapNotice } from "./MapNotice";
import { useLearningThread } from "./useLearningThread";
import { useNotebook } from "./useNotebook";

const TOPIC_MARK: Record<MapTopicState, string> = {
  solid: "border-correct bg-correct",
  fading: "border-warning bg-warning/40",
  learning: "border-info bg-info/25",
  ready: "border-foreground/60 bg-background",
  ahead: "border-border bg-background",
};

const STEP_MARK: Record<MapStepState, string> = {
  checked: "bg-correct",
  repair: "bg-wrong-pick",
  learning: "bg-info",
  ahead: "bg-border",
};

/**
 * The learner's map beside the lesson: the notebook's topics as a path, the current topic opened
 * to its steps. A lesson outside a notebook shows only its steps. A narrow window folds it into a
 * button so it never covers the step.
 */
export function LessonMapRail(props: {
  readonly threadRef: ScopedThreadRef;
  readonly projectId: ProjectId | null;
}) {
  const state = useLearningThread(props.threadRef);
  const notebook = useNotebook(props.threadRef.environmentId, props.projectId);
  const notice = useMapNotice(props.threadRef.environmentId, notebook);
  const plan = state?.plan ?? null;
  const steps =
    state !== null && plan !== null
      ? mapSteps(plan, planNodeMastery(state.questions, state.problems), state.currentNodeId)
      : [];
  const topics =
    notebook === null
      ? []
      : mapTopics({
          topics: notebook.outline.topics,
          lessons: notebook.lessons,
          topicReviews: notebook.topicReviews,
          currentTopicId: state?.topic?.id ?? null,
        });
  if (topics.length === 0 && steps.length === 0 && notice === null) return null;
  const solid = topics.filter((topic) => topic.state === "solid").length;
  const hasCurrentTopic = topics.some((topic) => topic.current);

  const body: ReactNode = (
    <>
      <div className="flex items-baseline justify-between gap-2">
        <Kicker as="h2">Map</Kicker>
        {topics.length > 0 ? (
          <span className="text-muted-foreground text-xs tabular-nums">
            {solid} of {topics.length} solid
          </span>
        ) : null}
      </div>
      {notice === null ? null : <MapNotice key={notice.key} notice={notice} />}
      {topics.length > 0 ? (
        <ol className="flex flex-col">
          {topics.map((topic, index) => (
            <li key={topic.id} className="relative flex gap-3 pb-3 last:pb-0">
              {index < topics.length - 1 ? (
                <span
                  aria-hidden
                  className="absolute start-[0.3125rem] top-4 bottom-0 w-px bg-border"
                />
              ) : null}
              <span
                aria-hidden
                className={cn(
                  "relative mt-1 size-2.5 shrink-0 rounded-full border-2",
                  TOPIC_MARK[topic.state],
                )}
              />
              <div className="flex min-w-0 flex-1 flex-col gap-1">
                <p
                  aria-current={topic.current ? "step" : undefined}
                  className={cn(
                    "leading-snug wrap-anywhere",
                    topic.current ? "font-medium text-foreground" : "text-muted-foreground",
                  )}
                >
                  {topic.title}
                  <span className="sr-only">, {MAP_TOPIC_STATE_LABEL[topic.state]}</span>
                </p>
                {topic.current && steps.length > 0 ? <StepList steps={steps} /> : null}
              </div>
            </li>
          ))}
        </ol>
      ) : null}
      {!hasCurrentTopic && steps.length > 0 ? <StepList steps={steps} /> : null}
    </>
  );

  return (
    <>
      <nav
        aria-label="Map"
        data-lesson-map-rail
        className="scrollbar-gutter-both hidden w-64 shrink-0 flex-col gap-4 overflow-y-auto border-border/60 border-e px-4 py-5 text-sm lg:flex"
      >
        {body}
      </nav>
      <div className="flex shrink-0 flex-col items-center border-border/60 border-e px-1 py-3 lg:hidden">
        <Popover>
          <PopoverTrigger
            render={
              <Button
                size="icon-sm"
                variant="ghost-muted"
                aria-label={notice === null ? "Map" : `Map: ${notice.title}`}
                title="Map"
                className="relative"
              />
            }
          >
            <MapIcon aria-hidden />
            {notice === null ? null : (
              <span aria-hidden className="absolute end-1 top-1 size-1.5 rounded-full bg-info" />
            )}
          </PopoverTrigger>
          <PopoverPopup side="right" align="start" width="sm" aria-label="Map">
            <nav
              aria-label="Map"
              className="flex max-h-[70vh] flex-col gap-4 overflow-y-auto text-sm"
            >
              {body}
            </nav>
          </PopoverPopup>
        </Popover>
      </div>
    </>
  );
}

function StepList(props: { readonly steps: ReadonlyArray<MapStep> }) {
  return (
    <ol aria-label="Steps" className="flex flex-col gap-1.5 py-1">
      {props.steps.map((step) => (
        <li
          key={step.id}
          aria-current={step.current ? "step" : undefined}
          className={cn(
            "flex items-start gap-2 text-xs leading-snug",
            step.current ? "text-foreground" : "text-muted-foreground",
          )}
        >
          <span
            aria-hidden
            className={cn("mt-1 size-1.5 shrink-0 rounded-full", STEP_MARK[step.state])}
          />
          <span className="min-w-0 wrap-anywhere">
            {step.title}
            <span className="sr-only">, {MAP_STEP_STATE_LABEL[step.state]}</span>
          </span>
        </li>
      ))}
    </ol>
  );
}
