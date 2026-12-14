import { isLearningSessionStartMessage, type ThreadId } from "@aprende/contracts";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";

import * as LearningService from "./LearningService.ts";

/**
 * Adds what the app knows to a session's opening message, so the tutor's first turn needs no
 * read call. Optional where turns start, so orchestration tests need no learning service.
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
        if (!isLearningSessionStartMessage(text)) return text;
        const briefing = yield* learning.sessionOpening(threadId).pipe(
          // The tutor can still read the map with get_outline, so a failed read only costs a call.
          Effect.catchCause((cause) =>
            Effect.logWarning("Could not brief the session.", cause).pipe(Effect.as(undefined)),
          ),
        );
        return briefing === undefined ? text : `${text}\n\n${briefing}`;
      }),
    });
  }),
);
