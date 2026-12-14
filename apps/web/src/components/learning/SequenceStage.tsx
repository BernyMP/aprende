import type {
  LearningSequenceBeatResult,
  LearningSequenceBeatView,
  LearningSequenceView,
  ScopedThreadRef,
} from "@aprende/contracts";
import { useAtom } from "@effect/atom-react";
import { ArrowDownIcon, ArrowUpIcon, ChevronRightIcon, PauseIcon } from "lucide-react";
import { type KeyboardEvent, useEffect, useLayoutEffect, useRef, useState } from "react";

import { cn } from "~/lib/utils";
import { serverEnvironment } from "../../state/server";
import { useAtomCommand } from "../../state/use-atom-command";
import ChatMarkdown from "../ChatMarkdown";
import { Button } from "../ui/button";
import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from "../ui/collapsible";
import { Textarea } from "../ui/textarea";
import { Kicker, MissMark, SHEET_CLASS, Tick } from "./Folio";
import { lessonDrafts } from "./lessonDraft";
import { LabelMarkdown } from "./QuestionCard";
import { claimFirstFocusOnLayout, exerciseOwnsKey } from "./waitingCardFocus";

const emptySequence = {
  currentIndex: 0,
  results: [] as readonly LearningSequenceBeatResult[],
  consecutiveMisses: 0,
  pauseComposerOpen: false,
  pauseNote: "",
  picked: null as number | null,
  order: null as readonly number[] | null,
  textDraft: "",
  selfCheckPending: false,
  elapsedMs: 0,
};
const attempts = lessonDrafts(emptySequence);

const optionLabel = (index: number) => String.fromCharCode(65 + index);

const normalizeAnswer = (text: string) => text.trim().replace(/\s+/g, " ").toLowerCase();

const initialOrderFor = (beat: LearningSequenceBeatView | undefined): ReadonlyArray<number> =>
  beat?.kind === "order" ? beat.items.map((_, index) => index) : [];

const OPTION_ROW = "flex w-full items-start gap-3 rounded-2xl border px-3.5 py-3 text-left text-sm";

function isEditableElement(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  return target.closest("textarea, input, select, [contenteditable]") !== null;
}

type SegmentStatus = "passed" | "missed" | "current" | "ahead";

function SequenceProgressBar(props: {
  readonly segments: ReadonlyArray<SegmentStatus>;
  readonly label: string;
}) {
  return (
    <div className="flex gap-1.5" role="group" aria-label={props.label}>
      {props.segments.map((status, index) => (
        <span
          // oxlint-disable-next-line react/no-array-index-key -- progress segments match fixed beat positions
          key={index}
          data-beat-status={status}
          className={cn(
            "h-1.5 flex-1 rounded-full transition-colors duration-150",
            status === "passed"
              ? "bg-correct"
              : status === "missed"
                ? "bg-wrong-pick"
                : status === "current"
                  ? "bg-info"
                  : "bg-border",
          )}
        />
      ))}
    </div>
  );
}

function BeatVerdict(props: { readonly passed: boolean }) {
  return (
    <div className="flex items-center gap-2">
      {props.passed ? (
        <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-correct-surface text-correct">
          <Tick className="size-3.5" draw />
        </span>
      ) : (
        <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-wrong-pick-surface text-wrong-pick">
          <MissMark className="size-3.5" />
        </span>
      )}
      <p className="type-display text-display-sm text-foreground">
        {props.passed ? (
          <span className="text-correct italic">Right.</span>
        ) : (
          <span className="text-wrong-pick italic">Not quite.</span>
        )}
      </p>
    </div>
  );
}

export function SequenceStage(props: {
  readonly sequence: LearningSequenceView;
  readonly threadRef: ScopedThreadRef;
  readonly markdownCwd: string | undefined;
}) {
  const { sequence } = props;
  if (sequence.beats.length === 0) return null;

  if (sequence.status === "open") {
    return (
      <OpenSequence
        sequence={sequence}
        threadRef={props.threadRef}
        markdownCwd={props.markdownCwd}
      />
    );
  }

  return <SettledSequence sequence={sequence} markdownCwd={props.markdownCwd} />;
}

function OpenSequence(props: {
  readonly sequence: LearningSequenceView;
  readonly threadRef: ScopedThreadRef;
  readonly markdownCwd: string | undefined;
}) {
  const { sequence } = props;
  const totalBeats = sequence.beats.length;
  const [draft, setDraft] = useAtom(attempts(props.threadRef, sequence.id));
  const {
    currentIndex,
    results,
    consecutiveMisses,
    pauseComposerOpen,
    pauseNote,
    textDraft,
    selfCheckPending,
  } = draft;
  const currentResult = results[currentIndex] ?? null;
  const twoMissBreak = consecutiveMisses >= 2;
  const [submitting, setSubmitting] = useState(false);
  const beatStartedAt = useRef(0);
  const rootRef = useRef<HTMLElement | null>(null);
  const threadId = props.threadRef.threadId;
  const attachRoot = (element: HTMLElement | null) => {
    rootRef.current = element;
    return claimFirstFocusOnLayout(threadId)(element);
  };

  // oxlint-disable-next-line aprende/no-unreasoned-state-sync -- the tutor's duration excludes time in other lessons or hidden views
  useLayoutEffect(() => {
    if (currentResult) return;
    beatStartedAt.current = performance.now();
    return () => {
      const elapsed = performance.now() - beatStartedAt.current;
      setDraft((value) =>
        value.currentIndex === currentIndex && !value.results[currentIndex]
          ? { ...value, elapsedMs: value.elapsedMs + elapsed }
          : value,
      );
    };
  }, [currentIndex, currentResult, setDraft]);

  const submitCommand = useAtomCommand(serverEnvironment.submitLearningSequence, {
    label: "submit sequence",
  });

  const beat = sequence.beats[currentIndex];
  const orderIndices = draft.order ?? initialOrderFor(beat);
  const isLastBeat = currentIndex === totalBeats - 1;

  const recordBeatResult = (
    passed: boolean,
    response: string | undefined,
    picked: number | null = null,
  ) => {
    if (currentResult !== null) return;
    const durationMs = Math.max(
      0,
      Math.round(draft.elapsedMs + performance.now() - beatStartedAt.current),
    );
    const trimmed = response?.trim();
    const entry: LearningSequenceBeatResult = {
      beatIndex: currentIndex,
      passed,
      attempts: 1,
      durationMs,
      ...(trimmed !== undefined && trimmed.length > 0 ? { response: trimmed } : {}),
    };
    setDraft({
      ...draft,
      results: [...results, entry],
      consecutiveMisses: passed ? 0 : consecutiveMisses + 1,
      picked,
      selfCheckPending: false,
    });
  };

  const handleChoicePick = (optionIndex: number) => {
    if (beat?.kind !== "choice" || currentResult !== null || submitting) return;
    recordBeatResult(optionIndex === beat.correct, beat.options[optionIndex], optionIndex);
  };

  const handleMoveOrder = (from: number, to: number) => {
    if (currentResult !== null || submitting) return;
    if (to < 0 || to >= orderIndices.length) return;
    const next = [...orderIndices];
    const [moved] = next.splice(from, 1);
    if (moved === undefined) return;
    next.splice(to, 0, moved);
    setDraft({ ...draft, order: next });
  };

  const handleCheckOrder = () => {
    if (beat?.kind !== "order" || currentResult !== null || submitting) return;
    const passed =
      orderIndices.length === beat.correctOrder.length &&
      orderIndices.every((itemIndex, pos) => itemIndex === beat.correctOrder[pos]);
    const summary = orderIndices.map((itemIndex) => beat.items[itemIndex] ?? "").join(" -> ");
    recordBeatResult(passed, summary);
  };

  const handleFlawPick = (stepIndex: number) => {
    if (beat?.kind !== "spot_flaw" || currentResult !== null || submitting) return;
    recordBeatResult(stepIndex === beat.flawedStep, `Step ${stepIndex + 1}`, stepIndex);
  };

  const handleTextCheck = () => {
    if (
      (beat?.kind !== "faded_blank" && beat?.kind !== "predict") ||
      currentResult !== null ||
      selfCheckPending ||
      submitting
    ) {
      return;
    }
    const trimmed = textDraft.trim();
    if (trimmed.length === 0) return;
    if (beat.accepted.length > 0) {
      const normalized = normalizeAnswer(trimmed);
      const passed = beat.accepted.some((candidate) => normalizeAnswer(candidate) === normalized);
      recordBeatResult(passed, trimmed);
    } else {
      setDraft({ ...draft, selfCheckPending: true });
    }
  };

  const handleSelfCheck = (passed: boolean) => {
    if (!selfCheckPending || currentResult !== null || submitting) return;
    recordBeatResult(passed, textDraft.trim());
  };

  const advanceToBeat = (nextIndex: number, resetMisses = false) => {
    setDraft({
      ...emptySequence,
      currentIndex: nextIndex,
      consecutiveMisses: resetMisses ? 0 : consecutiveMisses,
      results,
      pauseNote,
    });
  };

  const submitTrace = async (pausedAtBeat: number | null, noteText?: string) => {
    if (submitting) return;
    setSubmitting(true);
    const trimmedNote = noteText?.trim();
    const response = await submitCommand({
      environmentId: props.threadRef.environmentId,
      input: {
        threadId: props.threadRef.threadId,
        sequenceId: sequence.id,
        results: [...results],
        pausedAtBeat,
        ...(trimmedNote !== undefined && trimmedNote.length > 0 ? { note: trimmedNote } : {}),
      },
    });
    if (response._tag === "Failure") setSubmitting(false);
    else setDraft(emptySequence);
  };

  const handleKeepGoing = () => {
    if (isLastBeat) setDraft({ ...draft, consecutiveMisses: 0 });
    else advanceToBeat(currentIndex + 1, true);
  };

  const keyboardActive = !submitting && !pauseComposerOpen && beat !== undefined;
  const choiceOptionCount = beat?.kind === "choice" ? beat.options.length : 0;
  const flawStepCount = beat?.kind === "spot_flaw" ? beat.steps.length : 0;

  // oxlint-disable-next-line aprende/no-unreasoned-state-sync -- subscribes to window keydown for 0ms keyboard flow (1-6/A-F picks, Enter to advance)
  useEffect(() => {
    if (!keyboardActive) return;
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey || event.repeat) return;
      if (!exerciseOwnsKey(event, rootRef.current)) return;
      if (isEditableElement(event.target) || isEditableElement(document.activeElement)) return;
      if (currentResult !== null) {
        if (event.key === "Enter" && !twoMissBreak) {
          event.preventDefault();
          if (isLastBeat) void submitTrace(null);
          else advanceToBeat(currentIndex + 1);
        }
        return;
      }
      if (beat.kind === "choice") {
        let index = -1;
        if (/^[1-6]$/.test(event.key)) {
          index = Number(event.key) - 1;
        } else if (/^[a-fA-F]$/.test(event.key)) {
          index = event.key.toUpperCase().charCodeAt(0) - 65;
        }
        if (index >= 0 && index < choiceOptionCount) {
          event.preventDefault();
          handleChoicePick(index);
        }
        return;
      }
      if (beat.kind === "spot_flaw" && /^[1-9]$/.test(event.key)) {
        const index = Number(event.key) - 1;
        if (index >= 0 && index < flawStepCount) {
          event.preventDefault();
          handleFlawPick(index);
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  });

  if (beat === undefined) return null;

  const segments: Array<SegmentStatus> = sequence.beats.map((_, index) => {
    const entry = results[index];
    if (entry !== undefined) return entry.passed ? "passed" : "missed";
    return index === currentIndex ? "current" : "ahead";
  });

  const onTextAreaKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if ((event.metaKey || event.ctrlKey) && event.key === "Enter") {
      event.preventDefault();
      handleTextCheck();
    }
  };

  return (
    <section
      ref={attachRoot}
      data-waiting-card={props.threadRef.threadId}
      className={cn(SHEET_CLASS, "flex flex-col gap-4 px-5 py-4 text-sm sm:px-6 sm:py-5")}
      aria-label={`Sequence: ${sequence.title}`}
    >
      <header className="flex flex-col gap-2.5">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <Kicker>
            Sequence · Beat {currentIndex + 1} of {totalBeats}
          </Kicker>
          {beat.target !== undefined ? (
            <span className="text-muted-foreground text-xs">{beat.target}</span>
          ) : null}
        </div>
        <h3 className="type-display text-balance text-display-sm text-foreground">
          {sequence.title}
        </h3>
        <SequenceProgressBar
          segments={segments}
          label={`Progress: beat ${currentIndex + 1} of ${totalBeats}`}
        />
      </header>

      <div className="flex flex-col gap-3">
        <ChatMarkdown text={beat.prompt} cwd={props.markdownCwd} />

        {beat.kind === "choice" ? (
          <div className="flex flex-col gap-2">
            <div className="flex flex-col gap-2" role="radiogroup" aria-label="Answer choices">
              {beat.options.map((option, index) => {
                const graded = currentResult !== null;
                const picked = draft.picked === index;
                const isCorrect = index === beat.correct;
                const missed = graded && picked && !isCorrect;
                return (
                  <button
                    // oxlint-disable-next-line react/no-array-index-key -- choice options never reorder during a beat
                    key={index}
                    type="button"
                    role="radio"
                    aria-checked={picked}
                    disabled={graded || submitting}
                    onClick={() => handleChoicePick(index)}
                    className={cn(
                      OPTION_ROW,
                      "outline-none transition-[translate,box-shadow,background-color,border-color] duration-100 ease-folio focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset",
                      !graded &&
                        "cursor-pointer bg-card shadow-lip hover:bg-accent active:translate-y-0.5 active:shadow-lip-pressed motion-reduce:active:translate-y-0",
                      graded && isCorrect && "border-correct/45 bg-correct-surface",
                      missed && "border-wrong-pick/45 bg-wrong-pick-surface",
                      graded && !isCorrect && !missed && "border-transparent text-muted-foreground",
                    )}
                  >
                    <span
                      aria-hidden
                      className={cn(
                        "flex size-6 shrink-0 items-center justify-center rounded-lg border font-semibold font-ui text-xs tabular-nums",
                        graded && isCorrect
                          ? "border-correct/45 bg-card text-correct"
                          : missed
                            ? "border-wrong-pick/45 bg-card text-wrong-pick"
                            : "bg-background text-muted-foreground",
                      )}
                    >
                      {graded && isCorrect ? (
                        <Tick className="size-3.5" draw />
                      ) : missed ? (
                        <MissMark className="size-3.5" />
                      ) : (
                        optionLabel(index)
                      )}
                    </span>
                    <span className="min-w-0 flex-1 pt-0.5">
                      <LabelMarkdown text={option} />
                    </span>
                    {graded && picked ? (
                      <span
                        className={cn(
                          "mt-0.5 shrink-0 font-semibold font-ui text-xs",
                          missed ? "text-wrong-pick" : "text-correct",
                        )}
                      >
                        Your pick
                      </span>
                    ) : null}
                    {graded && isCorrect && !picked ? (
                      <span className="mt-0.5 shrink-0 font-semibold font-ui text-correct text-xs">
                        Correct
                      </span>
                    ) : null}
                  </button>
                );
              })}
            </div>
            {currentResult === null ? (
              <p className="text-muted-foreground text-xs max-sm:hidden">
                Press 1 to {beat.options.length} to pick immediately.
              </p>
            ) : null}
          </div>
        ) : null}

        {beat.kind === "order" ? (
          <div className="flex flex-col gap-3">
            <ol className="flex flex-col gap-2" aria-label="Items to order">
              {orderIndices.map((itemIndex, pos) => {
                const graded = currentResult !== null;
                const inPlace = itemIndex === beat.correctOrder[pos];
                return (
                  <li
                    key={itemIndex}
                    className={cn(
                      "flex items-center gap-3 rounded-2xl border px-3.5 py-2.5 text-sm",
                      !graded && "border-border bg-card",
                      graded && inPlace && "border-correct/45 bg-correct-surface",
                      graded && !inPlace && "border-wrong-pick/45 bg-wrong-pick-surface",
                    )}
                  >
                    <span
                      aria-hidden
                      className={cn(
                        "flex size-6 shrink-0 items-center justify-center rounded-full border font-semibold font-ui text-xs tabular-nums",
                        graded && inPlace
                          ? "border-correct/45 bg-card text-correct"
                          : graded && !inPlace
                            ? "border-wrong-pick/45 bg-card text-wrong-pick"
                            : "border-border bg-background text-muted-foreground",
                      )}
                    >
                      {graded && inPlace ? (
                        <Tick className="size-3.5" draw />
                      ) : graded && !inPlace ? (
                        <MissMark className="size-3.5" />
                      ) : (
                        pos + 1
                      )}
                    </span>
                    <div className="min-w-0 flex-1">
                      <LabelMarkdown text={beat.items[itemIndex] ?? ""} />
                    </div>
                    {!graded ? (
                      <div className="flex shrink-0 items-center gap-1">
                        <Button
                          type="button"
                          size="icon-xs"
                          variant="outline"
                          aria-label="Move up"
                          disabled={pos === 0 || submitting}
                          onClick={() => handleMoveOrder(pos, pos - 1)}
                        >
                          <ArrowUpIcon />
                        </Button>
                        <Button
                          type="button"
                          size="icon-xs"
                          variant="outline"
                          aria-label="Move down"
                          disabled={pos === orderIndices.length - 1 || submitting}
                          onClick={() => handleMoveOrder(pos, pos + 1)}
                        >
                          <ArrowDownIcon />
                        </Button>
                      </div>
                    ) : (
                      <span
                        className={cn(
                          "shrink-0 font-semibold font-ui text-xs",
                          inPlace ? "text-correct" : "text-wrong-pick",
                        )}
                      >
                        {inPlace ? "In place" : "Out of order"}
                      </span>
                    )}
                  </li>
                );
              })}
            </ol>
            {currentResult === null ? (
              <div>
                <Button
                  type="button"
                  variant="press"
                  size="sm"
                  disabled={submitting}
                  onClick={handleCheckOrder}
                >
                  Check order
                </Button>
              </div>
            ) : !currentResult.passed ? (
              <div className="rounded-2xl bg-muted px-4 py-3">
                <Kicker className="mb-1.5">Correct order</Kicker>
                <ol className="flex flex-col gap-1 text-foreground text-sm">
                  {beat.correctOrder.map((itemIndex, pos) => (
                    <li key={itemIndex} className="flex gap-2">
                      <span className="text-muted-foreground tabular-nums">{pos + 1}.</span>
                      <LabelMarkdown text={beat.items[itemIndex] ?? ""} />
                    </li>
                  ))}
                </ol>
              </div>
            ) : null}
          </div>
        ) : null}

        {beat.kind === "spot_flaw" ? (
          <div className="flex flex-col gap-2" role="radiogroup" aria-label="Steps">
            {beat.steps.map((step, index) => {
              const graded = currentResult !== null;
              const picked = draft.picked === index;
              const isFlaw = index === beat.flawedStep;
              const wrongPick = graded && picked && !isFlaw;
              return (
                <button
                  // oxlint-disable-next-line react/no-array-index-key -- spot-the-flaw steps never reorder
                  key={index}
                  type="button"
                  role="radio"
                  aria-checked={picked}
                  disabled={graded || submitting}
                  onClick={() => handleFlawPick(index)}
                  className={cn(
                    OPTION_ROW,
                    "outline-none transition-[background-color,border-color] duration-100 ease-folio focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset",
                    !graded && "cursor-pointer border-border bg-card hover:bg-accent",
                    graded && isFlaw && "border-correct/45 bg-correct-surface",
                    wrongPick && "border-wrong-pick/45 bg-wrong-pick-surface",
                    graded && !isFlaw && !wrongPick && "border-transparent text-muted-foreground",
                  )}
                >
                  <span
                    aria-hidden
                    className={cn(
                      "flex size-6 shrink-0 items-center justify-center rounded-full border font-semibold font-ui text-xs tabular-nums",
                      graded && isFlaw
                        ? "border-correct/45 bg-card text-correct"
                        : wrongPick
                          ? "border-wrong-pick/45 bg-card text-wrong-pick"
                          : "border-border bg-background text-muted-foreground",
                    )}
                  >
                    {graded && isFlaw ? (
                      <Tick className="size-3.5" draw />
                    ) : wrongPick ? (
                      <MissMark className="size-3.5" />
                    ) : (
                      index + 1
                    )}
                  </span>
                  <span className="min-w-0 flex-1 pt-0.5">
                    <LabelMarkdown text={step} />
                  </span>
                  {graded && isFlaw ? (
                    <span className="mt-0.5 shrink-0 font-semibold font-ui text-correct text-xs">
                      {picked ? "Spotted flaw" : "Flawed step"}
                    </span>
                  ) : wrongPick ? (
                    <span className="mt-0.5 shrink-0 font-semibold font-ui text-wrong-pick text-xs">
                      Your pick
                    </span>
                  ) : null}
                </button>
              );
            })}
          </div>
        ) : null}

        {beat.kind === "faded_blank" ? (
          <div className="flex flex-col gap-3">
            <ol className="flex flex-col gap-2">
              {beat.given.map((step, index) => (
                <li
                  // oxlint-disable-next-line react/no-array-index-key -- worked steps never reorder
                  key={index}
                  className="flex items-start gap-3 rounded-2xl border border-border bg-muted/40 px-3.5 py-2.5"
                >
                  <span
                    aria-hidden
                    className="flex size-6 shrink-0 items-center justify-center rounded-full border border-border bg-card font-semibold font-ui text-muted-foreground text-xs tabular-nums"
                  >
                    {index + 1}
                  </span>
                  <div className="min-w-0 flex-1 pt-0.5">
                    <ChatMarkdown text={step} cwd={props.markdownCwd} />
                  </div>
                </li>
              ))}
              <li className="flex items-start gap-3 rounded-2xl border border-info/50 bg-card px-3.5 py-3">
                <span
                  aria-hidden
                  className="flex size-6 shrink-0 items-center justify-center rounded-full border border-info/50 bg-info/10 font-semibold font-ui text-info-foreground text-xs tabular-nums"
                >
                  {beat.given.length + 1}
                </span>
                <div className="flex min-w-0 flex-1 flex-col gap-2">
                  <div className="font-medium text-foreground">
                    <LabelMarkdown text={beat.blankPrompt} />
                  </div>
                  {currentResult === null && !selfCheckPending ? (
                    <div className="flex flex-col gap-2">
                      <Textarea
                        size="line"
                        aria-label="Your answer"
                        placeholder="Fill in this step"
                        value={textDraft}
                        onChange={(event) => setDraft({ ...draft, textDraft: event.target.value })}
                        onKeyDown={onTextAreaKeyDown}
                      />
                      <div>
                        <Button
                          type="button"
                          variant="press"
                          size="sm"
                          disabled={textDraft.trim().length === 0 || submitting}
                          onClick={handleTextCheck}
                        >
                          Check
                        </Button>
                      </div>
                    </div>
                  ) : (
                    <blockquote className="whitespace-pre-wrap border-border border-l-2 pl-3 text-foreground">
                      {textDraft.trim()}
                    </blockquote>
                  )}
                </div>
              </li>
            </ol>
          </div>
        ) : null}

        {beat.kind === "predict" ? (
          <div className="flex flex-col gap-2.5">
            {currentResult === null && !selfCheckPending ? (
              <>
                <Textarea
                  size="line"
                  aria-label="Your prediction"
                  placeholder="Write your prediction"
                  value={textDraft}
                  onChange={(event) => setDraft({ ...draft, textDraft: event.target.value })}
                  onKeyDown={onTextAreaKeyDown}
                />
                <div>
                  <Button
                    type="button"
                    variant="press"
                    size="sm"
                    disabled={textDraft.trim().length === 0 || submitting}
                    onClick={handleTextCheck}
                  >
                    Check
                  </Button>
                </div>
              </>
            ) : (
              <blockquote className="whitespace-pre-wrap border-border border-l-2 pl-3 text-foreground">
                {textDraft.trim()}
              </blockquote>
            )}
          </div>
        ) : null}

        {selfCheckPending && (beat.kind === "faded_blank" || beat.kind === "predict") ? (
          <div className="flex flex-col gap-3">
            <div className="rounded-2xl bg-muted px-4 py-3">
              <Kicker className="mb-1">Model answer</Kicker>
              <ChatMarkdown text={beat.modelAnswer} cwd={props.markdownCwd} />
            </div>
            <div className="rounded-2xl bg-muted px-4 py-3">
              <Kicker className="mb-1">Why</Kicker>
              <ChatMarkdown text={beat.explanation} cwd={props.markdownCwd} />
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-muted-foreground text-xs">How did yours match?</span>
              <Button
                type="button"
                variant="press"
                size="sm"
                disabled={submitting}
                onClick={() => handleSelfCheck(true)}
              >
                Got it
              </Button>
              <Button
                type="button"
                variant="press-outline"
                size="sm"
                disabled={submitting}
                onClick={() => handleSelfCheck(false)}
              >
                Missed it
              </Button>
            </div>
          </div>
        ) : null}

        {currentResult !== null ? (
          <div className="flex flex-col gap-3">
            <BeatVerdict passed={currentResult.passed} />
            {(beat.kind === "faded_blank" || beat.kind === "predict") &&
            beat.modelAnswer.trim().length > 0 ? (
              <div className="rounded-2xl bg-muted px-4 py-3">
                <Kicker className="mb-1">Model answer</Kicker>
                <ChatMarkdown text={beat.modelAnswer} cwd={props.markdownCwd} />
              </div>
            ) : null}
            <div className="rounded-2xl bg-muted px-4 py-3">
              <Kicker className="mb-1">Why</Kicker>
              <ChatMarkdown text={beat.explanation} cwd={props.markdownCwd} />
            </div>
          </div>
        ) : null}
      </div>

      {twoMissBreak ? (
        <div
          role="status"
          className="flex flex-col gap-3 rounded-2xl border border-wrong-pick/45 bg-wrong-pick-surface px-4 py-3"
        >
          <p className="text-foreground text-sm">
            Two misses in a row: pause here so the tutor can repair this before moving on.
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="press"
              size="sm"
              disabled={submitting}
              onClick={() => void submitTrace(currentIndex, pauseNote)}
            >
              {submitting ? "Sending…" : "Ask tutor to repair"}
            </Button>
            <Button
              type="button"
              variant="press-outline"
              size="sm"
              disabled={submitting}
              onClick={handleKeepGoing}
            >
              Keep going
            </Button>
          </div>
        </div>
      ) : null}

      {pauseComposerOpen ? (
        <div className="flex flex-col gap-2.5 rounded-2xl border border-border bg-muted/40 px-4 py-3">
          <Textarea
            size="line"
            aria-label="Question for the tutor"
            placeholder="Ask a question (optional)"
            value={pauseNote}
            onChange={(event) => setDraft({ ...draft, pauseNote: event.target.value })}
          />
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="press"
              size="sm"
              disabled={submitting}
              onClick={() => void submitTrace(currentIndex, pauseNote)}
            >
              {submitting ? "Sending…" : "Send to tutor"}
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={submitting}
              onClick={() => setDraft({ ...draft, pauseComposerOpen: false })}
            >
              Cancel
            </Button>
          </div>
        </div>
      ) : null}

      <footer className="flex flex-wrap items-center justify-between gap-2 border-border border-t pt-3">
        <Button
          type="button"
          variant="ghost-muted"
          size="sm"
          disabled={submitting}
          onClick={() => setDraft({ ...draft, pauseComposerOpen: !pauseComposerOpen })}
        >
          <PauseIcon />
          Pause &amp; ask tutor
        </Button>

        {currentResult !== null && !twoMissBreak ? (
          isLastBeat ? (
            <Button
              type="button"
              variant="press"
              size="sm"
              disabled={submitting}
              onClick={() => void submitTrace(null)}
            >
              {submitting ? "Finishing…" : "Finish sequence"}
            </Button>
          ) : (
            <Button
              type="button"
              variant="press"
              size="sm"
              disabled={submitting}
              onClick={() => advanceToBeat(currentIndex + 1)}
            >
              Next beat
            </Button>
          )
        ) : null}
      </footer>
    </section>
  );
}

function SettledSequence(props: {
  readonly sequence: LearningSequenceView;
  readonly markdownCwd: string | undefined;
}) {
  const { sequence } = props;
  const [reviewOpen, setReviewOpen] = useState(false);
  const totalBeats = sequence.beats.length;
  const results = sequence.results ?? [];
  const resultByIndex = new Map(results.map((entry) => [entry.beatIndex, entry]));
  const passedCount = results.filter((entry) => entry.passed).length;

  const segments: Array<SegmentStatus> = sequence.beats.map((_, index) => {
    const entry = resultByIndex.get(index);
    if (entry !== undefined) return entry.passed ? "passed" : "missed";
    if (sequence.status === "paused" && sequence.pausedAtBeat === index) return "current";
    return "ahead";
  });

  const summaryLine =
    sequence.status === "completed"
      ? `${passedCount} of ${totalBeats} right`
      : sequence.status === "paused"
        ? `Paused at beat ${(sequence.pausedAtBeat ?? 0) + 1} of ${totalBeats}`
        : "Replaced before you finished it.";

  return (
    <section
      className={cn(
        SHEET_CLASS,
        "flex flex-col gap-3.5 px-5 py-4 text-sm sm:px-6 sm:py-5",
        sequence.status === "skipped" && "opacity-60",
      )}
      aria-label={`Sequence: ${sequence.title}`}
    >
      <header className="flex flex-col gap-2">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <Kicker>Sequence</Kicker>
          <span className="font-medium text-foreground text-xs tabular-nums">{summaryLine}</span>
        </div>
        <h3 className="type-display text-balance text-display-sm text-foreground">
          {sequence.title}
        </h3>
        <SequenceProgressBar segments={segments} label={summaryLine} />
      </header>

      <Collapsible open={reviewOpen} onOpenChange={setReviewOpen}>
        <CollapsibleTrigger className="flex items-center gap-1.5 rounded-sm font-medium text-muted-foreground text-xs outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset">
          <ChevronRightIcon
            aria-hidden
            className={cn(
              "size-3.5 shrink-0 transition-transform duration-150 motion-reduce:transition-none",
              reviewOpen && "rotate-90",
            )}
          />
          Review beats ({totalBeats})
        </CollapsibleTrigger>
        <CollapsiblePanel>
          <ol className="flex flex-col gap-2.5 pt-3">
            {sequence.beats.map((beat, index) => {
              const entry = resultByIndex.get(index);
              return (
                <li
                  // oxlint-disable-next-line react/no-array-index-key -- sequence beats have fixed order
                  key={index}
                  className="flex items-start gap-3 rounded-2xl border border-border bg-muted/40 px-3.5 py-3"
                >
                  <span
                    aria-hidden
                    className={cn(
                      "mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-full border font-semibold font-ui text-xs tabular-nums",
                      entry?.passed === true
                        ? "border-correct/45 bg-correct-surface text-correct"
                        : entry?.passed === false
                          ? "border-wrong-pick/45 bg-wrong-pick-surface text-wrong-pick"
                          : "border-border bg-card text-muted-foreground",
                    )}
                  >
                    {entry?.passed === true ? (
                      <Tick className="size-3.5" />
                    ) : entry?.passed === false ? (
                      <MissMark className="size-3.5" />
                    ) : (
                      index + 1
                    )}
                  </span>
                  <div className="flex min-w-0 flex-1 flex-col gap-1.5">
                    <div className="font-medium text-foreground">
                      <LabelMarkdown text={beat.prompt} />
                    </div>
                    {entry?.response !== undefined ? (
                      <p className="text-muted-foreground text-xs">Your answer: {entry.response}</p>
                    ) : null}
                    <div className="text-muted-foreground">
                      <ChatMarkdown text={beat.explanation} cwd={props.markdownCwd} />
                    </div>
                  </div>
                </li>
              );
            })}
          </ol>
        </CollapsiblePanel>
      </Collapsible>
    </section>
  );
}
