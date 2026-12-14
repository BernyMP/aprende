import type {
  ChatImageAttachment,
  EnvironmentId,
  LearningQuestionView,
  ScopedThreadRef,
} from "@aprende/contracts";
import { useAtom, useAtomValue } from "@effect/atom-react";
import { PencilLineIcon } from "lucide-react";
import { type KeyboardEvent, type ReactNode, useEffect, useRef, useState } from "react";

import { useStableCallback } from "~/hooks/useStableCallback";
import { cn } from "~/lib/utils";
import { useRightPanelStore } from "~/rightPanelStore";
import { projectEnvironment } from "~/state/projects";
import { formatEnvironmentQueryError } from "~/state/query";
import { serverEnvironment } from "../../state/server";
import { useAtomCommand } from "../../state/use-atom-command";
import ChatMarkdown from "../ChatMarkdown";
import type { ExpandedImagePreview } from "../chat/ExpandedImagePreview";
import { Button } from "../ui/button";
import { Textarea } from "../ui/textarea";
import { enterDelay, Kicker, MissMark, SHEET_CLASS, Tick } from "./Folio";
import { lessonDrafts } from "./lessonDraft";
import { HandedInPicture } from "./HandedInPicture";
import { SKETCH_WORDING } from "./practiceCanvas.logic";
import {
  practiceCanvasTarget,
  questionSketchPath,
  useSketchDrawn,
  writeSketch,
} from "./practiceCanvasSketch";
import { answerKeyIndex, OPTION_MARKDOWN_PLUGINS } from "./QuestionCard.logic";
import { checkSketchDrawn, handInSketch } from "./sketchHandIn";
import { TaskPrompt, SubmitKeys } from "./TaskPrompt";
import { exerciseTakesPickKey, waitingCardProps } from "./waitingCardFocus";

const PURPOSE_LABEL: Record<LearningQuestionView["purpose"], string> = {
  goal: "About your goal",
  measure: "Where you are",
  predict: "Predict",
  check: "Check your understanding",
};

const optionLabel = (index: number) => String.fromCharCode(65 + index);

// Questions answered here since the page loaded: their reveal plays once, as the answer lands,
// and not again when the timeline remounts the card.
const revealPending = new Set<string>();

const OPTION_ROW =
  "flex w-full items-start gap-3 rounded-xl border px-3.5 py-3 text-left text-base leading-relaxed";

/** The letter on an option, as a keycap. */
function Keycap(props: { readonly children: ReactNode; readonly className?: string }) {
  return (
    <span
      aria-hidden
      className={cn(
        "flex size-6 shrink-0 items-center justify-center rounded-lg border font-semibold font-ui text-xs tabular-nums",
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
      text={props.text}
      cwd={undefined}
      parseRawHtml={false}
      extraRemarkPlugins={OPTION_MARKDOWN_PLUGINS}
    />
  );
}

export function QuestionCard(props: {
  readonly question: LearningQuestionView;
  readonly threadRef: ScopedThreadRef;
  readonly markdownCwd: string | undefined;
  readonly onImageExpand?: ((preview: ExpandedImagePreview) => void) | undefined;
}) {
  const { question } = props;
  return (
    <section
      className={cn(
        SHEET_CLASS,
        "px-5 py-5 outline-none sm:px-7 sm:py-6",
        question.status === "skipped" && "opacity-60",
      )}
      tabIndex={-1}
      aria-label={PURPOSE_LABEL[question.purpose]}
    >
      <TaskPrompt
        label={PURPOSE_LABEL[question.purpose]}
        active={question.status === "open"}
        prompt={question.prompt}
        cwd={props.markdownCwd}
      />
      {question.status === "open" ? (
        <OpenQuestion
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

const emptyAnswer = { selected: [] as readonly number[], text: "" };
const answers = lessonDrafts(emptyAnswer);

function OpenQuestion(props: {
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
  const answerWithSketch = useAtomCommand(serverEnvironment.answerLearningQuestion, {
    label: "answer with your sketch",
    reportFailure: false,
  });
  const graded = question.purpose !== "goal";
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

  const toggle = (index: number) =>
    setDraft((current) => ({
      ...current,
      selected: question.allowMultiple
        ? current.selected.includes(index)
          ? current.selected.filter((entry) => entry !== index)
          : [...current.selected, index]
        : [index],
    }));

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
  const submit = async (dontKnow: boolean): Promise<boolean> => {
    if (pending) return false;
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
    const result = await answer({
      environmentId: props.threadRef.environmentId,
      input: {
        threadId: props.threadRef.threadId,
        questionId: question.id,
        selectedOptions: dontKnow ? [] : selected,
        dontKnow,
        ...(question.format === "recall" && !dontKnow ? { text } : {}),
      },
    });
    if (result._tag === "Failure") setPending(false);
    else setDraft(emptyAnswer);
    return result._tag !== "Failure";
  };

  const ready =
    question.format === "choice" ? selected.length > 0 : text.trim().length > 0 || drawn === true;

  const formRef = useRef<HTMLFormElement | null>(null);
  const cardProps = waitingCardProps(props.threadRef.threadId);
  const optionCount = question.format === "choice" ? question.options.length : 0;
  const pickOption = useStableCallback((index: number) => {
    toggle(index);
    formRef.current?.querySelectorAll<HTMLElement>("[data-option]")[index]?.focus();
  });
  // oxlint-disable-next-line aprende/no-unreasoned-state-sync -- subscribes to window keydown so a pick key pressed outside the options, such as from the empty composer, still picks
  useEffect(() => {
    if (optionCount === 0 || pending) return;
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      const form = formRef.current;
      if (event.target instanceof Node && form?.contains(event.target)) return;
      if (!exerciseTakesPickKey(event, form)) return;
      const index = answerKeyIndex(event.key, optionCount);
      if (index === null) return;
      event.preventDefault();
      pickOption(index);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [optionCount, pending, pickOption]);

  // A–D or 1–4 picks an option and Enter answers, while focus is on the options.
  const onOptionKey = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.metaKey || event.ctrlKey || event.altKey || event.repeat || pending) return;
    if (event.key === "Enter") {
      // Enter on an unpicked option picks it, as a click would.
      const option = (event.target as HTMLElement).closest("[data-option]");
      if (option !== null && option.getAttribute("aria-checked") !== "true") return;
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

  return (
    <form
      className="mt-4 flex flex-col gap-3"
      {...cardProps}
      ref={(form: HTMLFormElement | null) => {
        formRef.current = form;
        return cardProps.ref(form);
      }}
      onSubmit={(event) => {
        event.preventDefault();
        void submit(false);
      }}
    >
      {question.format === "choice" ? (
        <div
          className="flex flex-col gap-2.5"
          role={question.allowMultiple ? "group" : "radiogroup"}
          aria-label="Answer choices"
          onKeyDown={onOptionKey}
        >
          {question.options.map((option, index) => {
            const checked = selected.includes(index);
            return (
              <button
                key={option}
                type="button"
                data-option
                role={question.allowMultiple ? "checkbox" : "radio"}
                aria-checked={checked}
                aria-keyshortcuts={`${optionLabel(index)} ${index + 1}`}
                onClick={() => toggle(index)}
                className={cn(
                  OPTION_ROW,
                  "outline-none transition-[translate,background-color,border-color] duration-100 ease-folio focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring active:translate-y-px motion-reduce:active:translate-y-0",
                  checked
                    ? "border-info/65 bg-info/10"
                    : "border-border/85 bg-background/50 hover:border-foreground/25 hover:bg-accent/55",
                )}
              >
                <Keycap
                  className={
                    checked
                      ? "border-logo bg-logo text-logo-foreground"
                      : "bg-background text-muted-foreground"
                  }
                >
                  {optionLabel(index)}
                </Keycap>
                <span className="min-w-0 pt-0.5">
                  <LabelMarkdown text={option} />
                </span>
              </button>
            );
          })}
          <p className="text-muted-foreground text-xs">
            {question.allowMultiple ? "Pick every option that applies. " : ""}
            <span className="max-sm:hidden">
              Press {optionLabel(0)}–{optionLabel(question.options.length - 1)} to choose, Enter to
              answer.
            </span>
          </p>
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
      <div className="flex flex-wrap items-center gap-2 pt-1">
        <Button
          variant="press"
          type="submit"
          aria-keyshortcuts="Control+Enter Meta+Enter"
          disabled={!ready || pending}
        >
          {sendingSketch ? "Sending your sketch…" : "Answer"}
        </Button>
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
            disabled={pending}
            onClick={() => void submit(true)}
          >
            I don't know
          </Button>
        ) : null}
        {question.format === "recall" ? <SubmitKeys /> : null}
        {drawn === true ? (
          <span className="text-muted-foreground text-xs">Your sketch goes with your answer.</span>
        ) : null}
      </div>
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
  if (answer === null) return null;
  const correctOptions = question.reveal?.correctOptions ?? [];
  const graded = correctOptions.length > 0;
  const reveal = revealPending.has(question.id);
  const settled = () => revealPending.delete(question.id);
  return (
    // Any reveal animation ending (verdict, option or tick) marks this answer as shown.
    <div className="mt-4 flex flex-col gap-4 text-sm" onAnimationEnd={settled}>
      {answer.dontKnow || answer.correct !== null ? (
        <div className={cn("flex items-center gap-2.5", reveal && "animate-enter")}>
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
              "You said you don't know yet."
            ) : answer.correct ? (
              <span className="text-correct italic">Exactly right.</span>
            ) : (
              <>
                <span className="text-wrong-pick italic">Not quite,</span> and that’s useful.
              </>
            )}
          </p>
        </div>
      ) : null}
      {question.format === "choice" ? (
        <ul className="flex flex-col gap-2">
          {question.options.map((option, index) => {
            const chosen = answer.selectedOptions.includes(index);
            const correct = correctOptions.includes(index);
            const missed = chosen && graded && !correct;
            return (
              <li
                key={option}
                className={cn(
                  OPTION_ROW,
                  correct
                    ? "border-correct/45 bg-correct-surface"
                    : missed
                      ? "border-wrong-pick/45 bg-wrong-pick-surface"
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
                {chosen ? (
                  <span
                    className={cn(
                      "mt-0.5 shrink-0 font-semibold font-ui text-xs",
                      missed ? "text-wrong-pick" : "text-muted-foreground",
                    )}
                  >
                    Your answer
                  </span>
                ) : null}
                {correct ? (
                  <span className="mt-0.5 shrink-0 font-semibold font-ui text-correct text-xs">
                    Correct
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
          className={cn("rounded-2xl bg-muted px-4 py-3", reveal && "animate-enter")}
          style={reveal ? enterDelay(question.options.length + 1) : undefined}
        >
          <Kicker className="mb-1">A complete answer</Kicker>
          <ChatMarkdown text={question.reveal.modelAnswer} cwd={props.markdownCwd} />
        </div>
      ) : null}
      {question.reveal?.explanation ? (
        <div
          className={cn("rounded-2xl bg-muted px-4 py-3", reveal && "animate-enter")}
          style={reveal ? enterDelay(question.options.length + 2) : undefined}
        >
          <Kicker className="mb-1">Why</Kicker>
          <ChatMarkdown text={question.reveal.explanation} cwd={props.markdownCwd} />
        </div>
      ) : null}
    </div>
  );
}
