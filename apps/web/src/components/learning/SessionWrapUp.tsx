import type { EnvironmentProject } from "@aprende/client-runtime/state/shell";
import type { ScopedThreadRef } from "@aprende/contracts";
import { Link } from "@tanstack/react-router";
import { useState } from "react";

import { useThreadShells } from "~/state/entities";
import { Button } from "../ui/button";
import { shortDate, wrapUpFacts, type WrapUpFacts } from "./lesson.logic";
import { notebookLessons, notebookNextStep } from "./notebook.logic";
import { useLearningThread } from "./useLearningThread";
import { useNotebook } from "./useNotebook";
import { useStartLesson } from "./useStartLesson";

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
  const facts = wrapUpFacts(useLearningThread(props.threadRef));
  if (facts === null) return null;
  return (
    <section
      className="my-3 flex flex-col gap-3 rounded-xl border bg-card px-4 py-3.5 text-card-foreground text-sm"
      aria-label="Topic learned"
    >
      <p className="font-medium">Topic learned: {facts.topicTitle}</p>
      {facts.ideas.length === 0 ? null : (
        <div className="flex flex-col gap-1">
          <p className="text-muted-foreground text-xs">Ideas recorded</p>
          <ul className="flex flex-wrap gap-x-3 gap-y-0.5">
            {facts.ideas.map((idea) => (
              <li key={idea.id}>{idea.name}</li>
            ))}
          </ul>
        </div>
      )}
      <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-0.5">
        {factLines(facts).map(([label, value]) => (
          <div key={label} className="contents">
            <dt className="text-muted-foreground">{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
      {props.project === null ? null : <NextStep project={props.project} />}
    </section>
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
          variant="outline"
          render={<Link to="/notebook/$environmentId/$projectId" params={notebookParams} />}
        >
          Back to {project.title}
        </Button>
      )}
    </div>
  );
}
