import type { EnvironmentThreadShell } from "@aprende/client-runtime/state/models";
import { isQuickQuestionsProject } from "@aprende/client-runtime/state/projects";
import { createFileRoute } from "@tanstack/react-router";

import { HostedEmptyState } from "../components/HostedEmptyState";
import { Home } from "../components/learning/Home";
import { listedQuickQuestions } from "../components/learning/notebook.logic";
import {
  useAllEnvironmentShellsBootstrapped,
  useProjects,
  useThreadShells,
  useVisibleThreadShells,
} from "../state/entities";
import { useEnvironments } from "../state/environments";

function ChatIndexRouteView() {
  const { authGateState } = Route.useRouteContext();
  const { environments, isReady } = useEnvironments();

  if (authGateState.status === "hosted-static") {
    if (!isReady) return null;
    if (environments.length === 0) return <HostedEmptyState />;
  }

  return <IndexLanding />;
}

/** aprende opens on Home: one input to start, and Today once something is started. */
function IndexLanding() {
  const projects = useProjects();
  const visibleThreads = useVisibleThreadShells();
  const threads = useThreadShells();
  const bootstrapped = useAllEnvironmentShellsBootstrapped();

  const goals = projects.filter(
    (project) => project.archivedAt == null && !isQuickQuestionsProject(project),
  );
  const questionProjects = new Set(
    projects
      .filter(isQuickQuestionsProject)
      .map((project) => `${project.environmentId}:${project.id}`),
  );
  const questions = listedQuickQuestions(visibleThreads, (thread) =>
    questionProjects.has(`${thread.environmentId}:${thread.projectId}`),
  );
  // Each goal scans only its own sessions.
  const sessionsByGoal = new Map<string, Array<EnvironmentThreadShell>>();
  for (const thread of threads) {
    const key = `${thread.environmentId}:${thread.projectId}`;
    const group = sessionsByGoal.get(key);
    if (group === undefined) sessionsByGoal.set(key, [thread]);
    else group.push(thread);
  }
  return (
    <Home
      goals={goals}
      sessionsByGoal={sessionsByGoal}
      questions={questions}
      bootstrapped={bootstrapped}
    />
  );
}

export const Route = createFileRoute("/_chat/")({
  component: ChatIndexRouteView,
});
