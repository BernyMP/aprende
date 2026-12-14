import { scopeProjectRef } from "@aprende/client-runtime/environment";
import {
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "@aprende/client-runtime/state/runtime";
import { AuthOrchestrationOperateScope, type EnvironmentId } from "@aprende/contracts";
import { useNavigate } from "@tanstack/react-router";

import { newThreadId } from "~/lib/utils";
import { readProjects, readThreadShells, waitForProject } from "~/state/entities";
import { useEnvironments, usePrimaryEnvironmentId } from "~/state/environments";
import { projectEnvironment } from "~/state/projects";
import { useEnvironmentScope } from "~/state/session";
import { useAtomCommand } from "~/state/use-atom-command";

import { toastManager } from "../ui/toast";
import { goalOpening, goalTitle } from "./goalStart.logic";
import { useOpeningSessionStore } from "./openingSession";
import { useStartSession } from "./useStartSession";

const errorMessage = (error: unknown) =>
  error instanceof Error && error.message.trim().length > 0 ? error.message : "An error occurred.";

/**
 * Where a new goal is created: this computer when aprende runs here, else the first connected
 * computer that can hold one. Null while none is known.
 */
export function useStartEnvironmentId(): EnvironmentId | null {
  const primaryEnvironmentId = usePrimaryEnvironmentId();
  const { environments } = useEnvironments();
  const holdsGoals = environments.filter(
    (environment) => environment.serverConfig?.newProjectsRoot != null,
  );
  const target =
    primaryEnvironmentId === null
      ? holdsGoals[0]
      : holdsGoals.find((environment) => environment.environmentId === primaryEnvironmentId);
  return target?.environmentId ?? null;
}

export interface GoalStart {
  /** What the learner typed, word for word. */
  readonly words: string;
  /** Paths or links to the learner's own material. */
  readonly sources?: ReadonlyArray<string>;
}

/**
 * Starts learning from one line: makes the goal, titled from the learner's words, and opens its
 * first session. The opening shows at once under the session's id, before the server has it.
 */
export function useStartGoal() {
  const navigate = useNavigate();
  const environmentId = useStartEnvironmentId();
  const createNew = useAtomCommand(projectEnvironment.createNew, { reportFailure: false });
  const startSession = useStartSession();
  // Subscribing loads the connection's grants, which the session start reads synchronously.
  useEnvironmentScope(environmentId, AuthOrchestrationOperateScope);

  return async (goal: GoalStart): Promise<boolean> => {
    const words = goal.words.trim();
    const { begin, end } = useOpeningSessionStore.getState();
    if (words === "") return false;
    if (environmentId === null) {
      toastManager.add({
        type: "error",
        title: "Could not start",
        description: "aprende is still connecting. Try again in a moment.",
      });
      return false;
    }
    const title = goalTitle(words);
    const threadId = newThreadId();
    begin({ environmentId, threadId, title, words });
    const failed = (description: string) => {
      end(threadId);
      toastManager.add({ type: "error", title: "Could not start", description });
      return false;
    };

    // A start that failed left its goal empty; the same words again pick it up, not a second one.
    const unstarted = unstartedGoalTitled(environmentId, title);
    let projectId = unstarted?.id;
    if (projectId === undefined) {
      const result = await createNew({ environmentId, input: { name: title } });
      if (result._tag === "Failure") {
        if (isAtomCommandInterrupted(result)) {
          end(threadId);
          return false;
        }
        return failed(errorMessage(squashAtomCommandFailure(result)));
      }
      projectId = result.value.projectId;
    }
    const project = await waitForProject(scopeProjectRef(environmentId, projectId)).catch(
      () => null,
    );
    if (project === null) return failed("It was created, but did not open. Find it on Home.");
    const started = await startSession(project, {
      threadId,
      title,
      text: goalOpening(words, goal.sources ?? []),
      failureTitle: "Could not start",
    });
    if (!started) {
      end(threadId);
      await navigate({
        to: "/notebook/$environmentId/$projectId",
        params: { environmentId, projectId: project.id },
      });
    }
    return started;
  };
}

/** A live goal with this title and no session at all, which only a failed start leaves. */
function unstartedGoalTitled(environmentId: EnvironmentId, title: string) {
  const sessions = readThreadShells();
  return readProjects().find(
    (project) =>
      project.environmentId === environmentId &&
      project.title === title &&
      project.archivedAt == null &&
      !project.isScratch &&
      !sessions.some(
        (session) => session.environmentId === environmentId && session.projectId === project.id,
      ),
  );
}

/** Announces that the learner asked to start something new, so Home can focus its input. */
export const START_SOMETHING_NEW_EVENT = "aprende:start-something-new";

/**
 * The older "new notebook" actions (search, sidebar, a draft's headline) open Home, where the
 * one input is.
 */
export function useNewNotebook() {
  const navigate = useNavigate();
  return async (): Promise<void> => {
    await navigate({ to: "/" });
    window.dispatchEvent(new Event(START_SOMETHING_NEW_EVENT));
  };
}
