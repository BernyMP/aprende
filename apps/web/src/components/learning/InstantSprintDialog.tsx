import type { EnvironmentProject } from "@aprende/client-runtime/state/shell";
import type {
  EnvironmentId,
  LearningSprint,
  LearningSprintCard,
  LearningSprintGrade,
  ProjectId,
} from "@aprende/contracts";
import { AlertTriangleIcon, CheckIcon, SparklesIcon, ZapIcon } from "lucide-react";
import { useEffect, useState } from "react";

import { cn } from "~/lib/utils";
import { serverEnvironment } from "../../state/server";
import { useAtomCommand } from "../../state/use-atom-command";
import { Button } from "../ui/button";
import {
  Dialog,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
} from "../ui/dialog";
import { Kicker } from "./Folio";
import { usePracticeSession } from "./usePracticeSession";

export interface InstantSprintDialogProps {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly environmentId: EnvironmentId;
  readonly title: string;
  readonly project?: EnvironmentProject | undefined;
  readonly projectId?: ProjectId | undefined;
  readonly propositionIds?: ReadonlyArray<string> | undefined;
}

interface GradedEntry {
  readonly card: LearningSprintCard;
  readonly grade: LearningSprintGrade;
}

const GRADE_OPTIONS: ReadonlyArray<{
  readonly grade: LearningSprintGrade;
  readonly key: string;
  readonly label: string;
  readonly variant: "outline" | "secondary" | "default";
}> = [
  { grade: "missed", key: "1", label: "Missed", variant: "outline" },
  { grade: "shaky", key: "2", label: "Shaky", variant: "outline" },
  { grade: "solid", key: "3", label: "Solid", variant: "secondary" },
  { grade: "instant", key: "4", label: "Instant", variant: "default" },
];

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  return target.closest("textarea, input, select, [contenteditable]") !== null;
}

/**
 * Zero-wait spaced-review sprint backed directly by SQLite FSRS + FIRe, with 1-keystroke
 * self-grading and 1-click tutor handoff for any missed ideas.
 */
export function InstantSprintDialog(props: InstantSprintDialogProps) {
  return (
    <Dialog open={props.open} onOpenChange={props.onOpenChange}>
      <DialogPopup>
        {props.open ? (
          <InstantSprintBody
            environmentId={props.environmentId}
            title={props.title}
            project={props.project}
            projectId={props.projectId}
            propositionIds={props.propositionIds}
            onClose={() => props.onOpenChange(false)}
          />
        ) : null}
      </DialogPopup>
    </Dialog>
  );
}

function InstantSprintBody(props: {
  readonly environmentId: EnvironmentId;
  readonly title: string;
  readonly project?: EnvironmentProject | undefined;
  readonly projectId?: ProjectId | undefined;
  readonly propositionIds?: ReadonlyArray<string> | undefined;
  readonly onClose: () => void;
}) {
  const buildSprint = useAtomCommand(serverEnvironment.buildLearningSprint, {
    label: "build instant sprint",
  });
  const gradeSprintCard = useAtomCommand(serverEnvironment.gradeLearningSprintCard, {
    label: "grade sprint card",
  });
  const startPractice = usePracticeSession();

  // What to review is fixed when the dialog opens. Grading makes ideas leave the caller's due
  // list, and following that list would rebuild the queue and lose the learner's place.
  const [request] = useState(() => ({
    environmentId: props.environmentId,
    input: {
      ...(props.projectId !== undefined ? { projectId: props.projectId } : {}),
      ...(props.propositionIds !== undefined && props.propositionIds.length > 0
        ? { propositionIds: [...props.propositionIds] }
        : {}),
    },
  }));
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [sprint, setSprint] = useState<LearningSprint | null>(null);
  const [index, setIndex] = useState(0);
  const [revealed, setRevealed] = useState(false);
  const [graded, setGraded] = useState<ReadonlyArray<GradedEntry>>([]);
  const [refreshedCount, setRefreshedCount] = useState(0);
  const [lastBoostNote, setLastBoostNote] = useState<string | null>(null);
  const [repairing, setRepairing] = useState(false);

  // oxlint-disable-next-line aprende/no-unreasoned-state-sync -- asks the server for the review queue once, when the dialog opens
  useEffect(() => {
    let active = true;
    void buildSprint(request).then((result) => {
      if (!active) return;
      setLoading(false);
      if (result._tag === "Success") {
        setSprint(result.value);
      } else {
        setError("Could not load your frontier sprint.");
      }
    });
    return () => {
      active = false;
    };
    // oxlint-disable-next-line react/exhaustive-effect-dependencies -- the command can be a new function each render, and the queue is built once per open
  }, [request]);

  const cards = sprint?.cards ?? [];
  const totalCards = cards.length;
  const done = sprint !== null && !loading && (totalCards === 0 || index >= totalCards);
  const card = !done && index < totalCards ? cards[index] : undefined;

  const submitGrade = (grade: LearningSprintGrade) => {
    if (card === undefined) return;
    const currentCard = card;
    setGraded((previous) => [...previous, { card: currentCard, grade }]);
    setRevealed(false);
    setIndex((previous) => previous + 1);
    setLastBoostNote(null);

    void gradeSprintCard({
      environmentId: props.environmentId,
      input: { propositionId: currentCard.propositionId, grade },
    }).then((result) => {
      if (result._tag !== "Success") return;
      const premiseCount = result.value.refreshedPremises.length;
      if (premiseCount > 0) {
        setRefreshedCount((previous) => previous + premiseCount);
        setLastBoostNote(
          premiseCount === 1
            ? "FIRe refreshed 1 underlying premise"
            : `FIRe refreshed ${premiseCount} underlying premises`,
        );
      }
    });
  };

  // oxlint-disable-next-line aprende/no-unreasoned-state-sync -- binds Space/Enter and 1-4 keyboard shortcuts while a sprint card is active
  useEffect(() => {
    if (loading || done || card === undefined) return;
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey || event.repeat) return;
      if (isEditableTarget(event.target) || isEditableTarget(document.activeElement)) return;
      if (!revealed) {
        if (event.key === " " || event.key === "Enter") {
          event.preventDefault();
          setRevealed(true);
        }
        return;
      }
      const picked = GRADE_OPTIONS.find((option) => option.key === event.key);
      if (picked !== undefined) {
        event.preventDefault();
        submitGrade(picked.grade);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  });

  const needsRepair = graded
    .filter((entry) => entry.grade === "missed" || entry.grade === "shaky")
    .map((entry) => ({
      id: entry.card.propositionId,
      name: entry.card.name,
      statement: entry.card.statement,
    }));

  const solidCount = graded.filter(
    (entry) => entry.grade === "solid" || entry.grade === "instant",
  ).length;
  const totalIdeasRefreshed = solidCount + refreshedCount;

  const repairWithTutor = async () => {
    if (props.project === undefined || needsRepair.length === 0) return;
    setRepairing(true);
    const started = await startPractice(props.project, needsRepair, "review");
    setRepairing(false);
    if (started) props.onClose();
  };

  return (
    <>
      <DialogHeader>
        <div className="flex items-center gap-2">
          <ZapIcon className="size-4 text-info" aria-hidden />
          <Kicker>Quick sprint · 0ms</Kicker>
        </div>
        <DialogTitle>{props.title}</DialogTitle>
        {sprint !== null && totalCards > 0 ? (
          <DialogDescription>
            {sprint.coveredByFrontier > 0
              ? `${totalCards} frontier ${totalCards === 1 ? "check" : "checks"} covering ${sprint.totalDue} due ideas`
              : `${totalCards} ${totalCards === 1 ? "idea" : "ideas"} ready for instant recall`}
          </DialogDescription>
        ) : null}
      </DialogHeader>

      <DialogPanel>
        {loading ? (
          <p className="text-muted-foreground text-sm">Loading frontier cards…</p>
        ) : error !== null ? (
          <p className="text-destructive text-sm">{error}</p>
        ) : totalCards === 0 ? (
          <div className="flex flex-col gap-2 py-2">
            <p className="font-medium text-foreground text-sm">Everything here is sharp.</p>
            <p className="text-muted-foreground text-sm">
              No ideas are due for review right now. Come back when your next review window opens.
            </p>
          </div>
        ) : done ? (
          <div className="flex flex-col gap-4 py-1" data-sprint-complete="true">
            <div className="flex items-center gap-2.5">
              <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-correct-surface text-correct">
                <CheckIcon className="size-4" aria-hidden />
              </span>
              <div className="flex flex-col">
                <span className="font-medium text-foreground text-base">Sprint complete</span>
                <span className="text-muted-foreground text-xs">
                  {solidCount} of {graded.length} recalled cleanly
                  {refreshedCount > 0 ? ` · +${refreshedCount} underlying premises boosted` : ""}
                </span>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              <div className="rounded-xl border border-border bg-muted/30 px-3.5 py-2.5">
                <p className="text-muted-foreground text-xs">Ideas kept sharp</p>
                <p className="font-semibold text-foreground text-lg">{totalIdeasRefreshed}</p>
              </div>
              <div className="rounded-xl border border-border bg-muted/30 px-3.5 py-2.5">
                <p className="text-muted-foreground text-xs">Needs repair</p>
                <p className="font-semibold text-foreground text-lg">{needsRepair.length}</p>
              </div>
            </div>
            {needsRepair.length > 0 ? (
              <div className="flex flex-col gap-1.5 rounded-xl border border-border bg-muted/20 px-3.5 py-3">
                <Kicker>Flagged for repair</Kicker>
                <ul className="flex flex-col gap-1 text-sm">
                  {needsRepair.map((item) => (
                    <li key={item.id} className="text-foreground">
                      {item.name}
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
          </div>
        ) : card !== undefined ? (
          <div className="flex flex-col gap-4" data-sprint-card={card.propositionId}>
            <div className="flex items-center justify-between gap-2">
              <span className="text-muted-foreground text-xs">
                Card {index + 1} of {totalCards}
              </span>
              {lastBoostNote !== null ? (
                <span className="inline-flex items-center gap-1 rounded-full bg-correct-surface px-2 py-0.5 text-correct text-xs">
                  <SparklesIcon className="size-3" aria-hidden />
                  {lastBoostNote}
                </span>
              ) : null}
            </div>

            <div className="flex gap-1" role="group" aria-label="Sprint progress">
              {cards.map((entry, entryIndex) => {
                const past = graded[entryIndex];
                const state =
                  past !== undefined
                    ? past.grade === "missed" || past.grade === "shaky"
                      ? "missed"
                      : "passed"
                    : entryIndex === index
                      ? "current"
                      : "ahead";
                return (
                  <span
                    key={entry.propositionId}
                    className={cn(
                      "h-1.5 flex-1 rounded-full transition-colors duration-150",
                      state === "passed"
                        ? "bg-correct"
                        : state === "missed"
                          ? "bg-wrong-pick"
                          : state === "current"
                            ? "bg-info"
                            : "bg-border",
                    )}
                  />
                );
              })}
            </div>

            <div className="flex flex-col gap-2.5 rounded-2xl border border-border bg-card px-4 py-4">
              <div className="flex flex-wrap items-center gap-1.5">
                {card.coversCount > 0 ? (
                  <span className="inline-flex items-center gap-1 rounded-full border border-border bg-muted/50 px-2 py-0.5 text-muted-foreground text-xs">
                    Refreshes +{card.coversCount} {card.coversCount === 1 ? "premise" : "premises"}
                  </span>
                ) : null}
                {card.fragilePremiseNames.length > 0 ? (
                  <span className="inline-flex items-center gap-1 rounded-full bg-warning/15 px-2 py-0.5 text-warning text-xs">
                    <AlertTriangleIcon className="size-3" aria-hidden />
                    Shaky foundation: {card.fragilePremiseNames.slice(0, 2).join(", ")}
                  </span>
                ) : null}
              </div>

              <h3 className="type-display text-display-sm text-foreground">{card.name}</h3>

              {!revealed ? (
                <p className="text-muted-foreground text-sm">
                  Recall the core rule and why it holds, then reveal to check yourself.
                </p>
              ) : (
                <div className="flex flex-col gap-2.5 border-t border-border/70 pt-3">
                  <p className="text-foreground text-sm leading-relaxed">{card.statement}</p>
                  {card.coversNames.length > 0 ? (
                    <p className="text-muted-foreground text-xs">
                      Also refreshes: {card.coversNames.join(", ")}
                    </p>
                  ) : null}
                </div>
              )}
            </div>

            {!revealed ? (
              <div className="flex items-center justify-between gap-2">
                <span className="text-muted-foreground text-xs">Press Space or Enter</span>
                <Button autoFocus size="sm" onClick={() => setRevealed(true)}>
                  Reveal answer
                </Button>
              </div>
            ) : (
              <div className="flex flex-col gap-2">
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                  {GRADE_OPTIONS.map((option) => (
                    <Button
                      key={option.grade}
                      size="sm"
                      variant={option.variant}
                      onClick={() => submitGrade(option.grade)}
                    >
                      <span className="font-mono text-xs opacity-70">{option.key}</span>
                      {option.label}
                    </Button>
                  ))}
                </div>
                <p className="text-muted-foreground text-xs">
                  Press 1 to 4 for instant grading and automatic FIRe refresh.
                </p>
              </div>
            )}
          </div>
        ) : null}
      </DialogPanel>

      <DialogFooter>
        {done && needsRepair.length > 0 && props.project !== undefined ? (
          <Button size="sm" disabled={repairing} onClick={() => void repairWithTutor()}>
            {repairing ? "Starting…" : `Repair with tutor (${needsRepair.length})`}
          </Button>
        ) : null}
        <Button size="sm" variant={done ? "secondary" : "outline"} onClick={props.onClose}>
          {done ? "Done" : "Close"}
        </Button>
      </DialogFooter>
    </>
  );
}
