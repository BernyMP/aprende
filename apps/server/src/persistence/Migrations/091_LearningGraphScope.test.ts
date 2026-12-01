import { assert, it } from "@effect/vitest";
import * as NodeSqliteClient from "@aprende/shared/nodeSqliteClient";
import * as Effect from "effect/Effect";
import * as SqlClient from "effect/sql/SqlClient";

import { runMigrations } from "../Migrations.ts";

const layer = it.layer(NodeSqliteClient.layer({ filename: ":memory:" }));
const createdAt = "2026-11-05T00:00:00.000Z";

layer("091_LearningGraphScope", (it) => {
  it.effect(
    "records each source's notebook from its session, and none when the session is gone",
    () =>
      Effect.gen(function* () {
        const sql = yield* SqlClient.SqlClient;
        yield* runMigrations({ toMigrationInclusive: 89 });
        for (const [threadId, projectId, deletedAt] of [
          ["t-algebra", "algebra", null],
          ["t-deleted", "spanish", createdAt],
        ] as const) {
          yield* sql`INSERT INTO orchestration_v2_projection_threads ${sql.insert({
            thread_id: threadId,
            project_id: projectId,
            title: "Lesson",
            default_provider: "claude",
            runtime_mode: "auto",
            interaction_mode: "default",
            created_at: createdAt,
            updated_at: createdAt,
            deleted_at: deletedAt,
            payload_json: "{}",
          })}`;
        }
        for (const [propositionId, threadId] of [
          ["p-1", "t-algebra"],
          ["p-1", "t-deleted"],
          ["p-2", "t-gone"],
        ] as const) {
          yield* sql`
          INSERT INTO learning_proposition_sources (proposition_id, thread_id, created_at)
          VALUES (${propositionId}, ${threadId}, ${createdAt})
        `;
        }

        yield* runMigrations({ toMigrationInclusive: 91 });

        const sources = yield* sql<{ readonly thread_id: string; readonly project_id: unknown }>`
        SELECT thread_id, project_id FROM learning_proposition_sources ORDER BY thread_id
      `;
        assert.deepStrictEqual(
          sources.map((row) => [row.thread_id, row.project_id]),
          [
            ["t-algebra", "algebra"],
            ["t-deleted", "spanish"],
            ["t-gone", null],
          ],
        );
      }),
  );
});
