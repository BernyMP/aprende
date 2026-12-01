import * as Effect from "effect/Effect";
import * as SqlClient from "effect/sql/SqlClient";

// The notebook a proposition was learned in, kept for when its session is gone.
export default Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  yield* sql`ALTER TABLE learning_proposition_sources ADD COLUMN project_id TEXT`;
  yield* sql`
    UPDATE learning_proposition_sources SET project_id = (
      SELECT t.project_id FROM orchestration_v2_projection_threads t
      WHERE t.thread_id = learning_proposition_sources.thread_id
    )
  `;
});
