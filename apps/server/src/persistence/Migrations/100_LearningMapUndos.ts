import * as Effect from "effect/Effect";
import * as SqlClient from "effect/sql/SqlClient";

export default Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  // A map change the learner undid, waiting to be told to the session's tutor with its next
  // message, so the tutor does not make the change again.
  yield* sql`
    CREATE TABLE learning_map_undos (
      thread_id TEXT PRIMARY KEY,
      reason TEXT NOT NULL,
      undone_at TEXT NOT NULL
    )
  `;
});
