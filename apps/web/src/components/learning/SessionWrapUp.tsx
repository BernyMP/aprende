import type { EnvironmentProject } from "@aprende/client-runtime/state/shell";
import type { LearningNotebook, ScopedThreadRef } from "@aprende/contracts";
import { Link } from "@tanstack/react-router";
import { useState } from "react";

import { useThreadShells } from "~/state/entities";
import { cn } from "~/lib/utils";

import { Button } from "../ui/button";
import { Kicker, SHEET_CLASS, Tick } from "./Folio";
import { shortDate, wrapUpFacts, type WrapUpFacts } from "./lesson.logic";
import { mapTopics } from "./lessonMap.logic";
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
  const parts = [`${today.solid} solid`];
  if (today.repair > 0) parts.push(`${today.repair} to repair`);
  return parts.join(" · ");
}

/** What a finished topic's lesson changed and where to go next. Facts only, one action. */
export function SessionWrapUp(props: {
  readonly threadRef: ScopedThreadRef;
  readonly project: EnvironmentProject | null;
}) {
  const state = useLearningThread(props.threadRef);
  const notebook = useNotebook(
    props.threadRef.environmentId,
    props.project === null ? null : props.project.id,
  );
  const threads = useThreadShells();
  // The wrap-up mounts once a topic is learned; "now" is when the learner sees it.
  const [now] = useState(Date.now);
  const facts = wrapUpFacts(state);
  if (facts === null) return null;
  const project = props.project;
  const next = project !== null && notebook !== null ? nextStep(project, notebook, threads) : null;
  const topics =
    notebook === null
      ? []
      : mapTopics({
          topics: notebook.outline.topics,
          lessons: notebook.lessons,
          topicReviews: notebook.topicReviews,
          currentTopicId: null,
        });
  const solidTopics = topics.filter((topic) => topic.state === "solid").length;
  const nextTitle =
    next?.kind === "start" || next?.kind === "resume" ? (next.topic?.title ?? null) : null;
  const lines: Array<readonly [string, string]> = [["Today", todayLine(facts.today)]];
  if (topics.length > 0) lines.push(["Your path", `${solidTopics} of ${topics.length} topics`]);
  if (nextTitle !== null)
    lines.push([
      "Next",
      facts.minutes === null ? nextTitle : `${nextTitle} (about ${facts.minutes} min)`,
    ]);
  if (facts.nextReview !== null) lines.push(["Returns", returnsLine(facts.nextReview, now)]);

  return (
    <section
      className={cn(
        SHEET_CLASS,
        "my-4 flex animate-enter flex-col gap-4 px-5 py-5 text-sm sm:px-6",
      )}
      aria-label="Topic learned"
    >
      <div className="flex items-center gap-3">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-full border-2 border-correct/45 bg-correct-surface text-correct">
          <Tick className="size-5" draw />
        </span>
        <div className="flex min-w-0 flex-col gap-0.5">
          <Kicker>Topic learned</Kicker>
          <p className="type-display text-balance text-display-sm text-foreground">
            <em>{facts.topicTitle}</em>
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
      {project === null || next === null ? null : <NextAction project={project} step={next} />}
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

function NextAction(props: {
  readonly project: EnvironmentProject;
  readonly step: NotebookNextStep;
}) {
  const { project, step } = props;
  const startLesson = useStartLesson();
  const [starting, setStarting] = useState(false);
  if (step.kind === "start") {
    return (
      <div>
        <Button
          size="sm-multiline"
          variant="press"
          disabled={starting}
          onClick={async () => {
            setStarting(true);
            await startLesson(project, step.topic);
            setStarting(false);
          }}
        >
          {starting ? "Starting…" : `Start: ${step.topic.title}`}
        </Button>
      </div>
    );
  }
  if (step.kind === "resume" && step.topic !== null) {
    return (
      <div>
        <Button
          size="sm-multiline"
          variant="press"
          render={
            <Link
              to="/$environmentId/$threadId"
              params={{ environmentId: project.environmentId, threadId: step.lesson.id }}
            />
          }
        >
          Continue: {step.topic.title}
        </Button>
      </div>
    );
  }
  return (
    <div>
      <Button
        size="sm-multiline"
        variant="press-outline"
        render={
          <Link
            to="/notebook/$environmentId/$projectId"
            params={{ environmentId: project.environmentId, projectId: project.id }}
          />
        }
      >
        Back to {project.title}
      </Button>
    </div>
  );
}
