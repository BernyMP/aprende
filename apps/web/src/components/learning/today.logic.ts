import type { EnvironmentThreadShell } from "@aprende/client-runtime/state/models";
import type {
  LearningOutlineTopic,
  LearningStudyToday,
  LearningTopicReview,
} from "@aprende/contracts";

import { pathPlaceLabel, topicPlace } from "./lessonMap.logic";
import { isListedLesson, lastUsed, type NotebookNextStep, topicFreshness } from "./notebook.logic";

type Session = EnvironmentThreadShell;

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
    Pick<
      Session,
      | "archivedAt"
      | "deletedAt"
      | "lineage"
      | "latestUserMessageAt"
      | "createdAt"
      | "runtime"
      | "latestUserAuthoredMessageAt"
      | "visibleItemCount"
    >
  >,
  madeAt: (goal: Goal) => string,
): ReadonlyArray<Goal> {
  return goals
    .flatMap((goal) => {
      const listed = sessionsOf(goal).filter(isListedLesson);
      if (listed.length === 0) return [{ goal, studied: madeAt(goal) }];
      const studied = listed
        // A provider failure in an automatically registered folder is not a lesson.
        // Keep real wishes, previous exchanges and rate-limited starts recoverable.
        .filter(
          (session) =>
            session.latestUserMessageAt !== null &&
            (session.runtime?.status !== "failed" ||
              session.runtime.lastErrorClass === "usage_limit" ||
              session.latestUserAuthoredMessageAt != null ||
              (session.visibleItemCount ?? 0) > 1),
        )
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

/** Home routes setup, pending proposals and finished paths to the goal itself. */
export function goalNext(step: NotebookNextStep): GoalNext {
  if (step.kind === "resume") return { kind: "resume", session: step.lesson, topic: step.topic };
  return step.kind === "start" ? step : { kind: "open" };
}

/** A goal's next thing in a line, for where the goal's own title is the heading. */
export function goalNextLine(next: GoalNext, hasMap: boolean): string {
  switch (next.kind) {
    case "start":
      return `Next: ${next.topic.title}`;
    case "resume":
      if (next.topic !== null) return `Where you left off: ${next.topic.title}`;
      return hasMap ? "Your first lesson is waiting." : "Continue your first exercise.";
    case "open":
      return hasMap ? "No more topics are planned." : "Start your first lesson.";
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
    kicker:
      next.kind === "resume"
        ? "Pick up where you left off"
        : topics.length
          ? "Path complete"
          : "Ready to start",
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
