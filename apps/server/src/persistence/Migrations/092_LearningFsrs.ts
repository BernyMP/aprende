import * as Effect from "effect/Effect";
import * as SqlClient from "effect/sql/SqlClient";

// FSRS memory state. Rows reviewed under Leitner get it from their box on first read, since the
// learner's return cadence, which sets it, lives outside the database.
export default Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  yield* sql`ALTER TABLE learning_reviews ADD COLUMN stability REAL`;
  yield* sql`ALTER TABLE learning_reviews ADD COLUMN difficulty REAL`;
  yield* sql`ALTER TABLE learning_reviews ADD COLUMN reps INTEGER NOT NULL DEFAULT 0`;
  yield* sql`ALTER TABLE learning_reviews ADD COLUMN lapses INTEGER NOT NULL DEFAULT 0`;
  yield* sql`ALTER TABLE learning_reviews ADD COLUMN last_lapse_at TEXT`;
});
