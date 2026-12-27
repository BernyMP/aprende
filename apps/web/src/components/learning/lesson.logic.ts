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

/** A solved application belongs to the task actually submitted, never to the next map entry.
 * An open card, an ungraded submission or a later miss takes priority over a previous success.
 */
export function latestApplication(state: LearningThreadState | null): LearningProblemView | null {
  if (!state || openLessonCard(state)) return null;
  const problem = state.problems.findLast((item) => item.status !== "skipped");
  if (!problem || !isIndependentApplication(problem) || !problem.conclusion) return null;
  const concluded = problem.conclusion.concludedAt;
  if (
    state.questions.some((q) => q.answer && q.answer.answeredAt > concluded) ||
    state.sequences?.some((s) => s.completedAt && s.completedAt > concluded) ||
    (state.plan?.since && state.plan.since > concluded)
  )
    return null;
  return problem;
}

/** A demonstrated action may be narrower than the topic. Older sessions can be linked ahead. */
export function applicationTitle(state: LearningThreadState, problem: LearningProblemView) {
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
  return [title, problem.statement, work && `My answer\n${work}`, problem.conclusion?.verdict, cue]
    .filter(Boolean)
    .join("\n\n");
}
