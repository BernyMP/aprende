import {
  type ChatImageAttachment,
  type EnvironmentId,
  isIndependentApplication,
  LEARNING_CHECK_TIMEOUT_SECONDS,
  type LearningCheckOutcome,
  type LearningCheckRun,
  type LearningProblemView,
  type LearningProblemWorkspace,
  type ScopedThreadRef,
} from "@aprende/contracts";
import { useAtom, useAtomValue } from "@effect/atom-react";
import { FolderOpenIcon, PencilLineIcon, PlayIcon, SquareTerminalIcon } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";

import { playCelebrationSound, playMistakeSound, unlockLearningAudio } from "~/learningSounds";
import { cn } from "~/lib/utils";
import { useRightPanelStore } from "~/rightPanelStore";
import { projectEnvironment } from "~/state/projects";
import { formatEnvironmentQueryError } from "~/state/query";
import { serverEnvironment } from "../../state/server";
import { useAtomCommand } from "../../state/use-atom-command";
import ChatMarkdown from "../ChatMarkdown";
import type { ExpandedImagePreview } from "../chat/ExpandedImagePreview";
import { flushFileSaveFolder } from "../files/fileSaveSessions";
import { toastManager } from "../ui/toast";
import { Badge } from "../ui/badge";
import { readableArithmetic } from "./lesson.logic";
import { Button } from "../ui/button";
import { Textarea } from "../ui/textarea";
import { CritiqueOpen, CritiqueReviewed } from "./CritiqueProblem";
import { FadedWorkedProblem } from "./FadedWorkedProblem";
import {
  EMPTY_DRAFT,
  lastRuns,
  useClearClosedDraft,
  workDrafts,
  type WorkDraft,
} from "./lessonDraft";
import { HandedInPicture } from "./HandedInPicture";
import { LabProblem, LabSubmitted } from "./LabProblem";
import { MatchGraded, MatchOpen } from "./MatchProblem";
import { DRAWING_WORDING } from "./practiceCanvas.logic";
import { practiceCanvasTarget } from "./practiceCanvasSketch";
import { SendFailure, useSendFailure } from "./SendFailure";
import { handInSketch } from "./sketchHandIn";
import { fadedBlankCount, toggleCritiqueStep } from "./ProblemCard.logic";
import { LabelMarkdown } from "./QuestionCard";
import { TaskPrompt, SubmitKeys } from "./TaskPrompt";
import { useArrivingCardFocus, waitingCardProps } from "./waitingCardFocus";
import { SHEET_CLASS } from "./Folio";

const MODE_LABEL: Record<LearningProblemView["mode"], string> = {
  recall: "From memory",
  discriminate: "Spot the difference",
  compose: "Use what you learned",
};

const OUTCOME = {
  solved: { label: "Solved", variant: "accent" },
  partial: { label: "Partly there", variant: "secondary" },
  missed: { label: "Missed", variant: "secondary" },
} as const;

// Problems submitted during this page session: play verdict sound once when concluded.
const submittedProblemPending = new Set<string>();
const concludedSoundPlayed = new Set<string>();

function playConcludedProblemSound(problem: LearningProblemView): void {
  if (problem.status !== "concluded" || problem.conclusion === null) return;
  if (!submittedProblemPending.has(problem.id)) return;
  submittedProblemPending.delete(problem.id);
  if (concludedSoundPlayed.has(problem.id)) return;
  concludedSoundPlayed.add(problem.id);
  if (problem.conclusion.outcome === "solved") playCelebrationSound();
  else if (!problem.attempt?.gaveUp) playMistakeSound();
}

/** Plays one-shot verdict audio once for a freshly submitted problem, wherever its verdict mounts. */
export function useConcludedProblemSound(problem: LearningProblemView): boolean {
  const conclusion = problem.conclusion;
  const freshReveal =
    problem.status === "concluded" &&
    conclusion !== null &&
    submittedProblemPending.has(problem.id);
  // oxlint-disable-next-line aprende/no-unreasoned-state-sync -- plays one-shot Web Audio verdict sound once when a freshly submitted problem concludes
  useEffect(() => {
    playConcludedProblemSound(problem);
  }, [problem]);
  return freshReveal;
}

/** Consumes verdict sounds from the live thread record even if a promoted card replaces the concluded one immediately. */
export function useConcludedProblemSounds(
  problems: ReadonlyArray<LearningProblemView> | undefined,
): void {
  // oxlint-disable-next-line aprende/no-unreasoned-state-sync -- plays one-shot Web Audio verdict sound once when any freshly submitted problem concludes
  useEffect(() => {
    if (!problems) return;
    for (const problem of problems) playConcludedProblemSound(problem);
  }, [problems]);
}

export function ProblemCard(props: {
  readonly problem: LearningProblemView;
  readonly reviewOnly?: boolean;
  readonly threadRef: ScopedThreadRef;
  readonly markdownCwd: string | undefined;
  /** Set on the newest concluded problem when the learner can ask for another. */
  readonly onNextProblem: (() => Promise<void>) | undefined;
  readonly onImageExpand?: ((preview: ExpandedImagePreview) => void) | undefined;
}) {
  const { problem } = props;
  useClearClosedDraft(props.threadRef, "problem", problem);
  const lab = problem.lab ?? null;
  const faded = problem.faded ?? null;
  const critique = problem.critique ?? null;
  // Set when a match is submitted with focus in this card: the open card, Submit included, goes
  // away, so the graded outcome takes focus when it mounts.
  const outcomeFocus = useRef(false);
  const holdOutcomeFocus = (hold: boolean) => {
    outcomeFocus.current = hold;
  };
  const takeOutcomeFocus = () => {
    const held = outcomeFocus.current;
    outcomeFocus.current = false;
    return held;
  };
  return (
    <section
      className={cn(
        !props.reviewOnly && SHEET_CLASS,
        props.reviewOnly ? "" : "p-4 sm:px-6 sm:py-5",
        problem.status === "skipped" && "opacity-60",
      )}
      aria-label="Practice problem"
      data-problem={problem.id}
    >
      <TaskPrompt
        label={MODE_LABEL[problem.mode]}
        active={problem.status === "open"}
        detail={
          problem.retestOf !== null ? (
            <Badge size="sm" variant="accent">
              Fresh try
            </Badge>
          ) : null
        }
        prompt={readableArithmetic(problem.statement)}
        cwd={props.markdownCwd}
      />
      {problem.workspace !== null && !props.reviewOnly ? (
        <Workspace
          problem={problem}
          workspace={problem.workspace}
          threadRef={props.threadRef}
          cwd={props.markdownCwd}
        />
      ) : null}
      {lab !== null && !props.reviewOnly ? (
        <ProblemLab problem={problem} lab={lab} threadRef={props.threadRef} />
      ) : null}
      {problem.status === "open" ? (
        <OpenProblem
          problem={problem}
          threadRef={props.threadRef}
          markdownCwd={props.markdownCwd}
          holdOutcomeFocus={holdOutcomeFocus}
        />
      ) : problem.status === "submitted" ? (
        <div className="mt-3 flex flex-col gap-3 text-sm">
          <SubmittedWork
            problem={problem}
            environmentId={props.threadRef.environmentId}
            markdownCwd={props.markdownCwd}
            onImageExpand={props.onImageExpand}
          />
          <p className="text-muted-foreground">Your work is saved.</p>
        </div>
      ) : problem.status === "concluded" ? (
        <ConcludedProblem
          problem={problem}
          environmentId={props.threadRef.environmentId}
          onImageExpand={props.onImageExpand}
          markdownCwd={props.markdownCwd}
          onNextProblem={props.onNextProblem}
          takeOutcomeFocus={takeOutcomeFocus}
        />
      ) : (
        <div className="mt-3 flex flex-col gap-2 text-sm">
          <Parts problem={problem} answers={undefined} />
          {problem.match !== null ? (
            <MatchGraded problemId={problem.id} match={problem.match} submitted={undefined} />
          ) : null}
          {faded !== null ? (
            <FadedWorkedProblem
              problemId={problem.id}
              faded={faded}
              answers={undefined}
              markdownCwd={props.markdownCwd}
            />
          ) : null}
          {critique !== null ? (
            <CritiqueReviewed
              critique={critique}
              pickedSteps={undefined}
              pickedCorrect={null}
              gaveUp={false}
            />
          ) : null}
          <p className="text-muted-foreground">Replaced before you submitted it.</p>
        </div>
      )}
    </section>
  );
}

/** A problem's parts: a field each while it is open, then what was handed in for each. */
function Parts(props: {
  readonly problem: LearningProblemView;
  readonly answers: ReadonlyArray<string> | undefined;
  readonly onChange?: (answers: ReadonlyArray<string>) => void;
}) {
  const { problem, answers, onChange } = props;
  if (problem.parts.length === 0) return null;
  return (
    <ol className="flex flex-col gap-3 text-sm">
      {problem.parts.map((part, index) => {
        const labelId = `${problem.id}-part-${index}`;
        const answer = answers?.[index] ?? "";
        return (
          // Parts never reorder, so the position names one.
          // oxlint-disable-next-line react/no-array-index-key
          <li key={index} className="flex flex-col gap-1.5">
            <div id={labelId} className="flex gap-2">
              <span className="text-muted-foreground tabular-nums">{index + 1}.</span>
              <LabelMarkdown text={part} />
            </div>
            {onChange !== undefined ? (
              <Textarea
                aria-labelledby={labelId}
                size="line"
                value={answer}
                onChange={(event) =>
                  onChange(
                    problem.parts.map((_, at) =>
                      at === index ? event.target.value : (answers?.[at] ?? ""),
                    ),
                  )
                }
              />
            ) : answers !== undefined ? (
              <blockquote className="whitespace-pre-wrap border-l-2 pl-3">
                {answer.length > 0 ? (
                  answer
                ) : (
                  <span className="text-muted-foreground">Left blank</span>
                )}
              </blockquote>
            ) : null}
          </li>
        );
      })}
    </ol>
  );
}

function HintList(props: {
  readonly hints: ReadonlyArray<string>;
  readonly markdownCwd: string | undefined;
}) {
  if (props.hints.length === 0) return null;
  return (
    <ol aria-live="polite" className="flex flex-col gap-1.5 text-sm">
      {props.hints.map((hint, index) => (
        // Hints never reorder, so the position names one.
        // oxlint-disable-next-line react/no-array-index-key
        <li key={index} className="rounded-lg border bg-muted/40 px-3 py-2">
          <span className="font-medium text-muted-foreground text-xs">Hint {index + 1}</span>
          <ChatMarkdown text={readableArithmetic(hint)} cwd={props.markdownCwd} />
        </li>
      ))}
    </ol>
  );
}

const checkLabel = (check: LearningCheckOutcome) =>
  check.timedOut
    ? { label: `Stopped after ${LEARNING_CHECK_TIMEOUT_SECONDS} s`, variant: "warning" as const }
    : check.exitCode === null
      ? { label: "Could not run", variant: "error" as const }
      : check.exitCode === 0
        ? { label: "Passed", variant: "accent" as const }
        : { label: `Failed with exit code ${check.exitCode}`, variant: "secondary" as const };

/** Saves open edits in the practice folder, so a run or a submit sees what the learner sees. */
const saveWorkspace = async (
  threadRef: ScopedThreadRef,
  cwd: string | undefined,
  workspace: LearningProblemWorkspace | null,
) => {
  if (cwd === undefined || workspace === null) return true;
  const saved = await flushFileSaveFolder({
    environmentId: threadRef.environmentId,
    cwd,
    folder: workspace.folder,
    files: workspace.files,
  });
  if (!saved)
    toastManager.add({
      type: "error",
      title: "Your changes are not saved",
      description: `Save your files in ${workspace.folder}, then try again.`,
    });
  return saved;
};

function Workspace(props: {
  readonly problem: LearningProblemView;
  readonly workspace: LearningProblemWorkspace;
  readonly threadRef: ScopedThreadRef;
  readonly cwd: string | undefined;
}) {
  const { problem, workspace, threadRef } = props;
  const [run, setRun] = useAtom(lastRuns(threadRef, problem.id));
  const [running, setRunning] = useState(false);
  const canRun = useAtomValue(
    serverEnvironment.runLearningCheck.permissionAtom(threadRef.environmentId),
  );
  const runCheck = useAtomCommand(serverEnvironment.runLearningCheck, { label: "run the check" });
  const check = useSendFailure<null>();
  const canOpenTerminal = useAtomValue(
    serverEnvironment.openPracticeTerminal.permissionAtom(threadRef.environmentId),
  );
  const first = workspace.files[0];

  const runIt = async () => {
    if (running) return;
    setRunning(true);
    if (!(await saveWorkspace(threadRef, props.cwd, workspace))) {
      setRunning(false);
      return;
    }
    const result = await check.attempt(null, () =>
      runCheck({
        environmentId: threadRef.environmentId,
        input: { threadId: threadRef.threadId, problemId: problem.id },
      }),
    );
    setRunning(false);
    if (result._tag !== "Success") return;
    setRun(result.value);
  };

  return (
    <div className="mt-3 flex flex-col gap-2 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <Button
          size="sm"
          variant="outline"
          onClick={() =>
            useRightPanelStore
              .getState()
              .openFile(
                threadRef,
                first === undefined ? workspace.folder : `${workspace.folder}/${first}`,
              )
          }
        >
          <FolderOpenIcon />
          Open {workspace.folder}
        </Button>
        <Button
          size="sm"
          variant="outline"
          disabled={canOpenTerminal === false}
          onClick={() =>
            useRightPanelStore.getState().openPracticeTerminal(threadRef, {
              threadId: threadRef.threadId,
              problemId: problem.id,
              folder: workspace.folder,
            })
          }
        >
          <SquareTerminalIcon />
          Terminal
        </Button>
        {workspace.checkCommand !== null ? (
          <Button
            size="sm"
            variant="outline"
            disabled={running || canRun === false}
            onClick={() => void runIt()}
          >
            <PlayIcon />
            {running ? "Running…" : "Run check"}
          </Button>
        ) : null}
      </div>
      {workspace.checkCommand !== null ? (
        <p className="text-muted-foreground text-xs">
          The check runs <code>{workspace.checkCommand}</code> on your computer, as your own
          terminal would.
        </p>
      ) : null}
      <SendFailure
        failed={running ? null : check.failed}
        message="The check did not run. Your files are as you left them."
        onRetry={() => void runIt()}
      />
      {run !== null ? <CheckOutput run={run} /> : null}
    </div>
  );
}

function CheckOutput(props: { readonly run: LearningCheckRun }) {
  const { run } = props;
  const status = checkLabel(run);
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-center gap-2">
        <Badge size="sm" variant={status.variant}>
          {status.label}
        </Badge>
        {run.truncated ? (
          <span className="text-muted-foreground text-xs">Output cut to fit.</span>
        ) : null}
      </div>
      <pre
        aria-label="Check output"
        className="max-h-64 overflow-auto whitespace-pre-wrap rounded-lg border bg-muted/40 px-3 py-2 font-mono text-xs"
      >
        {run.output.length > 0 ? run.output : "No output."}
      </pre>
    </div>
  );
}

function ProblemLab(props: {
  readonly problem: LearningProblemView;
  readonly lab: NonNullable<LearningProblemView["lab"]>;
  readonly threadRef: ScopedThreadRef;
}) {
  const { problem, lab, threadRef } = props;
  const [draft, setDraft] = useAtom(workDrafts(threadRef, problem.id));
  return (
    <LabProblem
      lab={lab}
      environmentId={threadRef.environmentId}
      threadRef={threadRef}
      locked={problem.status !== "open"}
      liveState={problem.attempt?.lab ?? draft.lab}
      onLabState={
        problem.status === "open"
          ? (next) => setDraft((current) => ({ ...current, lab: next }))
          : undefined
      }
    />
  );
}

function OpenProblem(props: {
  readonly problem: LearningProblemView;
  readonly threadRef: ScopedThreadRef;
  readonly markdownCwd: string | undefined;
  readonly holdOutcomeFocus: (hold: boolean) => void;
}) {
  const { problem } = props;
  const [draft, setDraftState] = useAtom(workDrafts(props.threadRef, problem.id));
  const [pending, setPending] = useState(false);
  const [revealing, setRevealing] = useState(false);
  const revealHint = useAtomCommand(serverEnvironment.revealLearningHint, {
    label: "reveal hint",
  });
  const submitSolution = useAtomCommand(serverEnvironment.submitLearningSolution, {
    label: "submit your work",
  });
  const submitDrawing = useAtomCommand(serverEnvironment.submitLearningSolution, {
    label: "submit your drawing",
    reportFailure: false,
  });
  const send = useSendFailure<{ readonly gaveUp: boolean }>();
  const hint = useSendFailure<null>();
  const canDraw = useAtomValue(
    projectEnvironment.writeFile.permissionAtom(props.threadRef.environmentId),
  );
  const [confirmExample, setConfirmExample] = useState(false);
  const actions = useRef<HTMLDivElement>(null);
  const confirmation = useRef<HTMLDivElement>(null);
  const requestedHint = useRef<number | null>(null);
  // Only move on a local request. A background refresh or an old hint should never take
  // the learner away from a part of the problem they are reading.
  // oxlint-disable-next-line aprende/no-unreasoned-state-sync -- keep newly expanded answer controls inside the lesson scroll area
  useLayoutEffect(() => {
    const added = requestedHint.current !== null && problem.hintsUsed > requestedHint.current;
    if (!added && !confirmExample) return;
    if (added) requestedHint.current = null;
    const row = actions.current;
    if (!row) return;
    const target = confirmExample ? confirmation.current : row.closest("form");
    target?.scrollIntoView({ block: "nearest", inline: "nearest" });
    if (!confirmExample) row.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [problem.hintsUsed, confirmExample]);
  const [canvasError, setCanvasError] = useState<string | null>(null);
  const setDraft = (patch: Partial<WorkDraft> | ((current: WorkDraft) => Partial<WorkDraft>)) => {
    setConfirmExample(false);
    setDraftState((current) => ({
      ...current,
      ...(typeof patch === "function" ? patch(current) : patch),
    }));
  };
  const target = { threadId: props.threadRef.threadId, problemId: problem.id };

  const showHint = async () => {
    if (revealing) return;
    setRevealing(true);
    requestedHint.current = problem.hintsUsed;
    const result = await hint.attempt(null, () =>
      revealHint({ environmentId: props.threadRef.environmentId, input: target }),
    );
    if (result._tag === "Failure") requestedHint.current = null;
    setRevealing(false);
  };

  const coding = problem.workspace !== null;
  useArrivingCardFocus(props.threadRef.threadId, coding ? null : problem.id);
  const { match, canvas } = problem;
  const lab = problem.lab ?? null;
  const faded = problem.faded ?? null;
  const critique = problem.critique ?? null;
  const hasParts = problem.parts.length > 0;
  const answers = problem.parts.map((_, index) => draft.answers[index] ?? "");
  const picks = match?.items.map((_, index) => draft.picks[index]) ?? [];
  const unanswered = picks.filter((pick) => pick === undefined).length;
  const fadedCount = faded !== null ? fadedBlankCount(faded) : 0;
  const fadedAnswers = Array.from(
    { length: fadedCount },
    (_, index) => draft.fadedAnswers[index] ?? "",
  );
  const critiqueSteps = draft.critiqueSteps;
  const hasWork =
    canvas !== null
      ? true
      : match !== null
        ? unanswered === 0
        : lab !== null
          ? draft.lab !== null || draft.text.trim().length > 0
          : faded !== null
            ? fadedAnswers.some((answer) => answer.trim().length > 0)
            : critique !== null
              ? critiqueSteps.length > 0 && draft.text.trim().length > 0
              : hasParts
                ? answers.some((answer) => answer.trim().length > 0)
                : draft.text.trim().length > 0;
  const submitCanvasWork = async (gaveUp: boolean) => {
    if (canvas === null) return;
    unlockLearningAudio();
    const { environmentId } = props.threadRef;
    const cwd = props.markdownCwd;
    if (cwd === undefined && !gaveUp) {
      setCanvasError("Open the goal's folder to hand in a drawing.");
      return;
    }
    const handIn = async (canvasImage: ChatImageAttachment | undefined) => {
      submittedProblemPending.add(problem.id);
      const result = await submitDrawing({
        environmentId,
        input: { ...target, gaveUp, ...(canvasImage === undefined ? {} : { canvasImage }) },
      });
      if (result._tag !== "Success") submittedProblemPending.delete(problem.id);
      return result._tag === "Success" ? null : formatEnvironmentQueryError(result.cause);
    };
    setCanvasError(null);
    setPending(true);
    const problemText =
      cwd === undefined
        ? await handIn(undefined)
        : await handInSketch(
            { environmentId, cwd, relativePath: canvas.sketch },
            {
              anyway: gaveUp,
              blank: gaveUp ? null : "Open the canvas and draw your answer first.",
              wording: DRAWING_WORDING,
              submit: handIn,
            },
          );
    setPending(false);
    setCanvasError(problemText);
  };

  const submit = async (gaveUp: boolean) => {
    if (pending) return;
    unlockLearningAudio();
    if (canvas !== null) return submitCanvasWork(gaveUp);
    // Before Submit disables and drops focus; the graded view can arrive before the result.
    if (
      match !== null &&
      document.activeElement?.closest(`[data-problem="${CSS.escape(problem.id)}"]`)
    )
      props.holdOutcomeFocus(true);
    setPending(true);
    if (!gaveUp && !(await saveWorkspace(props.threadRef, props.markdownCwd, problem.workspace))) {
      setPending(false);
      return;
    }
    submittedProblemPending.add(problem.id);
    const input = {
      ...target,
      gaveUp,
      ...(match !== null
        ? gaveUp
          ? {}
          : { picks: picks.map((pick) => (pick === "dontKnow" ? null : (pick ?? null))) }
        : lab !== null
          ? {
              ...(draft.lab !== null ? { lab: draft.lab } : {}),
              ...(draft.text.trim() ? { text: draft.text } : {}),
            }
          : faded !== null
            ? { fadedAnswers }
            : critique !== null
              ? gaveUp
                ? {
                    ...(critiqueSteps.length > 0 ? { critiqueSteps } : {}),
                    ...(draft.text.trim() ? { text: draft.text } : {}),
                  }
                : { critiqueSteps, text: draft.text }
              : hasParts
                ? { answers }
                : draft.text.trim()
                  ? { text: draft.text }
                  : {}),
    };
    const result = await send.attempt({ gaveUp }, () =>
      submitSolution({ environmentId: props.threadRef.environmentId, input }),
    );
    if (result._tag === "Failure") {
      submittedProblemPending.delete(problem.id);
      props.holdOutcomeFocus(false);
      setPending(false);
    } else setDraftState(EMPTY_DRAFT);
  };

  const hintsLeft = problem.hintCount - problem.hintsUsed;

  return (
    <form
      className="mt-3 flex flex-col gap-3"
      // A code workspace has no answer field here, so first focus stays where it was.
      {...(coding ? {} : waitingCardProps(props.threadRef.threadId))}
      onSubmit={(event) => {
        event.preventDefault();
        void submit(false);
      }}
    >
      <HintList hints={problem.hints} markdownCwd={props.markdownCwd} />
      {canvas !== null ? (
        <div>
          <Button
            size="sm"
            type="button"
            variant="outline"
            data-answer-control
            disabled={canDraw === false}
            onClick={() =>
              useRightPanelStore.getState().openPracticeCanvas(props.threadRef, {
                threadId: props.threadRef.threadId,
                ...practiceCanvasTarget.problem(problem.id, canvas.sketch),
              })
            }
          >
            <PencilLineIcon />
            Open canvas
          </Button>
        </div>
      ) : coding ? null : match !== null ? (
        <MatchOpen
          problemId={problem.id}
          match={match}
          picks={picks}
          onPick={(index, pick) =>
            setDraft((current) => ({
              picks: match.items.map((_, at) => (at === index ? pick : current.picks[at])),
            }))
          }
        />
      ) : lab !== null ? (
        <Textarea
          aria-label="Observation note"
          size="line"
          placeholder="Optional note on what you observed"
          value={draft.text}
          onChange={(event) => setDraft({ text: event.target.value })}
        />
      ) : faded !== null ? (
        <FadedWorkedProblem
          problemId={problem.id}
          faded={faded}
          answers={fadedAnswers}
          markdownCwd={props.markdownCwd}
          onChange={(next) => setDraft({ fadedAnswers: next })}
        />
      ) : critique !== null ? (
        <CritiqueOpen
          critique={critique}
          selectedSteps={critiqueSteps}
          explanation={draft.text}
          onToggleStep={(index) =>
            setDraft((current) => ({
              critiqueSteps: toggleCritiqueStep(
                current.critiqueSteps,
                index,
                critique.allowMultiple,
              ),
            }))
          }
          onExplanationChange={(next) => setDraft({ text: next })}
        />
      ) : hasParts ? (
        <Parts
          problem={problem}
          answers={answers}
          onChange={(next) => setDraft({ answers: next })}
        />
      ) : (
        <Textarea
          aria-label="Your work"
          size="lg"
          placeholder="Show how you’d work it out…"
          value={draft.text}
          onChange={(event) => setDraft({ text: event.target.value })}
        />
      )}
      <div ref={actions} className="flex flex-wrap items-center gap-2 pt-1">
        <Button
          variant="press"
          size="xl"
          className="min-w-28"
          type="submit"
          aria-keyshortcuts="Control+Enter Meta+Enter"
          disabled={(!coding && !hasWork) || pending}
        >
          {pending && (problem.workspace?.checkCommand ?? null) !== null
            ? "Running the check…"
            : pending && canvas !== null
              ? "Sending your drawing…"
              : "Submit"}
        </Button>
        {unanswered > 0 ? (
          <span className="text-muted-foreground text-xs">Answer {unanswered} more to submit</span>
        ) : null}
        {hintsLeft > 0 && (
          <Button
            size="sm"
            type="button"
            variant="outline"
            disabled={revealing || pending}
            onClick={() => void showHint()}
          >
            {problem.hintsUsed > 0 ? "Another hint" : "Get a hint"}
          </Button>
        )}
        <Button
          size="sm"
          type="button"
          variant="ghost"
          disabled={pending}
          onClick={() => {
            if (
              draft.text.trim() ||
              draft.lab ||
              answers.some((answer) => answer.trim()) ||
              picks.some((pick) => pick !== undefined) ||
              fadedAnswers.some((answer) => answer.trim()) ||
              critiqueSteps.length
            )
              setConfirmExample(true);
            else void submit(true);
          }}
        >
          Show me how
        </Button>
        {!coding && !canvas && !match ? <SubmitKeys /> : null}
      </div>
      {confirmExample && (
        <div
          className="flex flex-wrap items-center gap-2 rounded-xl bg-muted px-4 py-3 text-sm"
          ref={confirmation}
          role="group"
          aria-label="End this attempt"
        >
          <p className="basis-full">
            Seeing the solution ends this attempt. You can try another problem afterward.
          </p>
          <Button
            size="sm"
            variant="outline"
            type="button"
            onClick={() => setConfirmExample(false)}
          >
            Keep working
          </Button>
          <Button
            size="sm"
            variant="ghost"
            type="button"
            disabled={pending}
            onClick={() => void submit(true)}
          >
            See solution
          </Button>
        </div>
      )}
      {problem.mode === "compose" && problem.hintsUsed > 0 && (
        <p className="text-sm text-muted-foreground">
          You’re practicing with a hint. You can try a fresh problem on your own afterward.
        </p>
      )}
      <SendFailure
        failed={pending ? null : send.failed}
        message="That did not reach your tutor. Your work is still here."
        onRetry={(sent) => void submit(sent.gaveUp)}
      />
      <SendFailure
        failed={revealing ? null : hint.failed}
        message="The hint did not load."
        onRetry={() => void showHint()}
      />
      {canvasError !== null ? (
        <p role="alert" className="text-destructive text-sm">
          {canvasError}
        </p>
      ) : null}
    </form>
  );
}

export function SubmittedWork(props: {
  readonly problem: LearningProblemView;
  readonly environmentId: EnvironmentId;
  readonly markdownCwd: string | undefined;
  readonly onImageExpand: ((preview: ExpandedImagePreview) => void) | undefined;
}) {
  const attempt = props.problem.attempt;
  if (attempt === null) return null;
  const faded = props.problem.faded ?? null;
  const critique = props.problem.critique ?? null;
  return (
    <>
      {attempt.drawing !== undefined ? (
        <HandedInPicture
          picture={attempt.drawing}
          name="Your drawing"
          environmentId={props.environmentId}
          onImageExpand={props.onImageExpand}
        />
      ) : null}
      <Parts problem={props.problem} answers={attempt.answers ?? []} />
      {props.problem.match !== null ? (
        <MatchGraded
          problemId={props.problem.id}
          match={props.problem.match}
          submitted={attempt.picks ?? []}
        />
      ) : null}
      {attempt.lab !== undefined ? <LabSubmitted lab={attempt.lab} /> : null}
      {faded !== null ? (
        <FadedWorkedProblem
          problemId={props.problem.id}
          faded={faded}
          answers={attempt.fadedAnswers ?? []}
          markdownCwd={props.markdownCwd}
        />
      ) : null}
      {critique !== null ? (
        <CritiqueReviewed
          critique={critique}
          pickedSteps={attempt.critiqueSteps ?? []}
          pickedCorrect={critique.pickedCorrect ?? attempt.critiqueCorrect ?? null}
          gaveUp={attempt.gaveUp}
        />
      ) : null}
      {attempt.text !== undefined ? (
        <div className="rounded-xl bg-muted/50 px-4 py-3">
          <p className="mb-1 font-medium text-muted-foreground text-xs">Your answer</p>
          <blockquote className="whitespace-pre-wrap leading-relaxed wrap-anywhere">
            {attempt.text}
          </blockquote>
        </div>
      ) : null}
      <p className="text-muted-foreground">
        {[
          attempt.gaveUp ? "You ended this attempt early." : null,
          attempt.check === undefined
            ? null
            : `Check on submit: ${checkLabel(attempt.check).label}.`,
          props.problem.hintsUsed === 0
            ? null
            : `You used ${props.problem.hintsUsed} of ${props.problem.hintCount} hints.`,
        ]
          .filter((part) => part !== null)
          .join(" ")}
      </p>
    </>
  );
}

function ConcludedProblem(props: {
  readonly problem: LearningProblemView;
  readonly environmentId: EnvironmentId;
  readonly onImageExpand: ((preview: ExpandedImagePreview) => void) | undefined;
  readonly markdownCwd: string | undefined;
  readonly onNextProblem: (() => Promise<void>) | undefined;
  /** Whether the card held focus at submit; clears it. */
  readonly takeOutcomeFocus: () => boolean;
}) {
  const { problem } = props;
  const [asked, setAsked] = useState(false);
  const [failed, setFailed] = useState(false);
  const freshReveal = useConcludedProblemSound(problem);
  const conclusion = problem.conclusion;
  if (conclusion === null) return null;
  const outcome = OUTCOME[conclusion.outcome];
  const askNext = async () => {
    if (props.onNextProblem === undefined || asked) return;
    setAsked(true);
    setFailed(false);
    await props.onNextProblem().catch(() => {
      setAsked(false);
      setFailed(true);
    });
  };
  // A match's verdict is the app's score, short enough to sit beside the outcome and head the
  // graded picks.
  const graded = problem.match !== null;
  const retest = conclusion.retest ? (
    <span className="text-muted-foreground text-xs">Try it again in a new situation.</span>
  ) : null;
  const badge = (
    <Badge variant={outcome.variant}>
      {isIndependentApplication(problem)
        ? "Solved on your own"
        : problem.attempt?.gaveUp
          ? "Worked example"
          : problem.hintsUsed && conclusion.outcome === "solved"
            ? "Solved with help"
            : outcome.label}
    </Badge>
  );
  const outcomeId = `${problem.id}-outcome`;
  const verdictId = `${problem.id}-verdict`;
  return (
    <div className="mt-3 flex flex-col gap-3 text-sm">
      {graded ? (
        <div
          ref={(element) => {
            if (element === null || !props.takeOutcomeFocus()) return;
            // Only if focus fell to the page: not if the learner moved it on while grading ran.
            const active = document.activeElement;
            if (
              active === null ||
              active.contains(element) ||
              element.closest("section")?.contains(active)
            )
              element.focus({ preventScroll: true });
          }}
          role="group"
          aria-labelledby={`${outcomeId} ${verdictId}`}
          tabIndex={-1}
          className={cn(
            "flex flex-wrap items-center gap-x-2.5 gap-y-1 outline-none",
            freshReveal &&
              (conclusion.outcome === "solved" ? "animate-verdict-pop" : "animate-verdict-nudge"),
          )}
        >
          <Badge id={outcomeId} variant={outcome.variant}>
            {outcome.label}
          </Badge>
          <span id={verdictId} className="font-semibold">
            <LabelMarkdown text={readableArithmetic(conclusion.verdict)} />
          </span>
          {retest}
        </div>
      ) : null}
      <SubmittedWork
        problem={problem}
        environmentId={props.environmentId}
        markdownCwd={props.markdownCwd}
        onImageExpand={props.onImageExpand}
      />
      {graded ? null : (
        <div className="flex flex-col gap-1.5">
          <div className="flex items-center gap-2">
            {badge}
            {retest}
          </div>
          <ChatMarkdown text={readableArithmetic(conclusion.verdict)} cwd={props.markdownCwd} />
        </div>
      )}
      {problem.modelSolution !== null ? (
        <div>
          <p className="font-medium">A complete solution</p>
          <ChatMarkdown text={readableArithmetic(problem.modelSolution)} cwd={props.markdownCwd} />
        </div>
      ) : null}
      {problem.targets.length > 0 && (
        <p className="text-muted-foreground text-xs leading-relaxed wrap-anywhere">
          Ideas used · {problem.targets.map((target) => target.name).join(" · ")}
        </p>
      )}
      {problem.hints.length > 0 ? (
        <details>
          <summary className="cursor-pointer font-medium">Hints</summary>
          <div className="mt-2">
            <HintList hints={problem.hints} markdownCwd={props.markdownCwd} />
          </div>
        </details>
      ) : null}
      {props.onNextProblem !== undefined ? (
        <div>
          <Button size="lg" variant="press" disabled={asked} onClick={() => void askNext()}>
            {asked ? "Preparing a new problem…" : "Try a new situation"}
          </Button>
          {failed && (
            <p role="alert" className="mt-2 text-sm text-destructive">
              Couldn’t start the next problem. Try again.
            </p>
          )}
        </div>
      ) : null}
    </div>
  );
}
