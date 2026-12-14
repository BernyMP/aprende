import type { LearningThreadState, ScopedThreadRef } from "@aprende/contracts";
import { AsyncResult } from "effect/reactivity";

import { useEnvironmentQuery, useEnvironmentQuerySelector } from "../../state/query";
import { serverEnvironment } from "../../state/server";
import { lessonPanelAvailable, waitingCard, wrapUpFacts, type WaitingCard } from "./lesson.logic";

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

const selectWaitingCard = (result: ThreadResult): WaitingCard | null =>
  waitingCard(stateOf(result));

export const useWaitingCard = (threadRef: ScopedThreadRef | null | undefined) =>
  useEnvironmentQuerySelector(learningThreadAtom(threadRef), selectWaitingCard);

const selectLessonPanelAvailable = (result: ThreadResult) => lessonPanelAvailable(stateOf(result));

export const useLessonPanelAvailable = (threadRef: ScopedThreadRef | null | undefined) =>
  useEnvironmentQuerySelector(learningThreadAtom(threadRef), selectLessonPanelAvailable);

const selectHasPlan = (result: ThreadResult): boolean | undefined => {
  const state = stateOf(result);
  return state === null ? undefined : state.plan !== null;
};

/** Whether the lesson has a plan; undefined until its learning record has loaded. */
export const useLessonHasPlan = (threadRef: ScopedThreadRef | null | undefined) =>
  useEnvironmentQuerySelector(learningThreadAtom(threadRef), selectHasPlan);

const selectWrapUpShown = (result: ThreadResult) => wrapUpFacts(stateOf(result)) !== null;

export const useWrapUpShown = (threadRef: ScopedThreadRef | null | undefined) =>
  useEnvironmentQuerySelector(learningThreadAtom(threadRef), selectWrapUpShown);
