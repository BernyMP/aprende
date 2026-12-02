import type { EnvironmentThreadShell } from "@aprende/client-runtime/state/models";
import type { EnvironmentProject } from "@aprende/client-runtime/state/shell";
import type { LearningProposition } from "@aprende/contracts";
import { Link } from "@tanstack/react-router";
import { useState } from "react";

import { usePrimaryEnvironmentId } from "~/state/environments";

import { Button } from "../ui/button";
import { reviewDueLabel, reviewMinutes, todaysStudy } from "./knowledge.logic";
import { lessonToOffer } from "./notebook.logic";
import { useNotebookStep } from "./useNotebook";
import { usePracticeSession } from "./usePracticeSession";
import { useStartLesson } from "./useStartLesson";
import { useStudyToday } from "./useStudyToday";

const ROW_CLASS = "flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2.5";

/**
 * What to study today, above the notebooks: each notebook's due ideas with a one-click review,
 * the next lesson of the notebook studied last, and how many recent days had study. Nothing
 * shows until the read returns, or when there is nothing to do.
 */
export function TodaysStudy(props: {
  /** Home's notebooks, most recently studied first. */
  readonly notebooks: ReadonlyArray<EnvironmentProject>;
  readonly recent: EnvironmentProject | undefined;
  readonly recentThreads: ReadonlyArray<EnvironmentThreadShell>;
  readonly headingClassName: string;
}) {
  const environmentId = usePrimaryEnvironmentId();
  const study = useStudyToday(environmentId);
  const { step } = useNotebookStep(props.recent, props.recentThreads);
  const lesson = props.recent === undefined ? null : lessonToOffer(step);
  if (study === null) return null;
  const today = todaysStudy(
    study,
    props.notebooks.filter((notebook) => notebook.environmentId === environmentId),
    lesson !== null,
  );
  if (today === null) return null;

  return (
    <section aria-labelledby="home-today-heading" className="flex flex-col gap-2">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3">
        <h2 id="home-today-heading" className={props.headingClassName}>
          Today
        </h2>
        {study.studiedDays > 0 ? (
          <p className="text-muted-foreground text-xs">
            Studied {study.studiedDays} of the last 7 days
          </p>
        ) : null}
      </div>
      <ul className="flex flex-col divide-y divide-border rounded-xl border bg-card text-card-foreground text-sm">
        {today.rows.map((row) => (
          <li key={row.notebook.id} className={ROW_CLASS}>
            <span className="min-w-0 flex-1 basis-40 font-medium text-foreground">
              {row.notebook.title}
            </span>
            <span className="text-muted-foreground">
              {reviewDueLabel(row.due)} · about {reviewMinutes(row.due, study.secondsPerIdea)} min
            </span>
            <ReviewButton
              project={row.notebook}
              batch={row.batch}
              size="xs"
              aria-label={`Review ${row.notebook.title}`}
            >
              Review
            </ReviewButton>
          </li>
        ))}
        {today.otherDue > 0 ? (
          <li className={ROW_CLASS}>
            <span className="min-w-0 flex-1 basis-40 font-medium text-foreground">Other ideas</span>
            <span className="text-muted-foreground">{reviewDueLabel(today.otherDue)}</span>
            <Button
              size="xs"
              variant="outline"
              aria-label="See all due ideas"
              render={<Link to="/knowledge" search={{ view: "due" }} />}
            >
              See all
            </Button>
          </li>
        ) : null}
        {lesson !== null && props.recent !== undefined ? (
          <NextLessonRow project={props.recent} lesson={lesson} />
        ) : null}
      </ul>
    </section>
  );
}

function NextLessonRow(props: {
  readonly project: EnvironmentProject;
  readonly lesson: NonNullable<ReturnType<typeof lessonToOffer>>;
}) {
  const { project, lesson } = props;
  const startLesson = useStartLesson();
  const [starting, setStarting] = useState(false);
  const verb = lesson.kind === "resume" ? "Continue" : "Start";
  return (
    <li className={ROW_CLASS}>
      <span className="min-w-0 flex-1 basis-40">
        <span className="font-medium text-foreground">
          {verb}: {lesson.topic.title}
        </span>{" "}
        <span className="text-muted-foreground">in {project.title}</span>
      </span>
      {lesson.kind === "resume" ? (
        <Button
          size="xs"
          variant="outline"
          aria-label={`Continue ${lesson.topic.title}`}
          render={
            <Link
              to="/$environmentId/$threadId"
              params={{ environmentId: project.environmentId, threadId: lesson.lesson.id }}
            />
          }
        >
          Continue
        </Button>
      ) : (
        <Button
          size="xs"
          variant="outline"
          aria-label={`Start ${lesson.topic.title}`}
          disabled={starting}
          onClick={async () => {
            setStarting(true);
            await startLesson(project, lesson.topic);
            setStarting(false);
          }}
        >
          {starting ? "Starting…" : "Start"}
        </Button>
      )}
    </li>
  );
}

/** Starts a review of these ideas in the notebook, where the tutor's own review stays. */
export function ReviewButton(props: {
  readonly project: EnvironmentProject;
  readonly batch: ReadonlyArray<Pick<LearningProposition, "id" | "name" | "statement">>;
  readonly size: "xs" | "sm";
  readonly "aria-label"?: string;
  readonly children: string;
}) {
  const startPractice = usePracticeSession();
  const [starting, setStarting] = useState(false);
  return (
    <Button
      size={props.size}
      variant="outline"
      aria-label={starting ? undefined : props["aria-label"]}
      disabled={starting}
      onClick={async () => {
        setStarting(true);
        await startPractice(props.project, props.batch, "review");
        setStarting(false);
      }}
    >
      {starting ? "Starting…" : props.children}
    </Button>
  );
}
