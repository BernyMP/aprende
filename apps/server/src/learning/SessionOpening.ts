import {
  isLearningSessionStartMessage,
  LEARNING_GUIDED_TRY,
  LEARNING_NEW_SITUATION,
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
  if (
    state.questions.some((q) => q.status === "open") ||
    state.problems.some((p) => p.status === "open" || p.status === "submitted") ||
    state.sequences?.some((s) => s.status === "open")
  )
    return undefined;
  const lines = ["[From aprende, not shown to the learner]"];
  const node =
    state.plan?.nodes.find((n) => n.id === state.currentNodeId) ??
    (state.plan?.nodes.length === 1 ? state.plan.nodes[0] : undefined);
  if (node) {
    lines.push(`Keep planNodeId ${JSON.stringify(node.id)} for this step.`);
  } else if (!state.plan && (state.mode ?? "lesson") === "lesson") {
    if (!state.topic) lines.push("In a notebook without a map, save its map with set_map.");
    lines.push("Set a new planNodeId on the run to save its step. No placement question.");
    const last = state.questions.at(-1);
    if (last?.status === "answered")
      lines.push(`Their last example: ${JSON.stringify(clip(last.prompt, 420))}`);
  } else return undefined;
  lines.push(
    "State the rule briefly and give a fresh 3–5 beat run_sequence on this step. No typing.",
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
