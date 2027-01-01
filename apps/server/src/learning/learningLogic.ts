import { CANVAS_CELL_PX, starterElementBox } from "@aprende/shared/canvasScene";
import {
  LEARNING_CANVAS_GRID_CELLS,
  LEARNING_CHECK_TIMEOUT_SECONDS,
  LEARNING_MAX_CANVAS_ELEMENTS,
  LEARNING_MAX_CANVAS_LABEL_CHARS,
  LEARNING_MAX_CRITIQUE_LABEL_CHARS,
  LEARNING_MAX_CRITIQUE_STEPS,
  LEARNING_MAX_PROMPT_WORDS,
  LEARNING_MAX_OPTION_WORDS,
  cleanSequenceResults,
  LEARNING_MAX_FADED_LABEL_CHARS,
  LEARNING_MAX_FADED_STEPS,
  LEARNING_MAX_LAB_GOAL_CHARS,
  LEARNING_MAX_LAB_HTML_CHARS,
  LEARNING_MAX_LAB_TITLE_CHARS,
  LEARNING_MAX_MATCH_ITEMS,
  LEARNING_MAX_MATCH_OPTION_CHARS,
  LEARNING_MAX_MATCH_OPTIONS,
  LEARNING_MAX_OPTIONS,
  LEARNING_MAX_ORDER_ITEMS,
  LEARNING_MAX_OUTLINE_TOPICS,
  LEARNING_MAX_PROBLEM_PART_CHARS,
  LEARNING_MAX_PROBLEM_PARTS,
  LEARNING_MAX_PRACTICE_BEATS,
  LEARNING_MAX_SPOT_FLAW_STEPS,
  LEARNING_MAX_WORKSPACE_FILE_CHARS,
  LEARNING_MAX_WORKSPACE_FILES,
  LEARNING_MIN_PRACTICE_BEATS,
  LEARNING_MIN_SEQUENCE_BEATS,
  learningAnswerMessageHeader,
  learningSequenceMessageHeader,
  learningSolutionMessageHeader,
  type LearningAnswer,
  type LearningCheckRun,
  type LearningFadedStep,
  type LearningLabSubmission,
  type LearningMissType,
  type LearningOutlineOp,
  type LearningOutlineTopic,
  type LearningProblemAttempt,
  type LearningProblemCanvas,
  type LearningProblemCanvasView,
  type LearningProblemCritique,
  type LearningProblemLab,
  type LearningProblemLabView,
  type LearningProblemMode,
  type LearningProblemOutcome,
  type LearningProblemTarget,
  type LearningProblemWorkspace,
  type LearningSequenceBeat,
  type LearningSequenceBeatResult,
  type LearningSequenceBeatView,
  type LearningAssessment,
  type LearningPhase,
  type LearningPlan,
  type LearningWrittenTask,
  type LearningSequenceView,
  type LearningPlanEdge,
  LearningPlanNode,
  type LearningPlanNodeMastery,
  type LearningProblemView,
  type LearningQuestionView,
  type LearningSessionMode,
  type LearningQuestionFormat,
  type LearningQuestionPurpose,
  planNodeMastery,
} from "@aprende/contracts";
import * as Schema from "effect/Schema";

import {
  applicationLine,
  clip,
  latestPractice,
  recordedMisconceptions,
} from "./sessionBriefing.ts";

export interface QuestionDraft {
  readonly purpose: LearningQuestionPurpose;
  readonly format: LearningQuestionFormat;
  readonly written?: LearningWrittenTask | undefined;
  /** When true and an exercise is already open, stages this question behind it for 0ms promotion. */
  readonly preload?: boolean | undefined;
  /** What the learner needs to reason it out, shown on the card above the question. */
  readonly frame?: string | undefined;
  readonly question: string;
  readonly options?: ReadonlyArray<string> | undefined;
  readonly correctOptions?: ReadonlyArray<number> | undefined;
  readonly allowMultiple?: boolean | undefined;
  readonly modelAnswer?: string | undefined;
  readonly explanation?: string | undefined;
  readonly planNodeId?: string | undefined;
}

export interface StoredQuestion {
  readonly id: string;
  readonly purpose: LearningQuestionPurpose;
  readonly format: LearningQuestionFormat;
  readonly prompt: string;
  readonly options: ReadonlyArray<string>;
  readonly correctOptions: ReadonlyArray<number>;
  readonly allowMultiple: boolean;
  readonly modelAnswer: string | null;
  readonly explanation: string | null;
}

const wordCount = (text: string) => text.match(/\S+/gu)?.length ?? 0;

function promptProblem(text: string, name: string) {
  if (wordCount(text) > LEARNING_MAX_PROMPT_WORDS)
    return `Keep ${name} to ${LEARNING_MAX_PROMPT_WORDS} words.`;
  return undefined;
}

function optionProblem(options: ReadonlyArray<string>) {
  if (
    options.some(
      (option) => wordCount(option) > LEARNING_MAX_OPTION_WORDS || /[\r\n]/u.test(option.trim()),
    )
  )
    return `Keep each option to one line and at most ${LEARNING_MAX_OPTION_WORDS} words.`;
  return undefined;
}

function shuffledExplanationProblem(text: string) {
  if (
    /\b(?:(?:first|second|third|fourth|fifth|sixth|last) (?:option|choice|answer|question)|(?:option|choice|opción) [a-f1-6]|(?:primera|segunda|tercera|cuarta|quinta|sexta|última) (?:opción|respuesta|pregunta))\b/iu.test(
      text,
    )
  )
    return "Options are shuffled. Refer to a choice by its content, never by position.";
  return undefined;
}

const sentences = new Intl.Segmenter(undefined, { granularity: "sentence" });
function revealProblem(text: string, name: string) {
  if (Array.from(sentences.segment(text.trim())).length > 2)
    return `Keep ${name} to one or two sentences.`;
  return promptProblem(text, name);
}

/**
 * The reason a question cannot be shown, or undefined when it is valid. A drill or teach-back
 * has no plan, so there a check may name no node; a node it names is still checked.
 */
export function questionDraftProblem(
  draft: QuestionDraft,
  planNodeIds: ReadonlySet<string> | null,
  mode: LearningSessionMode,
): string | undefined {
  const graded = draft.purpose !== "goal";
  if (draft.question.trim().length === 0) return "The question is empty.";
  if (draft.format === "choice") {
    const options = draft.options ?? [];
    if (options.length < 2 || options.length > LEARNING_MAX_OPTIONS)
      return `Choice questions need 2 to ${LEARNING_MAX_OPTIONS} options.`;
    if (options.some((option) => option.trim().length === 0)) return "An option is empty.";
    if (new Set(options.map((option) => option.trim())).size !== options.length)
      return "Two options are the same.";
    const correct = draft.correctOptions ?? [];
    if (correct.some((index) => !Number.isInteger(index) || index < 0 || index >= options.length))
      return "correctOptions must be indexes into options, counting from 0.";
    if (graded && correct.length === 0)
      return "Graded questions need correctOptions, committed before the learner answers.";
    if (!graded && correct.length > 0) return "Goal questions are not graded; omit correctOptions.";
    if (correct.length > 1 && draft.allowMultiple !== true)
      return "More than one correct option needs allowMultiple.";
    const length = optionProblem(options) ?? shuffledExplanationProblem(draft.explanation ?? "");
    if (length) return length;
    if (graded) {
      const tell = optionsTell(options, correct, [
        { text: draft.frame ?? "", where: "The frame" },
        { text: draft.question, where: "The question", requirePhrase: draft.purpose === "measure" },
      ]);
      if (tell !== undefined) return tell;
    }
  } else {
    if ((draft.options ?? []).length > 0) return "Recall questions take no options.";
    if (graded && (draft.modelAnswer ?? "").trim().length === 0)
      return "Graded recall questions need modelAnswer, committed before the learner answers.";
  }
  if (draft.format === "recall" && !draft.written)
    return "Use a choice. Free text is only for explicitly requested writing or proof.";
  const length =
    promptProblem([draft.frame, draft.question].join(" "), "the frame and question together") ??
    revealProblem(draft.explanation ?? "", "the explanation");
  if (length) return length;
  if (graded && (draft.explanation ?? "").trim().length === 0)
    return "Graded questions need an explanation, shown after the learner answers.";
  if (draft.purpose === "predict" && mode !== "lesson")
    return "This session has no plan to predict on.";
  if (
    mode === "lesson" &&
    planNodeIds &&
    (draft.purpose === "check" || draft.purpose === "predict") &&
    draft.planNodeId === undefined
  )
    return "Link the question to its planNodeId.";
  return planNodeIdProblem(draft.planNodeId, planNodeIds, mode);
}

// Words that say nothing about an answer, so sharing them never gives one away.
const FILLER_WORDS = new Set(
  (
    "a an and are as at be been but by can do does for from has have how if in into is it its " +
    "more most no not of on one or so than that the their them then there these they this to " +
    "was were what when which while who why will with you your " +
    "al con de del el en es la las lo los no para por que se su sus un una y"
  ).split(" "),
);

const stem = (word: string) => {
  if (/^\d/.test(word) || word.length <= 3) return word;
  const bare = word
    .replace(/ies$/, "y")
    .replace(/(ingly|edly|ing|ed|ly)$/, "")
    .replace(/([^s])s$/, "$1");
  return bare.length > 3 ? bare.replace(/e$/, "") : bare;
};

/** A text's content words, lowercased and roughly stemmed, so "turns" meets "turn". */
function contentWords(text: string): ReadonlySet<string> {
  const words = text.toLowerCase().match(/\p{L}+|\p{N}+(?:[.,]\p{N}+)?/gu) ?? [];
  return new Set(
    words.flatMap((word) =>
      FILLER_WORDS.has(word) || (word.length < 2 && !/\p{N}/u.test(word)) ? [] : [stem(word)],
    ),
  );
}

/**
 * The words only this option uses. Short words are left out: in a language the filler list
 * does not cover they are mostly articles, which say nothing.
 */
function ownWords(option: string, others: ReadonlyArray<string>): ReadonlyArray<string> {
  const shared = new Set(others.flatMap((other) => [...contentWords(other)]));
  return [...contentWords(option)].filter(
    (word) => !shared.has(word) && (word.length > 3 || /\p{N}/u.test(word)),
  );
}

/**
 * Whether a text says the right option: most of the words only the right option uses, at least
 * two of them, and more of them than of any wrong option's own words. Words the options share
 * prove nothing, and a question that names the options, such as "A or B?", settles nothing.
 */
function givesAwayOption(text: string, right: string, wrong: ReadonlyArray<string>): boolean {
  const said = contentWords(text);
  const coverage = (words: ReadonlyArray<string>) =>
    words.filter((word) => said.has(word)).length / words.length;
  const telling = ownWords(right, wrong);
  const hits = telling.filter((word) => said.has(word)).length;
  if (hits < 2 || coverage(telling) < 0.6) return false;
  return !wrong.some((option, index) => {
    const own = ownWords(option, [right, ...wrong.filter((_, other) => other !== index)]);
    return own.length > 0 && coverage(own) >= coverage(telling);
  });
}

// Conspicuously longest: by this factor and by this many characters over the longest wrong option.
const LONGEST_OPTION_FACTOR = 1.3;
const LONGEST_OPTION_MARGIN = 12;

/**
 * Why a single-answer choice can be solved without the idea, or undefined: its right option is
 * conspicuously the longest, or one of `texts`, read before answering, already says it.
 */
function optionsTell(
  options: ReadonlyArray<string>,
  correct: ReadonlyArray<number>,
  texts: ReadonlyArray<{
    readonly text: string;
    readonly where: string;
    readonly requirePhrase?: boolean;
  }>,
  leakFix = "Leave the answer out of everything they read before answering, or ask about a case it does not settle",
): string | undefined {
  if (correct.length !== 1) return undefined;
  const rightIndex = correct[0]!;
  const right = options[rightIndex];
  if (right === undefined) return undefined;
  const wrong = options.filter((_, index) => index !== rightIndex);
  const length = (option: string) => option.trim().replace(/\s+/g, " ").length;
  const longestWrong = Math.max(0, ...wrong.map(length));
  if (
    length(right) >= longestWrong * LONGEST_OPTION_FACTOR &&
    length(right) - longestWrong >= LONGEST_OPTION_MARGIN
  )
    return `The right option is the longest by far (${length(right)} characters; the longest wrong one has ${longestWrong}), so it can be picked without knowing the idea. Make every wrong option a mistake learners really make, as specific and as long as the right one, or shorten the right one, then ask again.`;
  // A first decision may ask how to express the facts in the scenario.
  // Word overlap alone would reject a good paraphrase. Still block a direct
  // copy, including changes to case and punctuation. Frames and later checks
  // keep the stricter overlap test.
  const phrase = (value: string) =>
    " " +
    value
      .normalize("NFKC")
      .toLowerCase()
      .replace(/[^\p{L}\p{N}]+/gu, " ")
      .trim() +
    " ";
  const telling = texts.find(
    (entry) =>
      givesAwayOption(entry.text, right, wrong) &&
      (!entry.requirePhrase || phrase(entry.text).includes(phrase(right))),
  );
  return telling === undefined
    ? undefined
    : `${telling.where} already says the right option, so answering only repeats it. ${leakFix}, then ask again.`;
}

function planNodeIdProblem(
  planNodeId: string | undefined,
  planNodeIds: ReadonlySet<string> | null,
  mode: LearningSessionMode,
): string | undefined {
  if (planNodeId === undefined) return undefined;
  if (planNodeIds === null)
    return mode === "lesson"
      ? "planNodeId needs a plan from set_plan."
      : `A ${MODE_NAME[mode]} has no plan: leave out planNodeId.`;
  return planNodeIds.has(planNodeId)
    ? undefined
    : `planNodeId "${planNodeId}" is not a node of the current plan.`;
}

/** A session mode as a sentence names it. */
export const MODE_NAME: Record<LearningSessionMode, string> = {
  lesson: "lesson",
  drill: "drill",
  teachback: "teach-back",
};

/** What only a lesson does: plan and change the notebook. */
const LESSON_ONLY_TOOLS = ["set_plan", "set_map"] as const;

/** The learn tools a session in this mode refuses. */
export const sessionModeRefusedTools = (mode: LearningSessionMode): ReadonlyArray<string> =>
  mode === "lesson" ? [] : LESSON_ONLY_TOOLS;

const MODE_REFUSAL: Record<Exclude<LearningSessionMode, "lesson">, (tool: string) => string> = {
  drill: (tool) =>
    `This session is a rapid drill on ideas the learner already holds: it has no assessment or plan, and does not change the notebook's name, outline or learned topics, so ${tool} is not available. Keep drilling with check questions and problems.`,
  teachback: (tool) =>
    `This session is a teach-back, where the learner explains ideas they already hold: it has no assessment or plan, and does not change the notebook's name, outline or learned topics, so ${tool} is not available. Check what they offer with quick choices. Never require a written explanation.`,
};

/** Why this session's mode refuses a learn tool, or undefined when the mode allows it. */
export function sessionToolProblem(mode: LearningSessionMode, tool: string): string | undefined {
  return mode === "lesson" || !sessionModeRefusedTools(mode).includes(tool)
    ? undefined
    : MODE_REFUSAL[mode](tool);
}

/** The reason a plan is invalid, or undefined when it is a DAG over unique node ids. */
export function planProblem(
  nodes: ReadonlyArray<LearningPlanNode>,
  edges: ReadonlyArray<LearningPlanEdge>,
): string | undefined {
  if (nodes.length === 0) return "The plan has no nodes.";
  const ids = new Set<string>();
  for (const node of nodes) {
    if (ids.has(node.id)) return `Node id "${node.id}" appears twice.`;
    ids.add(node.id);
  }
  const outgoing = new Map<string, Array<string>>();
  for (const edge of edges) {
    if (!ids.has(edge.from) || !ids.has(edge.to))
      return `Edge ${edge.from} -> ${edge.to} names a node that does not exist.`;
    if (edge.from === edge.to) return `Edge ${edge.from} -> ${edge.to} points at itself.`;
    outgoing.set(edge.from, [...(outgoing.get(edge.from) ?? []), edge.to]);
  }
  const state = new Map<string, "visiting" | "done">();
  const visit = (id: string): string | undefined => {
    const seen = state.get(id);
    if (seen === "done") return undefined;
    if (seen === "visiting") return `The plan has a cycle through "${id}".`;
    state.set(id, "visiting");
    for (const next of outgoing.get(id) ?? []) {
      const problem = visit(next);
      if (problem !== undefined) return problem;
    }
    state.set(id, "done");
    return undefined;
  };
  for (const id of ids) {
    const problem = visit(id);
    if (problem !== undefined) return problem;
  }
  return undefined;
}

type MapTopic = Pick<LearningOutlineTopic, "id" | "title" | "status">;

/** The map topic a tutor names, by its id or its title. */
const findTopic = <T extends MapTopic>(topics: ReadonlyArray<T>, named: string) =>
  topics.find((topic) => topic.id === named.trim()) ??
  topics.find((topic) => sameTitle(topic.title) === sameTitle(named));

const offMap = (named: string, topics: ReadonlyArray<MapTopic>) =>
  topics.length === 0
    ? "This session has no map yet, so leave out topicId."
    : `topicId "${named}" is not on the map. Its topics: ${topics.map((topic) => `${topic.title} [${topic.id}]`).join(", ")}.`;

/**
 * Each plan step's map topic, or why one cannot be placed: a step names its topic by id or title,
 * or is titled like one. On a map every step must, so "you are here" can follow the work; off a
 * map a step takes the plan's topic, if any.
 */
export function placePlanSteps<N extends Pick<LearningPlanNode, "id" | "title" | "topicId">>(
  nodes: ReadonlyArray<N>,
  topics: ReadonlyArray<MapTopic>,
  planTopicId: string | undefined,
): ReadonlyArray<N> | { readonly problem: string } {
  const placed: Array<N> = [];
  const unplaced: Array<string> = [];
  for (const node of nodes) {
    const named = node.topicId?.trim();
    const topic =
      named === undefined || named.length === 0
        ? (findTopic(topics, node.title)?.id ?? (topics.length === 0 ? planTopicId : undefined))
        : findTopic(topics, named)?.id;
    if (named !== undefined && named.length > 0 && topic === undefined)
      return { problem: offMap(named, topics) };
    if (topic === undefined && topics.length > 0) unplaced.push(node.id);
    const { topicId: _named, ...rest } = node;
    placed.push((topic === undefined ? rest : { ...rest, topicId: topic }) as N);
  }
  return unplaced.length === 0
    ? placed
    : {
        problem: `Give each step the map topic it teaches in its topicId (${unplaced.join(", ")} have none). The map: ${topics.map((topic) => `${topic.title} [${topic.id}]`).join(", ")}.`,
      };
}

/** The plan's own topic as set_plan names it, or why it is off the map. */
export function planTopic(
  topics: ReadonlyArray<MapTopic>,
  named: string | undefined,
  current: string | undefined,
): { readonly topicId: string | undefined } | { readonly problem: string } {
  if (named === undefined || named.trim().length === 0) return { topicId: current };
  const topic = findTopic(topics, named);
  return topic === undefined ? { problem: offMap(named, topics) } : { topicId: topic.id };
}

/**
 * The topic work on a plan step moves the session to: the step's own topic when it is left to do
 * and comes later on the map than the session's, so "you are here" follows the lesson forward.
 */
export function topicAhead(
  topics: ReadonlyArray<MapTopic>,
  currentId: string | undefined,
  stepTopicId: string | undefined,
): string | undefined {
  if (stepTopicId === undefined || stepTopicId === currentId) return undefined;
  const at = topics.findIndex((topic) => topic.id === currentId);
  const to = topics.findIndex((topic) => topic.id === stepTopicId);
  return to > at && topics[to]!.status === "todo" ? stepTopicId : undefined;
}

/** null when the app does not grade the question. */
export function gradeAnswer(
  question: Pick<StoredQuestion, "format" | "correctOptions">,
  selected: ReadonlyArray<number>,
  dontKnow: boolean,
): boolean | null {
  if (question.format !== "choice" || question.correctOptions.length === 0) return null;
  if (dontKnow) return false;
  const chosen = new Set(selected);
  return (
    chosen.size === question.correctOptions.length &&
    question.correctOptions.every((index) => chosen.has(index))
  );
}

/** The reason an answer cannot be accepted, or undefined. */
export function answerProblem(
  question: Pick<StoredQuestion, "purpose" | "format" | "options" | "allowMultiple">,
  input: {
    readonly selectedOptions: ReadonlyArray<number>;
    readonly text?: string | undefined;
    readonly sketch?: object | undefined;
    readonly dontKnow: boolean;
  },
): string | undefined {
  if (input.sketch !== undefined) {
    if (question.format !== "recall" || question.purpose === "goal")
      return "This question takes no sketch.";
    if (input.dontKnow) return "An answer of I don't know takes no sketch.";
    return undefined;
  }
  if (input.dontKnow) return undefined;
  if (question.format === "choice") {
    if (input.selectedOptions.length === 0) return "Pick an option, or answer that you don't know.";
    if (!question.allowMultiple && input.selectedOptions.length > 1) return "Pick one option.";
    if (
      input.selectedOptions.some(
        (index) => !Number.isInteger(index) || index < 0 || index >= question.options.length,
      )
    )
      return "That option does not exist.";
    return undefined;
  }
  return (input.text ?? "").trim().length === 0
    ? "Write an answer, or answer that you don't know."
    : undefined;
}

function seededRandom(seed: string): () => number {
  let state = 2166136261;
  for (let index = 0; index < seed.length; index++) {
    state = Math.imul(state ^ seed.charCodeAt(index), 16777619);
  }
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let value = Math.imul(state ^ (state >>> 15), 1 | state);
    value = (value + Math.imul(value ^ (value >>> 7), 61 | value)) ^ value;
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

/** A seeded shuffle of `0..length-1`: entry `i` is the original index shown at position `i`. */
function shuffledOrder(length: number, seed: string): ReadonlyArray<number> {
  const order = Array.from({ length }, (_, index) => index);
  const random = seededRandom(seed);
  for (let index = order.length - 1; index > 0; index--) {
    const swap = Math.floor(random() * (index + 1));
    [order[index], order[swap]] = [order[swap]!, order[index]!];
  }
  return order;
}

/** Shuffles graded options so the tutor's ordering never hints at the answer. */
export function shuffleOptions(
  options: ReadonlyArray<string>,
  correctOptions: ReadonlyArray<number>,
  seed: string,
): { readonly options: ReadonlyArray<string>; readonly correctOptions: ReadonlyArray<number> } {
  const order = shuffledOrder(options.length, seed);
  return {
    options: order.map((original) => options[original]!),
    correctOptions: correctOptions.map((original) => order.indexOf(original)).toSorted(),
  };
}

const optionLabel = (index: number) => String.fromCharCode(65 + index);

const describeOptions = (question: StoredQuestion, indexes: ReadonlyArray<number>) =>
  indexes.map((index) => `${optionLabel(index)}) ${question.options[index]}`).join("; ");

/** The message that hands the learner's answer back to the tutor as their next turn. */
export function formatAnswerMessage(question: StoredQuestion, answer: LearningAnswer): string {
  const lines = [learningAnswerMessageHeader(question.id), `Question: ${question.prompt}`];
  if (answer.dontKnow) {
    lines.push("Their answer: I don't know.");
  } else if (question.format === "choice") {
    lines.push(`Their answer: ${describeOptions(question, answer.selectedOptions)}`);
  } else if (answer.sketch === undefined) {
    lines.push(`Their answer: ${answer.text ?? ""}`);
  } else if (answer.text === undefined) {
    lines.push("They answered with a sketch alone, attached as an image.");
  } else {
    lines.push(`Their answer: ${answer.text}`, "Their sketch is attached as an image.");
  }
  if (answer.dontKnow && question.purpose !== "goal") {
    lines.push("", "[From aprende, not shown to the learner]");
    if (question.format === "choice")
      lines.push(`Already shown: ${describeOptions(question, question.correctOptions)}`);
    if (question.explanation) lines.push(question.explanation);
    lines.push(
      "They asked for help. State the missing rule briefly, then give a fresh tap-only run_sequence. No cold guess.",
    );
  } else if (answer.correct === true) {
    lines.push("Result: correct.");
  } else if (answer.correct === false) {
    lines.push(`Result: incorrect. Correct: ${describeOptions(question, question.correctOptions)}`);
    if (question.purpose === "check" && question.format === "choice") {
      lines.push(
        "No second question. Give the missing rule. Offer a fresh run on the same skill, or stop with a cue if the retry already failed.",
      );
    }
  } else if (question.format === "recall" && question.purpose !== "goal") {
    const graded =
      answer.sketch === undefined
        ? "it"
        : answer.text === undefined
          ? "their sketch"
          : "their words and their sketch";
    lines.push(`Result: not graded by the app. Grade ${graded} against your model answer.`);
  }
  return lines.join("\n");
}

const LEARNING_MAX_HINTS = 3;

export interface WorkspaceDraft {
  readonly name?: string | undefined;
  readonly files: ReadonlyArray<{ readonly path: string; readonly contents: string }>;
  readonly checkCommand?: string | undefined;
}

/** A match problem: each item's answer indexes `options`. */
export interface MatchDraft {
  readonly options: ReadonlyArray<string>;
  readonly items: ReadonlyArray<{
    readonly prompt: string;
    readonly answer: number;
    /** Which of the problem's targets the item practices. */
    readonly target?: string | undefined;
  }>;
}

export interface ProblemDraft {
  readonly written?: LearningWrittenTask | undefined;
  readonly mode: LearningProblemMode;
  /** When true and an exercise is already open, stages this problem behind it for 0ms promotion. */
  readonly preload?: boolean | undefined;
  readonly statement: string;
  readonly parts?: ReadonlyArray<string> | undefined;
  readonly match?: MatchDraft | undefined;
  readonly targets: ReadonlyArray<string>;
  readonly modelSolution: string;
  readonly hints: ReadonlyArray<string>;
  readonly retestOf?: string | undefined;
  readonly planNodeId?: string | undefined;
  readonly workspace?: WorkspaceDraft | undefined;
  readonly canvas?: LearningProblemCanvas | undefined;
  readonly lab?: LearningProblemLab | undefined;
  readonly faded?: ReadonlyArray<LearningFadedStep> | undefined;
  readonly critique?: LearningProblemCritique | undefined;
}

const LEARNING_MAX_PATH_CHARS = 200;
const LEARNING_MAX_CHECK_COMMAND_CHARS = 1_000;

/** The reason a starter file cannot be written at this path inside its practice folder, or undefined. */
function workspacePathProblem(path: string): string | undefined {
  if (path.length === 0 || path.length > LEARNING_MAX_PATH_CHARS)
    return `File path "${path}" must be 1 to ${LEARNING_MAX_PATH_CHARS} characters.`;
  if (path.startsWith("/") || /^[A-Za-z]:/.test(path))
    return `File path "${path}" must be relative to the practice folder.`;
  if (path.includes("\\")) return `File path "${path}" must separate folders with /.`;
  // Characters Windows cannot store in a file name, and control characters anywhere.
  if (/[<>:"|?*]/.test(path) || [...path].some((char) => char.charCodeAt(0) < 32))
    return `File path "${path}" has a character files cannot use.`;
  if (path.split("/").some((part) => part === "" || part === "." || part === ".."))
    return `File path "${path}" must not have empty, "." or ".." parts.`;
  return undefined;
}

/** The reason a coding workspace cannot be created, or undefined when it is valid. */
function workspaceDraftProblem(workspace: WorkspaceDraft): string | undefined {
  const { files } = workspace;
  if (files.length === 0 || files.length > LEARNING_MAX_WORKSPACE_FILES)
    return `Give 1 to ${LEARNING_MAX_WORKSPACE_FILES} starter files.`;
  const seen: Array<string> = [];
  for (const file of files) {
    const problem = workspacePathProblem(file.path);
    if (problem !== undefined) return problem;
    if (file.contents.length > LEARNING_MAX_WORKSPACE_FILE_CHARS)
      return `File "${file.path}" is longer than ${LEARNING_MAX_WORKSPACE_FILE_CHARS} characters.`;
    // Compare without case, since the learner's file system may ignore it.
    const key = file.path.toLowerCase();
    if (
      seen.some(
        (other) => other === key || other.startsWith(`${key}/`) || key.startsWith(`${other}/`),
      )
    )
      return `File "${file.path}" clashes with another starter file.`;
    seen.push(key);
  }
  const command = workspace.checkCommand;
  if (
    command !== undefined &&
    (command.trim().length === 0 || command.length > LEARNING_MAX_CHECK_COMMAND_CHARS)
  )
    return `checkCommand must be 1 to ${LEARNING_MAX_CHECK_COMMAND_CHARS} characters, or omitted.`;
  return undefined;
}

/** Whether a practice folder's files or check run Python, which aprende downloads on first use. */
export const workspaceUsesPython = (workspace: {
  readonly files: ReadonlyArray<string>;
  readonly checkCommand: string | null;
}): boolean =>
  workspace.files.some((file) => /\.py$/i.test(file)) ||
  /\bpython3?\b/.test(workspace.checkCommand ?? "");

/** The program a check starts with, when it is a bare name a shell looks up, like `go` in `go test`. */
export const checkProgram = (command: string): string | undefined =>
  /^\s*([\w.+-]+)(?=\s|$)/.exec(command)?.[1];

/** Tells the tutor why a problem whose check cannot start was not shown. */
export const missingProgramMessage = (program: string) =>
  `\`${program}\` is not installed on the learner's computer, so this check cannot run and the problem was not shown. aprende brings \`python3\` and \`node\`: pose the problem with one of them, or write to the learner that \`${program}\` is missing and what to install. After installing they must quit and reopen aprende before you pose it again, or aprende will not find the new program.`;

/** A readable, unique folder name for a problem's workspace, such as `fizzbuzz-1a2b3c4d`. */
export function practiceFolderName(name: string, problemId: string): string {
  const slug =
    name
      .normalize("NFKD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .slice(0, 40)
      .replace(/^-+|-+$/g, "") || "problem";
  const shortId = problemId
    .replace(/^prob-/, "")
    .replaceAll("-", "")
    .slice(0, 8);
  return `${slug}-${shortId}`;
}

/** The reason a match cannot be shown, or undefined when it is valid. */
function matchDraftProblem(match: MatchDraft, targets: ReadonlyArray<string>): string | undefined {
  const { options, items } = match;
  if (options.length < 2 || options.length > LEARNING_MAX_MATCH_OPTIONS)
    return `A match needs 2 to ${LEARNING_MAX_MATCH_OPTIONS} options.`;
  if (options.some((option) => option.trim().length === 0)) return "A match option is empty.";
  if (options.some((option) => option.trim().length > LEARNING_MAX_MATCH_OPTION_CHARS))
    return `Keep each match option to ${LEARNING_MAX_MATCH_OPTION_CHARS} characters: it names one thing to pick.`;
  const length = optionProblem(options);
  if (length) return length;
  if (new Set(options.map((option) => option.trim().toLowerCase())).size !== options.length)
    return "Two match options are the same.";
  if (items.length < 2 || items.length > LEARNING_MAX_MATCH_ITEMS)
    return `A match needs 2 to ${LEARNING_MAX_MATCH_ITEMS} items.`;
  for (const item of items) {
    if (item.prompt.trim().length === 0) return "A match item is empty.";
    if (item.prompt.trim().length > LEARNING_MAX_PROBLEM_PART_CHARS)
      return `Keep each match item to ${LEARNING_MAX_PROBLEM_PART_CHARS} characters. The shared setup belongs in the statement.`;
    const prompt = promptProblem(item.prompt, "each match item");
    if (prompt) return prompt;
    if (!Number.isInteger(item.answer) || item.answer < 0 || item.answer >= options.length)
      return "Each match item's answer must be an index into options, counting from 0.";
    if (
      item.target !== undefined &&
      !targets.some((target) => target.trim() === item.target!.trim())
    )
      return `Match item target "${item.target}" is not one of the problem's targets.`;
  }
  // When every option answers exactly one item, the last picks follow by elimination.
  const answers = new Set(items.map((item) => item.answer));
  if (items.length === options.length && answers.size === options.length)
    return "Each option answers exactly one item, so the last picks follow by elimination. Add an option that fits no item, or an item that shares an option.";
  return undefined;
}

const CANVAS_ELEMENT_ID = /^[A-Za-z0-9_-]{1,40}$/;
const isGridCell = (value: number | undefined, from: number) =>
  value !== undefined &&
  Number.isInteger(value) &&
  value >= from &&
  value < LEARNING_CANVAS_GRID_CELLS + from;

const droppedSize = (element: {
  readonly id: string;
  readonly w?: number | undefined;
  readonly h?: number | undefined;
}) =>
  `${(["w", "h"] as const).filter((side) => element[side] !== undefined).join(" and ")} from "${element.id}"`;

/**
 * A linked application already names its skill through the step. Canvas text sizes itself
 * and only an axes canvas uses axes. Normalize those cases before validation.
 */
export function problemAsMeant(
  posed: ProblemDraft,
  steps: ReadonlyArray<LearningPlanNode> = [],
): {
  readonly draft: ProblemDraft;
  readonly note: string | undefined;
} {
  const step =
    posed.targets.length === 0 ? steps.find((node) => node.id === posed.planNodeId) : undefined;
  const draft = step === undefined ? posed : { ...posed, targets: [step.title] };
  const { canvas } = draft;
  if (canvas === undefined) return { draft, note: undefined };
  const { axes, elements, ...rest } = canvas;
  const keepAxes =
    axes !== undefined && (canvas.background === "axes" || Object.keys(axes).length > 0);
  const sized = (elements ?? []).filter(
    (element) => element.kind === "text" && (element.w !== undefined || element.h !== undefined),
  );
  return {
    draft: {
      ...draft,
      canvas: {
        ...rest,
        ...(keepAxes ? { axes } : {}),
        ...(elements === undefined
          ? {}
          : {
              elements: elements.map((element) => {
                if (element.kind !== "text") return element;
                const { w: _w, h: _h, ...text } = element;
                return text;
              }),
            }),
      },
    },
    note:
      sized.length === 0
        ? undefined
        : `Text sizes itself to its words, so its size was dropped: ${sized.map(droppedSize).join(", ")}.`,
  };
}

/** The reason a canvas's starter drawing cannot be shown, or undefined when it is valid. */
function canvasDraftProblem(canvas: LearningProblemCanvas): string | undefined {
  const { axes } = canvas;
  const elements = canvas.elements ?? [];
  if (axes !== undefined) {
    if (canvas.background !== "axes") return 'axes only applies to background "axes".';
    if (
      [axes.xLabel, axes.yLabel].some(
        (label) => (label?.length ?? 0) > LEARNING_MAX_CANVAS_LABEL_CHARS,
      )
    )
      return `Keep each axis label to ${LEARNING_MAX_CANVAS_LABEL_CHARS} characters.`;
    for (const [axis, min, max] of [
      ["x", axes.xMin, axes.xMax],
      ["y", axes.yMin, axes.yMax],
    ] as const)
      if (
        (min !== undefined || max !== undefined) &&
        !(min !== undefined && max !== undefined && Number.isFinite(min + max) && min < max)
      )
        return `Give both ${axis}Min and ${axis}Max, with ${axis}Min below ${axis}Max, or neither.`;
  }
  if (elements.length > LEARNING_MAX_CANVAS_ELEMENTS)
    return `Give at most ${LEARNING_MAX_CANVAS_ELEMENTS} starter elements; the learner draws the rest.`;
  const ids = new Set<string>();
  for (const element of elements) {
    if (!CANVAS_ELEMENT_ID.test(element.id))
      return `Element id "${element.id}" must be 1 to 40 letters, digits, - or _.`;
    if (ids.has(element.id)) return `Two starter elements share the id "${element.id}".`;
    ids.add(element.id);
    if ((element.label?.length ?? 0) > LEARNING_MAX_CANVAS_LABEL_CHARS)
      return `Keep each label to ${LEARNING_MAX_CANVAS_LABEL_CHARS} characters: it names one thing.`;
  }
  const last = LEARNING_CANVAS_GRID_CELLS - 1;
  for (const element of elements) {
    const { id, kind } = element;
    if (kind === "arrow") {
      if (
        element.x !== undefined ||
        element.y !== undefined ||
        element.w !== undefined ||
        element.h !== undefined
      )
        return `Arrow "${id}" is placed by from and to, so it takes no x, y, w or h.`;
      if (element.from === undefined || element.to === undefined)
        return `Arrow "${id}" needs from and to: the ids of the elements it joins, the same id for a loop.`;
      for (const end of [element.from, element.to]) {
        const target = elements.find((other) => other.id === end);
        if (target === undefined || target.kind === "arrow")
          return `Arrow "${id}" points at "${end}", which is not a box, ellipse, diamond or text of this canvas.`;
      }
      continue;
    }
    if (element.from !== undefined || element.to !== undefined)
      return `Only an arrow takes from and to; "${id}" is a ${kind}.`;
    if (!isGridCell(element.x, 0) || !isGridCell(element.y, 0))
      return `Element "${id}" needs x and y: whole grid cells from 0 to ${last}.`;
    if (kind === "text") {
      if ((element.label?.trim() ?? "") === "")
        return `Text element "${id}" needs a label: its words.`;
    } else if (
      (element.w !== undefined && !isGridCell(element.w, 1)) ||
      (element.h !== undefined && !isGridCell(element.h, 1))
    )
      return `Element "${id}" w and h must be whole grid cells from 1 to ${LEARNING_CANVAS_GRID_CELLS}.`;
    const box = starterElementBox(element);
    if (
      kind !== "text" &&
      box !== null &&
      Math.max(box.x + box.width, box.y + box.height) > LEARNING_CANVAS_GRID_CELLS * CANVAS_CELL_PX
    )
      return `Element "${id}" runs off the grid: x + w and y + h must be at most ${LEARNING_CANVAS_GRID_CELLS}. Without w and h a box is 4 by 2 cells, an ellipse 3 by 2 and a diamond 3 by 3.`;
  }
  return undefined;
}

const LAB_CSS_SOURCE =
  /<!--[\s\S]*?(?:-->|$)|<style\b[^>]*(?:>|$)([\s\S]*?)(?:<\/style\s*>|$)|\sstyle\s*=\s*(?:"([^"]*)(?:"|$)|'([^']*)(?:'|$)|([^\s>]+))/gi;
const LAB_VIEWPORT_HEIGHT_UNIT = /(?<![\w.+/])(?:\d+(?:\.\d+)?|\.\d+)[sld]?vh(?![\w-])/i;

function labDraftProblem(lab: LearningProblemLab): string | undefined {
  const title = lab.title.trim();
  if (title.length === 0 || title.length > LEARNING_MAX_LAB_TITLE_CHARS)
    return `Lab title must be 1 to ${LEARNING_MAX_LAB_TITLE_CHARS} characters.`;
  const html = lab.html.trim();
  if (html.length === 0 || html.length > LEARNING_MAX_LAB_HTML_CHARS)
    return `Lab html must be 1 to ${LEARNING_MAX_LAB_HTML_CHARS} characters.`;
  if (!Number.isInteger(lab.height) || lab.height < 80 || lab.height > 2000)
    return "Lab height must be a whole number from 80 to 2000.";
  if (
    lab.goal !== undefined &&
    (lab.goal.trim().length === 0 || lab.goal.trim().length > LEARNING_MAX_LAB_GOAL_CHARS)
  )
    return `Lab goal must be 1 to ${LEARNING_MAX_LAB_GOAL_CHARS} characters, or omitted.`;
  const goal = promptProblem(lab.goal ?? "", "the lab goal") ?? optionProblem([lab.title]);
  if (goal) return goal;
  for (const [, sheet, doubleQuoted, singleQuoted, unquoted] of html.matchAll(LAB_CSS_SOURCE)) {
    const css = sheet ?? doubleQuoted ?? singleQuoted ?? unquoted ?? "";
    const found = LAB_VIEWPORT_HEIGHT_UNIT.exec(css)?.[0];
    if (found !== undefined)
      return `The lab uses a viewport height unit (${found}). Let content set the height or use fixed pixel heights.`;
  }
  return undefined;
}

function fadedDraftProblem(steps: ReadonlyArray<LearningFadedStep>): string | undefined {
  if (steps.length < 2 || steps.length > LEARNING_MAX_FADED_STEPS)
    return `A faded worked example needs 2 to ${LEARNING_MAX_FADED_STEPS} steps.`;
  let givenCount = 0;
  let blankCount = 0;
  for (const step of steps) {
    if (
      step.label !== undefined &&
      (step.label.trim().length === 0 || step.label.trim().length > LEARNING_MAX_FADED_LABEL_CHARS)
    )
      return `Keep each faded step label to ${LEARNING_MAX_FADED_LABEL_CHARS} characters.`;
    if (step.kind === "given") {
      givenCount++;
      if (step.content.trim().length === 0) return "A given step in a faded example is empty.";
      const length =
        promptProblem(step.content, "each given step") ??
        revealProblem(step.reason ?? "", "the reason");
      if (length) return length;
      if (step.reason !== undefined && step.reason.trim().length === 0)
        return "A given step's reason cannot be blank; omit it if not needed.";
    } else {
      blankCount++;
      if (step.prompt.trim().length === 0) return "A blank step's prompt is empty.";
      const options = step.options?.map((option) => option.trim()) ?? [];
      if (
        options.length < 2 ||
        options.length > LEARNING_MAX_OPTIONS ||
        options.some((option) => !option) ||
        new Set(options).size !== options.length
      )
        return `Each blank needs 2 to ${LEARNING_MAX_OPTIONS} distinct options to tap.`;
      if (!step.expected || !options.includes(step.expected.trim()))
        return "A blank's expected answer must be one of its options.";
      const length = optionProblem(options) ?? promptProblem(step.prompt, "each blank");
      if (length) return length;
    }
  }
  if (givenCount === 0 || blankCount === 0)
    return "A faded worked example needs at least one given step and at least one blank step.";
  return undefined;
}

function critiqueDraftProblem(critique: LearningProblemCritique): string | undefined {
  const { steps, flawedSteps } = critique;
  if (steps.length < 2 || steps.length > LEARNING_MAX_CRITIQUE_STEPS)
    return `A critique problem needs 2 to ${LEARNING_MAX_CRITIQUE_STEPS} steps.`;
  for (const step of steps) {
    if (step.content.trim().length === 0) return "A critique step is empty.";
    const length = promptProblem(step.content, "each critique step");
    if (length) return length;
    if (
      step.label !== undefined &&
      (step.label.trim().length === 0 ||
        step.label.trim().length > LEARNING_MAX_CRITIQUE_LABEL_CHARS)
    )
      return `Keep each critique step label to ${LEARNING_MAX_CRITIQUE_LABEL_CHARS} characters.`;
  }
  if (flawedSteps.length === 0)
    return "Commit at least one flawed step index in flawedSteps before the learner sees the problem.";
  const unique = new Set(flawedSteps);
  if (unique.size !== flawedSteps.length) return "flawedSteps contains duplicate step indexes.";
  if (flawedSteps.some((index) => !Number.isInteger(index) || index < 0 || index >= steps.length))
    return "flawedSteps must be 0-based indexes into steps.";
  if (flawedSteps.length > 1 && critique.allowMultiple !== true)
    return "More than one flawed step needs allowMultiple.";
  if (flawedSteps.length >= steps.length)
    return "Keep at least one valid step; not every step in a critique can be flawed.";
  return undefined;
}

/** Whether the learner flagged the exact committed flawed step(s). */
export function gradeCritique(
  critique: Pick<LearningProblemCritique, "flawedSteps">,
  pickedSteps: ReadonlyArray<number> | undefined,
  gaveUp: boolean,
): boolean {
  if (gaveUp) return false;
  const picked = new Set(pickedSteps ?? []);
  return (
    picked.size === critique.flawedSteps.length &&
    critique.flawedSteps.every((index) => picked.has(index))
  );
}

/** The reason a problem cannot be shown, or undefined when it is valid. */
export function problemDraftProblem(
  draft: ProblemDraft,
  planNodeIds: ReadonlySet<string> | null,
  mode: LearningSessionMode,
): string | undefined {
  if (draft.statement.trim().length === 0) return "The problem statement is empty.";
  const length =
    promptProblem(draft.statement, "the problem statement") ??
    draft.hints.map((hint) => revealProblem(hint, "each hint")).find(Boolean);
  if (length) return length;
  if (draft.targets.length === 0 || draft.targets.some((target) => target.trim().length === 0))
    return "Name at least one target: a proposition id from graph_search, or a short name.";
  if (draft.modelSolution.trim().length === 0)
    return "Commit a complete modelSolution before the learner sees the problem.";
  if (draft.hints.length === 0 || draft.hints.length > LEARNING_MAX_HINTS)
    return `Give 1 to ${LEARNING_MAX_HINTS} hints, gentlest first.`;
  if (draft.hints.some((hint) => hint.trim().length === 0)) return "A hint is empty.";
  const parts = draft.parts ?? [];
  const kinds = [
    parts.length > 0 ? "parts" : null,
    draft.workspace !== undefined ? "workspace" : null,
    draft.match !== undefined ? "match" : null,
    draft.canvas !== undefined ? "canvas" : null,
    draft.lab !== undefined ? "lab" : null,
    draft.faded !== undefined ? "faded" : null,
    draft.critique !== undefined ? "critique" : null,
  ].filter((kind): kind is string => kind !== null);
  if (kinds.length > 1) {
    if (draft.canvas !== undefined)
      return "A canvas problem is answered in its drawing, so it takes no parts, workspace or match.";
    if (draft.match !== undefined)
      return "A match is answered by its picks, so it takes no parts or workspace.";
    if (parts.length > 0 && draft.workspace !== undefined)
      return "A workspace problem is answered in its files, so it takes no parts.";
    return `A problem uses one interaction format at a time, not ${kinds.join(" and ")}.`;
  }
  if (parts.length > 0) {
    if (parts.length < 2 || parts.length > LEARNING_MAX_PROBLEM_PARTS)
      return `Give 2 to ${LEARNING_MAX_PROBLEM_PARTS} parts, or none for one piece of work.`;
    if (parts.some((part) => part.trim().length === 0)) return "A part is empty.";
    if (parts.some((part) => part.trim().length > LEARNING_MAX_PROBLEM_PART_CHARS))
      return `Keep each part to ${LEARNING_MAX_PROBLEM_PART_CHARS} characters: it names one answer. The shared setup belongs in the statement.`;
  }
  if ((kinds.length === 0 || parts.length > 0) && !draft.written)
    return "Choose a tap-based format or run_sequence. Text and parts require an explicit writing or proof request (written).";
  if (parts.some((part) => promptProblem(part, "each part")))
    return `Keep each part to ${LEARNING_MAX_PROMPT_WORDS} words.`;
  if (draft.match !== undefined) {
    const matchProblem = matchDraftProblem(draft.match, draft.targets);
    if (matchProblem !== undefined) return matchProblem;
  }
  if (draft.canvas !== undefined) {
    const canvasProblem = canvasDraftProblem(draft.canvas);
    if (canvasProblem !== undefined) return canvasProblem;
  }
  if (draft.lab !== undefined) {
    const labProblem = labDraftProblem(draft.lab);
    if (labProblem !== undefined) return labProblem;
  }
  if (draft.faded !== undefined) {
    const fadedProblem = fadedDraftProblem(draft.faded);
    if (fadedProblem !== undefined) return fadedProblem;
  }
  if (draft.critique !== undefined) {
    const critiqueProblem = critiqueDraftProblem(draft.critique);
    if (critiqueProblem !== undefined) return critiqueProblem;
  }
  if (draft.match || draft.faded || draft.critique || draft.lab) {
    const why =
      revealProblem(draft.modelSolution, "the solution") ??
      (draft.match || draft.faded ? shuffledExplanationProblem(draft.modelSolution) : undefined);
    if (why) return why;
  }
  const nodeProblem = planNodeIdProblem(draft.planNodeId, planNodeIds, mode);
  if (nodeProblem !== undefined) return nodeProblem;
  return draft.workspace === undefined ? undefined : workspaceDraftProblem(draft.workspace);
}

/** Why the tutor may not conclude a match problem. */
const APP_GRADED_CONCLUSION =
  "The app grades match, critique and tap blanks on submit. Do not call conclude_problem.";

/** The reason a verdict cannot be recorded, or undefined. */
export function conclusionProblem(input: {
  readonly outcome: LearningProblemOutcome;
  readonly missType?: LearningMissType | undefined;
  readonly failedTargets?: ReadonlyArray<string> | undefined;
  readonly verdict?: string | undefined;
  readonly appGraded?: boolean | undefined;
}): string | undefined {
  if (input.appGraded === true) return APP_GRADED_CONCLUSION;
  const length = revealProblem(input.verdict ?? "", "the verdict");
  if (length) return length;
  if (input.failedTargets?.some((id) => id.trim().length === 0))
    return "Name each failed target by its proposition id.";
  if (input.outcome !== "solved") return undefined;
  if (input.missType !== undefined) return "missType is only for partial or missed problems.";
  return (input.failedTargets?.length ?? 0) > 0
    ? "failedTargets is only for partial or missed problems."
    : undefined;
}

/** The reason the learner's work cannot be accepted, or undefined. Workspace work lives in its files. */
export function solutionProblem(
  input: {
    readonly text?: string | undefined;
    readonly answers?: ReadonlyArray<string> | undefined;
    readonly picks?: ReadonlyArray<number | null> | undefined;
    readonly canvasImage?: unknown;
    readonly lab?: LearningLabSubmission | undefined;
    readonly fadedAnswers?: ReadonlyArray<string> | undefined;
    readonly critiqueSteps?: ReadonlyArray<number> | undefined;
    readonly gaveUp: boolean;
  },
  problem: {
    readonly hasWorkspace: boolean;
    readonly hasCanvas: boolean;
    readonly hasLab?: boolean;
    readonly fadedBlankCount?: number;
    readonly critique?: { readonly stepCount: number; readonly allowMultiple: boolean } | null;
    readonly partCount: number;
    readonly match: { readonly optionCount: number; readonly itemCount: number } | null;
  },
): string | undefined {
  if (problem.hasCanvas)
    return input.gaveUp || input.canvasImage !== undefined
      ? undefined
      : "Draw your answer, or give up.";
  if (input.canvasImage !== undefined) return "This problem takes no drawing.";
  if (problem.hasLab) {
    if (input.gaveUp) return undefined;
    return input.lab !== undefined ? undefined : "Interact with the lab or give up.";
  }
  if ((problem.fadedBlankCount ?? 0) > 0) {
    const blanks = problem.fadedBlankCount!;
    const answers = input.fadedAnswers ?? [];
    if (answers.length > 0 && answers.length !== blanks)
      return `This problem has ${blanks} blank ${blanks === 1 ? "step" : "steps"}; send one answer for each.`;
    return !input.gaveUp && answers.every((answer) => answer.trim().length === 0)
      ? "Fill in at least one blank step, or give up."
      : undefined;
  }
  if (problem.critique !== undefined && problem.critique !== null) {
    if (input.gaveUp) return undefined;
    const picked = input.critiqueSteps ?? [];
    if (picked.length === 0) return "Pick the flawed step, or give up.";
    if (!problem.critique.allowMultiple && picked.length > 1) return "Pick one flawed step.";
    if (
      picked.some(
        (index) => !Number.isInteger(index) || index < 0 || index >= problem.critique!.stepCount,
      )
    )
      return "That step does not exist.";
    return undefined;
  }
  if (problem.match !== null) {
    if (input.gaveUp) return undefined;
    const picks = input.picks ?? [];
    if (picks.length !== problem.match.itemCount)
      return "Pick an answer for each item, or say you don't know.";
    return picks.some(
      (pick) =>
        pick !== null &&
        (!Number.isInteger(pick) || pick < 0 || pick >= problem.match!.optionCount),
    )
      ? "That option does not exist."
      : undefined;
  }
  if (problem.partCount > 0) {
    const answers = input.answers ?? [];
    if (answers.length > 0 && answers.length !== problem.partCount)
      return `This problem has ${problem.partCount} parts; send one answer for each.`;
    return !input.gaveUp && answers.every((answer) => answer.trim().length === 0)
      ? "Answer at least one part, or give up."
      : undefined;
  }
  return !problem.hasWorkspace && !input.gaveUp && (input.text ?? "").trim().length === 0
    ? "Write your work, or give up."
    : undefined;
}

/**
 * Trims a match and shuffles its options by `seed`, keeping each answer on its option, so the
 * tutor's order never hints. A match is stored in this order, the one the learner sees.
 */
export function shuffleMatch(match: MatchDraft, seed: string): MatchDraft {
  const order = shuffledOrder(match.options.length, seed);
  return {
    options: order.map((original) => match.options[original]!.trim()),
    items: match.items.map((item) => ({
      prompt: item.prompt.trim(),
      answer: order.indexOf(item.answer),
      ...(item.target === undefined ? {} : { target: item.target.trim() }),
    })),
  };
}

/**
 * The app's grade of a match. The proposition targets that wrong items name failed; an item with no
 * target names none, so a miss on a sole target lapses through the outcome, as a tutor verdict does.
 */
export function gradeMatch(
  match: MatchDraft,
  targets: ReadonlyArray<LearningProblemTarget>,
  attempt: Pick<LearningProblemAttempt, "picks" | "gaveUp">,
): {
  readonly results: ReadonlyArray<boolean>;
  readonly outcome: LearningProblemOutcome;
  readonly failedTargets: ReadonlyArray<string>;
  readonly verdict: string;
} {
  const results = match.items.map(
    (item, index) => !attempt.gaveUp && attempt.picks?.[index] === item.answer,
  );
  const right = results.filter(Boolean).length;
  const outcome: LearningProblemOutcome =
    right === results.length ? "solved" : right === 0 ? "missed" : "partial";
  const propositionOf = (target: string | undefined) =>
    target === undefined
      ? null
      : (targets.find(
          (entry) =>
            entry.propositionId === target ||
            (entry.propositionId === null && entry.name === target),
        )?.propositionId ?? null);
  // As in a tutor verdict, failed targets are named only when the problem has several.
  const failedTargets =
    outcome === "solved" ||
    new Set(targets.map((target) => target.propositionId ?? `name:${target.name}`)).size < 2
      ? []
      : [
          ...new Set(
            match.items.flatMap((item, index) => {
              const id = results[index] ? null : propositionOf(item.target);
              return id === null ? [] : [id];
            }),
          ),
        ];
  return {
    results,
    outcome,
    failedTargets,
    verdict: `${right} of ${results.length} right.`,
  };
}

export function gradeBlanks(
  steps: ReadonlyArray<LearningFadedStep>,
  attempt: LearningProblemAttempt,
) {
  const blanks = steps.filter((step) => step.kind === "blank");
  const right = blanks.filter(
    (step, index) =>
      !attempt.gaveUp &&
      step.expected !== undefined &&
      step.expected === attempt.fadedAnswers?.[index],
  ).length;
  const outcome: LearningProblemOutcome =
    right === blanks.length ? "solved" : right ? "partial" : "missed";
  return { outcome, verdict: `${right} of ${blanks.length} right.`, failedTargets: [] };
}

export const hasTapBlanks = (steps: ReadonlyArray<LearningFadedStep> | null | undefined) =>
  !!steps?.some((step) => step.kind === "blank" && step.options && step.expected);

export interface StoredProblem {
  readonly id: string;
  readonly mode: LearningProblemMode;
  readonly statement: string;
  readonly parts: ReadonlyArray<string>;
  readonly match: MatchDraft | null;
  readonly targets: ReadonlyArray<LearningProblemTarget>;
  readonly hintCount: number;
  readonly retestOf: string | null;
  readonly planNodeId: string | null;
  readonly workspace: LearningProblemWorkspace | null;
  readonly canvas: LearningProblemCanvasView | null;
  readonly lab?: LearningProblemLabView | null;
  readonly faded?: ReadonlyArray<LearningFadedStep> | null;
  readonly critique?: LearningProblemCritique | null;
}

const MESSAGE_OUTPUT_CHARS = 16_000;

const describeCheck = (command: string, run: LearningCheckRun) => {
  const ending = run.timedOut
    ? `timed out after ${LEARNING_CHECK_TIMEOUT_SECONDS} s`
    : run.exitCode === null
      ? "could not start"
      : `exited with code ${run.exitCode}`;
  const output = run.output.trimEnd();
  if (output.length === 0) return [`Check \`${command}\` ${ending}, with no output.`];
  const shown = output.length > MESSAGE_OUTPUT_CHARS ? output.slice(-MESSAGE_OUTPUT_CHARS) : output;
  const cut = run.truncated || shown.length < output.length;
  const longestTicks = Math.max(0, ...(shown.match(/`+/g) ?? []).map((ticks) => ticks.length));
  const fence = "`".repeat(Math.max(3, longestTicks + 1));
  return [
    `Check \`${command}\` ${ending}. Output${cut ? " (cut to fit)" : ""}:`,
    fence,
    shown,
    fence,
  ];
};

function afterCleanPractice(planNodeId: string | null) {
  return planNodeId === null
    ? "Clean review. After a warm-up, teach the new move now with linked practice. For review alone, close. Keep any preloaded work open."
    : "Call graph_record before speaking, then close this step with one practical cue. The app shows their score. Skip any recap or claims about their performance. Keep preloaded work open.";
}

function afterTapTask(
  outcome: LearningProblemOutcome,
  gaveUp: boolean,
  hintsUsed: number,
  planNodeId: string | null,
) {
  const next = gaveUp
    ? "Give the missing rule and offer fresh taps on this skill."
    : outcome !== "solved"
      ? "Isolate one missed distinction with one ask_question choice, then retry this skill."
      : hintsUsed > 0
        ? "They used a hint. Offer a fresh example without help."
        : afterCleanPractice(planNodeId);
  return `Do not call conclude_problem. ${next}`;
}

function describeMatch(
  problem: StoredProblem,
  match: MatchDraft,
  attempt: LearningProblemAttempt,
  hintsUsed: number,
): ReadonlyArray<string> {
  const { results, outcome } = gradeMatch(match, problem.targets, attempt);
  const right = results.filter(Boolean).length;
  const lines = [
    attempt.gaveUp
      ? "They gave up, so the app concluded it: missed."
      : `The app graded their picks and concluded it: ${outcome}, ${right} of ${results.length} right.`,
  ];
  match.items.forEach((item, index) => {
    const pick = attempt.picks?.[index] ?? null;
    const correct = `Correct: ${match.options[item.answer]}.`;
    lines.push(
      `${index + 1}. ${item.prompt}`,
      attempt.gaveUp
        ? `   ${correct}`
        : results[index]
          ? `   Picked ${match.options[pick!]}: right.`
          : pick === null
            ? `   Picked "I don't know". ${correct}`
            : `   Picked ${match.options[pick]}: wrong. ${correct}`,
    );
  });
  lines.push(
    `Hints used: ${hintsUsed} of ${problem.hintCount}`,
    afterTapTask(outcome, attempt.gaveUp, hintsUsed, problem.planNodeId),
  );
  return lines;
}

/** The message that hands the learner's work on a problem back to the tutor as their next turn. */
/**
 * What the tutor is told of a canvas drawing: the summary read from its file, or that the file was
 * too large to read, which only a give-up sends. A submit is refused until there is a summary.
 */
export type CanvasDrawingReport = { readonly summary: string } | { readonly tooLarge: true };

export function formatSolutionMessage(
  problem: StoredProblem,
  attempt: LearningProblemAttempt,
  hintsUsed: number,
  /** The check run on submit, and what was read of a canvas drawing. */
  extras: {
    readonly check?: LearningCheckRun | undefined;
    readonly drawing?: CanvasDrawingReport | undefined;
  } = {},
): string {
  const { check, drawing } = extras;
  const lines = [
    learningSolutionMessageHeader(problem.id),
    `Problem (${problem.mode}): ${problem.statement}`,
    `Targets: ${problem.targets
      .map((target) =>
        target.propositionId === null ? target.name : `${target.name} (${target.propositionId})`,
      )
      .join("; ")}`,
  ];
  if (problem.retestOf !== null) lines.push(`Retest of: ${problem.retestOf}`);
  if (problem.match !== null) {
    lines.push(...describeMatch(problem, problem.match, attempt, hintsUsed));
    return lines.join("\n");
  }
  const work = attempt.text?.trim();
  const { workspace } = problem;
  let hasAttempt = !attempt.gaveUp;
  if (problem.canvas !== null) {
    hasAttempt ||= drawing !== undefined || Boolean(work);
    const soFar = attempt.gaveUp ? " so far" : "";
    const picture =
      attempt.drawing === undefined
        ? `No picture of their drawing${soFar} was sent.`
        : `Their drawing${soFar} is attached as an image.`;
    const gaveUp = attempt.gaveUp ? "They gave up. " : "";
    if (drawing === undefined)
      lines.push(work ? "They gave up." : "They gave up without an attempt.");
    else if ("tooLarge" in drawing)
      lines.push(`${gaveUp}${picture} The drawing's file is over 1 MB, too large to summarise.`);
    else
      lines.push(
        `${gaveUp}${picture} ${
          attempt.drawing === undefined
            ? "This summary, read from the drawing itself, gives its labels and connections, not where things are or what a freehand stroke shows:"
            : "The picture shows the layout; this summary, read from the drawing itself, gives its labels and connections:"
        }`,
        drawing.summary,
      );
    if (work) lines.push(`What they wrote${soFar}: ${work}`);
  } else if (problem.lab !== undefined && problem.lab !== null) {
    hasAttempt ||= attempt.lab !== undefined || Boolean(work);
    const soFar = attempt.gaveUp ? " so far" : "";
    if (attempt.gaveUp && attempt.lab === undefined && !work) {
      lines.push("They gave up without an attempt.");
    } else {
      if (attempt.gaveUp) lines.push("They gave up.");
      if (attempt.lab !== undefined) {
        lines.push(`Lab state${soFar}: ${attempt.lab.summary}`);
        if (attempt.lab.valuesJson !== undefined)
          lines.push(`Lab values: ${attempt.lab.valuesJson}`);
        if (attempt.lab.checks !== undefined && attempt.lab.checks.length > 0) {
          lines.push(
            "Lab checks:",
            ...attempt.lab.checks.map(
              (entry) => `- [${entry.passed ? "pass" : "fail"}] ${entry.label}`,
            ),
          );
        }
        if (attempt.lab.autoSolved !== undefined)
          lines.push(`Lab self-check satisfied: ${attempt.lab.autoSolved ? "yes" : "no"}.`);
      }
      if (work) lines.push(`What they wrote${soFar}: ${work}`);
    }
  } else if (problem.faded !== undefined && problem.faded !== null) {
    const answers = attempt.fadedAnswers ?? [];
    const answered = answers.some((answer) => answer.trim().length > 0);
    hasAttempt ||= answered;
    if (attempt.gaveUp)
      lines.push(
        answered ? "They gave up. Their filled steps so far:" : "They gave up without an attempt.",
      );
    else lines.push("Their completed steps in the faded worked example:");
    let blankIndex = 0;
    problem.faded.forEach((step, index) => {
      const heading = step.label ? `Step ${index + 1} (${step.label})` : `Step ${index + 1}`;
      if (step.kind === "given") {
        lines.push(`${heading} [given]: ${step.content}`);
      } else {
        const value = answers[blankIndex++]?.trim() ?? "";
        lines.push(
          `${heading} [blank: ${step.prompt}]:`,
          `   Answer: ${(value || "(left blank)").replaceAll("\n", "\n   ")}`,
        );
      }
    });
  } else if (problem.critique !== undefined && problem.critique !== null) {
    const picked = attempt.critiqueSteps ?? [];
    hasAttempt ||= picked.length > 0 || Boolean(work);
    const formatStepNumbers = (indexes: ReadonlyArray<number>) =>
      indexes.map((index) => `step ${index + 1}`).join(", ");
    if (attempt.gaveUp) {
      lines.push(
        picked.length > 0 || work
          ? "They gave up on spotting the flaw."
          : "They gave up without an attempt.",
      );
    }
    if (picked.length > 0) {
      const matched = attempt.critiqueCorrect === true;
      lines.push(
        `Flawed step(s) they flagged: ${formatStepNumbers(picked)} (${matched ? "matched the committed flaw" : `did not match; committed flaw: ${formatStepNumbers(problem.critique.flawedSteps)}`}).`,
      );
    } else if (!attempt.gaveUp) {
      lines.push(`Committed flaw: ${formatStepNumbers(problem.critique.flawedSteps)}.`);
    }
    if (work) lines.push(`Their explanation: ${work}`);
  } else if (problem.parts.length > 0) {
    const answers = problem.parts.map((_, index) => attempt.answers?.[index]?.trim() ?? "");
    const answered = answers.some((answer) => answer.length > 0);
    hasAttempt ||= answered;
    if (attempt.gaveUp)
      lines.push(
        answered ? "They gave up. Their answers so far:" : "They gave up without an attempt.",
      );
    else lines.push("Their answer to each part:");
    if (answered)
      problem.parts.forEach((part, index) =>
        lines.push(
          `${index + 1}. ${part}`,
          `   Answer: ${(answers[index] || "(left blank)").replaceAll("\n", "\n   ")}`,
        ),
      );
  } else if (attempt.gaveUp) {
    hasAttempt = Boolean(work) || workspace !== null;
    lines.push(
      work
        ? `They gave up. Their work so far: ${work}`
        : workspace !== null
          ? "They gave up. Their code so far is in the practice folder."
          : "They gave up without an attempt.",
    );
  } else if (work || workspace === null) {
    lines.push(`Their work: ${work ?? ""}`);
  }
  if (workspace !== null) {
    lines.push(
      `Practice folder: ${workspace.folder}/ (starter files: ${workspace.files.join(", ")}). Read their files there before you judge it, and do not change them.`,
    );
    if (workspace.checkCommand !== null && check !== undefined)
      lines.push(...describeCheck(workspace.checkCommand, check));
  }
  lines.push(`Hints used: ${hintsUsed} of ${problem.hintCount}`);
  if (problem.critique || hasTapBlanks(problem.faded)) {
    const outcome = problem.critique
      ? attempt.critiqueCorrect
        ? "solved"
        : "missed"
      : gradeBlanks(problem.faded!, attempt).outcome;
    lines.push(
      `The app graded and concluded it: ${outcome}.`,
      afterTapTask(outcome, attempt.gaveUp, hintsUsed, problem.planNodeId),
    );
    return lines.join("\n");
  }
  lines.push(
    problem.parts.length > 0
      ? "Judge each part, then call conclude_problem with one brief verdict."
      : drawing !== undefined && (!("tooLarge" in drawing) || attempt.drawing !== undefined)
        ? "Judge its structure and labels against your model solution, not its neatness, then call conclude_problem."
        : "Judge it against your model solution, then call conclude_problem.",
  );
  // Without it, a miss on several targets moves none of their reviews.
  if (
    hasAttempt &&
    problem.targets.length > 1 &&
    problem.targets.some((target) => target.propositionId !== null)
  )
    lines.push(
      "If any target was wrong or missing, pass failedTargets with those proposition ids (omit targets they got right).",
    );
  return lines.join("\n");
}

export interface MapTopicDraft {
  /** A topic's id from the map keeps it, with its lessons and status; any other id is ignored. */
  readonly id?: string | undefined;
  readonly title: string;
  readonly summary?: string | undefined;
  /** This session's evidence shows the learner already holds it. */
  readonly held?: boolean | undefined;
}

const sameTitle = (title: string) => title.trim().toLowerCase().replace(/\s+/g, " ");

/**
 * The map set_map asks for, in its order. A topic kept by id, or by its title when the draft
 * names no id the map has, keeps its status. A placement claim can skip a topic, never verify it.
 */
export function draftMapTopics(
  current: ReadonlyArray<LearningOutlineTopic>,
  drafts: ReadonlyArray<MapTopicDraft>,
  newTopicId: () => string,
): { readonly topics: ReadonlyArray<LearningOutlineTopic> } | { readonly problem: string } {
  if (drafts.length === 0) return { problem: "A map needs at least one topic." };
  if (drafts.length > LEARNING_MAX_OUTLINE_TOPICS)
    return { problem: `A map holds at most ${LEARNING_MAX_OUTLINE_TOPICS} topics.` };
  const byId = new Map(current.map((topic) => [topic.id, topic]));
  const named = new Set(drafts.flatMap((draft) => draft.id?.trim() ?? []));
  const kept = new Set<string>();
  const topics: Array<LearningOutlineTopic> = [];
  for (const draft of drafts) {
    const id = draft.id?.trim();
    const existing =
      (id === undefined ? undefined : byId.get(id)) ??
      current.find(
        (topic) =>
          !named.has(topic.id) &&
          !kept.has(topic.id) &&
          sameTitle(topic.title) === sameTitle(draft.title),
      );
    if (existing !== undefined && kept.has(existing.id))
      return { problem: `Topic id "${existing.id}" appears twice. Give each topic once.` };
    const title = draft.title.trim();
    if (title.length === 0) return { problem: "Every topic needs a title." };
    // A kept topic keeps its summary, which may be the learner's, unless the draft gives one.
    const summary = draft.summary?.trim() || existing?.summary;
    const status =
      draft.held === true && (existing === undefined || existing.status === "todo")
        ? "known"
        : (existing?.status ?? "todo");
    if (existing !== undefined) kept.add(existing.id);
    topics.push({
      id: existing?.id ?? newTopicId(),
      title,
      ...(summary ? { summary } : {}),
      status,
    });
  }
  return { topics };
}

/**
 * One independent application can demonstrate a whole topic once its other steps are answered.
 */
export function lessonPlanChecked(
  plan: LearningPlan | null,
  mastery: ReadonlyMap<string, LearningPlanNodeMastery>,
): boolean {
  if (plan === null || plan.nodes.length === 0) return false;
  const states = plan.nodes.map((node) => mastery.get(node.id) ?? "ahead");
  return (
    states.every((state) => state === "verified" || state === "answered") &&
    states.includes("verified")
  );
}

/**
 * Applies outline changes in order. An op whose topic is gone is skipped with a reason, so a
 * proposal accepted after the learner edited the outline still applies what it can.
 */
export function applyOutlineOps(
  topics: ReadonlyArray<LearningOutlineTopic>,
  ops: ReadonlyArray<LearningOutlineOp>,
  newTopicId: () => string,
): {
  readonly topics: ReadonlyArray<LearningOutlineTopic>;
  readonly skipped: ReadonlyArray<string>;
} {
  const next = [...topics];
  const skipped: Array<string> = [];
  // Adds placed after the same topic go in the order given, each after the last one added there.
  const lastAddedAfter = new Map<string | null, string>();
  const indexOf = (id: string) => next.findIndex((topic) => topic.id === id);
  const insertAt = (after: string | null | undefined) =>
    after === undefined ? next.length : after === null ? 0 : indexOf(after) + 1;
  for (const op of ops) {
    if (op.type === "add") {
      if (next.length >= LEARNING_MAX_OUTLINE_TOPICS) {
        skipped.push(
          `add "${op.title}": an outline holds at most ${LEARNING_MAX_OUTLINE_TOPICS} topics.`,
        );
        continue;
      }
      if (typeof op.after === "string" && indexOf(op.after) === -1) {
        skipped.push(`add "${op.title}": no topic "${op.after}" to place it after.`);
        continue;
      }
      const id = newTopicId();
      const anchor =
        op.after === undefined ? undefined : (lastAddedAfter.get(op.after) ?? op.after);
      next.splice(insertAt(anchor), 0, {
        id,
        title: op.title.trim(),
        ...(op.summary?.trim() ? { summary: op.summary.trim() } : {}),
        status: "todo",
      });
      if (op.after !== undefined) lastAddedAfter.set(op.after, id);
      continue;
    }
    const index = indexOf(op.topicId);
    if (index === -1) {
      skipped.push(`${op.type} "${op.topicId}": no topic with that id.`);
      continue;
    }
    const topic = next[index]!;
    switch (op.type) {
      case "rename": {
        const summary = op.summary === undefined ? topic.summary : op.summary.trim();
        const { summary: _previous, ...rest } = topic;
        next[index] = { ...rest, title: op.title.trim(), ...(summary ? { summary } : {}) };
        break;
      }
      case "setStatus":
        next[index] = { ...topic, status: op.status };
        break;
      case "remove":
        next.splice(index, 1);
        break;
      case "move": {
        if (op.after === op.topicId || (op.after !== null && indexOf(op.after) === -1)) {
          skipped.push(`move "${op.topicId}": no other topic "${op.after}" to place it after.`);
          break;
        }
        next.splice(index, 1);
        next.splice(insertAt(op.after), 0, topic);
        break;
      }
    }
  }
  return { topics: next, skipped };
}

/** The most the lesson state may take in the tutor's context, in UTF-8 bytes. */
export const LESSON_STATE_MAX_BYTES = 4_096;
const LESSON_STATE_MAX_MISCONCEPTIONS = 5;

/** One session's own record, as the tutor is handed it after its context was compacted. */
export interface LessonStateInput {
  readonly mode: LearningSessionMode;
  readonly phase: LearningPhase;
  readonly plan: Pick<LearningPlan, "nodes" | "since"> | null;
  readonly currentNodeId: string | null;
  readonly questions: ReadonlyArray<LearningQuestionView>;
  readonly problems: ReadonlyArray<LearningProblemView>;
  readonly sequences?: ReadonlyArray<LearningSequenceView>;
  readonly assessment: LearningAssessment | null;
  /** Ideas the session recorded, oldest first. */
  readonly ideas: ReadonlyArray<{ readonly name: string }>;
}

const MASTERY_WORDS: Record<LearningPlanNodeMastery, string> = {
  ahead: "not started",
  started: "predicted, not checked yet",
  answered: "answered, needs clean practice",
  verified: "verified by clean practice",
  shaky: "shaky, needs repair",
};

const nodeLabel = (planNodeId: string | null) => (planNodeId === null ? "" : ` on ${planNodeId}`);

/**
 * Where this session stands, from its own record only: no notebook briefing, no committed answer,
 * model solution or unasked hint. Undefined for a lesson with nothing recorded. Deterministic, and
 * within `LESSON_STATE_MAX_BYTES`: the oldest ideas go first, then the oldest misconceptions, then
 * plan nodes after the current one, each with a count of what was left out.
 */
export function formatLessonState(input: LessonStateInput): string | undefined {
  const empty =
    input.questions.length === 0 &&
    input.problems.length === 0 &&
    !input.sequences?.length &&
    input.assessment === null &&
    input.plan === null &&
    input.ideas.length === 0;
  if (input.mode === "lesson" && empty) return undefined;

  const header = [
    "[Lesson state]",
    "The conversation before this point was compacted. This is where this session stands, from the app's record.",
  ];
  const refused = sessionModeRefusedTools(input.mode);
  header.push(
    refused.length === 0
      ? `Mode: ${input.mode}.`
      : `Mode: ${input.mode}. This mode refuses ${refused.join(", ")}.`,
  );

  const mastery = planNodeMastery(
    input.questions,
    input.problems,
    input.plan?.since,
    input.sequences,
  );
  const nodes = input.plan?.nodes ?? [];
  const nodeLine = (node: LearningPlanNode) =>
    `- ${node.id} "${clip(node.title, 120)}": ${MASTERY_WORDS[mastery.get(node.id) ?? "ahead"]}${node.id === input.currentNodeId ? " (current)" : ""}`;

  const card: Array<string> = [];
  const openQuestion = input.questions.findLast((question) => question.status === "open");
  const openProblem = input.problems.findLast((problem) => problem.status === "open");
  const sequence = input.sequences?.findLast((entry) => entry.status === "open");
  const open = sequence
    ? `Open card: sequence ${sequence.id}${nodeLabel(sequence.planNodeId)}: "${clip(sequence.title, 120)}"`
    : openQuestion !== undefined &&
        (openProblem === undefined || openQuestion.createdAt >= openProblem.createdAt)
      ? `Open card: ${openQuestion.purpose} question ${openQuestion.id}${nodeLabel(openQuestion.planNodeId)}, on the learner's screen now: "${clip(openQuestion.prompt, 300)}"`
      : openProblem !== undefined
        ? `Open card: problem ${openProblem.id}${nodeLabel(openProblem.planNodeId)}, on the learner's screen now: "${clip(openProblem.statement, 300)}"`
        : undefined;
  if (
    input.mode === "lesson" &&
    !input.plan &&
    !open &&
    !input.problems.some((problem) => problem.status === "submitted")
  )
    header.push("Teach the rule and start linked practice. No placement needed.");
  if (open !== undefined)
    card.push(
      open,
      "While it is open, pose no new exercise unless the learner asks to move on, and do not remind them of it. If it is wrong, pose a fixed one and say only what is right, never a word about the card or your slip.",
    );
  for (const problem of input.problems)
    if (problem.status === "submitted")
      card.push(
        `Problem ${problem.id}${nodeLabel(problem.planNodeId)} was handed in and waits for your verdict with conclude_problem.`,
      );

  const since = input.plan?.since ?? "";
  const application = latestPractice(
    input.problems.findLast(
      (problem) =>
        problem.planNodeId && problem.conclusion && problem.conclusion.concludedAt >= since,
    ),
    input.sequences?.findLast(
      (run) => run.planNodeId && run.completedAt && run.completedAt >= since,
    ),
  );
  if (application !== undefined) card.push(applicationLine(application));

  const recorded = recordedMisconceptions({
    problems: input.problems.flatMap((problem) =>
      problem.conclusion === null
        ? []
        : [{ threadId: "", targets: problem.targets, conclusion: problem.conclusion }],
    ),
    assessments:
      input.assessment === null
        ? []
        : [
            {
              threadId: "",
              topicId: null,
              updatedAt: input.assessment.updatedAt,
              strands: input.assessment.strands,
            },
          ],
  }).toSorted((a, b) => a.at.localeCompare(b.at));
  // Each idea where it was last missed, so one missed again counts as recent.
  const misconceptions = recorded
    .filter((entry, index) => !recorded.slice(index + 1).some((later) => later.key === entry.key))
    .slice(-LESSON_STATE_MAX_MISCONCEPTIONS)
    .map((entry) => `- ${clip(entry.label, 80)}: ${clip(entry.text, 200)}`);
  const ideas = input.ideas.map((idea) => clip(idea.name, 100));

  const currentIndex = nodes.findIndex((node) => node.id === input.currentNodeId);
  const render = (dropped: { ideas: number; misconceptions: number; nodes: number }) => {
    const lines = [...header];
    if (nodes.length > 0) {
      // Nodes after the current one go first, from the end; the current node always stays.
      const keep = new Set(nodes.map((_, index) => index));
      for (let index = nodes.length - 1, left = dropped.nodes; index >= 0 && left > 0; index--)
        if (index !== currentIndex) {
          keep.delete(index);
          left--;
        }
      lines.push("Plan:", ...nodes.filter((_, index) => keep.has(index)).map(nodeLine));
      if (dropped.nodes > 0) lines.push(`- and ${dropped.nodes} more nodes`);
    }
    lines.push(...card);
    const shownMisconceptions = misconceptions.slice(dropped.misconceptions);
    if (shownMisconceptions.length > 0)
      lines.push(
        dropped.misconceptions === 0
          ? "Recent misconceptions:"
          : `Recent misconceptions (${dropped.misconceptions} earlier not shown):`,
        ...shownMisconceptions,
      );
    const shownIdeas = ideas.slice(dropped.ideas);
    if (shownIdeas.length > 0)
      lines.push(
        `${dropped.ideas === 0 ? "Ideas recorded in this session" : `Ideas recorded in this session (${dropped.ideas} earlier not shown)`}: ${shownIdeas.join("; ")}.`,
      );
    return lines.join("\n");
  };

  const dropped = { ideas: 0, misconceptions: 0, nodes: 0 };
  let text = render(dropped);
  while (Buffer.byteLength(text, "utf8") > LESSON_STATE_MAX_BYTES) {
    if (dropped.ideas < ideas.length) dropped.ideas++;
    else if (dropped.misconceptions < misconceptions.length) dropped.misconceptions++;
    else if (dropped.nodes < nodes.length - (currentIndex === -1 ? 0 : 1)) dropped.nodes++;
    else break;
    text = render(dropped);
  }
  return capBytes(text, LESSON_STATE_MAX_BYTES);
}

export interface SequenceDraft {
  readonly title: string;
  /** When true and an exercise is already open, stages this sequence behind it for 0ms promotion. */
  readonly preload?: boolean | undefined;
  readonly planNodeId?: string | undefined;
  readonly targets: ReadonlyArray<string>;
  readonly beats: ReadonlyArray<LearningSequenceBeat>;
}

const isPlanNode = Schema.is(LearningPlanNode);

/** The reason a compiled 0ms sequence cannot be shown, or undefined when valid. */
export function sequenceDraftProblem(
  draft: SequenceDraft,
  planNodeIds: ReadonlySet<string> | null,
  mode: LearningSessionMode,
): string | undefined {
  if (draft.title.trim().length === 0) return "Give the sequence a short title.";
  if (optionProblem([draft.title]))
    return "Give the sequence a title of at most 12 words on one line.";
  if (draft.targets.length === 0 || draft.targets.some((target) => target.trim().length === 0))
    return "Name at least one target: a proposition id from graph_search, or a short name.";
  const minimum =
    draft.planNodeId === undefined ? LEARNING_MIN_SEQUENCE_BEATS : LEARNING_MIN_PRACTICE_BEATS;
  if (draft.beats.length < minimum || draft.beats.length > LEARNING_MAX_PRACTICE_BEATS)
    return `A sequence needs ${minimum} to ${LEARNING_MAX_PRACTICE_BEATS} beats.`;
  for (let index = 0; index < draft.beats.length; index++) {
    const beat = draft.beats[index]!;
    const label = `Beat ${index + 1}`;
    if (beat.prompt.trim().length === 0) return `${label} has an empty prompt.`;
    if (beat.explanation.trim().length === 0) return `${label} needs an explanation.`;
    const length =
      promptProblem(beat.prompt, `${label}'s prompt`) ??
      revealProblem(beat.explanation, `${label}'s explanation`) ??
      ("options" in beat ? shuffledExplanationProblem(beat.explanation) : undefined) ??
      optionProblem(
        beat.kind === "order" ? beat.items : beat.kind === "spot_flaw" ? beat.steps : beat.options,
      );
    if (length) return length;
    if (
      beat.target !== undefined &&
      !draft.targets.some((target) => target.trim() === beat.target!.trim())
    )
      return `${label} target "${beat.target}" is not one of the sequence's targets.`;
    switch (beat.kind) {
      case "cloze":
      case "choice":
        if (
          beat.kind === "cloze" &&
          (beat.prompt.split("___").length !== 2 || beat.prompt.includes("____"))
        )
          return `${label} (cloze) needs exactly one ___ blank.`;
        if (beat.options.length < 2 || beat.options.length > LEARNING_MAX_OPTIONS)
          return `${label} (choice) needs 2 to ${LEARNING_MAX_OPTIONS} options.`;
        if (beat.options.some((opt) => opt.trim().length === 0))
          return `${label} (choice) has an empty option.`;
        if (new Set(beat.options.map((opt) => opt.trim())).size !== beat.options.length)
          return `${label} (choice) has duplicate options.`;
        if (
          !Number.isInteger(beat.correct) ||
          beat.correct < 0 ||
          beat.correct >= beat.options.length
        )
          return `${label} (choice) correct must be a 0-based index into options.`;
        {
          // Each earlier beat's explanation shows before this beat is answered.
          const tell = optionsTell(
            beat.options,
            [beat.correct],
            [
              { text: beat.prompt, where: `${label}'s prompt` },
              ...draft.beats.slice(0, index).map((earlier, at) => ({
                text: earlier.explanation,
                where: `Beat ${at + 1}'s explanation, shown before ${label} is answered,`,
              })),
            ],
            "Order the beats from the background up, or keep each explanation to its own beat",
          );
          if (tell !== undefined) return `${label}: ${tell}`;
        }
        break;
      case "order":
        if (beat.items.length < 3 || beat.items.length > LEARNING_MAX_ORDER_ITEMS)
          return `${label} (order) needs 3 to ${LEARNING_MAX_ORDER_ITEMS} items.`;
        if (beat.items.some((item) => item.trim().length === 0))
          return `${label} (order) has an empty item.`;
        if (new Set(beat.items.map((item) => item.trim())).size !== beat.items.length)
          return `${label} (order) has duplicate items.`;
        break;
      case "spot_flaw":
        if (beat.steps.length < 2 || beat.steps.length > LEARNING_MAX_SPOT_FLAW_STEPS)
          return `${label} (spot_flaw) needs 2 to ${LEARNING_MAX_SPOT_FLAW_STEPS} steps.`;
        if (beat.steps.some((step) => step.trim().length === 0))
          return `${label} (spot_flaw) has an empty step.`;
        if (
          !Number.isInteger(beat.flawedStep) ||
          beat.flawedStep < 0 ||
          beat.flawedStep >= beat.steps.length
        )
          return `${label} (spot_flaw) flawedStep must be a 0-based index into steps.`;
        break;
    }
  }
  if (draft.planNodeId !== undefined && !planNodeIds && mode === "lesson") {
    if (draft.preload) return "Open the first linked sequence before preloading more practice.";
    return isPlanNode({ id: draft.planNodeId, title: draft.title.trim() })
      ? undefined
      : "Use a short title and a non-empty step id of at most 80 characters.";
  }
  return planNodeIdProblem(draft.planNodeId, planNodeIds, mode);
}

/** Compiles and deterministically shuffles sequence beats for 0ms client execution. */
export function compileSequenceBeats(
  beats: ReadonlyArray<LearningSequenceBeat>,
  seed: string,
): ReadonlyArray<LearningSequenceBeatView> {
  return beats.map((beat, index) => {
    const beatSeed = `${seed}:${index}`;
    const target = beat.target === undefined ? {} : { target: beat.target.trim() };
    switch (beat.kind) {
      case "cloze":
      case "choice": {
        const shuffled = shuffleOptions(
          beat.options.map((opt) => opt.trim()),
          [beat.correct],
          beatSeed,
        );
        return {
          kind: beat.kind,
          prompt: beat.prompt.trim(),
          options: [...shuffled.options],
          correct: shuffled.correctOptions[0]!,
          explanation: beat.explanation.trim(),
          ...target,
        };
      }
      case "order": {
        const clean = beat.items.map((item) => item.trim());
        const order = [...shuffledOrder(clean.length, beatSeed)];
        // Avoid handing the learner an already-solved order.
        if (order.every((orig, pos) => orig === pos) && order.length >= 2) {
          [order[0], order[1]] = [order[1]!, order[0]!];
        }
        const items = order.map((orig) => clean[orig]!);
        const correctOrder = clean.map((_, orig) => order.indexOf(orig));
        return {
          kind: "order" as const,
          prompt: beat.prompt.trim(),
          items,
          correctOrder,
          explanation: beat.explanation.trim(),
          ...target,
        };
      }
      case "spot_flaw":
        return {
          kind: "spot_flaw" as const,
          prompt: beat.prompt.trim(),
          steps: beat.steps.map((step) => step.trim()),
          flawedStep: beat.flawedStep,
          explanation: beat.explanation.trim(),
          ...target,
        };
    }
  });
}

export function sequenceSubmissionProblem(
  results: ReadonlyArray<LearningSequenceBeatResult>,
  beats: ReadonlyArray<LearningSequenceBeatView>,
  pausedAtBeat: number | null | undefined,
): string | undefined {
  const beatCount = beats.length;
  if (
    pausedAtBeat !== undefined &&
    pausedAtBeat !== null &&
    (!Number.isInteger(pausedAtBeat) || pausedAtBeat < 0 || pausedAtBeat >= beatCount)
  )
    return "pausedAtBeat must be a 0-based beat index.";
  const seen = new Set<number>();
  for (const entry of results) {
    if (!Number.isInteger(entry.beatIndex) || entry.beatIndex < 0 || entry.beatIndex >= beatCount)
      return `Beat index ${entry.beatIndex} is out of range.`;
    if (seen.has(entry.beatIndex)) return `Beat ${entry.beatIndex} was reported twice.`;
    const beat = beats[entry.beatIndex]!;
    const label = `Beat ${entry.beatIndex + 1}`;
    if (entry.skipped ? entry.passed || entry.attempts !== 0 : entry.attempts < 1)
      return `${label} has an inconsistent attempt count or skip.`;
    if (entry.passed && beat.kind !== "predict" && beat.kind !== "faded_blank") {
      const expected =
        beat.kind === "order"
          ? beat.correctOrder.map((index) => beat.items[index]).join(" -> ")
          : beat.kind === "spot_flaw"
            ? `Step ${beat.flawedStep + 1}`
            : beat.options[beat.correct];
      if (!entry.response || entry.response !== expected)
        return `${label}'s answer does not match its result.`;
    }
    seen.add(entry.beatIndex);
  }
  if (pausedAtBeat == null && results.length !== beatCount)
    return "Complete every beat or pause at the current beat.";
  return undefined;
}

const PACE_WINDOW = 10;

/**
 * How the learner's recent beats went on the first try, oldest first, with what the pace rules
 * ask of the tutor; undefined until there are a few to go on. Skipped beats do not count.
 */
export function sequencePaceLine(
  results: ReadonlyArray<LearningSequenceBeatResult>,
): string | undefined {
  const tried = results.filter((result) => result.skipped !== true);
  if (tried.length < 3) return undefined;
  const clean = (result: LearningSequenceBeatResult) => result.passed && result.attempts === 1;
  const recent = tried.slice(-PACE_WINDOW);
  const right = recent.filter(clean).length;
  const lastClean = clean(tried.at(-1)!);
  let streak = 0;
  for (let index = tried.length - 1; index >= 0 && clean(tried[index]!) === lastClean; index--)
    streak++;
  const rate = `Pace: ${right} of the last ${recent.length} beats right on the first try (aim for 80 to 90%).`;
  if (!lastClean && streak >= 2)
    return `${rate} ${streak} missed in a row: repair one contrast, then take smaller steps.`;
  if (lastClean && streak >= 3) return `${rate} ${streak} clean in a row: take a bigger step.`;
  return right / recent.length < 0.8 ? `${rate} Below the aim: take smaller steps.` : rate;
}

export const promotedTutorNote = (promoted: { readonly id: string } | undefined) =>
  promoted === undefined
    ? undefined
    : `[Preloaded exercise ${promoted.id} is already open for the learner. Keep it open unless immediate repair is needed; you may stage the next step ahead with preload: true.]`;

/** Diagnostic trace handed back to the tutor after a 0ms sequence finishes or pauses. */
export function formatSequenceMessage(input: {
  readonly planNodeId: string | null;
  readonly id: string;
  readonly title: string;
  readonly targets: ReadonlyArray<LearningProblemTarget>;
  readonly beats: ReadonlyArray<LearningSequenceBeatView>;
  readonly results: ReadonlyArray<LearningSequenceBeatResult>;
  readonly pausedAtBeat: number | null;
  readonly note?: string | undefined;
  /** sequencePaceLine over this session's beats, this sequence's included. */
  readonly pace?: string | undefined;
}): string {
  const passed = input.results.filter((r) => r.passed).length;
  const lines = [
    learningSequenceMessageHeader(input.id),
    `Sequence "${input.title}": ${
      input.pausedAtBeat !== null
        ? `paused at beat ${input.pausedAtBeat + 1} of ${input.beats.length} (${passed}/${input.results.length} passed so far).`
        : `completed (${passed}/${input.beats.length} passed).`
    }`,
    `Targets: ${input.targets
      .map((target) =>
        target.propositionId === null ? target.name : `${target.name} (${target.propositionId})`,
      )
      .join("; ")}`,
  ];
  for (const entry of input.results) {
    const beat = input.beats[entry.beatIndex];
    if (beat === undefined) continue;
    const secs = (entry.durationMs / 1000).toFixed(1);
    const status = entry.skipped ? "skipped" : entry.passed ? "passed" : "missed";
    const detail = entry.response?.trim() ? ` | response: ${entry.response.trim()}` : "";
    lines.push(
      `${entry.beatIndex + 1}. [${beat.kind}] ${status} (${entry.attempts} ${entry.attempts === 1 ? "try" : "tries"}, ${secs}s): ${beat.prompt}${detail}`,
    );
  }
  if (input.note?.trim()) lines.push(`Learner asked while pausing: ${input.note.trim()}`);
  if (input.pace !== undefined) lines.push(input.pace);
  lines.push(
    input.pausedAtBeat !== null
      ? "They paused. Answer their question or clarify one missed distinction, then offer fresh taps on this skill."
      : cleanSequenceResults(input.results, input.beats.length)
        ? afterCleanPractice(input.planNodeId)
        : input.results.some((result) => !result.passed && !result.skipped)
          ? "On the first miss, isolate the difference with one ask_question choice. Retry the exact same skill with new examples. If this was the retry, leave one cue and stop."
          : "They skipped or needed help. State the rule. Retry the exact same skill with new examples, no new concepts. If this was the retry, leave one cue and stop.",
  );
  return lines.join("\n");
}

/** The text cut to `max` UTF-8 bytes on a character boundary, ending in an ellipsis when cut. */
const capBytes = (text: string, max: number) => {
  if (Buffer.byteLength(text, "utf8") <= max) return text;
  let bytes = Buffer.byteLength("…", "utf8");
  let kept = "";
  for (const char of text) {
    bytes += Buffer.byteLength(char, "utf8");
    if (bytes > max) break;
    kept += char;
  }
  return `${kept}…`;
};
