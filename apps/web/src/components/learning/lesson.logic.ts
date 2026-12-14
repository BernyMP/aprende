import {
  planNodeMastery,
  type LearningThreadIdea,
  type LearningThreadState,
} from "@aprende/contracts";

import { planProgress } from "./PlanMap.logic";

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

export interface WrapUpFacts {
  /** Null for a session with no topic of its own. */
  readonly topicTitle: string | null;
  /** The topic's checks all passed and nothing waits; false for a wrap-up the learner asked for early. */
  readonly learned: boolean;
  readonly ideas: ReadonlyArray<LearningThreadIdea>;
  /** Choice checks; "I don't know" is missed. */
  readonly checks: { readonly correct: number; readonly missed: number };
  /** Recall checks, which the app does not grade: answered in the learner's words, or "I don't know". */
  readonly recalled: { readonly answered: number; readonly dontKnow: number };
  readonly problems: { readonly solved: number; readonly partial: number; readonly missed: number };
  /** Whichever of this lesson's ideas comes back first. */
  readonly nextReview: Pick<LearningThreadIdea, "due" | "dueAt"> | null;
  /**
   * What held and what needs repair: the plan's steps when the lesson had a plan, else its
   * graded work. A miss, a partial solve and "I don't know" all need repair.
   */
  readonly today: { readonly solid: number; readonly repair: number };
  /** From the first card to the last answer, rounded up to 5; null with fewer than two moments. */
  readonly minutes: number | null;
}

/**
 * What a session recorded, from its state alone. By itself it is offered only for a learned topic
 * with no card waiting and something recorded; `asked` is the learner wrapping up early, which
 * always has an answer.
 */
export function wrapUpFacts(state: LearningThreadState | null, asked = false): WrapUpFacts | null {
  if (state === null) return null;
  const learned = state.topic?.status === "learned" && waitingCard(state) === null;
  if (!learned && !asked) return null;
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
  const plan = state.plan;
  const progress =
    plan === null
      ? null
      : planProgress(plan.nodes, planNodeMastery(state.questions, state.problems, plan.since));
  const moments = [
    ...state.questions.flatMap((question) =>
      question.answer === null
        ? [question.createdAt]
        : [question.createdAt, question.answer.answeredAt],
    ),
    ...state.problems.flatMap((problem) =>
      problem.conclusion === null
        ? [problem.createdAt]
        : [problem.createdAt, problem.conclusion.concludedAt],
    ),
  ].map(Date.parse);
  const spanMs = moments.length < 2 ? 0 : Math.max(...moments) - Math.min(...moments);
  const facts: WrapUpFacts = {
    topicTitle: state.topic?.title ?? null,
    learned,
    ideas: state.ideas,
    checks: { correct, missed: choice.length - correct },
    recalled: { answered: recall.length - recallDontKnow, dontKnow: recallDontKnow },
    problems: { solved: count("solved"), partial: count("partial"), missed: count("missed") },
    nextReview:
      state.ideas.toSorted((left, right) => Date.parse(left.dueAt) - Date.parse(right.dueAt))[0] ??
      null,
    today:
      progress === null
        ? {
            solid: correct + recall.length - recallDontKnow + count("solved"),
            repair: choice.length - correct + recallDontKnow + count("partial") + count("missed"),
          }
        : { solid: progress.checked, repair: progress.shaky },
    minutes: spanMs <= 0 ? null : Math.max(5, Math.ceil(spanMs / 300_000) * 5),
  };
  const recorded = facts.ideas.length + choice.length + recall.length + outcomes.length > 0;
  return recorded || asked ? facts : null;
}
