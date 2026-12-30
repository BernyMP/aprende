import {
  isCompactionCommandMessage,
  isTutorOnlyLearningMessage,
  learningAnswerMessageHeader,
  learningAnswerMessageQuestionId,
  learningSequenceMessageId,
  learningSolutionMessageProblemId,
  learningSolutionMessageHeader,
  learningSequenceMessageHeader,
  type LearningThreadState,
} from "@aprende/contracts";
import type { TimelineEntry } from "../../session-logic";
import { openLessonCard } from "./lesson.logic";

export type StepEntry = Extract<TimelineEntry, { kind: "message" | "html-render" | "mcp-app" }>;
type Card = NonNullable<ReturnType<typeof openLessonCard>>;

// Feedback from the preceding attempt can name the answer to its follow-up.
export function isRepeatAttempt(current: Card | null, state: LearningThreadState | null) {
  if (current?.tool === "pose_problem") return current.card.retestOf !== null;
  if (current?.tool !== "ask_question" || !state) return false;
  const { purpose, format, planNodeId } = current.card;
  if (purpose !== "check" || format !== "recall" || !planNodeId) return false;
  const prior = state.questions.findLast((question) => question.status === "answered");
  return prior?.purpose === "check" && prior.format === "recall" && prior.planNodeId === planNodeId;
}

export interface SettledStep {
  readonly thread: string;
  readonly tool: Card["tool"];
  readonly id: string;
  readonly messageKey: string | null;
}

export function isStepSubmission(step: Pick<SettledStep, "tool" | "id">, text: string) {
  const header =
    step.tool === "ask_question"
      ? learningAnswerMessageHeader(step.id)
      : step.tool === "pose_problem"
        ? learningSolutionMessageHeader(step.id)
        : learningSequenceMessageHeader(step.id);
  return text === header || text.startsWith(header + "\n");
}

export function currentLessonCard(
  state: LearningThreadState | null,
  previous: SettledStep | null,
  messageKey: string | null,
  message: string,
): Card | null {
  if (!state) return null;
  const open = openLessonCard(state);
  if (open) return open;
  const submitted = state.problems.findLast((item) => item.status === "submitted");
  if (submitted) return { tool: "pose_problem", card: submitted };
  // The submission survives a reload, unlike the mounted card. Prefer its exact id so a late
  // projection cannot bring an older answer back into a different learner turn.
  const submittedStep = submissionCard(state, message);
  if (submittedStep) return submittedStep;
  if (!previous || previous.messageKey !== messageKey) return null;
  return closedCard(state, previous.tool, previous.id);
}

export function submissionCard(state: LearningThreadState | null, message: string): Card | null {
  if (!state) return null;
  const question = learningAnswerMessageQuestionId(message);
  if (question) return closedCard(state, "ask_question", question);
  const problem = learningSolutionMessageProblemId(message);
  if (problem) return closedCard(state, "pose_problem", problem);
  const sequence = learningSequenceMessageId(message);
  return sequence ? closedCard(state, "run_sequence", sequence) : null;
}

function closedCard(state: LearningThreadState, tool: Card["tool"], id: string): Card | null {
  if (tool === "ask_question") {
    const card = state.questions.find((item) => item.id === id && item.status === "answered");
    return card ? { tool, card } : null;
  }
  if (tool === "pose_problem") {
    const card = state.problems.find((item) => item.id === id && item.status === "concluded");
    return card ? { tool, card } : null;
  }
  const card = state.sequences?.find(
    (item) => item.id === id && (item.status === "completed" || item.status === "paused"),
  );
  return card ? { tool, card } : null;
}

const isExerciseTool = (tool: string) =>
  tool === "ask_question" || tool === "pose_problem" || tool === "run_sequence";

function isHiddenPreloadCard(
  state: LearningThreadState | null | undefined,
  entry: Extract<TimelineEntry, { kind: "learning" }>,
): boolean {
  if (!state || entry.recordId === null) return false;
  if (entry.tool === "ask_question") {
    const card = state.questions.find((q) => q.id === entry.recordId);
    return card?.status === "queued" || card?.status === "skipped";
  }
  if (entry.tool === "pose_problem") {
    const card = state.problems.find((p) => p.id === entry.recordId);
    return card?.status === "queued" || card?.status === "skipped";
  }
  if (entry.tool === "run_sequence") {
    const card = state.sequences?.find((s) => s.id === entry.recordId);
    return card?.status === "queued" || card?.status === "skipped";
  }
  return false;
}

/** Only ordered entries contain a settled card. The learning subscription can get there first. */
export function lessonStep(
  entries: ReadonlyArray<TimelineEntry>,
  current: Card | null,
  busy: boolean,
  state?: LearningThreadState | null,
) {
  if (!current) return null;
  const index = entries.findLastIndex(
    (entry) =>
      entry.kind === "learning" &&
      entry.tool === current.tool &&
      entry.recordId === current.card.id,
  );
  const source = entries[index];
  const content: StepEntry[] = [];
  let replyId: string | null = null;
  if (source?.kind !== "learning") {
    // An older open card may be outside the loaded history page.
    return busy ? null : { content, replyId, needsHistory: false };
  }

  let needsHistory = false;
  const submissionIndex =
    current.card.status === "open"
      ? -1
      : entries.findLastIndex(
          (entry) =>
            entry.kind === "message" &&
            entry.message.role === "user" &&
            isStepSubmission({ tool: current.tool, id: current.card.id }, entry.message.text),
        );
  let start = index;
  while (start > 0) {
    const prior = entries[start - 1]!;
    if (prior.kind === "message" && prior.message.role === "user") break;
    if (prior.kind === "learning" && (source.runId === null || isExerciseTool(prior.tool))) break;
    start--;
  }
  // Once answered the question supplies its own context. Its reply belongs below the attempt.
  if (submissionIndex > index) start = submissionIndex + 1;
  for (let position = start; position < entries.length; position++) {
    const entry = entries[position]!;
    if (entry.kind === "learning" && position > index) {
      // Taking notes, grading and creating a plan are background work. None replaces a reveal.
      // Preloaded cards staged behind the current card also stay hidden until promoted.
      if (isExerciseTool(entry.tool) && !isHiddenPreloadCard(state, entry)) needsHistory = true;
      continue;
    }
    if (entry.kind !== "message" && entry.kind !== "html-render" && entry.kind !== "mcp-app")
      continue;
    const message = entry.kind === "message" ? entry.message : null;
    if (position < index) {
      if (message && message.role !== "assistant") continue;
      const runId = entry.kind === "message" ? entry.message.runId : entry.runId;
      if (runId === source.runId) content.push(entry);
    } else if (
      !message ||
      message.role === "assistant" ||
      (message.role === "user" &&
        !isTutorOnlyLearningMessage(message.text) &&
        !isCompactionCommandMessage(message))
    ) {
      if (message?.role === "assistant") replyId = entry.id;
      content.push(entry);
    }
  }
  return { content, replyId, needsHistory };
}
