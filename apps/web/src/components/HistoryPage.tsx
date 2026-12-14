import { goalTitle } from "@aprende/client-runtime/state/projects";
import { scopedThreadKey, scopeThreadRef } from "@aprende/client-runtime/environment";
import {
  presentThreadShell,
  type EnvironmentThreadShell,
} from "@aprende/client-runtime/state/shell";
import {
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "@aprende/client-runtime/state/runtime";
import { AuthOrchestrationReadScope, AuthOrchestrationOperateScope } from "@aprende/contracts";
import { foldSearchQuery } from "@aprende/shared/paletteSearch";
import { Link } from "@tanstack/react-router";
import { useDeferredValue, useState } from "react";
import { isElectron } from "~/env";
import { useNowMinute } from "~/hooks/useNowMinute";
import { useThreadActions } from "~/hooks/useThreadActions";
import { useArchivedThreadSnapshots } from "~/lib/archivedThreadsState";
import { workspaceAreaProps } from "~/lib/workspaceFocus";
import { useProjects, useVisibleThreadShells } from "~/state/entities";
import { useEnvironments } from "~/state/environments";
import { useEnvironmentsWithScope } from "~/state/session";
import { useOlderSettledShelf, useOlderSettledShelfGrowth } from "~/state/olderSettledShelf";
import { useThreadSearch } from "~/state/queries";
import { ArchivedGoals } from "./learning/ArchivedGoals";
import { HomeHeaderActions, TutorStateLabel } from "./learning/HomeChrome";
import { lastStudiedLabel } from "./learning/today.logic";
import { isSidebarHiddenThread } from "./Sidebar.logic";
import { WorkspacePageHeader } from "./WorkspacePageHeader";
import { Badge } from "./ui/badge";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { SidebarInset } from "./ui/sidebar";
import { toastManager } from "./ui/toast";

const PAGE_SIZE = 80;
const threadKey = (t: EnvironmentThreadShell) =>
  scopedThreadKey(scopeThreadRef(t.environmentId, t.id));
const byRecent = (a: EnvironmentThreadShell, b: EnvironmentThreadShell) =>
  (b.archivedAt ?? b.updatedAt).localeCompare(a.archivedAt ?? a.updatedAt);

export function HistoryPage({ archivedOnly }: { archivedOnly: boolean }) {
  const [text, setText] = useState("");
  const query = foldSearchQuery(useDeferredValue(text));
  const [limit, setLimit] = useState(PAGE_SIZE);
  const { environments } = useEnvironments();
  const connected = environments.filter((e) => e.connection.phase === "connected");
  const readable = useEnvironmentsWithScope(connected, AuthOrchestrationReadScope);
  const writable = useEnvironmentsWithScope(connected, AuthOrchestrationOperateScope);
  const archive = useArchivedThreadSnapshots([...readable]);
  const search = useThreadSearch([...readable], archivedOnly ? "" : query, { titlesOnly: true });
  const projects = useProjects();
  const threads = useVisibleThreadShells();
  const older = useOlderSettledShelf({
    scopes: [...readable].map((environmentId) => ({ environmentId, projectIds: null })),
    expanded: !archivedOnly && query === "",
    visibleCount: limit,
  });
  const settled = threads.filter((t) => t.settledOverride === "settled");
  useOlderSettledShelfGrowth(older, settled.filter(older.isListed));
  const goals = new Map(
    archive.snapshots.flatMap(({ environmentId, snapshot }) =>
      snapshot.projects.map((p) => [environmentId + ":" + p.id, goalTitle(p)] as const),
    ),
  );
  for (const p of projects) goals.set(p.environmentId + ":" + p.id, goalTitle(p));
  const rows = new Map<string, EnvironmentThreadShell>();
  for (const { environmentId, snapshot } of archive.snapshots) {
    for (const thread of snapshot.threads) {
      const row = presentThreadShell(environmentId, thread);
      rows.set(threadKey(row), row);
    }
  }
  for (const t of threads) if (!t.archivedAt) rows.set(threadKey(t), t);
  const matches = Array.from(rows.values())
    .filter(
      (t) =>
        !isSidebarHiddenThread(t) &&
        (!archivedOnly || t.archivedAt !== null) &&
        (!query ||
          foldSearchQuery(
            t.title + " " + (goals.get(t.environmentId + ":" + t.projectId) ?? ""),
          ).includes(query)),
    )
    .sort(byRecent);
  const groups = new Map<string, EnvironmentThreadShell[]>();
  for (const thread of matches.slice(0, limit)) {
    const key = thread.environmentId + ":" + thread.projectId;
    const group = groups.get(key);
    if (group) group.push(thread);
    else groups.set(key, [thread]);
  }
  const { unarchiveThread } = useThreadActions();
  const [restoring, setRestoring] = useState<string | null>(null);
  const restore = async (thread: EnvironmentThreadShell) => {
    setRestoring(threadKey(thread));
    const result = await unarchiveThread(scopeThreadRef(thread.environmentId, thread.id), {
      navigate: true,
    });
    setRestoring(null);
    if (result._tag === "Failure" && !isAtomCommandInterrupted(result)) {
      const error = squashAtomCommandFailure(result);
      toastManager.add({
        type: "error",
        title: "Could not restore session",
        description: error instanceof Error ? error.message : "Try again.",
      });
    }
  };
  const loading = archive.isLoading || older.loading || search.isPending;
  const today = new Date(`${useNowMinute()}:00Z`);
  return (
    <SidebarInset className="h-dvh min-h-0 overflow-hidden">
      <WorkspacePageHeader electron={isElectron}>
        <HomeHeaderActions />
      </WorkspacePageHeader>
      <div
        {...workspaceAreaProps("history", 1, "History")}
        className="min-h-0 flex-1 overflow-y-auto scrollbar-gutter-both"
      >
        <div className="mx-auto flex max-w-3xl flex-col gap-6 px-5 py-8">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h1 className="type-display text-display-md text-foreground">
              {archivedOnly ? "Archived" : "History"}
            </h1>
            <Link
              to="/history"
              search={archivedOnly ? {} : { archived: true }}
              className="text-sm text-muted-foreground hover:underline"
              onClick={() => setLimit(PAGE_SIZE)}
            >
              {archivedOnly ? "All sessions" : "Archived"}
            </Link>
          </div>
          <Input
            type="search"
            aria-label="Search sessions and goals"
            placeholder="Search sessions and goals"
            value={text}
            onChange={(e) => {
              setText(e.target.value);
              setLimit(PAGE_SIZE);
            }}
          />
          {archivedOnly ? <ArchivedGoals projects={projects} query={query} /> : null}
          {Array.from(groups, ([key, sessions]) => {
            const env = environments.find((e) => e.environmentId === sessions[0]?.environmentId);
            const project = projects.find(
              (p) => p.environmentId + ":" + p.id === key && p.isScratch !== true,
            );
            return (
              <section key={key}>
                <h2 className="mb-2 flex flex-wrap items-center gap-x-2 gap-y-1 font-semibold font-ui text-foreground">
                  {project === undefined ? (
                    (goals.get(key) ?? "Other sessions")
                  ) : (
                    <Link
                      to="/notebook/$environmentId/$projectId"
                      params={{ environmentId: project.environmentId, projectId: project.id }}
                      className="hover:underline"
                    >
                      {goals.get(key)}
                    </Link>
                  )}
                  {environments.length > 1 && env ? (
                    <span className="text-sm text-muted-foreground">· {env.label}</span>
                  ) : null}
                  {/* Its sessions stay listed; the goal's page is where it is restored. */}
                  {project?.archivedAt != null ? (
                    <Badge variant="secondary" size="sm">
                      Archived goal
                    </Badge>
                  ) : null}
                </h2>
                <ul className="divide-y divide-border overflow-hidden rounded-2xl border border-border bg-card">
                  {sessions.map((thread) => (
                    <li
                      key={threadKey(thread)}
                      className="flex items-center gap-3 px-4 py-3 text-sm"
                    >
                      {thread.archivedAt ? (
                        <>
                          <span className="min-w-0 flex-1 truncate text-muted-foreground">
                            {thread.title}
                          </span>
                          {writable.has(thread.environmentId) ? (
                            <Button
                              variant="outline"
                              size="xs"
                              disabled={restoring !== null}
                              aria-label={"Restore " + thread.title}
                              onClick={() => void restore(thread)}
                            >
                              {restoring === threadKey(thread) ? "Restoring…" : "Restore"}
                            </Button>
                          ) : (
                            <span>Archived</span>
                          )}
                        </>
                      ) : (
                        <>
                          <Link
                            to="/$environmentId/$threadId"
                            params={{ environmentId: thread.environmentId, threadId: thread.id }}
                            className="min-w-0 flex-1 truncate hover:underline"
                          >
                            {thread.title}
                          </Link>
                          <TutorStateLabel threads={[thread]} />
                        </>
                      )}
                      <time
                        className="shrink-0 text-xs text-muted-foreground"
                        dateTime={thread.updatedAt}
                      >
                        {lastStudiedLabel(thread.updatedAt, today)}
                      </time>
                    </li>
                  ))}
                </ul>
              </section>
            );
          })}
          {archive.error ? (
            <div role="alert">
              {archive.error}{" "}
              <Button size="sm" variant="outline" onClick={archive.refresh}>
                Retry
              </Button>
            </div>
          ) : null}
          {older.failed ? (
            <Button onClick={older.retry}>Retry loading older sessions</Button>
          ) : loading ? (
            <p role="status">Loading sessions…</p>
          ) : matches.length > limit ||
            (!archivedOnly && !query && older.unloadedCount(threads) > 0) ? (
            <Button variant="outline" onClick={() => setLimit(limit + PAGE_SIZE)}>
              Show more
            </Button>
          ) : matches.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              {query
                ? "No matching sessions."
                : archivedOnly
                  ? "No archived sessions."
                  : "Your sessions will appear here."}
            </p>
          ) : null}
        </div>
      </div>
    </SidebarInset>
  );
}
