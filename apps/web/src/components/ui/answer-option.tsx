import { cva } from "class-variance-authority";
import type * as React from "react";

import { cn } from "~/lib/utils";

export type AnswerOptionState = "neutral" | "picked" | "right" | "miss";

const answerOptionVariants = cva(
  "@container/option flex min-h-12 w-full flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border py-2 ps-2.5 pe-3.5 text-left font-medium text-[0.9375rem] text-foreground outline-none transition-[border-color,background-color] duration-100 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset motion-reduce:transition-none",
  {
    variants: {
      state: {
        neutral:
          "border-border-strong bg-card enabled:cursor-pointer enabled:hover:border-primary/65 enabled:hover:bg-accent/50 disabled:text-muted-foreground",
        picked: "border-primary bg-accent enabled:cursor-pointer",
        right: "border-correct-solid bg-correct-surface",
        miss: "border-wrong-pick-solid bg-wrong-pick-surface",
      },
    },
  },
);

const keycapVariants = cva(
  "flex size-6 shrink-0 items-center justify-center rounded-sm border font-mono font-medium text-xs tabular-nums leading-none transition-[border-color,background-color,color] duration-100 motion-reduce:transition-none",
  {
    variants: {
      state: {
        neutral: "border-border-strong bg-secondary text-secondary-label",
        picked: "border-primary bg-primary text-primary-foreground",
        right: "border-correct/40 bg-card/60 text-correct",
        miss: "border-wrong-pick/40 bg-card/60 text-wrong-pick",
      },
    },
  },
);

// Every settled state carries a word as well as a colour.
const OUTCOME: Record<
  Exclude<AnswerOptionState, "neutral">,
  { label: string; className: string }
> = {
  picked: { label: "Your pick", className: "text-primary" },
  right: { label: "Right", className: "text-correct" },
  miss: { label: "Your guess", className: "text-wrong-pick" },
};

interface AnswerOptionProps extends Omit<React.ComponentProps<"button">, "type"> {
  readonly state?: AnswerOptionState;
  readonly compact?: boolean;
  /** The key that picks this option, shown as a keycap: "A", "B", "1". */
  readonly keycap: string;
}

/** One answer to a question. Once checked (right or miss) it can no longer be pressed. */
export function AnswerOption({
  state = "neutral",
  compact,
  keycap,
  className,
  children,
  disabled,
  ...props
}: AnswerOptionProps) {
  const outcome = state === "neutral" ? null : OUTCOME[state];
  // Keep phone rows the same height as you switch answers. A check on the
  // letter replaces the extra line, with the selected label still read aloud.
  const checked = compact && state === "picked";
  return (
    <button
      type="button"
      data-slot="answer-option"
      data-state={state}
      disabled={disabled || state === "right" || state === "miss"}
      className={cn(
        answerOptionVariants({ state }),
        compact && "gap-x-2 py-1.5 leading-snug",
        className,
      )}
      {...props}
    >
      <span aria-hidden className={cn(keycapVariants({ state }), checked && "relative")}>
        {keycap}
        {checked && (
          <svg
            viewBox="0 0 16 16"
            className="absolute -top-1.5 -end-1.5 size-3.5 rounded-full bg-primary text-primary-foreground ring-2 ring-accent"
          >
            <path
              d="M3.5 8.5l3 3 6-7"
              fill="none"
              stroke="currentColor"
              strokeWidth={2.4}
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        )}
      </span>
      <span className="min-w-0 flex-1">{children}</span>
      {checked ? (
        <span className="sr-only">{OUTCOME.picked.label}</span>
      ) : outcome ? (
        <span
          className={cn(
            // On a narrow card the word goes under the answer, so a long one keeps its width.
            "ms-auto inline-flex shrink-0 items-center gap-1 font-mono font-medium text-kicker uppercase @max-[16rem]/option:ms-0 @max-[16rem]/option:basis-full @max-[16rem]/option:ps-10",
            outcome.className,
          )}
        >
          {state === "right" ? (
            <svg aria-hidden viewBox="0 0 16 16" className="size-3.5">
              <path
                d="M3.5 8.5l3 3 6-7"
                fill="none"
                stroke="currentColor"
                strokeWidth={2.4}
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          ) : null}
          {outcome.label}
        </span>
      ) : null}
    </button>
  );
}
