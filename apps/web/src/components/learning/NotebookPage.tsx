import { scopeProjectRef } from "@aprende/client-runtime/environment";
import type { EnvironmentThreadShell } from "@aprende/client-runtime/state/models";
import { goalTitle } from "@aprende/client-runtime/state/projects";
import type { EnvironmentProject } from "@aprende/client-runtime/state/shell";
import {
  type EnvironmentId,
  type LearningFieldGuide,
  type LearningNotebook,
  type LearningOutlineOp,
  type LearningOutlineTopic,
  NEW_NOTEBOOK_TITLE,
  type ProjectId,
} from "@aprende/contracts";
import { useAtomValue } from "@effect/atom-react";
import { Link } from "@tanstack/react-router";
import {
  ArrowRightIcon,
  CheckIcon,
  CompassIcon,
  PlusIcon,
  BookOpenIcon,
  CircleCheckIcon,
  CircleDashedIcon,
  CircleDotIcon,
  CircleIcon,
  EllipsisIcon,
} from "lucide-react";
import { useState } from "react";

import { requestConfirmDialog } from "~/confirmDialog";
import { isElectron } from "~/env";
import { useNewThreadHandler } from "~/hooks/useHandleNewThread";
import { useProject, useThreadShells } from "~/state/entities";
import { serverEnvironment } from "~/state/server";
import { useAtomCommand } from "~/state/use-atom-command";

import { ProjectFavicon } from "../ProjectFavicon";
import { Button } from "../ui/button";
import { Dialog, DialogPanel, DialogPopup, DialogTitle } from "../ui/dialog";
import { Kicker, SHEET_CLASS } from "./Folio";
import { useLessonReturn } from "./useLessonReturn";
import { cn } from "~/lib/utils";
import { Input } from "../ui/input";
import { Menu, MenuItem, MenuPopup, MenuSeparator, MenuTrigger } from "../ui/menu";
import { SidebarInset } from "../ui/sidebar";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";
import {
  WorkspaceBreadcrumb,
  WorkspaceBreadcrumbItem,
  WorkspaceBreadcrumbSeparator,
  WorkspaceBreadcrumbText,
} from "../WorkspaceBreadcrumb";
import { WorkspacePageHeader } from "../WorkspacePageHeader";
import {
  TOPIC_FRESHNESS_LABEL,
  TOPIC_PROGRESS_LABEL,
  localDay,
  neighborPlacement,
  notebookLessons,
  notebookNextStep,
  reviewSummary,
  topicFreshness,
  topicProgress,
  type TopicFreshness,
  type TopicProgress,
} from "./notebook.logic";
import { buildFieldGuideRefreshMessage, FieldGuideCard } from "./FieldGuideCard";
import { ArchivedGoalNotice, GoalTitle, TitleInput } from "./goalActions";
import { NotebookGoalStrip } from "./NotebookGoal";
import { useNowMinute } from "~/hooks/useNowMinute";
import { OutlineProposalCard } from "./OutlineProposalCard";
import { reviewIdeasLabel } from "./knowledge.logic";
import { ReviewButton } from "./ReviewButton";
import { reportNotebookResult, useNotebook } from "./useNotebook";
import { useStartLesson } from "./useStartLesson";
import { useStartSession } from "./useStartSession";
import { useStudyToday } from "./useStudyToday";

const PROGRESS_ICON: Record<TopicProgress, typeof CircleIcon> = {
  todo: CircleIcon,
  inProgress: CircleDotIcon,
  learned: CircleCheckIcon,
  known: CircleDashedIcon,
};

// Accent only: a filled disc with a check, a ring with a dot, a faded ring.
const PROGRESS_ICON_CLASS: Record<TopicProgress, string> = {
  todo: "text-muted-foreground/55",
  inProgress: "text-primary [&>circle:last-child]:fill-primary [&>circle:last-child]:[r:3.5]",
  learned: "fill-primary text-primary [&>path]:fill-none [&>path]:stroke-primary-foreground",
  known: "text-muted-foreground",
};

// Due draws the eye; fading reads as plain ink; the rest stay quiet.
const FRESHNESS_CLASS: Record<TopicFreshness, string> = {
  due: "text-primary",
  fading: "text-foreground",
  untested: "text-muted-foreground",
  fresh: "text-muted-foreground",
};

export function NotebookPage(props: {
  readonly environmentId: EnvironmentId;
  readonly projectId: ProjectId;
}) {
  const project = useProject(scopeProjectRef(props.environmentId, props.projectId));
  const notebook = useNotebook(props.environmentId, props.projectId);

  return (
    <SidebarInset className="h-dvh min-h-0 overflow-hidden overscroll-y-none">
      <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-x-hidden bg-background">
        <WorkspacePageHeader electron={isElectron} className="bg-transparent!">
          <WorkspaceBreadcrumb ariaLabel="Goal navigation" className="min-w-0 flex-1">
            <WorkspaceBreadcrumbItem className="shrink-0">
              <Link
                to="/"
                className="rounded-sm text-muted-foreground transition-colors hover:text-foreground"
              >
                <WorkspaceBreadcrumbText>Home</WorkspaceBreadcrumbText>
              </Link>
            </WorkspaceBreadcrumbItem>
            <WorkspaceBreadcrumbSeparator>
              <WorkspaceBreadcrumbText>/</WorkspaceBreadcrumbText>
            </WorkspaceBreadcrumbSeparator>
            <WorkspaceBreadcrumbItem current className="min-w-0 gap-1.5">
              {project !== null ? (
                <ProjectFavicon project={project} className="size-4 shrink-0" />
              ) : null}
              {project === null ? (
                <WorkspaceBreadcrumbText className="text-base font-semibold text-foreground wrap-anywhere">
                  Goal
                </WorkspaceBreadcrumbText>
              ) : (
                <GoalTitle project={project} />
              )}
            </WorkspaceBreadcrumbItem>
          </WorkspaceBreadcrumb>
        </WorkspacePageHeader>
        {project?.isScratch ? (
          <p className="px-6 py-4 text-muted-foreground text-sm">
            Find your quick questions in{" "}
            <Link to="/history" className="underline">
              History
            </Link>
            .
          </p>
        ) : project !== null && notebook !== null ? (
          <>
            <ArchivedGoalNotice project={project} />
            <NotebookBody project={project} notebook={notebook} />
          </>
        ) : (
          <p className="px-6 py-4 text-muted-foreground text-sm">
            {project === null ? "This goal is unavailable on this machine." : "Loading…"}
          </p>
        )}
      </div>
    </SidebarInset>
  );
}

function NotebookBody(props: {
  readonly project: EnvironmentProject;
  readonly notebook: LearningNotebook;
}) {
  const { project, notebook } = props;
  const { topics } = notebook.outline;
  const environmentId = project.environmentId;
  const handleNewThread = useNewThreadHandler();
  const startLessonOn = useStartLesson();
  const startSession = useStartSession();
  const editOutline = useAtomCommand(serverEnvironment.editOutline, {
    label: "change your path",
    reportFailure: false,
  });
  const setLessonTopic = useAtomCommand(serverEnvironment.setLessonTopic, {
    label: "start a review on this topic",
    reportFailure: false,
  });
  const setNotebookGoal = useAtomCommand(serverEnvironment.setNotebookGoal, {
    label: "save your goal",
    reportFailure: false,
  });
  const canSetGoal = useAtomValue(serverEnvironment.setNotebookGoal.permissionAtom(environmentId));
  const [starting, setStarting] = useState(false);
  const [activeGuide, setActiveGuide] = useState<LearningFieldGuide | null>(null);
  const dueHere = useStudyToday(environmentId)?.notebooks.find(
    (entry) => entry.projectId === project.id,
  );

  const { lessons, topicOfLesson, startedTopicIds } = notebookLessons(useThreadShells(), {
    environmentId,
    projectId: project.id,
    links: notebook.lessons,
  });
  const edit = async (ops: ReadonlyArray<LearningOutlineOp>) => {
    const result = await editOutline({ environmentId, input: { projectId: project.id, ops } });
    return reportNotebookResult(result, "Could not change your path");
  };

  const startLesson = async (topic: LearningOutlineTopic) => {
    if (starting) return;
    setStarting(true);
    await startLessonOn(project, topic).finally(() => setStarting(false));
  };

  const refreshGuide = async (guide: LearningFieldGuide) => {
    const topicId = guide.topicId;
    const started = await startSession(project, {
      title: `60s Refresh: ${guide.title}`,
      text: buildFieldGuideRefreshMessage(guide),
      failureTitle: "Could not start the refresh",
      ...(topicId !== null
        ? {
            beforeStart: async (threadId) =>
              reportNotebookResult(
                await setLessonTopic({
                  environmentId,
                  input: { projectId: project.id, threadId, topicId },
                }),
                "Could not start the refresh",
              ),
          }
        : {}),
    });
    if (started) setActiveGuide(null);
  };

  const removeTopic = async (topic: LearningOutlineTopic) => {
    const confirmed =
      (await requestConfirmDialog(
        `Remove “${topic.title}” from your path?\nYou can still find its sessions in History.`,
      )) ?? true;
    if (confirmed) await edit([{ type: "remove", topicId: topic.id }]);
  };

  const suggested = notebookNextStep({
    topics,
    hasProposal: notebook.proposal !== null,
    lessons,
    topicOfLesson,
    startedTopicIds,
  });
  const { step, preview, lastResult, resultTitle, movedAhead, originalTopic, interruptedTitle } =
    useLessonReturn(environmentId, lessons[0], suggested);
  const latestLessonOf = (topicId: string) =>
    lessons.find(
      (thread) =>
        (movedAhead && thread.id === lessons[0]?.id
          ? originalTopic
          : topicOfLesson.get(thread.id)) === topicId,
    );
  const title = goalTitle(project);
  const startFirst = async () => {
    if (starting) return;
    setStarting(true);
    const launch =
      project.title === NEW_NOTEBOOK_TITLE
        ? handleNewThread(scopeProjectRef(environmentId, project.id))
        : startSession(project, {
            title,
            text: notebook.goal.goalText ?? title,
            failureTitle: "Could not start your lesson",
          });
    await Promise.resolve(launch).finally(() => setStarting(false));
  };
  const counts = {
    learned: topics.filter((topic) => topic.status === "learned").length,
    known: topics.filter((topic) => topic.status === "known").length,
  };
  const remaining = topics.length - counts.learned - counts.known;
  const reviewOf = new Map(notebook.topicReviews.map((review) => [review.topicId, review]));
  const reviews = reviewSummary(notebook.topicReviews);
  const guideByTopicId = new Map<string, LearningFieldGuide>();
  for (const guide of notebook.fieldGuides ?? []) {
    if (guide.topicId === null) continue;
    const existing = guideByTopicId.get(guide.topicId);
    if (existing === undefined || guide.updatedAt > existing.updatedAt) {
      guideByTopicId.set(guide.topicId, guide);
    }
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="scrollbar-gutter-both min-h-0 flex-1 overflow-y-auto">
        <main className="mx-auto flex w-full max-w-[54rem] flex-col gap-7 px-5 py-8 sm:px-8 sm:py-12">
          <header className="flex min-w-0 flex-col gap-2">
            <h1 className="type-display text-display-md text-balance wrap-anywhere sm:text-display-lg">
              {title}
            </h1>
            <LiveNotebookGoal
              goal={notebook.goal}
              canEdit={canSetGoal}
              onSave={async (patch) =>
                reportNotebookResult(
                  await setNotebookGoal({
                    environmentId,
                    input: { projectId: project.id, ...patch },
                  }),
                  "Could not save the goal",
                )
              }
            />
          </header>
          {step.kind !== "review" && (
            <section
              className={cn(SHEET_CLASS, "flex min-w-0 flex-col gap-4 p-5 sm:p-7")}
              aria-label="Next step"
            >
              <Kicker className="flex items-center gap-2 text-emphasis">
                <CompassIcon aria-hidden className="size-4" />
                {step.kind === "resume"
                  ? "Pick up where you left off"
                  : step.kind === "start"
                    ? "Next up"
                    : step.kind === "done"
                      ? "Path complete"
                      : "Get started"}
              </Kicker>
              <div className="flex min-w-0 flex-col gap-2">
                <h2 className="type-display text-display-md text-balance wrap-anywhere">
                  {step.kind === "start" || step.kind === "resume"
                    ? (step.topic?.title ?? interruptedTitle ?? "Your first exercise")
                    : step.kind === "done"
                      ? (resultTitle ?? "You’ve reached the end of your path")
                      : "Start with one exercise"}
                </h2>
                {preview && (
                  <p className="line-clamp-3 font-reading text-base leading-relaxed wrap-anywhere text-muted-foreground">
                    {preview}
                  </p>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-x-5 gap-y-3 pt-1">
                {step.kind === "resume" ? (
                  <Button
                    size="hero"
                    variant="press"
                    render={
                      <Link
                        to="/$environmentId/$threadId"
                        params={{ environmentId, threadId: step.lesson.id }}
                      />
                    }
                  >
                    Continue <ArrowRightIcon aria-hidden />
                  </Button>
                ) : step.kind === "start" ? (
                  <Button
                    size="hero"
                    variant="press"
                    disabled={starting}
                    onClick={() => void startLesson(step.topic)}
                  >
                    {starting ? "Starting…" : "Start lesson"} <ArrowRightIcon aria-hidden />
                  </Button>
                ) : step.kind === "firstLesson" ? (
                  <Button
                    size="hero"
                    variant="press"
                    disabled={starting}
                    onClick={() => void startFirst()}
                  >
                    {starting ? "Starting…" : "Start learning"} <ArrowRightIcon aria-hidden />
                  </Button>
                ) : (
                  lastResult && (
                    <Button
                      size="hero"
                      variant="press"
                      render={<Link to="/$environmentId/$threadId" params={lastResult} />}
                    >
                      Revisit your solution
                    </Button>
                  )
                )}
                {lastResult && resultTitle && step.kind !== "done" && (
                  <Link
                    to="/$environmentId/$threadId"
                    params={lastResult}
                    className="flex min-w-0 items-center gap-2 rounded-md text-sm text-muted-foreground hover:text-foreground hover:underline"
                  >
                    <CheckIcon className="size-4 shrink-0 text-correct" aria-hidden />
                    <span className="line-clamp-2 wrap-anywhere">
                      Last solution · {resultTitle}
                    </span>
                  </Link>
                )}
                {step.kind === "done" && (
                  <Button
                    size="lg"
                    variant={lastResult ? "ghost" : "press"}
                    onClick={() => void handleNewThread(scopeProjectRef(environmentId, project.id))}
                  >
                    New lesson
                  </Button>
                )}
              </div>
            </section>
          )}
          {notebook.proposal !== null ? (
            <OutlineProposalCard proposal={notebook.proposal} environmentId={environmentId} />
          ) : null}
          <section className="flex min-w-0 flex-col gap-3" aria-labelledby="path-heading">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex min-w-0 flex-col gap-1.5">
                <h2 id="path-heading" className="type-display text-display-sm">
                  Your path
                </h2>
                <p className="text-sm text-muted-foreground">
                  {topics.length === 0
                    ? "Your tutor will build a path from your answers. You can add your own topics too."
                    : [
                        `${counts.learned} learned`,
                        ...(counts.known > 0 ? [`${counts.known} known`] : []),
                        `${remaining} to go`,
                        ...(reviews === null ? [] : [reviews]),
                      ].join(" · ")}
                </p>
              </div>
              {dueHere && dueHere.due > 0 && (
                <ReviewButton project={project} batch={dueHere.batch} size="sm">
                  {reviewIdeasLabel(dueHere.due)}
                </ReviewButton>
              )}
            </div>
            {topics.length > 0 && (
              <ol className="flex flex-col divide-y divide-border" aria-label="Your path">
                {topics.map((topic) => (
                  <TopicRow
                    key={topic.id}
                    environmentId={environmentId}
                    topic={topic}
                    progress={
                      movedAhead?.id === topic.id && !latestLessonOf(topic.id)
                        ? "todo"
                        : topicProgress(topic, startedTopicIds)
                    }
                    freshness={topicFreshness(reviewOf.get(topic.id))}
                    latestLesson={latestLessonOf(topic.id)}
                    canMoveUp={neighborPlacement(topics, topic.id, "up") !== undefined}
                    canMoveDown={neighborPlacement(topics, topic.id, "down") !== undefined}
                    hasFieldGuide={guideByTopicId.has(topic.id)}
                    onOpenFieldGuide={() => setActiveGuide(guideByTopicId.get(topic.id) ?? null)}
                    starting={starting}
                    onStart={() => void startLesson(topic)}
                    onEdit={edit}
                    onMove={(direction) => {
                      const after = neighborPlacement(topics, topic.id, direction);
                      if (after !== undefined)
                        void edit([{ type: "move", topicId: topic.id, after }]);
                    }}
                    onRemove={() => void removeTopic(topic)}
                  />
                ))}
              </ol>
            )}
            <AddTopic onAdd={(title) => edit([{ type: "add", title }])} />
          </section>
        </main>
      </div>
      <Dialog
        open={activeGuide !== null}
        onOpenChange={(open) => {
          if (!open) setActiveGuide(null);
        }}
      >
        <DialogPopup className="max-w-2xl">
          {activeGuide !== null ? (
            <>
              <DialogTitle className="sr-only">{activeGuide.title}</DialogTitle>
              <DialogPanel>
                <FieldGuideCard
                  guide={activeGuide}
                  environmentId={environmentId}
                  markdownCwd={project.workspaceRoot}
                  onRefresh={() => refreshGuide(activeGuide)}
                />
              </DialogPanel>
            </>
          ) : null}
        </DialogPopup>
      </Dialog>
    </div>
  );
}

/** The goal strip on the learner's current day, so days left stay true past midnight. */
function LiveNotebookGoal(props: Omit<Parameters<typeof NotebookGoalStrip>[0], "today">) {
  const nowMinute = useNowMinute();
  return <NotebookGoalStrip {...props} today={localDay(new Date(`${nowMinute}Z`))} />;
}

const TOPIC_ROW_CLASS =
  "group -mx-2 flex min-w-0 flex-1 gap-3 rounded-xl px-2 py-4 text-start outline-none hover:bg-accent/50 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-64";

/** A topic in the outline. The row starts, continues or revisits it; its menu does the rest. */
export function TopicRow(props: {
  readonly environmentId: EnvironmentId;
  readonly topic: LearningOutlineTopic;
  readonly progress: TopicProgress;
  readonly freshness: TopicFreshness | null;
  /** The lesson the row returns to; without one, the row starts a lesson. */
  readonly latestLesson: EnvironmentThreadShell | undefined;
  readonly canMoveUp: boolean;
  readonly canMoveDown: boolean;
  readonly hasFieldGuide?: boolean;
  readonly onOpenFieldGuide?: () => void;
  readonly starting: boolean;
  readonly onStart: () => void;
  readonly onEdit: (ops: ReadonlyArray<LearningOutlineOp>) => Promise<boolean>;
  readonly onMove: (direction: "up" | "down") => void;
  readonly onRemove: () => void;
}) {
  const { topic, latestLesson } = props;
  const [renaming, setRenaming] = useState(false);
  const Icon = PROGRESS_ICON[props.progress];
  const markAs = (status: LearningOutlineTopic["status"]) =>
    void props.onEdit([{ type: "setStatus", topicId: topic.id, status }]);
  const action =
    latestLesson === undefined ? "Start" : topic.status === "todo" ? "Continue" : "Revisit";

  const content = (
    <>
      <Tooltip>
        <TooltipTrigger
          render={
            <span className="mt-0.5 shrink-0" aria-label={TOPIC_PROGRESS_LABEL[props.progress]} />
          }
        >
          <Icon aria-hidden className={`size-4 ${PROGRESS_ICON_CLASS[props.progress]}`} />
        </TooltipTrigger>
        <TooltipPopup side="top">{TOPIC_PROGRESS_LABEL[props.progress]}</TooltipPopup>
      </Tooltip>
      <span className="flex min-w-0 flex-1 flex-col gap-1 text-sm">
        {renaming ? (
          <TitleInput
            label="Topic title"
            initial={topic.title}
            onDone={async (title) => {
              if (title !== null && title !== topic.title)
                await props.onEdit([{ type: "rename", topicId: topic.id, title }]);
              setRenaming(false);
            }}
          />
        ) : (
          <span className="text-base font-semibold text-foreground wrap-anywhere">
            <span className="sr-only">{action}: </span>
            {topic.title}
          </span>
        )}
        {topic.summary ? (
          <span className="text-muted-foreground text-pretty wrap-anywhere">{topic.summary}</span>
        ) : null}
        {topic.status === "known" ? (
          <span className="text-muted-foreground text-xs">Waiting for a check</span>
        ) : null}
        {props.freshness !== null ? (
          <span className={`text-xs ${FRESHNESS_CLASS[props.freshness]}`}>
            {TOPIC_FRESHNESS_LABEL[props.freshness]}
          </span>
        ) : null}
      </span>
      {!renaming && (
        <span
          aria-hidden
          className="mt-0.5 hidden shrink-0 items-center gap-1.5 text-sm font-medium text-muted-foreground group-hover:text-foreground group-focus-visible:text-foreground sm:flex"
        >
          {action} <ArrowRightIcon className="size-3.5" />
        </span>
      )}
    </>
  );

  return (
    <li className="flex items-start gap-1">
      {renaming ? (
        <div className="flex min-w-0 flex-1 gap-3 py-3">{content}</div>
      ) : latestLesson === undefined ? (
        <button
          type="button"
          className={TOPIC_ROW_CLASS}
          disabled={props.starting}
          onClick={props.onStart}
        >
          {content}
        </button>
      ) : (
        <Link
          className={TOPIC_ROW_CLASS}
          to="/$environmentId/$threadId"
          params={{ environmentId: props.environmentId, threadId: latestLesson.id }}
        >
          {content}
        </Link>
      )}
      {props.hasFieldGuide && props.onOpenFieldGuide !== undefined ? (
        <Button
          className="mt-2.5 shrink-0"
          size="xs"
          variant="ghost-muted"
          onClick={props.onOpenFieldGuide}
        >
          <BookOpenIcon />
          Takeaways
        </Button>
      ) : null}
      <Menu>
        <MenuTrigger
          render={
            <Button
              aria-label={`More for ${topic.title}`}
              className="mt-2.5 shrink-0"
              size="icon-xs"
              variant="ghost-muted"
            />
          }
        >
          <EllipsisIcon />
        </MenuTrigger>
        <MenuPopup align="end">
          {latestLesson === undefined ? null : (
            <>
              <MenuItem disabled={props.starting} onClick={props.onStart}>
                Start a new session
              </MenuItem>
              <MenuSeparator />
            </>
          )}
          <MenuItem onClick={() => setRenaming(true)}>Rename</MenuItem>
          <MenuItem disabled={!props.canMoveUp} onClick={() => props.onMove("up")}>
            Move up
          </MenuItem>
          <MenuItem disabled={!props.canMoveDown} onClick={() => props.onMove("down")}>
            Move down
          </MenuItem>
          <MenuSeparator />
          {topic.status === "known" || topic.status === "learned" ? (
            <MenuItem onClick={() => markAs("todo")}>Mark as to do</MenuItem>
          ) : (
            <MenuItem onClick={() => markAs("known")}>I already know this</MenuItem>
          )}
          <MenuSeparator />
          <MenuItem variant="destructive" onClick={props.onRemove}>
            Remove from map
          </MenuItem>
        </MenuPopup>
      </Menu>
    </li>
  );
}

function AddTopic(props: { readonly onAdd: (title: string) => Promise<boolean> }) {
  const [title, setTitle] = useState("");
  const [saving, setSaving] = useState(false);
  const [adding, setAdding] = useState(false);
  if (!adding)
    return (
      <Button
        size="sm"
        className="self-start"
        variant="ghost-muted"
        onClick={() => setAdding(true)}
      >
        <PlusIcon aria-hidden /> Add a topic
      </Button>
    );
  return (
    <form
      onKeyDown={(event) => {
        if (event.key === "Escape" && !event.nativeEvent.isComposing && !saving) setAdding(false);
      }}
      className="flex gap-2"
      onSubmit={async (event) => {
        event.preventDefault();
        if (!title.trim() || saving) return;
        setSaving(true);
        if (await props.onAdd(title.trim()).finally(() => setSaving(false))) {
          setTitle("");
          setAdding(false);
        }
      }}
    >
      <Input
        autoFocus
        aria-label="New topic"
        className="flex-1"
        placeholder="Add a topic"
        size="sm"
        value={title}
        onChange={(event) => setTitle(event.target.value)}
      />
      <Button
        size="sm"
        type="button"
        variant="ghost-muted"
        disabled={saving}
        onClick={() => setAdding(false)}
      >
        Cancel
      </Button>
      <Button size="sm" type="submit" variant="outline" disabled={!title.trim() || saving}>
        Add
      </Button>
    </form>
  );
}
