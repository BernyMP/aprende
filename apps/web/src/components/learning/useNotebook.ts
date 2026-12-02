import {
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
  type AtomCommandResult,
} from "@aprende/client-runtime/state/runtime";
import type { EnvironmentThreadShell } from "@aprende/client-runtime/state/models";
import type { EnvironmentProject } from "@aprende/client-runtime/state/shell";
import type { EnvironmentId, LearningNotebook, ProjectId } from "@aprende/contracts";

import { useEnvironmentQuery } from "../../state/query";
import { serverEnvironment } from "../../state/server";
import { toastManager } from "../ui/toast";
import { notebookLessons, notebookNextStep } from "./notebook.logic";

/** A notebook's live outline, lesson links and waiting suggestion. */
export function useNotebook(
  environmentId: EnvironmentId | null,
  projectId: ProjectId | null,
): LearningNotebook | null {
  return useEnvironmentQuery(
    environmentId !== null && projectId !== null
      ? serverEnvironment.learningNotebookLive({ environmentId, input: { projectId } })
      : null,
  ).data;
}

/** A notebook's live record, its listed lessons and the one next step it offers. */
export function useNotebookStep(
  project: EnvironmentProject | undefined,
  threads: ReadonlyArray<EnvironmentThreadShell>,
) {
  const notebook = useNotebook(project?.environmentId ?? null, project?.id ?? null);
  const { lessons, topicOfLesson, startedTopicIds } = notebookLessons(threads, {
    environmentId: project?.environmentId ?? "",
    projectId: project?.id ?? "",
    links: notebook?.lessons ?? [],
  });
  const step = notebookNextStep({
    topics: notebook?.outline.topics ?? [],
    hasProposal: notebook?.proposal != null,
    lessons,
    topicOfLesson,
    startedTopicIds,
  });
  return { notebook, lessons, step };
}

/** Shows the server's reason when a notebook change fails; returns whether it succeeded. */
export function reportNotebookResult<A, E>(
  result: AtomCommandResult<A, E>,
  title: string,
): boolean {
  if (result._tag === "Success") return true;
  if (!isAtomCommandInterrupted(result)) {
    const error = squashAtomCommandFailure(result);
    toastManager.add({
      type: "error",
      title,
      description: error instanceof Error ? error.message : "Something went wrong.",
    });
  }
  return false;
}
