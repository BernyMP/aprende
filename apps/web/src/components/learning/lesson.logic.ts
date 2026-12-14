import type { LearningThreadIdea, LearningThreadState } from "@aprende/contracts";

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

/** The Lesson panel has something to show once the tutor measured or planned. */
export const lessonPanelAvailable = (
  state: Pick<LearningThreadState, "plan" | "assessment"> | null,
): boolean => state !== null && (state.plan !== null || state.assessment !== null);

export const shortDate = (iso: string) =>
  new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric" });

/** The Knowledge page's wording for when an idea comes back. */
export const ideaReviewText = (idea: Pick<LearningThreadIdea, "due" | "dueAt">) =>
  idea.due ? "Due for review" : `Next review ${shortDate(idea.dueAt)}`;

export interface WrapUpFacts {
  readonly topicTitle: string;
  readonly ideas: ReadonlyArray<LearningThreadIdea>;
  /** Choice checks; "I don't know" is missed. */
  readonly checks: { readonly correct: number; readonly missed: number };
  /** Recall checks, which the app does not grade: answered in the learner's words, or "I don't know". */
  readonly recalled: { readonly answered: number; readonly dontKnow: number };
  readonly problems: { readonly solved: number; readonly partial: number; readonly missed: number };
  /** Whichever of this lesson's ideas comes back first. */
  readonly nextReview: Pick<LearningThreadIdea, "due" | "dueAt"> | null;
}

/**
 * What a learned topic's lesson recorded, from its state alone. Null while the topic is not
 * learned, while a card waits, or when the lesson recorded nothing.
 */
export function wrapUpFacts(state: LearningThreadState | null): WrapUpFacts | null {
  if (state === null || state.topic === null || state.topic.status !== "learned") return null;
  if (waitingCard(state) !== null) return null;
  const answeredChecks = state.questions.filter(
    (question) =>
      question.purpose === "check" && question.status === "answered" && question.answer !== null,
  );
  const choice = answeredChecks.filter((question) => question.format === "choice");
  const correct = choice.filter((question) => question.answer!.correct === true).length;
  const recall = answeredChecks.filter((question) => question.format === "recall");
  const recallDontKnow = recall.filter((question) => question.answer!.dontKnow).length;
  const outcomes = state.problems.flatMap((problem) =>
    problem.status === "concluded" && problem.conclusion !== null
      ? [problem.conclusion.outcome]
      : [],
  );
  const count = (outcome: string) => outcomes.filter((entry) => entry === outcome).length;
  const facts: WrapUpFacts = {
    topicTitle: state.topic.title,
    ideas: state.ideas,
    checks: { correct, missed: choice.length - correct },
    recalled: { answered: recall.length - recallDontKnow, dontKnow: recallDontKnow },
    problems: { solved: count("solved"), partial: count("partial"), missed: count("missed") },
    nextReview:
      state.ideas.toSorted((left, right) => Date.parse(left.dueAt) - Date.parse(right.dueAt))[0] ??
      null,
  };
  const recorded = facts.ideas.length + choice.length + recall.length + outcomes.length > 0;
  return recorded ? facts : null;
}
