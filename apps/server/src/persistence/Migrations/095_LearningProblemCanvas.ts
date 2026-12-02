import * as Effect from "effect/Effect";
import * as SqlClient from "effect/sql/SqlClient";

export default Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  yield* sql`ALTER TABLE learning_problems ADD COLUMN canvas_json TEXT`;
  // The primary key leads with the idea, so reading one session's ideas scanned every source.
  yield* sql`
    CREATE INDEX learning_proposition_sources_thread_idx
    ON learning_proposition_sources(thread_id, proposition_id)
  `;
});
