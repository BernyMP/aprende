import { assert, it } from "@effect/vitest";
import * as NodeSqliteClient from "@aprende/shared/nodeSqliteClient";
import * as Effect from "effect/Effect";
import * as SqlClient from "effect/sql/SqlClient";

import { runMigrations } from "../Migrations.ts";

const layer = it.layer(NodeSqliteClient.layer({ filename: ":memory:" }));

layer("094_LearningPropositionLifecycle", (it) => {
  it.effect("keeps every idea recorded before it live and unmerged", () =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      yield* runMigrations({ toMigrationInclusive: 93 });
      yield* sql`INSERT INTO learning_propositions ${sql.insert({
        proposition_id: "p-edges",
        name: "Edges",
        statement: "An edge points from prerequisite to dependent.",
        created_at: "2026-11-05T00:00:00.000Z",
      })}`;

      yield* runMigrations({ toMigrationInclusive: 94 });

      const rows = yield* sql`
        SELECT proposition_id, deleted_at, merged_into, merge_snapshot_json FROM learning_propositions
      `;
      assert.deepStrictEqual(rows, [
        {
          proposition_id: "p-edges",
          deleted_at: null,
          merged_into: null,
          merge_snapshot_json: null,
        },
      ]);
    }),
  );
});
