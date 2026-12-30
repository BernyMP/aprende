import type { EnvironmentProject } from "@aprende/client-runtime/state/shell";
import type { LearningFieldGuide, ScopedThreadRef } from "@aprende/contracts";
import { Link } from "@tanstack/react-router";
import { useState } from "react";

import { useThreadShells } from "~/state/entities";
import { serverEnvironment } from "~/state/server";
import { useAtomCommand } from "~/state/use-atom-command";
import { cn } from "~/lib/utils";

import { Button } from "../ui/button";
import { buildFieldGuideRefreshMessage, FieldGuideCard } from "./FieldGuideCard";
import { Kicker, SHEET_CLASS, Tick } from "./Folio";
import { shortDate, wrapUpFacts, type WrapUpFacts } from "./lesson.logic";
import { notebookLessons, notebookNextStep } from "./notebook.logic";
import { useLearningThread } from "./useLearningThread";
import { reportNotebookResult, useNotebook } from "./useNotebook";
import { useStartLesson } from "./useStartLesson";
import { useStartSession } from "./useStartSession";

const counted = (parts: ReadonlyArray<readonly [number, string]>) =>
  parts
    .filter(([count]) => count > 0)
    .map(([count, label]) => `${count} ${label}`)
    .join(", ");

function factLines(facts: WrapUpFacts): ReadonlyArray<readonly [string, string]> {
  const checks = counted([
    [facts.checks.correct, "answered correctly"],
    [facts.checks.missed, "missed"],
  ]);
  const problems = counted([
    [facts.problems.solved, "solved"],
    [facts.problems.partial, "partly solved"],
    [facts.problems.missed, "missed"],
  ]);
  const recalled = counted([
    [facts.recalled.answered, "answered"],
    [facts.recalled.dontKnow, "“I don't know”"],
  ]);
  const lines: Array<readonly [string, string]> = [];
  if (checks !== "") lines.push(["Checks", checks]);
  if (recalled !== "") lines.push(["In your own words", recalled]);
  if (problems !== "") lines.push(["Problems", problems]);
  if (facts.nextReview !== null)
    lines.push([
      "Next review",
      facts.nextReview.due ? "Due now" : shortDate(facts.nextReview.dueAt),
    ]);
  return lines;
}

/** What a learned topic's lesson recorded, and where to go next. Facts only. */
export function SessionWrapUp(props: {
  readonly threadRef: ScopedThreadRef;
  readonly project: EnvironmentProject | null;
}) {
  const state = useLearningThread(props.threadRef);
  const facts = wrapUpFacts(state);
  if (facts === null) return null;
  const fieldGuide = state?.fieldGuide ?? null;
  return (
    <div className="my-4 flex flex-col gap-4">
      {fieldGuide !== null ? (
        <WrapUpFieldGuide guide={fieldGuide} threadRef={props.threadRef} project={props.project} />
      ) : null}
      <section
        className={cn(SHEET_CLASS, "flex animate-enter flex-col gap-4 px-5 py-5 text-sm sm:px-6")}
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
        {facts.ideas.length === 0 ? null : (
          <div className="flex flex-col gap-1.5">
            <p className="text-muted-foreground text-xs">Ideas recorded</p>
            <ul className="flex flex-wrap gap-1.5">
              {facts.ideas.map((idea) => (
                <li
                  key={idea.id}
                  className="rounded-full border bg-background px-2.5 py-0.5 text-xs"
                >
                  {idea.name}
                </li>
              ))}
            </ul>
          </div>
        )}
        <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1">
          {factLines(facts).map(([label, value]) => (
            <div key={label} className="contents">
              <dt className="text-muted-foreground">{label}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
        {props.project === null ? null : <NextStep project={props.project} />}
      </section>
    </div>
  );
}

function WrapUpFieldGuide(props: {
  readonly guide: LearningFieldGuide;
  readonly threadRef: ScopedThreadRef;
  readonly project: EnvironmentProject | null;
}) {
  const { guide, project } = props;
  const startSession = useStartSession();
  const setLessonTopic = useAtomCommand(serverEnvironment.setLessonTopic, {
    label: "start a 60s refresh",
    reportFailure: false,
  });

  const handleRefresh =
    project === null
      ? undefined
      : async () => {
          const topicId = guide.topicId;
          await startSession(project, {
            title: `60s Refresh: ${guide.title}`,
            text: buildFieldGuideRefreshMessage(guide),
            failureTitle: "Could not start the refresh",
            ...(topicId !== null
              ? {
                  beforeStart: async (threadId) =>
                    reportNotebookResult(
                      await setLessonTopic({
                        environmentId: project.environmentId,
                        input: { projectId: project.id, threadId, topicId },
                      }),
                      "Could not start the refresh",
                    ),
                }
              : {}),
          });
        };

  return (
    <FieldGuideCard
      guide={guide}
      environmentId={props.threadRef.environmentId}
      threadRef={props.threadRef}
      markdownCwd={project?.workspaceRoot}
      onRefresh={handleRefresh}
    />
  );
}

function NextStep(props: { readonly project: EnvironmentProject }) {
  const { project } = props;
  const notebook = useNotebook(project.environmentId, project.id);
  const threads = useThreadShells();
  const startLesson = useStartLesson();
  const [starting, setStarting] = useState(false);
  if (notebook === null) return null;
  const { lessons, topicOfLesson, startedTopicIds } = notebookLessons(threads, {
    environmentId: project.environmentId,
    projectId: project.id,
    links: notebook.lessons,
  });
  const step = notebookNextStep({
    topics: notebook.outline.topics,
    hasProposal: notebook.proposal !== null,
    lessons,
    topicOfLesson,
    startedTopicIds,
  });
  const notebookParams = { environmentId: project.environmentId, projectId: project.id };
  return (
    <div>
      {step.kind === "start" ? (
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
      ) : step.kind === "resume" && step.topic !== null ? (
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
      ) : (
        <Button
          size="sm-multiline"
          variant="press-outline"
          render={<Link to="/notebook/$environmentId/$projectId" params={notebookParams} />}
        >
          Back to {project.title}
        </Button>
      )}
    </div>
  );
}
