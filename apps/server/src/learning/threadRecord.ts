import * as NodeSqliteClient from "@aprende/shared/nodeSqliteClient";
import {
  LearningAnswer,
  LearningAssessment,
  LearningFadedStep,
  LearningFieldGuideTrap,
  LearningPlan,
  LearningProblemAttempt,
  LearningProblemCanvasView,
  LearningProblemConclusion,
  LearningProblemCritique,
  LearningProblemLabView,
  LearningProblemTarget,
  LearningProblemWorkspace,
  LearningSequenceBeatResult,
  LearningSequenceBeatView,
  LearningSessionMode,
  type LearningFieldGuide,
  type LearningPhase,
  type LearningProblemCritiqueView,
  type LearningProblemFadedView,
  type LearningProblemMatch,
  type LearningProblemView,
  type LearningQuestionView,
  type LearningSequenceView,
  type ProjectId,
  type ThreadId,
} from "@aprende/contracts";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import * as SqlClient from "effect/sql/SqlClient";

import {
  gradeCritique,
  gradeMatch,
  type StoredProblem,
  type StoredQuestion,
} from "./learningLogic.ts";
import { makeLifecycle } from "./propositionLifecycle.ts";

export interface QuestionRow {
  readonly question_id: string;
  readonly thread_id: string;
  readonly purpose: string;
  readonly format: string;
  readonly prompt: string;
  readonly options_json: string;
  readonly correct_options_json: string;
  readonly allow_multiple: number;
  readonly model_answer: string | null;
  readonly explanation: string | null;
  readonly plan_node_id: string | null;
  readonly status: string;
  readonly answer_json: string | null;
  readonly created_at: string;
}

export interface ProblemRow {
  readonly problem_id: string;
  readonly thread_id: string;
  readonly mode: string;
  readonly statement: string;
  readonly parts_json: string | null;
  readonly targets_json: string;
  readonly model_solution: string;
  readonly hints_json: string;
  readonly hints_used: number;
  readonly retest_of: string | null;
  readonly plan_node_id: string | null;
  readonly status: string;
  readonly attempt_json: string | null;
  readonly conclusion_json: string | null;
  readonly workspace_json: string | null;
  readonly match_json: string | null;
  readonly canvas_json: string | null;
  readonly lab_json: string | null;
  readonly faded_json: string | null;
  readonly critique_json: string | null;
  readonly created_at: string;
}

export interface SequenceRow {
  readonly sequence_id: string;
  readonly thread_id: string;
  readonly title: string;
  readonly plan_node_id: string | null;
  readonly targets_json: string;
  readonly beats_json: string;
  readonly status: string;
  readonly results_json: string | null;
  readonly paused_at_beat: number | null;
  readonly completed_at: string | null;
  readonly created_at: string;
}

export interface FieldGuideRow {
  readonly guide_id: string;
  readonly thread_id: string;
  readonly project_id: string | null;
  readonly topic_id: string | null;
  readonly title: string;
  readonly summary: string;
  readonly invariants_json: string;
  readonly traps_json: string;
  readonly lab_attachment_id: string | null;
  readonly lab_title: string | null;
  readonly lab_height: number | null;
  readonly updated_at: string;
}

export const StringsJson = Schema.fromJsonString(Schema.Array(Schema.String));
export const IntsJson = Schema.fromJsonString(Schema.Array(Schema.Int));
export const decodeStrings = Schema.decodeUnknownSync(StringsJson);
const decodeInts = Schema.decodeUnknownSync(IntsJson);
const decodeAnswer = Schema.decodeUnknownSync(Schema.fromJsonString(LearningAnswer));
const decodePlan = Schema.decodeUnknownSync(Schema.fromJsonString(LearningPlan));
export const decodeAssessment = Schema.decodeUnknownSync(Schema.fromJsonString(LearningAssessment));
export const TargetsJson = Schema.fromJsonString(Schema.Array(LearningProblemTarget));
export const decodeTargets = Schema.decodeUnknownSync(TargetsJson);
const decodeAttempt = Schema.decodeUnknownSync(Schema.fromJsonString(LearningProblemAttempt));
export const decodeConclusion = Schema.decodeUnknownSync(
  Schema.fromJsonString(LearningProblemConclusion),
);
const decodeWorkspace = Schema.decodeUnknownSync(Schema.fromJsonString(LearningProblemWorkspace));
const decodeCanvas = Schema.decodeUnknownSync(Schema.fromJsonString(LearningProblemCanvasView));
export const LabJson = Schema.fromJsonString(LearningProblemLabView);
const decodeLab = Schema.decodeUnknownSync(LabJson);
export const FadedJson = Schema.fromJsonString(Schema.Array(LearningFadedStep));
const decodeFaded = Schema.decodeUnknownSync(FadedJson);
export const CritiqueJson = Schema.fromJsonString(LearningProblemCritique);
const decodeCritique = Schema.decodeUnknownSync(CritiqueJson);
export const SequenceBeatsJson = Schema.fromJsonString(Schema.Array(LearningSequenceBeatView));
const decodeSequenceBeats = Schema.decodeUnknownSync(SequenceBeatsJson);
export const SequenceResultsJson = Schema.fromJsonString(Schema.Array(LearningSequenceBeatResult));
const decodeSequenceResults = Schema.decodeUnknownSync(SequenceResultsJson);
export const FieldGuideTrapsJson = Schema.fromJsonString(Schema.Array(LearningFieldGuideTrap));
const decodeFieldGuideTraps = Schema.decodeUnknownSync(FieldGuideTrapsJson);
/** A match in the order the learner sees, shuffled once when it is posed. */
export const MatchJson = Schema.fromJsonString(
  Schema.Struct({
    options: Schema.Array(Schema.String),
    items: Schema.Array(
      Schema.Struct({
        prompt: Schema.String,
        answer: Schema.Int,
        target: Schema.optional(Schema.String),
      }),
    ),
  }),
);
const decodeMatch = Schema.decodeUnknownSync(MatchJson);
const isSessionMode = Schema.is(LearningSessionMode);

export const storedQuestion = (row: QuestionRow): StoredQuestion => ({
  id: row.question_id,
  purpose: row.purpose as StoredQuestion["purpose"],
  format: row.format as StoredQuestion["format"],
  prompt: row.prompt,
  options: decodeStrings(row.options_json),
  correctOptions: decodeInts(row.correct_options_json),
  allowMultiple: row.allow_multiple === 1,
  modelAnswer: row.model_answer,
  explanation: row.explanation,
});

export const questionView = (row: QuestionRow): LearningQuestionView => {
  const question = storedQuestion(row);
  const answer = row.answer_json === null ? null : decodeAnswer(row.answer_json);
  return {
    id: question.id,
    threadId: row.thread_id as ThreadId,
    purpose: question.purpose,
    format: question.format,
    prompt: question.prompt,
    options: question.options,
    allowMultiple: question.allowMultiple,
    planNodeId: row.plan_node_id,
    status: row.status as LearningQuestionView["status"],
    createdAt: row.created_at,
    answer,
    // The committed answer stays on the server until the learner has answered.
    reveal:
      row.status === "answered"
        ? {
            correctOptions: question.correctOptions,
            modelAnswer: question.modelAnswer,
            explanation: question.explanation,
          }
        : null,
  };
};

export const storedProblem = (row: ProblemRow): StoredProblem => ({
  id: row.problem_id,
  mode: row.mode as StoredProblem["mode"],
  statement: row.statement,
  parts: row.parts_json === null ? [] : decodeStrings(row.parts_json),
  targets: decodeTargets(row.targets_json),
  hintCount: decodeStrings(row.hints_json).length,
  retestOf: row.retest_of,
  planNodeId: row.plan_node_id,
  workspace: row.workspace_json === null ? null : decodeWorkspace(row.workspace_json),
  match: row.match_json === null ? null : decodeMatch(row.match_json),
  canvas: row.canvas_json === null ? null : decodeCanvas(row.canvas_json),
  lab: row.lab_json === null ? null : decodeLab(row.lab_json),
  faded: row.faded_json === null ? null : decodeFaded(row.faded_json),
  critique: row.critique_json === null ? null : decodeCritique(row.critique_json),
});

export const problemView = (row: ProblemRow): LearningProblemView => {
  const problem = storedProblem(row);
  const hints = decodeStrings(row.hints_json);
  const attempt = row.attempt_json === null ? null : decodeAttempt(row.attempt_json);
  // The solution, the hints not yet asked for and the match answers stay on the server until it is concluded.
  const concluded = row.status === "concluded";
  const { match } = problem;
  const results =
    match === null || !concluded || attempt === null
      ? null
      : gradeMatch(match, problem.targets, attempt).results;
  return {
    id: problem.id,
    threadId: row.thread_id as ThreadId,
    mode: problem.mode,
    statement: problem.statement,
    parts: problem.parts,
    targets: problem.targets,
    retestOf: problem.retestOf,
    planNodeId: problem.planNodeId,
    status: row.status as LearningProblemView["status"],
    hints: concluded ? hints : hints.slice(0, row.hints_used),
    hintCount: hints.length,
    hintsUsed: row.hints_used,
    createdAt: row.created_at,
    attempt,
    conclusion: row.conclusion_json === null ? null : decodeConclusion(row.conclusion_json),
    modelSolution: concluded ? row.model_solution : null,
    workspace: problem.workspace,
    match:
      match === null
        ? null
        : ({
            options: match.options,
            items: match.items.map((item, index) => ({
              prompt: item.prompt,
              answer: concluded ? item.answer : null,
              correct: results?.[index] ?? null,
            })),
          } satisfies LearningProblemMatch),
    canvas: problem.canvas,
    lab: problem.lab ?? null,
    faded:
      problem.faded === undefined || problem.faded === null
        ? null
        : ({
            steps: problem.faded.map((step) =>
              step.kind === "given"
                ? step
                : {
                    kind: "blank" as const,
                    ...(step.label === undefined ? {} : { label: step.label }),
                    prompt: step.prompt,
                    ...(step.options && { options: step.options }),
                    expected: concluded ? (step.expected ?? null) : null,
                  },
            ),
          } satisfies LearningProblemFadedView),
    critique:
      problem.critique === undefined || problem.critique === null
        ? null
        : ({
            steps: problem.critique.steps,
            allowMultiple: problem.critique.allowMultiple === true,
            flawedSteps:
              row.status === "submitted" || concluded ? [...problem.critique.flawedSteps] : null,
            pickedCorrect:
              (row.status === "submitted" || concluded) && attempt !== null
                ? (attempt.critiqueCorrect ??
                  gradeCritique(problem.critique, attempt.critiqueSteps, attempt.gaveUp))
                : null,
          } satisfies LearningProblemCritiqueView),
  };
};

export const sequenceView = (row: SequenceRow): LearningSequenceView => ({
  id: row.sequence_id,
  threadId: row.thread_id as ThreadId,
  title: row.title,
  planNodeId: row.plan_node_id,
  targets: decodeTargets(row.targets_json),
  beats: decodeSequenceBeats(row.beats_json),
  status: row.status as LearningSequenceView["status"],
  createdAt: row.created_at,
  results: row.results_json === null ? null : decodeSequenceResults(row.results_json),
  pausedAtBeat: row.paused_at_beat,
  completedAt: row.completed_at,
});

export const fieldGuideView = (row: FieldGuideRow): LearningFieldGuide => ({
  id: row.guide_id,
  threadId: row.thread_id as ThreadId,
  projectId: row.project_id === null ? null : (row.project_id as ProjectId),
  topicId: row.topic_id,
  title: row.title,
  summary: row.summary,
  invariants: decodeStrings(row.invariants_json),
  traps: decodeFieldGuideTraps(row.traps_json),
  labAttachmentId: row.lab_attachment_id,
  labTitle: row.lab_title,
  labHeight: row.lab_height,
  updatedAt: row.updated_at,
});

/**
 * Reads of one session's learning record that need only the database. LearningService builds on
 * them, and so does TutorInstructions, which provider adapters get and LearningService cannot reach.
 */
export const makeThreadRecord = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;

  /** Which ideas are deleted or merged away, read once per operation that resolves ids. */
  const loadLifecycle = Effect.fn("LearningService.loadLifecycle")(function* () {
    const rows = yield* sql<{
      proposition_id: string;
      created_at: string;
      deleted_at: string | null;
      merged_into: string | null;
    }>`
      SELECT proposition_id, created_at, deleted_at, merged_into FROM learning_propositions
      WHERE deleted_at IS NOT NULL OR merged_into IS NOT NULL
    `;
    return makeLifecycle(
      rows.map((row) => ({
        id: row.proposition_id,
        createdAt: row.created_at,
        deletedAt: row.deleted_at,
        mergedInto: row.merged_into,
      })),
    );
  });

  const readPlan = (threadId: ThreadId) =>
    sql<{
      plan_json: string;
    }>`SELECT plan_json FROM learning_plans WHERE thread_id = ${threadId}`.pipe(
      Effect.map((rows) => (rows[0] === undefined ? null : decodePlan(rows[0].plan_json))),
    );

  const readSessionMode = (threadId: ThreadId) =>
    sql<{ mode: string }>`SELECT mode FROM learning_sessions WHERE thread_id = ${threadId}`.pipe(
      Effect.map((rows) => {
        const mode = rows[0]?.mode;
        return isSessionMode(mode) ? mode : null;
      }),
    );

  // A card and the tutor's copy of the learner's work name each target as the idea reads now:
  // renamed, or merged into another, and two targets merged into one as one.
  const resolveTargetBatch = Effect.fn("LearningService.resolveTargetBatch")(function* (
    ids: ReadonlyArray<string>,
  ) {
    const lifecycle = yield* loadLifecycle();
    const names = new Map(
      (yield* sql<{ proposition_id: string; name: string }>`
        SELECT proposition_id, name FROM learning_propositions
        WHERE proposition_id IN ${sql.in([...new Set(ids.map(lifecycle.canonical))])}
      `).map((row) => [row.proposition_id, row.name]),
    );
    return { lifecycle, names };
  });

  const applyCurrentTargets = <
    Problem extends { readonly targets: ReadonlyArray<LearningProblemTarget> },
  >(
    problems: ReadonlyArray<Problem>,
    resolved: {
      readonly lifecycle: ReturnType<typeof makeLifecycle>;
      readonly names: ReadonlyMap<string, string>;
    },
  ): Array<Problem> =>
    problems.map((problem) => {
      const current = problem.targets.map((target) => {
        if (target.propositionId === null || !resolved.lifecycle.isLive(target.propositionId))
          return target;
        const id = resolved.lifecycle.canonical(target.propositionId);
        return { name: resolved.names.get(id) ?? target.name, propositionId: id };
      });
      return {
        ...problem,
        targets: [
          ...new Map(
            current.map((target) => [target.propositionId ?? `name:${target.name}`, target]),
          ).values(),
        ],
      };
    });

  const withCurrentTargets = Effect.fn("LearningService.withCurrentTargets")(function* <
    Problem extends { readonly targets: ReadonlyArray<LearningProblemTarget> },
  >(problems: ReadonlyArray<Problem>) {
    const ids = [
      ...new Set(
        problems.flatMap((problem) =>
          problem.targets.flatMap((target) =>
            target.propositionId === null ? [] : [target.propositionId],
          ),
        ),
      ),
    ];
    if (ids.length === 0) return problems;
    const resolved = yield* resolveTargetBatch(ids);
    return applyCurrentTargets(problems, resolved);
  });

  /** The live ideas this session recorded, as they read now, in the order it first recorded them. */
  const recordedIdeas = Effect.fn("ThreadRecord.recordedIdeas")(function* (threadId: ThreadId) {
    const sources = yield* sql<{ proposition_id: string }>`
      SELECT proposition_id FROM learning_proposition_sources WHERE thread_id = ${threadId}
      ORDER BY created_at, rowid
    `;
    if (sources.length === 0) return { lifecycle: null, ideas: [] };
    const lifecycle = yield* loadLifecycle();
    const ids = [
      ...new Set(
        sources.flatMap((source) =>
          lifecycle.isLive(source.proposition_id)
            ? [lifecycle.canonical(source.proposition_id)]
            : [],
        ),
      ),
    ];
    if (ids.length === 0) return { lifecycle, ideas: [] };
    const names = new Map(
      (yield* sql<{ proposition_id: string; name: string }>`
        SELECT proposition_id, name FROM learning_propositions
        WHERE proposition_id IN ${sql.in(ids)}
      `).map((row) => [row.proposition_id, row.name]),
    );
    return {
      lifecycle,
      ideas: ids.flatMap((id) => {
        const name = names.get(id);
        return name === undefined ? [] : [{ id, name }];
      }),
    };
  });

  /** The session's own record: its cards, starting point, plan and where teaching stands. */
  const readThreadRecord = Effect.fn("ThreadRecord.read")(function* (threadId: ThreadId) {
    const [questionRows, assessmentRows, problemRows, sequenceRows, guideRows, plan, rawMode] =
      yield* Effect.all(
        [
          sql<QuestionRow>`
            SELECT * FROM learning_questions WHERE thread_id = ${threadId} ORDER BY created_at, rowid
          `,
          sql<{ assessment_json: string }>`
            SELECT assessment_json FROM learning_assessments WHERE thread_id = ${threadId}
          `,
          sql<ProblemRow>`
            SELECT * FROM learning_problems WHERE thread_id = ${threadId} ORDER BY created_at, rowid
          `,
          sql<SequenceRow>`
            SELECT * FROM learning_sequences WHERE thread_id = ${threadId} ORDER BY created_at, rowid
          `,
          sql<FieldGuideRow>`
            SELECT * FROM learning_field_guides WHERE thread_id = ${threadId} LIMIT 1
          `,
          readPlan(threadId),
          readSessionMode(threadId),
        ],
        { concurrency: "unbounded" },
      );
    const mode = rawMode ?? "lesson";
    const assessment =
      assessmentRows[0] === undefined ? null : decodeAssessment(assessmentRows[0].assessment_json);
    const questions = questionRows.map(questionView);
    const rawProblems = problemRows.map(problemView);
    const rawSequences = sequenceRows.map(sequenceView);
    const targetIds = [
      ...new Set(
        [...rawProblems, ...rawSequences].flatMap((item) =>
          item.targets.flatMap((target) =>
            target.propositionId === null ? [] : [target.propositionId],
          ),
        ),
      ),
    ];
    const resolvedTargets = targetIds.length === 0 ? null : yield* resolveTargetBatch(targetIds);
    const problems =
      resolvedTargets === null ? rawProblems : applyCurrentTargets(rawProblems, resolvedTargets);
    const sequences =
      resolvedTargets === null ? rawSequences : applyCurrentTargets(rawSequences, resolvedTargets);
    const fieldGuide = guideRows[0] === undefined ? null : fieldGuideView(guideRows[0]);
    const activeCards = [...questions, ...problems, ...sequences].filter(
      (item) => item.planNodeId !== null && item.status !== "queued" && item.status !== "skipped",
    );
    const openCard = activeCards.findLast((item) => item.status === "open");
    const currentNodeId =
      openCard?.planNodeId ??
      activeCards.toSorted((a, b) => a.createdAt.localeCompare(b.createdAt)).at(-1)?.planNodeId ??
      null;
    const phase: LearningPhase =
      mode !== "lesson" || plan
        ? "teach"
        : assessment
          ? "plan"
          : questions.some((q) => q.purpose === "measure")
            ? "measure"
            : "teach";
    return {
      mode,
      phase,
      questions,
      problems,
      sequences,
      fieldGuide,
      assessment,
      plan,
      currentNodeId,
    };
  }, NodeSqliteClient.readOnly);

  return {
    loadLifecycle,
    readPlan,
    readSessionMode,
    withCurrentTargets,
    recordedIdeas,
    readThreadRecord,
  };
});
