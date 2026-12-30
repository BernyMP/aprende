import { goalTitle } from "@aprende/client-runtime/state/projects";
import { scopedThreadKey, scopeThreadRef } from "@aprende/client-runtime/environment";
import { threadSearchSubject } from "@aprende/client-runtime/state/thread-search";
import { AuthOrchestrationReadScope } from "@aprende/contracts";
import {
  foldSearchQuery,
  rankSearchItems,
  scoreSearchTerms,
  scoreThreadSearch,
  threadRecentUse,
  rankMessageMatches,
  PALETTE_MESSAGE_LIMIT,
  PALETTE_THREAD_LIMIT,
} from "@aprende/shared/paletteSearch";
import { useAtomValue } from "@effect/atom-react";
import { useRouter } from "@tanstack/react-router";
import { AsyncResult, Atom } from "effect/reactivity";
import { useDeferredValue, useRef, useState, type ReactNode } from "react";
import {
  dispatchCommandPalette,
  getCommandPaletteReturnFocus,
  useCommandPaletteMount,
  useCommandPaletteStore,
} from "../commandPaletteStore";
import { ComposerHandleContext } from "../composerHandleContext";
import { updateClientSettings, useClientSettings } from "../hooks/useSettings";
import { playCorrectSound } from "../learningSounds";
import { focusStart } from "../shortcuts/chatRouteCommands";
import { useProjects, useVisibleThreadShells } from "../state/entities";
import { useEnvironments } from "../state/environments";
import { useThreadSearch } from "../state/queries";
import { serverEnvironment } from "../state/server";
import { useEnvironmentsWithScope } from "../state/session";
import type { ChatComposerHandle } from "./chat/ChatComposer";
import { findForMessageMatch, openThreadFindOnQuery } from "./chat/threadFindStore";
import { CommandPaletteContent } from "./CommandPaletteContent";
import { propositionMatches } from "./learning/knowledge.logic";
import { isEmptyStartupSession, isSidebarHiddenThread } from "./Sidebar.logic";
import { ThreadSearchMatchExcerpt } from "./ThreadSearchMatch";
import {
  CommandDialog,
  CommandDialogPopup,
  CommandList,
  CommandItem,
  CommandGroup,
  CommandGroupLabel,
  CommandCollection,
} from "./ui/command";

export function CommandPalette({ children }: { children: ReactNode }) {
  useCommandPaletteMount();
  const { open, session, query } = useCommandPaletteStore();
  const composer = useRef<ChatComposerHandle | null>(null);
  return (
    <ComposerHandleContext value={composer}>
      <CommandDialog open={open} onOpenChange={(next) => dispatchCommandPalette(next)}>
        <div className="contents" inert={open}>
          {children}
        </div>
        <CommandDialogPopup
          aria-label="Search"
          data-command-palette="true"
          finalFocus={getCommandPaletteReturnFocus}
          onBackdropPointerDown={() => dispatchCommandPalette(false)}
        >
          <Search key={session} initialQuery={query} />
        </CommandDialogPopup>
      </CommandDialog>
    </ComposerHandleContext>
  );
}

type Result = { value: string; title: string; detail?: ReactNode; run: () => Promise<void> };

function Search({ initialQuery }: { initialQuery: string }) {
  const router = useRouter();
  const [text, setText] = useState(initialQuery);
  const query = foldSearchQuery(useDeferredValue(text));
  const learningSoundsEnabled = useClientSettings((settings) => settings.learningSoundsEnabled);
  const [now] = useState(() => Date.now());
  const projects = useProjects();
  const threads = useVisibleThreadShells();
  const { environments } = useEnvironments();
  const readable = useEnvironmentsWithScope(
    environments.filter((e) => e.connection.phase === "connected"),
    AuthOrchestrationReadScope,
  );
  const messages = useThreadSearch([...readable], query);
  const searching = query.length > 0;
  const ideasAtom = Atom.make((get) =>
    searching
      ? [...readable].flatMap((environmentId) => {
          const result = get(serverEnvironment.learningKnowledge({ environmentId, input: {} }));
          return (
            AsyncResult.getOrElse(result, () => null)?.propositions.map((idea) => ({
              environmentId,
              idea,
            })) ?? []
          );
        })
      : [],
  );
  const ideas = useAtomValue(ideasAtom);
  const labels = new Map(environments.map((e) => [e.environmentId, e.label]));
  const goals = new Map(projects.map((p) => [p.environmentId + ":" + p.id, p]));
  const startupFolders = new Set(
    threads
      .filter(isEmptyStartupSession)
      .map((thread) => thread.environmentId + ":" + thread.projectId),
  );
  const sessions = threads
    .filter((t) => t.archivedAt === null && !isSidebarHiddenThread(t))
    .map((thread) => {
      const { environmentId, id: threadId, projectId } = thread;
      startupFolders.delete(environmentId + ":" + projectId);
      const goal = goals.get(environmentId + ":" + projectId);
      const label = environments.length > 1 ? labels.get(environmentId) : undefined;
      const title = goal ? goalTitle(goal) : undefined;
      return {
        value: scopedThreadKey(scopeThreadRef(environmentId, threadId)),
        title: thread.title,
        detail: [title, label].filter(Boolean).join(" · "),
        subject: threadSearchSubject(thread, title, label),
        run: () =>
          router.navigate({ to: "/$environmentId/$threadId", params: { environmentId, threadId } }),
      };
    });
  const byKey = new Map(sessions.map((s) => [s.value, s]));
  const keyOf = (match: (typeof messages.matches)[number]) =>
    scopedThreadKey(scopeThreadRef(match.environmentId, match.threadId));
  const actions: Result[] = [
    { value: "new", title: "New", run: () => focusStart(router) },
    { value: "today", title: "Today", run: () => router.navigate({ to: "/" }) },
    {
      value: "review",
      title: "Review",
      run: () => router.navigate({ to: "/knowledge", search: { view: "due" } }),
    },
    { value: "settings", title: "Settings", run: () => router.navigate({ to: "/settings" }) },
    {
      value: "toggle-learning-sounds",
      title: learningSoundsEnabled ? "Mute sound effects" : "Enable sound effects",
      run: async () => {
        const next = !learningSoundsEnabled;
        await updateClientSettings({ learningSoundsEnabled: next });
        if (next) playCorrectSound(1, { force: true });
      },
    },
  ];
  const groups: { label: string; items: ReadonlyArray<Result> }[] = [];
  if (!searching) groups.push({ label: "Actions", items: actions });
  if (searching)
    groups.push({
      label: "Goals",
      items: rankSearchItems(
        projects.filter(
          (p) => !p.archivedAt && !p.isScratch && !startupFolders.has(p.environmentId + ":" + p.id),
        ),
        (p, options) => scoreSearchTerms(query, [goalTitle(p)], options),
      )
        .slice(0, 6)
        .map(({ item: p }) => ({
          value: "goal:" + p.environmentId + ":" + p.id,
          title: goalTitle(p),
          detail: environments.length > 1 ? labels.get(p.environmentId) : null,
          run: () =>
            router.navigate({
              to: "/notebook/$environmentId/$projectId",
              params: { environmentId: p.environmentId, projectId: p.id },
            }),
        })),
    });
  groups.push({
    label: searching ? "Sessions" : "Recent sessions",
    items: searching
      ? rankSearchItems(sessions, (s, options) => scoreThreadSearch(query, s.subject, now, options))
          .slice(0, PALETTE_THREAD_LIMIT)
          .map((r) => r.item)
      : sessions
          .toSorted((a, b) => threadRecentUse(b.subject) - threadRecentUse(a.subject))
          .slice(0, 5),
  });
  if (searching) {
    groups.push({
      label: "Ideas",
      items: ideas
        .filter(({ idea }) => propositionMatches(idea, query))
        .slice(0, 6)
        .map(({ idea, environmentId }) => ({
          value: "idea:" + environmentId + ":" + idea.id,
          title: idea.name,
          detail: idea.statement,
          run: () =>
            router.navigate({
              to: "/knowledge",
              search: { environment: environmentId, idea: idea.id },
            }),
        })),
    });
    groups.push({
      label: "Messages",
      items: rankMessageMatches(messages.matches, (m) => byKey.get(keyOf(m))?.subject, query, now)
        .slice(0, PALETTE_MESSAGE_LIMIT)
        .flatMap((match) => {
          const session = byKey.get(keyOf(match));
          if (!session) return [];
          return [
            {
              value: "message:" + session.value,
              title: session.title,
              detail: <ThreadSearchMatchExcerpt match={{ ...match, query: messages.query }} />,
              run: async () => {
                await session.run();
                openThreadFindOnQuery(session.value, findForMessageMatch(match, messages.query));
              },
            },
          ];
        }),
    });
    groups.push({
      label: "Actions",
      items: actions.filter((a) => a.title.toLowerCase().includes(query)),
    });
  }
  const visible = groups.filter((g) => g.items.length > 0);
  return (
    <CommandPaletteContent
      aria-label="Search"
      mode="none"
      inputProps={{ placeholder: "Search goals, sessions, messages and ideas…" }}
      value={text}
      onValueChange={setText}
      footerActionLabel="Open"
    >
      <CommandList>
        {visible.map((group) => (
          <CommandGroup key={group.label} items={group.items}>
            <CommandGroupLabel>{group.label}</CommandGroupLabel>
            <CommandCollection>
              {(item: Result) => (
                <CommandItem
                  key={item.value}
                  value={item.value}
                  onClick={() => {
                    dispatchCommandPalette(false);
                    void item.run();
                  }}
                >
                  <span className="flex min-w-0 flex-col">
                    <span className="truncate">{item.title}</span>
                    {item.detail ? (
                      <span className="truncate text-xs text-muted-foreground">{item.detail}</span>
                    ) : null}
                  </span>
                </CommandItem>
              )}
            </CommandCollection>
          </CommandGroup>
        ))}
      </CommandList>
      {visible.length === 0 ? (
        <p role="status" className="p-4 text-sm text-muted-foreground">
          {messages.isPending ? "Searching…" : "No results"}
        </p>
      ) : null}
    </CommandPaletteContent>
  );
}
