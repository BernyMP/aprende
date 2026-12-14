import { scopeProjectRef } from "@aprende/client-runtime/environment";
import type { EnvironmentThreadShell } from "@aprende/client-runtime/state/models";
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
  BookOpenIcon,
  ChevronRightIcon,
  CircleCheckIcon,
  CircleDashedIcon,
  CircleDotIcon,
  CircleIcon,
  EllipsisIcon,
  ListTreeIcon,
  SquarePenIcon,
} from "lucide-react";
import { useState } from "react";

import { requestConfirmDialog } from "~/confirmDialog";
import { isElectron } from "~/env";
import { useNewThreadHandler } from "~/hooks/useHandleNewThread";
import { cn } from "~/lib/utils";
import { useProject, useThreadShells } from "~/state/entities";
import { serverEnvironment } from "~/state/server";
import { useAtomCommand } from "~/state/use-atom-command";

import { ProjectFavicon } from "../ProjectFavicon";
import { Button } from "../ui/button";
import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from "../ui/collapsible";
import { Dialog, DialogPanel, DialogPopup, DialogTitle } from "../ui/dialog";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "../ui/empty";
import { Input } from "../ui/input";
import {
  Menu,
  MenuGroupLabel,
  MenuItem,
  MenuPopup,
  MenuRadioGroup,
  MenuRadioItem,
  MenuSeparator,
  MenuTrigger,
} from "../ui/menu";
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

const NO_TOPIC = "none";

const shortDate = (iso: string) =>
  new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric" });

export function NotebookPage(props: {
  readonly environmentId: EnvironmentId;
  readonly projectId: ProjectId;
}) {
  const project = useProject(scopeProjectRef(props.environmentId, props.projectId));
  const notebook = useNotebook(props.environmentId, props.projectId);

  return (
    <SidebarInset className="h-dvh min-h-0 overflow-hidden overscroll-y-none">
      <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-x-hidden bg-background">
        <WorkspacePageHeader electron={isElectron} className="border-b border-border">
          <WorkspaceBreadcrumb ariaLabel="Notebook breadcrumb" className="min-w-0 flex-1">
            <WorkspaceBreadcrumbItem className="shrink-0">
              <Link
                to="/"
                className="rounded-sm text-muted-foreground transition-colors hover:text-foreground"
              >
                <WorkspaceBreadcrumbText>Notebooks</WorkspaceBreadcrumbText>
              </Link>
            </WorkspaceBreadcrumbItem>
            <WorkspaceBreadcrumbSeparator>
              <WorkspaceBreadcrumbText>/</WorkspaceBreadcrumbText>
            </WorkspaceBreadcrumbSeparator>
            <WorkspaceBreadcrumbItem current className="min-w-0 gap-1.5">
              {project !== null ? (
                <ProjectFavicon project={project} className="size-4 shrink-0" />
              ) : null}
              <WorkspaceBreadcrumbText className="font-medium text-foreground">
                {project?.title ?? "Notebook"}
              </WorkspaceBreadcrumbText>
            </WorkspaceBreadcrumbItem>
          </WorkspaceBreadcrumb>
        </WorkspacePageHeader>
        {project?.isScratch ? (
          <p className="px-6 py-4 text-muted-foreground text-sm">
            These lessons are not in a notebook, so they have no outline.
          </p>
        ) : project !== null && notebook !== null ? (
          <NotebookBody project={project} notebook={notebook} />
        ) : (
          <p className="px-6 py-4 text-muted-foreground text-sm">
            {project === null ? "This notebook is not on this machine." : "Loading…"}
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
    label: "change your outline",
    reportFailure: false,
  });
  const setLessonTopic = useAtomCommand(serverEnvironment.setLessonTopic, {
    label: "file the lesson under a topic",
    reportFailure: false,
  });
  const setNotebookGoal = useAtomCommand(serverEnvironment.setNotebookGoal, {
    label: "save the notebook's goal",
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
  const latestLessonOf = (topicId: string) =>
    lessons.find((thread) => topicOfLesson.get(thread.id) === topicId);

  const edit = async (ops: ReadonlyArray<LearningOutlineOp>) => {
    const result = await editOutline({ environmentId, input: { projectId: project.id, ops } });
    return reportNotebookResult(result, "Could not change your outline");
  };

  const startLesson = async (topic: LearningOutlineTopic) => {
    setStarting(true);
    await startLessonOn(project, topic);
    setStarting(false);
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
        `Remove “${topic.title}” from the outline?\nIts lessons stay in this notebook.`,
      )) ?? true;
    if (confirmed) await edit([{ type: "remove", topicId: topic.id }]);
  };

  const relink = async (thread: EnvironmentThreadShell, topicId: string | null) =>
    reportNotebookResult(
      await setLessonTopic({
        environmentId,
        input: { projectId: project.id, threadId: thread.id, topicId },
      }),
      "Could not move the lesson",
    );
  const lessonProps = {
    topics,
    topicOfLesson,
    onRelink: (thread: EnvironmentThreadShell, topicId: string | null) =>
      void relink(thread, topicId),
  };

  const step = notebookNextStep({
    topics,
    hasProposal: notebook.proposal !== null,
    lessons,
    topicOfLesson,
    startedTopicIds,
  });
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
      <div className="flex flex-wrap items-center gap-2 border-b border-border px-4 py-3 sm:px-6">
        <span className="min-w-0 flex-1 text-muted-foreground text-sm">
          {topics.length === 0
            ? "No outline yet"
            : [
                `${counts.learned} learned`,
                ...(counts.known > 0 ? [`${counts.known} known`] : []),
                `${remaining} to go`,
                ...(reviews === null ? [] : [reviews]),
              ].join(" · ")}
        </span>
        {dueHere === undefined ? null : (
          <ReviewButton project={project} batch={dueHere.batch} size="sm">
            {reviewIdeasLabel(dueHere.due)}
          </ReviewButton>
        )}
        {step.kind === "resume" ? (
          <Button
            size="sm"
            render={
              <Link
                to="/$environmentId/$threadId"
                params={{ environmentId, threadId: step.lesson.id }}
              />
            }
          >
            {step.topic !== null
              ? `Continue: ${step.topic.title}`
              : project.title === NEW_NOTEBOOK_TITLE
                ? "Continue setup"
                : "Continue"}
          </Button>
        ) : step.kind === "start" ? (
          <Button size="sm" disabled={starting} onClick={() => void startLesson(step.topic)}>
            {starting ? "Starting…" : `Start: ${step.topic.title}`}
          </Button>
        ) : step.kind === "review" ? null : (
          <Button
            size="sm"
            variant={step.kind === "firstLesson" ? "default" : "outline"}
            onClick={() => void handleNewThread(scopeProjectRef(environmentId, project.id))}
          >
            {step.kind === "firstLesson" ? "Start your first lesson" : "New lesson"}
          </Button>
        )}
      </div>
      <LiveNotebookGoal
        goal={notebook.goal}
        canEdit={canSetGoal}
        onSave={async (patch) =>
          reportNotebookResult(
            await setNotebookGoal({ environmentId, input: { projectId: project.id, ...patch } }),
            "Could not save the goal",
          )
        }
      />
      <div className="scrollbar-gutter-both min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto flex max-w-3xl flex-col gap-4 px-4 py-4 sm:px-6">
          {notebook.proposal !== null ? (
            <OutlineProposalCard proposal={notebook.proposal} environmentId={environmentId} />
          ) : null}
          {topics.length === 0 ? (
            <Empty size="compact">
              <EmptyHeader>
                <EmptyTitle>No outline yet</EmptyTitle>
                <EmptyDescription>
                  {lessons.length === 0
                    ? "Start a lesson and the tutor suggests an outline for this subject once it knows where you are. Or add topics yourself."
                    : "The tutor suggests an outline for this subject once it knows where you are. Or add topics yourself."}
                </EmptyDescription>
              </EmptyHeader>
            </Empty>
          ) : (
            <ol className="flex flex-col divide-y divide-border" aria-label="Outline">
              {topics.map((topic) => (
                <TopicRow
                  key={topic.id}
                  environmentId={environmentId}
                  topic={topic}
                  progress={topicProgress(topic, startedTopicIds)}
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
          {lessons.length > 0 ? <AllLessons lessons={lessons} lessonProps={lessonProps} /> : null}
        </div>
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
  "-mx-2 flex min-w-0 flex-1 gap-3 rounded-md px-2 py-3 text-start outline-none hover:bg-accent/50 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-64";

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
          <TopicTitleInput
            initial={topic.title}
            onDone={async (title) => {
              if (title !== null && title !== topic.title)
                await props.onEdit([{ type: "rename", topicId: topic.id, title }]);
              setRenaming(false);
            }}
          />
        ) : (
          <span className="font-medium text-foreground">
            <span className="sr-only">{action}: </span>
            {topic.title}
          </span>
        )}
        {topic.summary ? <span className="text-muted-foreground">{topic.summary}</span> : null}
        {topic.status === "known" ? (
          <span className="text-muted-foreground text-xs">Known, not checked by a lesson yet</span>
        ) : null}
        {props.freshness !== null ? (
          <span className={`text-xs ${FRESHNESS_CLASS[props.freshness]}`}>
            {TOPIC_FRESHNESS_LABEL[props.freshness]}
          </span>
        ) : null}
      </span>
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
          Field guide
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
                Start a new lesson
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
            Remove from outline
          </MenuItem>
        </MenuPopup>
      </Menu>
    </li>
  );
}

function TopicTitleInput(props: {
  readonly initial: string;
  readonly onDone: (title: string | null) => void;
}) {
  const [value, setValue] = useState(props.initial);
  const finish = (save: boolean) => props.onDone(save && value.trim() ? value.trim() : null);
  return (
    <Input
      autoFocus
      aria-label="Topic title"
      size="sm"
      value={value}
      onChange={(event) => setValue(event.target.value)}
      onBlur={() => finish(true)}
      onKeyDown={(event) => {
        if (event.nativeEvent.isComposing) return;
        if (event.key === "Enter") finish(true);
        else if (event.key === "Escape") finish(false);
      }}
    />
  );
}

function AddTopic(props: { readonly onAdd: (title: string) => Promise<boolean> }) {
  const [title, setTitle] = useState("");
  const [saving, setSaving] = useState(false);
  return (
    <form
      className="flex gap-2"
      onSubmit={async (event) => {
        event.preventDefault();
        if (!title.trim() || saving) return;
        setSaving(true);
        if (await props.onAdd(title.trim())) setTitle("");
        setSaving(false);
      }}
    >
      <Input
        aria-label="New topic"
        className="flex-1"
        placeholder="Add a topic"
        size="sm"
        value={title}
        onChange={(event) => setTitle(event.target.value)}
      />
      <Button size="sm" type="submit" variant="outline" disabled={!title.trim() || saving}>
        Add
      </Button>
    </form>
  );
}

/** Every lesson in the notebook, folded away: topics are how a learner gets to one. */
function AllLessons(props: {
  readonly lessons: ReadonlyArray<EnvironmentThreadShell>;
  readonly lessonProps: LessonTopicProps;
}) {
  const [open, setOpen] = useState(false);
  return (
    <Collapsible open={open} onOpenChange={setOpen} className="mt-2">
      <CollapsibleTrigger className="flex items-center gap-1.5 rounded-sm font-medium text-muted-foreground text-xs uppercase tracking-wide outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring">
        <ChevronRightIcon
          aria-hidden
          className={cn(
            "size-3.5 shrink-0 transition-transform duration-150 motion-reduce:transition-none",
            open && "rotate-90",
          )}
        />
        All lessons ({props.lessons.length})
      </CollapsibleTrigger>
      <CollapsiblePanel>
        <ul className="flex flex-col gap-1 pt-1.5 text-sm">
          {props.lessons.map((thread) => (
            <LessonLink key={thread.id} thread={thread} {...props.lessonProps} />
          ))}
        </ul>
      </CollapsiblePanel>
    </Collapsible>
  );
}

interface LessonTopicProps {
  readonly topics: ReadonlyArray<LearningOutlineTopic>;
  readonly topicOfLesson: ReadonlyMap<string, string>;
  readonly onRelink: (thread: EnvironmentThreadShell, topicId: string | null) => void;
}

function LessonLink(props: LessonTopicProps & { readonly thread: EnvironmentThreadShell }) {
  const { thread } = props;
  const linked = props.topicOfLesson.get(thread.id);
  const value =
    linked !== undefined && props.topics.some((topic) => topic.id === linked) ? linked : NO_TOPIC;
  return (
    <li className="group/lesson flex min-w-0 items-center gap-2 text-muted-foreground">
      <SquarePenIcon aria-hidden className="size-3 shrink-0" />
      <Link
        className="min-w-0 truncate text-foreground underline-offset-2 hover:underline"
        to="/$environmentId/$threadId"
        params={{ environmentId: thread.environmentId, threadId: thread.id }}
      >
        {thread.title}
      </Link>
      <span className="shrink-0 tabular-nums">{shortDate(thread.createdAt)}</span>
      {value === NO_TOPIC ? null : (
        <span className="min-w-0 shrink truncate">
          {props.topics.find((topic) => topic.id === value)?.title}
        </span>
      )}
      {props.topics.length > 0 ? (
        <Menu>
          <MenuTrigger
            render={
              <Button
                aria-label={`Topic for ${thread.title}`}
                size="icon-xs"
                variant="ghost-muted"
              />
            }
          >
            <ListTreeIcon />
          </MenuTrigger>
          <MenuPopup align="start">
            <MenuRadioGroup
              value={value}
              onValueChange={(next) => {
                if (typeof next === "string" && next !== value)
                  props.onRelink(thread, next === NO_TOPIC ? null : next);
              }}
            >
              <MenuGroupLabel>Lesson topic</MenuGroupLabel>
              {props.topics.map((topic) => (
                <MenuRadioItem key={topic.id} value={topic.id}>
                  {topic.title}
                </MenuRadioItem>
              ))}
              <MenuRadioItem value={NO_TOPIC}>No topic</MenuRadioItem>
            </MenuRadioGroup>
          </MenuPopup>
        </Menu>
      ) : null}
    </li>
  );
}
