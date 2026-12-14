import { LearningError, learningSessionStartMessage, ThreadId } from "@aprende/contracts";
import { expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";

import * as LearningService from "./LearningService.ts";
import * as SessionOpening from "./SessionOpening.ts";

const threadId = ThreadId.make("thread-opening");

const prepare = (
  text: string,
  sessionOpening: LearningService.LearningService["Service"]["sessionOpening"],
  takeTurnNote: LearningService.LearningService["Service"]["takeTurnNote"] = () => Effect.undefined,
) =>
  Effect.gen(function* () {
    const opening = yield* SessionOpening.SessionOpening;
    return yield* opening.prepare(threadId, text);
  }).pipe(
    Effect.provide(
      SessionOpening.layer.pipe(
        Layer.provide(
          Layer.mock(LearningService.LearningService)({ sessionOpening, takeTurnNote }),
        ),
      ),
    ),
  );

it.effect("adds the briefing to a session's opening message and to nothing else", () =>
  Effect.gen(function* () {
    const briefed = () => Effect.succeed("Briefing.");
    const start = learningSessionStartMessage("how do transformers use attention");
    expect(yield* prepare(start, briefed)).toBe(`${start}\n\nBriefing.`);
    expect(yield* prepare("A side question.", briefed)).toBe("A side question.");
    // A briefing that cannot be built costs the tutor a read, never the turn.
    const broken = () => Effect.fail(new LearningError({ message: "nope" }));
    expect(yield* prepare(start, broken)).toBe(start);
    // A note waiting for the tutor, such as an undone map change, goes with any message.
    const undone = () => Effect.succeed("Undone.");
    expect(yield* prepare("An answer.", briefed, undone)).toBe("An answer.\n\nUndone.");
    expect(yield* prepare(start, briefed, undone)).toBe(`${start}\n\nBriefing.\n\nUndone.`);
  }),
);
