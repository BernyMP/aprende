import {
  LEARNING_REVIEW_BATCH_SIZE,
  type EnvironmentId,
  type LearningKnowledgeView,
  type LearningProposition,
  type LearningReview,
  type ProjectId,
} from "@aprende/contracts";
import type { AtomCommandResult } from "@aprende/client-runtime/state/runtime";
import type { EnvironmentProject } from "@aprende/client-runtime/state/shell";
import { useAtomValue } from "@effect/atom-react";
import { Link, useNavigate } from "@tanstack/react-router";
import {
  AlertTriangleIcon,
  CompassIcon,
  EllipsisIcon,
  ListIcon,
  NetworkIcon,
  SparklesIcon,
  ZapIcon,
} from "lucide-react";
import { useRef, useState, type ReactNode } from "react";
import { flushSync } from "react-dom";

import { isElectron } from "~/env";
import { useLiveRefresh } from "~/hooks/useLiveRefresh";
import { useEnvironmentQuery } from "~/state/query";
import { primaryEnvironmentIdAtom } from "~/state/primaryEnvironment";
import { serverEnvironment } from "~/state/server";
import { useAtomCommand } from "~/state/use-atom-command";
import { useEnvironments } from "~/state/environments";
import { useProjects } from "~/state/entities";

import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import { Checkbox } from "../ui/checkbox";
import {
  Dialog,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
} from "../ui/dialog";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "../ui/empty";
import { Input } from "../ui/input";
import { Menu, MenuItem, MenuPopup, MenuSeparator, MenuTrigger } from "../ui/menu";
import { Radio, RadioGroup } from "../ui/radio-group";
import { Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from "../ui/select";
import { SidebarInset } from "../ui/sidebar";
import { Textarea } from "../ui/textarea";
import { toastManager } from "../ui/toast";
import { WorkspacePageHeader } from "../WorkspacePageHeader";
import {
  defaultKeepId,
  defaultPracticeProjectId,
  dueForReview,
  frontierDueForReview,
  knowledgeSubject,
  propositionMatches,
  taughtInSubject,
  type PracticeKind,
} from "./knowledge.logic";
import { InstantSprintDialog } from "./InstantSprintDialog";
import { KnowledgeAtlas } from "./KnowledgeAtlas";
import { reportNotebookResult } from "./useNotebook";
import { usePracticeSession } from "./usePracticeSession";

export type KnowledgeSearch = {
  readonly idea?: string;
  readonly environment?: string;
  readonly view?: "due" | "deleted";
  readonly subject?: string;
  readonly layout?: "atlas" | "list";
};

const ALL_SUBJECTS = "all";
const propositionElementId = (id: string) => `knowledge-${id}`;
const DUE_TOGGLE_ID = "knowledge-due-toggle";
const DELETED_TOGGLE_ID = "knowledge-deleted-toggle";
// A write removes the control that started it; focus moves to what stays, not to the page body.
// Without scrolling: the list has not changed yet, so the row would be scrolled to and then move.
const focusElement = (id: string | undefined) => {
  if (id !== undefined) document.getElementById(id)?.focus({ preventScroll: true });
};
const SNOOZE_DAYS = 7;
const shortDate = (iso: string) =>
  new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric" });
const quoted = (names: ReadonlyArray<string>) => {
  const each = names.map((name) => `“${name}”`);
  return each.length <= 1 ? each.join("") : `${each.slice(0, -1).join(", ")} and ${each.at(-1)}`;
};

export function KnowledgePage(props: KnowledgeSearch) {
  const primary = useAtomValue(primaryEnvironmentIdAtom);
  const { environments } = useEnvironments();
  const environmentId =
    props.environment === undefined
      ? primary
      : (environments.find((e) => e.environmentId === props.environment)?.environmentId ?? null);
  const query = useEnvironmentQuery(
    environmentId === null
      ? null
      : serverEnvironment.learningKnowledge({ environmentId, input: {} }),
  );
  useLiveRefresh(environmentId === null ? null : query.refresh, { key: "knowledge" });

  return (
    <SidebarInset className="h-dvh min-h-0 overflow-hidden overscroll-y-none">
      <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-x-hidden bg-background">
        <WorkspacePageHeader electron={isElectron} className="border-b border-border">
          <span className="text-sm font-medium text-foreground">Knowledge</span>
        </WorkspacePageHeader>
        {environmentId !== null && query.data !== null ? (
          <KnowledgeList
            key={JSON.stringify([environmentId, props.idea])}
            environmentId={environmentId}
            knowledge={query.data}
            search={props}
          />
        ) : (
          <p className="px-6 py-4 text-muted-foreground text-sm">{query.error ?? "Loading…"}</p>
        )}
      </div>
    </SidebarInset>
  );
}

/** The learner's writes to ideas: each reports its failure, and one runs at a time. */
function useIdeaCommands(environmentId: EnvironmentId) {
  const [busy, setBusy] = useState(false);
  const options = { reportFailure: false };
  const commands = {
    edit: useAtomCommand(serverEnvironment.editProposition, options),
    delete: useAtomCommand(serverEnvironment.deletePropositions, options),
    restore: useAtomCommand(serverEnvironment.restorePropositions, options),
    merge: useAtomCommand(serverEnvironment.mergePropositions, options),
    unmerge: useAtomCommand(serverEnvironment.unmergeProposition, options),
  };
  const can = {
    edit: useAtomValue(serverEnvironment.editProposition.permissionAtom(environmentId)),
    delete: useAtomValue(serverEnvironment.deletePropositions.permissionAtom(environmentId)),
    restore: useAtomValue(serverEnvironment.restorePropositions.permissionAtom(environmentId)),
    merge: useAtomValue(serverEnvironment.mergePropositions.permissionAtom(environmentId)),
    unmerge: useAtomValue(serverEnvironment.unmergeProposition.permissionAtom(environmentId)),
  };
  const run = async <A, E>(failure: string, write: () => Promise<AtomCommandResult<A, E>>) => {
    setBusy(true);
    const ok = reportNotebookResult(await write(), failure);
    setBusy(false);
    return ok;
  };

  const restore = (ids: ReadonlyArray<string>) =>
    run("Could not restore the idea", () => commands.restore({ environmentId, input: { ids } }));
  const unmerge = (id: string) =>
    run("Could not unmerge the idea", () => commands.unmerge({ environmentId, input: { id } }));
  return {
    busy,
    can,
    edit: async (
      idea: Pick<LearningProposition, "id" | "name" | "statement">,
      name: string,
      statement: string,
    ) => {
      const write = (next: { readonly name: string; readonly statement: string }) =>
        run("Could not save the idea", () =>
          commands.edit({ environmentId, input: { id: idea.id, ...next } }),
        );
      const saved = await write({ name, statement });
      if (saved)
        offerUndo(
          `Edited “${name}”`,
          () => void write({ name: idea.name, statement: idea.statement }),
        );
      return saved;
    },
    delete: async (idea: Pick<LearningProposition, "id" | "name">) => {
      const deleted = await run("Could not delete the idea", () =>
        commands.delete({ environmentId, input: { ids: [idea.id] } }),
      );
      if (deleted) offerUndo(`Deleted “${idea.name}”`, () => void restore([idea.id]));
      return deleted;
    },
    restore,
    merge: async (
      keep: Pick<LearningProposition, "id" | "name">,
      mergeIds: ReadonlyArray<string>,
    ) => {
      const merged = await run("Could not merge the ideas", () =>
        commands.merge({ environmentId, input: { keepId: keep.id, mergeIds: [...mergeIds] } }),
      );
      if (merged)
        offerUndo(`Merged into “${keep.name}”`, async () => {
          for (const id of mergeIds) await unmerge(id);
        });
      return merged;
    },
    unmerge,
  };
}

function offerUndo(title: string, undo: () => void) {
  const toastId = toastManager.add({
    type: "success",
    title,
    actionProps: {
      children: "Undo",
      onClick: () => {
        toastManager.close(toastId);
        undo();
      },
    },
  });
}

export function KnowledgeList(props: {
  readonly environmentId: EnvironmentId;
  readonly knowledge: LearningKnowledgeView;
  readonly search: KnowledgeSearch;
}) {
  const { propositions, chains, sessions, reviews, merged, deleted } = props.knowledge;
  const navigate = useNavigate();
  const snooze = useAtomCommand(serverEnvironment.snoozeReview, { label: "change review" });
  const ideas = useIdeaCommands(props.environmentId);
  const startPractice = usePracticeSession();
  const projects = useProjects().filter(
    (project) => project.environmentId === props.environmentId && !project.archivedAt,
  );
  const [search, setSearch] = useState(
    () => propositions.find((p) => p.id === props.search.idea)?.name ?? "",
  );
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const [revealed, setRevealed] = useState<string | null>(null);
  const [merging, setMerging] = useState<ReadonlyArray<LearningProposition> | null>(null);
  const [atlasPracticing, setAtlasPracticing] = useState(false);

  if (propositions.length === 0 && deleted.length === 0) {
    return (
      <Empty className="flex-1">
        <EmptyHeader>
          <EmptyTitle>Nothing here yet</EmptyTitle>
          <EmptyDescription>
            As the tutor teaches, each session adds the ideas you learned here, with the reasoning
            that connects them.
          </EmptyDescription>
        </EmptyHeader>
      </Empty>
    );
  }

  const view = props.search.view ?? "all";
  const layout = view === "deleted" ? "list" : (props.search.layout ?? "list");
  const sessionsById = new Map(sessions.map((session) => [session.threadId, session]));
  const reviewsById = new Map(reviews.map((review) => [review.propositionId, review]));
  const allDue = dueForReview(propositions, reviews);
  const propositionsById = new Map(propositions.map((entry) => [entry.id, entry]));
  const includedByPropositionId = new Map<
    string,
    Array<{ readonly id: string; readonly name: string }>
  >();
  for (const entry of merged) {
    const list = includedByPropositionId.get(entry.into);
    if (list === undefined) includedByPropositionId.set(entry.into, [entry]);
    else list.push(entry);
  }
  const subjects = projects.filter((project) =>
    propositions.some((proposition) => taughtInSubject(proposition, project.id, sessions)),
  );
  const subject = subjects.length > 1 ? knowledgeSubject(props.search.subject, subjects) : null;
  const subjectPropositions =
    subject === null
      ? propositions
      : propositions.filter((proposition) => taughtInSubject(proposition, subject, sessions));
  const due = allDue.filter((proposition) => taughtInSubject(proposition, subject, sessions));
  const frontier = frontierDueForReview(subjectPropositions, reviews);
  const coveredCount =
    frontier.length > 0 && frontier.length < due.length ? due.length - frontier.length : 0;
  const visible = (view === "due" ? allDue : propositions).filter(
    (proposition) =>
      proposition.id === revealed ||
      (propositionMatches(proposition, search) && taughtInSubject(proposition, subject, sessions)),
  );

  const go = (next: KnowledgeSearch) => {
    setRevealed(null);
    void navigate({ to: "/knowledge", search: next, replace: true });
  };
  const setView = (next: KnowledgeSearch["view"]) =>
    go({
      ...(next === undefined ? {} : { view: next }),
      ...(props.search.subject === undefined ? {} : { subject: props.search.subject }),
      ...(next !== "deleted" && props.search.layout === "atlas" ? { layout: "atlas" } : {}),
    });
  const setSubject = (next: string) =>
    go({
      ...(props.search.view === undefined ? {} : { view: props.search.view }),
      ...(next === ALL_SUBJECTS ? {} : { subject: next }),
      ...(props.search.layout === "atlas" ? { layout: "atlas" } : {}),
    });
  const setLayout = (next: "atlas" | "list") =>
    go({
      ...(props.search.view === undefined ? {} : { view: props.search.view }),
      ...(props.search.subject === undefined ? {} : { subject: props.search.subject }),
      ...(next === "atlas" ? { layout: "atlas" } : {}),
    });

  const toggle = (id: string, checked: boolean) =>
    setSelected((current) => {
      const next = new Set(current);
      if (checked) next.add(id);
      else next.delete(id);
      return next;
    });

  const reveal = (id: string) => {
    flushSync(() => {
      setSearch("");
      setRevealed(id);
    });
    const element = document.getElementById(propositionElementId(id));
    element?.scrollIntoView({ block: "center" });
    element?.focus({ preventScroll: true });
  };

  const selection = propositions.filter((proposition) => selected.has(proposition.id));
  const reviewPool = coveredCount > 0 ? frontier : due;
  const reviewBatch = reviewPool.slice(0, LEARNING_REVIEW_BATCH_SIZE);
  const reviewBarLabel =
    coveredCount > 0
      ? frontier.length > reviewBatch.length
        ? `${reviewBatch.length} of ${frontier.length} frontier checks (covering ${due.length} due ideas)`
        : frontier.length === 1
          ? `1 frontier check covers all ${due.length} due ideas`
          : `${frontier.length} frontier checks cover all ${due.length} due ideas`
      : due.length === 1
        ? "1 idea is due for review"
        : due.length > reviewBatch.length
          ? `${due.length} ideas are due; review the ${reviewBatch.length} you are most likely to forget`
          : `${due.length} ideas are due for review`;
  const reviewProjectId =
    projects.find((project) => project.id === subject)?.id ??
    defaultPracticeProjectId(reviewBatch, sessions);

  const changeSnooze = (propositionId: string, days: number | null) =>
    void snooze({
      environmentId: props.environmentId,
      input: { propositionIds: [propositionId], days },
    });

  const practiceFromAtlas = async (targets: ReadonlyArray<LearningProposition>) => {
    const project =
      projects.find((candidate) => candidate.id === subject) ??
      projects.find((candidate) => candidate.id === defaultPracticeProjectId(targets, sessions)) ??
      projects[0];
    if (project === undefined || targets.length === 0) return;
    setAtlasPracticing(true);
    await startPractice(project, targets, "practice");
    setAtlasPracticing(false);
  };

  const deleteIdea = async (proposition: LearningProposition) => {
    const at = visible.findIndex((entry) => entry.id === proposition.id);
    const neighbour = visible[at + 1] ?? visible[at - 1];
    if (!(await ideas.delete(proposition))) return;
    toggle(proposition.id, false);
    focusElement(neighbour && propositionElementId(neighbour.id));
  };

  const unmergeIdea = async (id: string, keptId: string) => {
    if (await ideas.unmerge(id)) focusElement(propositionElementId(keptId));
  };

  const restoreIdea = async (id: string) => {
    if (await ideas.restore([id])) focusElement(DELETED_TOGGLE_ID);
  };

  const mergeSelection = async (keepId: string) => {
    const keep = propositionsById.get(keepId);
    if (merging === null || keep === undefined) return;
    const mergeIds = merging.flatMap((idea) => (idea.id === keepId ? [] : [idea.id]));
    if (await ideas.merge(keep, mergeIds)) {
      flushSync(() => {
        setMerging(null);
        setSelected(new Set());
      });
      focusElement(propositionElementId(keepId));
    }
  };

  const deletedMatching = deleted.filter((idea) => propositionMatches(idea, search));

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex flex-wrap items-center gap-2 border-b border-border px-4 py-3 sm:px-6">
        <Input
          aria-label="Search knowledge"
          className="max-w-sm flex-1 basis-48"
          placeholder="Search what you've learned"
          size="sm"
          type="search"
          value={search}
          onChange={(event) => {
            setSearch(event.target.value);
            setRevealed(null);
          }}
        />
        {subjects.length > 1 && view !== "deleted" ? (
          <Select
            value={subject ?? ALL_SUBJECTS}
            onValueChange={(value) => {
              if (value !== null) setSubject(value);
            }}
          >
            <SelectTrigger aria-label="Subject" className="w-44" size="sm">
              <SelectValue>
                {subject === null
                  ? "All subjects"
                  : subjects.find((project) => project.id === subject)?.title}
              </SelectValue>
            </SelectTrigger>
            <SelectPopup>
              <SelectItem value={ALL_SUBJECTS}>All subjects</SelectItem>
              {subjects.map((project) => (
                <SelectItem key={project.id} value={project.id}>
                  {project.title}
                </SelectItem>
              ))}
            </SelectPopup>
          </Select>
        ) : null}
        <Button
          id={DUE_TOGGLE_ID}
          size="sm"
          variant={view === "due" ? "secondary" : "outline"}
          aria-pressed={view === "due"}
          onClick={() => setView(view === "due" ? undefined : "due")}
        >
          Due for review ({due.length})
        </Button>
        {deleted.length > 0 || view === "deleted" ? (
          <Button
            id={DELETED_TOGGLE_ID}
            size="sm"
            variant={view === "deleted" ? "secondary" : "outline"}
            aria-pressed={view === "deleted"}
            onClick={() => {
              // Leaving the view with nothing deleted removes this button.
              if (view === "deleted" && deleted.length === 0) focusElement(DUE_TOGGLE_ID);
              setView(view === "deleted" ? undefined : "deleted");
            }}
          >
            Deleted ({deleted.length})
          </Button>
        ) : null}
        {view === "deleted" ? null : (
          <div
            role="group"
            aria-label="Knowledge layout"
            className="ml-auto inline-flex items-center gap-1"
          >
            <Button
              size="sm"
              variant={layout === "list" ? "secondary" : "outline"}
              aria-pressed={layout === "list"}
              onClick={() => setLayout("list")}
            >
              <ListIcon aria-hidden />
              List
            </Button>
            <Button
              size="sm"
              variant={layout === "atlas" ? "secondary" : "outline"}
              aria-pressed={layout === "atlas"}
              onClick={() => setLayout("atlas")}
            >
              <NetworkIcon aria-hidden />
              Atlas
            </Button>
          </div>
        )}
      </div>
      {view === "deleted" ? null : selection.length > 0 ? (
        <PracticeBar
          kind="practice"
          label={`${selection.length} selected`}
          selection={selection}
          projects={projects}
          defaultProjectId={defaultPracticeProjectId(selection, sessions)}
          onDone={() => setSelected(new Set())}
        >
          {selection.length > 1 && ideas.can.merge ? (
            <Button
              size="sm"
              variant="outline"
              disabled={ideas.busy}
              onClick={() => setMerging(selection)}
            >
              Merge
            </Button>
          ) : null}
        </PracticeBar>
      ) : reviewBatch.length > 0 ? (
        <PracticeBar
          kind="review"
          environmentId={props.environmentId}
          label={reviewBarLabel}
          selection={reviewBatch}
          projects={projects}
          defaultProjectId={reviewProjectId}
          onDone={() => setView(undefined)}
        />
      ) : null}
      {view !== "deleted" && layout === "atlas" && visible.length > 0 ? (
        <KnowledgeAtlas
          environmentId={props.environmentId}
          propositions={visible}
          allPropositionsById={propositionsById}
          chains={chains}
          reviewsById={reviewsById}
          sessionsById={sessionsById}
          includedByPropositionId={includedByPropositionId}
          onPractice={(targets) => void practiceFromAtlas(targets)}
          practicing={atlasPracticing}
          canPractice={projects.length > 0}
          onSnooze={changeSnooze}
          busy={ideas.busy}
          onEdit={
            ideas.can.edit ? (idea, name, statement) => ideas.edit(idea, name, statement) : null
          }
          onDelete={ideas.can.delete ? (idea) => void deleteIdea(idea) : null}
          onUnmerge={ideas.can.unmerge ? (id, keptId) => void unmergeIdea(id, keptId) : null}
        />
      ) : (
        <div className="scrollbar-gutter-both min-h-0 flex-1 overflow-y-auto">
          {view === "deleted" ? (
            deletedMatching.length === 0 ? (
              <p className="px-6 py-4 text-muted-foreground text-sm">
                {deleted.length === 0 ? "No deleted ideas." : "No deleted ideas match."}
              </p>
            ) : (
              <ul className="mx-auto flex max-w-3xl flex-col divide-y divide-border px-4 sm:px-6">
                {deletedMatching.map((idea) => (
                  <li key={idea.id} className="flex flex-col gap-1 py-4 text-sm">
                    <span className="font-medium text-foreground">{idea.name}</span>
                    <p className="text-foreground/90">{idea.statement}</p>
                    <p className="flex flex-wrap items-center gap-x-2 text-muted-foreground text-xs">
                      <span>Deleted {shortDate(idea.deletedAt)}</span>
                      {ideas.can.restore ? (
                        <Button
                          size="xs"
                          variant="ghost-muted"
                          aria-label={`Restore ${idea.name}`}
                          disabled={ideas.busy}
                          onClick={() => void restoreIdea(idea.id)}
                        >
                          Restore
                        </Button>
                      ) : null}
                    </p>
                  </li>
                ))}
              </ul>
            )
          ) : visible.length === 0 ? (
            <p className="px-6 py-4 text-muted-foreground text-sm">
              {view === "due" && due.length === 0
                ? "Nothing is due for review. Ideas come back here as their review date arrives."
                : propositions.length === 0
                  ? "No ideas left. Deleted ones can be restored."
                  : "No ideas match."}
            </p>
          ) : (
            <ul className="mx-auto flex max-w-3xl flex-col divide-y divide-border px-4 sm:px-6">
              {visible.map((proposition) => (
                <PropositionRow
                  key={proposition.id}
                  environmentId={props.environmentId}
                  proposition={proposition}
                  chains={chains.filter((chain) => chain.conclusion === proposition.id)}
                  propositionsById={propositionsById}
                  sessionsById={sessionsById}
                  review={reviewsById.get(proposition.id)}
                  included={merged.filter((entry) => entry.into === proposition.id)}
                  onSnooze={(days) => changeSnooze(proposition.id, days)}
                  checked={selected.has(proposition.id)}
                  onCheckedChange={(checked) => toggle(proposition.id, checked)}
                  onReveal={reveal}
                  busy={ideas.busy}
                  onEdit={
                    ideas.can.edit
                      ? (name, statement) => ideas.edit(proposition, name, statement)
                      : null
                  }
                  onDelete={ideas.can.delete ? () => void deleteIdea(proposition) : null}
                  onUnmerge={
                    ideas.can.unmerge ? (id) => void unmergeIdea(id, proposition.id) : null
                  }
                />
              ))}
            </ul>
          )}
        </div>
      )}
      {merging === null ? null : (
        <MergeDialog
          ideas={merging}
          busy={ideas.busy}
          onCancel={() => setMerging(null)}
          onMerge={(keepId) => void mergeSelection(keepId)}
        />
      )}
    </div>
  );
}

export function PropositionRow(props: {
  readonly environmentId: EnvironmentId;
  readonly proposition: LearningProposition;
  readonly chains: LearningKnowledgeView["chains"];
  readonly propositionsById: ReadonlyMap<string, LearningProposition>;
  readonly sessionsById: ReadonlyMap<string, LearningKnowledgeView["sessions"][number]>;
  readonly review: LearningReview | undefined;
  readonly included: ReadonlyArray<{ readonly id: string; readonly name: string }>;
  readonly onSnooze: (days: number | null) => void;
  readonly checked: boolean;
  readonly onCheckedChange: (checked: boolean) => void;
  readonly onReveal: (id: string) => void;
  readonly busy: boolean;
  /** Null when the learner may not make the change. */
  readonly onEdit: ((name: string, statement: string) => Promise<boolean>) | null;
  readonly onDelete: (() => void) | null;
  readonly onUnmerge: ((id: string) => void) | null;
}) {
  const { proposition, onEdit, onDelete, onUnmerge } = props;
  const [editing, setEditing] = useState(false);
  const menuTrigger = useRef<HTMLButtonElement>(null);
  const taughtIn = proposition.sourceThreadIds.flatMap((threadId) => {
    const session = props.sessionsById.get(threadId);
    return session === undefined ? [] : [session];
  });
  const closeEditor = () => {
    flushSync(() => setEditing(false));
    menuTrigger.current?.focus();
  };

  return (
    <li
      id={propositionElementId(proposition.id)}
      tabIndex={-1}
      className="flex gap-3 py-4 outline-none focus-visible:bg-accent/40"
    >
      <Checkbox
        aria-label={`Select ${proposition.name}`}
        className="mt-0.5"
        checked={props.checked}
        onCheckedChange={(checked) => props.onCheckedChange(checked)}
      />
      <div className="flex min-w-0 flex-1 flex-col gap-1 text-sm">
        {editing && onEdit !== null ? (
          <IdeaForm
            name={proposition.name}
            statement={proposition.statement}
            busy={props.busy}
            onCancel={closeEditor}
            onSave={async (name, statement) => {
              if (await onEdit(name, statement)) closeEditor();
            }}
          />
        ) : (
          <>
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-medium break-words text-foreground">{proposition.name}</span>
              {props.review?.isFrontier ? (
                <Badge size="sm" variant="accent">
                  Frontier
                </Badge>
              ) : null}
            </div>
            <p className="break-words text-foreground/90">{proposition.statement}</p>
          </>
        )}
        {props.chains.map((chain) => (
          <p key={chain.id} className="text-muted-foreground">
            Follows from{" "}
            {chain.premises.map((premiseId, index) => (
              <span key={premiseId}>
                {index > 0 ? (index === chain.premises.length - 1 ? " and " : ", ") : null}
                <button
                  type="button"
                  className="text-foreground underline underline-offset-2 hover:text-primary"
                  onClick={() => props.onReveal(premiseId)}
                >
                  {props.propositionsById.get(premiseId)?.name ?? premiseId}
                </button>
              </span>
            ))}
          </p>
        ))}
        {props.included.length > 0 ? (
          <p className="flex flex-wrap items-center gap-x-1 text-muted-foreground text-xs">
            <span>Includes:</span>
            {props.included.map((idea, index) => (
              <span key={idea.id} className="inline-flex items-center gap-1">
                {idea.name}
                {onUnmerge === null ? null : (
                  <Button
                    size="xs"
                    variant="ghost-muted"
                    aria-label={`Unmerge ${idea.name}`}
                    disabled={props.busy}
                    onClick={() => onUnmerge(idea.id)}
                  >
                    Unmerge
                  </Button>
                )}
                {index < props.included.length - 1 ? "," : null}
              </span>
            ))}
          </p>
        ) : null}
        {props.review === undefined ? null : (
          <ReviewStatus review={props.review} onSnooze={props.onSnooze} />
        )}
        {taughtIn.length > 0 ? (
          <p className="text-muted-foreground text-xs">
            Taught in{" "}
            {taughtIn.map((session, index) => (
              <span key={session.threadId}>
                {index > 0 ? ", " : null}
                <Link
                  className="underline underline-offset-2 hover:text-foreground"
                  to="/$environmentId/$threadId"
                  params={{ environmentId: props.environmentId, threadId: session.threadId }}
                >
                  {session.title}
                </Link>
              </span>
            ))}
          </p>
        ) : null}
      </div>
      {onEdit === null && onDelete === null ? null : (
        <Menu>
          <MenuTrigger
            ref={menuTrigger}
            render={
              <Button
                aria-label={`More for ${proposition.name}`}
                className="shrink-0"
                size="icon-xs"
                variant="ghost-muted"
              />
            }
          >
            <EllipsisIcon />
          </MenuTrigger>
          <MenuPopup align="end">
            {onEdit === null ? null : (
              <MenuItem disabled={props.busy} onClick={() => setEditing(true)}>
                Edit
              </MenuItem>
            )}
            {onEdit !== null && onDelete !== null ? <MenuSeparator /> : null}
            {onDelete === null ? null : (
              <MenuItem variant="destructive" disabled={props.busy} onClick={onDelete}>
                Delete
              </MenuItem>
            )}
          </MenuPopup>
        </Menu>
      )}
    </li>
  );
}

function IdeaForm(props: {
  readonly name: string;
  readonly statement: string;
  readonly busy: boolean;
  readonly onCancel: () => void;
  readonly onSave: (name: string, statement: string) => void;
}) {
  const [name, setName] = useState(props.name);
  const [statement, setStatement] = useState(props.statement);
  const trimmedName = name.trim();
  const trimmedStatement = statement.trim();
  const complete = trimmedName !== "" && trimmedStatement !== "";
  return (
    <form
      className="flex flex-col gap-2"
      onSubmit={(event) => {
        event.preventDefault();
        if (!complete || props.busy) return;
        if (trimmedName === props.name && trimmedStatement === props.statement) props.onCancel();
        else props.onSave(trimmedName, trimmedStatement);
      }}
      onKeyDown={(event) => {
        if (event.key !== "Escape" || event.nativeEvent.isComposing) return;
        event.preventDefault();
        props.onCancel();
      }}
    >
      <Input
        autoFocus
        aria-label="Idea name"
        size="sm"
        value={name}
        onChange={(event) => setName(event.target.value)}
      />
      <Textarea
        aria-label="What the idea says"
        size="sm"
        value={statement}
        onChange={(event) => setStatement(event.target.value)}
      />
      <div className="flex gap-2">
        <Button size="sm" type="submit" disabled={!complete || props.busy}>
          {props.busy ? "Saving…" : "Save"}
        </Button>
        <Button size="sm" type="button" variant="ghost" onClick={props.onCancel}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

function MergeDialog(props: {
  readonly ideas: ReadonlyArray<LearningProposition>;
  readonly busy: boolean;
  readonly onCancel: () => void;
  readonly onMerge: (keepId: string) => void;
}) {
  const [keepId, setKeepId] = useState(() => defaultKeepId(props.ideas));
  const keep = props.ideas.find((idea) => idea.id === keepId);
  const others = props.ideas.filter((idea) => idea.id !== keepId).map((idea) => idea.name);
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) props.onCancel();
      }}
    >
      <DialogPopup className="sm:max-w-md">
        <form
          className="flex min-h-0 flex-col"
          onSubmit={(event) => {
            event.preventDefault();
            if (keepId !== null && !props.busy) props.onMerge(keepId);
          }}
        >
          <DialogHeader>
            <DialogTitle>Merge {props.ideas.length} ideas</DialogTitle>
            <DialogDescription>
              Choose the idea to keep. The others become part of it.
            </DialogDescription>
          </DialogHeader>
          <DialogPanel>
            <RadioGroup
              aria-label="Idea to keep"
              value={keepId}
              onValueChange={(value) => setKeepId(String(value))}
            >
              {props.ideas.map((idea) => (
                <label key={idea.id} className="flex items-start gap-2 text-sm">
                  <Radio value={idea.id} className="mt-0.5" />
                  <span className="flex min-w-0 flex-col gap-0.5">
                    <span className="font-medium break-words">{idea.name}</span>
                    <span className="line-clamp-2 break-words text-muted-foreground">
                      {idea.statement}
                    </span>
                  </span>
                </label>
              ))}
            </RadioGroup>
            {keep === undefined ? null : (
              <p className="mt-4 text-muted-foreground text-sm">
                {quoted(others)} will become part of “{keep.name}”, with{" "}
                {others.length === 1 ? "its" : "their"} reviews and sessions. You can unmerge{" "}
                {others.length === 1 ? "it" : "them"} later.
              </p>
            )}
          </DialogPanel>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={props.onCancel}>
              Cancel
            </Button>
            <Button type="submit" disabled={keepId === null || props.busy}>
              {props.busy ? "Merging…" : "Merge"}
            </Button>
          </DialogFooter>
        </form>
      </DialogPopup>
    </Dialog>
  );
}

function ReviewStatus(props: {
  readonly review: LearningReview;
  readonly onSnooze: (days: number | null) => void;
}) {
  const { review } = props;
  const snoozed = review.snoozedUntil !== null && !review.due;
  const implicitBoosts = review.implicitBoosts ?? 0;
  const fragileCount = review.fragilePremiseIds?.length ?? 0;
  const coversCount = review.isFrontier ? (review.coversCount ?? 0) : 0;
  return (
    <p className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-muted-foreground text-xs">
      <span className={review.due ? "font-medium text-foreground" : undefined}>
        {review.due
          ? "Due for review"
          : snoozed
            ? `Snoozed until ${shortDate(review.dueAt)}`
            : `Next review ${shortDate(review.dueAt)}`}
      </span>
      {coversCount > 0 ? (
        <span className="inline-flex items-center gap-1 text-primary">
          <CompassIcon aria-hidden className="size-3" />
          {coversCount === 1 ? "Covers 1 due foundation" : `Covers ${coversCount} due foundations`}
        </span>
      ) : null}
      {implicitBoosts > 0 ? (
        <span className="inline-flex items-center gap-1 text-correct">
          <SparklesIcon aria-hidden className="size-3" />
          {implicitBoosts === 1
            ? "Reinforced via derived ideas"
            : `Reinforced via derived ideas (${implicitBoosts}×)`}
        </span>
      ) : null}
      {fragileCount > 0 ? (
        <span className="inline-flex items-center gap-1 text-warning">
          <AlertTriangleIcon aria-hidden className="size-3" />
          {fragileCount === 1 ? "Shaky foundation" : `Shaky foundation (${fragileCount})`}
        </span>
      ) : null}
      {review.due ? (
        <Button size="xs" variant="ghost-muted" onClick={() => props.onSnooze(SNOOZE_DAYS)}>
          Snooze a week
        </Button>
      ) : snoozed ? (
        <Button size="xs" variant="ghost-muted" onClick={() => props.onSnooze(null)}>
          Unsnooze
        </Button>
      ) : null}
    </p>
  );
}

function PracticeBar(props: {
  readonly kind: PracticeKind;
  readonly environmentId?: EnvironmentId;
  readonly label: string;
  readonly selection: ReadonlyArray<LearningProposition>;
  readonly projects: ReadonlyArray<EnvironmentProject>;
  readonly defaultProjectId: ProjectId | null;
  readonly onDone: () => void;
  readonly children?: ReactNode;
}) {
  const [chosenProjectId, setProjectId] = useState<ProjectId | null>(null);
  const [starting, setStarting] = useState(false);
  const [sprintOpen, setSprintOpen] = useState(false);
  const startPractice = usePracticeSession();
  const project =
    props.projects.find((candidate) => candidate.id === chosenProjectId) ??
    props.projects.find((candidate) => candidate.id === props.defaultProjectId) ??
    props.projects[0];
  const projectId = project?.id ?? null;

  const practice = async () => {
    if (project === undefined) return;
    setStarting(true);
    const started = await startPractice(project, props.selection, props.kind);
    setStarting(false);
    if (started) props.onDone();
  };

  return (
    <div className="flex flex-wrap items-center gap-2 border-b border-border bg-muted/40 px-4 py-2 sm:px-6">
      <span className="text-sm">{props.label}</span>
      {props.projects.length > 1 ? (
        <Select
          value={projectId ?? ""}
          onValueChange={(value) => {
            if (value) setProjectId(value as ProjectId);
          }}
        >
          <SelectTrigger aria-label="Practice in subject" className="w-44" size="sm">
            <SelectValue>{project?.title ?? "Pick a subject"}</SelectValue>
          </SelectTrigger>
          <SelectPopup>
            {props.projects.map((candidate) => (
              <SelectItem key={candidate.id} value={candidate.id}>
                {candidate.title}
              </SelectItem>
            ))}
          </SelectPopup>
        </Select>
      ) : null}
      {props.kind === "review" && props.environmentId !== undefined ? (
        <>
          <Button
            size="sm"
            variant="secondary"
            disabled={starting}
            onClick={() => setSprintOpen(true)}
          >
            <ZapIcon aria-hidden />
            Quick sprint
          </Button>
          <InstantSprintDialog
            open={sprintOpen}
            onOpenChange={setSprintOpen}
            environmentId={props.environmentId}
            project={project}
            propositionIds={props.selection.map((item) => item.id)}
            title={project !== undefined ? `${project.title} sprint` : "Frontier sprint"}
          />
        </>
      ) : null}
      <Button
        size="sm"
        disabled={starting || project === undefined}
        onClick={() => void practice()}
      >
        {starting ? "Starting…" : props.kind === "review" ? "Review" : "Practice"}
      </Button>
      {props.children}
      {props.kind === "practice" ? (
        <Button size="sm" variant="ghost" disabled={starting} onClick={props.onDone}>
          Clear
        </Button>
      ) : null}
    </div>
  );
}
