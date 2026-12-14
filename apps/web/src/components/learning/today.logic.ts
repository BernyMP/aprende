import type { EnvironmentThreadShell } from "@aprende/client-runtime/state/models";
import type {
  LearningLessonTopic,
  LearningOutlineTopic,
  LearningStudyToday,
  LearningTopicReview,
} from "@aprende/contracts";

import { pathPlaceLabel, topicPlace } from "./lessonMap.logic";
import { isListedLesson, notebookLessons, topicFreshness } from "./notebook.logic";

type Session = EnvironmentThreadShell;

export const lastUsed = (session: Pick<Session, "latestUserMessageAt" | "createdAt">) =>
  session.latestUserMessageAt ?? session.createdAt;

/**
 * The goals Home shows, most recently studied first. A goal counts once the learner has said
 * something in one of its sessions, so a folder the app made by itself (a session nobody typed
 * in) is not one. A goal with no session to list was made on purpose: a folder opened as a goal,
 * a first start that failed, or one whose sessions were all archived. It counts from `madeAt`.
 */
export function goalsByRecency<Goal>(
  goals: ReadonlyArray<Goal>,
  sessionsOf: (
    goal: Goal,
  ) => ReadonlyArray<
    Pick<Session, "archivedAt" | "deletedAt" | "lineage" | "latestUserMessageAt" | "createdAt">
  >,
  madeAt: (goal: Goal) => string,
): ReadonlyArray<Goal> {
  return goals
    .flatMap((goal) => {
      const listed = sessionsOf(goal).filter(isListedLesson);
      if (listed.length === 0) return [{ goal, studied: madeAt(goal) }];
      const studied = listed
        .filter((session) => session.latestUserMessageAt !== null)
        .map(lastUsed)
        .toSorted()
        .at(-1);
      return studied === undefined ? [] : [{ goal, studied }];
    })
    .toSorted((left, right) => right.studied.localeCompare(left.studied))
    .map((entry) => entry.goal);
}

/** The one next thing a goal offers. */
export type GoalNext =
  | {
      readonly kind: "resume";
      readonly session: Session;
      readonly topic: LearningOutlineTopic | null;
    }
  | { readonly kind: "start"; readonly topic: LearningOutlineTopic }
  /** Nothing is left to start: every topic is done, or the goal has no session to return to. */
  | { readonly kind: "open" };

/**
 * What Continue does for a goal: return to the session in progress, else start the first topic
 * not yet begun. The session in progress is the unfinished topic touched last, or the goal's
 * first session while no topic has a session of its own: that is where its first steps are taught.
 */
export function goalNext(goal: {
  readonly environmentId: string;
  readonly projectId: string;
  readonly topics: ReadonlyArray<LearningOutlineTopic>;
  readonly links: ReadonlyArray<LearningLessonTopic>;
  readonly sessions: ReadonlyArray<Session>;
}): GoalNext {
  const { lessons, topicOfLesson } = notebookLessons(goal.sessions, goal);
  const recentFirst = lessons.toSorted((left, right) =>
    lastUsed(right).localeCompare(lastUsed(left)),
  );
  if (goal.topics.length === 0) {
    const session = recentFirst[0];
    return session === undefined ? { kind: "open" } : { kind: "resume", session, topic: null };
  }
  const todo = new Map(
    goal.topics.filter((topic) => topic.status === "todo").map((topic) => [topic.id, topic]),
  );
  for (const session of recentFirst) {
    const topic = todo.get(topicOfLesson.get(session.id) ?? "");
    if (topic !== undefined) return { kind: "resume", session, topic };
  }
  const first = todo.values().next().value;
  if (first === undefined) return { kind: "open" };
  const opening = lessons.toSorted((left, right) =>
    left.createdAt.localeCompare(right.createdAt),
  )[0];
  const untouched =
    todo.size === goal.topics.length && lessons.every((lesson) => !topicOfLesson.has(lesson.id));
  return untouched && opening !== undefined
    ? { kind: "resume", session: opening, topic: null }
    : { kind: "start", topic: first };
}

/** A goal with no map yet leaves Today this long after its last use: it was never really begun. */
const UNSTARTED_DAYS = 7;

/**
 * Whether Today shows a goal. One with a map always has a next thing, and so does one with no
 * session to list: it was made on purpose and waits for its first. Otherwise it is shown only
 * while its start is fresh and its session could run, so a start that died and a start the learner
 * walked away from do not sit on Today.
 */
export function goalOnToday(
  goal: {
    /** Topics, or a map waiting for the learner's look. */
    readonly hasMap: boolean;
    readonly sessions: ReadonlyArray<
      Pick<
        Session,
        "archivedAt" | "deletedAt" | "lineage" | "latestUserMessageAt" | "createdAt" | "runtime"
      >
    >;
  },
  nowMs: number,
): boolean {
  if (goal.hasMap) return true;
  const latest = goal.sessions
    .filter(isListedLesson)
    .toSorted((left, right) => lastUsed(right).localeCompare(lastUsed(left)))[0];
  if (latest === undefined) return true;
  // Out of usage is a wait, not a dead start.
  const died =
    latest.runtime?.status === "failed" && latest.runtime.lastErrorClass !== "usage_limit";
  return !died && nowMs - Date.parse(lastUsed(latest)) < UNSTARTED_DAYS * 24 * 60 * 60 * 1000;
}

/** A goal's next thing in a line, for where the goal's own title is the heading. */
export function goalNextLine(next: GoalNext, hasMap: boolean): string {
  switch (next.kind) {
    case "start":
      return `Next: ${next.topic.title}`;
    case "resume":
      if (next.topic !== null) return `Where you left off: ${next.topic.title}`;
      return hasMap
        ? "Where you left off: your first steps."
        : "Your first steps, and the path they build.";
    case "open":
      return hasMap ? "Every topic is done." : "Nothing started yet.";
  }
}

/**
 * The Continue card's words. The thing to do is the heading: a topic, with its goal and place
 * under it, or the goal itself when there is no topic to name (`goal` is then null).
 */
export function goalHeadline(
  next: GoalNext,
  goalTitle: string,
  topics: ReadonlyArray<LearningOutlineTopic>,
): {
  readonly kicker: string;
  readonly title: string;
  readonly goal: string | null;
  readonly detail: string;
} {
  const named = next.kind === "open" ? null : next.topic;
  if (named !== null) {
    const place = topicPlace(topics, named.id);
    return {
      kicker: next.kind === "resume" ? "Pick up where you left off" : "Next up",
      title: named.title,
      goal: goalTitle,
      detail: place === null ? goalNextLine(next, true) : pathPlaceLabel(place),
    };
  }
  return {
    kicker: next.kind === "resume" ? "Pick up where you left off" : "Up to date",
    title: goalTitle,
    goal: null,
    detail: goalNextLine(next, topics.length > 0),
  };
}

/** How many ideas Today offers for a quick check at once. */
const DUE_SHOWN = 3;

/**
 * The few ideas Today offers for a quick check: the most faded of each goal in turn, so one goal's
 * backlog does not crowd out the rest. `more` says others are due too; how many is never shown.
 */
export function dueToday(
  study: Pick<LearningStudyToday, "notebooks" | "loose">,
  titleOf: (projectId: string) => string | undefined,
) {
  const queues = study.notebooks.flatMap((entry) => {
    const goal = titleOf(entry.projectId);
    return goal === undefined
      ? []
      : [
          (entry.frontier ?? entry.batch).map((idea) => ({
            ...idea,
            goal,
            projectId: entry.projectId,
          })),
        ];
  });
  const ideas: Array<(typeof queues)[number][number]> = [];
  for (
    let round = 0;
    ideas.length < DUE_SHOWN && queues.some((queue) => round < queue.length);
    round++
  ) {
    for (const queue of queues) {
      const idea = queue[round];
      if (idea === undefined || ideas.length === DUE_SHOWN) continue;
      if (!ideas.some((shown) => shown.id === idea.id)) ideas.push(idea);
    }
  }
  const due = study.notebooks.reduce((sum, entry) => sum + entry.due, study.loose.due);
  return { ideas, more: due > ideas.length };
}

/** When a goal was last studied, as a day and never as a count of days away. */
export function lastStudiedLabel(studiedAt: string, today: Date): string {
  const studied = new Date(studiedAt);
  const startOf = (date: Date) => new Date(date.getFullYear(), date.getMonth(), date.getDate());
  const days = Math.round((startOf(today).getTime() - startOf(studied).getTime()) / 86_400_000);
  if (days <= 0) return "Today";
  if (days === 1) return "Yesterday";
  if (days < 7) return studied.toLocaleDateString("en", { weekday: "long" });
  return studied.toLocaleDateString("en", { month: "short", day: "numeric" });
}

/** The greeting for an hour of the learner's local day. */
export function greeting(hour: number): string {
  if (hour < 5) return "Good evening.";
  if (hour < 12) return "Good morning.";
  if (hour < 18) return "Good afternoon.";
  return "Good evening.";
}

export interface GoalProgress {
  readonly done: number;
  readonly total: number;
  /** Some of what was learned here is slipping; shown as a state, never as a count. */
  readonly fading: boolean;
}

export function goalProgress(
  topics: ReadonlyArray<LearningOutlineTopic>,
  reviews: ReadonlyArray<LearningTopicReview>,
): GoalProgress {
  return {
    done: topics.filter((topic) => topic.status !== "todo").length,
    total: topics.length,
    fading: reviews.some((review) => {
      const freshness = topicFreshness(review);
      return freshness === "due" || freshness === "fading";
    }),
  };
}

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;

/** The last seven days, oldest first, each with its weekday and whether the learner studied. */
export function weekRhythm(studiedWeek: ReadonlyArray<boolean>, today: Date) {
  return studiedWeek.map((studied, index) => {
    const day = new Date(today);
    day.setDate(today.getDate() - (studiedWeek.length - 1 - index));
    return { weekday: WEEKDAYS[day.getDay()]!, studied, today: index === studiedWeek.length - 1 };
  });
}
