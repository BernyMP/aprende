import type {
  LearningSequenceBeatResult,
  LearningSequenceView,
  ScopedThreadRef,
} from "@aprende/contracts";
import { useAtom } from "@effect/atom-react";
import { ChevronRightIcon, FlameIcon, PauseIcon } from "lucide-react";
import { type KeyboardEvent, useEffect, useLayoutEffect, useRef, useState } from "react";

import {
  playCelebrationSound,
  playCorrectSound,
  playMistakeSound,
  unlockLearningAudio,
} from "~/learningSounds";
import { cn } from "~/lib/utils";
import { useClientSettings } from "~/hooks/useSettings";
import { serverEnvironment } from "../../state/server";
import { useAtomCommand } from "../../state/use-atom-command";
import ChatMarkdown from "../ChatMarkdown";
import { AnswerOption } from "../ui/answer-option";
import { Button } from "../ui/button";
import { Kbd } from "../ui/kbd";
import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from "../ui/collapsible";
import { Textarea } from "../ui/textarea";
import { Kicker, MissMark, SHEET_CLASS, Tick } from "./Folio";
import { beatAnswer, cardTitle } from "./lesson.logic";
import { attempts, emptySequence, useClearClosedDraft } from "./lessonDraft";
import { LabelMarkdown } from "./QuestionCard";
import { answerKeyIndex, optionLabel } from "./QuestionCard.logic";
import { SendFailure, useSendFailure } from "./SendFailure";
import {
  claimFirstFocusOnLayout,
  exerciseTakesPickKey,
  useArrivingCardFocus,
} from "./waitingCardFocus";

const normalizeAnswer = (text: string) => text.trim().replace(/\s+/g, " ").toLowerCase();

const OPTION_ROW = "flex w-full items-start gap-3 rounded-lg border px-3.5 py-3 text-left text-sm";

type SegmentStatus = "passed" | "missed" | "skipped" | "current" | "ahead";

const beatOutcome = (entry: LearningSequenceBeatResult) =>
  entry.skipped === true ? "skipped" : entry.passed ? "passed" : "missed";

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
            "h-1 flex-1 rounded-xs transition-colors duration-100",
            status === "passed"
              ? "bg-correct-solid"
              : status === "missed"
                ? "bg-wrong-pick-solid"
                : status === "skipped"
                  ? "bg-border-strong"
                  : status === "current"
                    ? "bg-mastery-now"
                    : "bg-mastery-0",
          )}
        />
      ))}
    </div>
  );
}

function ClozePrompt({
  prompt,
  answer,
}: {
  readonly prompt: string;
  readonly answer: string | undefined;
}) {
  const renderMath = useClientSettings((settings) => settings.mathRenderingEnabled);
  // A price such as "$5" has no closing delimiter. Keep actual TeX in one math node.
  const formula = /(?<![\\$])(\${1,2})([^$\n]*___[^$\n]*)\1(?![$\d])/;
  const [before = "", after = ""] = (renderMath ? prompt : prompt.replace(formula, "$2")).split(
    "___",
  );
  if (renderMath && formula.test(prompt)) {
    const fill =
      answer?.replace(/^(\${1,2})(.+)\1$/, "$2").replace(/(?<!\\)([%$])/g, "\\$1") ??
      "\\phantom{00}";
    return (
      <div className="text-prompt" aria-live="polite">
        {answer === undefined && <span className="sr-only">Blank</span>}
        <LabelMarkdown text={`${before}\\boxed{${fill}}${after}`} />
      </div>
    );
  }
  return (
    <div className="text-pretty text-prompt max-sm:text-lg" aria-live="polite">
      <LabelMarkdown text={before} />
      <span
        className={cn(
          "inline-flex min-h-8 min-w-16 items-center justify-center rounded-md px-2 align-middle font-semibold",
          before && "ms-1",
          after && !/^[.,:;!?)]/.test(after) && "me-1",
          answer === undefined
            ? "border border-dashed border-primary/70 bg-primary/10 text-primary"
            : "bg-correct-surface text-correct",
        )}
      >
        {answer === undefined ? (
          <span className="sr-only">Blank</span>
        ) : (
          <LabelMarkdown text={answer} />
        )}
      </span>
      <LabelMarkdown text={after} />
    </div>
  );
}

function countPassStreak(results: ReadonlyArray<LearningSequenceBeatResult>): number {
  let streak = 0;
  for (let index = results.length - 1; index >= 0; index -= 1) {
    if (!results[index]?.passed) break;
    streak += 1;
  }
  return streak;
}

export function SequenceStage(props: {
  readonly sequence: LearningSequenceView;
  readonly threadRef: ScopedThreadRef;
  readonly markdownCwd: string | undefined;
}) {
  const { sequence } = props;
  useClearClosedDraft(props.threadRef, "sequence", sequence);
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
  useArrivingCardFocus(threadId, `${sequence.id}:${currentIndex}`);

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

  // oxlint-disable-next-line aprende/no-unreasoned-state-sync -- after a tap the feedback can push Next under the composer on a small screen
  useLayoutEffect(() => {
    const card = rootRef.current;
    const panel = card?.closest<HTMLElement>("[data-lesson-studio-panel]");
    if (!card || !panel || !card.checkVisibility()) return;
    const bounds = card.getBoundingClientRect();
    const viewport = panel.getBoundingClientRect();
    if (currentResult && bounds.bottom > viewport.bottom) {
      panel.scrollTop += Math.ceil(bounds.bottom - viewport.bottom);
    } else if (!currentResult && currentIndex > 0 && bounds.top < viewport.top) {
      panel.scrollTop -= Math.ceil(viewport.top - bounds.top);
    }
  }, [currentIndex, currentResult]);

  const submitCommand = useAtomCommand(serverEnvironment.submitLearningSequence, {
    label: "submit sequence",
  });
  const send = useSendFailure<{ readonly pausedAtBeat: number | null; readonly note?: string }>();

  const beat = sequence.beats[currentIndex];
  const order = draft.order ?? [];
  const isLastBeat = currentIndex === totalBeats - 1;
  const streak = countPassStreak(results);

  const recordBeatResult = (
    passed: boolean,
    response: string | undefined,
    picked: number | null = null,
    chosenOrder?: readonly number[],
  ) => {
    if (currentResult !== null) return;
    unlockLearningAudio();
    if (passed) {
      const nextStreak = streak + 1;
      if (isLastBeat && results.every((entry) => entry.passed)) playCelebrationSound();
      else playCorrectSound(nextStreak);
    } else {
      playMistakeSound();
    }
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
      order: chosenOrder ?? draft.order,
      selfCheckPending: false,
    });
  };

  const handleSkip = () => {
    if (currentResult !== null || submitting) return;
    const durationMs = Math.max(
      0,
      Math.round(draft.elapsedMs + performance.now() - beatStartedAt.current),
    );
    setDraft({
      ...draft,
      results: [
        ...results,
        { beatIndex: currentIndex, passed: false, skipped: true, attempts: 0, durationMs },
      ],
      picked: null,
      selfCheckPending: false,
    });
  };

  const handleChoicePick = (optionIndex: number) => {
    if ((beat?.kind !== "choice" && beat?.kind !== "cloze") || currentResult !== null || submitting)
      return;
    recordBeatResult(optionIndex === beat.correct, beat.options[optionIndex], optionIndex);
  };

  const toggleOrder = (index: number) => {
    if (beat?.kind !== "order" || currentResult || submitting) return;
    const next = order.includes(index) ? order.filter((item) => item !== index) : [...order, index];
    if (next.length < beat.items.length) {
      setDraft({ ...draft, order: next.length ? next : null });
      return;
    }
    const passed = next.every((item, position) => item === beat.correctOrder[position]);
    recordBeatResult(passed, next.map((item) => beat.items[item]).join(" -> "), null, next);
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
    const sent = { pausedAtBeat, ...(noteText === undefined ? {} : { note: noteText }) };
    const response = await send.attempt(sent, () =>
      submitCommand({
        environmentId: props.threadRef.environmentId,
        input: {
          threadId: props.threadRef.threadId,
          sequenceId: sequence.id,
          results: [...results],
          pausedAtBeat,
          ...(trimmedNote !== undefined && trimmedNote.length > 0 ? { note: trimmedNote } : {}),
        },
      }),
    );
    if (response._tag === "Failure") setSubmitting(false);
    else setDraft(emptySequence);
  };

  const handleKeepGoing = () => {
    if (isLastBeat) setDraft({ ...draft, consecutiveMisses: 0 });
    else advanceToBeat(currentIndex + 1, true);
  };

  const keyboardActive = !submitting && !pauseComposerOpen && beat !== undefined;

  // oxlint-disable-next-line aprende/no-unreasoned-state-sync -- subscribes to window keydown for 0ms keyboard flow (1-6/A-F picks, Enter to advance)
  useEffect(() => {
    if (!keyboardActive) return;
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if (!exerciseTakesPickKey(event, rootRef.current)) return;
      if (currentResult !== null) {
        if (event.key === "Enter" && !twoMissBreak) {
          event.preventDefault();
          if (isLastBeat) void submitTrace(null);
          else advanceToBeat(currentIndex + 1);
        }
        return;
      }
      if ("options" in beat || beat.kind === "order") {
        const index = answerKeyIndex(
          event.key,
          "options" in beat ? beat.options.length : beat.items.length,
        );
        if (index === null) return;
        event.preventDefault();
        if (beat.kind === "order") toggleOrder(index);
        else handleChoicePick(index);
      } else if (beat.kind === "spot_flaw" && /^[1-9]$/.test(event.key)) {
        const index = Number(event.key) - 1;
        if (index < beat.steps.length) {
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
    if (entry !== undefined) return beatOutcome(entry);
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
      data-sequence-shortcuts={keyboardActive && !currentResult ? "" : undefined}
      className={cn(
        SHEET_CLASS,
        "group/answer flex flex-col gap-3 p-3.5 text-sm sm:gap-4 sm:px-6 sm:py-5",
      )}
      aria-label={`Practice: ${cardTitle(sequence.title)}`}
    >
      <header className="flex flex-col gap-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
            <Kicker>
              Question {currentIndex + 1} of {totalBeats}
            </Kicker>
            <h3 className="text-sm font-medium text-muted-foreground max-sm:sr-only">
              {cardTitle(sequence.title)}
            </h3>
          </div>
          <div className="flex items-center gap-2">
            {streak >= 2 ? (
              <span
                key={streak}
                className="inline-flex items-center gap-1 rounded-md border border-correct/30 bg-correct-surface px-2 py-0.5 font-mono font-medium text-correct text-xs tabular-nums animate-streak-pop"
              >
                <FlameIcon className="size-3" aria-hidden />
                {streak} in a row
              </span>
            ) : null}
          </div>
        </div>
        <SequenceProgressBar
          segments={segments}
          label={`Progress: question ${currentIndex + 1} of ${totalBeats}`}
        />
      </header>

      <div
        key={currentIndex}
        className="@container/beat flex flex-col gap-3 animate-exercise-enter"
      >
        {beat.kind === "cloze" ? (
          <ClozePrompt
            prompt={beat.prompt}
            answer={currentResult ? beat.options[beat.correct] : undefined}
          />
        ) : (
          <ChatMarkdown
            text={beat.prompt}
            cwd={props.markdownCwd}
            className="text-foreground text-pretty text-prompt max-sm:text-lg"
          />
        )}

        {beat.kind === "choice" || beat.kind === "cloze" ? (
          <div
            className={cn(
              "grid gap-2",
              beat.options.length % 2 === 0 &&
                beat.options.every((option) => option.length <= 24) &&
                "grid-cols-2",
              beat.options.length % 3 === 0 &&
                beat.options.every((option) => option.length <= 18) &&
                "@min-[32rem]/beat:grid-cols-3",
            )}
            role="radiogroup"
            aria-label="Answer choices"
          >
            {beat.options.map((option, index) => {
              const graded = currentResult !== null;
              const picked = draft.picked === index;
              const isCorrect = index === beat.correct;
              const missed = graded && picked && !isCorrect;
              return (
                <AnswerOption
                  // oxlint-disable-next-line react/no-array-index-key -- choice options never reorder during a beat
                  key={index}
                  role="radio"
                  aria-keyshortcuts={`${optionLabel(index)} ${index + 1}`}
                  aria-checked={picked}
                  disabled={graded || submitting}
                  onClick={() => handleChoicePick(index)}
                  state={!graded ? "neutral" : isCorrect ? "right" : missed ? "miss" : "neutral"}
                  keycap={optionLabel(index)}
                >
                  <LabelMarkdown text={option} />
                </AnswerOption>
              );
            })}
          </div>
        ) : null}

        {beat.kind === "order" ? (
          currentResult === null ? (
            <div role="group" aria-label="Items to order" className="flex flex-col gap-2">
              <p className="text-muted-foreground text-xs">Tap in order. Tap again to undo.</p>
              {beat.items.map((item, index) => {
                const rank = order.indexOf(index);
                return (
                  <AnswerOption
                    // oxlint-disable-next-line react/no-array-index-key -- buttons stay in place as the learner assigns ranks
                    key={index}
                    data-answer-control
                    compact
                    aria-pressed={rank !== -1}
                    aria-keyshortcuts={`${optionLabel(index)} ${index + 1}`}
                    keycap={optionLabel(index)}
                    state={rank === -1 ? "neutral" : "picked"}
                    disabled={submitting}
                    onClick={() => toggleOrder(index)}
                  >
                    <span className="flex items-center justify-between gap-3">
                      <LabelMarkdown text={item} />
                      {rank !== -1 && (
                        <span className="shrink-0 rounded-sm bg-primary px-2 py-0.5 font-mono text-xs tabular-nums text-primary-foreground">
                          <span className="sr-only">Position </span>
                          {rank + 1}
                        </span>
                      )}
                    </span>
                  </AnswerOption>
                );
              })}
            </div>
          ) : (
            <div className="space-y-2">
              <Kicker>Correct order</Kicker>
              <ol aria-label="Correct order" className="flex flex-col gap-1.5">
                {beat.correctOrder.map((item, index) => {
                  const chosen = order.indexOf(item);
                  const missed = !currentResult.skipped && chosen !== index;
                  return (
                    <li
                      key={item}
                      className="flex items-start gap-3 rounded-md border border-border bg-card px-3 py-2.5"
                    >
                      <span className="font-mono text-correct tabular-nums">{index + 1}</span>
                      <div className="min-w-0 flex-1">
                        <LabelMarkdown text={beat.items[item] ?? ""} />
                      </div>
                      {missed && (
                        <span className="font-mono text-xs tabular-nums text-wrong-pick">
                          You chose {chosen + 1}
                        </span>
                      )}
                    </li>
                  );
                })}
              </ol>
            </div>
          )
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
                  aria-keyshortcuts={String(index + 1)}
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
                      Your guess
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
                  className="flex items-start gap-3 rounded-lg border border-border bg-muted/40 px-3.5 py-2.5"
                >
                  <span
                    aria-hidden
                    className="flex size-6 shrink-0 items-center justify-center rounded-sm border border-border bg-card font-medium font-mono text-muted-foreground text-xs tabular-nums"
                  >
                    {index + 1}
                  </span>
                  <div className="min-w-0 flex-1 pt-0.5">
                    <ChatMarkdown text={step} cwd={props.markdownCwd} />
                  </div>
                </li>
              ))}
              <li className="flex items-start gap-3 rounded-lg border border-info/50 bg-card px-3.5 py-3">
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
            <div className="rounded-lg bg-muted px-4 py-3">
              <Kicker className="mb-1">A complete answer</Kicker>
              <ChatMarkdown text={beat.modelAnswer} cwd={props.markdownCwd} />
            </div>
            <div className="rounded-lg border border-border bg-muted/60 px-3 py-2.5">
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
            {(beat.kind === "faded_blank" || beat.kind === "predict") &&
            beat.modelAnswer.trim().length > 0 ? (
              <div className="rounded-lg bg-muted px-4 py-3">
                <Kicker className="mb-1">A complete answer</Kicker>
                <ChatMarkdown text={beat.modelAnswer} cwd={props.markdownCwd} />
              </div>
            ) : null}
            <div
              role="status"
              className={cn(
                "flex items-start gap-3 rounded-lg border px-3 py-2.5",
                currentResult.skipped
                  ? "bg-muted/50"
                  : currentResult.passed
                    ? "border-correct/25 bg-correct-surface/60 animate-enter"
                    : "border-wrong-pick/25 bg-wrong-pick-surface/60 animate-verdict-nudge",
              )}
            >
              <Kicker
                className={cn(
                  "mt-0.5 flex shrink-0 items-center gap-1",
                  !currentResult.skipped &&
                    (currentResult.passed ? "text-correct" : "text-wrong-pick"),
                )}
              >
                {currentResult.skipped ? (
                  <span className="sr-only">Here’s the answer.</span>
                ) : currentResult.passed ? (
                  <>
                    <Tick draw />
                    <span className="sr-only">Right.</span>
                  </>
                ) : (
                  <>
                    <MissMark />
                    <span className="sr-only">Not quite.</span>
                  </>
                )}
                Why
              </Kicker>
              <ChatMarkdown className="min-w-0" text={beat.explanation} cwd={props.markdownCwd} />
            </div>
          </div>
        ) : null}
      </div>

      {twoMissBreak ? (
        <div
          role="status"
          className="flex flex-col gap-3 rounded-lg border border-wrong-pick/45 bg-wrong-pick-surface px-4 py-3"
        >
          <p className="text-foreground text-sm">Want a closer look at this distinction?</p>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="press"
              size="sm"
              disabled={submitting}
              onClick={() => void submitTrace(currentIndex, pauseNote)}
            >
              {submitting ? "Sending…" : "Get a quick contrast"}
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
        <div className="flex flex-col gap-2.5 rounded-lg border border-border bg-muted/40 px-4 py-3">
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
              onClick={() => setDraft({ ...draft, pauseComposerOpen: false, pauseNote: "" })}
            >
              Cancel
            </Button>
          </div>
        </div>
      ) : null}

      <SendFailure
        failed={submitting ? null : send.failed}
        message="That did not reach your tutor. Your answers are still here."
        onRetry={(sent) => void submitTrace(sent.pausedAtBeat, sent.note)}
      />

      <footer className="flex flex-wrap items-center justify-between gap-2 border-border border-t pt-3">
        <Button
          type="button"
          aria-label="Pause & ask tutor"
          variant="ghost-muted"
          size="sm"
          disabled={submitting}
          onClick={() => setDraft({ ...draft, pauseComposerOpen: !pauseComposerOpen })}
        >
          <PauseIcon />
          <span className="max-sm:hidden">Pause &amp; ask tutor</span>
          <span className="sm:hidden">Ask tutor</span>
        </Button>

        {currentResult === null && !selfCheckPending ? (
          <Button
            type="button"
            variant="ghost-muted"
            size="sm"
            disabled={submitting}
            onClick={handleSkip}
          >
            I don't know yet
          </Button>
        ) : null}
        {currentResult !== null && !twoMissBreak && (
          <Button
            type="button"
            variant="press"
            size="lg"
            disabled={submitting}
            aria-keyshortcuts="Enter"
            onClick={() => (isLastBeat ? void submitTrace(null) : advanceToBeat(currentIndex + 1))}
          >
            {submitting ? "Sending…" : isLastBeat ? "Finish" : "Next question"}
            <Kbd aria-hidden className="max-sm:hidden [@media(pointer:coarse)]:hidden">
              ↵
            </Kbd>
          </Button>
        )}
      </footer>
    </section>
  );
}

export function SettledSequence(props: {
  readonly embedded?: boolean;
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
    if (entry !== undefined) return beatOutcome(entry);
    if (sequence.status === "paused" && sequence.pausedAtBeat === index) return "current";
    return "ahead";
  });

  const summaryLine =
    sequence.status === "completed"
      ? `${passedCount} of ${totalBeats} right`
      : sequence.status === "paused"
        ? `Paused at question ${(sequence.pausedAtBeat ?? 0) + 1} of ${totalBeats}`
        : "Replaced before you finished it.";

  return (
    <section
      className={cn(
        !props.embedded && cn(SHEET_CLASS, "px-5 py-4 sm:px-6 sm:py-5"),
        "flex flex-col gap-3.5 text-sm",
        sequence.status === "skipped" && "opacity-60",
      )}
      aria-label={`Practice: ${cardTitle(sequence.title)}`}
    >
      <header className="flex flex-col gap-2">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <Kicker>Practice</Kicker>
          <span className="font-mono font-medium text-foreground text-xs tabular-nums">
            {summaryLine}
          </span>
        </div>
        <SequenceProgressBar segments={segments} label={summaryLine} />
      </header>

      {results.length > 0 && (
        <Collapsible open={reviewOpen} onOpenChange={setReviewOpen}>
          <CollapsibleTrigger className="flex items-center gap-1.5 rounded-sm font-medium text-muted-foreground text-xs outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset">
            <ChevronRightIcon
              aria-hidden
              className={cn(
                "size-3.5 shrink-0 transition-transform duration-150 motion-reduce:transition-none",
                reviewOpen && "rotate-90",
              )}
            />
            Review questions ({results.length})
          </CollapsibleTrigger>
          <CollapsiblePanel>
            <ol className="flex flex-col gap-2.5 pt-3">
              {sequence.beats.map((beat, index) => {
                const entry = resultByIndex.get(index);
                if (!entry) return null;
                const outcome = beatOutcome(entry);
                const answer = beatAnswer(beat);
                return (
                  <li
                    // oxlint-disable-next-line react/no-array-index-key -- sequence beats have fixed order
                    key={index}
                    className="flex items-start gap-3 rounded-lg border border-border bg-muted/40 px-3.5 py-3"
                  >
                    <span
                      aria-hidden
                      className={cn(
                        "mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-full border font-semibold font-ui text-xs tabular-nums",
                        outcome === "passed"
                          ? "border-correct/45 bg-correct-surface text-correct"
                          : outcome === "missed"
                            ? "border-wrong-pick/45 bg-wrong-pick-surface text-wrong-pick"
                            : "border-border bg-card text-muted-foreground",
                      )}
                    >
                      {outcome === "passed" ? (
                        <Tick className="size-3.5" />
                      ) : outcome === "missed" ? (
                        <MissMark className="size-3.5" />
                      ) : (
                        index + 1
                      )}
                    </span>
                    <div className="flex min-w-0 flex-1 flex-col gap-1.5">
                      <div className="font-medium text-foreground">
                        <LabelMarkdown
                          text={
                            beat.kind === "cloze" ? beat.prompt.replace("___", "…") : beat.prompt
                          }
                        />
                      </div>
                      {entry.response &&
                        (outcome !== "passed" ||
                          beat.kind === "predict" ||
                          beat.kind === "faded_blank") && (
                          <p className="text-muted-foreground text-xs">
                            Your answer: {entry.response}
                          </p>
                        )}
                      {answer && (
                        <div className="text-correct">
                          {beat.kind === "spot_flaw"
                            ? null
                            : outcome === "passed"
                              ? "Answer · "
                              : "Correct answer · "}
                          <LabelMarkdown text={answer} />
                        </div>
                      )}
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
      )}
    </section>
  );
}
