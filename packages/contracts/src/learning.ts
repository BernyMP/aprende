import * as Schema from "effect/Schema";

import { IsoDateTime, ProjectId, ThreadId, TrimmedNonEmptyString } from "./baseSchemas.ts";
import { ChatImageAttachment } from "./chatAttachment.ts";

export const LEARNING_MAX_OPTIONS = 6;
export const LEARNING_MAX_PROMPT_WORDS = 35;
export const LEARNING_MAX_OPTION_WORDS = 12;
export const LEARNING_MAX_TUTOR_WORDS = 50;
export const LEARNING_MAX_TUTOR_LINES = 3;
export const LearningWrittenTask = Schema.Literals(["writing", "proof"]);
export type LearningWrittenTask = typeof LearningWrittenTask.Type;

/** The tutor's MCP tools, which clients render as learning cards instead of tool rows. */
export const LEARNING_TOOL_NAMES = [
  "ask_question",
  "pose_problem",
  "conclude_problem",
  "run_sequence",
  "set_plan",
  "set_map",
  "graph_search",
  "graph_record",
  "review_due",
  "set_profile",
  "get_outline",
] as const;

/** Tools earlier tutors called. Sessions that called them still render their cards. */
export const RETIRED_LEARNING_TOOL_NAMES = [
  "finish_measuring",
  "publish_field_guide",
  "propose_outline",
  "mark_topic_learned",
  "name_notebook",
  "set_notebook_goal",
] as const;
export type LearningToolName =
  | (typeof LEARNING_TOOL_NAMES)[number]
  | (typeof RETIRED_LEARNING_TOOL_NAMES)[number];

/** The MCP tools a tutor session can see; the CLI and outside agents see the rest too. */
export const TUTOR_MCP_TOOL_NAMES: ReadonlyArray<string> = [
  ...LEARNING_TOOL_NAMES,
  "html_preview",
  "html_render",
];
const LEARNING_MAX_TEXT_CHARS = 8_000;

const BoundedText = TrimmedNonEmptyString.check(Schema.isMaxLength(LEARNING_MAX_TEXT_CHARS));

/** New questions are checks. Older sessions can have intake, measurement and prediction cards. */
export const LearningQuestionPurpose = Schema.Literals(["goal", "measure", "predict", "check"]);
export type LearningQuestionPurpose = typeof LearningQuestionPurpose.Type;

/** `choice` is graded by the app; `recall` is answered in the learner's words and graded by the tutor. */
export const LearningQuestionFormat = Schema.Literals(["choice", "recall"]);
export type LearningQuestionFormat = typeof LearningQuestionFormat.Type;

export const LearningQuestionStatus = Schema.Literals(["open", "queued", "answered", "skipped"]);
export type LearningQuestionStatus = typeof LearningQuestionStatus.Type;

export const LearningAnswer = Schema.Struct({
  selectedOptions: Schema.Array(Schema.Int),
  text: Schema.optional(Schema.String),
  dontKnow: Schema.Boolean,
  /** For a recall question: the picture of the learner's sketch the tutor was sent. */
  sketch: Schema.optional(ChatImageAttachment),
  /** null when the app does not grade the question (goal and recall questions). */
  correct: Schema.NullOr(Schema.Boolean),
  answeredAt: IsoDateTime,
});
export type LearningAnswer = typeof LearningAnswer.Type;

/** What the learner may see. The committed answer is only present once the question is answered. */
export const LearningQuestionView = Schema.Struct({
  id: TrimmedNonEmptyString,
  threadId: ThreadId,
  purpose: LearningQuestionPurpose,
  format: LearningQuestionFormat,
  prompt: Schema.String,
  options: Schema.Array(Schema.String),
  allowMultiple: Schema.Boolean,
  planNodeId: Schema.NullOr(Schema.String),
  status: LearningQuestionStatus,
  createdAt: IsoDateTime,
  answer: Schema.NullOr(LearningAnswer),
  reveal: Schema.NullOr(
    Schema.Struct({
      correctOptions: Schema.Array(Schema.Int),
      modelAnswer: Schema.NullOr(Schema.String),
      explanation: Schema.NullOr(Schema.String),
    }),
  ),
});
export type LearningQuestionView = typeof LearningQuestionView.Type;

/** Older plans may record a preferred approach. It never gates practice. */
export const LearningPlanApproach = Schema.Literals(["worked", "problem"]);
export type LearningPlanApproach = typeof LearningPlanApproach.Type;

export const LearningPlanNode = Schema.Struct({
  id: TrimmedNonEmptyString.check(Schema.isMaxLength(80)),
  title: BoundedText,
  summary: Schema.optional(Schema.String),
  approach: Schema.optional(LearningPlanApproach),
  /** The notebook topic this step belongs to; steps saved before this carry none. */
  topicId: Schema.optional(Schema.String),
});
export type LearningPlanNode = typeof LearningPlanNode.Type;

export const LearningPlanEdge = Schema.Struct({
  from: TrimmedNonEmptyString,
  to: TrimmedNonEmptyString,
});
export type LearningPlanEdge = typeof LearningPlanEdge.Type;

export const LearningPlan = Schema.Struct({
  nodes: Schema.Array(LearningPlanNode),
  edges: Schema.Array(LearningPlanEdge),
  version: Schema.Int,
  updatedAt: IsoDateTime,
  /** The notebook topic the plan teaches; plans saved before this carry none. */
  topicId: Schema.optional(Schema.String),
  /** When the plan began for its topic; only work answered since counts toward its steps. */
  since: Schema.optional(IsoDateTime),
});
export type LearningPlan = typeof LearningPlan.Type;

/**
 * How much of a strand holds. `solid` needs no teaching, `partial` holds up to a point, and `new`
 * has nothing to build on yet.
 */
export const LearningStrandLevel = Schema.Literals(["solid", "partial", "new"]);
export type LearningStrandLevel = typeof LearningStrandLevel.Type;

/** Assessments saved before strands had a level carry `startFrom` and no `level`. */
export const LearningStrand = Schema.Struct({
  name: BoundedText,
  level: Schema.optional(LearningStrandLevel),
  solid: Schema.optional(Schema.String),
  breaksAt: Schema.optional(Schema.String),
  misconceptions: Schema.optional(Schema.String),
  startFrom: Schema.optional(Schema.String),
});
export type LearningStrand = typeof LearningStrand.Type;

const BLANK_PHRASE = /^((not found|not applicable|none|nothing|unknown|n\/a|-)(\W.{0,24})?)?$/i;

/** Whether a strand phrase says nothing, like "Not found" or "None observed." */
export const isBlankStrandPhrase = (phrase: string | undefined): boolean =>
  BLANK_PHRASE.test(phrase?.trim() ?? "");

/** A strand's level; older assessments said it in their text, such as "Not found". */
export const learningStrandLevel = (strand: LearningStrand): LearningStrandLevel => {
  if (strand.level !== undefined) return strand.level;
  if (isBlankStrandPhrase(strand.breaksAt)) return "solid";
  return isBlankStrandPhrase(strand.solid) ? "new" : "partial";
};

export const LearningAssessment = Schema.Struct({
  goal: BoundedText,
  strands: Schema.Array(LearningStrand),
  summary: Schema.optional(Schema.String),
  updatedAt: IsoDateTime,
});
export type LearningAssessment = typeof LearningAssessment.Type;

/**
 * What a practice problem asks for. `recall` produces a fact, definition or derivation from
 * memory. `discriminate` tells apart cases that look alike. `compose` applies ideas in a new situation.
 */
export const LearningProblemMode = Schema.Literals(["recall", "discriminate", "compose"]);
export type LearningProblemMode = typeof LearningProblemMode.Type;

/**
 * `submitted` waits for a tutor verdict. The app concludes match, critique and tap blanks on
 * submit. `skipped` was replaced before the learner submitted.
 */
export const LearningProblemStatus = Schema.Literals([
  "open",
  "queued",
  "submitted",
  "concluded",
  "skipped",
]);
export type LearningProblemStatus = typeof LearningProblemStatus.Type;

export const LearningProblemOutcome = Schema.Literals(["solved", "partial", "missed"]);
export type LearningProblemOutcome = typeof LearningProblemOutcome.Type;

export const LearningMissType = Schema.Literals(["slip", "gap", "misconception"]);
export type LearningMissType = typeof LearningMissType.Type;

export const LearningProblemTarget = Schema.Struct({
  name: Schema.String,
  /** Set when the tutor named a proposition of the knowledge graph. */
  propositionId: Schema.NullOr(Schema.String),
});
export type LearningProblemTarget = typeof LearningProblemTarget.Type;

/** Caps on a practice workspace and its check runs. */
export const LEARNING_MAX_WORKSPACE_FILES = 20;
export const LEARNING_MAX_WORKSPACE_FILE_CHARS = 100_000;
export const LEARNING_CHECK_TIMEOUT_SECONDS = 30;
export const LEARNING_CHECK_MAX_OUTPUT_BYTES = 64 * 1024;

/** A coding problem's files. `folder` is relative to the session's folder and `files` to `folder`, both with `/`. */
export const LearningProblemWorkspace = Schema.Struct({
  folder: Schema.String,
  files: Schema.Array(Schema.String),
  /** Run in `folder` by the learner's Run button and on submit; null when the tutor gave none. */
  checkCommand: Schema.NullOr(Schema.String),
});
export type LearningProblemWorkspace = typeof LearningProblemWorkspace.Type;

/** How a check command ended. */
export const LearningCheckOutcome = Schema.Struct({
  /** null when the command timed out or could not start. */
  exitCode: Schema.NullOr(Schema.Int),
  timedOut: Schema.Boolean,
});
export type LearningCheckOutcome = typeof LearningCheckOutcome.Type;

/** One run of a workspace's check command. Output is stdout and stderr together, capped. */
export const LearningCheckRun = Schema.Struct({
  ...LearningCheckOutcome.fields,
  output: Schema.String,
  truncated: Schema.Boolean,
});
export type LearningCheckRun = typeof LearningCheckRun.Type;

/**
 * Caps on a canvas problem's starter drawing and on the scene the learner hands in. Positions
 * and sizes count cells of a coarse grid from the top left.
 */
export const LEARNING_MAX_CANVAS_ELEMENTS = 40;
export const LEARNING_CANVAS_GRID_CELLS = 24;
export const LEARNING_MAX_CANVAS_LABEL_CHARS = 80;
export const LEARNING_MAX_CANVAS_SCENE_BYTES = 1024 * 1024;

export const LearningCanvasElementKind = Schema.Literals([
  "box",
  "ellipse",
  "diamond",
  "text",
  "arrow",
]);
export type LearningCanvasElementKind = typeof LearningCanvasElementKind.Type;

/**
 * One starter element. Shapes and text sit at `x`, `y`; shapes may give `w`, `h`. An arrow joins
 * `from` to `to` by element id. A fixed element is one the learner cannot move or delete.
 */
export const LearningCanvasElement = Schema.Struct({
  id: Schema.String,
  kind: LearningCanvasElementKind,
  label: Schema.optional(Schema.String),
  x: Schema.optional(Schema.Int),
  y: Schema.optional(Schema.Int),
  w: Schema.optional(Schema.Int),
  h: Schema.optional(Schema.Int),
  from: Schema.optional(Schema.String),
  to: Schema.optional(Schema.String),
  fixed: Schema.optional(Schema.Boolean),
});
export type LearningCanvasElement = typeof LearningCanvasElement.Type;

export const LearningCanvasAxes = Schema.Struct({
  xLabel: Schema.optional(Schema.String),
  yLabel: Schema.optional(Schema.String),
  xMin: Schema.optional(Schema.Finite),
  xMax: Schema.optional(Schema.Finite),
  yMin: Schema.optional(Schema.Finite),
  yMax: Schema.optional(Schema.Finite),
});
export type LearningCanvasAxes = typeof LearningCanvasAxes.Type;

/** What a canvas problem starts the learner's drawing with; no elements is an empty canvas. */
export const LearningProblemCanvas = Schema.Struct({
  background: Schema.Literals(["blank", "grid", "axes"]),
  axes: Schema.optional(LearningCanvasAxes),
  elements: Schema.optional(Schema.Array(LearningCanvasElement)),
});
export type LearningProblemCanvas = typeof LearningProblemCanvas.Type;

/**
 * A canvas problem as the learner sees it. `sketch` is the learner's `.excalidraw` file, relative
 * to the session's folder with `/`; the client writes it, compiling the starter on first open.
 */
export const LearningProblemCanvasView = Schema.Struct({
  ...LearningProblemCanvas.fields,
  elements: Schema.Array(LearningCanvasElement),
  sketch: Schema.String,
});
export type LearningProblemCanvasView = typeof LearningProblemCanvasView.Type;

/** A problem with several separate answers lists them as parts; each gets its own answer field. */
export const LEARNING_MAX_PROBLEM_PARTS = 8;
export const LEARNING_MAX_PROBLEM_PART_CHARS = 300;

/** A match problem's caps: named options to pick from, and cases that each take one pick. */
export const LEARNING_MAX_MATCH_OPTIONS = 8;
export const LEARNING_MAX_MATCH_ITEMS = 8;
export const LEARNING_MAX_MATCH_OPTION_CHARS = 100;

/**
 * A problem answered by picking one of `options` for each item; the app grades it. Options are
 * in the order the learner sees. `answer` and `correct` are null until the problem is concluded.
 */
export const LearningProblemMatch = Schema.Struct({
  options: Schema.Array(Schema.String),
  items: Schema.Array(
    Schema.Struct({
      prompt: Schema.String,
      answer: Schema.NullOr(Schema.Int),
      correct: Schema.NullOr(Schema.Boolean),
    }),
  ),
});
export type LearningProblemMatch = typeof LearningProblemMatch.Type;

/** Caps on a problem's interactive micro-lab and the state the learner reports back. */
export const LEARNING_MAX_LAB_HTML_CHARS = 512_000;
export const LEARNING_MAX_LAB_TITLE_CHARS = 200;
export const LEARNING_MAX_LAB_GOAL_CHARS = 400;
const LEARNING_MAX_LAB_SUMMARY_CHARS = 1_000;
const LEARNING_MAX_LAB_VALUES_JSON_CHARS = 6_000;
const LEARNING_MAX_LAB_CHECKS = 12;

export const LearningLabCheck = Schema.Struct({
  label: TrimmedNonEmptyString.check(Schema.isMaxLength(200)),
  passed: Schema.Boolean,
});
export type LearningLabCheck = typeof LearningLabCheck.Type;

/** What an interactive micro-lab reports back when the learner manipulates it and submits. */
export const LearningLabSubmission = Schema.Struct({
  summary: TrimmedNonEmptyString.check(Schema.isMaxLength(LEARNING_MAX_LAB_SUMMARY_CHARS)),
  /** Structured key/value parameters serialized as JSON (capped on submit). */
  valuesJson: Schema.optional(
    Schema.String.check(Schema.isMaxLength(LEARNING_MAX_LAB_VALUES_JSON_CHARS)),
  ),
  checks: Schema.optional(
    Schema.Array(LearningLabCheck).check(Schema.isMaxLength(LEARNING_MAX_LAB_CHECKS)),
  ),
  /** Optional hint from the lab itself that its built-in target condition was satisfied. */
  autoSolved: Schema.optional(Schema.Boolean),
});
export type LearningLabSubmission = typeof LearningLabSubmission.Type;

/** What the tutor passes to pose an interactive micro-lab problem. */
export const LearningProblemLab = Schema.Struct({
  title: TrimmedNonEmptyString.check(Schema.isMaxLength(LEARNING_MAX_LAB_TITLE_CHARS)),
  html: TrimmedNonEmptyString.check(Schema.isMaxLength(LEARNING_MAX_LAB_HTML_CHARS)),
  height: Schema.Int.check(Schema.isBetween({ minimum: 80, maximum: 2000 })),
  goal: Schema.optional(
    TrimmedNonEmptyString.check(Schema.isMaxLength(LEARNING_MAX_LAB_GOAL_CHARS)),
  ),
});
export type LearningProblemLab = typeof LearningProblemLab.Type;

/** An interactive micro-lab as the learner sees it, backed by a sandboxed HTML attachment. */
export const LearningProblemLabView = Schema.Struct({
  title: Schema.String,
  attachmentId: TrimmedNonEmptyString,
  height: Schema.Int,
  goal: Schema.optional(Schema.String),
});
export type LearningProblemLabView = typeof LearningProblemLabView.Type;

/** Caps on a faded worked example problem. */
export const LEARNING_MAX_FADED_STEPS = 10;
export const LEARNING_MAX_FADED_LABEL_CHARS = 100;

export const LearningFadedStep = Schema.Union([
  Schema.Struct({
    kind: Schema.Literal("given"),
    label: Schema.optional(
      TrimmedNonEmptyString.check(Schema.isMaxLength(LEARNING_MAX_FADED_LABEL_CHARS)),
    ),
    content: BoundedText,
    reason: Schema.optional(BoundedText),
  }),
  Schema.Struct({
    kind: Schema.Literal("blank"),
    label: Schema.optional(
      TrimmedNonEmptyString.check(Schema.isMaxLength(LEARNING_MAX_FADED_LABEL_CHARS)),
    ),
    prompt: BoundedText,
    /** Older saved blanks without options still take a typed answer. */
    options: Schema.optional(Schema.Array(BoundedText)),
    expected: Schema.optional(BoundedText),
  }),
]);
export type LearningFadedStep = typeof LearningFadedStep.Type;

export const LearningFadedStepView = Schema.Union([
  Schema.Struct({
    kind: Schema.Literal("given"),
    label: Schema.optional(Schema.String),
    content: Schema.String,
    reason: Schema.optional(Schema.String),
  }),
  Schema.Struct({
    kind: Schema.Literal("blank"),
    label: Schema.optional(Schema.String),
    prompt: Schema.String,
    options: Schema.optional(Schema.Array(Schema.String)),
    /** Stays null until the problem is concluded. */
    expected: Schema.NullOr(Schema.String),
  }),
]);
export type LearningFadedStepView = typeof LearningFadedStepView.Type;

export const LearningProblemFadedView = Schema.Struct({
  steps: Schema.Array(LearningFadedStepView),
});
export type LearningProblemFadedView = typeof LearningProblemFadedView.Type;

/** Caps on a spot-the-flaw critique problem. */
export const LEARNING_MAX_CRITIQUE_STEPS = 10;
export const LEARNING_MAX_CRITIQUE_LABEL_CHARS = 100;

export const LearningCritiqueStep = Schema.Struct({
  label: Schema.optional(
    TrimmedNonEmptyString.check(Schema.isMaxLength(LEARNING_MAX_CRITIQUE_LABEL_CHARS)),
  ),
  content: BoundedText,
});
export type LearningCritiqueStep = typeof LearningCritiqueStep.Type;

export const LearningProblemCritique = Schema.Struct({
  steps: Schema.Array(LearningCritiqueStep),
  flawedSteps: Schema.Array(Schema.Int),
  allowMultiple: Schema.optional(Schema.Boolean),
});
export type LearningProblemCritique = typeof LearningProblemCritique.Type;

/**
 * A critique problem as the learner sees it. `flawedSteps` and `pickedCorrect` stay null until
 * the learner submits, so the flawed step(s) are revealed only after commitment.
 */
export const LearningProblemCritiqueView = Schema.Struct({
  steps: Schema.Array(LearningCritiqueStep),
  allowMultiple: Schema.Boolean,
  flawedSteps: Schema.NullOr(Schema.Array(Schema.Int)),
  pickedCorrect: Schema.NullOr(Schema.Boolean),
});
export type LearningProblemCritiqueView = typeof LearningProblemCritiqueView.Type;

export const LearningProblemAttempt = Schema.Struct({
  text: Schema.optional(Schema.String),
  /** One answer per part, in order, empty where the learner left a part blank. */
  answers: Schema.optional(Schema.Array(Schema.String)),
  /** For a match problem: the option picked for each item, in order; null for "I don't know". */
  picks: Schema.optional(Schema.Array(Schema.NullOr(Schema.Int))),
  /** How the check ran on submit. */
  check: Schema.optional(LearningCheckOutcome),
  /** For a canvas problem: the picture of the drawing the tutor was sent, the learner's own. */
  drawing: Schema.optional(ChatImageAttachment),
  /** For an interactive micro-lab problem: the state reported by the lab on submit. */
  lab: Schema.optional(LearningLabSubmission),
  /** For a faded worked example: one answer per blank step, in order. */
  fadedAnswers: Schema.optional(Schema.Array(Schema.String)),
  /** For a critique problem: 0-based indexes of the step(s) the learner marked as flawed. */
  critiqueSteps: Schema.optional(Schema.Array(Schema.Int)),
  /** For a critique problem: whether the picked flawed step(s) matched the committed flaw(s). */
  critiqueCorrect: Schema.optional(Schema.Boolean),
  gaveUp: Schema.Boolean,
  submittedAt: IsoDateTime,
});
export type LearningProblemAttempt = typeof LearningProblemAttempt.Type;

export const LearningProblemConclusion = Schema.Struct({
  outcome: LearningProblemOutcome,
  verdict: Schema.String,
  missType: Schema.optional(LearningMissType),
  retest: Schema.Boolean,
  /** Proposition targets the verdict named as the ones that broke down. */
  failedTargets: Schema.optional(Schema.Array(Schema.String)),
  concludedAt: IsoDateTime,
});
export type LearningProblemConclusion = typeof LearningProblemConclusion.Type;

/** What the learner may see. The model solution, unrevealed hints and match answers stay on the server until the problem is concluded. */
export const LearningProblemView = Schema.Struct({
  id: TrimmedNonEmptyString,
  threadId: ThreadId,
  mode: LearningProblemMode,
  statement: Schema.String,
  /** What each separate answer is, in order; empty for a problem that is one piece of work. */
  parts: Schema.Array(Schema.String),
  targets: Schema.Array(LearningProblemTarget),
  retestOf: Schema.NullOr(Schema.String),
  /** The plan node this problem practices. */
  planNodeId: Schema.NullOr(Schema.String),
  status: LearningProblemStatus,
  /** The revealed hints, in order; every hint once concluded. */
  hints: Schema.Array(Schema.String),
  hintCount: Schema.Int,
  hintsUsed: Schema.Int,
  createdAt: IsoDateTime,
  attempt: Schema.NullOr(LearningProblemAttempt),
  conclusion: Schema.NullOr(LearningProblemConclusion),
  modelSolution: Schema.NullOr(Schema.String),
  workspace: Schema.NullOr(LearningProblemWorkspace),
  match: Schema.NullOr(LearningProblemMatch),
  canvas: Schema.NullOr(LearningProblemCanvasView),
  lab: Schema.optional(Schema.NullOr(LearningProblemLabView)),
  faded: Schema.optional(Schema.NullOr(LearningProblemFadedView)),
  critique: Schema.optional(Schema.NullOr(LearningProblemCritiqueView)),
});
export type LearningProblemView = typeof LearningProblemView.Type;

/** One check is evidence. A clean application or sequence verifies the step until a miss. */
export const LearningPlanNodeMastery = Schema.Literals([
  "ahead",
  "started",
  "answered",
  "verified",
  "shaky",
]);
export type LearningPlanNodeMastery = typeof LearningPlanNodeMastery.Type;

type MasteryQuestion = Pick<
  LearningQuestionView,
  "purpose" | "format" | "planNodeId" | "status"
> & {
  readonly answer: Pick<LearningAnswer, "correct" | "dontKnow" | "answeredAt"> | null;
};
type MasteryProblem = Pick<
  LearningProblemView,
  "planNodeId" | "status" | "mode" | "hintsUsed" | "match" | "faded" | "lab" | "critique"
> & {
  readonly attempt: Pick<LearningProblemAttempt, "gaveUp" | "critiqueCorrect" | "text"> | null;
  readonly conclusion: Pick<LearningProblemConclusion, "outcome" | "concludedAt"> | null;
};

export function isIndependentApplication(problem: MasteryProblem): boolean {
  return (
    problem.status === "concluded" &&
    problem.conclusion?.outcome === "solved" &&
    problem.attempt?.gaveUp === false &&
    problem.hintsUsed === 0 &&
    problem.attempt.critiqueCorrect !== false &&
    (problem.critique == null || problem.attempt.critiqueCorrect === true) &&
    (problem.mode === "compose" ||
      (problem.planNodeId !== null &&
        (problem.match !== null ||
          problem.faded != null ||
          problem.lab != null ||
          problem.attempt.critiqueCorrect === true)))
  );
}

type MasterySequence = Pick<
  LearningSequenceView,
  "planNodeId" | "status" | "completedAt" | "pausedAtBeat" | "results"
> & { readonly beats: ReadonlyArray<Pick<LearningSequenceBeatView, "kind">> };

/** Queue promotion, lesson progress and spaced review agree on a clean run. */
export function cleanSequenceResults(
  results: ReadonlyArray<LearningSequenceBeatResult>,
  beatCount: number,
): boolean {
  return (
    beatCount >= LEARNING_MIN_SEQUENCE_BEATS &&
    results.length === beatCount &&
    new Set(results.map((result) => result.beatIndex)).size === beatCount &&
    results.every(
      (result) =>
        Number.isInteger(result.beatIndex) &&
        result.beatIndex >= 0 &&
        result.beatIndex < beatCount &&
        result.passed &&
        !result.skipped &&
        result.attempts === 1,
    )
  );
}

/** Saved prediction beats can be self-marked and short reviews need no plan. */
export function isVerifiedSequence(run: MasterySequence): boolean {
  return (
    run.planNodeId !== null &&
    run.status === "completed" &&
    run.completedAt !== null &&
    run.pausedAtBeat === null &&
    run.results !== null &&
    run.beats.length >= LEARNING_MIN_PRACTICE_BEATS &&
    run.beats.every((beat) => beat.kind !== "predict" && beat.kind !== "faded_blank") &&
    cleanSequenceResults(run.results, run.beats.length)
  );
}

/** The plan nodes with an answered predict, "I don't know" included; a skipped one does not count. */
function predictedPlanNodes(
  questions: ReadonlyArray<MasteryQuestion>,
  since?: string,
): ReadonlySet<string> {
  const predicted = new Set<string>();
  for (const question of questions)
    if (
      question.purpose === "predict" &&
      question.planNodeId !== null &&
      question.status === "answered" &&
      question.answer !== null &&
      (since === undefined || question.answer.answeredAt >= since)
    )
      predicted.add(question.planNodeId);
  return predicted;
}

/** The latest evidence for each step since this topic's plan began, in answer order. */
export function planNodeMastery(
  questions: ReadonlyArray<MasteryQuestion>,
  problems: ReadonlyArray<MasteryProblem>,
  since?: string,
  sequences: ReadonlyArray<MasterySequence> = [],
): ReadonlyMap<string, LearningPlanNodeMastery> {
  type Result = "applied" | "pass" | "fail" | "recall" | "recallUnknown";
  const results = new Map<string, Array<{ readonly at: string; readonly result: Result }>>();
  const add = (nodeId: string, at: string, result: Result) => {
    if (since === undefined || at >= since)
      results.set(nodeId, [...(results.get(nodeId) ?? []), { at, result }]);
  };
  for (const question of questions) {
    const { answer, planNodeId } = question;
    if (planNodeId === null || question.status !== "answered" || answer === null) continue;
    if (question.purpose !== "check") continue;
    if (question.format === "recall")
      add(planNodeId, answer.answeredAt, answer.dontKnow ? "recallUnknown" : "recall");
    else
      add(
        planNodeId,
        answer.answeredAt,
        !answer.dontKnow && answer.correct === true ? "pass" : "fail",
      );
  }
  for (const problem of problems) {
    const { conclusion, planNodeId } = problem;
    if (planNodeId === null || problem.status !== "concluded" || conclusion === null) continue;
    add(
      planNodeId,
      conclusion.concludedAt,
      isIndependentApplication(problem)
        ? "applied"
        : conclusion.outcome === "solved"
          ? "pass"
          : "fail",
    );
  }

  for (const sequence of sequences) {
    const { planNodeId, status, completedAt, results } = sequence;
    if (!planNodeId || !completedAt || !results || (status !== "completed" && status !== "paused"))
      continue;
    if (isVerifiedSequence(sequence)) add(planNodeId, completedAt, "applied");
    else if (results.some((result) => !result.passed || result.skipped || result.attempts > 1))
      add(planNodeId, completedAt, "fail");
  }

  const mastery = new Map<string, LearningPlanNodeMastery>();
  for (const nodeId of predictedPlanNodes(questions, since)) mastery.set(nodeId, "started");
  for (const [nodeId, events] of results) {
    let state: LearningPlanNodeMastery = "ahead";
    let gradedFailed = false;
    // A stable sort, so results answered at the same moment keep their order.
    for (const { result } of events.toSorted((a, b) => a.at.localeCompare(b.at))) {
      if (result === "applied" || result === "pass") {
        if (result === "applied") state = "verified";
        else if (state !== "verified") state = "answered";
        gradedFailed = false;
      } else if (result === "fail") {
        state = "shaky";
        gradedFailed = true;
      } else if (result === "recallUnknown") {
        state = "shaky";
      } else if (!gradedFailed && state !== "verified") state = "answered";
    }
    mastery.set(nodeId, state);
  }
  return mastery;
}

export const LEARNING_MAX_OUTLINE_TOPICS = 60;
const TopicTitle = TrimmedNonEmptyString.check(Schema.isMaxLength(200));
const TopicSummary = Schema.String.check(Schema.isMaxLength(1_000));
const TopicId = TrimmedNonEmptyString.check(Schema.isMaxLength(80));

/**
 * Where a notebook topic stands. `known` skips a topic without verifying it.
 * `learned` follows a lesson with independent application. A `todo` topic with lessons
 * is in progress; that is derived, not stored.
 */
export const LearningTopicStatus = Schema.Literals(["todo", "learned", "known"]);
export type LearningTopicStatus = typeof LearningTopicStatus.Type;

export const LearningOutlineTopic = Schema.Struct({
  id: TopicId,
  title: TopicTitle,
  summary: Schema.optional(TopicSummary),
  status: LearningTopicStatus,
});
export type LearningOutlineTopic = typeof LearningOutlineTopic.Type;

/** A new notebook's title until the tutor names it from what the learner wants to learn. */
export const NEW_NOTEBOOK_TITLE = "New notebook";

/** A short notebook name, like "Azure AZ-900" or "Linear algebra". */
export const NotebookName = TrimmedNonEmptyString.check(Schema.isMaxLength(40));

/** A notebook's ordered topics; `updatedAt` is null until someone writes one. */
export const LearningOutline = Schema.Struct({
  projectId: ProjectId,
  topics: Schema.Array(LearningOutlineTopic),
  updatedAt: Schema.NullOr(IsoDateTime),
});
export type LearningOutline = typeof LearningOutline.Type;

/**
 * One change to an outline. `after` names the topic to place it after; null puts it first and
 * a missing `after` on `add` puts it last.
 */
export const LearningOutlineOp = Schema.Union([
  Schema.Struct({
    type: Schema.Literal("add"),
    title: TopicTitle,
    summary: Schema.optional(TopicSummary),
    after: Schema.optional(Schema.NullOr(TopicId)),
  }),
  Schema.Struct({
    type: Schema.Literal("rename"),
    topicId: TopicId,
    title: TopicTitle,
    summary: Schema.optional(TopicSummary),
  }),
  Schema.Struct({
    type: Schema.Literal("move"),
    topicId: TopicId,
    after: Schema.NullOr(TopicId),
  }),
  Schema.Struct({ type: Schema.Literal("remove"), topicId: TopicId }),
  Schema.Struct({
    type: Schema.Literal("setStatus"),
    topicId: TopicId,
    status: LearningTopicStatus,
  }),
]);
export type LearningOutlineOp = typeof LearningOutlineOp.Type;

/** `replaced` was pending when the tutor proposed again. */
export const LearningOutlineProposalStatus = Schema.Literals([
  "pending",
  "accepted",
  "dismissed",
  "replaced",
]);
export type LearningOutlineProposalStatus = typeof LearningOutlineProposalStatus.Type;

/** A change the tutor suggests to the notebook outline. It applies only once the learner accepts. */
export const LearningOutlineProposal = Schema.Struct({
  id: TrimmedNonEmptyString,
  projectId: ProjectId,
  threadId: ThreadId,
  ops: Schema.Array(LearningOutlineOp),
  reason: Schema.String,
  status: LearningOutlineProposalStatus,
  createdAt: IsoDateTime,
});
export type LearningOutlineProposal = typeof LearningOutlineProposal.Type;

/**
 * The tutor's latest change to a notebook's map. It applied at once; until anything else changes
 * the outline, the learner can undo it, which restores the outline from before it.
 */
export const LearningMapChange = Schema.Struct({
  projectId: ProjectId,
  /** The session that made it. */
  threadId: Schema.NullOr(ThreadId),
  /** One sentence the learner reads: what changed and why. */
  reason: Schema.String,
  /** The notebook had no topics before it. */
  first: Schema.Boolean,
  changedAt: IsoDateTime,
});
export type LearningMapChange = typeof LearningMapChange.Type;

/** `changedAt` names the change the learner saw, so a newer one is never undone in its place. */
export const LearningUndoMapChangeInput = Schema.Struct({
  projectId: ProjectId,
  changedAt: IsoDateTime,
});
export type LearningUndoMapChangeInput = typeof LearningUndoMapChangeInput.Type;

/** A lesson's link to the outline topic it teaches. */
export const LearningLessonTopic = Schema.Struct({
  threadId: ThreadId,
  topicId: TopicId,
});
export type LearningLessonTopic = typeof LearningLessonTopic.Type;

/** What the learner is after. Not a learning style: it changes the path, never the checks. */
export const LearnerGoalKind = Schema.Literals(["understanding", "exam", "skill", "gist"]);
export type LearnerGoalKind = typeof LearnerGoalKind.Type;

const CALENDAR_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** A day on the learner's calendar, with no time or zone: "2026-12-18". */
export const LearningCalendarDate = Schema.String.check(
  Schema.makeFilter(
    (value: string) => {
      const parts = CALENDAR_DATE.exec(value);
      if (parts === null) return false;
      const [year, month, day] = parts.slice(1).map(Number) as [number, number, number];
      const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
      const length = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1];
      return length !== undefined && day >= 1 && day <= length;
    },
    { expected: "a date written YYYY-MM-DD" },
  ),
);

export const LEARNING_NOTEBOOK_GOAL_MAX_CHARS = 200;

const notebookGoalFields = {
  goalKind: LearnerGoalKind,
  goalText: TrimmedNonEmptyString.check(Schema.isMaxLength(LEARNING_NOTEBOOK_GOAL_MAX_CHARS)),
  examDate: LearningCalendarDate,
};

/** What the learner is after in one notebook; a field is missing until it is set. */
export const LearningNotebookGoal = Schema.Struct({
  goalKind: Schema.optional(notebookGoalFields.goalKind),
  goalText: Schema.optional(notebookGoalFields.goalText),
  examDate: Schema.optional(notebookGoalFields.examDate),
});
export type LearningNotebookGoal = typeof LearningNotebookGoal.Type;

export const isEmptyNotebookGoal = (goal: LearningNotebookGoal) =>
  goal.goalKind === undefined && goal.goalText === undefined && goal.examDate === undefined;

// Days since 1970-01-01, by Howard Hinnant's days_from_civil, so no Date and no zone.
const dayNumber = (date: string) => {
  const [year, month, day] = date.split("-").map(Number) as [number, number, number];
  const y = month <= 2 ? year - 1 : year;
  const era = Math.floor(y / 400);
  const yearOfEra = y - era * 400;
  const dayOfYear = Math.floor((153 * (month + (month > 2 ? -3 : 9)) + 2) / 5) + day - 1;
  const dayOfEra =
    yearOfEra * 365 + Math.floor(yearOfEra / 4) - Math.floor(yearOfEra / 100) + dayOfYear;
  return era * 146_097 + dayOfEra - 719_468;
};

/** Whole days from one calendar date to another; negative when `to` comes first. */
export const calendarDaysBetween = (from: string, to: string) => dayNumber(to) - dayNumber(from);

/** A partial change: a missing field stays as it is, and null clears it. */
export const LearningNotebookGoalPatch = Schema.Struct({
  goalKind: Schema.optional(Schema.NullOr(notebookGoalFields.goalKind)),
  goalText: Schema.optional(Schema.NullOr(notebookGoalFields.goalText)),
  examDate: Schema.optional(Schema.NullOr(notebookGoalFields.examDate)),
});
export type LearningNotebookGoalPatch = typeof LearningNotebookGoalPatch.Type;

export const LearningSetNotebookGoalInput = Schema.Struct({
  projectId: ProjectId,
  ...LearningNotebookGoalPatch.fields,
});
export type LearningSetNotebookGoalInput = typeof LearningSetNotebookGoalInput.Type;

/**
 * How the ideas a topic's lessons recorded stand for review: how many there are, how many are
 * due, how many fall due soon, and how many were never reviewed. Topics with none are left out.
 */
export const LearningTopicReview = Schema.Struct({
  topicId: TopicId,
  propositions: Schema.Int,
  due: Schema.Int,
  fading: Schema.Int,
  untested: Schema.Int,
});
export type LearningTopicReview = typeof LearningTopicReview.Type;

/** Caps for compiled 0ms interactive sequences. */
export const LEARNING_MIN_SEQUENCE_BEATS = 2;
/** Existing drafts and submissions can contain up to eight beats. */
export const LEARNING_MAX_SEQUENCE_BEATS = 8;
export const LEARNING_MIN_PRACTICE_BEATS = 3;
export const LEARNING_MAX_PRACTICE_BEATS = 5;
export const LEARNING_MAX_ORDER_ITEMS = 7;
export const LEARNING_MAX_SPOT_FLAW_STEPS = 8;

/** One instant local beat inside a compiled learning sequence. */
export const LearningSequenceBeat = Schema.Union([
  Schema.Struct({
    kind: Schema.Literals(["choice", "cloze"]),
    prompt: BoundedText,
    options: Schema.Array(BoundedText),
    correct: Schema.Int,
    explanation: BoundedText,
    target: Schema.optional(TrimmedNonEmptyString),
  }),
  Schema.Struct({
    kind: Schema.Literal("order"),
    prompt: BoundedText,
    /** Items in correct causal/logical order; the server shuffles them for the learner. */
    items: Schema.Array(BoundedText),
    explanation: BoundedText,
    target: Schema.optional(TrimmedNonEmptyString),
  }),
  Schema.Struct({
    kind: Schema.Literal("spot_flaw"),
    prompt: BoundedText,
    steps: Schema.Array(BoundedText),
    /** 0-based index of the flawed step. */
    flawedStep: Schema.Int,
    explanation: BoundedText,
    target: Schema.optional(TrimmedNonEmptyString),
  }),
]);
export type LearningSequenceBeat = typeof LearningSequenceBeat.Type;

/**
 * Beat as rendered on the client for 0ms local execution. Choice options and order items arrive
 * already shuffled by the server. Typed beats are read only from saved lessons.
 */
export const LearningSequenceBeatView = Schema.Union([
  Schema.Struct({
    kind: Schema.Literals(["choice", "cloze"]),
    prompt: Schema.String,
    options: Schema.Array(Schema.String),
    correct: Schema.Int,
    explanation: Schema.String,
    target: Schema.optional(Schema.String),
  }),
  Schema.Struct({
    kind: Schema.Literal("order"),
    prompt: Schema.String,
    /** Shuffled items shown to the learner. */
    items: Schema.Array(Schema.String),
    /** Indexes into `items` giving the valid order. */
    correctOrder: Schema.Array(Schema.Int),
    explanation: Schema.String,
    target: Schema.optional(Schema.String),
  }),
  Schema.Struct({
    kind: Schema.Literal("spot_flaw"),
    prompt: Schema.String,
    steps: Schema.Array(Schema.String),
    flawedStep: Schema.Int,
    explanation: Schema.String,
    target: Schema.optional(Schema.String),
  }),
  Schema.Struct({
    kind: Schema.Literal("faded_blank"),
    prompt: Schema.String,
    given: Schema.Array(Schema.String),
    blankPrompt: Schema.String,
    accepted: Schema.Array(Schema.String),
    modelAnswer: Schema.String,
    explanation: Schema.String,
    target: Schema.optional(Schema.String),
  }),
  Schema.Struct({
    kind: Schema.Literal("predict"),
    prompt: Schema.String,
    accepted: Schema.Array(Schema.String),
    modelAnswer: Schema.String,
    explanation: Schema.String,
    target: Schema.optional(Schema.String),
  }),
]);
export type LearningSequenceBeatView = typeof LearningSequenceBeatView.Type;

export const LearningSequenceStatus = Schema.Literals([
  "open",
  "queued",
  "completed",
  "paused",
  "skipped",
]);
export type LearningSequenceStatus = typeof LearningSequenceStatus.Type;

export const LearningSequenceBeatResult = Schema.Struct({
  beatIndex: Schema.Int,
  passed: Schema.Boolean,
  skipped: Schema.optional(Schema.Boolean),
  attempts: Schema.Int.check(Schema.isGreaterThanOrEqualTo(0)),
  durationMs: Schema.Int.check(Schema.isGreaterThanOrEqualTo(0)),
  response: Schema.optional(Schema.String.check(Schema.isMaxLength(LEARNING_MAX_TEXT_CHARS))),
});
export type LearningSequenceBeatResult = typeof LearningSequenceBeatResult.Type;

export const LearningSequenceView = Schema.Struct({
  id: TrimmedNonEmptyString,
  threadId: ThreadId,
  title: Schema.String,
  planNodeId: Schema.NullOr(Schema.String),
  targets: Schema.Array(LearningProblemTarget),
  beats: Schema.Array(LearningSequenceBeatView),
  status: LearningSequenceStatus,
  createdAt: IsoDateTime,
  results: Schema.NullOr(Schema.Array(LearningSequenceBeatResult)),
  pausedAtBeat: Schema.NullOr(Schema.Int),
  completedAt: Schema.NullOr(IsoDateTime),
});
export type LearningSequenceView = typeof LearningSequenceView.Type;

export const LearningSubmitSequenceInput = Schema.Struct({
  threadId: ThreadId,
  sequenceId: TrimmedNonEmptyString,
  results: Schema.Array(LearningSequenceBeatResult).check(
    Schema.isMaxLength(LEARNING_MAX_SEQUENCE_BEATS),
  ),
  /** Set when the learner paused early (or auto-paused on consecutive misses) to ask the tutor. */
  pausedAtBeat: Schema.optional(Schema.NullOr(Schema.Int)),
  /** Optional learner question when pausing mid-sequence. */
  note: Schema.optional(Schema.String.check(Schema.isMaxLength(LEARNING_MAX_TEXT_CHARS))),
});
export type LearningSubmitSequenceInput = typeof LearningSubmitSequenceInput.Type;

export const LearningSequenceResult = Schema.Struct({ sequence: LearningSequenceView });
export type LearningSequenceResult = typeof LearningSequenceResult.Type;

export const LearningFieldGuideTrap = Schema.Struct({
  mistake: BoundedText,
  fix: BoundedText,
});
export type LearningFieldGuideTrap = typeof LearningFieldGuideTrap.Type;

/**
 * A distilled, permanent mental-model artifact for a learned topic: core invariants, traps the
 * learner actually repaired, and an optional pinned interactive lab that stays playable later.
 */
export const LearningFieldGuide = Schema.Struct({
  id: TrimmedNonEmptyString,
  threadId: ThreadId,
  projectId: Schema.NullOr(ProjectId),
  topicId: Schema.NullOr(TopicId),
  title: BoundedText,
  summary: BoundedText,
  invariants: Schema.Array(BoundedText),
  traps: Schema.Array(LearningFieldGuideTrap),
  labAttachmentId: Schema.NullOr(Schema.String),
  labTitle: Schema.NullOr(Schema.String),
  labHeight: Schema.NullOr(Schema.Int),
  updatedAt: IsoDateTime,
});
export type LearningFieldGuide = typeof LearningFieldGuide.Type;

export const LearningNotebook = Schema.Struct({
  outline: LearningOutline,
  lessons: Schema.Array(LearningLessonTopic),
  /** The proposal waiting for the learner, if any. */
  proposal: Schema.NullOr(LearningOutlineProposal),
  goal: LearningNotebookGoal,
  topicReviews: Schema.Array(LearningTopicReview),
  /** Distilled Living Field Guides published for this notebook's topics. */
  fieldGuides: Schema.optional(Schema.Array(LearningFieldGuide)),
  /** The tutor's latest map change while it can still be undone. */
  mapChange: Schema.optional(Schema.NullOr(LearningMapChange)),
});
export type LearningNotebook = typeof LearningNotebook.Type;

export const LearningSubscribeNotebookInput = Schema.Struct({ projectId: ProjectId });
export type LearningSubscribeNotebookInput = typeof LearningSubscribeNotebookInput.Type;

export const LearningEditOutlineInput = Schema.Struct({
  projectId: ProjectId,
  ops: Schema.Array(LearningOutlineOp).check(Schema.isMinLength(1)),
});
export type LearningEditOutlineInput = typeof LearningEditOutlineInput.Type;

export const LearningResolveProposalInput = Schema.Struct({
  proposalId: TrimmedNonEmptyString,
  accept: Schema.Boolean,
});
export type LearningResolveProposalInput = typeof LearningResolveProposalInput.Type;

export const LearningSetLessonTopicInput = Schema.Struct({
  projectId: ProjectId,
  threadId: ThreadId,
  /** null makes it a loose lesson again. */
  topicId: Schema.NullOr(TopicId),
});
export type LearningSetLessonTopicInput = typeof LearningSetLessonTopicInput.Type;

/**
 * What a session is for, chosen when it starts and never changed. `lesson` measures, plans and
 * teaches; `drill` and `teachback` work on ideas the learner holds. No row means `lesson`.
 */
export const LearningSessionMode = Schema.Literals(["lesson", "drill", "teachback"]);
export type LearningSessionMode = typeof LearningSessionMode.Type;

export const LearningSetSessionModeInput = Schema.Struct({
  threadId: ThreadId,
  mode: LearningSessionMode,
});
export type LearningSetSessionModeInput = typeof LearningSetSessionModeInput.Type;

export const LearningFamiliarity = Schema.Literals(["new", "basics", "rusty", "fluent"]);
export type LearningFamiliarity = typeof LearningFamiliarity.Type;

export const LearningPurpose = Schema.Literals(["curiosity", "exam", "work", "build"]);
export type LearningPurpose = typeof LearningPurpose.Type;

/**
 * What the learner tapped while a session's first tutor turn ran. It rides on the next message
 * the session sends the tutor for them; null clears a tap.
 */
export const LearningSetOpeningContextInput = Schema.Struct({
  threadId: ThreadId,
  familiarity: Schema.NullOr(LearningFamiliarity),
  purpose: Schema.NullOr(LearningPurpose),
});
export type LearningSetOpeningContextInput = typeof LearningSetOpeningContextInput.Type;

/** New lessons teach immediately. Old sessions can resume on a measurement or saved assessment. */
export const LearningPhase = Schema.Literals(["measure", "plan", "teach"]);
export type LearningPhase = typeof LearningPhase.Type;

/** An idea this thread recorded, as it reads now: a merged one as its keeper, a deleted one absent. */
export const LearningThreadIdea = Schema.Struct({
  id: TrimmedNonEmptyString,
  name: Schema.String,
  dueAt: IsoDateTime,
  due: Schema.Boolean,
});
export type LearningThreadIdea = typeof LearningThreadIdea.Type;

export const LearningThreadState = Schema.Struct({
  threadId: ThreadId,
  /** A lesson was started with a briefing but has yet to produce an exercise. */
  awaitingFirstExercise: Schema.optional(Schema.Boolean),
  phase: LearningPhase,
  mode: Schema.optional(LearningSessionMode),
  questions: Schema.Array(LearningQuestionView),
  problems: Schema.Array(LearningProblemView),
  assessment: Schema.NullOr(LearningAssessment),
  plan: Schema.NullOr(LearningPlan),
  /** The active exercise’s step, or the last step the learner attempted. */
  currentNodeId: Schema.NullOr(Schema.String),
  /** The notebook topic this lesson teaches. */
  topic: Schema.NullOr(LearningOutlineTopic),
  /** Outline changes the tutor proposed in this lesson. */
  proposals: Schema.Array(LearningOutlineProposal),
  /** Ideas this lesson recorded, in the order it first recorded them. */
  ideas: Schema.Array(LearningThreadIdea),
  /** Compiled 0ms interactive sequences posed in this lesson. */
  sequences: Schema.optional(Schema.Array(LearningSequenceView)),
  /** The distilled Field Guide published for this lesson, when any. */
  fieldGuide: Schema.optional(Schema.NullOr(LearningFieldGuide)),
  /** The notebook's undoable map change, when this session made it. */
  mapChange: Schema.optional(Schema.NullOr(LearningMapChange)),
});
export type LearningThreadState = typeof LearningThreadState.Type;

export const LearningProposition = Schema.Struct({
  id: TrimmedNonEmptyString,
  name: Schema.String,
  statement: Schema.String,
  createdAt: IsoDateTime,
  sourceThreadIds: Schema.Array(ThreadId),
});
export type LearningProposition = typeof LearningProposition.Type;

export const LearningChain = Schema.Struct({
  id: TrimmedNonEmptyString,
  premises: Schema.Array(TrimmedNonEmptyString),
  conclusion: TrimmedNonEmptyString,
  sourceThreadId: ThreadId,
  createdAt: IsoDateTime,
});
export type LearningChain = typeof LearningChain.Type;

export class LearningError extends Schema.TaggedError<LearningError>()("LearningError", {
  message: Schema.String,
  cause: Schema.optional(Schema.Defect()),
}) {}

export const LearningSubscribeThreadInput = Schema.Struct({ threadId: ThreadId });
export type LearningSubscribeThreadInput = typeof LearningSubscribeThreadInput.Type;

export const LearningAnswerInput = Schema.Struct({
  threadId: ThreadId,
  questionId: TrimmedNonEmptyString,
  selectedOptions: Schema.Array(Schema.Int),
  text: Schema.optional(Schema.String.check(Schema.isMaxLength(LEARNING_MAX_TEXT_CHARS))),
  /**
   * For a recall question the tutor grades: the learner's sketch as a pending PNG upload, with
   * their words or alone.
   */
  sketch: Schema.optional(ChatImageAttachment),
  dontKnow: Schema.Boolean,
});
export type LearningAnswerInput = typeof LearningAnswerInput.Type;

export const LearningAnswerResult = Schema.Struct({ question: LearningQuestionView });
export type LearningAnswerResult = typeof LearningAnswerResult.Type;

export const LearningRevealHintInput = Schema.Struct({
  threadId: ThreadId,
  problemId: TrimmedNonEmptyString,
});
export type LearningRevealHintInput = typeof LearningRevealHintInput.Type;

export const LearningSubmitSolutionInput = Schema.Struct({
  threadId: ThreadId,
  problemId: TrimmedNonEmptyString,
  text: Schema.optional(Schema.String.check(Schema.isMaxLength(LEARNING_MAX_TEXT_CHARS))),
  /** For a problem with parts: one answer per part, in order. */
  answers: Schema.optional(
    Schema.Array(Schema.String.check(Schema.isMaxLength(LEARNING_MAX_TEXT_CHARS))).check(
      Schema.isMaxLength(LEARNING_MAX_PROBLEM_PARTS),
    ),
  ),
  /** For a match problem: the option picked for each item, in order; null for "I don't know". */
  picks: Schema.optional(
    Schema.Array(Schema.NullOr(Schema.Int)).check(Schema.isMaxLength(LEARNING_MAX_MATCH_ITEMS)),
  ),
  /**
   * For a canvas problem: the learner's drawing as a pending PNG upload. Optional on a give-up,
   * which also drops one that cannot be used instead of refusing.
   */
  canvasImage: Schema.optional(ChatImageAttachment),
  /** For an interactive micro-lab problem: the learner's reported lab state. */
  lab: Schema.optional(LearningLabSubmission),
  /** For a faded worked example: one answer per blank step, in order. */
  fadedAnswers: Schema.optional(
    Schema.Array(Schema.String.check(Schema.isMaxLength(LEARNING_MAX_TEXT_CHARS))).check(
      Schema.isMaxLength(LEARNING_MAX_FADED_STEPS),
    ),
  ),
  /** For a critique problem: 0-based indexes of the step(s) marked as flawed. */
  critiqueSteps: Schema.optional(
    Schema.Array(Schema.Int).check(Schema.isMaxLength(LEARNING_MAX_CRITIQUE_STEPS)),
  ),
  gaveUp: Schema.Boolean,
});
export type LearningSubmitSolutionInput = typeof LearningSubmitSolutionInput.Type;

export const LearningProblemResult = Schema.Struct({ problem: LearningProblemView });
export type LearningProblemResult = typeof LearningProblemResult.Type;

export const LearningRunCheckInput = LearningRevealHintInput;
export type LearningRunCheckInput = typeof LearningRunCheckInput.Type;

/** Caps on practice terminals: how many run at once, and how much output reopening replays. */
export const LEARNING_MAX_PRACTICE_TERMINALS = 4;
export const LEARNING_TERMINAL_SCROLLBACK_CHARS = 256 * 1024;
/** The most input one terminal write carries; clients split longer input. */
export const LEARNING_TERMINAL_WRITE_MAX_CHARS = 64 * 1024;

const TerminalSize = {
  cols: Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 1000 })),
  rows: Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 1000 })),
};

/** A problem's practice terminal, one per problem. */
export const LearningTerminalTarget = LearningRevealHintInput;
export type LearningTerminalTarget = typeof LearningTerminalTarget.Type;

export const LearningTerminalOpenInput = Schema.Struct({
  ...LearningTerminalTarget.fields,
  ...TerminalSize,
});
export type LearningTerminalOpenInput = typeof LearningTerminalOpenInput.Type;

export const LearningTerminalResizeInput = LearningTerminalOpenInput;
export type LearningTerminalResizeInput = typeof LearningTerminalResizeInput.Type;

export const LearningTerminalWriteInput = Schema.Struct({
  ...LearningTerminalTarget.fields,
  data: Schema.String.check(Schema.isMaxLength(LEARNING_TERMINAL_WRITE_MAX_CHARS)),
});
export type LearningTerminalWriteInput = typeof LearningTerminalWriteInput.Type;

/**
 * A practice terminal's output. `snapshot` comes first and replaces what the client shows;
 * `ended` comes last, with the shell's exit code, or null when it was closed or never open.
 */
export const LearningTerminalEvent = Schema.Union([
  Schema.Struct({ type: Schema.Literal("snapshot"), data: Schema.String }),
  Schema.Struct({ type: Schema.Literal("output"), data: Schema.String }),
  Schema.Struct({ type: Schema.Literal("ended"), exitCode: Schema.NullOr(Schema.Int) }),
]);
export type LearningTerminalEvent = typeof LearningTerminalEvent.Type;

export const LearningTutorPrompt = Schema.Struct({
  prompt: Schema.String,
  defaultPrompt: Schema.String,
  isDefault: Schema.Boolean,
});
export type LearningTutorPrompt = typeof LearningTutorPrompt.Type;

export const LearningSetTutorPromptInput = Schema.Struct({
  /** null restores the default. */
  prompt: Schema.NullOr(Schema.String.check(Schema.isMaxLength(200_000))),
});
export type LearningSetTutorPromptInput = typeof LearningSetTutorPromptInput.Type;

export const LearningKnowledge = Schema.Struct({
  propositions: Schema.Array(LearningProposition),
  chains: Schema.Array(LearningChain),
});
export type LearningKnowledge = typeof LearningKnowledge.Type;

/** A session that taught part of the graph, so clients can name and group it without loading it. */
export const LearningKnowledgeSession = Schema.Struct({
  threadId: ThreadId,
  projectId: ProjectId,
  title: Schema.String,
  createdAt: IsoDateTime,
});
export type LearningKnowledgeSession = typeof LearningKnowledgeSession.Type;

/**
 * Where a proposition stands in spaced review. `dueAt` already counts a snooze. `retrievability`
 * is the FSRS estimate of recalling it now, 0 to 1, for ordering; it is never shown to the learner.
 */
export const LearningReview = Schema.Struct({
  propositionId: TrimmedNonEmptyString,
  dueAt: IsoDateTime,
  due: Schema.Boolean,
  retrievability: Schema.Number,
  lastReviewedAt: Schema.NullOr(IsoDateTime),
  snoozedUntil: Schema.NullOr(IsoDateTime),
  /** Number of times FIRe implicit repetition reinforced this idea via a derived conclusion. */
  implicitBoosts: Schema.optional(Schema.Int),
  /** Most recent FIRe implicit reinforcement timestamp, when any. */
  lastImplicitAt: Schema.optional(Schema.NullOr(IsoDateTime)),
  /** Live upstream premises whose memory is currently due or fading. */
  fragilePremiseIds: Schema.optional(Schema.Array(TrimmedNonEmptyString)),
  /** True when this idea is a minimal FIRe frontier root for review. */
  isFrontier: Schema.optional(Schema.Boolean),
  /** How many due upstream ideas are implicitly refreshed by solving this frontier idea. */
  coversCount: Schema.optional(Schema.Int),
});
export type LearningReview = typeof LearningReview.Type;

/** Due reviews in the order to take them: the most likely forgotten first, then the earliest due. */
export const byLeastRetained = (
  left: Pick<LearningReview, "retrievability" | "dueAt">,
  right: Pick<LearningReview, "retrievability" | "dueAt">,
) => left.retrievability - right.retrievability || left.dueAt.localeCompare(right.dueAt);

export const LearningKnowledgeView = Schema.Struct({
  ...LearningKnowledge.fields,
  sessions: Schema.Array(LearningKnowledgeSession),
  reviews: Schema.Array(LearningReview),
  /** Ideas merged into a live one (`into`), oldest merge first, so each can be split out again. */
  merged: Schema.Array(
    Schema.Struct({
      id: TrimmedNonEmptyString,
      name: Schema.String,
      into: TrimmedNonEmptyString,
    }),
  ),
  /** Deleted ideas, the latest first, so each can be restored. */
  deleted: Schema.Array(
    Schema.Struct({
      id: TrimmedNonEmptyString,
      name: Schema.String,
      statement: Schema.String,
      deletedAt: IsoDateTime,
    }),
  ),
});
export type LearningKnowledgeView = typeof LearningKnowledgeView.Type;

/** What `review_due` gives the tutor: FIRe-compressed frontier ideas first, up to its limit. */
export const LearningDueReviews = Schema.Struct({
  total: Schema.Int,
  /** Number of minimal frontier ideas whose FIRe cones cover the full due backlog. */
  frontierTotal: Schema.optional(Schema.Int),
  propositions: Schema.Array(
    Schema.Struct({
      id: TrimmedNonEmptyString,
      name: Schema.String,
      statement: Schema.String,
      dueAt: IsoDateTime,
      /** How many due prerequisite ideas solving this cleanly implicitly refreshes. */
      coversCount: Schema.optional(Schema.Int),
    }),
  ),
});
export type LearningDueReviews = typeof LearningDueReviews.Type;

/** How many due ideas one review session takes on. */
export const LEARNING_REVIEW_BATCH_SIZE = 10;

const LearningStudyIdea = Schema.Struct({
  id: TrimmedNonEmptyString,
  name: Schema.String,
  statement: Schema.String,
});

/**
 * What Home offers today. A due idea is in every notebook Home lists (not archived, deleted or for
 * quick questions) that taught it, else in `loose`; `batch` is least retained first. The pace is
 * a median per idea, each problem's time split among its targets.
 */
export const LearningStudyToday = Schema.Struct({
  notebooks: Schema.Array(
    Schema.Struct({
      projectId: ProjectId,
      due: Schema.Int,
      batch: Schema.Array(LearningStudyIdea),
      /** FIRe-compressed minimal frontier targets whose cones cover this notebook's due ideas. */
      frontier: Schema.optional(Schema.Array(LearningStudyIdea)),
      /** How many additional due ideas are implicitly refreshed by solving `frontier`. */
      coveredByFrontier: Schema.optional(Schema.Int),
    }),
  ),
  loose: Schema.Struct({ due: Schema.Int }),
  secondsPerIdea: Schema.Int,
  studiedDays: Schema.Int,
  /** The last 7 calendar days, oldest first and today last: whether each had study. */
  studiedWeek: Schema.optional(Schema.Array(Schema.Boolean)),
});
export type LearningStudyToday = typeof LearningStudyToday.Type;

export const LearningSprintGrade = Schema.Literals(["missed", "shaky", "solid", "instant"]);
export type LearningSprintGrade = typeof LearningSprintGrade.Type;

export const LearningSprintCard = Schema.Struct({
  propositionId: TrimmedNonEmptyString,
  name: TrimmedNonEmptyString,
  statement: TrimmedNonEmptyString,
  retrievability: Schema.Number,
  coversCount: Schema.Int,
  coversNames: Schema.Array(TrimmedNonEmptyString),
  fragilePremiseNames: Schema.Array(TrimmedNonEmptyString),
});
export type LearningSprintCard = typeof LearningSprintCard.Type;

export const LearningBuildSprintInput = Schema.Struct({
  projectId: Schema.optional(ProjectId),
  propositionIds: Schema.optional(Schema.Array(TrimmedNonEmptyString)),
  limit: Schema.optional(Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 20 }))),
});
export type LearningBuildSprintInput = typeof LearningBuildSprintInput.Type;

export const LearningSprint = Schema.Struct({
  cards: Schema.Array(LearningSprintCard),
  totalDue: Schema.Int,
  frontierCount: Schema.Int,
  coveredByFrontier: Schema.Int,
});
export type LearningSprint = typeof LearningSprint.Type;

export const LearningGradeSprintCardInput = Schema.Struct({
  propositionId: TrimmedNonEmptyString,
  grade: LearningSprintGrade,
});
export type LearningGradeSprintCardInput = typeof LearningGradeSprintCardInput.Type;

export const LearningSprintRefreshedPremise = Schema.Struct({
  propositionId: TrimmedNonEmptyString,
  name: TrimmedNonEmptyString,
  credit: Schema.Number,
});
export type LearningSprintRefreshedPremise = typeof LearningSprintRefreshedPremise.Type;

export const LearningGradeSprintCardResult = Schema.Struct({
  propositionId: TrimmedNonEmptyString,
  nextDueAt: IsoDateTime,
  refreshedPremises: Schema.Array(LearningSprintRefreshedPremise),
});
export type LearningGradeSprintCardResult = typeof LearningGradeSprintCardResult.Type;

const LEARNING_MAX_SNOOZE_DAYS = 365;

export const LearningSnoozeReviewInput = Schema.Struct({
  propositionIds: Schema.Array(TrimmedNonEmptyString).check(Schema.isMinLength(1)),
  /** null ends the snooze. */
  days: Schema.NullOr(
    Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: LEARNING_MAX_SNOOZE_DAYS })),
  ),
});
export type LearningSnoozeReviewInput = typeof LearningSnoozeReviewInput.Type;

/** The learner's own wording for an idea, held to the rules the tutor's recording is. */
export const LearningEditPropositionInput = Schema.Struct({
  id: TrimmedNonEmptyString,
  name: BoundedText,
  statement: BoundedText,
});
export type LearningEditPropositionInput = typeof LearningEditPropositionInput.Type;

/** Ideas to delete or to restore. */
export const LearningPropositionIdsInput = Schema.Struct({
  ids: Schema.Array(TrimmedNonEmptyString).check(Schema.isMinLength(1)),
});
export type LearningPropositionIdsInput = typeof LearningPropositionIdsInput.Type;

/** `mergeIds` become `keepId`, in that order, each undone on its own by `unmergeProposition`. */
export const LearningMergePropositionsInput = Schema.Struct({
  keepId: TrimmedNonEmptyString,
  mergeIds: Schema.Array(TrimmedNonEmptyString).check(Schema.isMinLength(1)),
});
export type LearningMergePropositionsInput = typeof LearningMergePropositionsInput.Type;

/** An idea merged into another, split out again. */
export const LearningUnmergePropositionInput = Schema.Struct({ id: TrimmedNonEmptyString });
export type LearningUnmergePropositionInput = typeof LearningUnmergePropositionInput.Type;

/** How often the learner expects to come back. It sets the first spaced-review interval. */
export const LearnerReturnCadence = Schema.Literals([
  "daily",
  "fewTimesAWeek",
  "weekly",
  "occasionally",
]);
export type LearnerReturnCadence = typeof LearnerReturnCadence.Type;

export const LearnerDiagrams = Schema.Literals(["often", "whenUseful", "rarely"]);
export type LearnerDiagrams = typeof LearnerDiagrams.Type;

export const LearnerExplanationLength = Schema.Literals(["brief", "standard", "detailed"]);
export type LearnerExplanationLength = typeof LearnerExplanationLength.Type;

export const LEARNER_LANGUAGE_MAX_CHARS = 80;
export const LEARNER_INTERESTS_MAX_CHARS = 300;

const profileFields = {
  goalKind: LearnerGoalKind,
  returnCadence: LearnerReturnCadence,
  language: TrimmedNonEmptyString.check(Schema.isMaxLength(LEARNER_LANGUAGE_MAX_CHARS)),
  interests: TrimmedNonEmptyString.check(Schema.isMaxLength(LEARNER_INTERESTS_MAX_CHARS)),
  diagrams: LearnerDiagrams,
  explanationLength: LearnerExplanationLength,
};

/** The learner's preferences. A field is missing until they choose it. */
export const LearnerProfile = Schema.Struct({
  goalKind: Schema.optional(profileFields.goalKind),
  returnCadence: Schema.optional(profileFields.returnCadence),
  language: Schema.optional(profileFields.language),
  interests: Schema.optional(profileFields.interests),
  diagrams: Schema.optional(profileFields.diagrams),
  explanationLength: Schema.optional(profileFields.explanationLength),
});
export type LearnerProfile = typeof LearnerProfile.Type;

/** A partial change: a missing field stays as it is, and null clears it. */
export const LearnerProfilePatch = Schema.Struct({
  goalKind: Schema.optional(Schema.NullOr(profileFields.goalKind)),
  returnCadence: Schema.optional(Schema.NullOr(profileFields.returnCadence)),
  language: Schema.optional(Schema.NullOr(profileFields.language)),
  interests: Schema.optional(Schema.NullOr(profileFields.interests)),
  diagrams: Schema.optional(Schema.NullOr(profileFields.diagrams)),
  explanationLength: Schema.optional(Schema.NullOr(profileFields.explanationLength)),
});
export type LearnerProfilePatch = typeof LearnerProfilePatch.Type;

const ANSWER_MESSAGE_PATTERN = /^\[Answer to question ([A-Za-z0-9-]+)\]/;
const SOLUTION_MESSAGE_PATTERN = /^\[Work on problem ([A-Za-z0-9-]+)\]/;
const SEQUENCE_MESSAGE_PATTERN = /^\[Sequence ([A-Za-z0-9-]+)\]/;

/** First line of the message that carries a learner's answer back to the tutor. */
export const learningAnswerMessageHeader = (questionId: string) =>
  `[Answer to question ${questionId}]`;

/** The question id a learner-answer message refers to, or null for any other message. */
export const learningAnswerMessageQuestionId = (text: string): string | null =>
  ANSWER_MESSAGE_PATTERN.exec(text)?.[1] ?? null;

/** First line of the message that carries a learner's work on a problem back to the tutor. */
export const learningSolutionMessageHeader = (problemId: string) =>
  `[Work on problem ${problemId}]`;

/** The problem id a learner-work message refers to, or null for any other message. */
export const learningSolutionMessageProblemId = (text: string): string | null =>
  SOLUTION_MESSAGE_PATTERN.exec(text)?.[1] ?? null;

/** First line of the message that carries a completed or paused sequence trace back to the tutor. */
export const learningSequenceMessageHeader = (sequenceId: string) => `[Sequence ${sequenceId}]`;

/** The sequence id a sequence-trace message refers to, or null for any other message. */
export const learningSequenceMessageId = (text: string): string | null =>
  SEQUENCE_MESSAGE_PATTERN.exec(text)?.[1] ?? null;

/** The two explicit follow-ups from the lesson, also recognized when an interrupted turn resumes. */
export const LEARNING_GUIDED_TRY =
  "Show me the rule briefly, then give me a few quick taps to practice it.";
export const LEARNING_NEW_SITUATION =
  "Give me a fresh situation to practice this idea in a short tap-only sequence.";

const SESSION_START_HEADER = "[Session start]";

/** The app's opening message for a session, sent for the learner when they start a lesson. */
export const learningSessionStartMessage = (text: string) => `${SESSION_START_HEADER}\n${text}`;

/** Whether a message is a session's opening, which the server adds its briefing to. */
export const isLearningSessionStartMessage = (text: string): boolean =>
  text.startsWith(`${SESSION_START_HEADER}\n`);

/** Whether a user message exists only for the tutor: an opening, an answer, work or a sequence trace. */
export const isTutorOnlyLearningMessage = (text: string): boolean =>
  text.startsWith(`${SESSION_START_HEADER}\n`) ||
  learningAnswerMessageQuestionId(text) !== null ||
  learningSolutionMessageProblemId(text) !== null ||
  learningSequenceMessageId(text) !== null;
