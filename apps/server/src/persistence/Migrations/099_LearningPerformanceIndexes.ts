import * as Effect from "effect/Effect";
import * as SqlClient from "effect/sql/SqlClient";

export default Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  yield* sql`
    CREATE INDEX learning_propositions_live_idx
    ON learning_propositions(merged_into, deleted_at)
  `;
  yield* sql`
    CREATE INDEX learning_questions_answered_at_idx
    ON learning_questions(json_extract(answer_json, '$.answeredAt'))
    WHERE answer_json IS NOT NULL
  `;
  yield* sql`
    CREATE INDEX learning_problems_submitted_at_idx
    ON learning_problems(json_extract(attempt_json, '$.submittedAt'))
    WHERE attempt_json IS NOT NULL
  `;
  yield* sql`
    CREATE INDEX learning_proposition_sources_prop_idx
    ON learning_proposition_sources(proposition_id)
  `;
  yield* sql`
    CREATE INDEX learning_proposition_sources_created_idx
    ON learning_proposition_sources(created_at)
  `;
  yield* sql`
    CREATE INDEX learning_chains_conclusion_idx
    ON learning_chains(conclusion_id)
  `;
});
