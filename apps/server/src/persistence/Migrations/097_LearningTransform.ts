import * as Effect from "effect/Effect";
import * as SqlClient from "effect/sql/SqlClient";

export default Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  yield* sql`ALTER TABLE learning_reviews ADD COLUMN implicit_boosts INTEGER NOT NULL DEFAULT 0`;
  yield* sql`ALTER TABLE learning_reviews ADD COLUMN last_implicit_at TEXT`;
  yield* sql`ALTER TABLE learning_problems ADD COLUMN lab_json TEXT`;
  yield* sql`ALTER TABLE learning_problems ADD COLUMN faded_json TEXT`;
  yield* sql`ALTER TABLE learning_problems ADD COLUMN critique_json TEXT`;
});
