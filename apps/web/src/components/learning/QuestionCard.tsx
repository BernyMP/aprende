import type {
  ChatImageAttachment,
  EnvironmentId,
  LearningQuestionView,
  ScopedThreadRef,
} from "@aprende/contracts";
import { useAtomValue } from "@effect/atom-react";
import { CheckIcon, PencilLineIcon } from "lucide-react";
import { useEffect, useState } from "react";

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
import { HandedInPicture } from "./HandedInPicture";
import { SKETCH_WORDING } from "./practiceCanvas.logic";
import {
  practiceCanvasTarget,
  questionSketchPath,
  useSketchDrawn,
  writeSketch,
} from "./practiceCanvasSketch";
import { OPTION_MARKDOWN_PLUGINS } from "./QuestionCard.logic";
import { checkSketchDrawn, handInSketch } from "./sketchHandIn";
import { waitingCardProps } from "./waitingCardFocus";

const PURPOSE_LABEL: Record<LearningQuestionView["purpose"], string> = {
  goal: "About your goal",
  measure: "Where you are",
  predict: "Predict",
  check: "Check your understanding",
};

const optionLabel = (index: number) => String.fromCharCode(65 + index);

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
        "rounded-xl border bg-card px-4 py-3.5 text-card-foreground",
        question.status === "skipped" && "opacity-60",
      )}
      aria-label={PURPOSE_LABEL[question.purpose]}
    >
      <p className="mb-1.5 font-medium text-muted-foreground text-xs uppercase tracking-wide">
        {PURPOSE_LABEL[question.purpose]}
      </p>
      <ChatMarkdown text={question.prompt} cwd={props.markdownCwd} />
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

function OpenQuestion(props: {
  readonly question: LearningQuestionView;
  readonly threadRef: ScopedThreadRef;
  readonly markdownCwd: string | undefined;
}) {
  const { question } = props;
  const { environmentId } = props.threadRef;
  const [selected, setSelected] = useState<ReadonlyArray<number>>([]);
  const [text, setText] = useState("");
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
    setSelected((current) =>
      question.allowMultiple
        ? current.includes(index)
          ? current.filter((entry) => entry !== index)
          : [...current, index]
        : [index],
    );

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
    if (problem === null) return;
    setPending(false);
    setSketchError(problem);
  };

  const submit = async (dontKnow: boolean) => {
    if (pending) return;
    setSketchError(null);
    setPending(true);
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
  };

  const ready =
    question.format === "choice" ? selected.length > 0 : text.trim().length > 0 || drawn === true;

  return (
    <form
      className="mt-3 flex flex-col gap-3"
      {...waitingCardProps(props.threadRef.threadId)}
      onSubmit={(event) => {
        event.preventDefault();
        void submit(false);
      }}
    >
      {question.format === "choice" ? (
        <div
          className="flex flex-col gap-1.5"
          role={question.allowMultiple ? "group" : "radiogroup"}
        >
          {question.options.map((option, index) => {
            const checked = selected.includes(index);
            return (
              <button
                key={option}
                type="button"
                role={question.allowMultiple ? "checkbox" : "radio"}
                aria-checked={checked}
                onClick={() => toggle(index)}
                className={cn(
                  "flex items-start gap-2.5 rounded-lg border px-3 py-2 text-left text-sm transition-colors",
                  checked ? "border-primary bg-primary/8" : "hover:bg-accent",
                )}
              >
                <span
                  className={cn(
                    "mt-px font-medium tabular-nums",
                    checked ? "text-primary" : "text-muted-foreground",
                  )}
                >
                  {optionLabel(index)}
                </span>
                <span className="min-w-0">
                  <LabelMarkdown text={option} />
                </span>
              </button>
            );
          })}
          {question.allowMultiple ? (
            <p className="text-muted-foreground text-xs">Pick every option that applies.</p>
          ) : null}
        </div>
      ) : (
        <Textarea
          aria-label="Your answer"
          placeholder="Answer in your own words"
          value={text}
          onChange={(event) => setText(event.target.value)}
        />
      )}
      <div className="flex flex-wrap items-center gap-2">
        <Button size="sm" type="submit" disabled={!ready || pending}>
          {sendingSketch ? "Sending your sketch…" : "Answer"}
        </Button>
        {sketches ? (
          <Button
            size="sm"
            type="button"
            variant="outline"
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
            size="sm"
            type="button"
            variant="ghost"
            disabled={pending}
            onClick={() => void submit(true)}
          >
            I don't know
          </Button>
        ) : null}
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
  return (
    <div className="mt-3 flex flex-col gap-3 text-sm">
      {question.format === "choice" ? (
        <ul className="flex flex-col gap-1.5">
          {question.options.map((option, index) => {
            const chosen = answer.selectedOptions.includes(index);
            const correct = correctOptions.includes(index);
            return (
              <li
                key={option}
                className={cn(
                  "flex items-start gap-2.5 rounded-lg border px-3 py-2",
                  correct && "border-primary/35 bg-primary/7",
                  !chosen && !correct && "text-muted-foreground",
                )}
              >
                <span
                  className={cn(
                    "mt-px font-medium tabular-nums",
                    correct ? "text-primary" : "text-muted-foreground",
                  )}
                >
                  {optionLabel(index)}
                </span>
                <span className="min-w-0 flex-1">
                  <LabelMarkdown text={option} />
                </span>
                {chosen ? (
                  <span
                    className={cn(
                      "mt-0.5 shrink-0 font-medium text-xs",
                      graded && !correct ? "text-wrong-pick" : "text-muted-foreground",
                    )}
                  >
                    Your answer
                  </span>
                ) : null}
                {correct ? (
                  <span className="mt-0.5 inline-flex shrink-0 items-center gap-1 font-medium text-primary text-xs">
                    <CheckIcon aria-hidden className="size-3" />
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
      {answer.dontKnow || answer.correct !== null ? (
        <p className="text-muted-foreground">
          {answer.dontKnow
            ? "You said you don't know yet."
            : answer.correct
              ? "Correct."
              : "Not quite."}
        </p>
      ) : null}
      {question.reveal?.modelAnswer ? (
        <div>
          <p className="font-medium">A complete answer</p>
          <ChatMarkdown text={question.reveal.modelAnswer} cwd={props.markdownCwd} />
        </div>
      ) : null}
      {question.reveal?.explanation ? (
        <div>
          <p className="font-medium">Why</p>
          <ChatMarkdown text={question.reveal.explanation} cwd={props.markdownCwd} />
        </div>
      ) : null}
    </div>
  );
}
