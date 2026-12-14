import type { EnvironmentThreadShell } from "@aprende/client-runtime/state/models";
import type {
  LearningLessonTopic,
  LearningOutlineTopic,
  LearningTopicReview,
} from "@aprende/contracts";

import { isListedLesson, notebookLessons, topicFreshness } from "./notebook.logic";

type Session = EnvironmentThreadShell;

const lastUsed = (session: Pick<Session, "latestUserMessageAt" | "createdAt">) =>
  session.latestUserMessageAt ?? session.createdAt;

/**
 * The goals Home shows, most recently studied first. A goal counts once the learner has said
 * something in one of its sessions, so a folder the app made by itself is not one.
 */
export function goalsByRecency<Goal>(
  goals: ReadonlyArray<Goal>,
  sessionsOf: (
    goal: Goal,
  ) => ReadonlyArray<
    Pick<Session, "archivedAt" | "deletedAt" | "lineage" | "latestUserMessageAt" | "createdAt">
  >,
): ReadonlyArray<Goal> {
  return goals
    .flatMap((goal) => {
      const studied = sessionsOf(goal)
        .filter((session) => isListedLesson(session) && session.latestUserMessageAt !== null)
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
 * Whether Today shows a goal. One with a map always has a next thing. One without is shown only
 * while its start is fresh and its session could run, so a folder the app registered, a start
 * that died and a start the learner walked away from do not sit on Today.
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
  if (latest === undefined) return false;
  // Out of usage is a wait, not a dead start.
  const died =
    latest.runtime?.status === "failed" && latest.runtime.lastErrorClass !== "usage_limit";
  return !died && nowMs - Date.parse(lastUsed(latest)) < UNSTARTED_DAYS * 24 * 60 * 60 * 1000;
}

/** A session opens with at most this many review beats before new material. */
const WARM_UP_MAX = 3;

/** The line under a goal's title: its next thing, never a backlog count. */
export function goalNextLine(next: GoalNext, due: number, hasMap: boolean): string {
  const warmUp = Math.min(WARM_UP_MAX, Math.max(0, due));
  switch (next.kind) {
    case "start":
      return warmUp === 0
        ? `Next: ${next.topic.title}`
        : `${warmUp} ${warmUp === 1 ? "idea" : "ideas"} to warm up, then: ${next.topic.title}`;
    case "resume":
      if (next.topic !== null) return `Where you left off: ${next.topic.title}`;
      return hasMap
        ? "Where you left off: your first steps."
        : "Your first steps, and the map they draw.";
    case "open":
      return hasMap ? "Every topic is done." : "Nothing started yet.";
  }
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
