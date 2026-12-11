import { assert, it } from "@effect/vitest";
import * as NodeSqliteClient from "@aprende/shared/nodeSqliteClient";
import * as Effect from "effect/Effect";
import * as SqlClient from "effect/sql/SqlClient";

import { runMigrations } from "../Migrations.ts";

const layer = it.layer(NodeSqliteClient.layer({ filename: ":memory:" }));

layer("098_LearningPrimitives", (it) => {
  it.effect("creates learning_sequences and learning_field_guides tables", () =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      yield* runMigrations({ toMigrationInclusive: 98 });
      const tables = yield* sql<{ name: string }>`
        SELECT name FROM sqlite_master WHERE type = 'table' AND name IN ('learning_sequences', 'learning_field_guides')
      `;
      assert.deepStrictEqual(tables.map((t) => t.name).toSorted(), [
        "learning_field_guides",
        "learning_sequences",
      ]);
    }),
  );
});
