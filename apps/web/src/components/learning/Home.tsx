import type { EnvironmentThreadShell } from "@aprende/client-runtime/state/models";
import type { EnvironmentProject } from "@aprende/client-runtime/state/shell";
import { Link } from "@tanstack/react-router";
import { ArrowRightIcon } from "lucide-react";
import * as Schema from "effect/Schema";
import { type RefObject, useEffect, useId, useRef, useState } from "react";

import { isElectron } from "~/env";
import { readLocalStorageValue, writeLocalStorageValue } from "~/hooks/useLocalStorage";
import { useNowMinute } from "~/hooks/useNowMinute";
import { cn } from "~/lib/utils";
import { workspaceAreaProps } from "~/lib/workspaceFocus";
import { usePrimaryEnvironmentId } from "~/state/environments";

import { Button } from "../ui/button";
import { SidebarInset } from "../ui/sidebar";
import { WorkspacePageHeader } from "../WorkspacePageHeader";
import { Kicker, SHEET_CLASS } from "./Folio";
import {
  HomeHeaderActions,
  HomeQuickQuestions,
  HomeStatusBar,
  TutorStateLabel,
} from "./HomeChrome";
import { InstantSprintDialog } from "./InstantSprintDialog";
import { notebookLessons } from "./notebook.logic";
import { type OpeningSession, useOpeningSessionStore } from "./openingSession";
import { OpeningTapsPanel } from "./OpeningTaps";
import { StartInput } from "./StartInput";
import {
  type GoalNext,
  goalNext,
  goalNextLine,
  goalOnToday,
  goalProgress,
  goalsByRecency,
  weekRhythm,
} from "./today.logic";
import { TutorReadiness, useTutorReadiness } from "./TutorReadiness";
import { type GoalStart, useStartEnvironmentId, useStartGoal } from "./useNewNotebook";
import { useNotebook } from "./useNotebook";
import { useStartLesson } from "./useStartLesson";
import { useStudyToday } from "./useStudyToday";

const NO_SESSIONS: ReadonlyArray<EnvironmentThreadShell> = [];
const SECTION_HEADING_CLASS = "font-semibold font-ui text-kicker text-muted-foreground uppercase";
const HAD_GOALS_KEY = "aprende:home:had-goals";

const goalKey = (project: EnvironmentProject) => `${project.environmentId}:${project.id}`;

/**
 * Where aprende opens. With nothing yet it is one question and one input. Once the learner has
 * started something it is Today: the one thing to continue, what else they are learning, and the
 * same input for something new.
 */
export function Home(props: {
  /** Every goal the learner could be shown. */
  readonly goals: ReadonlyArray<EnvironmentProject>;
  readonly sessionsByGoal: ReadonlyMap<string, ReadonlyArray<EnvironmentThreadShell>>;
  /** Earlier one-off questions still in use, latest first. */
  readonly questions: ReadonlyArray<EnvironmentThreadShell>;
  /** False while a computer's sessions are still loading, so "nothing yet" is not known. */
  readonly bootstrapped: boolean;
}) {
  const contentArea = workspaceAreaProps("home", 1, "Home");
  const headingId = useId();
  const startEnvironmentId = useStartEnvironmentId();
  const primaryEnvironmentId = usePrimaryEnvironmentId();
  const readiness = useTutorReadiness(startEnvironmentId);
  const startGoal = useStartGoal();
  const opening = useOpeningSessionStore((state) => state.opening);
  const [words, setWords] = useState("");
  const [starting, setStarting] = useState(false);
  const [heldBack, setHeldBack] = useState(false);
  const continueRef = useRef<HTMLButtonElement>(null);

  const sessionsOf = (project: EnvironmentProject) =>
    props.sessionsByGoal.get(goalKey(project)) ?? NO_SESSIONS;
  const goals = goalsByRecency(props.goals, sessionsOf);
  const hasGoals = goals.length > 0;

  // oxlint-disable-next-line aprende/no-unreasoned-state-sync -- remembers in browser storage which screen to paint first on the next launch
  useEffect(() => {
    if (props.bootstrapped) writeLocalStorageValue(HAD_GOALS_KEY, hasGoals, false, Schema.Boolean);
  }, [props.bootstrapped, hasGoals]);
  // Until this launch knows, paint what the last one ended on: no flash of the empty start.
  const showToday =
    hasGoals ||
    (!props.bootstrapped && readLocalStorageValue(HAD_GOALS_KEY, false, Schema.Boolean));

  const start = async (goal: GoalStart) => {
    if (starting) return;
    if (readiness.kind !== "ready") {
      setHeldBack(true);
      return;
    }
    setHeldBack(false);
    setStarting(true);
    if (await startGoal(goal)) setWords("");
    setStarting(false);
  };

  const input = (hero: boolean) => (
    <StartInput
      value={words}
      onValueChange={setWords}
      onStart={(goal) => void start(goal)}
      hero={hero}
      autoFocus={hero}
      acceptsFiles={startEnvironmentId !== null && startEnvironmentId === primaryEnvironmentId}
      {...(hero ? { labelledBy: headingId } : { onEmptyEnter: () => continueRef.current?.click() })}
    />
  );
  const heldBackNote =
    heldBack && readiness.kind !== "ready" ? (
      <p role="alert" className="text-foreground text-sm">
        {readiness.kind === "checking"
          ? "Still looking for your tutor. Press Enter again in a moment."
          : "Your tutor is not ready yet. Finish the step below, then press Enter again."}
      </p>
    ) : null;

  return (
    <SidebarInset
      {...contentArea}
      role="main"
      className="h-dvh min-h-0 overflow-hidden overscroll-y-none"
    >
      <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-x-hidden bg-background">
        <WorkspacePageHeader electron={isElectron}>
          <HomeHeaderActions />
        </WorkspacePageHeader>
        <div className="scrollbar-gutter-both flex min-h-0 flex-1 flex-col overflow-y-auto">
          {starting && opening !== null ? (
            <OpeningView opening={opening} />
          ) : showToday ? (
            <div className="mx-auto flex w-full max-w-3xl flex-col gap-10 px-4 py-10 sm:px-8 sm:py-12">
              <header className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-2">
                <h1 className="type-display text-display-md text-foreground">Today</h1>
                <WeekRhythm />
              </header>
              <div className="flex flex-col gap-3">
                {input(false)}
                {heldBackNote}
              </div>
              {readiness.kind === "setup" ? (
                <TutorReadiness environmentId={startEnvironmentId} />
              ) : null}
              <TodayGoals
                goals={goals}
                sessionsOf={sessionsOf}
                actionRef={continueRef}
                tutorReady={readiness.kind !== "setup"}
                onHeldBack={() => setHeldBack(true)}
              />
              <HomeQuickQuestions
                questions={props.questions}
                headingClassName={SECTION_HEADING_CLASS}
              />
              {readiness.kind === "setup" ? null : (
                <TutorReadiness environmentId={startEnvironmentId} />
              )}
            </div>
          ) : (
            <section
              aria-labelledby={headingId}
              className="mx-auto my-auto flex w-full max-w-2xl flex-col gap-6 px-6 py-12 sm:px-10"
            >
              <h1
                id={headingId}
                className="type-display animate-enter text-balance text-display-lg text-foreground sm:text-display-xl"
              >
                What do you want to <em>learn</em>?
              </h1>
              {input(true)}
              {heldBackNote}
              <TutorReadiness environmentId={startEnvironmentId} />
            </section>
          )}
        </div>
        <HomeStatusBar />
      </div>
    </SidebarInset>
  );
}

/** What shows the instant Enter is pressed, until the session itself can open. */
function OpeningView(props: { readonly opening: OpeningSession }) {
  const { opening } = props;
  return (
    <section
      aria-labelledby="home-opening-title"
      className="mx-auto my-auto flex w-full max-w-2xl flex-col gap-10 px-6 py-12 sm:px-10"
    >
      <div className="flex flex-col gap-3">
        <h1
          id="home-opening-title"
          className="type-display text-balance text-display-lg text-foreground"
        >
          {opening.title}
        </h1>
        <p role="status" className="text-muted-foreground">
          Drawing your map…
        </p>
      </div>
      <OpeningTapsPanel environmentId={opening.environmentId} threadId={opening.threadId} />
    </section>
  );
}

/** Seven quiet dots: which of the last seven days had study. A rhythm, not a streak. */
function WeekRhythm() {
  const study = useStudyToday(usePrimaryEnvironmentId());
  // The clock's minute is UTC; Date reads it back in the learner's own zone.
  const today = new Date(`${useNowMinute()}:00Z`);
  if (study === null || study.studiedDays === 0) return null;
  const label = `${study.studiedDays} of the last 7 days`;
  return (
    <p className="flex items-center gap-3 text-muted-foreground text-xs">
      {study.studiedWeek === undefined ? null : (
        <span aria-hidden className="flex items-center gap-2">
          {weekRhythm(study.studiedWeek, today).map((day, index) => (
            <span
              // oxlint-disable-next-line react/no-array-index-key -- seven fixed slots, one per day
              key={index}
              className={cn(
                "flex flex-col items-center gap-1 leading-none",
                day.today && "font-medium text-foreground",
              )}
            >
              <span
                className={cn("size-2 rounded-full", day.studied ? "bg-correct" : "bg-border")}
              />
              {day.weekday.charAt(0)}
            </span>
          ))}
        </span>
      )}
      {label}
    </p>
  );
}

interface GoalProps {
  readonly project: EnvironmentProject;
  readonly sessions: ReadonlyArray<EnvironmentThreadShell>;
}

/** A goal's map and sessions, reduced to what Home shows of it. */
function useGoalState({ project, sessions }: GoalProps) {
  const notebook = useNotebook(project.environmentId, project.id);
  const study = useStudyToday(usePrimaryEnvironmentId());
  const nowMs = Date.parse(`${useNowMinute()}:00Z`);
  const topics = notebook?.outline.topics ?? [];
  const links = notebook?.lessons ?? [];
  const scope = { environmentId: project.environmentId, projectId: project.id, links };
  const next = goalNext({ ...scope, topics, sessions });
  const due = study?.notebooks.find((entry) => entry.projectId === project.id)?.due ?? 0;
  return {
    loaded: notebook !== null,
    /** Known only once loaded: a goal with no map may not belong on Today. */
    onToday:
      notebook !== null &&
      goalOnToday({ hasMap: topics.length > 0 || notebook.proposal !== null, sessions }, nowMs),
    next,
    line: goalNextLine(next, due, topics.length > 0),
    progress: goalProgress(topics, notebook?.topicReviews ?? []),
    fading: due > 0,
    listed: notebookLessons(sessions, scope).lessons,
  };
}

interface StartGuard {
  /** False when no tutor can run: starting something new would open a session that cannot answer. */
  readonly tutorReady: boolean;
  readonly onHeldBack: () => void;
}

interface TodayGoalsProps extends StartGuard {
  /** Most recently studied first. */
  readonly goals: ReadonlyArray<EnvironmentProject>;
  readonly sessionsOf: (project: EnvironmentProject) => ReadonlyArray<EnvironmentThreadShell>;
  readonly actionRef: RefObject<HTMLButtonElement | null>;
}

/**
 * Today's goals: the first one Today shows gets the Continue card and the rest are rows. Whether
 * a goal is shown is known only once its map loads, so a goal that is not shown hands the card on.
 */
function TodayGoals(props: TodayGoalsProps) {
  const [lead, ...rest] = props.goals;
  return lead === undefined ? null : (
    <LeadGoal key={goalKey(lead)} {...props} project={lead} rest={rest} />
  );
}

function LeadGoal(
  props: TodayGoalsProps & {
    readonly project: EnvironmentProject;
    readonly rest: ReadonlyArray<EnvironmentProject>;
  },
) {
  const { project, rest } = props;
  const state = useGoalState({ project, sessions: props.sessionsOf(project) });
  if (state.loaded && !state.onToday) return <TodayGoals {...props} goals={rest} />;
  return (
    <>
      <ContinueCard
        project={project}
        state={state}
        actionRef={props.actionRef}
        tutorReady={props.tutorReady}
        onHeldBack={props.onHeldBack}
      />
      {rest.length === 0 ? null : (
        <section
          aria-labelledby="home-learning-now"
          className="flex flex-col gap-3 [&:not(:has(li))]:hidden"
        >
          <h2 id="home-learning-now" className={SECTION_HEADING_CLASS}>
            Also learning
          </h2>
          <ul className={cn(SHEET_CLASS, "flex flex-col divide-y divide-border")}>
            {rest.map((other) => (
              <GoalRow
                key={goalKey(other)}
                project={other}
                sessions={props.sessionsOf(other)}
                tutorReady={props.tutorReady}
                onHeldBack={props.onHeldBack}
              />
            ))}
          </ul>
        </section>
      )}
    </>
  );
}

/** The one big card: the next thing on the goal studied last. Enter starts it. */
function ContinueCard(
  props: StartGuard & {
    readonly project: EnvironmentProject;
    readonly state: ReturnType<typeof useGoalState>;
    readonly actionRef: RefObject<HTMLButtonElement | null>;
  },
) {
  const { project, state } = props;
  const [reviewing, setReviewing] = useState(false);
  const { done, total } = state.progress;

  return (
    <article
      aria-labelledby="home-continue-title"
      className={cn(SHEET_CLASS, "flex animate-enter flex-col gap-6 p-6 sm:p-8")}
    >
      <div className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <Kicker as="span" className="text-info">
            Continue
          </Kicker>
          <TutorStateLabel threads={state.listed} />
        </div>
        <h2
          id="home-continue-title"
          className="type-display text-balance text-display-md text-foreground sm:text-display-lg"
        >
          <Link
            className="underline-offset-4 hover:underline"
            to="/notebook/$environmentId/$projectId"
            params={{ environmentId: project.environmentId, projectId: project.id }}
          >
            {project.title}
          </Link>
        </h2>
        <p className="max-w-prose text-muted-foreground text-pretty">
          {state.loaded ? state.line : " "}
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-x-5 gap-y-4">
        <GoalAction
          project={project}
          next={state.next}
          loaded={state.loaded}
          hero
          actionRef={props.actionRef}
          tutorReady={props.tutorReady}
          onHeldBack={props.onHeldBack}
        />
        {total === 0 ? null : (
          <span className="flex items-center gap-2.5 text-muted-foreground text-sm">
            <ProgressRing done={done} total={total} />
            {done} of {total} topics
          </span>
        )}
      </div>
      {state.fading ? (
        <p className="flex flex-wrap items-center gap-x-3 gap-y-2 border-t pt-4 text-muted-foreground text-sm">
          Some ideas here are fading. A short review brings them back.
          <Button size="sm" variant="outline" onClick={() => setReviewing(true)}>
            Quick review
          </Button>
        </p>
      ) : null}
      <InstantSprintDialog
        open={reviewing}
        onOpenChange={setReviewing}
        environmentId={project.environmentId}
        projectId={project.id}
        project={project}
        title="Quick review"
      />
    </article>
  );
}

/** A row appears once its goal's map has loaded and Today shows it, so none flashes and leaves. */
function GoalRow(props: GoalProps & StartGuard) {
  const { project } = props;
  const state = useGoalState(props);
  const { done, total, fading } = state.progress;
  if (!state.onToday) return null;
  return (
    <li className="flex min-w-0 items-center gap-4 px-5 py-4">
      <ProgressRing done={done} total={total} />
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <Link
          className="truncate font-medium text-foreground underline-offset-2 hover:underline"
          to="/notebook/$environmentId/$projectId"
          params={{ environmentId: project.environmentId, projectId: project.id }}
        >
          {project.title}
        </Link>
        <span className="truncate text-muted-foreground text-sm">
          {state.line}
          {fading ? " · Fading" : ""}
        </span>
      </div>
      <TutorStateLabel threads={state.listed} className="max-sm:hidden" />
      <GoalAction
        project={project}
        next={state.next}
        loaded
        tutorReady={props.tutorReady}
        onHeldBack={props.onHeldBack}
      />
    </li>
  );
}

/** Topics done of all, as a small ring; an empty ring before a goal has its map. */
function ProgressRing(props: { readonly done: number; readonly total: number }) {
  const share = props.total === 0 ? 0 : Math.min(1, props.done / props.total);
  return (
    <svg
      role="img"
      aria-label={props.total === 0 ? "No map yet" : `${props.done} of ${props.total} topics done`}
      viewBox="0 0 24 24"
      className="size-6 shrink-0 -rotate-90"
    >
      <circle cx="12" cy="12" r="9" fill="none" strokeWidth={3} className="stroke-border" />
      {share === 0 ? null : (
        <circle
          cx="12"
          cy="12"
          r="9"
          fill="none"
          strokeWidth={3}
          strokeLinecap="round"
          pathLength={100}
          strokeDasharray={`${share * 100} 100`}
          className="stroke-correct"
        />
      )}
    </svg>
  );
}

/** The one action a goal offers: return to its session, start its next topic, or open it. */
function GoalAction(
  props: StartGuard & {
    readonly project: EnvironmentProject;
    readonly next: GoalNext;
    readonly loaded: boolean;
    readonly hero?: boolean;
    readonly actionRef?: RefObject<HTMLButtonElement | null>;
  },
) {
  const { project, next, hero = false } = props;
  const startLesson = useStartLesson();
  const [starting, setStarting] = useState(false);
  const look = {
    size: hero ? "hero" : "sm",
    variant: hero ? "press" : "press-outline",
    autoFocus: hero,
    ...(props.actionRef === undefined ? {} : { ref: props.actionRef }),
    ...(hero ? {} : { "aria-label": `Continue ${project.title}` }),
  } as const;
  const arrow = hero ? <ArrowRightIcon /> : null;

  if (!props.loaded)
    return (
      <Button {...look} disabled>
        Continue
        {arrow}
      </Button>
    );
  if (next.kind === "resume")
    return (
      <Button
        {...look}
        render={
          <Link
            to="/$environmentId/$threadId"
            params={{ environmentId: project.environmentId, threadId: next.session.id }}
          />
        }
      >
        Continue
        {arrow}
      </Button>
    );
  if (next.kind === "open")
    return (
      <Button
        {...look}
        aria-label={`Open ${project.title}`}
        render={
          <Link
            to="/notebook/$environmentId/$projectId"
            params={{ environmentId: project.environmentId, projectId: project.id }}
          />
        }
      >
        Open
      </Button>
    );
  return (
    <Button
      {...look}
      disabled={starting}
      onClick={async () => {
        // With no tutor to run it, a new session would open and never answer.
        if (!props.tutorReady) {
          props.onHeldBack();
          return;
        }
        setStarting(true);
        await startLesson(project, next.topic);
        setStarting(false);
      }}
    >
      {starting ? "Starting…" : "Continue"}
      {starting ? null : arrow}
    </Button>
  );
}
