import {
  isIndependentApplication,
  type LearningProblemView,
  type LearningThreadIdea,
  type LearningThreadState,
} from "@aprende/contracts";

export type WaitingCard = "question" | "problem";

type LessonCards = Pick<LearningThreadState, "questions" | "problems" | "sequences">;

/** The server keeps one card open at a time. */
export function openLessonCard(state: LessonCards | null) {
  if (state === null) return null;
  const question = state.questions.findLast((card) => card.status === "open");
  if (question) return { tool: "ask_question", card: question } as const;
  const problem = state.problems.findLast((card) => card.status === "open");
  if (problem) return { tool: "pose_problem", card: problem } as const;
  const sequence = state.sequences?.findLast((card) => card.status === "open");
  return sequence ? ({ tool: "run_sequence", card: sequence } as const) : null;
}

export function waitingCard(state: LessonCards | null): WaitingCard | null {
  const open = openLessonCard(state);
  return open === null ? null : open.tool === "pose_problem" ? "problem" : "question";
}

// The tutor prompt's names for a sequence's part in a session, which it sometimes titles one by.
const ROLE = "(?:opening|warm-?up)(?:\\s+(?:hook|check|questions?))?";
const ROLE_TAIL = new RegExp(`[\\s:,\\u2013\\u2014-]+${ROLE}$`, "i");
const ROLE_HEAD = new RegExp(`^${ROLE}\\s*[:\\u2013\\u2014-]\\s*`, "i");

/**
 * A tutor-written card title as the learner reads it: "Window functions opening" is "Window
 * functions". Only a label at either end goes, so "Opening a bank account" keeps its words.
 */
export function cardTitle(title: string): string {
  const shown = title.replace(ROLE_TAIL, "").replace(ROLE_HEAD, "").trim();
  return shown === "" ? title : shown;
}

export const shortDate = (iso: string) =>
  new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric" });

/** A retry can arrive while the learner is away. Its parent still has feedback to
 * read. Never bring that feedback forward to an unrelated exercise or a later answer. */
export function latestLessonResult(state: LearningThreadState | null) {
  if (!state) return null;
  const open = openLessonCard(state);
  const problem = state.problems.findLast(
    (item) => item.status !== "skipped" && item.status !== "open" && item.status !== "queued",
  );
  if (problem?.status !== "concluded" || !problem.attempt || !problem.conclusion) return null;
  if (open && (open.tool !== "pose_problem" || open.card.retestOf !== problem.id)) return null;
  const concluded = problem.conclusion.concludedAt;
  if (
    state.questions.some((q) => q.answer && q.answer.answeredAt > concluded) ||
    state.sequences?.some((s) => s.completedAt && s.completedAt > concluded) ||
    (state.plan?.since && state.plan.since > concluded)
  )
    return null;
  return {
    problem,
    retry: open !== null,
    application: !open && isIndependentApplication(problem) ? problem : null,
  };
}

/** Only a finished, unaided application can be offered as a saved solution. */
export function latestApplication(state: LearningThreadState | null): LearningProblemView | null {
  return latestLessonResult(state)?.application ?? null;
}

/** A demonstrated action may be narrower than the topic. Older sessions can be linked ahead. */
export function applicationTitle(state: LearningThreadState, problem: LearningProblemView) {
  // A retry deliberately changes the situation. Its original plan may still describe the
  // first task (packing a bag), while the new one uses the same idea to compare coupons.
  const sharedSkill = problem.targets[0]?.name?.trim();
  if (problem.retestOf && sharedSkill) return sharedSkill;
  const step = state.plan?.nodes.find((node) => node.id === problem.planNodeId);
  return (
    step?.title ??
    problem.targets[0]?.name ??
    state.fieldGuide?.title ??
    (state.topic?.status === "learned" ? state.topic.title : null)
  );
}

export function nextReview(ideas: ReadonlyArray<LearningThreadIdea>) {
  return (
    ideas.toSorted(
      (left, right) =>
        Number(right.due) - Number(left.due) || Date.parse(left.dueAt) - Date.parse(right.dueAt),
    )[0] ?? null
  );
}

const OPERATORS: Record<string, string> = {
  div: "÷",
  times: "×",
  cdot: "·",
  le: "≤",
  leq: "≤",
  ge: "≥",
  geq: "≥",
  neq: "≠",
  "%": "%",
  $: "$",
};

/** Arithmetic in tutor feedback stays readable even with typesetting off. Only convert a
 * complete numeric expression, never a pair of currency signs, a code span or richer TeX. */
export function readableArithmetic(text: string) {
  return text.replace(
    /\x60[^\x60]*\x60|(?<![\\$])\$((?:[\d\t .,()+\-*/=<>%]|\\(?:div|times|cdot|leq?|geq?|neq|%|\$))+)\$(?![$\d])/g,
    (original: string, expression?: string) => {
      if (!expression || !/\d/.test(expression)) return original;
      // "$5 - $10" is a price range. A complete equation can be plain numbers.
      if (!/\\/.test(expression) && !/\d\s*[-+*/=<>]\s*[\d(]/.test(expression)) return original;
      const simple = expression.replace(
        /\\([a-z]+|%|\$)/g,
        (op: string, key: string) => OPERATORS[key] ?? op,
      );
      return /^[\d\s.,()+\-*/=<>×÷·≤≥≠%$]+$/.test(simple) ? simple : original;
    },
  );
}

/** Preview the decision, without leaking markdown table separators or a long worked frame. */
export function lessonPreview(text: string) {
  const lines = text.split("\n").filter((line) => !/^\s*\|.*\|\s*$/.test(line));
  const clean = lines.join("\n").trim();
  const question = clean.split(/\n\s*\n/).at(-1);
  const excerpt =
    question &&
    /[?？]/.test(question) &&
    (clean.length > 180 || lines.length !== text.split("\n").length)
      ? question
      : clean;
  return readableArithmetic(excerpt)
    .replace(/\*\*([^*\n]+)\*\*/g, "$1")
    .replace(/[\x60]([^\x60\n]+)[\x60]/g, "$1")
    .replace(/\s+/g, " ")
    .trim();
}

/** Plain text for the learner's own notes. Keep the model solution separate from their work. */
export function takeawayText(input: {
  readonly title: string;
  readonly application: LearningProblemView;
  readonly cue: string | null;
}) {
  const { application: problem, title, cue } = input;
  const work =
    problem.attempt?.text?.trim() ||
    problem.attempt?.answers
      ?.map((answer, i) => [problem.parts[i], answer].filter(Boolean).join("\n"))
      .join("\n");
  return [
    title,
    readableArithmetic(problem.statement),
    work && `My answer\n${work}`,
    problem.conclusion && readableArithmetic(problem.conclusion.verdict),
    cue && readableArithmetic(cue),
  ]
    .filter(Boolean)
    .join("\n\n");
}
