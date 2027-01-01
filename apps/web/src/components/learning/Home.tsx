import type { EnvironmentThreadShell } from "@aprende/client-runtime/state/models";
import type { EnvironmentProject } from "@aprende/client-runtime/state/shell";
import type { EnvironmentId, ProviderInstanceId } from "@aprende/contracts";
import { useAtomValue } from "@effect/atom-react";
import { goalTitle } from "@aprende/client-runtime/state/projects";
import { Link } from "@tanstack/react-router";
import * as Schema from "effect/Schema";
import {
  type ReactNode,
  type RefObject,
  useEffect,
  useId,
  useReducer,
  useRef,
  useState,
} from "react";

import { isElectron } from "~/env";
import { readLocalStorageValue, writeLocalStorageValue } from "~/hooks/useLocalStorage";
import { useNowMinute } from "~/hooks/useNowMinute";
import { cn } from "~/lib/utils";
import { workspaceAreaProps } from "~/lib/workspaceFocus";
import { usePrimaryEnvironmentId } from "~/state/environments";
import { serverEnvironment } from "~/state/server";
import { isReconnectedTutor, isTutorSignInFailure } from "../chat/tutorSignIn";

import { ArrowRightIcon, BookOpenIcon, CompassIcon, CheckIcon } from "lucide-react";
import { SignalArt } from "./SignalArt";
import { useLessonReturn } from "./useLessonReturn";
import { Button } from "../ui/button";
import { Kbd } from "../ui/kbd";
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
import { notebookLessons, notebookNextStep, lastUsed } from "./notebook.logic";
import { useOpeningSessionStore } from "./openingSession";
import { OpeningTapsPanel } from "./OpeningTaps";
import { StartInput } from "./StartInput";
import {
  dueToday,
  type GoalNext,
  goalHeadline,
  goalNext,
  goalNextLine,
  goalProgress,
  goalsByRecency,
  greeting,
  lastStudiedLabel,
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
const SECTION_HEADING_CLASS = "font-mono font-medium text-kicker text-muted-foreground uppercase";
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
  const readyToStart = tutorCanStart(readiness);
  const startGoal = useStartGoal();
  const opening = useOpeningSessionStore((state) => state.opening);
  const today = useToday();
  const [words, setWords] = useState("");
  const [material, setMaterial] = useState<ReadonlyArray<string>>([]);
  const [starting, setStarting] = useState(false);
  // A repeated attempt should also bring setup back into view on a long Home page.
  const [setupRequest, showSetup] = useReducer(
    (count: number, open: boolean) => (open ? count + 1 : 0),
    0,
  );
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

  // A cold launch or a setup panel that just closed can leave focus on the page.
  // oxlint-disable-next-line aprende/no-unreasoned-state-sync -- restore keyboard focus without interrupting an active field
  useEffect(() => {
    if (!props.bootstrapped || (setupRequest > 0 && !readyToStart)) return;
    if (focusIsOnPage() && !window.matchMedia("(pointer: coarse)").matches) focusStartInput();
  }, [props.bootstrapped, readyToStart, setupRequest]);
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
    if (!readyToStart) {
      showSetup(true);
      return;
    }
    showSetup(false);
    setStarting(true);
    if (await startGoal(goal).finally(() => setStarting(false))) {
      setWords("");
      setMaterial([]);
    }
  };

  const tutor = (
    <TutorReadiness
      environmentId={startEnvironmentId}
      setupRequest={setupRequest}
      onSetupChange={showSetup}
      className={readiness.kind === "ready" ? "self-center" : ""}
    />
  );
  // The first connection check and "connected" occupy the same spot so examples
  // stay put. When setup needs attention, put it directly after the goal.
  const showHelp =
    readiness.kind === "setup" ||
    readiness.kind === "attention" ||
    (readiness.kind === "checking" && setupRequest > 0);
  const input = (hero: boolean) => (
    <StartInput
      value={words}
      sources={material}
      onSourcesChange={setMaterial}
      onValueChange={setWords}
      onStart={(goal) => void start(goal)}
      hero={hero}
      help={showHelp ? tutor : null}
      autoFocus={!window.matchMedia("(pointer: coarse)").matches}
      acceptsFiles={startEnvironmentId !== null && startEnvironmentId === primaryEnvironmentId}
      {...(hero ? { labelledBy: headingId } : { onEmptyEnter: () => continueRef.current?.click() })}
    />
  );

  return (
    <SidebarInset
      {...contentArea}
      role="main"
      className="h-dvh min-h-0 overflow-hidden overscroll-y-none"
    >
      <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-x-hidden bg-background">
        <WorkspacePageHeader electron={isElectron} className="bg-transparent!">
          <span aria-hidden className="font-display text-lg font-semibold tracking-tight">
            aprende
          </span>
          <HomeHeaderActions />
        </WorkspacePageHeader>
        <div className="scrollbar-gutter-both flex min-h-0 flex-1 flex-col overflow-y-auto">
          {starting && opening !== null ? (
            <div className="mx-auto flex w-full max-w-3xl flex-col gap-6 px-5 pt-10">
              <OpeningTapsPanel environmentId={opening.environmentId} threadId={opening.threadId} />
            </div>
          ) : showToday ? (
            <div className="mx-auto flex w-full max-w-[55rem] flex-col gap-6 px-5 py-6 sm:px-8 sm:py-10">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h1 className="type-display text-display-md text-foreground sm:text-display-lg">
                  {greeting(today.getHours())}
                </h1>
                <Button variant="ghost-muted" render={<Link to="/knowledge" />}>
                  <BookOpenIcon aria-hidden />
                  My knowledge
                </Button>
              </div>
              <TodayGoals
                goals={goals}
                sessionsOf={sessionsOf}
                actionRef={continueRef}
                tutorReady={readyToStart}
                onHeldBack={() => showSetup(true)}
              >
                <DueCard goals={goals} />
                {input(false)}
              </TodayGoals>
              <HomeQuickQuestions
                questions={props.questions}
                headingClassName={SECTION_HEADING_CLASS}
              />
              {!showHelp && tutor}
            </div>
          ) : (
            <section
              aria-labelledby={headingId}
              className="mx-auto my-auto flex w-full max-w-[56rem] flex-col gap-6 px-5 py-8 sm:gap-8 sm:px-10 sm:py-12"
            >
              <div className="relative flex items-center justify-between gap-6">
                <div className="flex min-w-0 flex-col gap-4">
                  <h1
                    id={headingId}
                    className="type-display text-display-md min-[390px]:text-4xl sm:text-display-lg md:text-display-xl text-foreground"
                  >
                    What do you want <br className="max-sm:hidden" />
                    to <em>be able to do?</em>
                  </h1>
                  <p className="text-base leading-relaxed text-muted-foreground sm:text-lg">
                    Learn the rule. Try it in a few quick taps.
                  </p>
                </div>
                <SignalArt className="w-[34%] shrink-0 text-muted-foreground max-sm:hidden" />
              </div>
              {input(true)}
              {!showHelp && tutor}
            </section>
          )}
        </div>
        <HomeStatusBar />
      </div>
    </SidebarInset>
  );
}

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

  const single = ideas.length === 1 ? first : undefined;
  return (
    <section
      aria-labelledby="home-due-title"
      className={cn(SHEET_CLASS, "flex min-w-0 items-center gap-3 px-5 py-4")}
    >
      <div className="flex min-w-0 flex-1 flex-col gap-1.5">
        <Kicker>Due today{oneGoal ? ` · ${goalTitle(oneGoal)}` : ""}</Kicker>
        <h2
          id="home-due-title"
          className="font-ui text-base font-semibold text-balance wrap-anywhere"
        >
          {single
            ? single.name
            : due?.more !== false
              ? "A few ideas are ready for a quick check"
              : `${ideas.length} ideas are ready for a quick check`}
        </h2>
        {!single && (
          <ul className="flex flex-col gap-1 text-sm text-muted-foreground">
            {ideas.map((idea) => (
              <li key={idea.id} className="flex min-w-0 items-baseline gap-3">
                <span className="min-w-0 truncate">{idea.name}</span>
                {!oneGoal && <span className="max-w-36 truncate text-xs">{idea.goal}</span>}
              </li>
            ))}
          </ul>
        )}
      </div>
      <Button size="lg" variant="press-outline" onClick={() => setReviewing(ideas)}>
        Review
      </Button>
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
  const sessionsInGoal = notebookLessons(sessions, scope);
  const listed = sessionsInGoal.lessons;
  const suggested = notebookNextStep({
    topics,
    hasProposal: notebook?.proposal != null,
    ...sessionsInGoal,
  });
  const next = goalNext(suggested);
  const studiedAt = listed[0] && lastUsed(listed[0]);
  const progress = goalProgress(topics, notebook?.topicReviews ?? []);
  return {
    loaded: notebook !== null,
    suggested,
    next,
    topics,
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

/** A first exercise is real work, even before a map exists. Age never hides it. */
function TodayGoals(props: TodayGoalsProps) {
  const [lead, ...rest] = props.goals;
  // Keep the review dialog and the new goal input mounted while a lesson loads or
  // moves to the front. A handoff to practice can change the lead before navigation.
  return (
    <>
      {lead && <LeadGoal key={goalKey(lead)} {...props} project={lead} />}
      {props.children}
      {rest.length === 0 ? null : (
        <section
          aria-labelledby="home-learning-now"
          className="flex flex-col gap-3 [&:not(:has(li))]:hidden"
        >
          <h2 id="home-learning-now" className={SECTION_HEADING_CLASS}>
            Also learning
          </h2>
          <ul className="flex flex-col gap-3">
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

function LeadGoal(props: TodayGoalsProps & { readonly project: EnvironmentProject }) {
  const { project } = props;
  const state = useGoalState({ project, sessions: props.sessionsOf(project) });
  const lesson = useLessonReturn(project.environmentId, state.listed[0], state.suggested);
  // Never show an actionable next topic until we know whether there is a draft to resume.
  if (lesson.loading) {
    return (
      <p role="status" className="flex min-h-52 items-center py-6 text-muted-foreground">
        Opening your work…
      </p>
    );
  }
  return (
    <>
      <ContinueCard
        project={project}
        state={state}
        lesson={lesson}
        actionRef={props.actionRef}
        tutorReady={props.tutorReady}
        onHeldBack={props.onHeldBack}
      />
      {state.notice === null ? null : <MapNotice key={state.notice.key} notice={state.notice} />}
    </>
  );
}

function PausedLessonDetail(props: {
  readonly environmentId: EnvironmentId;
  readonly instanceId: ProviderInstanceId;
}) {
  const providers = useAtomValue(serverEnvironment.providersValueAtom(props.environmentId));
  const tutor = providers?.find((provider) => provider.instanceId === props.instanceId);
  if (isReconnectedTutor(tutor, props.instanceId)) {
    return <>Your tutor is back. Continue to retry your lesson.</>;
  }
  return tutor?.auth.status === "unauthenticated" ? (
    <>Continue to sign in to your tutor.</>
  ) : (
    <>Your goal is saved. Continue to check your tutor.</>
  );
}

/** Subscribe only to the session at the front of Home. It holds the actual task to return to. */
function ContinueCard(
  props: StartGuard & {
    readonly project: EnvironmentProject;
    readonly state: ReturnType<typeof useGoalState>;
    readonly lesson: ReturnType<typeof useLessonReturn>;
    readonly actionRef: RefObject<HTMLElement | null>;
  },
) {
  const { project, state, actionRef } = props;
  const { step, pending, feedback, preview, lastResult, resultTitle } = props.lesson;
  const next = goalNext(step);
  const returnTo = feedback?.ref ?? (next.kind === "open" ? lastResult : null);
  const runtime = next.kind === "resume" ? next.session.runtime : null;
  const pausedTutor =
    props.lesson.interruptedTitle &&
    runtime?.status === "failed" &&
    isTutorSignInFailure(runtime.lastErrorClass, runtime.lastError)
      ? runtime.providerInstanceId
      : null;
  const headline = feedback
    ? {
        kicker: feedback.ready ? "Your feedback is ready" : "Answer saved",
        title: feedback.title || goalTitle(project),
        goal: null,
        detail: feedback.detail,
      }
    : props.lesson.interruptedTitle
      ? {
          kicker: pausedTutor ? "Lesson saved" : "Pick up where you left off",
          title: props.lesson.interruptedTitle,
          goal: null,
          detail: pausedTutor ? (
            <PausedLessonDetail environmentId={project.environmentId} instanceId={pausedTutor} />
          ) : props.lesson.interruptedTitle === goalTitle(project) ? (
            "Your goal is saved."
          ) : (
            goalTitle(project)
          ),
        }
      : goalHeadline(next, goalTitle(project), state.topics);
  const destination = { environmentId: project.environmentId, projectId: project.id };

  return (
    <article
      aria-labelledby="home-continue-title"
      className="flex min-w-0 flex-col gap-4 overflow-hidden rounded-xl border border-border bg-card bg-linear-to-bl from-spark-soft via-card to-card px-5 py-5 shadow-sheet sm:px-6 sm:py-6"
    >
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
        <Kicker as="span" className="flex items-center gap-2 text-emphasis">
          <CompassIcon aria-hidden className="size-4" />
          {headline.kicker}
        </Kicker>
        {!feedback?.ready && !pausedTutor && <TutorStateLabel threads={state.listed} />}
      </div>
      <div className="flex min-w-0 flex-col gap-1.5">
        <h2
          id="home-continue-title"
          className="type-display text-display-md wrap-anywhere sm:text-4xl"
        >
          {headline.title}
        </h2>
        <p
          className={cn(
            "text-sm leading-relaxed text-muted-foreground",
            feedback && "wrap-anywhere",
            feedback && !feedback.retry && "line-clamp-3",
          )}
        >
          {headline.goal ? (
            <>
              <Link
                className="underline-offset-4 hover:underline"
                to="/notebook/$environmentId/$projectId"
                params={destination}
              >
                {headline.goal}
              </Link>{" "}
              ·{" "}
            </>
          ) : null}
          {feedback || state.loaded ? headline.detail : "Opening your work…"}
        </p>
      </div>
      {feedback?.retry?.answer && (
        <details className="text-sm">
          <summary className="w-fit cursor-pointer font-medium text-muted-foreground hover:text-foreground">
            Review your answer
          </summary>
          <div className="mt-3 space-y-2 border-s-2 border-s-primary/40 ps-4 wrap-anywhere">
            <p className="text-muted-foreground">{feedback.retry.prompt}</p>
            <p className="whitespace-pre-wrap font-reading text-base">{feedback.retry.answer}</p>
          </div>
        </details>
      )}
      {!feedback && preview && (
        <div className="flex min-w-0 flex-col gap-1.5 border-s-2 border-s-primary/40 ps-4">
          <span className="text-sm font-semibold text-emphasis">
            {pending
              ? pending.tool === "pose_problem" && pending.card.mode === "compose"
                ? pending.card.hintsUsed > 0 || pending.card.match || pending.card.faded
                  ? "Keep practicing"
                  : "Try it on your own"
                : "Your next question"
              : "What you’ll practice"}
          </span>
          <p className="line-clamp-3 font-reading text-base leading-relaxed wrap-anywhere">
            {preview}
          </p>
        </div>
      )}
      {!feedback && lastResult && resultTitle && next.kind !== "open" && (
        <Link
          className="flex min-w-0 items-center gap-2 self-start rounded-md text-sm text-muted-foreground hover:text-foreground hover:underline"
          to="/$environmentId/$threadId"
          params={lastResult}
        >
          <CheckIcon aria-hidden className="size-4 shrink-0 text-correct" />
          <span className="line-clamp-2">Last practice · {resultTitle}</span>
        </Link>
      )}
      <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
        {returnTo ? (
          <Button
            size="hero"
            variant="press"
            render={<Link to="/$environmentId/$threadId" params={returnTo} />}
            ref={(node) => {
              actionRef.current = node;
            }}
          >
            {feedback
              ? feedback.ready
                ? (feedback.retry?.label ?? "Read feedback")
                : "View submission"
              : "Review your practice"}
          </Button>
        ) : (
          <GoalAction
            project={project}
            next={next}
            loaded={state.loaded}
            hero
            actionRef={props.actionRef}
            tutorReady={props.tutorReady}
            onHeldBack={props.onHeldBack}
          />
        )}
        {(next.kind !== "open" || lastResult) && (
          <Link
            className="flex items-center gap-2 rounded-lg px-2 py-2 text-sm font-medium text-muted-foreground hover:text-foreground focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
            to="/notebook/$environmentId/$projectId"
            params={destination}
          >
            View goal <ArrowRightIcon aria-hidden className="size-4" />
          </Link>
        )}
      </div>
    </article>
  );
}

/** A card appears once its goal's path has loaded and Today shows it, so none flashes and leaves. */
function GoalCard(props: GoalProps & StartGuard) {
  const { project } = props;
  const state = useGoalState(props);
  const { done, total } = state.progress;
  if (!state.loaded) return null;
  const facts = [
    total === 0 ? null : `${done} of ${total} topics`,
    state.studied,
    state.fading ? "Ready to review" : null,
  ].filter((fact) => fact !== null);
  return (
    <li className="flex min-w-0 flex-wrap items-center justify-between gap-3 border-b border-border/60 py-3">
      <div className="flex min-w-0 flex-col gap-1">
        <Link
          className="truncate font-semibold text-foreground underline-offset-2 hover:underline"
          to="/notebook/$environmentId/$projectId"
          params={{ environmentId: project.environmentId, projectId: project.id }}
        >
          {goalTitle(project)}
        </Link>
        <span className="text-muted-foreground text-sm text-pretty">{state.line}</span>
        <TutorStateLabel threads={state.listed} />
      </div>
      {state.notice === null ? null : <MapNotice key={state.notice.key} notice={state.notice} />}
      <div className="flex min-w-0 flex-wrap items-center gap-3 font-mono text-xs text-muted-foreground tabular-nums">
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
        await startLesson(project, next.topic).finally(() => setStarting(false));
      }}
    >
      {starting ? "Starting…" : "Continue"}
      {starting ? null : enter}
    </Button>
  );
}
