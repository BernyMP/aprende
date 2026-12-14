import {
  isLearningSessionStartMessage,
  type LearningError,
  type ThreadId,
} from "@aprende/contracts";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";

import * as LearningService from "./LearningService.ts";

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
          : undefined;
        const note = yield* quietly(learning.takeTurnNote(threadId));
        return [text, briefing, note].filter((part) => part !== undefined).join("\n\n");
      }),
    });
  }),
);
