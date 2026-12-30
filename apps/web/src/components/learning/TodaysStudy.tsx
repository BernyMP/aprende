import type { EnvironmentProject } from "@aprende/client-runtime/state/shell";
import type { LearningProposition } from "@aprende/contracts";
import { Link } from "@tanstack/react-router";
import { ZapIcon } from "lucide-react";
import { type ReactNode, useState } from "react";

import { usePrimaryEnvironmentId } from "~/state/environments";

import { cn } from "~/lib/utils";

import { Button } from "../ui/button";
import { SHEET_CLASS } from "./Folio";
import { InstantSprintDialog } from "./InstantSprintDialog";
import {
  frontierReviewLabel,
  ideasToReview,
  reviewDueLabel,
  reviewMinutes,
  todaysStudy,
} from "./knowledge.logic";
import { usePracticeSession } from "./usePracticeSession";
import { useStudyToday } from "./useStudyToday";

/**
 * What is due today, above the notebooks: each notebook's due ideas with a one-click review, the
 * rest together, and how many recent days had study. Shows only when something is due.
 */
export function TodaysStudy(props: {
  /** The notebooks Home lists. */
  readonly notebooks: ReadonlyArray<EnvironmentProject>;
  readonly headingClassName: string;
}) {
  const environmentId = usePrimaryEnvironmentId();
  const study = useStudyToday(environmentId);
  const [sprintTarget, setSprintTarget] = useState<EnvironmentProject | null>(null);
  if (study === null || environmentId === null) return null;
  const today = todaysStudy(
    study,
    props.notebooks.filter((notebook) => notebook.environmentId === environmentId),
  );
  if (today === null) return null;

  return (
    <section aria-labelledby="home-today-heading" className="flex flex-col gap-2">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3">
        <h2 id="home-today-heading" className={props.headingClassName}>
          Keep sharp
        </h2>
        {study.studiedDays > 0 ? (
          <p className="text-muted-foreground text-xs">
            Studied {study.studiedDays} of the last 7 days
          </p>
        ) : null}
      </div>
      <ul className={cn(SHEET_CLASS, "flex flex-col divide-y divide-border text-sm")}>
        {today.rows.map((row) => {
          const compressed = row.coveredByFrontier > 0 && row.frontierCount > 0;
          const detail = compressed
            ? `${frontierReviewLabel(row.frontierCount, row.coveredByFrontier, row.due)} · about ${reviewMinutes(row.frontierCount, study.secondsPerIdea)} min`
            : `${reviewDueLabel(row.due)} · about ${reviewMinutes(row.due, study.secondsPerIdea)} min`;
          return (
            <StudyRow key={row.notebook.id} name={row.notebook.title} detail={detail}>
              <div className="flex shrink-0 items-center gap-1.5">
                <Button
                  size="xs"
                  variant="secondary"
                  aria-label={`Quick sprint ${row.notebook.title}`}
                  onClick={() => setSprintTarget(row.notebook)}
                >
                  <ZapIcon aria-hidden />
                  Sprint
                </Button>
                <ReviewButton
                  project={row.notebook}
                  batch={row.frontier}
                  size="xs"
                  aria-label={`Review ${row.notebook.title}`}
                >
                  Review
                </ReviewButton>
              </div>
            </StudyRow>
          );
        })}
        {today.otherDue > 0 ? (
          <StudyRow name="Other ideas" detail={ideasToReview(today.otherDue)}>
            <Button
              size="xs"
              variant="press-outline"
              aria-label="See all due ideas"
              render={<Link to="/knowledge" search={{ view: "due" }} />}
            >
              See all
            </Button>
          </StudyRow>
        ) : null}
      </ul>
      <InstantSprintDialog
        open={sprintTarget !== null}
        onOpenChange={(open) => {
          if (!open) setSprintTarget(null);
        }}
        environmentId={environmentId}
        projectId={sprintTarget?.id}
        project={sprintTarget ?? undefined}
        title={sprintTarget?.title ?? "Frontier sprint"}
      />
    </section>
  );
}

/** One shape at every width: the name over its count, the action at the right edge. */
function StudyRow(props: {
  readonly name: string;
  readonly detail: string;
  readonly children: ReactNode;
}) {
  return (
    <li className="flex min-w-0 items-center gap-3 px-5 py-3">
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="break-words font-medium text-foreground">{props.name}</span>
        <span className="text-muted-foreground text-xs">{props.detail}</span>
      </div>
      {props.children}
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
      variant="press-outline"
      aria-label={starting ? undefined : props["aria-label"]}
      disabled={starting || props.batch.length === 0}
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
