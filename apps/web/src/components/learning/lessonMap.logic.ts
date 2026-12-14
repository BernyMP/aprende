import type {
  LearningLessonTopic,
  LearningOutlineTopic,
  LearningPlan,
  LearningPlanNodeMastery,
  LearningTopicReview,
} from "@aprende/contracts";

import { topicFreshness } from "./notebook.logic";

/** Where a topic stands on the learner's map, derived from what lessons recorded. */
export type MapTopicState = "ahead" | "ready" | "learning" | "solid" | "fading";

export const MAP_TOPIC_STATE_LABEL: Record<MapTopicState, string> = {
  ahead: "Ahead",
  ready: "Ready",
  learning: "Learning",
  solid: "Solid",
  fading: "Fading",
};

export interface MapTopic {
  readonly id: string;
  readonly title: string;
  readonly state: MapTopicState;
  readonly current: boolean;
}

/**
 * The outline as a path. Done topics are solid until their ideas fade; a topic with a lesson is
 * being learned; the first untouched topic is ready and the rest wait ahead.
 */
export function mapTopics(input: {
  readonly topics: ReadonlyArray<LearningOutlineTopic>;
  readonly lessons: ReadonlyArray<LearningLessonTopic>;
  readonly topicReviews: ReadonlyArray<LearningTopicReview>;
  readonly currentTopicId: string | null;
}): ReadonlyArray<MapTopic> {
  const started = new Set(input.lessons.map((lesson) => lesson.topicId));
  const reviews = new Map(input.topicReviews.map((review) => [review.topicId, review]));
  let readyGiven = false;
  return input.topics.map((topic) => {
    const current = topic.id === input.currentTopicId;
    let state: MapTopicState;
    if (topic.status !== "todo") {
      const freshness = topicFreshness(reviews.get(topic.id));
      state = freshness === "due" || freshness === "fading" ? "fading" : "solid";
    } else if (started.has(topic.id) || current) {
      state = "learning";
    } else if (!readyGiven) {
      state = "ready";
      readyGiven = true;
    } else {
      state = "ahead";
    }
    return { id: topic.id, title: topic.title, state, current };
  });
}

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
