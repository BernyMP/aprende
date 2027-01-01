import type {
  ChatImageAttachment,
  EnvironmentId,
  LearningQuestionView,
  ScopedThreadRef,
} from "@aprende/contracts";
import { useAtom, useAtomValue } from "@effect/atom-react";
import { PencilLineIcon } from "lucide-react";
import { type KeyboardEvent, type ReactNode, useEffect, useId, useState } from "react";
import { createPortal } from "react-dom";

import { playCorrectSound, playMistakeSound, unlockLearningAudio } from "~/learningSounds";
import { cn } from "~/lib/utils";
import { useRightPanelStore } from "~/rightPanelStore";
import { projectEnvironment } from "~/state/projects";
import { formatEnvironmentQueryError } from "~/state/query";
import { serverEnvironment } from "../../state/server";
import { useAtomCommand } from "../../state/use-atom-command";
import ChatMarkdown from "../ChatMarkdown";
import type { ExpandedImagePreview } from "../chat/ExpandedImagePreview";
import { readableArithmetic } from "./lesson.logic";
import { Button } from "../ui/button";
import { AnswerOption } from "../ui/answer-option";
import { Textarea } from "../ui/textarea";
import { enterDelay, Kicker, MissMark, SHEET_CLASS, Tick } from "./Folio";
import { answers, emptyAnswer, useClearClosedDraft } from "./lessonDraft";
import { HandedInPicture } from "./HandedInPicture";
import { SKETCH_WORDING } from "./practiceCanvas.logic";
import {
  practiceCanvasTarget,
  questionSketchPath,
  useSketchDrawn,
  writeSketch,
} from "./practiceCanvasSketch";
import { answerKeyIndex, optionLabel, OPTION_MARKDOWN_PLUGINS } from "./QuestionCard.logic";
import { SendFailure, useSendFailure } from "./SendFailure";
import { checkSketchDrawn, handInSketch } from "./sketchHandIn";
import { PickKeysHint, TaskPrompt, SubmitKeys } from "./TaskPrompt";
import { useArrivingCardFocus, waitingCardProps } from "./waitingCardFocus";

const PURPOSE_LABEL: Record<LearningQuestionView["purpose"], string> = {
  goal: "About your goal",
  measure: "First try",
  predict: "What would happen?",
  check: "Quick check",
};

// Questions answered here since the page loaded: their reveal plays once, as the answer lands,
// and not again when the timeline remounts the card.
const revealPending = new Set<string>();
const revealSoundPlayed = new Set<string>();

const OPTION_ROW =
  "@container/option flex w-full flex-wrap items-start gap-x-3 gap-y-1 rounded-lg border px-3.5 py-3 text-left text-base leading-relaxed";

/** The letter on an option, as a keycap. */
function Keycap(props: { readonly children: ReactNode; readonly className?: string }) {
  return (
    <span
      aria-hidden
      className={cn(
        "flex size-6 shrink-0 items-center justify-center rounded-sm border font-medium font-mono text-xs tabular-nums",
        props.className,
      )}
    >
      {props.children}
    </span>
  );
}

// No cwd, so relative paths stay code rather than file-link chips nested in a button or label.
export function LabelMarkdown(props: { readonly text: string }) {
  return (
    <ChatMarkdown
      inline
      text={readableArithmetic(props.text)}
      cwd={undefined}
      parseRawHtml={false}
      extraRemarkPlugins={OPTION_MARKDOWN_PLUGINS}
    />
  );
}

export function QuestionCard(props: {
  readonly question: LearningQuestionView;
  readonly reviewOnly?: boolean;
  readonly choiceActions?: HTMLElement | null;
  readonly threadRef: ScopedThreadRef;
  readonly markdownCwd: string | undefined;
  readonly onImageExpand?: ((preview: ExpandedImagePreview) => void) | undefined;
}) {
  const { question } = props;
  useClearClosedDraft(props.threadRef, "question", question);
  return (
    <section
      className={cn(
        props.reviewOnly ? "pb-4" : cn(SHEET_CLASS, "p-4 sm:px-5"),
        "outline-none",
        question.status === "open" && question.format === "choice" && "max-sm:p-3",
        question.status === "skipped" && "opacity-60",
      )}
      tabIndex={-1}
      aria-label={PURPOSE_LABEL[question.purpose]}
    >
      <TaskPrompt
        label={question.status === "answered" ? "Your answer" : PURPOSE_LABEL[question.purpose]}
        active={question.status === "open"}
        compact={question.format === "choice"}
        prompt={readableArithmetic(question.prompt)}
        cwd={props.markdownCwd}
      />
      {question.status === "open" ? (
        <OpenQuestion
          choiceActions={props.choiceActions ?? null}
          question={question}
          threadRef={props.threadRef}
          markdownCwd={props.markdownCwd}
        />
      ) : question.status === "answered" ? (
        <AnsweredQuestion
          question={question}
          environmentId={props.threadRef.environmentId}
          markdownCwd={props.markdownCwd}
          onImageExpand={props.onImageExpand}
        />
      ) : (
        <p className="mt-2 text-muted-foreground text-sm">Replaced by a newer question.</p>
      )}
    </section>
  );
}

/** Whether a question's sketch is open in a canvas tab. */
const sketchCanvasOpen = (questionId: string) =>
  Object.values(useRightPanelStore.getState().byThreadKey).some((thread) =>
    thread.surfaces.some(
      (surface) =>
        surface.kind === "practice-canvas" &&
        "questionId" in surface &&
        surface.questionId === questionId,
    ),
  );

function OpenQuestion(props: {
  readonly choiceActions: HTMLElement | null;
  readonly question: LearningQuestionView;
  readonly threadRef: ScopedThreadRef;
  readonly markdownCwd: string | undefined;
}) {
  const { question } = props;
  const { environmentId } = props.threadRef;
  const [{ selected, text }, setDraft] = useAtom(answers(props.threadRef, question.id));
  const [pending, setPending] = useState(false);
  const [sendingSketch, setSendingSketch] = useState(false);
  const [sketchError, setSketchError] = useState<string | null>(null);
  const answer = useAtomCommand(serverEnvironment.answerLearningQuestion, {
    label: "answer question",
  });
  const send = useSendFailure<{ readonly dontKnow: boolean }>();
  const answerWithSketch = useAtomCommand(serverEnvironment.answerLearningQuestion, {
    label: "answer with your sketch",
    reportFailure: false,
  });
  const graded = question.purpose !== "goal";
  const oneTap =
    question.format === "choice" && question.purpose === "check" && !question.allowMultiple;
  // A recall answer the tutor grades may come with a sketch, the learner's own file.
  const sketches = question.format === "recall" && graded;
  const canDraw = useAtomValue(projectEnvironment.writeFile.permissionAtom(environmentId));
  const cwd = props.markdownCwd;
  const sketch =
    sketches && canDraw !== false && cwd !== undefined
      ? { environmentId, cwd, relativePath: questionSketchPath(question.id) }
      : null;
  const drawn = useSketchDrawn(sketch);

  const sketchCwd = sketch?.cwd ?? null;
  // oxlint-disable-next-line aprende/no-unreasoned-state-sync -- reads once whether the question's sketch file, in the environment, already holds a drawing
  useEffect(() => {
    if (sketchCwd === null) return;
    void checkSketchDrawn({
      environmentId,
      cwd: sketchCwd,
      relativePath: questionSketchPath(question.id),
    });
  }, [environmentId, sketchCwd, question.id]);

  const submitSketch = async (file: NonNullable<typeof sketch>) => {
    setSketchError(null);
    setPending(true);
    setSendingSketch(true);
    const words = text.trim().length > 0;
    const problem = await handInSketch(file, {
      anyway: false,
      blank: words ? null : "Write an answer or draw a sketch first.",
      wording: SKETCH_WORDING,
      submit: async (image: ChatImageAttachment | undefined) => {
        const result = await answerWithSketch({
          environmentId,
          input: {
            threadId: props.threadRef.threadId,
            questionId: question.id,
            selectedOptions: [],
            dontKnow: false,
            ...(words ? { text } : {}),
            ...(image === undefined ? {} : { sketch: image }),
          },
        });
        return result._tag === "Success" ? null : formatEnvironmentQueryError(result.cause);
      },
    });
    setSendingSketch(false);
    if (problem === null) {
      setDraft(emptyAnswer);
      return true;
    }
    setPending(false);
    setSketchError(problem);
    return false;
  };

  // Resolves true once the answer is saved.
  const submit = async (dontKnow: boolean, picks = selected): Promise<boolean> => {
    if (pending) return false;
    unlockLearningAudio();
    setSketchError(null);
    setPending(true);
    revealPending.add(question.id);
    if (!dontKnow && sketch !== null) {
      // Saves what an open canvas shows, so whether anything is drawn is known as of now.
      writeSketch(sketch);
      const drawnNow = await checkSketchDrawn(sketch);
      // An unreadable sketch holds the answer back only where one may be: on its open canvas.
      if (drawnNow === true || (drawnNow === null && sketchCanvasOpen(question.id)))
        return submitSketch(sketch);
    }
    const result = await send.attempt({ dontKnow }, () =>
      answer({
        environmentId: props.threadRef.environmentId,
        input: {
          threadId: props.threadRef.threadId,
          questionId: question.id,
          selectedOptions: dontKnow ? [] : picks,
          dontKnow,
          ...(question.format === "recall" && !dontKnow ? { text } : {}),
        },
      }),
    );
    if (result._tag === "Failure") setPending(false);
    else setDraft(emptyAnswer);
    return result._tag !== "Failure";
  };

  const toggle = (index: number) => {
    if (pending) return;
    unlockLearningAudio();
    setDraft((current) => ({
      ...current,
      selected: question.allowMultiple
        ? current.selected.includes(index)
          ? current.selected.filter((entry) => entry !== index)
          : [...current.selected, index]
        : [index],
    }));
    if (oneTap) void submit(false, [index]);
  };

  const ready =
    question.format === "choice" ? selected.length > 0 : text.trim().length > 0 || drawn === true;

  const cardProps = waitingCardProps(props.threadRef.threadId);
  useArrivingCardFocus(props.threadRef.threadId, question.id);

  // Pick by letter or number. Enter confirms a multi-select answer.
  const onFormKey = (event: KeyboardEvent<HTMLFormElement>) => {
    cardProps.onKeyDown(event);
    if (question.format !== "choice" || event.defaultPrevented) return;
    if (event.metaKey || event.ctrlKey || event.altKey || event.repeat || pending) return;
    if (event.key === "Enter") {
      const option = (event.target as HTMLElement).closest("[data-option]");
      // Enter on an unpicked option picks it, as a click would.
      if (option === null || option.getAttribute("aria-checked") !== "true") return;
      event.preventDefault();
      // The options unmount once answered; keep focus on this card so the reveal is read next.
      const card = event.currentTarget.closest("section");
      if (ready)
        void submit(false).then((saved) => {
          if (saved) card?.focus({ preventScroll: true });
        });
      return;
    }
    const index = answerKeyIndex(event.key, question.options.length);
    if (index === null) return;
    event.preventDefault();
    toggle(index);
    event.currentTarget.querySelectorAll<HTMLElement>("[data-option]")[index]?.focus();
  };

  // The phone's action row lives between the scroll pane and the tutor. Link
  // the native submit button to this form so taps and keyboard submits agree.
  const formId = useId();
  const host = question.format === "choice" ? props.choiceActions : null;
  const controls = (
    <div className={cn("flex flex-wrap items-center gap-2", host ? "py-2" : "pt-1")}>
      {!oneTap && (
        <Button
          variant="press"
          size="xl"
          className="min-w-28"
          form={host ? formId : undefined}
          type="submit"
          aria-keyshortcuts="Control+Enter Meta+Enter"
          disabled={!ready || pending}
        >
          {sendingSketch ? "Sending your sketch…" : "Answer"}
        </Button>
      )}
      {sketches ? (
        <Button
          type="button"
          variant="press-outline"
          disabled={canDraw === false}
          onClick={() =>
            useRightPanelStore.getState().openPracticeCanvas(props.threadRef, {
              threadId: props.threadRef.threadId,
              ...practiceCanvasTarget.question(question.id, question.prompt),
            })
          }
        >
          <PencilLineIcon />
          Sketch
        </Button>
      ) : null}
      {graded ? (
        <Button
          type="button"
          variant="ghost"
          size={host ? "xl" : "default"}
          disabled={pending}
          onClick={() => void submit(true)}
        >
          I don't know yet
        </Button>
      ) : null}
      {question.format === "recall" ? (
        <SubmitKeys />
      ) : host ? null : (
        <span className="ms-auto text-xs text-muted-foreground">
          <PickKeysHint>
            {optionLabel(0)}–{optionLabel(question.options.length - 1)}{" "}
            {oneTap ? "to answer" : "to choose · Enter to answer"}
          </PickKeysHint>
        </span>
      )}
      {drawn === true ? (
        <span className="text-muted-foreground text-xs">Your sketch goes with your answer.</span>
      ) : null}
    </div>
  );

  return (
    <form
      id={formId}
      className="group/answer mt-3 flex flex-col gap-3"
      {...cardProps}
      onKeyDown={onFormKey}
      onSubmit={(event) => {
        event.preventDefault();
        if (ready && !oneTap) void submit(false);
      }}
    >
      {question.format === "choice" ? (
        <div
          className="flex flex-col gap-2"
          role={question.allowMultiple ? "group" : "radiogroup"}
          aria-label="Answer choices"
        >
          {question.options.map((option, index) => {
            const checked = selected.includes(index);
            return (
              <AnswerOption
                key={option}
                data-option
                disabled={pending}
                compact={!!host}
                role={question.allowMultiple ? "checkbox" : "radio"}
                aria-checked={checked}
                aria-keyshortcuts={`${optionLabel(index)} ${index + 1}`}
                onClick={() => toggle(index)}
                state={checked ? "picked" : "neutral"}
                keycap={optionLabel(index)}
              >
                <LabelMarkdown text={option} />
              </AnswerOption>
            );
          })}
          {question.allowMultiple && (
            <p className="text-sm text-muted-foreground">Choose all that apply.</p>
          )}
        </div>
      ) : (
        <Textarea
          aria-label="Your answer"
          size="lg"
          placeholder="Answer in your own words"
          value={text}
          onChange={(event) => setDraft({ selected, text: event.target.value })}
        />
      )}
      {host ? createPortal(controls, host) : controls}
      <SendFailure
        failed={pending ? null : send.failed}
        onRetry={(sent) => void submit(sent.dontKnow)}
      />
      {sketchError !== null ? (
        <p role="alert" className="text-destructive text-sm">
          {sketchError}
        </p>
      ) : null}
    </form>
  );
}

function AnsweredQuestion(props: {
  readonly question: LearningQuestionView;
  readonly environmentId: EnvironmentId;
  readonly markdownCwd: string | undefined;
  readonly onImageExpand: ((preview: ExpandedImagePreview) => void) | undefined;
}) {
  const { question } = props;
  const answer = question.answer;
  const reveal = answer !== null && revealPending.has(question.id);
  // oxlint-disable-next-line aprende/no-unreasoned-state-sync -- plays one-shot Web Audio feedback once when a newly answered question reveals
  useEffect(() => {
    if (!reveal || answer === null || answer.dontKnow || answer.correct === null) return;
    if (revealSoundPlayed.has(question.id)) return;
    revealSoundPlayed.add(question.id);
    if (answer.correct) playCorrectSound(1);
    else playMistakeSound();
  }, [reveal, question.id, answer]);
  if (answer === null) return null;
  const correctOptions = question.reveal?.correctOptions ?? [];
  const graded = correctOptions.length > 0;
  const settled = () => revealPending.delete(question.id);
  return (
    // Any reveal animation ending (verdict, option or tick) marks this answer as shown.
    <div className="mt-4 flex flex-col gap-4 text-sm" onAnimationEnd={settled}>
      {answer.dontKnow || answer.correct !== null ? (
        <div
          role="status"
          className={cn(
            "flex items-center gap-2.5",
            reveal &&
              (answer.dontKnow
                ? "animate-enter"
                : answer.correct
                  ? "animate-verdict-pop"
                  : "animate-verdict-nudge"),
          )}
        >
          {answer.dontKnow ? null : answer.correct ? (
            <span className="flex size-7 items-center justify-center rounded-full bg-correct-surface text-correct">
              <Tick draw={reveal} />
            </span>
          ) : (
            <span className="flex size-7 items-center justify-center rounded-full bg-wrong-pick-surface text-wrong-pick">
              <MissMark />
            </span>
          )}
          <p className="type-display text-display-sm text-foreground">
            {answer.dontKnow ? (
              "Let’s work it out"
            ) : answer.correct ? (
              <span className="text-correct">That’s right</span>
            ) : (
              <span>Not quite</span>
            )}
          </p>
        </div>
      ) : null}
      {question.format === "choice" ? (
        <ul className="flex flex-col gap-2">
          {question.options.map((option, index) => {
            const chosen = answer.selectedOptions.includes(index);
            const correct = correctOptions.includes(index);
            if (!correct && !chosen) return null;
            const missed = chosen && graded && !correct;
            return (
              <li
                key={option}
                className={cn(
                  OPTION_ROW,
                  correct
                    ? "border-correct-solid bg-correct-surface"
                    : missed
                      ? "border-wrong-pick-solid bg-wrong-pick-surface"
                      : chosen
                        ? "bg-card"
                        : "border-transparent text-muted-foreground",
                  reveal && (correct || chosen) && "animate-settle",
                )}
                style={reveal ? enterDelay(index + 1) : undefined}
              >
                <Keycap
                  className={
                    correct
                      ? "border-correct/45 bg-card text-correct"
                      : missed
                        ? "border-wrong-pick/45 bg-card text-wrong-pick"
                        : "bg-background text-muted-foreground"
                  }
                >
                  {correct ? (
                    <Tick className="size-3.5" draw={reveal} />
                  ) : missed ? (
                    <MissMark className="size-3.5" />
                  ) : (
                    optionLabel(index)
                  )}
                </Keycap>
                <span className="min-w-0 flex-1 pt-0.5">
                  <LabelMarkdown text={option} />
                </span>
                {chosen || correct ? (
                  // On a narrow card the words go under the answer, so a long one keeps its width.
                  <span className="mt-0.5 flex shrink-0 gap-3 font-semibold font-ui text-xs @max-[22rem]/option:basis-full @max-[22rem]/option:ps-9">
                    {chosen ? (
                      <span className={missed ? "text-wrong-pick" : "text-muted-foreground"}>
                        {missed ? "You chose" : "Your pick"}
                      </span>
                    ) : null}
                    {correct && !chosen ? <span className="text-correct">Correct</span> : null}
                  </span>
                ) : null}
              </li>
            );
          })}
        </ul>
      ) : (
        <>
          {answer.sketch !== undefined ? (
            <HandedInPicture
              picture={answer.sketch}
              name="Your sketch"
              environmentId={props.environmentId}
              onImageExpand={props.onImageExpand}
            />
          ) : null}
          {answer.text !== undefined ? (
            <blockquote className="border-l-2 pl-3">{answer.text}</blockquote>
          ) : null}
        </>
      )}
      {question.reveal?.modelAnswer ? (
        <div
          className={cn("rounded-lg bg-muted px-4 py-3", reveal && "animate-enter")}
          style={reveal ? enterDelay(question.options.length + 1) : undefined}
        >
          <Kicker className="mb-1">A complete answer</Kicker>
          <ChatMarkdown
            text={readableArithmetic(question.reveal.modelAnswer)}
            cwd={props.markdownCwd}
          />
        </div>
      ) : null}
      {question.reveal?.explanation ? (
        <div
          className={cn("rounded-lg bg-muted px-4 py-3", reveal && "animate-enter")}
          style={reveal ? enterDelay(question.options.length + 2) : undefined}
        >
          <Kicker className="mb-1">Why</Kicker>
          <ChatMarkdown
            className="text-base"
            text={readableArithmetic(question.reveal.explanation)}
            cwd={props.markdownCwd}
          />
        </div>
      ) : null}
    </div>
  );
}
