import { scopedThreadKey } from "@aprende/client-runtime/environment";
import type { EnvironmentThreadShell } from "@aprende/client-runtime/state/models";
import type { EnvironmentId } from "@aprende/contracts";
import { useUiStateStore } from "~/uiStateStore";
import { resolveThreadLastVisitedAt } from "../Sidebar.logic";
import {
  applicationTitle,
  cardTitle,
  latestApplication,
  latestLessonResult,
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
  // Keep the older exercise as the next step. While the newest answer is being
  // graded or its feedback is unread, Home links directly to that answer first.
  const canResume = recent && !current && recent.settledOverride !== "settled";
  const saved = canResume
    ? record?.problems.findLast((problem) => problem.status === "submitted")
    : undefined;
  const interrupted = canResume && !olderCard && (record?.awaitingFirstExercise || saved);
  const result = latestLessonResult(record);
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
  // A delayed verdict belongs to the work they left, even if the tutor has advanced
  // the path. Compare the verdict itself with the visit, not a later follow-up message.
  const localVisit = useUiStateStore((state) =>
    recent
      ? state.threadLastVisitedAtById[scopedThreadKey({ environmentId, threadId: recent.id })]
      : undefined,
  );
  const visitedAt = resolveThreadLastVisitedAt(recent?.lastVisitedAt, localVisit);
  const unread =
    visitedAt &&
    result?.problem.conclusion &&
    Date.parse(result.problem.conclusion.concludedAt) > Date.parse(visitedAt)
      ? result.problem
      : null;
  const work = saved || unread;
  const feedback =
    recent && work && record
      ? {
          ref: { environmentId, threadId: recent.id },
          ready: !!unread,
          retry:
            unread && result?.retry
              ? {
                  label:
                    unread.conclusion?.outcome === "solved" || unread.attempt?.gaveUp
                      ? "Try on your own"
                      : "Try again",
                  prompt: lessonPreview(unread.statement),
                  answer: unread.attempt?.text?.trim(),
                }
              : null,
          title: applicationTitle(record, work) ?? record.topic?.title ?? recent.title,
          detail: unread?.conclusion
            ? lessonPreview(unread.conclusion.verdict)
            : work.attempt?.text?.trim() || "You can come back here for feedback.",
        }
      : null;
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
    feedback,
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
