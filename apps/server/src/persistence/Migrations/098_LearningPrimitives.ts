import * as Effect from "effect/Effect";
import * as SqlClient from "effect/sql/SqlClient";

export default Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  yield* sql`
    CREATE TABLE learning_sequences (
      sequence_id TEXT PRIMARY KEY,
      thread_id TEXT NOT NULL,
      title TEXT NOT NULL,
      plan_node_id TEXT,
      targets_json TEXT NOT NULL,
      beats_json TEXT NOT NULL,
      status TEXT NOT NULL,
      results_json TEXT,
      paused_at_beat INTEGER,
      completed_at TEXT,
      created_at TEXT NOT NULL
    )
  `;
  yield* sql`
    CREATE INDEX learning_sequences_thread_idx
    ON learning_sequences(thread_id, created_at)
  `;
  yield* sql`
    CREATE TABLE learning_field_guides (
      guide_id TEXT PRIMARY KEY,
      thread_id TEXT NOT NULL UNIQUE,
      project_id TEXT,
      topic_id TEXT,
      title TEXT NOT NULL,
      summary TEXT NOT NULL,
      invariants_json TEXT NOT NULL,
      traps_json TEXT NOT NULL,
      lab_attachment_id TEXT,
      lab_title TEXT,
      lab_height INTEGER,
      updated_at TEXT NOT NULL
    )
  `;
  yield* sql`
    CREATE INDEX learning_field_guides_project_idx
    ON learning_field_guides(project_id, updated_at)
  `;
});
