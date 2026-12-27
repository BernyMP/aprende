import type { EnvironmentThreadShell } from "@aprende/client-runtime/state/models";
import type { EnvironmentId } from "@aprende/contracts";
import {
  applicationTitle,
  cardTitle,
  latestApplication,
  lessonPreview,
  openLessonCard,
} from "./lesson.logic";
import type { NotebookNextStep } from "./notebook.logic";
import { useLearningThreadQuery } from "./useLearningThread";

/** Only the goal in front needs live lesson data. An unfinished exercise takes priority,
 * even on an already completed topic or before the first map is ready. */
export function useLessonReturn(
  environmentId: EnvironmentId,
  recent: EnvironmentThreadShell | undefined,
  suggested: NotebookNextStep,
) {
  const session = suggested.kind === "resume" ? suggested.lesson : null;
  const { data: record, isPending: loadingRecent } = useLearningThreadQuery(
    recent ? { environmentId, threadId: recent.id } : null,
  );
  const { data: older, isPending: loadingOlder } = useLearningThreadQuery(
    session && session.id !== recent?.id ? { environmentId, threadId: session.id } : null,
  );
  const current = openLessonCard(record);
  const olderCard = session && session.id !== recent?.id ? openLessonCard(older) : null;
  const interrupted =
    recent &&
    !current &&
    !olderCard &&
    recent.settledOverride !== "settled" &&
    (record?.awaitingFirstExercise ||
      record?.problems.some((problem) => problem.status === "submitted"));
  const applied = latestApplication(record);
  // Some older versions advanced the session link before the next exercise even existed.
  const movedAhead =
    applied &&
    suggested.kind === "resume" &&
    suggested.topic &&
    session?.id === recent?.id &&
    record?.plan?.topicId &&
    record.plan.topicId !== suggested.topic.id
      ? suggested.topic
      : null;
  const step: NotebookNextStep =
    recent && (current || interrupted) && record
      ? {
          kind: "resume",
          lesson: recent,
          topic:
            record.topic ??
            (suggested.kind === "resume" && session?.id === recent.id ? suggested.topic : null),
        }
      : movedAhead
        ? { kind: "start", topic: movedAhead }
        : applied && suggested.kind === "resume" && !suggested.topic && session?.id === recent?.id
          ? { kind: "done" }
          : suggested;
  const pending = current ?? olderCard;
  const resultTitle =
    applied && record ? (applicationTitle(record, applied) ?? "Your solution") : null;
  const lastResult = recent && applied ? { environmentId, threadId: recent.id } : null;
  const preview =
    pending?.tool === "ask_question"
      ? pending.card.prompt
      : pending?.tool === "pose_problem"
        ? pending.card.statement
        : pending?.tool === "run_sequence"
          ? cardTitle(pending.card.title)
          : step.kind === "start"
            ? step.topic.summary
            : null;
  return {
    step,
    pending,
    interruptedTitle:
      interrupted && step.kind === "resume" && !step.topic
        ? recent.title.trim() || "Continue your lesson"
        : null,
    preview: preview ? lessonPreview(preview) : null,
    loading: (loadingRecent && !record) || (loadingOlder && !older && !current),
    lastResult,
    resultTitle,
    movedAhead,
    originalTopic: record?.plan?.topicId,
  };
}
