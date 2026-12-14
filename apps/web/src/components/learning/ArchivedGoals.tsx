import type { EnvironmentProject } from "@aprende/client-runtime/state/shell";
import { goalTitle } from "@aprende/client-runtime/state/projects";
import { foldSearchQuery } from "@aprende/shared/paletteSearch";
import { Link } from "@tanstack/react-router";
import { useState } from "react";

import { Button } from "../ui/button";
import { useCanChangeGoal, useChangeGoal } from "./goalActions";

/** History's way back to goals archived off Today. */
export function ArchivedGoals(props: {
  readonly projects: ReadonlyArray<EnvironmentProject>;
  /** Already folded. */
  readonly query: string;
}) {
  const archived = props.projects.filter(
    (project) =>
      project.archivedAt != null &&
      project.isScratch !== true &&
      (props.query === "" || foldSearchQuery(goalTitle(project)).includes(props.query)),
  );
  if (archived.length === 0) return null;
  return (
    <section aria-labelledby="history-archived-goals">
      <h2 id="history-archived-goals" className="mb-2 font-semibold font-ui text-foreground">
        Archived goals
      </h2>
      <ul className="divide-y divide-border overflow-hidden rounded-2xl border border-border bg-card">
        {archived.map((project) => (
          <ArchivedGoal key={project.environmentId + ":" + project.id} project={project} />
        ))}
      </ul>
    </section>
  );
}

function ArchivedGoal(props: { readonly project: EnvironmentProject }) {
  const { project } = props;
  const changeGoal = useChangeGoal();
  const canChange = useCanChangeGoal(project);
  const [restoring, setRestoring] = useState(false);
  const title = goalTitle(project);
  return (
    <li className="flex items-center gap-3 px-4 py-3 text-sm">
      <Link
        to="/notebook/$environmentId/$projectId"
        params={{ environmentId: project.environmentId, projectId: project.id }}
        className="min-w-0 flex-1 truncate text-muted-foreground hover:underline"
      >
        {title}
      </Link>
      {canChange ? (
        <Button
          variant="outline"
          size="xs"
          disabled={restoring}
          aria-label={`Restore ${title}`}
          onClick={async () => {
            setRestoring(true);
            await changeGoal(project, { archived: false });
            setRestoring(false);
          }}
        >
          {restoring ? "Restoring…" : "Restore"}
        </Button>
      ) : null}
    </li>
  );
}
