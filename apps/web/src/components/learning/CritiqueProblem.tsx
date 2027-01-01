import type { LearningProblemCritiqueView } from "@aprende/contracts";

import { cn } from "~/lib/utils";
import { Kicker, MissMark, Tick } from "./Folio";
import { LabelMarkdown } from "./QuestionCard";
import { exerciseTakesPickKey } from "./waitingCardFocus";

const STEP_ROW = "flex w-full items-start gap-3 rounded-lg border px-3.5 py-3 text-left text-sm";

function formatStepNumbers(steps: ReadonlyArray<number>): string {
  const numbers = steps.map((step) => String(step + 1));
  if (numbers.length <= 1) return numbers[0] ?? "";
  if (numbers.length === 2) return `${numbers[0]} and ${numbers[1]}`;
  return `${numbers.slice(0, -1).join(", ")}, and ${numbers[numbers.length - 1]}`;
}

export function CritiqueOpen(props: {
  readonly critique: LearningProblemCritiqueView;
  readonly selectedSteps: ReadonlyArray<number>;
  readonly pending: boolean;
  readonly onToggleStep: (index: number) => void;
}) {
  const { critique, selectedSteps } = props;

  return (
    <div className="flex flex-col gap-3">
      <p className="text-muted-foreground text-xs">
        {critique.allowMultiple ? "Select every flawed step." : "Tap the flawed step."}
      </p>
      <div
        role={critique.allowMultiple ? "group" : "radiogroup"}
        aria-label="Argument steps"
        onKeyDown={(event) => {
          if (
            props.pending ||
            !exerciseTakesPickKey(event.nativeEvent, event.currentTarget) ||
            !/^[0-9]$/.test(event.key)
          )
            return;
          const index = event.key === "0" ? 9 : Number(event.key) - 1;
          if (index >= critique.steps.length) return;
          event.preventDefault();
          event.currentTarget.querySelectorAll("button")[index]?.focus();
          props.onToggleStep(index);
        }}
        className="flex flex-col gap-2"
      >
        {critique.steps.map((step, index) => {
          const selected = selectedSteps.includes(index);
          return (
            <button
              // oxlint-disable-next-line react/no-array-index-key -- argument steps never reorder
              key={index}
              type="button"
              role={critique.allowMultiple ? "checkbox" : "radio"}
              aria-checked={selected}
              aria-keyshortcuts={String((index + 1) % 10)}
              data-answer-control
              disabled={props.pending}
              onClick={() => props.onToggleStep(index)}
              className={cn(
                STEP_ROW,
                "cursor-pointer outline-none transition-[background-color,border-color] duration-100 ease-folio focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset",
                selected
                  ? "border-wrong-pick/60 bg-wrong-pick-surface"
                  : "border-border bg-card hover:bg-muted/50",
              )}
            >
              <span
                aria-hidden
                className={cn(
                  "flex size-6 shrink-0 items-center justify-center rounded-md border font-semibold font-mono text-xs tabular-nums",
                  selected
                    ? "border-wrong-pick/50 bg-card text-wrong-pick"
                    : "border-border bg-background text-muted-foreground",
                )}
              >
                {index + 1}
              </span>
              <div className="min-w-0 flex-1 space-y-0.5 pt-0.5">
                {step.label !== undefined ? <Kicker>{step.label}</Kicker> : null}
                <div>
                  <LabelMarkdown text={step.content} />
                </div>
              </div>
              {selected ? (
                <span className="mt-0.5 shrink-0 font-semibold font-ui text-wrong-pick text-xs">
                  Flagged as flawed
                </span>
              ) : null}
            </button>
          );
        })}
      </div>
    </div>
  );
}

export function CritiqueReviewed(props: {
  readonly critique: LearningProblemCritiqueView;
  readonly pickedSteps: ReadonlyArray<number> | undefined;
  readonly pickedCorrect: boolean | null;
  readonly gaveUp: boolean;
}) {
  const { critique, pickedSteps, gaveUp } = props;
  const flawedSteps = critique.flawedSteps;
  const revealed = flawedSteps !== null;
  const flawedSet = new Set(flawedSteps ?? []);
  const pickedSet = new Set(pickedSteps ?? []);

  const spotted =
    !revealed || pickedSteps === undefined || gaveUp
      ? null
      : props.pickedCorrect !== null
        ? props.pickedCorrect
        : flawedSet.size === pickedSet.size && [...flawedSet].every((step) => pickedSet.has(step));

  const flawLocationText =
    flawedSteps !== null && flawedSteps.length > 0
      ? flawedSteps.length === 1
        ? `The flaw was in step ${flawedSteps[0]! + 1}.`
        : `The flaws were in steps ${formatStepNumbers(flawedSteps)}.`
      : null;

  return (
    <div className="flex flex-col gap-2.5 text-sm">
      {revealed && (spotted !== null || (gaveUp && flawLocationText !== null)) ? (
        <div className="flex items-center gap-2">
          {spotted === true ? (
            <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-correct-surface text-correct">
              <Tick className="size-3.5" />
            </span>
          ) : (
            <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-wrong-pick-surface text-wrong-pick">
              <MissMark className="size-3.5" />
            </span>
          )}
          <p className={cn("font-medium", spotted === true ? "text-correct" : "text-foreground")}>
            {spotted === true
              ? flawedSteps.length === 1
                ? "You spotted the flawed step."
                : "You spotted the flawed steps."
              : flawLocationText}
          </p>
        </div>
      ) : null}
      <ol className="flex flex-col gap-2">
        {critique.steps.map((step, index) => {
          const picked = pickedSet.has(index);
          const isFlawed = flawedSet.has(index);
          const hit = revealed && picked && isFlawed;
          const missedFlaw = revealed && !picked && isFlawed;
          const falseAlarm = revealed && picked && !isFlawed;

          return (
            <li
              // oxlint-disable-next-line react/no-array-index-key -- argument steps never reorder
              key={index}
              className={cn(
                STEP_ROW,
                hit
                  ? "border-correct/50 bg-correct-surface"
                  : missedFlaw || falseAlarm
                    ? "border-wrong-pick/50 bg-wrong-pick-surface"
                    : !revealed && picked
                      ? "border-border bg-card"
                      : "border-transparent bg-muted/40 text-muted-foreground",
              )}
            >
              <span
                aria-hidden
                className={cn(
                  "flex size-6 shrink-0 items-center justify-center rounded-md border font-semibold font-mono text-xs tabular-nums",
                  hit
                    ? "border-correct/50 bg-card text-correct"
                    : missedFlaw || falseAlarm
                      ? "border-wrong-pick/50 bg-card text-wrong-pick"
                      : "border-border bg-background text-muted-foreground",
                )}
              >
                {hit ? (
                  <Tick className="size-3.5" />
                ) : missedFlaw || falseAlarm ? (
                  <MissMark className="size-3.5" />
                ) : (
                  index + 1
                )}
              </span>
              <div className="min-w-0 flex-1 space-y-0.5 pt-0.5">
                {step.label !== undefined ? <Kicker>{step.label}</Kicker> : null}
                <div>
                  <LabelMarkdown text={step.content} />
                </div>
              </div>
              {hit ? (
                <span className="mt-0.5 shrink-0 font-semibold font-ui text-correct text-xs">
                  Spotted flaw
                </span>
              ) : missedFlaw ? (
                <span className="mt-0.5 shrink-0 font-semibold font-ui text-wrong-pick text-xs">
                  Flawed step
                </span>
              ) : falseAlarm ? (
                <span className="mt-0.5 shrink-0 font-semibold font-ui text-wrong-pick text-xs">
                  Your pick
                </span>
              ) : !revealed && picked ? (
                <span className="mt-0.5 shrink-0 font-semibold font-ui text-muted-foreground text-xs">
                  Flagged as flawed
                </span>
              ) : null}
            </li>
          );
        })}
      </ol>
    </div>
  );
}
