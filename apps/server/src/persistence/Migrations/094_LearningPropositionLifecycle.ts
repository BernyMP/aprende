import * as Effect from "effect/Effect";
import * as SqlClient from "effect/sql/SqlClient";

export default Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  // The learner deletes and merges ideas; nothing that names an idea is rewritten, so readers
  // resolve a merged-away id to its survivor and hide a deleted one, and both can be undone.
  yield* sql`ALTER TABLE learning_propositions ADD COLUMN deleted_at TEXT`;
  yield* sql`ALTER TABLE learning_propositions ADD COLUMN merged_into TEXT`;
  // What undoing the merge needs: when it happened and the survivor's review just before it.
  yield* sql`ALTER TABLE learning_propositions ADD COLUMN merge_snapshot_json TEXT`;
});
