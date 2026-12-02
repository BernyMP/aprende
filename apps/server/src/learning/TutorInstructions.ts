import type { ThreadId } from "@aprende/contracts";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as SqlClient from "effect/sql/SqlClient";

import { ServerConfig } from "../config.ts";
import { formatLessonState } from "./learningLogic.ts";
import { goalOfRow } from "./notebookGoals.ts";
import { makeThreadRecord } from "./threadRecord.ts";
import { readTutorInstructions } from "./tutorPrompt.ts";

export class TutorInstructions extends Context.Service<
  TutorInstructions,
  {
    /** What a session's tutor runs on, with its notebook's goal kind when the notebook sets one. */
    readonly read: (threadId: ThreadId | null) => Effect.Effect<string>;
    /**
     * Where the session stands, for a tutor whose context was just compacted; undefined for a
     * session with nothing recorded. Read when it is needed, never cached.
     */
    readonly lessonState: (threadId: ThreadId) => Effect.Effect<string | undefined>;
  }
>()("aprende/learning/TutorInstructions") {}

const make = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  const location = {
    fileSystem: yield* FileSystem.FileSystem,
    path: yield* Path.Path,
    stateDir: (yield* ServerConfig).stateDir,
  };
  const notebookGoalKind = (threadId: ThreadId) =>
    sql<{ goal_kind: string | null; goal_text: string | null; exam_date: string | null }>`
      SELECT g.goal_kind, g.goal_text, g.exam_date FROM learning_notebook_goals g
      JOIN orchestration_v2_projection_threads t ON t.project_id = g.project_id
      WHERE t.thread_id = ${threadId}
    `.pipe(
      Effect.map((rows) => (rows[0] === undefined ? undefined : goalOfRow(rows[0]).goalKind)),
      // The profile's goal still applies, so a failed read only loses the notebook's.
      Effect.orElseSucceed(() => undefined),
    );
  const record = yield* makeThreadRecord;
  return TutorInstructions.of({
    read: Effect.fn("TutorInstructions.read")(function* (threadId) {
      const goalKind = threadId === null ? undefined : yield* notebookGoalKind(threadId);
      return yield* readTutorInstructions(location, goalKind);
    }),
    lessonState: Effect.fn("TutorInstructions.lessonState")(
      function* (threadId) {
        const state = yield* record.readThreadRecord(threadId);
        const { ideas } = yield* record.recordedIdeas(threadId);
        return formatLessonState({ ...state, ideas });
      },
      // The compacted summary still carries the session, so a failed read, or a record that does
      // not decode, only loses this.
      Effect.catchCause((cause) =>
        Effect.logWarning("Could not read the lesson state.", { cause }).pipe(Effect.as(undefined)),
      ),
    ),
  });
});

export const layer = Layer.effect(TutorInstructions, make);

/** An adapter's `tutorInstructions` option. Optional so adapter test harnesses need no database. */
export const adapterOption = Effect.serviceOption(TutorInstructions).pipe(
  Effect.map(
    Option.match({
      onNone: () => ({}),
      onSome: (service) => ({
        tutorInstructions: service.read,
        lessonState: service.lessonState,
      }),
    }),
  ),
);
