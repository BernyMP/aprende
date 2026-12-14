import type { ProjectId, ScopedThreadRef } from "@aprende/contracts";
import { MapIcon } from "lucide-react";
import type { ReactNode } from "react";

import { cn } from "~/lib/utils";
import { Button } from "../ui/button";
import { MasteryTile, type MasteryLevel } from "../ui/mastery-tile";
import { Popover, PopoverPopup, PopoverTrigger } from "../ui/popover";
import { Kicker } from "./Folio";
import {
  PATH_STATE_LABEL,
  PATH_TILE,
  pathPlaceLabel,
  type MapStep,
  type PathTopic,
} from "./lessonMap.logic";
import { MapNotice, useMapNotice } from "./MapNotice";
import { READING_TYPE } from "./readingType";
import { useSessionPath } from "./useSessionPath";

/**
 * The learner's path beside the session: the goal, then its topics, the current one opened into
 * its steps. A narrow window folds it into a button so it never covers the step.
 */
export function LessonMapRail(props: {
  readonly threadRef: ScopedThreadRef;
  readonly projectId: ProjectId | null;
}) {
  const { state, notebook, path } = useSessionPath(props.threadRef, props.projectId);
  const notice = useMapNotice(props.threadRef.environmentId, notebook);
  const { topics, steps, here } = path;
  if (topics.length === 0 && steps.length === 0 && notice === null) return null;
  // The goal's own sentence first: the session's reading of it lands later and would reword it.
  const goal = notebook?.goal.goalText ?? state?.assessment?.goal ?? null;
  const notes = state?.fieldGuide?.invariants.slice(0, 3) ?? [];
  const hereStepId = here?.kind === "step" ? here.step.id : null;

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
      {path.place === null ? null : <Kicker>{pathPlaceLabel(path.place)}</Kicker>}
      {steps.length > 0 ? <StepList steps={steps} hereId={hereStepId} /> : null}
      {topics.length > 0 ? (
        <ol aria-label="Topics" className="-mx-2.5 flex flex-col">
          {topics.map((topic) => (
            <TopicRow key={topic.id} topic={topic} hereStepId={hereStepId} />
          ))}
        </ol>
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

function StepList(props: {
  readonly steps: ReadonlyArray<MapStep>;
  readonly hereId: string | null;
  readonly nested?: boolean;
}) {
  return (
    <ol aria-label="Steps" className={cn("flex flex-col", props.nested ? "ms-6" : "-mx-2.5")}>
      {props.steps.map((step) => {
        const here = step.id === props.hereId;
        return (
          <PathRow
            key={step.id}
            tile={here ? "now" : step.state}
            title={step.title}
            note={
              here ? "You are here" : step.state === "new" ? null : PATH_STATE_LABEL[step.state]
            }
            here={here}
            muted={step.state === "new" && !here}
            repair={step.state === "repair" && !here}
          />
        );
      })}
    </ol>
  );
}

function TopicRow(props: { readonly topic: PathTopic; readonly hereStepId: string | null }) {
  const { topic } = props;
  // The current topic holds the marker itself unless one of its steps does.
  const here = topic.current && props.hereStepId === null;
  return (
    <>
      <PathRow
        tile={topic.current ? "now" : PATH_TILE[topic.state]}
        title={topic.title}
        note={
          here
            ? "You are here"
            : topic.current
              ? null
              : topic.next
                ? "Next"
                : topic.state === "new"
                  ? null
                  : PATH_STATE_LABEL[topic.state]
        }
        here={here}
        muted={topic.state === "new" && !topic.current && !topic.next}
        repair={topic.state === "repair" && !topic.current}
      />
      {topic.steps.length > 0 ? (
        <li className="contents">
          <StepList steps={topic.steps} hereId={props.hereStepId} nested />
        </li>
      ) : null}
    </>
  );
}
