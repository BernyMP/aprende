import {
  LearningError,
  learningSessionStartMessage,
  ThreadId,
  LEARNING_GUIDED_TRY,
  LEARNING_NEW_SITUATION,
  type LearningThreadState,
} from "@aprende/contracts";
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
  getThreadState?: LearningService.LearningService["Service"]["getThreadState"],
) =>
  Effect.gen(function* () {
    const opening = yield* SessionOpening.SessionOpening;
    return yield* opening.prepare(threadId, text);
  }).pipe(
    Effect.provide(
      SessionOpening.layer.pipe(
        Layer.provide(
          Layer.mock(LearningService.LearningService)({
            sessionOpening,
            takeTurnNote,
            ...(getThreadState && { getThreadState }),
          }),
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

it.effect(
  "resumes an unfinished first attempt at the missing action, only on an explicit request",
  () =>
    Effect.gen(function* () {
      const at = "2026-12-27T22:39:31.000Z";
      const first = {
        id: "q-1",
        threadId,
        purpose: "measure",
        format: "choice",
        prompt: "What caused the increase?",
        options: ["There were more visitors.", "We cannot tell."],
        allowMultiple: false,
        planNodeId: null,
        status: "answered",
        createdAt: at,
        answer: { selectedOptions: [], correct: false, dontKnow: true, answeredAt: at },
        reveal: null,
      } as const;
      const state: LearningThreadState = {
        threadId,
        phase: "measure",
        questions: [first],
        problems: [],
        assessment: null,
        plan: null,
        currentNodeId: null,
        topic: null,
        proposals: [],
        ideas: [],
      };
      const rejoin = (request: string, record: LearningThreadState) =>
        prepare(
          request,
          () => Effect.succeed("Unrelated."),
          undefined,
          () => Effect.succeed(record),
        );
      expect(yield* rejoin("How many visitors?", state)).toBe("How many visitors?");
      const firstTry = yield* rejoin(LEARNING_GUIDED_TRY, state);
      expect(firstTry).toContain(JSON.stringify(first.prompt));
      expect(firstTry).not.toContain(first.options[1]);
      expect(firstTry).not.toContain("finish_measuring");
      expect(firstTry).toContain("new planNodeId");
      expect(firstTry).toContain("run_sequence");
      expect(firstTry).not.toContain("Unrelated.");
      const next = yield* rejoin(LEARNING_NEW_SITUATION, { ...state, phase: "plan" });
      expect(next).not.toContain("finish_measuring");
      expect(next).toContain("No placement question");
      expect(yield* rejoin(LEARNING_NEW_SITUATION, { ...state, phase: "teach" })).toContain(
        "new planNodeId",
      );
      expect(
        yield* rejoin(LEARNING_NEW_SITUATION, { ...state, phase: "teach", mode: "drill" }),
      ).toBe(LEARNING_NEW_SITUATION);
      const planned: LearningThreadState = {
        ...state,
        phase: "teach",
        plan: {
          version: 1,
          updatedAt: at,
          nodes: [{ id: "n", title: "Compare", approach: "worked" }],
          edges: [],
        },
      };
      expect(yield* rejoin(LEARNING_GUIDED_TRY, planned)).toContain('planNodeId "n"');
      const predict = { ...first, id: "q-2", purpose: "predict", planNodeId: "n" } as const;
      expect(
        yield* rejoin(LEARNING_NEW_SITUATION, { ...planned, questions: [first, predict] }),
      ).toContain("run_sequence");
      expect(
        yield* rejoin(LEARNING_NEW_SITUATION, {
          ...planned,
          questions: [first, { ...predict, status: "open", answer: null }],
        }),
      ).toBe(LEARNING_NEW_SITUATION);
      const failed = () => Effect.fail(new LearningError({ message: "no connection" }));
      expect(yield* prepare(LEARNING_GUIDED_TRY, failed, undefined, failed)).toBe(
        LEARNING_GUIDED_TRY,
      );
    }),
);
