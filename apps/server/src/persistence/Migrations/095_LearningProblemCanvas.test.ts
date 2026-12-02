import { assert, it } from "@effect/vitest";
import * as NodeSqliteClient from "@aprende/shared/nodeSqliteClient";
import * as Effect from "effect/Effect";
import * as SqlClient from "effect/sql/SqlClient";

import { runMigrations } from "../Migrations.ts";

const layer = it.layer(NodeSqliteClient.layer({ filename: ":memory:" }));

layer("095_LearningProblemCanvas", (it) => {
  it.effect("leaves every earlier problem without a canvas and indexes sources by session", () =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      yield* runMigrations({ toMigrationInclusive: 94 });
      yield* sql`INSERT INTO learning_problems ${sql.insert({
        problem_id: "prob-1",
        thread_id: "t-1",
        mode: "recall",
        statement: "Order the tasks.",
        targets_json: "[]",
        model_solution: "A, B.",
        hints_json: '["Start."]',
        hints_used: 0,
        status: "open",
        created_at: "2026-12-01T00:00:00.000Z",
      })}`;

      yield* runMigrations({ toMigrationInclusive: 95 });

      assert.deepStrictEqual(yield* sql`SELECT problem_id, canvas_json FROM learning_problems`, [
        { problem_id: "prob-1", canvas_json: null },
      ]);
      // The query LearningService.threadIdeas runs on every thread-state push.
      const plan = yield* sql<{ readonly detail: string }>`
        EXPLAIN QUERY PLAN
        SELECT proposition_id FROM learning_proposition_sources WHERE thread_id = ${"t-1"}
        ORDER BY created_at, rowid
      `;
      assert.deepStrictEqual(
        plan.map((row) => row.detail),
        [
          "SEARCH learning_proposition_sources USING INDEX learning_proposition_sources_thread_idx (thread_id=?)",
        ],
      );
    }),
  );
});
