import { assert, it } from "@effect/vitest";
import * as NodeSqliteClient from "@aprende/shared/nodeSqliteClient";
import * as Effect from "effect/Effect";
import * as SqlClient from "effect/sql/SqlClient";

import { runMigrations } from "../Migrations.ts";

const layer = it.layer(NodeSqliteClient.layer({ filename: ":memory:" }));

layer("097_LearningTransform", (it) => {
  it.effect("adds FIRe columns to learning_reviews and new card columns to learning_problems", () =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      yield* runMigrations({ toMigrationInclusive: 96 });
      yield* sql`
        INSERT INTO learning_propositions (proposition_id, name, statement, created_at)
        VALUES ('prop-1', 'Chain rule', 'Derivative of f(g(x)).', '2026-12-01T00:00:00.000Z')
      `;
      yield* sql`
        INSERT INTO learning_reviews (proposition_id, box, reps, lapses)
        VALUES ('prop-1', 1, 1, 0)
      `;

      yield* runMigrations({ toMigrationInclusive: 97 });

      const reviews = yield* sql<{ implicit_boosts: number; last_implicit_at: string | null }>`
        SELECT implicit_boosts, last_implicit_at FROM learning_reviews WHERE proposition_id = 'prop-1'
      `;
      assert.deepStrictEqual(reviews, [{ implicit_boosts: 0, last_implicit_at: null }]);

      const columns = yield* sql<{ name: string }>`PRAGMA table_info(learning_problems)`;
      const names = new Set(columns.map((col) => col.name));
      assert.isTrue(names.has("lab_json"));
      assert.isTrue(names.has("faded_json"));
      assert.isTrue(names.has("critique_json"));
    }),
  );
});
