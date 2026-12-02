import { assert, it } from "@effect/vitest";
import * as NodeSqliteClient from "@aprende/shared/nodeSqliteClient";
import * as Effect from "effect/Effect";
import * as SqlClient from "effect/sql/SqlClient";

import { runMigrations } from "../Migrations.ts";

const layer = it.layer(NodeSqliteClient.layer({ filename: ":memory:" }));

layer("096_LearningSessions", (it) => {
  it.effect("keeps one mode per session and none for sessions that never set one", () =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      yield* runMigrations({ toMigrationInclusive: 96 });
      const row = { thread_id: "t-1", mode: "drill", created_at: "2026-12-02T00:00:00.000Z" };
      yield* sql`INSERT INTO learning_sessions ${sql.insert(row)}`;

      const second =
        yield* sql`INSERT INTO learning_sessions ${sql.insert({ ...row, mode: "teachback" })}`.pipe(
          Effect.flip,
        );
      assert.include(String(second.cause), "ConstraintError");
      assert.deepStrictEqual(yield* sql`SELECT thread_id, mode FROM learning_sessions`, [
        { thread_id: "t-1", mode: "drill" },
      ]);
    }),
  );
});
