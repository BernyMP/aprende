import {
  isLearningSessionStartMessage,
  LEARNING_GUIDED_TRY,
  LEARNING_NEW_SITUATION,
  predictedPlanNodes,
  type LearningThreadState,
  type LearningError,
  type ThreadId,
} from "@aprende/contracts";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";

import * as LearningService from "./LearningService.ts";
import { clip } from "./sessionBriefing.ts";

// A tutor can finish a turn in prose before saving the next exercise. When the
// learner explicitly asks to continue, the database tells us which steps remain.
// Keep these instructions out of the visible transcript and off ordinary turns.
function practiceBriefing(state: LearningThreadState): string | undefined {
  const last = state.questions.at(-1);
  if (
    last?.status !== "answered" ||
    state.problems.some((p) => p.status === "open" || p.status === "submitted") ||
    state.sequences?.some((s) => s.status === "open")
  )
    return undefined;
  const lines = ["[From aprende, not shown to the learner]"];
  if (!state.plan) {
    if (state.phase === "teach" || last.purpose !== "measure" || !last.answer?.dontKnow)
      return undefined;
    lines.push("The first question is closed. The learner chose help. No plan has been saved.");
    if (state.phase === "measure") {
      if (!state.topic)
        lines.push("If this is a notebook without a map, save its map with set_map.");
      lines.push("Call finish_measuring on that one answer now.");
    }
    lines.push("Use set_plan with a single worked step. Use its id as planNodeId.");
  } else {
    const node =
      state.plan.nodes.find((n) => n.id === state.currentNodeId) ??
      (state.plan.nodes.length === 1 ? state.plan.nodes[0] : undefined);
    if (
      !node ||
      node.approach !== "worked" ||
      predictedPlanNodes(state.questions, state.plan.since).has(node.id)
    )
      return undefined;
    lines.push(
      `Use the existing worked step with planNodeId ${JSON.stringify(node.id)}. Its prediction is still missing.`,
    );
  }
  // The provider can remember a different example after reopening an earlier
  // saved lesson. Anchor the follow-up to the prompt the learner can see.
  if (last.purpose === "measure")
    lines.push(
      `Use this opening example from the saved lesson: ${JSON.stringify(clip(last.prompt, 420))}`,
    );
  lines.push(
    "In this same turn, use ask_question with purpose predict and format choice. Show how the example works in a short frame and change one condition for them to predict. Wait for their answer before pose_problem.",
  );
  return lines.join("\n");
}

/**
 * Adds what the app knows to a session's opening message, so the tutor's first turn needs no
 * read call, and to any message what the tutor must hear before it goes on, such as an undone
 * map change. Optional where turns start, so orchestration tests need no learning service.
 */
export class SessionOpening extends Context.Service<
  SessionOpening,
  { readonly prepare: (threadId: ThreadId, text: string) => Effect.Effect<string> }
>()("aprende/learning/SessionOpening") {}

export const layer = Layer.effect(
  SessionOpening,
  Effect.gen(function* () {
    const learning = yield* LearningService.LearningService;
    return SessionOpening.of({
      prepare: Effect.fn("SessionOpening.prepare")(function* (threadId, text) {
        // The tutor can still read the map with get_outline, so a failed read only costs a call.
        const quietly = (read: Effect.Effect<string | undefined, LearningError>) =>
          read.pipe(
            Effect.catchCause((cause) =>
              Effect.logWarning("Could not brief the session.", cause).pipe(Effect.as(undefined)),
            ),
          );
        const briefing = isLearningSessionStartMessage(text)
          ? yield* quietly(learning.sessionOpening(threadId))
          : text === LEARNING_GUIDED_TRY || text === LEARNING_NEW_SITUATION
            ? yield* quietly(learning.getThreadState(threadId).pipe(Effect.map(practiceBriefing)))
            : undefined;
        const note = yield* quietly(learning.takeTurnNote(threadId));
        return [text, briefing, note].filter((part) => part !== undefined).join("\n\n");
      }),
    });
  }),
);
