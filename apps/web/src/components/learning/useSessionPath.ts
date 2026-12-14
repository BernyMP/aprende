import type { ProjectId, ScopedThreadRef } from "@aprende/contracts";

import { sessionPath } from "./lessonMap.logic";
import { useLearningThread } from "./useLearningThread";
import { useNotebook } from "./useNotebook";

/** The session's path, with the record and goal it is read from. */
export function useSessionPath(threadRef: ScopedThreadRef, projectId: ProjectId | null) {
  const state = useLearningThread(threadRef);
  const notebook = useNotebook(threadRef.environmentId, projectId);
  return { state, notebook, path: sessionPath(state, notebook) };
}
