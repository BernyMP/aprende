import type { LearningFadedStepView, LearningProblemFadedView } from "@aprende/contracts";
import { flushSync } from "react-dom";

import { cn } from "~/lib/utils";
import ChatMarkdown from "../ChatMarkdown";
import { AnswerOption } from "../ui/answer-option";
import { Textarea } from "../ui/textarea";
import { Kicker } from "./Folio";
import { LabelMarkdown } from "./QuestionCard";
import { answerKeyIndex, optionLabel } from "./QuestionCard.logic";
import { exerciseTakesPickKey } from "./waitingCardFocus";

interface IndexedFadedStep {
  readonly step: LearningFadedStepView;
  readonly stepNumber: number;
  readonly blankIndex: number | null;
}

function indexFadedSteps(
  steps: ReadonlyArray<LearningFadedStepView>,
): ReadonlyArray<IndexedFadedStep> {
  const indexed: Array<IndexedFadedStep> = [];
  let blankIndex = 0;
  for (let index = 0; index < steps.length; index += 1) {
    const step = steps[index]!;
    indexed.push({
      step,
      stepNumber: index + 1,
      blankIndex: step.kind === "blank" ? blankIndex++ : null,
    });
  }
  return indexed;
}

export function FadedWorkedProblem(props: {
  readonly problemId: string;
  readonly faded: LearningProblemFadedView;
  readonly answers: ReadonlyArray<string> | undefined;
  readonly markdownCwd: string | undefined;
  readonly onChange?: ((answers: ReadonlyArray<string>) => void) | undefined;
}) {
  const { problemId, faded, answers, onChange } = props;
  const indexed = indexFadedSteps(faded.steps);
  const blankCount = indexed.filter((entry) => entry.blankIndex !== null).length;

  return (
    <ol className="flex flex-col gap-2.5 text-sm">
      {indexed.map(({ step, stepNumber, blankIndex }) => {
        if (step.kind === "given") {
          return (
            <li
              key={stepNumber}
              className="flex gap-3 rounded-lg border border-border bg-muted/40 px-3.5 py-3"
            >
              <span
                aria-hidden
                className="flex size-6 shrink-0 items-center justify-center rounded-md border border-border bg-card font-semibold font-mono text-muted-foreground text-xs tabular-nums"
              >
                {stepNumber}
              </span>
              <div className="min-w-0 flex-1 space-y-1">
                {step.label !== undefined ? <Kicker>{step.label}</Kicker> : null}
                <ChatMarkdown text={step.content} cwd={props.markdownCwd} />
                {step.reason !== undefined ? (
                  <p className="text-muted-foreground text-xs">
                    <span className="font-medium">Why:</span> <LabelMarkdown text={step.reason} />
                  </p>
                ) : null}
              </div>
            </li>
          );
        }

        const labelId = `${problemId}-faded-${stepNumber}`;
        const answer = blankIndex !== null ? (answers?.[blankIndex] ?? "") : "";
        const isOpen = onChange !== undefined;
        const choose = (value: string) => {
          if (blankIndex === null) return;
          onChange?.(
            Array.from({ length: blankCount }, (_, at) =>
              at === blankIndex ? value : (answers?.[at] ?? ""),
            ),
          );
        };

        return (
          <li
            key={stepNumber}
            className={cn(
              "flex gap-3 rounded-lg border bg-card px-3.5 py-3",
              isOpen ? "border-info/50" : "border-border",
            )}
          >
            <span
              aria-hidden
              className={cn(
                "flex size-6 shrink-0 items-center justify-center rounded-md border font-semibold font-mono text-xs tabular-nums",
                isOpen
                  ? "border-info/50 bg-info/10 text-info-foreground"
                  : "border-border bg-muted/40 text-muted-foreground",
              )}
            >
              {stepNumber}
            </span>
            <div className="min-w-0 flex-1 space-y-2">
              <div className="flex flex-wrap items-center gap-1.5">
                <Kicker as="span" {...(isOpen ? { className: "text-info-foreground" } : {})}>
                  Your step
                </Kicker>
                {step.label !== undefined ? (
                  <span className="text-muted-foreground text-xs">· {step.label}</span>
                ) : null}
              </div>
              <div id={labelId} className="font-medium text-foreground">
                <LabelMarkdown text={step.prompt} />
              </div>
              {isOpen && step.options ? (
                <div
                  role="radiogroup"
                  aria-labelledby={labelId}
                  onKeyDown={(event) => {
                    if (!exerciseTakesPickKey(event.nativeEvent, event.currentTarget)) return;
                    const options = step.options!;
                    const index = answerKeyIndex(event.key, options.length);
                    if (index === null) return;
                    event.preventDefault();
                    const form = event.currentTarget.closest("form");
                    flushSync(() => choose(options[index]!));
                    const next = form?.querySelector<HTMLButtonElement>(
                      '[role="radiogroup"]:not(:has([aria-checked="true"])) [role="radio"]',
                    );
                    (
                      next ?? form?.querySelector<HTMLButtonElement>('button[type="submit"]')
                    )?.focus();
                  }}
                  className="grid grid-cols-[repeat(auto-fit,minmax(min(9rem,100%),1fr))] gap-2"
                >
                  {step.options.map((option, index) => (
                    <AnswerOption
                      key={option}
                      compact
                      role="radio"
                      data-answer-control
                      aria-checked={answer === option}
                      state={answer === option ? "picked" : "neutral"}
                      aria-keyshortcuts={`${optionLabel(index)} ${index + 1}`}
                      keycap={optionLabel(index)}
                      onClick={() => choose(option)}
                    >
                      <LabelMarkdown text={option} />
                    </AnswerOption>
                  ))}
                </div>
              ) : isOpen ? (
                <Textarea
                  aria-labelledby={labelId}
                  size="line"
                  placeholder="Fill in this step"
                  value={answer}
                  onChange={(event) => choose(event.target.value)}
                />
              ) : answers !== undefined ? (
                <blockquote className="whitespace-pre-wrap border-l-2 border-border pl-3 text-foreground">
                  {answer.trim().length > 0 ? (
                    <LabelMarkdown text={answer} />
                  ) : (
                    <span className="text-muted-foreground">Left blank</span>
                  )}
                </blockquote>
              ) : null}
              {step.expected !== null && step.expected !== answer ? (
                <div className="rounded-xl border border-correct/40 bg-correct-surface px-3 py-2">
                  <Kicker className="mb-1 text-correct">Expected step</Kicker>
                  <ChatMarkdown text={step.expected} cwd={props.markdownCwd} />
                </div>
              ) : null}
            </div>
          </li>
        );
      })}
    </ol>
  );
}
