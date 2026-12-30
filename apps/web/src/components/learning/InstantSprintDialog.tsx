import type { EnvironmentProject } from "@aprende/client-runtime/state/shell";
import type {
  EnvironmentId,
  LearningSprint,
  LearningSprintCard,
  LearningSprintGrade,
  ProjectId,
} from "@aprende/contracts";
import {
  AlertTriangleIcon,
  CheckIcon,
  FlameIcon,
  SparklesIcon,
  Volume2Icon,
  VolumeXIcon,
  ZapIcon,
} from "lucide-react";
import { useEffect, useEffectEvent, useRef, useState } from "react";

import { updateClientSettings, useClientSettings } from "~/hooks/useSettings";
import {
  playCelebrationSound,
  playCorrectSound,
  playMistakeSound,
  unlockLearningAudio,
} from "~/learningSounds";
import { cn } from "~/lib/utils";
import { serverEnvironment } from "../../state/server";
import { useAtomCommand } from "../../state/use-atom-command";
import { Textarea } from "../ui/textarea";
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
import { reviewSummary } from "./knowledge.logic";
import { readableArithmetic, shortDate } from "./lesson.logic";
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
  readonly nextDueAt: string;
}

const GRADE_OPTIONS: ReadonlyArray<{
  readonly grade: LearningSprintGrade;
  readonly key: string;
  readonly label: string;
}> = [
  { grade: "missed", key: "1", label: "Missed" },
  { grade: "shaky", key: "2", label: "Shaky" },
  { grade: "solid", key: "3", label: "Solid" },
  { grade: "instant", key: "4", label: "Instant" },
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
    label: "build a quick review",
  });
  const gradeSprintCard = useAtomCommand(serverEnvironment.gradeLearningSprintCard, {
    label: "save your review",
    reportFailure: false,
  });
  const startPractice = usePracticeSession();

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [sprint, setSprint] = useState<LearningSprint | null>(null);
  const [index, setIndex] = useState(0);
  const [revealed, setRevealed] = useState(false);
  const [draft, setDraft] = useState("");
  const [saving, setSaving] = useState(false);
  const [saveFailed, setSaveFailed] = useState(false);
  const grading = useRef(false);
  const [graded, setGraded] = useState<ReadonlyArray<GradedEntry>>([]);
  const [relatedIds, setRelatedIds] = useState<ReadonlyArray<string>>([]);
  const [lastBoostNote, setLastBoostNote] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);
  const [startFailed, setStartFailed] = useState(false);
  const soundsEnabled = useClientSettings((settings) => settings.learningSoundsEnabled);
  const toggleSounds = () => {
    const next = !soundsEnabled;
    void updateClientSettings({ learningSoundsEnabled: next });
    if (next) playCorrectSound(1, { force: true });
  };

  const loadReview = useEffectEvent(() =>
    buildSprint({
      environmentId: props.environmentId,
      input: {
        ...(props.projectId !== undefined ? { projectId: props.projectId } : {}),
        ...(props.propositionIds?.length ? { propositionIds: [...props.propositionIds] } : {}),
      },
    }),
  );
  // oxlint-disable-next-line aprende/no-unreasoned-state-sync -- the dialog key defines one review, independent of grade-triggered refreshes
  useEffect(() => {
    let active = true;
    void loadReview().then((result) => {
      if (!active) return;
      setLoading(false);
      if (result._tag === "Success") {
        setSprint(result.value);
      } else {
        setError("Could not load your review.");
      }
    });
    return () => {
      active = false;
    };
  }, []);

  const cards = sprint?.cards ?? [];
  const totalCards = cards.length;
  const done = sprint !== null && !loading && (totalCards === 0 || index >= totalCards);
  const card = !done && index < totalCards ? cards[index] : undefined;
  let streak = 0;
  for (let i = graded.length - 1; i >= 0; i -= 1) {
    const grade = graded[i]?.grade;
    if (grade !== "solid" && grade !== "instant") break;
    streak += 1;
  }

  // Advance only after the grade has changed the learner's review schedule. Keep a rejected
  // grade on this card with both answers visible so it can be retried without guessing again.
  const submitGrade = async (grade: LearningSprintGrade) => {
    if (!card || !revealed || grading.current) return;
    unlockLearningAudio();
    grading.current = true;
    setSaving(true);
    setSaveFailed(false);
    const result = await gradeSprintCard({
      environmentId: props.environmentId,
      input: { propositionId: card.propositionId, grade },
    })
      .catch(() => null)
      .finally(() => {
        grading.current = false;
        setSaving(false);
      });
    if (result?._tag !== "Success") {
      setSaveFailed(true);
      return;
    }
    const isLast = index + 1 >= totalCards;
    if (grade === "solid" || grade === "instant") {
      if (isLast) playCelebrationSound();
      else playCorrectSound(streak + 1);
    } else {
      playMistakeSound();
    }
    setGraded((previous) => [...previous, { card, grade, nextDueAt: result.value.nextDueAt }]);
    setDraft("");
    setRevealed(false);
    setIndex((previous) => previous + 1);
    const premises = result.value.refreshedPremises;
    const count = premises.length;
    setRelatedIds((previous) => [...previous, ...premises.map((entry) => entry.propositionId)]);
    setLastBoostNote(
      count === 0
        ? null
        : count === 1
          ? "Reviewed 1 related idea"
          : `Reviewed ${count} related ideas`,
    );
  };

  // oxlint-disable-next-line aprende/no-unreasoned-state-sync -- binds Space/Enter and 1-4 keyboard shortcuts while a sprint card is active
  useEffect(() => {
    if (loading || done || card === undefined) return;
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey || event.repeat) return;
      if (isEditableTarget(event.target) || isEditableTarget(document.activeElement)) return;
      if (!revealed) {
        if (
          event.target instanceof HTMLElement &&
          event.target.closest("button:not([data-reveal])")
        )
          return;
        if (event.key === " " || event.key === "Enter") {
          event.preventDefault();
          setRevealed(true);
        }
        return;
      }
      const picked = GRADE_OPTIONS.find((option) => option.key === event.key);
      if (picked !== undefined) {
        event.preventDefault();
        void submitGrade(picked.grade);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  });

  const idea = (entry: GradedEntry) => ({
    id: entry.card.propositionId,
    name: entry.card.name,
    statement: entry.card.statement,
  });
  const needsRepair = graded
    .filter((entry) => entry.grade === "missed" || entry.grade === "shaky")
    .map(idea);
  // Practice one idea at a time. If none needs repair, give a less certain
  // recall first use in a new situation. Keep review order as the tie breaker.
  const candidate = graded.find((entry) => entry.grade === "solid") ?? graded[0];
  const recalled =
    needsRepair.length === 0 && candidate && (graded.length === 1 || props.project)
      ? idea(candidate)
      : null;
  const practiceIdeas = recalled ? [recalled] : needsRepair;

  const summary = reviewSummary(
    graded.map((entry) => ({ propositionId: entry.card.propositionId, grade: entry.grade })),
    relatedIds,
  );

  const nextDueAt = graded.map((entry) => entry.nextDueAt).sort()[0];

  const practiceWithTutor = async () => {
    if (props.project === undefined || practiceIdeas.length === 0 || starting) return;
    setStarting(true);
    setStartFailed(false);
    const started = await startPractice(
      props.project,
      practiceIdeas,
      recalled ? "apply" : "repair",
    ).catch(() => false);
    setStarting(false);
    if (started) props.onClose();
    else setStartFailed(true);
  };

  return (
    <>
      <DialogHeader>
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <ZapIcon className="size-4 text-info" aria-hidden />
            <Kicker>Quick review</Kicker>
          </div>
          <Button
            type="button"
            size="icon-xs"
            variant="ghost-muted"
            aria-label={soundsEnabled ? "Mute sound effects" : "Enable sound effects"}
            title={soundsEnabled ? "Mute sound effects" : "Enable sound effects"}
            aria-pressed={soundsEnabled}
            onClick={toggleSounds}
          >
            {soundsEnabled ? <Volume2Icon aria-hidden /> : <VolumeXIcon aria-hidden />}
          </Button>
        </div>
        <DialogTitle>{props.title}</DialogTitle>
        {!done && sprint !== null && totalCards > 0 ? (
          <DialogDescription>
            {sprint.coveredByFrontier > 0
              ? `${totalCards} ${totalCards === 1 ? "check" : "checks"} covering ${sprint.totalDue} due ideas`
              : "Recall the idea first, then compare it with your notes."}
          </DialogDescription>
        ) : null}
      </DialogHeader>

      <DialogPanel>
        {loading ? (
          <p className="text-muted-foreground text-sm">Loading your review…</p>
        ) : error !== null ? (
          <p className="text-destructive text-sm">{error}</p>
        ) : totalCards === 0 ? (
          <div className="flex flex-col gap-2 py-2">
            <p className="font-medium text-foreground text-sm">You’re up to date.</p>
            <p className="text-muted-foreground text-sm">Your next review will appear on Home.</p>
          </div>
        ) : done ? (
          <div className="flex flex-col gap-4 py-1" data-sprint-complete="true">
            <div className="flex items-center gap-2.5">
              <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-correct-surface text-correct">
                <CheckIcon className="size-4" aria-hidden />
              </span>
              <div className="flex flex-col">
                <span className="font-medium text-foreground text-base">Review complete</span>
                <span className="text-muted-foreground text-xs">
                  {summary.recalled === 1
                    ? "Your rating was saved."
                    : `You rated ${summary.recalled} ideas.`}
                  {summary.related > 0
                    ? ` You also reviewed ${summary.related} related ${summary.related === 1 ? "idea" : "ideas"}.`
                    : ""}
                  {nextDueAt ? ` Next review on Home · ${shortDate(nextDueAt)}` : ""}
                </span>
              </div>
            </div>
            {recalled ? (
              <div className="flex flex-col gap-1.5 rounded-xl border border-border bg-muted/20 px-3.5 py-3">
                {graded.length > 1 && <Kicker>Try this one next</Kicker>}
                <h3 className="font-medium text-sm">{recalled.name}</h3>
                <p className="text-sm leading-relaxed">{readableArithmetic(recalled.statement)}</p>
              </div>
            ) : null}
            {startFailed && (
              <p role="alert" className="text-destructive text-sm">
                Your rating is saved. Couldn’t open practice. Try again.
              </p>
            )}
            {needsRepair.length > 0 ? (
              <div className="flex flex-col gap-1.5 rounded-xl border border-border bg-muted/20 px-3.5 py-3">
                <Kicker>{needsRepair.length === 1 ? "Try this again" : "Try these again"}</Kicker>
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
          <div
            key={card.propositionId}
            className="flex flex-col gap-4 animate-exercise-enter"
            data-sprint-card={card.propositionId}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-muted-foreground text-xs">
                Card {index + 1} of {totalCards}
              </span>
              <div className="flex items-center gap-1.5">
                {streak >= 2 ? (
                  <span
                    key={streak}
                    className="inline-flex items-center gap-1 rounded-full bg-correct-surface px-2 py-0.5 font-semibold font-ui text-correct text-xs tabular-nums animate-streak-pop"
                  >
                    <FlameIcon className="size-3" aria-hidden />
                    {streak} in a row
                  </span>
                ) : null}
                {lastBoostNote !== null ? (
                  <span className="inline-flex items-center gap-1 rounded-full bg-correct-surface px-2 py-0.5 text-correct text-xs">
                    <SparklesIcon className="size-3" aria-hidden />
                    {lastBoostNote}
                  </span>
                ) : null}
              </div>
            </div>

            <div className="flex gap-1" role="group" aria-label="Review progress">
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
                    Also reviews {card.coversCount} related{" "}
                    {card.coversCount === 1 ? "idea" : "ideas"}
                  </span>
                ) : null}
                {card.fragilePremiseNames.length > 0 ? (
                  <span className="inline-flex items-center gap-1 rounded-full bg-warning/15 px-2 py-0.5 text-warning text-xs">
                    <AlertTriangleIcon className="size-3" aria-hidden />
                    Worth revisiting: {card.fragilePremiseNames.slice(0, 2).join(", ")}
                  </span>
                ) : null}
              </div>

              <h3 className="type-display text-display-sm text-foreground">{card.name}</h3>

              {!revealed ? (
                <>
                  <p className="text-muted-foreground text-sm">
                    How does it work? Think of a time you’d use it.
                  </p>
                  <Textarea
                    aria-label="Your explanation"
                    size="lg"
                    placeholder="Write it here, or say it out loud…"
                    value={draft}
                    onChange={(event) => setDraft(event.target.value)}
                  />
                </>
              ) : (
                <div className="flex flex-col gap-2.5 border-t border-border/70 pt-3">
                  {draft.trim() && (
                    <>
                      <Kicker>Your explanation</Kicker>
                      <blockquote className="whitespace-pre-wrap wrap-anywhere text-sm">
                        {draft.trim()}
                      </blockquote>
                    </>
                  )}
                  <Kicker className="text-info">From the lesson</Kicker>
                  <p className="text-foreground text-base leading-relaxed">
                    {readableArithmetic(card.statement)}
                  </p>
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
                <span className="text-muted-foreground text-xs">
                  {draft.trim() ? "Only your rating is saved." : "Space or Enter to reveal"}
                </span>
                <Button
                  data-reveal
                  autoFocus
                  variant="press"
                  size="lg"
                  onClick={() => setRevealed(true)}
                >
                  Reveal answer
                </Button>
              </div>
            ) : (
              <div className="flex flex-col gap-2">
                <p className="text-sm font-medium">How much came back to you?</p>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                  {GRADE_OPTIONS.map((option) => (
                    <Button
                      key={option.grade}
                      size="sm"
                      variant="outline"
                      disabled={saving}
                      onClick={() => void submitGrade(option.grade)}
                    >
                      <span className="font-mono text-xs opacity-70">{option.key}</span>
                      {option.label}
                    </Button>
                  ))}
                </div>
                {saveFailed ? (
                  <p role="alert" className="text-sm text-destructive">
                    Your rating didn’t save. Choose it again to retry.
                  </p>
                ) : (
                  <p className="text-muted-foreground text-xs">
                    {saving ? "Saving…" : "Your rating sets the next review."}
                  </p>
                )}
              </div>
            )}
          </div>
        ) : null}
      </DialogPanel>

      <DialogFooter>
        {done && practiceIdeas.length > 0 && props.project !== undefined ? (
          <Button size="sm" disabled={starting} onClick={() => void practiceWithTutor()}>
            {starting
              ? "Starting…"
              : recalled
                ? "Try a new situation"
                : needsRepair.length === 1
                  ? "Practice with your tutor"
                  : `Practice ${needsRepair.length} ideas with your tutor`}
          </Button>
        ) : null}
        <Button
          size="sm"
          variant={done ? "secondary" : "outline"}
          disabled={starting}
          onClick={props.onClose}
        >
          {done ? "Done" : "Close"}
        </Button>
      </DialogFooter>
    </>
  );
}
