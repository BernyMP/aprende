import { assert, it } from "@effect/vitest";
import * as NodeSqliteClient from "@aprende/shared/nodeSqliteClient";
import * as Effect from "effect/Effect";
import * as SqlClient from "effect/sql/SqlClient";

import { runMigrations } from "../Migrations.ts";

const layer = it.layer(NodeSqliteClient.layer({ filename: ":memory:" }));

layer("099_LearningPerformanceIndexes", (it) => {
  it.effect("creates the learning performance indexes and eliminates hot full-table scans", () =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      yield* runMigrations({ toMigrationInclusive: 99 });
      const indexes = yield* sql<{ name: string }>`
        SELECT name FROM sqlite_master
        WHERE type = 'index' AND name IN (
          'learning_propositions_live_idx',
          'learning_questions_answered_at_idx',
          'learning_problems_submitted_at_idx',
          'learning_proposition_sources_prop_idx',
          'learning_proposition_sources_created_idx',
          'learning_chains_conclusion_idx'
        )
      `;
      assert.deepStrictEqual(indexes.map((row) => row.name).toSorted(), [
        "learning_chains_conclusion_idx",
        "learning_problems_submitted_at_idx",
        "learning_proposition_sources_created_idx",
        "learning_proposition_sources_prop_idx",
        "learning_propositions_live_idx",
        "learning_questions_answered_at_idx",
      ]);

      const plan = yield* sql<{ detail: string }>`
        EXPLAIN QUERY PLAN
        SELECT json_extract(answer_json, '$.answeredAt') AS at
        FROM learning_questions
        WHERE answer_json IS NOT NULL
          AND json_extract(answer_json, '$.answeredAt') >= '2026-01-01'
      `;
      assert.isTrue(
        plan.some((row) => row.detail.includes("learning_questions_answered_at_idx")),
        `Expected partial expression index in query plan, got: ${JSON.stringify(plan)}`,
      );
    }),
  );
});
