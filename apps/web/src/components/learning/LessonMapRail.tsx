import { planNodeMastery, type ProjectId, type ScopedThreadRef } from "@aprende/contracts";
import { MapIcon } from "lucide-react";
import type { ReactNode } from "react";

import { cn } from "~/lib/utils";
import { Button } from "../ui/button";
import { MasteryTile, type MasteryLevel } from "../ui/mastery-tile";
import { Popover, PopoverPopup, PopoverTrigger } from "../ui/popover";
import { Kicker } from "./Folio";
import {
  MAP_STEP_STATE_LABEL,
  MAP_TOPIC_STATE_LABEL,
  mapSteps,
  mapTopics,
  type MapStep,
  type MapTopic,
  type MapTopicState,
} from "./lessonMap.logic";
import { MapNotice, useMapNotice } from "./MapNotice";
import { READING_TYPE } from "./readingType";
import { useLearningThread } from "./useLearningThread";
import { useNotebook } from "./useNotebook";

const TOPIC_TILE: Record<MapTopicState, MasteryLevel> = {
  solid: "solid",
  fading: "growing",
  learning: "met",
  ready: "new",
  ahead: "new",
};

/**
 * The learner's path beside the session: the goal, this session's steps on the mastery scale, then
 * the goal's topics. A narrow window folds it into a button so it never covers the step.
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
      ? mapSteps(
          plan,
          planNodeMastery(state.questions, state.problems, plan.since),
          state.currentNodeId,
        )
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
  const goal = state?.assessment?.goal ?? notebook?.goal.goalText ?? null;
  const notes = state?.fieldGuide?.invariants.slice(0, 3) ?? [];
  const solid = topics.filter((topic) => topic.state === "solid").length;

  const body: ReactNode = (
    <>
      <div className="flex flex-col gap-1">
        <h2 className="type-display text-base text-foreground">Your path</h2>
        {goal ? (
          <p className={cn("text-muted-foreground text-sm leading-relaxed", READING_TYPE)}>
            Goal: {goal}
          </p>
        ) : null}
      </div>
      {notice === null ? null : <MapNotice key={notice.key} notice={notice} />}
      {steps.length > 0 ? <StepList steps={steps} /> : null}
      {topics.length > 0 ? (
        <section aria-label="Topics" className="flex flex-col gap-2">
          <Kicker as="h2">
            Topics · {solid} of {topics.length} solid
          </Kicker>
          <TopicList topics={topics} />
        </section>
      ) : null}
      {notes.length > 0 ? (
        <section
          aria-label="Takeaways"
          className="mt-auto flex flex-col gap-1.5 rounded-2xl border border-border/70 bg-background px-4 py-3"
        >
          <Kicker as="h2">Takeaways</Kicker>
          <ul className={cn("flex flex-col gap-1.5 text-muted-foreground text-xs", READING_TYPE)}>
            {notes.map((note) => (
              <li key={note} className="leading-relaxed">
                {note}
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </>
  );

  return (
    <>
      <nav
        aria-label="Your path"
        data-lesson-map-rail
        className="scrollbar-gutter-both hidden w-72 shrink-0 flex-col gap-5 overflow-y-auto border-border/60 border-s bg-muted/30 px-5 py-6 text-sm lg:flex"
      >
        {body}
      </nav>
      <div className="flex shrink-0 flex-col items-center border-border/60 border-s px-1 py-3 lg:hidden">
        <Popover>
          <PopoverTrigger
            render={
              <Button
                size="icon-sm"
                variant="ghost-muted"
                aria-label={notice === null ? "Your path" : `Your path: ${notice.title}`}
                title="Your path"
                className="relative"
              />
            }
          >
            <MapIcon aria-hidden />
            {notice === null ? null : (
              <span aria-hidden className="absolute end-1 top-1 size-1.5 rounded-full bg-info" />
            )}
          </PopoverTrigger>
          <PopoverPopup side="left" align="start" width="md" aria-label="Your path">
            <nav
              aria-label="Your path"
              className="flex max-h-[70vh] flex-col gap-5 overflow-y-auto text-sm"
            >
              {body}
            </nav>
          </PopoverPopup>
        </Popover>
      </div>
    </>
  );
}

function PathRow(props: {
  readonly tile: MasteryLevel;
  readonly title: string;
  readonly note: string | null;
  readonly here: boolean;
  readonly muted: boolean;
  readonly repair: boolean;
}) {
  return (
    <li
      aria-current={props.here ? "step" : undefined}
      className={cn(
        "flex items-start gap-3 rounded-xl px-2.5 py-2",
        props.here
          ? "bg-background font-medium text-foreground shadow-xs"
          : props.muted
            ? "text-muted-foreground"
            : "text-foreground",
      )}
    >
      <span className="mt-0.5 flex">
        <MasteryTile level={props.tile} size="md" />
      </span>
      <span className="flex min-w-0 flex-col leading-snug wrap-anywhere">
        {props.title}
        {props.note ? (
          <small
            className={cn(
              "text-xs",
              props.repair
                ? "font-medium text-wrong-pick"
                : props.here
                  ? "font-semibold text-spark-ink"
                  : "font-normal text-muted-foreground",
            )}
          >
            {props.note}
          </small>
        ) : null}
      </span>
    </li>
  );
}

function StepList(props: { readonly steps: ReadonlyArray<MapStep> }) {
  return (
    <ol aria-label="Steps" className="-mx-2.5 flex flex-col">
      {props.steps.map((step) => (
        <PathRow
          key={step.id}
          tile={step.current ? "now" : step.state}
          title={step.title}
          note={
            step.current
              ? "You are here"
              : step.state === "new"
                ? null
                : MAP_STEP_STATE_LABEL[step.state]
          }
          here={step.current}
          muted={step.state === "new" && !step.current}
          repair={step.state === "repair" && !step.current}
        />
      ))}
    </ol>
  );
}

function TopicList(props: { readonly topics: ReadonlyArray<MapTopic> }) {
  return (
    <ol aria-label="Topics" className="-mx-2.5 flex flex-col">
      {props.topics.map((topic) => (
        <PathRow
          key={topic.id}
          tile={TOPIC_TILE[topic.state]}
          title={topic.title}
          note={topic.current ? "In this session" : MAP_TOPIC_STATE_LABEL[topic.state]}
          here={false}
          muted={topic.state === "ahead"}
          repair={false}
        />
      ))}
    </ol>
  );
}
