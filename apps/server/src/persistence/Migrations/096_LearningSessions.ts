import * as Effect from "effect/Effect";
import * as SqlClient from "effect/sql/SqlClient";

export default Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  // A session with no row is a lesson, so sessions from before modes need no backfill.
  yield* sql`
    CREATE TABLE learning_sessions (
      thread_id TEXT PRIMARY KEY,
      mode TEXT NOT NULL,
      created_at TEXT NOT NULL
    )
  `;
});
