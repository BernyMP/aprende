import type { EnvironmentThreadShell } from "@aprende/client-runtime/state/models";
import type { EnvironmentProject } from "@aprende/client-runtime/state/shell";
import type { LearningOutlineTopic } from "@aprende/contracts";
import { goalTitle } from "@aprende/client-runtime/state/projects";
import { Link } from "@tanstack/react-router";
import * as Schema from "effect/Schema";
import { type ReactNode, type RefObject, useEffect, useId, useRef, useState } from "react";

import { isElectron } from "~/env";
import { readLocalStorageValue, writeLocalStorageValue } from "~/hooks/useLocalStorage";
import { useNowMinute } from "~/hooks/useNowMinute";
import { cn } from "~/lib/utils";
import { workspaceAreaProps } from "~/lib/workspaceFocus";
import { usePrimaryEnvironmentId } from "~/state/environments";

import { AppMark } from "../AppMark";
import { Button } from "../ui/button";
import { Kbd } from "../ui/kbd";
import { MasteryTile } from "../ui/mastery-tile";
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
  dueToday,
  type GoalNext,
  goalHeadline,
  goalNext,
  goalNextLine,
  goalOnToday,
  goalProgress,
  goalsByRecency,
  greeting,
  lastStudiedLabel,
  lastUsed,
  weekRhythm,
} from "./today.logic";
import { TutorReadiness, tutorCanStart, useTutorReadiness } from "./TutorReadiness";
import {
  type GoalStart,
  START_SOMETHING_NEW_EVENT,
  useStartEnvironmentId,
  useStartGoal,
} from "./useNewNotebook";
import { MapNotice, useMapNotice } from "./MapNotice";
import { useNotebook } from "./useNotebook";
import { useStartLesson } from "./useStartLesson";
import { useStudyToday } from "./useStudyToday";

const NO_SESSIONS: ReadonlyArray<EnvironmentThreadShell> = [];
const SECTION_HEADING_CLASS = "font-semibold font-ui text-kicker text-muted-foreground uppercase";
const HAD_GOALS_KEY = "aprende:home:had-goals";

const goalKey = (project: EnvironmentProject) => `${project.environmentId}:${project.id}`;

/** Nothing holds focus and no dialog is up: a key pressed now is meant for the page. */
const focusIsOnPage = () =>
  (document.activeElement === null || document.activeElement === document.body) &&
  document.querySelector('[role="dialog"], [role="alertdialog"], [aria-modal="true"]') === null;

const focusStartInput = () => window.dispatchEvent(new Event(START_SOMETHING_NEW_EVENT));

/** The clock's minute is UTC; Date reads it back in the learner's own zone. */
const useToday = () => new Date(`${useNowMinute()}:00Z`);

/**
 * Where aprende opens. With nothing yet it is one question and one input. Once the learner has
 * started something it is the day's page: the one thing to continue, what is due, what else they
 * are learning, and the same input for something new.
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
  const today = useToday();
  const [words, setWords] = useState("");
  const [starting, setStarting] = useState(false);
  const [heldBack, setHeldBack] = useState(false);
  // A button or, to return to a session, a link: Enter on the empty input clicks either.
  const continueRef = useRef<HTMLElement>(null);

  const sessionsOf = (project: EnvironmentProject) =>
    props.sessionsByGoal.get(goalKey(project)) ?? NO_SESSIONS;
  const goals = goalsByRecency(props.goals, sessionsOf, (project) => project.createdAt);
  const hasGoals = goals.length > 0;

  // oxlint-disable-next-line aprende/no-unreasoned-state-sync -- remembers in browser storage which screen to paint first on the next launch
  useEffect(() => {
    if (props.bootstrapped) writeLocalStorageValue(HAD_GOALS_KEY, hasGoals, false, Schema.Boolean);
  }, [props.bootstrapped, hasGoals]);
  // Until this launch knows, paint what the last one ended on: no flash of the empty start.
  const showToday =
    hasGoals ||
    (!props.bootstrapped && readLocalStorageValue(HAD_GOALS_KEY, false, Schema.Boolean));

  // A cold launch can mount Home before it can take focus, which leaves focus on the page.
  // oxlint-disable-next-line aprende/no-unreasoned-state-sync -- moves DOM focus to the input once this launch's sessions have loaded
  useEffect(() => {
    if (props.bootstrapped && focusIsOnPage()) focusStartInput();
  }, [props.bootstrapped]);
  // oxlint-disable-next-line aprende/no-unreasoned-state-sync -- listens on the window so Enter continues even while nothing on Home holds focus
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Enter" || event.defaultPrevented || event.repeat || event.isComposing)
        return;
      if (event.metaKey || event.ctrlKey || event.altKey || event.shiftKey || !focusIsOnPage())
        return;
      event.preventDefault();
      if (continueRef.current === null) focusStartInput();
      else continueRef.current.click();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const start = async (goal: GoalStart) => {
    if (starting) return;
    if (!tutorCanStart(readiness)) {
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
      autoFocus
      acceptsFiles={startEnvironmentId !== null && startEnvironmentId === primaryEnvironmentId}
      {...(hero ? { labelledBy: headingId } : { onEmptyEnter: () => continueRef.current?.click() })}
    />
  );
  const heldBackNote =
    heldBack && !tutorCanStart(readiness) ? (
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
            <div className="mx-auto flex w-full max-w-4xl flex-col gap-8 px-4 py-10 sm:px-8 sm:py-12">
              <h1 className="type-display text-display-md text-foreground">
                {greeting(today.getHours())}
              </h1>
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
              >
                <div className="grid gap-4 sm:grid-cols-2 [&:not(:has(section))]:hidden">
                  <DueCard goals={goals} />
                  <WeekCard />
                </div>
              </TodayGoals>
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
              className="mx-auto my-auto grid w-full max-w-6xl gap-10 px-6 py-12 sm:px-10 lg:grid-cols-3"
            >
              <div className="flex min-w-0 flex-col justify-center gap-6 lg:col-span-2">
                <Kicker>Your own tutor, on your own computer</Kicker>
                <h1
                  id={headingId}
                  className="type-display animate-enter text-balance text-display-lg text-foreground sm:text-display-xl"
                >
                  What do you want to <em>understand</em>?
                </h1>
                <p className="max-w-prose text-lg text-muted-foreground text-pretty">
                  Name anything hard. Your tutor opens with one quick guess to find where you are,
                  then builds the path from there.
                </p>
                {input(true)}
                {heldBackNote}
                <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                  <TutorReadiness environmentId={startEnvironmentId} />
                  {readiness.kind === "setup" ? null : (
                    <span className="text-muted-foreground text-xs">
                      Runs on your own login. What you learn stays on your computer.
                    </span>
                  )}
                </div>
              </div>
              <HowASessionMoves />
            </section>
          )}
        </div>
        <HomeStatusBar />
      </div>
    </SidebarInset>
  );
}

const SESSION_MOVES = [
  ["Guess first", "You predict before you're told."],
  ["See why", "One step of reasoning at a time."],
  ["Make it yours", "Explain it back. Repair what's shaky."],
] as const;

/** Beside the first question on a wide window: the mark, and how a session goes. */
function HowASessionMoves() {
  return (
    <aside className="surface-anil relative flex min-h-96 flex-col justify-end gap-5 overflow-hidden rounded-3xl p-8 max-lg:hidden">
      <AppMark aria-hidden className="absolute top-10 left-8 size-64 text-white/15" />
      <Kicker className="relative text-white/70">How every session moves</Kicker>
      <ol className="relative flex flex-col gap-4">
        {SESSION_MOVES.map(([name, line]) => (
          <li key={name} className="flex flex-col gap-0.5">
            <span className="font-semibold font-ui text-lg">{name}</span>
            <span className="text-sm text-white/80">{line}</span>
          </li>
        ))}
      </ol>
    </aside>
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
          Building your path…
        </p>
      </div>
      <OpeningTapsPanel environmentId={opening.environmentId} threadId={opening.threadId} />
    </section>
  );
}

const CARD_CLASS = cn(SHEET_CLASS, "flex min-w-0 flex-col gap-4 p-5");
const CARD_TITLE_CLASS = "font-semibold font-ui text-foreground text-lg text-balance";
const CARD_FOOT_CLASS =
  "mt-auto flex flex-wrap items-center justify-between gap-3 border-t pt-4 text-muted-foreground text-xs";

/**
 * A few faded ideas and one short review of exactly those. How many more are due is never
 * shown: the next few are here after this review.
 */
function DueCard(props: { readonly goals: ReadonlyArray<EnvironmentProject> }) {
  const environmentId = usePrimaryEnvironmentId();
  const study = useStudyToday(environmentId);
  const goals = props.goals.filter((goal) => goal.environmentId === environmentId);
  const due =
    study === null
      ? null
      : dueToday(study, (projectId) => {
          const goal = goals.find((entry) => entry.id === projectId);
          return goal === undefined ? undefined : goalTitle(goal);
        });
  // Grading empties the list this card is drawn from, so a review keeps the ideas it opened on.
  const [reviewing, setReviewing] = useState<NonNullable<typeof due>["ideas"] | null>(null);
  const ideas = reviewing ?? due?.ideas ?? [];
  if (environmentId === null || ideas.length === 0) return null;
  const [first] = ideas;
  const oneGoal = ideas.every((idea) => idea.projectId === first?.projectId)
    ? goals.find((goal) => goal.id === first?.projectId)
    : undefined;

  return (
    <section aria-labelledby="home-due-title" className={CARD_CLASS}>
      <Kicker>Due today</Kicker>
      <h2 id="home-due-title" className={CARD_TITLE_CLASS}>
        {due?.more !== false
          ? "A few ideas are ready for a quick check"
          : ideas.length === 1
            ? "1 idea is ready for a quick check"
            : `${ideas.length} ideas are ready for a quick check`}
      </h2>
      <ul className="flex flex-col gap-2 text-sm">
        {ideas.map((idea) => (
          <li key={idea.id} className="flex min-w-0 items-baseline justify-between gap-3">
            <span className="min-w-0 truncate text-foreground">{idea.name}</span>
            <span className="shrink-0 text-muted-foreground text-xs">{idea.goal}</span>
          </li>
        ))}
      </ul>
      <p className={CARD_FOOT_CLASS}>
        Checking now moves them toward solid.
        <Button size="sm" variant="outline" onClick={() => setReviewing(ideas)}>
          Review
        </Button>
      </p>
      <InstantSprintDialog
        open={reviewing !== null}
        onOpenChange={(open) => {
          if (!open) setReviewing(null);
        }}
        environmentId={environmentId}
        projectId={oneGoal?.id}
        project={oneGoal}
        propositionIds={ideas.map((idea) => idea.id)}
        title={oneGoal ? goalTitle(oneGoal) : "Review your ideas"}
      />
    </section>
  );
}

/** Which of the last seven days had study. A plain fact, with no streak to keep. */
function WeekCard() {
  const study = useStudyToday(usePrimaryEnvironmentId());
  const today = useToday();
  if (study === null || study.studiedDays === 0) return null;
  return (
    <section aria-labelledby="home-week-title" className={CARD_CLASS}>
      <Kicker id="home-week-title" as="h2">
        This week
      </Kicker>
      <p className="flex items-baseline gap-2.5">
        <span className="type-display text-display-md text-foreground tabular-nums">
          {study.studiedDays}
        </span>
        <span className="text-muted-foreground text-sm">
          {study.studiedDays === 1 ? "day" : "days"} studied, of the last 7
        </span>
      </p>
      {study.studiedWeek === undefined ? null : (
        <div aria-hidden className="flex gap-2.5">
          {weekRhythm(study.studiedWeek, today).map((day, index) => (
            <span
              // oxlint-disable-next-line react/no-array-index-key -- seven fixed slots, one per day
              key={index}
              className={cn(
                "flex flex-col items-center gap-1.5 text-muted-foreground text-xs leading-none",
                day.today && "font-semibold text-foreground",
              )}
            >
              <MasteryTile level={day.studied ? "mastered" : "new"} size="md" />
              {day.weekday.charAt(0)}
            </span>
          ))}
        </div>
      )}
      <p className={CARD_FOOT_CLASS}>No streak to protect.</p>
    </section>
  );
}

interface GoalProps {
  readonly project: EnvironmentProject;
  readonly sessions: ReadonlyArray<EnvironmentThreadShell>;
}

/** A goal's path and sessions, reduced to what Home shows of it. */
function useGoalState({ project, sessions }: GoalProps) {
  const notebook = useNotebook(project.environmentId, project.id);
  const study = useStudyToday(usePrimaryEnvironmentId());
  const today = useToday();
  const topics = notebook?.outline.topics ?? [];
  const links = notebook?.lessons ?? [];
  const scope = { environmentId: project.environmentId, projectId: project.id, links };
  const next = goalNext({ ...scope, topics, sessions });
  const listed = notebookLessons(sessions, scope).lessons;
  const studiedAt = listed.map(lastUsed).toSorted().at(-1);
  const progress = goalProgress(topics, notebook?.topicReviews ?? []);
  return {
    loaded: notebook !== null,
    /** Known only once loaded: a goal with no path may not belong on Today. */
    onToday:
      notebook !== null &&
      goalOnToday(
        { hasMap: topics.length > 0 || notebook.proposal !== null, sessions },
        today.getTime(),
      ),
    next,
    topics,
    headline: goalHeadline(next, goalTitle(project), topics),
    line: goalNextLine(next, topics.length > 0),
    progress,
    fading:
      progress.fading ||
      (study?.notebooks.some((entry) => entry.projectId === project.id && entry.due > 0) ?? false),
    studied: studiedAt === undefined ? null : lastStudiedLabel(studiedAt, today),
    listed,
    notice: useMapNotice(project.environmentId, notebook),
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
  readonly actionRef: RefObject<HTMLElement | null>;
  /** What sits between the Continue card and the other goals. */
  readonly children: ReactNode;
}

/**
 * Today's goals: the first one Today shows gets the Continue card and the rest get a card each.
 * Whether a goal is shown is known only once its path loads, so a goal that is not shown hands the
 * Continue card on.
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
      {state.notice === null ? null : <MapNotice key={state.notice.key} notice={state.notice} />}
      {props.children}
      {rest.length === 0 ? null : (
        <section
          aria-labelledby="home-learning-now"
          className="flex flex-col gap-3 [&:not(:has(li))]:hidden"
        >
          <h2 id="home-learning-now" className={SECTION_HEADING_CLASS}>
            Also learning
          </h2>
          <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {rest.map((other) => (
              <GoalCard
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
    readonly actionRef: RefObject<HTMLElement | null>;
  },
) {
  const { project, state } = props;
  const { headline } = state;
  const goalLink = (title: string) => (
    <Link
      className="underline-offset-4 hover:underline"
      to="/notebook/$environmentId/$projectId"
      params={{ environmentId: project.environmentId, projectId: project.id }}
    >
      {title}
    </Link>
  );

  return (
    <article
      aria-labelledby="home-continue-title"
      className="surface-anil relative flex animate-enter flex-wrap items-center justify-between gap-x-8 gap-y-6 overflow-hidden rounded-3xl p-6 sm:px-8 sm:py-7"
    >
      <AppMark
        mono
        aria-hidden
        className="pointer-events-none absolute -top-8 right-48 size-72 text-white/10 max-sm:hidden"
      />
      <div className="relative flex min-w-0 grow basis-64 flex-col gap-2">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <Kicker as="span" className="text-white/72">
            {headline.kicker}
          </Kicker>
          <TutorStateLabel threads={state.listed} tone="inverse" />
        </div>
        <h2 id="home-continue-title" className="type-display text-balance text-display-md">
          {headline.goal === null ? goalLink(headline.title) : headline.title}
        </h2>
        <p className="max-w-prose text-pretty text-sm text-white/80">
          {!state.loaded ? (
            " "
          ) : headline.goal === null ? (
            headline.detail
          ) : (
            <>
              {goalLink(headline.goal)} · {headline.detail}
            </>
          )}
          {state.fading ? " · Fading" : ""}
        </p>
        <TopicStrip topics={state.topics} next={state.next} inverse />
      </div>
      <GoalAction
        project={project}
        next={state.next}
        loaded={state.loaded}
        hero
        actionRef={props.actionRef}
        tutorReady={props.tutorReady}
        onHeldBack={props.onHeldBack}
      />
    </article>
  );
}

/** A card appears once its goal's path has loaded and Today shows it, so none flashes and leaves. */
function GoalCard(props: GoalProps & StartGuard) {
  const { project } = props;
  const state = useGoalState(props);
  const { done, total } = state.progress;
  if (!state.onToday) return null;
  const facts = [
    total === 0 ? null : `${done} of ${total} topics`,
    state.studied,
    state.fading ? "Fading" : null,
  ].filter((fact) => fact !== null);
  return (
    <li className={CARD_CLASS}>
      <div className="flex min-w-0 flex-col gap-1">
        <Link
          className="truncate font-semibold font-ui text-foreground underline-offset-2 hover:underline"
          to="/notebook/$environmentId/$projectId"
          params={{ environmentId: project.environmentId, projectId: project.id }}
        >
          {goalTitle(project)}
        </Link>
        <span className="text-muted-foreground text-sm text-pretty">{state.line}</span>
        <TutorStateLabel threads={state.listed} />
      </div>
      <TopicStrip topics={state.topics} next={state.next} />
      {state.notice === null ? null : <MapNotice key={state.notice.key} notice={state.notice} />}
      <div className={CARD_FOOT_CLASS}>
        <span className="min-w-0 truncate">{facts.join(" · ")}</span>
        <span className="ml-auto flex">
          <GoalAction
            project={project}
            next={state.next}
            loaded
            tutorReady={props.tutorReady}
            onHeldBack={props.onHeldBack}
          />
        </span>
      </div>
    </li>
  );
}

/** One tile per topic, in path order: done, the one that is next, and not yet. */
function TopicStrip(props: {
  readonly topics: ReadonlyArray<LearningOutlineTopic>;
  readonly next: GoalNext;
  /** On the añil card. */
  readonly inverse?: boolean;
}) {
  const { topics, next, inverse = false } = props;
  if (topics.length === 0) return null;
  const nextId = next.kind === "open" ? null : (next.topic?.id ?? null);
  const done = topics.filter((topic) => topic.status !== "todo").length;
  return (
    <span
      role="img"
      aria-label={`${done} of ${topics.length} topics done`}
      className={cn("flex flex-wrap gap-1", inverse && "mt-2")}
    >
      {topics.map((topic) => (
        <MasteryTile
          key={topic.id}
          level={topic.status !== "todo" ? "solid" : topic.id === nextId ? "now" : "new"}
          size={inverse ? "md" : "sm"}
          tone={inverse ? "inverse" : "default"}
          ring={inverse && topic.id === nextId}
        />
      ))}
    </span>
  );
}

/** The one action a goal offers: return to its session, start its next topic, or open it. */
function GoalAction(
  props: StartGuard & {
    readonly project: EnvironmentProject;
    readonly next: GoalNext;
    readonly loaded: boolean;
    readonly hero?: boolean;
    readonly actionRef?: RefObject<HTMLElement | null>;
  },
) {
  const { project, next, hero = false, actionRef } = props;
  const startLesson = useStartLesson();
  const [starting, setStarting] = useState(false);
  const look = {
    size: hero ? "hero" : "sm",
    variant: hero ? "press" : "press-outline",
    ...(actionRef === undefined
      ? {}
      : {
          ref: (node: HTMLElement | null) => {
            actionRef.current = node;
          },
        }),
    ...(hero ? {} : { "aria-label": `Continue ${goalTitle(project)}` }),
  } as const;
  const enter = hero ? <Kbd aria-hidden>↵</Kbd> : null;

  if (!props.loaded)
    return (
      <Button {...look} disabled>
        Continue
        {enter}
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
        {enter}
      </Button>
    );
  if (next.kind === "open")
    return (
      <Button
        {...look}
        aria-label={`Open ${goalTitle(project)}`}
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
      {starting ? null : enter}
    </Button>
  );
}
