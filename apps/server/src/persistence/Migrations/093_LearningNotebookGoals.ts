import * as Effect from "effect/Effect";
import * as SqlClient from "effect/sql/SqlClient";

export default Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  // One row per notebook with a goal; clearing every field deletes it. exam_date is a calendar
  // date (YYYY-MM-DD) in the learner's own day.
  yield* sql`
    CREATE TABLE learning_notebook_goals (
      project_id TEXT PRIMARY KEY,
      goal_kind TEXT,
      goal_text TEXT,
      exam_date TEXT,
      updated_at TEXT NOT NULL
    )
  `;
  // A session's briefing goes out once, on its first outline read, and never again, even after a
  // restart or a compaction.
  yield* sql`
    CREATE TABLE learning_session_briefings (
      thread_id TEXT PRIMARY KEY,
      delivered_at TEXT NOT NULL
    )
  `;
  // Sessions from before briefings existed are past their first outline read.
  yield* sql`
    INSERT INTO learning_session_briefings (thread_id, delivered_at)
    SELECT thread_id, strftime('%Y-%m-%dT%H:%M:%fZ', 'now') FROM orchestration_v2_projection_threads
  `;
});
