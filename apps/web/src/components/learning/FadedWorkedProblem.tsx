import type { LearningFadedStepView, LearningProblemFadedView } from "@aprende/contracts";

import { cn } from "~/lib/utils";
import ChatMarkdown from "../ChatMarkdown";
import { Textarea } from "../ui/textarea";
import { Kicker } from "./Folio";
import { LabelMarkdown } from "./QuestionCard";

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
              className="flex gap-3 rounded-2xl border border-border bg-muted/40 px-3.5 py-3"
            >
              <span
                aria-hidden
                className="flex size-6 shrink-0 items-center justify-center rounded-full border border-border bg-card font-semibold font-ui text-muted-foreground text-xs tabular-nums"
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

        return (
          <li
            key={stepNumber}
            className={cn(
              "flex gap-3 rounded-2xl border bg-card px-3.5 py-3",
              isOpen ? "border-info/50" : "border-border",
            )}
          >
            <span
              aria-hidden
              className={cn(
                "flex size-6 shrink-0 items-center justify-center rounded-full border font-semibold font-ui text-xs tabular-nums",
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
              {isOpen ? (
                <Textarea
                  aria-labelledby={labelId}
                  size="line"
                  placeholder="Fill in this step"
                  value={answer}
                  onChange={(event) => {
                    if (blankIndex === null) return;
                    const next = Array.from({ length: blankCount }, (_, at) =>
                      at === blankIndex ? event.target.value : (answers?.[at] ?? ""),
                    );
                    onChange(next);
                  }}
                />
              ) : answers !== undefined ? (
                <blockquote className="whitespace-pre-wrap border-l-2 border-border pl-3 text-foreground">
                  {answer.trim().length > 0 ? (
                    answer
                  ) : (
                    <span className="text-muted-foreground">Left blank</span>
                  )}
                </blockquote>
              ) : null}
              {step.expected !== null ? (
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
