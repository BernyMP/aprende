import type { EnvironmentProject } from "@aprende/client-runtime/state/shell";
import { goalTitle } from "@aprende/client-runtime/state/projects";
import type { LearningNotebook, ScopedThreadRef } from "@aprende/contracts";
import { Link } from "@tanstack/react-router";
import { useState } from "react";

import { useThreadShells } from "~/state/entities";
import { cn } from "~/lib/utils";

import { Button } from "../ui/button";
import { Kicker, SHEET_CLASS, Tick } from "./Folio";
import { shortDate, wrapUpFacts, type WrapUpFacts } from "./lesson.logic";
import { sessionPath } from "./lessonMap.logic";
import { notebookLessons, notebookNextStep, type NotebookNextStep } from "./notebook.logic";
import { useLearningThread } from "./useLearningThread";
import { useNotebook } from "./useNotebook";
import { useStartLesson } from "./useStartLesson";

const WEEK_MS = 6 * 24 * 60 * 60 * 1000;

function returnsLine(review: NonNullable<WrapUpFacts["nextReview"]>, now: number): string {
  if (review.due) return "Now: a quick check on today's ideas";
  const at = Date.parse(review.dueAt);
  const when =
    at - now < WEEK_MS
      ? new Date(at).toLocaleDateString(undefined, { weekday: "long" })
      : shortDate(review.dueAt);
  return `${when}: a quick check on today's ideas`;
}

function todayLine(today: WrapUpFacts["today"]): string {
  if (today.solid === 0 && today.repair === 0) return "Nothing checked yet";
  const parts = [`${today.solid} solid`];
  if (today.repair > 0) parts.push(`${today.repair} to repair`);
  return parts.join(" · ");
}

// A stable ref: it runs when the button mounts and not on every render after.
const focusOnMount = (node: HTMLElement | null) => node?.focus({ preventScroll: true });

/**
 * What the session changed and what comes next, built here from the learning record: no tutor
 * turn is spent on it. It shows by itself once a topic is learned, and at once when the learner
 * asks to wrap up (`onKeepGoing` is then the way back to the open card).
 */
export function SessionWrapUp(props: {
  readonly threadRef: ScopedThreadRef;
  readonly project: EnvironmentProject | null;
  readonly onKeepGoing?: (() => void) | undefined;
}) {
  const asked = props.onKeepGoing !== undefined;
  const state = useLearningThread(props.threadRef);
  const notebook = useNotebook(
    props.threadRef.environmentId,
    props.project === null ? null : props.project.id,
  );
  const threads = useThreadShells();
  // "Now" is when the learner first sees the wrap-up.
  const [now] = useState(Date.now);
  const facts = wrapUpFacts(state, asked);
  if (facts === null) return null;
  const project = props.project;
  const next = project !== null && notebook !== null ? nextStep(project, notebook, threads) : null;
  const path = sessionPath(state, notebook);
  const solidTopics = path.topics.filter((topic) => topic.state === "solid").length;
  const here =
    path.here === null
      ? null
      : path.here.kind === "step"
        ? path.here.step.title
        : path.here.topic.title;
  const nextTopic =
    next?.kind === "start" || next?.kind === "resume" ? (next.topic?.title ?? null) : null;
  const nextLine = facts.learned
    ? nextTopic === null || facts.minutes === null
      ? nextTopic
      : `${nextTopic} (about ${facts.minutes} min)`
    : here === null
      ? null
      : `Pick up at ${here}`;
  const lines: Array<readonly [string, string]> = [["Today", todayLine(facts.today)]];
  if (path.topics.length > 0)
    lines.push(["Path", `${solidTopics} of ${path.topics.length} topics solid`]);
  if (nextLine !== null) lines.push(["Next", nextLine]);
  if (facts.nextReview !== null) lines.push(["Returns", returnsLine(facts.nextReview, now)]);
  const title = facts.topicTitle ?? (project === null ? "This session" : goalTitle(project));

  return (
    <section
      className={cn(
        SHEET_CLASS,
        "my-4 flex animate-enter flex-col gap-4 px-5 py-5 text-sm sm:px-6",
      )}
      aria-label={facts.learned ? "Topic learned" : "Wrap-up"}
    >
      <div className="flex items-center gap-3">
        {facts.learned ? (
          <span className="flex size-10 shrink-0 items-center justify-center rounded-full border-2 border-correct/45 bg-correct-surface text-correct">
            <Tick className="size-5" draw />
          </span>
        ) : null}
        <div className="flex min-w-0 flex-col gap-0.5">
          <Kicker>{facts.learned ? "Topic learned" : "Wrapped up for now"}</Kicker>
          <p className="type-display text-balance text-display-sm text-foreground">
            <em>{title}</em>
          </p>
        </div>
      </div>
      <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1">
        {lines.map(([label, value]) => (
          <div key={label} className="contents">
            <dt className="text-muted-foreground">{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
      <div className="flex flex-wrap items-center gap-2">
        <Button
          size="sm"
          variant="press"
          render={<Link to="/" />}
          ref={asked ? focusOnMount : undefined}
        >
          Back to Today
        </Button>
        {props.onKeepGoing !== undefined ? (
          <Button size="sm" variant="press-outline" onClick={props.onKeepGoing}>
            Keep going
          </Button>
        ) : project === null || next === null ? null : (
          <KeepGoing project={project} step={next} />
        )}
      </div>
    </section>
  );
}

function nextStep(
  project: EnvironmentProject,
  notebook: LearningNotebook,
  threads: ReturnType<typeof useThreadShells>,
): NotebookNextStep {
  const { lessons, topicOfLesson, startedTopicIds } = notebookLessons(threads, {
    environmentId: project.environmentId,
    projectId: project.id,
    links: notebook.lessons,
  });
  return notebookNextStep({
    topics: notebook.outline.topics,
    hasProposal: notebook.proposal !== null,
    lessons,
    topicOfLesson,
    startedTopicIds,
  });
}

/** After a learned topic: straight on to the next one, for the learner who has more in them. */
function KeepGoing(props: {
  readonly project: EnvironmentProject;
  readonly step: NotebookNextStep;
}) {
  const { project, step } = props;
  const startLesson = useStartLesson();
  const [starting, setStarting] = useState(false);
  if (step.kind === "start") {
    return (
      <Button
        size="sm-multiline"
        variant="press-outline"
        disabled={starting}
        onClick={async () => {
          setStarting(true);
          await startLesson(project, step.topic);
          setStarting(false);
        }}
      >
        {starting ? "Starting…" : `Keep going: ${step.topic.title}`}
      </Button>
    );
  }
  if (step.kind === "resume" && step.topic !== null) {
    return (
      <Button
        size="sm-multiline"
        variant="press-outline"
        render={
          <Link
            to="/$environmentId/$threadId"
            params={{ environmentId: project.environmentId, threadId: step.lesson.id }}
          />
        }
      >
        Keep going: {step.topic.title}
      </Button>
    );
  }
  return null;
}
