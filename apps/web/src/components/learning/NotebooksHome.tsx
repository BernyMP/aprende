import { scopeProjectRef } from "@aprende/client-runtime/environment";
import type { EnvironmentThreadShell } from "@aprende/client-runtime/state/models";
import type { EnvironmentProject } from "@aprende/client-runtime/state/shell";
import { NEW_NOTEBOOK_TITLE } from "@aprende/contracts";
import { Link } from "@tanstack/react-router";
import { ArrowRightIcon, MessageSquareDashedIcon, PlusIcon } from "lucide-react";
import { useState } from "react";

import { isElectron } from "~/env";
import { useNewThreadHandler } from "~/hooks/useHandleNewThread";
import { useNowMinute } from "~/hooks/useNowMinute";
import { useScratchProject } from "~/hooks/useScratchProject";
import { cn } from "~/lib/utils";
import { workspaceAreaProps } from "~/lib/workspaceFocus";
import { usePrimaryEnvironmentId } from "~/state/environments";
import { formatRelativeTimeLabel } from "~/timestampFormat";

import { Button, type ButtonSize, type ButtonVariant } from "../ui/button";
import { SidebarInset } from "../ui/sidebar";
import { WorkspacePageHeader } from "../WorkspacePageHeader";
import {
  CountRing,
  enterDelay,
  Kicker,
  NotebookPlate,
  SHEET_CLASS,
  TutorStatusLine,
} from "./Folio";
import {
  HomeHeaderActions,
  HomeQuickQuestions,
  HomeStatusBar,
  TutorStateLabel,
} from "./HomeChrome";
import { ideasToReview } from "./knowledge.logic";
import { TodaysStudy } from "./TodaysStudy";
import { useNewNotebook } from "./useNewNotebook";
import {
  greeting,
  homeTopicPath,
  notebookLessons,
  notebookNextStep,
  notebookStepLine,
  notebookToResume,
  type NotebookNextStep,
} from "./notebook.logic";
import { useNotebook } from "./useNotebook";
import { useStartLesson } from "./useStartLesson";
import { useStudyToday } from "./useStudyToday";

const NO_THREADS: ReadonlyArray<EnvironmentThreadShell> = [];
const SECTION_HEADING_CLASS = "font-semibold font-ui text-kicker text-muted-foreground uppercase";

const notebookKey = (project: EnvironmentProject) => `${project.environmentId}:${project.id}`;

/**
 * Where aprende opens: the lesson to pick up, what is due today, the other notebooks, then the
 * quick questions still in use. It is also where search, Knowledge and Settings are found.
 */
export function NotebooksHome(props: {
  /** Most recently studied first. */
  readonly notebooks: ReadonlyArray<EnvironmentProject>;
  readonly threadsByNotebook: ReadonlyMap<string, ReadonlyArray<EnvironmentThreadShell>>;
  /** Latest first. */
  readonly quickQuestions: ReadonlyArray<EnvironmentThreadShell>;
}) {
  const contentArea = workspaceAreaProps("home", 1, "Home");
  const primaryEnvironmentId = usePrimaryEnvironmentId();
  const { scratchEnvironmentId, startScratchThread } = useScratchProject();
  const newNotebook = useNewNotebook();
  // The clock's minute is UTC; Date reads it back in the learner's own zone.
  const hour = new Date(`${useNowMinute()}:00Z`).getHours();
  const scratchTargetEnvironmentId = scratchEnvironmentId(primaryEnvironmentId);
  const threadsOf = (project: EnvironmentProject) =>
    props.threadsByNotebook.get(notebookKey(project)) ?? NO_THREADS;

  const recent = notebookToResume(props.notebooks, threadsOf);
  const others = props.notebooks.filter((project) => project !== recent);

  return (
    <SidebarInset
      {...contentArea}
      role="main"
      className="h-dvh min-h-0 overflow-hidden overscroll-y-none"
    >
      <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-x-hidden bg-background">
        <WorkspacePageHeader electron={isElectron} className="border-b border-border">
          <span className="text-sm font-medium text-foreground">Notebooks</span>
          <HomeHeaderActions />
        </WorkspacePageHeader>
        <div className="scrollbar-gutter-both min-h-0 flex-1 overflow-y-auto">
          <div className="mx-auto flex max-w-5xl flex-col gap-10 px-4 py-10 sm:px-8 sm:py-12">
            <header className="flex animate-enter flex-col gap-3">
              <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
                <Kicker>Learn anything hard, one step at a time</Kicker>
                <TutorStatusLine />
              </div>
              <h1 className="type-display text-balance text-display-lg text-foreground sm:text-display-xl">
                {recent === undefined ? (
                  <>
                    {greeting(hour)}. What will you <em>learn</em> next?
                  </>
                ) : (
                  <>
                    {greeting(hour)}, <em>one lesson</em> today.
                  </>
                )}
              </h1>
            </header>
            {recent === undefined ? null : (
              <TodayCard project={recent} threads={threadsOf(recent)} />
            )}
            <div className="animate-enter" style={enterDelay(3)}>
              <TodaysStudy notebooks={props.notebooks} headingClassName={SECTION_HEADING_CLASS} />
            </div>
            <section
              aria-labelledby="home-notebooks-heading"
              className="flex animate-enter flex-col gap-4"
              style={enterDelay(4)}
            >
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h2 id="home-notebooks-heading" className={SECTION_HEADING_CLASS}>
                  {recent === undefined ? "Your notebooks" : "Your other notebooks"}
                </h2>
                <div className="flex flex-wrap gap-2">
                  <Button variant="press-outline" size="sm" onClick={() => void newNotebook()}>
                    <PlusIcon />
                    New notebook
                  </Button>
                  {scratchTargetEnvironmentId === null ? null : (
                    <Button
                      size="sm"
                      variant="ghost-muted"
                      onClick={() => void startScratchThread(scratchTargetEnvironmentId)}
                    >
                      <MessageSquareDashedIcon />
                      Ask a quick question
                    </Button>
                  )}
                </div>
              </div>
              {others.length === 0 ? null : (
                <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                  {others.map((project) => (
                    <NotebookCard
                      key={notebookKey(project)}
                      project={project}
                      threads={threadsOf(project)}
                    />
                  ))}
                </ul>
              )}
            </section>
            <HomeQuickQuestions
              questions={props.quickQuestions}
              headingClassName={SECTION_HEADING_CLASS}
            />
          </div>
        </div>
        <HomeStatusBar />
      </div>
    </SidebarInset>
  );
}

/** A notebook's outline and lessons, reduced to what its card shows. */
function useNotebookState(
  project: EnvironmentProject,
  threads: ReadonlyArray<EnvironmentThreadShell>,
) {
  const notebook = useNotebook(project.environmentId, project.id);
  // Re-renders each minute so "2h ago" stays current.
  useNowMinute();
  const topics = notebook?.outline.topics ?? [];
  const lessonState = notebookLessons(threads, {
    environmentId: project.environmentId,
    projectId: project.id,
    links: notebook?.lessons ?? [],
  });
  const step = notebookNextStep({
    topics,
    hasProposal: notebook?.proposal != null,
    ...lessonState,
  });
  const lastStudied = lessonState.lessons
    .map((thread) => thread.latestUserMessageAt ?? thread.createdAt)
    .toSorted()
    .at(-1);
  return {
    notebook,
    topics,
    lessons: lessonState.lessons,
    startedTopicIds: lessonState.startedTopicIds,
    step,
    lastStudied,
    learned: topics.filter((topic) => topic.status === "learned").length,
    known: topics.filter((topic) => topic.status === "known").length,
    // The tutor names a notebook in its first lesson.
    unnamed: project.title === NEW_NOTEBOOK_TITLE,
  };
}

/** The lesson to pick up: the notebook studied last, its next topic and the path to it. */
function TodayCard(props: {
  readonly project: EnvironmentProject;
  readonly threads: ReadonlyArray<EnvironmentThreadShell>;
}) {
  const { project } = props;
  const state = useNotebookState(project, props.threads);
  const study = useStudyToday(usePrimaryEnvironmentId());
  const due = study?.notebooks.find((entry) => entry.projectId === project.id)?.due ?? 0;
  const { step, topics } = state;
  const topic = step.kind === "start" || step.kind === "resume" ? step.topic : null;
  const topicIndex = topic === null ? -1 : topics.findIndex((entry) => entry.id === topic.id);
  const path = homeTopicPath(topics, topic?.id ?? null);
  const notebookParams = { environmentId: project.environmentId, projectId: project.id };

  return (
    <>
      <article
        aria-labelledby="home-today-title"
        className={cn(
          SHEET_CLASS,
          "relative flex animate-enter flex-col gap-6 overflow-hidden p-6 sm:flex-row sm:items-center sm:p-8",
        )}
        style={enterDelay(1)}
      >
        <span aria-hidden className="absolute inset-y-6 left-0 w-1 rounded-r-full bg-info" />
        <div className="flex min-w-0 flex-1 flex-col gap-4">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <Kicker as="span" className="text-info">
              {topicIndex >= 0 ? `Today · Topic ${topicIndex + 1} of ${topics.length}` : "Today"}
            </Kicker>
            <Link
              className="min-w-0 truncate font-medium text-muted-foreground text-sm underline-offset-2 hover:text-foreground hover:underline"
              to="/notebook/$environmentId/$projectId"
              params={notebookParams}
            >
              {project.title}
            </Link>
            <TutorStateLabel threads={state.lessons} />
          </div>
          <h2
            id="home-today-title"
            className="type-display text-balance text-display-md text-foreground sm:text-display-lg"
          >
            {topic?.title ?? project.title}
          </h2>
          <p className="max-w-prose text-muted-foreground text-pretty">
            {state.notebook === null
              ? "Loading…"
              : topic?.summary !== undefined && topic.summary.trim().length > 0
                ? topic.summary
                : notebookStepLine(step, state.unnamed)}
          </p>
          <div className="flex flex-wrap items-center gap-x-6 gap-y-4 pt-1">
            {state.notebook === null ? null : (
              <NotebookAction project={project} step={step} unnamed={state.unnamed} hero />
            )}
            <div className="flex flex-wrap items-center gap-4">
              {topics.length === 0 ? null : (
                <span className="flex items-center gap-2.5 text-muted-foreground text-xs leading-tight">
                  <CountRing
                    done={state.learned}
                    total={topics.length}
                    label={`${state.learned} of ${topics.length} topics learned`}
                  />
                  <span aria-hidden>
                    of {topics.length} topics
                    <br />
                    learned
                  </span>
                </span>
              )}
              {due > 0 ? (
                <span className="rounded-full border border-wrong-pick/40 bg-wrong-pick-surface px-3 py-1 font-medium text-wrong-pick text-xs">
                  {ideasToReview(due)}
                </span>
              ) : state.lastStudied === undefined ? null : (
                <span className="text-muted-foreground text-xs">
                  Last studied {formatRelativeTimeLabel(state.lastStudied)}
                </span>
              )}
            </div>
          </div>
        </div>
        <NotebookPlate seed={project.id} className="w-full max-w-60 self-center max-sm:hidden" />
      </article>
      {path.length === 0 ? null : (
        <section
          aria-labelledby="home-path-heading"
          className="flex animate-enter flex-col gap-3"
          style={enterDelay(2)}
        >
          <div className="flex flex-wrap items-baseline justify-between gap-x-3">
            <h2 id="home-path-heading" className={SECTION_HEADING_CLASS}>
              Your path in {project.title}
            </h2>
            <span className="font-ui text-muted-foreground text-xs tabular-nums">
              {state.learned + state.known} of {topics.length} done
            </span>
          </div>
          <ol className="flex flex-wrap gap-x-2 gap-y-3">
            {path.map((entry) => (
              <li
                key={entry.id}
                className="flex min-w-0 shrink grow basis-28 flex-col gap-1.5"
                aria-current={entry.state === "now" ? "step" : undefined}
              >
                <span
                  aria-hidden
                  className={cn(
                    "h-1.5 rounded-full",
                    entry.state === "done"
                      ? "bg-correct"
                      : entry.state === "now"
                        ? "bg-info"
                        : "bg-border",
                  )}
                />
                <span
                  className={cn(
                    "truncate text-xs",
                    entry.state === "now" ? "font-medium text-foreground" : "text-muted-foreground",
                  )}
                >
                  <span className="sr-only">
                    {entry.state === "done" ? "Done: " : entry.state === "now" ? "Next: " : ""}
                  </span>
                  {entry.title}
                </span>
              </li>
            ))}
          </ol>
        </section>
      )}
    </>
  );
}

function NotebookCard(props: {
  readonly project: EnvironmentProject;
  readonly threads: ReadonlyArray<EnvironmentThreadShell>;
}) {
  const { project } = props;
  const state = useNotebookState(project, props.threads);
  const { topics } = state;

  return (
    <li className={cn(SHEET_CLASS, "flex min-w-0 flex-col gap-3 p-4 text-sm")}>
      <div className="flex min-w-0 items-start gap-3">
        <NotebookPlate seed={project.id} className="h-12 w-18" />
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <Link
            className="truncate font-display font-medium text-base text-foreground underline-offset-2 hover:underline"
            to="/notebook/$environmentId/$projectId"
            params={{ environmentId: project.environmentId, projectId: project.id }}
          >
            {project.title}
          </Link>
          <span className="flex min-w-0 items-center gap-2 text-muted-foreground text-xs">
            {state.lastStudied === undefined ? null : (
              <span className="shrink-0 tabular-nums">
                {formatRelativeTimeLabel(state.lastStudied)}
              </span>
            )}
            <TutorStateLabel threads={state.lessons} />
          </span>
        </div>
      </div>
      {state.notebook === null ? (
        <p className="text-muted-foreground">Loading…</p>
      ) : (
        <>
          {topics.length === 0 ? null : (
            <div className="flex items-center gap-2">
              <div
                className="h-1.5 flex-1 overflow-hidden rounded-full bg-muted"
                role="progressbar"
                aria-label={`${state.learned} of ${topics.length} topics learned`}
                aria-valuemin={0}
                aria-valuemax={topics.length}
                aria-valuenow={state.learned}
              >
                <div
                  className="h-full rounded-full bg-correct"
                  style={{ width: `${(state.learned / topics.length) * 100}%` }}
                />
              </div>
              <span className="font-ui text-muted-foreground text-xs tabular-nums">
                {state.learned}/{topics.length}
              </span>
            </div>
          )}
          {state.known > 0 ? (
            <p className="text-muted-foreground text-xs">{state.known} already known</p>
          ) : null}
          {state.notebook.proposal !== null && topics.length > 0 ? (
            <p className="text-muted-foreground text-xs">
              The tutor suggested a change to the topics.
            </p>
          ) : null}
          <div className="mt-auto flex min-w-0 items-center gap-2 pt-1">
            <span className="min-w-0 flex-1 truncate text-muted-foreground">
              {notebookStepLine(state.step, state.unnamed)}
            </span>
            <NotebookAction project={project} step={state.step} unnamed={state.unnamed} />
          </div>
        </>
      )}
    </li>
  );
}

/** The one action a notebook offers next. */
function NotebookAction(props: {
  readonly project: EnvironmentProject;
  readonly step: NotebookNextStep;
  readonly unnamed: boolean;
  readonly hero?: boolean;
}) {
  const { project, step } = props;
  const startLesson = useStartLesson();
  const handleNewThread = useNewThreadHandler();
  const [starting, setStarting] = useState(false);
  const size: ButtonSize = props.hero ? "hero" : "sm";
  const variant: ButtonVariant = props.hero ? "press" : "press-outline";
  const arrow = props.hero ? <ArrowRightIcon /> : null;
  const notebookParams = { environmentId: project.environmentId, projectId: project.id };

  if (step.kind === "review")
    return (
      <Button
        size={size}
        variant={variant}
        render={<Link to="/notebook/$environmentId/$projectId" params={notebookParams} />}
      >
        See suggestion
        {arrow}
      </Button>
    );
  if (step.kind === "firstLesson")
    return (
      <Button
        size={size}
        variant={variant}
        onClick={() => void handleNewThread(scopeProjectRef(project.environmentId, project.id))}
      >
        Start
        {arrow}
      </Button>
    );
  if (step.kind === "done")
    return (
      <Button
        size={size}
        variant="press-outline"
        render={<Link to="/notebook/$environmentId/$projectId" params={notebookParams} />}
      >
        Open
      </Button>
    );
  if (step.kind === "resume")
    return (
      <Button
        size={size}
        variant={variant}
        render={
          <Link
            to="/$environmentId/$threadId"
            params={{ environmentId: project.environmentId, threadId: step.lesson.id }}
          />
        }
      >
        {props.unnamed && step.topic === null
          ? "Continue setup"
          : props.hero
            ? "Continue lesson"
            : "Continue"}
        {arrow}
      </Button>
    );
  return (
    <Button
      size={size}
      variant={variant}
      disabled={starting}
      onClick={async () => {
        setStarting(true);
        await startLesson(project, step.topic);
        setStarting(false);
      }}
    >
      {starting ? "Starting…" : props.hero ? "Start lesson" : "Start"}
      {starting ? null : arrow}
    </Button>
  );
}
