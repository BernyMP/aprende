import { assert, it } from "@effect/vitest";
import * as NodeSqliteClient from "@aprende/shared/nodeSqliteClient";
import * as Effect from "effect/Effect";
import * as SqlClient from "effect/sql/SqlClient";

import { runMigrations } from "../Migrations.ts";

const layer = it.layer(NodeSqliteClient.layer({ filename: ":memory:" }));
const createdAt = "2026-11-05T00:00:00.000Z";

layer("093_LearningNotebookGoals", (it) => {
  it.effect("counts every session that already exists as briefed", () =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      yield* runMigrations({ toMigrationInclusive: 92 });
      for (const threadId of ["t-open", "t-deleted"]) {
        yield* sql`INSERT INTO orchestration_v2_projection_threads ${sql.insert({
          thread_id: threadId,
          project_id: "algebra",
          title: "Lesson",
          default_provider: "claude",
          runtime_mode: "auto",
          interaction_mode: "default",
          created_at: createdAt,
          updated_at: createdAt,
          deleted_at: threadId === "t-deleted" ? createdAt : null,
          payload_json: "{}",
        })}`;
      }

      yield* runMigrations({ toMigrationInclusive: 93 });

      const briefed = yield* sql<{ readonly thread_id: string }>`
        SELECT thread_id FROM learning_session_briefings ORDER BY thread_id
      `;
      assert.deepStrictEqual(
        briefed.map((row) => row.thread_id),
        ["t-deleted", "t-open"],
      );
    }),
  );
});
