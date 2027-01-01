import {
  planNodeMastery,
  type LearningNotebook,
  type LearningPlan,
  type LearningPlanNodeMastery,
  type LearningThreadState,
} from "@aprende/contracts";

import type { MasteryLevel } from "../ui/mastery-tile";
import { topicFreshness } from "./notebook.logic";

/** A step's place on the mastery scale. Mastered needs spaced reviews, so a lesson stops at solid. */
export type MapStepState = "new" | "met" | "growing" | "solid" | "repair";

export const MAP_STEP_STATE_LABEL: Record<MapStepState, string> = {
  new: "New",
  met: "Met",
  growing: "Growing",
  solid: "Solid",
  repair: "Needs repair",
};

const STEP_STATE: Record<LearningPlanNodeMastery, MapStepState> = {
  ahead: "new",
  started: "met",
  answered: "growing",
  verified: "solid",
  shaky: "repair",
};

export interface MapStep {
  readonly id: string;
  readonly title: string;
  readonly state: MapStepState;
  readonly current: boolean;
}

/** The plan's steps in an order that respects prerequisites, ties kept in the tutor's order. */
export function mapSteps(
  plan: Pick<LearningPlan, "nodes" | "edges">,
  mastery: ReadonlyMap<string, LearningPlanNodeMastery>,
  currentNodeId: string | null,
): ReadonlyArray<MapStep> {
  const known = new Set(plan.nodes.map((node) => node.id));
  const waitingOn = new Map<string, Set<string>>(plan.nodes.map((node) => [node.id, new Set()]));
  for (const edge of plan.edges)
    if (known.has(edge.from) && known.has(edge.to) && edge.from !== edge.to)
      waitingOn.get(edge.to)!.add(edge.from);
  const ordered: Array<(typeof plan.nodes)[number]> = [];
  const placed = new Set<string>();
  while (ordered.length < plan.nodes.length) {
    const next =
      plan.nodes.find(
        (node) =>
          !placed.has(node.id) && [...waitingOn.get(node.id)!].every((id) => placed.has(id)),
      ) ?? plan.nodes.find((node) => !placed.has(node.id))!;
    placed.add(next.id);
    ordered.push(next);
  }
  return ordered.map((node) => ({
    id: node.id,
    title: node.title,
    state: STEP_STATE[mastery.get(node.id) ?? "ahead"],
    current: node.id === currentNodeId,
  }));
}

/** A topic's place on the same scale as a step. A done topic whose ideas slip is fading. */
export type PathState = MapStepState | "fading";

export const PATH_STATE_LABEL: Record<PathState, string> = {
  ...MAP_STEP_STATE_LABEL,
  fading: "Fading",
};

export const PATH_TILE: Record<PathState, MasteryLevel> = {
  new: "new",
  met: "met",
  growing: "growing",
  solid: "solid",
  repair: "repair",
  fading: "growing",
};

export interface PathTopic {
  readonly id: string;
  readonly title: string;
  readonly state: PathState;
  /** The topic this session teaches. */
  readonly current: boolean;
  /** The first topic nothing has touched yet. */
  readonly next: boolean;
  /** The current topic's own steps; empty for every other topic. */
  readonly steps: ReadonlyArray<MapStep>;
}

/** Where the learner is, in the words every surface uses: "Topic 2 of 5", or "Step 1 of 3". */
export interface PathPlace {
  readonly kind: "topic" | "step";
  readonly place: number;
  readonly total: number;
}

export const pathPlaceLabel = (place: PathPlace) =>
  `${place.kind === "topic" ? "Topic" : "Step"} ${place.place} of ${place.total}`;

/** A topic's place among its goal's topics; null when it is not one of them. */
export function topicPlace(
  topics: ReadonlyArray<{ readonly id: string }>,
  topicId: string | null,
): PathPlace | null {
  const index = topics.findIndex((topic) => topic.id === topicId);
  return index < 0 ? null : { kind: "topic", place: index + 1, total: topics.length };
}

export interface SessionPath {
  readonly topics: ReadonlyArray<PathTopic>;
  /** Steps no topic holds: a goal with no topics yet, or a session before its first topic. */
  readonly steps: ReadonlyArray<MapStep>;
  readonly place: PathPlace | null;
  /** The one row the learner is on: a step when the path lists it, else the session's topic. */
  readonly here:
    | { readonly kind: "step"; readonly step: MapStep; readonly index: number }
    | { readonly kind: "topic"; readonly topic: PathTopic }
    | null;
}

const sameTitle = (title: string) => title.trim().replace(/\s+/g, " ").toLowerCase();

/**
 * The session's one path: the goal's topics, the current one opened into its steps. The tutor
 * often names a step after a topic; such a step is that topic, so it is not listed twice and its
 * checks set the topic's state. The place counts topics as Home does, from the session's own topic.
 */
export function sessionPath(
  state: Pick<
    LearningThreadState,
    "plan" | "questions" | "problems" | "sequences" | "currentNodeId" | "topic"
  > | null,
  notebook: Pick<LearningNotebook, "outline" | "lessons" | "topicReviews"> | null,
): SessionPath {
  const outline = notebook?.outline.topics ?? [];
  const plan = state?.plan ?? null;
  const planSteps =
    state === null || plan === null
      ? []
      : mapSteps(
          plan,
          planNodeMastery(state.questions, state.problems, plan.since, state.sequences),
          state.currentNodeId,
        );
  const currentId = outline.find((topic) => topic.id === state?.topic?.id)?.id ?? null;
  const topicOfTitle = new Map(outline.map((topic) => [sameTitle(topic.title), topic.id]));
  const checked = new Map<string, MapStepState>();
  const own: Array<MapStep> = [];
  for (const step of planSteps) {
    const topicId = topicOfTitle.get(sameTitle(step.title));
    if (topicId === undefined) own.push(step);
    else if (step.state !== "new") checked.set(topicId, step.state);
  }
  // A plan made for an earlier topic says nothing about this one's steps.
  const steps =
    currentId !== null && plan?.topicId !== undefined && plan.topicId !== currentId ? [] : own;

  const started = new Set(notebook?.lessons.map((lesson) => lesson.topicId));
  const reviews = new Map(notebook?.topicReviews.map((review) => [review.topicId, review]));
  let nextGiven = false;
  const topics = outline.map((topic): PathTopic => {
    const current = topic.id === currentId;
    const freshness = topicFreshness(reviews.get(topic.id));
    const recorded: PathState =
      topic.status !== "todo"
        ? freshness === "due" || freshness === "fading"
          ? "fading"
          : "solid"
        : current || started.has(topic.id)
          ? "met"
          : "new";
    const shown = checked.get(topic.id);
    // What this session's checks showed outranks the record, except a bare prediction.
    const state = shown === undefined || (shown === "met" && recorded !== "new") ? recorded : shown;
    const next = !nextGiven && !current && state === "new";
    if (next) nextGiven = true;
    return { id: topic.id, title: topic.title, state, current, next, steps: current ? steps : [] };
  });

  const stepIndex = steps.findIndex((step) => step.current);
  const currentTopic = topics.find((topic) => topic.current);
  return {
    topics,
    steps: currentTopic === undefined ? steps : [],
    place:
      topicPlace(outline, currentId) ??
      (stepIndex < 0 ? null : { kind: "step", place: stepIndex + 1, total: steps.length }),
    here:
      stepIndex >= 0
        ? { kind: "step", step: steps[stepIndex]!, index: stepIndex }
        : currentTopic === undefined
          ? null
          : { kind: "topic", topic: currentTopic },
  };
}
