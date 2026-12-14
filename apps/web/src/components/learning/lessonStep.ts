import {
  isCompactionCommandMessage,
  isTutorOnlyLearningMessage,
  learningAnswerMessageHeader,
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
  if (!previous || state.topic?.status === "learned") return null;
  // The record and the generated turn arrive independently. A new learner turn leaves the reveal.
  if (previous.messageKey !== messageKey && !isStepSubmission(previous, message)) return null;
  const { tool, id } = previous;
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

/** Only ordered entries contain a settled card. The learning subscription can get there first. */
export function lessonStep(
  entries: ReadonlyArray<TimelineEntry>,
  current: Card | null,
  busy: boolean,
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
  let start = index;
  while (start > 0) {
    const prior = entries[start - 1]!;
    if (prior.kind === "message" && prior.message.role === "user") break;
    if (prior.kind === "learning" && source.runId === null) break;
    start--;
  }
  for (let position = start; position < entries.length; position++) {
    const entry = entries[position]!;
    if (entry.kind === "learning" && position > index) {
      needsHistory = true;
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
