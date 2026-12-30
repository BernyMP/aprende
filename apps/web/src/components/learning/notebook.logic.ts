import type { EnvironmentThreadShell } from "@aprende/client-runtime/state/models";
import {
  calendarDaysBetween,
  isListedThreadLineage,
  type LearnerGoalKind,
  type LearningLessonTopic,
  type LearningOutlineOp,
  type LearningOutlineTopic,
  type LearningTopicReview,
  type LearningTopicStatus,
} from "@aprende/contracts";

/** What a topic row shows: a to-do topic with lessons is in progress. */
export type TopicProgress = LearningTopicStatus | "inProgress";

export const TOPIC_PROGRESS_LABEL: Record<TopicProgress, string> = {
  todo: "To do",
  inProgress: "In progress",
  learned: "Learned",
  known: "Known, not checked",
};

const STATUS_LABEL: Record<LearningTopicStatus, string> = {
  todo: "to do",
  learned: "learned",
  known: "known",
};

export function topicProgress(
  topic: LearningOutlineTopic,
  startedTopicIds: ReadonlySet<string>,
): TopicProgress {
  return topic.status === "todo" && startedTopicIds.has(topic.id) ? "inProgress" : topic.status;
}

const quoted = (titles: ReadonlyMap<string, string>, id: string) => {
  const title = titles.get(id);
  return title === undefined ? "a topic that is gone" : `“${title}”`;
};

const placement = (
  titles: ReadonlyMap<string, string>,
  after: string | null | undefined,
  preposition: "at" | "to",
) =>
  after === undefined
    ? `${preposition} the end`
    : after === null
      ? `${preposition} the start`
      : `after ${quoted(titles, after)}`;

/** One line the learner reads for a suggested outline change. */
export function describeOutlineOp(
  op: LearningOutlineOp,
  titles: ReadonlyMap<string, string>,
): string {
  switch (op.type) {
    case "add":
      return `Add “${op.title}” ${placement(titles, op.after, "at")}`;
    case "rename":
      return `Rename ${quoted(titles, op.topicId)} to “${op.title}”`;
    case "move":
      return `Move ${quoted(titles, op.topicId)} ${placement(titles, op.after, "to")}`;
    case "remove":
      return `Remove ${quoted(titles, op.topicId)}`;
    case "setStatus":
      return `Mark ${quoted(titles, op.topicId)} as ${STATUS_LABEL[op.status]}`;
  }
}

/** The topic to study next: the first one in progress, else the first one not started. */
export function nextTopic(
  topics: ReadonlyArray<LearningOutlineTopic>,
  startedTopicIds: ReadonlySet<string>,
): LearningOutlineTopic | undefined {
  const todo = topics.filter((topic) => topic.status === "todo");
  return todo.find((topic) => startedTopicIds.has(topic.id)) ?? todo[0];
}

const isListedLesson = (
  thread: Pick<EnvironmentThreadShell, "archivedAt" | "deletedAt" | "lineage">,
) =>
  thread.archivedAt === null && thread.deletedAt === null && isListedThreadLineage(thread.lineage);

/** The notebook to pick up from: the first, of notebooks given most recent first, with a lesson still listed. */
export function notebookToResume<Notebook>(
  notebooks: ReadonlyArray<Notebook>,
  threadsOf: (
    notebook: Notebook,
  ) => ReadonlyArray<Pick<EnvironmentThreadShell, "archivedAt" | "deletedAt" | "lineage">>,
): Notebook | undefined {
  return notebooks.find((notebook) => threadsOf(notebook).some(isListedLesson));
}

/**
 * The quick questions the learner is still using, latest first. A settled one is done: the
 * learner dismissed it, or left it alone for a day.
 */
export function listedQuickQuestions<
  Thread extends Pick<
    EnvironmentThreadShell,
    "archivedAt" | "deletedAt" | "lineage" | "settledOverride" | "latestUserMessageAt" | "createdAt"
  >,
>(threads: ReadonlyArray<Thread>, isQuickQuestion: (thread: Thread) => boolean): Thread[] {
  const lastUsed = (thread: Thread) => thread.latestUserMessageAt ?? thread.createdAt;
  return threads
    .filter(
      (thread) =>
        isQuickQuestion(thread) && isListedLesson(thread) && thread.settledOverride !== "settled",
    )
    .toSorted((left, right) => lastUsed(right).localeCompare(lastUsed(left)));
}

/** The one thing a notebook card offers, so the home shows a next step instead of bookkeeping. */
export type NotebookNextStep =
  | { readonly kind: "review" }
  | {
      readonly kind: "resume";
      readonly lesson: EnvironmentThreadShell;
      readonly topic: LearningOutlineTopic | null;
    }
  | { readonly kind: "start"; readonly topic: LearningOutlineTopic }
  | { readonly kind: "firstLesson" }
  | { readonly kind: "done" };

/** Without topics, the latest lesson is where the tutor is still planning them. */
export function notebookNextStep(notebook: {
  readonly topics: ReadonlyArray<LearningOutlineTopic>;
  readonly hasProposal: boolean;
  readonly lessons: ReadonlyArray<EnvironmentThreadShell>;
  readonly topicOfLesson: ReadonlyMap<string, string>;
  readonly startedTopicIds: ReadonlySet<string>;
}): NotebookNextStep {
  const { topics, lessons } = notebook;
  if (topics.length === 0) {
    if (notebook.hasProposal) return { kind: "review" };
    const latest = lessons[0];
    return latest === undefined
      ? { kind: "firstLesson" }
      : { kind: "resume", lesson: latest, topic: null };
  }
  const topic = nextTopic(topics, notebook.startedTopicIds);
  if (topic === undefined) return { kind: "done" };
  const lesson = lessons.find((thread) => notebook.topicOfLesson.get(thread.id) === topic.id);
  return lesson === undefined ? { kind: "start", topic } : { kind: "resume", lesson, topic };
}

/** What a notebook card says about its next step. */
export function notebookStepLine(step: NotebookNextStep, unnamed: boolean): string {
  switch (step.kind) {
    case "review":
      return "The tutor suggested topics to study.";
    case "firstLesson":
      return "Start your first lesson.";
    case "done":
      return "Every topic is done.";
    case "start":
    case "resume":
      if (step.topic !== null) return `Next: ${step.topic.title}`;
      return unnamed ? "Still being set up." : "No topics yet.";
  }
}

export type HomePathState = "done" | "now" | "todo";

/** A notebook's topics as Home's path: what is behind the learner, where they are, what is ahead. */
export function homeTopicPath(
  topics: ReadonlyArray<LearningOutlineTopic>,
  currentTopicId: string | null,
): ReadonlyArray<{ readonly id: string; readonly title: string; readonly state: HomePathState }> {
  return topics.map((topic) => ({
    id: topic.id,
    title: topic.title,
    state: topic.status !== "todo" ? "done" : topic.id === currentTopicId ? "now" : "todo",
  }));
}

/** The greeting for an hour of the learner's local day. */
export function greeting(hour: number): string {
  if (hour < 12) return "Good morning";
  if (hour < 18) return "Good afternoon";
  return "Good evening";
}

export function buildLessonMessage(topic: LearningOutlineTopic, notebook: string): string {
  const lines = [`I want to learn “${topic.title}” next, in my ${notebook} notebook.`];
  if (topic.summary) lines.push("", topic.summary);
  return lines.join("\n");
}

/** What starting a new notebook asks the tutor for; the tutor takes it from there. */
export const NEW_NOTEBOOK_MESSAGE = "I want to start a new notebook.";

/** A new notebook's opening: what the learner typed, word for word, or the plain ask without it. */
export const newNotebookOpening = (topic: string | undefined): string =>
  topic === undefined || topic.trim() === "" ? NEW_NOTEBOOK_MESSAGE : topic;

/** Where `topicId` lands when it moves one place up or down, as a `move` op's `after`. */
export function neighborPlacement(
  topics: ReadonlyArray<LearningOutlineTopic>,
  topicId: string,
  direction: "up" | "down",
): string | null | undefined {
  const index = topics.findIndex((topic) => topic.id === topicId);
  if (index === -1) return undefined;
  if (direction === "up") {
    if (index === 0) return undefined;
    return index === 1 ? null : topics[index - 2]!.id;
  }
  return index === topics.length - 1 ? undefined : topics[index + 1]!.id;
}

/**
 * A notebook's lessons: its listed, unarchived threads, newest first, with their topic links.
 * Only lessons that exist count as started, so a start that failed leaves no topic in progress.
 */
export function notebookLessons(
  threads: ReadonlyArray<EnvironmentThreadShell>,
  notebook: {
    readonly environmentId: string;
    readonly projectId: string;
    readonly links: ReadonlyArray<LearningLessonTopic>;
  },
) {
  const lessons = threads
    .filter(
      (thread) =>
        thread.environmentId === notebook.environmentId &&
        thread.projectId === notebook.projectId &&
        isListedLesson(thread),
    )
    .toSorted((left, right) => right.createdAt.localeCompare(left.createdAt));
  const topicOfLesson: ReadonlyMap<string, string> = new Map(
    notebook.links.map((link) => [link.threadId, link.topicId]),
  );
  const startedTopicIds: ReadonlySet<string> = new Set(
    lessons.flatMap((thread) => {
      const topicId = topicOfLesson.get(thread.id);
      return topicId === undefined ? [] : [topicId];
    }),
  );
  return { lessons, topicOfLesson, startedTopicIds };
}

export const GOAL_KIND_LABEL: Record<LearnerGoalKind, string> = {
  understanding: "Deep understanding",
  exam: "Preparing for an exam",
  skill: "A skill to use",
  gist: "The gist",
};

/** How a topic's recorded ideas stand for review; null when no lesson recorded any. */
export type TopicFreshness = "fresh" | "fading" | "due" | "untested";

export const TOPIC_FRESHNESS_LABEL: Record<TopicFreshness, string> = {
  due: "Review due",
  fading: "Fading",
  untested: "Not reviewed yet",
  fresh: "Fresh",
};

export function topicFreshness(review: LearningTopicReview | undefined): TopicFreshness | null {
  if (review === undefined || review.propositions === 0) return null;
  if (review.due > 0) return "due";
  if (review.fading > 0) return "fading";
  return review.untested === review.propositions ? "untested" : "fresh";
}

/** The header's review count, in topics; null when nothing needs one. */
export function reviewSummary(reviews: ReadonlyArray<LearningTopicReview>): string | null {
  const states = reviews.map(topicFreshness);
  const due = states.filter((state) => state === "due").length;
  const fading = states.filter((state) => state === "fading").length;
  const parts = [
    ...(due > 0 ? [`${due} ${due === 1 ? "topic" : "topics"} due`] : []),
    ...(fading > 0 ? [`${fading} fading`] : []),
  ];
  return parts.length === 0 ? null : parts.join(" · ");
}

/** The learner's calendar day, YYYY-MM-DD. */
export const localDay = (date: Date) =>
  [date.getFullYear(), date.getMonth() + 1, date.getDate()]
    .map((part) => String(part).padStart(2, "0"))
    .join("-");

export type ExamState =
  | { readonly kind: "upcoming"; readonly daysLeft: number }
  | { readonly kind: "today" }
  | { readonly kind: "passed" };

export function examState(examDate: string, today: string): ExamState {
  const daysLeft = calendarDaysBetween(today, examDate);
  return daysLeft > 0
    ? { kind: "upcoming", daysLeft }
    : daysLeft === 0
      ? { kind: "today" }
      : { kind: "passed" };
}
