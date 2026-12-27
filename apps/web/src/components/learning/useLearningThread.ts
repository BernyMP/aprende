import type { LearningThreadState, ScopedThreadRef } from "@aprende/contracts";
import { AsyncResult } from "effect/reactivity";

import { useEnvironmentQuery, useEnvironmentQuerySelector } from "../../state/query";
import { serverEnvironment } from "../../state/server";

const learningThreadAtom = (threadRef: ScopedThreadRef | null | undefined) =>
  threadRef
    ? serverEnvironment.learningThreadLive({
        environmentId: threadRef.environmentId,
        input: { threadId: threadRef.threadId },
      })
    : null;

/** The thread's live learning record: questions, assessment and plan. */
export function useLearningThread(
  threadRef: ScopedThreadRef | null | undefined,
): LearningThreadState | null {
  return useLearningThreadQuery(threadRef).data;
}

export function useLearningThreadQuery(threadRef: ScopedThreadRef | null | undefined) {
  const { data, isPending, error, refresh } = useEnvironmentQuery(learningThreadAtom(threadRef));
  return { data, isPending, error, refresh };
}

type ThreadResult = AsyncResult.AsyncResult<LearningThreadState, unknown>;
const stateOf = (result: ThreadResult) => AsyncResult.getOrElse(result, () => null);

// The selectors below give a component one fact, so it re-renders when that fact changes and not
// on every change to the lesson.

const selectInLesson = (result: ThreadResult) => {
  const state = stateOf(result);
  return !!(state && (state.questions.length || state.problems.length || state.sequences?.length));
};

export const useInLesson = (threadRef: ScopedThreadRef | null | undefined) =>
  useEnvironmentQuerySelector(learningThreadAtom(threadRef), selectInLesson);
