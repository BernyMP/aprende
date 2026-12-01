import { assert, it } from "@effect/vitest";
import * as NodeSqliteClient from "@aprende/shared/nodeSqliteClient";
import * as Effect from "effect/Effect";
import * as SqlClient from "effect/sql/SqlClient";

import { runMigrations } from "../Migrations.ts";

const layer = it.layer(NodeSqliteClient.layer({ filename: ":memory:" }));

layer("092_LearningFsrs", (it) => {
  it.effect("keeps Leitner reviews and leaves them without FSRS state to fill on read", () =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      yield* runMigrations({ toMigrationInclusive: 91 });
      yield* sql`
        INSERT INTO learning_reviews (proposition_id, box, last_reviewed_at, snoozed_until)
        VALUES ('p-reviewed', 3, '2026-11-01T12:00:00.000Z', NULL),
          ('p-snoozed', 0, NULL, '2026-11-20T00:00:00.000Z')
      `;

      yield* runMigrations({ toMigrationInclusive: 92 });

      const rows = yield* sql`
        SELECT proposition_id, box, last_reviewed_at, stability, difficulty, reps, lapses, last_lapse_at
        FROM learning_reviews ORDER BY proposition_id
      `;
      assert.deepStrictEqual(rows, [
        {
          proposition_id: "p-reviewed",
          box: 3,
          last_reviewed_at: "2026-11-01T12:00:00.000Z",
          stability: null,
          difficulty: null,
          reps: 0,
          lapses: 0,
          last_lapse_at: null,
        },
        {
          proposition_id: "p-snoozed",
          box: 0,
          last_reviewed_at: null,
          stability: null,
          difficulty: null,
          reps: 0,
          lapses: 0,
          last_lapse_at: null,
        },
      ]);
    }),
  );
});
