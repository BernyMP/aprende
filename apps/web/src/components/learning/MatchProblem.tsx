import type { LearningProblemMatch } from "@aprende/contracts";
import { CheckIcon, ChevronLeftIcon } from "lucide-react";
import { useState, type KeyboardEvent, type ReactNode } from "react";
import { flushSync } from "react-dom";

import { observeResize } from "~/lib/observeResize";
import { cn } from "~/lib/utils";
import { Button } from "../ui/button";
import { Kbd } from "../ui/kbd";
import { RadioMark } from "../ui/radio-group";
import {
  firstMatchStep,
  matchFitsGrid,
  matchStepAfterPick,
  type MatchPick,
  type MatchStep,
} from "./ProblemCard.logic";
import { LabelMarkdown } from "./QuestionCard";

type Picks = ReadonlyArray<MatchPick | undefined>;

/**
 * Short matches show as a grid on a wide card and one item at a time otherwise. Both mount and a
 * container query hides one, so neither layout waits on a measurement and a pick survives the
 * switch; a hidden layout is out of the accessibility tree and the tab order.
 */
function Layouts(props: {
  readonly match: LearningProblemMatch;
  readonly grid: ReactNode;
  readonly list: ReactNode;
  /** Whether the layouts hold controls that keep focus across a switch. */
  readonly controls: boolean;
}) {
  if (!matchFitsGrid(props.match)) return props.list;
  return (
    // 33rem of content is about 560px of card.
    <div ref={props.controls ? keepFocusAcrossLayouts : undefined} className="@container">
      <div className="hidden @min-[33rem]:block">{props.grid}</div>
      <div className="@min-[33rem]:hidden">{props.list}</div>
    </div>
  );
}

/**
 * A focused control whose layout the container query hides would leave focus on the page, so it
 * moves to the same item's choices in the layout now shown.
 */
function keepFocusAcrossLayouts(element: HTMLDivElement | null) {
  if (element === null) return;
  let last: HTMLElement | null = null;
  const onFocusIn = (event: FocusEvent) => {
    last = event.target instanceof HTMLElement ? event.target : null;
  };
  const onFocusOut = (event: FocusEvent) => {
    const to = event.relatedTarget;
    // Focus left for good: elsewhere, or to the page while the control is still shown.
    if (to instanceof Node ? !element.contains(to) : last?.checkVisibility()) last = null;
  };
  const stopObserving = observeResize(element, () => {
    if (last === null || last.checkVisibility()) return;
    const active = document.activeElement;
    // Focus went somewhere the learner chose, not to the page.
    if (active !== null && active !== last && !active.contains(element)) return;
    const item = last.closest("[data-match-item]")?.getAttribute("data-match-item");
    const shown = [...element.children].find((child) => child.checkVisibility());
    const target =
      shown?.querySelector<HTMLElement>(
        `[data-match-item="${item}"] [role="radio"][tabindex="0"]`,
      ) ?? shown?.querySelector<HTMLElement>('[role="radio"][tabindex="0"], [data-match-focus]');
    target?.focus({ preventScroll: true });
  });
  element.addEventListener("focusin", onFocusIn);
  element.addEventListener("focusout", onFocusOut);
  return () => {
    stopObserving();
    element.removeEventListener("focusin", onFocusIn);
    element.removeEventListener("focusout", onFocusOut);
  };
}

export function MatchOpen(props: {
  readonly problemId: string;
  readonly match: LearningProblemMatch;
  readonly picks: Picks;
  readonly onPick: (index: number, pick: MatchPick) => void;
}) {
  return (
    <Layouts
      match={props.match}
      grid={<OpenGrid {...props} />}
      list={<OneAtATime {...props} />}
      controls
    />
  );
}

/** A concluded match in the layout it was answered in. `submitted` is empty when they gave up. */
export function MatchGraded(props: {
  readonly problemId: string;
  readonly match: LearningProblemMatch;
  readonly submitted: ReadonlyArray<number | null> | undefined;
}) {
  return (
    <Layouts
      match={props.match}
      grid={<GradedGrid {...props} />}
      list={<GradedList {...props} />}
      controls={false}
    />
  );
}

const NEXT_KEYS = ["ArrowRight", "ArrowDown"];
const PREVIOUS_KEYS = ["ArrowLeft", "ArrowUp"];

/**
 * Number keys pick an option; arrow keys move focus between the radios inside the handler's
 * element without picking, so passing over options never changes an answer.
 */
function onChoiceKeys(
  event: KeyboardEvent<HTMLElement>,
  optionCount: number,
  onPick: (option: number) => void,
  vertical: boolean,
) {
  if (event.altKey || event.ctrlKey || event.metaKey) return;
  // A held key would pick again on each item it moves to.
  if (event.repeat && (/^[1-9]$/.test(event.key) || (vertical && event.key === "Enter"))) {
    event.preventDefault();
    return;
  }
  const radios = [...event.currentTarget.querySelectorAll<HTMLElement>('[role="radio"]')];
  const digit = /^[1-9]$/.test(event.key) ? Number(event.key) : 0;
  // Shift is allowed: some layouts type digits with it.
  if (digit > 0 && digit <= optionCount) {
    event.preventDefault();
    radios[digit - 1]?.focus();
    onPick(digit - 1);
    return;
  }
  if (event.shiftKey) return;
  const keys = vertical ? event.key : event.key.replace(/^Arrow(Up|Down)$/, "");
  const delta = NEXT_KEYS.includes(keys) ? 1 : PREVIOUS_KEYS.includes(keys) ? -1 : 0;
  if (delta === 0) return;
  const from = radios.findIndex((radio) => radio === document.activeElement);
  if (from === -1) return;
  event.preventDefault();
  radios[(from + delta + radios.length) % radios.length]?.focus();
}

// ring, not outline: outline-none's outline-style would win over a focus-visible outline width.
const FOCUS_RING =
  "outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset";

const WRONG_ROW = "bg-wrong-pick/7 dark:bg-wrong-pick/14";

/** "I don't know" as the last radio of an item: quiet until picked, then a dashed tag. */
function DontKnowRadio(props: {
  readonly checked: boolean;
  readonly tabStop: boolean;
  readonly onPick: () => void;
}) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={props.checked}
      tabIndex={props.tabStop ? 0 : -1}
      className={cn(
        "cursor-pointer whitespace-nowrap rounded-md border px-1.5 py-1 text-xs",
        FOCUS_RING,
        props.checked
          ? "border-muted-foreground/60 border-dashed bg-background font-medium text-foreground"
          : "border-transparent text-muted-foreground hover:text-foreground",
      )}
      onClick={props.onPick}
    >
      I don't know
    </button>
  );
}

const answeredCount = (picks: Picks) => picks.filter((pick) => pick !== undefined).length;

const pickStyle = (pick: MatchPick | undefined) =>
  pick === undefined
    ? "bg-border"
    : pick === "dontKnow"
      ? "border border-muted-foreground/60 border-dashed"
      : "bg-primary";

// Literal classes, so Tailwind sees each template.
const GRID_COLUMNS = [
  "",
  "grid-cols-[minmax(0,1fr)_6.5rem_6rem]",
  "grid-cols-[minmax(0,1fr)_repeat(2,6.5rem)_6rem]",
  "grid-cols-[minmax(0,1fr)_repeat(3,5.5rem)_6rem]",
];

function Grid(props: {
  readonly match: LearningProblemMatch;
  readonly laneId: (option: number) => string;
  readonly corner: ReactNode;
  readonly keys: boolean;
  readonly children: ReactNode;
}) {
  return (
    <div className={cn("grid gap-x-1.5 text-sm", GRID_COLUMNS[props.match.options.length])}>
      <div className="col-span-full grid grid-cols-subgrid">
        <div className="self-end pb-2">{props.corner}</div>
        {props.match.options.map((option, at) => (
          <div
            key={option}
            className="flex flex-col items-center justify-end gap-1.5 rounded-t-lg bg-muted/70 px-1.5 pt-2.5 pb-2 text-center font-semibold leading-tight"
          >
            {props.keys ? <Kbd aria-hidden>{at + 1}</Kbd> : null}
            <span id={props.laneId(at)}>
              <LabelMarkdown text={option} />
            </span>
          </div>
        ))}
        <div />
      </div>
      {props.children}
    </div>
  );
}

function GridPrompt(props: {
  readonly id?: string;
  readonly index: number;
  readonly text: string;
  readonly className?: string;
}) {
  return (
    <div className={cn("flex gap-2.5 border-t py-3 ps-1.5 pe-2.5 leading-snug", props.className)}>
      <span aria-hidden className="w-3 shrink-0 text-muted-foreground/70 text-xs tabular-nums">
        {props.index + 1}
      </span>
      <span id={props.id} className="min-w-0">
        <LabelMarkdown text={props.text} />
      </span>
    </div>
  );
}

const laneClass = (tinted: boolean, last: boolean, wrong = false) =>
  cn(
    "flex border-t",
    tinted ? "bg-primary/10" : wrong ? WRONG_ROW : "bg-muted/70",
    last && "rounded-b-lg",
  );

function OpenGrid(props: {
  readonly problemId: string;
  readonly match: LearningProblemMatch;
  readonly picks: Picks;
  readonly onPick: (index: number, pick: MatchPick) => void;
}) {
  const { match, picks } = props;
  const laneId = (at: number) => `${props.problemId}-grid-lane-${at}`;
  return (
    <Grid
      match={match}
      laneId={laneId}
      keys
      corner={
        <p className="flex items-center gap-2 text-muted-foreground text-xs">
          <span aria-hidden className="flex gap-0.5">
            {picks.map((pick, index) => (
              // oxlint-disable-next-line react/no-array-index-key -- items never reorder.
              <span key={index} className={cn("size-2.5 rounded-xs", pickStyle(pick))} />
            ))}
          </span>
          <span>
            <strong className="font-semibold text-foreground">{answeredCount(picks)}</strong> of{" "}
            {picks.length}
            <span className="sr-only"> answered</span>
          </span>
        </p>
      }
    >
      {match.items.map((item, index) => {
        const pick = picks[index];
        const promptId = `${props.problemId}-grid-item-${index}`;
        const last = index === match.items.length - 1;
        const unsure = pick === "dontKnow";
        const tabStop = pick ?? 0;
        const pickHere = (next: MatchPick) => props.onPick(index, next);
        return (
          <div
            key={promptId}
            role="radiogroup"
            aria-labelledby={promptId}
            data-match-item={index}
            className="group/row col-span-full grid grid-cols-subgrid"
            onKeyDown={(event) => onChoiceKeys(event, match.options.length, pickHere, false)}
          >
            <GridPrompt
              id={promptId}
              index={index}
              text={item.prompt}
              className={cn(unsure && "text-muted-foreground")}
            />
            {match.options.map((option, at) => (
              <div
                key={option}
                className={cn(
                  laneClass(pick === at, last),
                  pick !== at && "group-hover/row:bg-muted",
                )}
              >
                <button
                  type="button"
                  role="radio"
                  aria-checked={pick === at}
                  aria-labelledby={laneId(at)}
                  tabIndex={tabStop === at ? 0 : -1}
                  className={cn(
                    "flex flex-1 cursor-pointer items-center justify-center rounded-[inherit] py-2",
                    FOCUS_RING,
                    unsure && "opacity-40",
                  )}
                  onClick={() => pickHere(at)}
                >
                  <RadioMark size="lg" checked={pick === at} />
                </button>
              </div>
            ))}
            <div className="flex items-center justify-center border-t">
              <DontKnowRadio
                checked={unsure}
                tabStop={tabStop === "dontKnow"}
                onPick={() => pickHere("dontKnow")}
              />
            </div>
          </div>
        );
      })}
    </Grid>
  );
}

function OneAtATime(props: {
  readonly problemId: string;
  readonly match: LearningProblemMatch;
  readonly picks: Picks;
  readonly onPick: (index: number, pick: MatchPick) => void;
}) {
  const { match, picks } = props;
  // Until the learner moves here, follow the picks, which the grid may have made.
  const [moved, setMoved] = useState<MatchStep | null>(null);
  const step = moved ?? firstMatchStep(picks);
  const promptId = `${props.problemId}-step-item`;
  const choicesId = `${props.problemId}-step-choices`;
  const reviewId = `${props.problemId}-step-review`;
  // Focus goes to the new item's choices, labelled by its text so it is read out, or to the
  // review heading. Not to the text itself: the chat would take a number key typed there.
  const moveTo = (next: MatchStep, pick?: () => void) => {
    flushSync(() => {
      pick?.();
      setMoved(next);
    });
    // The review opens on the Change of the item just left, a control, for the same reason.
    (next.at === "review"
      ? document.getElementById(`${reviewId}-change-${step.at}`)
      : document.querySelector<HTMLElement>(`#${choicesId} [role="radio"][tabindex="0"]`)
    )?.focus();
  };
  const pickAt = (index: number, pick: MatchPick) =>
    moveTo(
      matchStepAfterPick(
        index,
        step.backToReview,
        picks.map((current, at) => (at === index ? pick : current)),
      ),
      () => props.onPick(index, pick),
    );
  const { at } = step;
  const total = match.items.length;

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center gap-3">
        <div className="flex min-w-0 flex-1 gap-1.5">
          {match.items.map((item, index) => {
            const pick = picks[index];
            const picked =
              pick === undefined
                ? "not answered"
                : pick === "dontKnow"
                  ? "I don't know"
                  : (match.options[pick] ?? "");
            return (
              <button
                // oxlint-disable-next-line react/no-array-index-key -- items never reorder.
                key={index}
                type="button"
                aria-label={`Item ${index + 1}, ${picked}`}
                aria-current={at === index ? "step" : undefined}
                className={cn(
                  "flex h-5 max-w-9 flex-1 cursor-pointer items-center rounded-sm",
                  FOCUS_RING,
                )}
                onClick={() =>
                  moveTo({ at: index, backToReview: at === "review" || step.backToReview })
                }
              >
                <span
                  className={cn(
                    "h-2 w-full rounded-full",
                    at === index ? "bg-background ring-2 ring-primary ring-inset" : pickStyle(pick),
                  )}
                />
              </button>
            );
          })}
        </div>
        <p className="shrink-0 text-muted-foreground text-xs">
          {at === "review" ? (
            <>
              <strong className="font-semibold text-foreground">{answeredCount(picks)}</strong> of{" "}
              {total} done
            </>
          ) : (
            <>
              Item <strong className="font-semibold text-foreground">{at + 1}</strong> of {total}
            </>
          )}
        </p>
      </div>
      {at === "review" ? (
        <div role="group" aria-labelledby={reviewId}>
          <h3 id={reviewId} className="mb-2 font-semibold text-sm">
            Check your picks
          </h3>
          <ol className="divide-y rounded-xl border text-sm">
            {match.items.map((item, index) => {
              const pick = picks[index];
              return (
                // oxlint-disable-next-line react/no-array-index-key -- items never reorder.
                <li key={index} className="flex flex-wrap items-center gap-x-2.5 gap-y-1 px-3 py-2">
                  <span
                    aria-hidden
                    className="w-3 shrink-0 text-muted-foreground/70 text-xs tabular-nums"
                  >
                    {index + 1}
                  </span>
                  <span className="min-w-0 flex-1 basis-48">
                    <LabelMarkdown text={item.prompt} />
                  </span>
                  <span className="ms-auto flex items-center gap-1.5">
                    <Button
                      id={`${reviewId}-change-${index}`}
                      data-match-focus={index === 0 ? "" : undefined}
                      type="button"
                      size="xs"
                      variant="ghost"
                      aria-label={`Change item ${index + 1}`}
                      onClick={() => moveTo({ at: index, backToReview: true })}
                    >
                      Change
                    </Button>
                    <PickTag pick={pick} options={match.options} />
                  </span>
                </li>
              );
            })}
          </ol>
        </div>
      ) : (
        <Stage
          promptId={promptId}
          choicesId={choicesId}
          index={at}
          prompts={match.items.map((item) => item.prompt)}
          options={match.options}
          pick={picks[at]}
          onPick={(pick) => pickAt(at, pick)}
          back={
            step.backToReview
              ? {
                  label: "Back to your picks",
                  go: () => moveTo({ at: "review", backToReview: false }),
                }
              : at === 0
                ? null
                : { label: "Previous", go: () => moveTo({ at: at - 1, backToReview: false }) }
          }
        />
      )}
    </div>
  );
}

function Stage(props: {
  readonly promptId: string;
  readonly choicesId: string;
  readonly index: number;
  readonly prompts: ReadonlyArray<string>;
  readonly options: ReadonlyArray<string>;
  readonly pick: MatchPick | undefined;
  readonly onPick: (pick: MatchPick) => void;
  readonly back: { readonly label: string; readonly go: () => void } | null;
}) {
  const { options, pick } = props;
  const sideBySide = options.length === 2 && matchFitsGrid({ options, items: [] });
  const tabStop = pick ?? 0;
  return (
    <div
      className="rounded-xl bg-muted/70 px-4 pt-4 pb-3 sm:px-5 sm:pt-5"
      onKeyDown={(event) => onChoiceKeys(event, options.length, props.onPick, true)}
    >
      <p className="font-semibold text-muted-foreground text-xs uppercase tracking-wide">
        Item {props.index + 1}
      </p>
      {/* Every prompt shares one cell, so the stage keeps the tallest one's height. */}
      <div className="mt-1.5 mb-4 grid font-medium text-lg leading-snug">
        {props.prompts.map((prompt, at) => (
          <div
            // oxlint-disable-next-line react/no-array-index-key -- items never reorder.
            key={at}
            id={at === props.index ? props.promptId : undefined}
            className={cn("col-start-1 row-start-1", at !== props.index && "invisible")}
          >
            <LabelMarkdown text={prompt} />
          </div>
        ))}
      </div>
      <div className="grid">
        <div
          // A new group per item, so moving focus into it announces the new item.
          key={props.index}
          id={props.choicesId}
          role="radiogroup"
          aria-labelledby={props.promptId}
          data-match-item={props.index}
          className="col-start-1 row-start-1 flex flex-col gap-3"
        >
          <div className={cn("grid gap-2", sideBySide && "grid-cols-2 gap-2.5")}>
            {options.map((option, at) => (
              <button
                key={option}
                type="button"
                role="radio"
                aria-checked={pick === at}
                tabIndex={tabStop === at ? 0 : -1}
                className={cn(
                  "flex cursor-pointer items-center gap-3 rounded-xl border bg-background px-4 text-start font-semibold text-base shadow-xs/5 transition-colors hover:border-primary dark:bg-input/32",
                  FOCUS_RING,
                  sideBySide ? "min-h-14" : "min-h-12 py-2.5",
                  pick === at ? "border-primary bg-primary/10 dark:bg-primary/16" : "border-input",
                )}
                onClick={() => props.onPick(at)}
              >
                <Kbd aria-hidden>{at + 1}</Kbd>
                <span className="min-w-0">
                  <LabelMarkdown text={option} />
                </span>
              </button>
            ))}
          </div>
          <div className="flex min-h-8 items-center justify-end">
            <DontKnowRadio
              checked={pick === "dontKnow"}
              tabStop={tabStop === "dontKnow"}
              onPick={() => props.onPick("dontKnow")}
            />
          </div>
        </div>
        {props.back !== null ? (
          <Button
            type="button"
            size="sm"
            variant="ghost"
            className="col-start-1 row-start-1 self-end justify-self-start"
            onClick={props.back.go}
          >
            <ChevronLeftIcon />
            {props.back.label}
          </Button>
        ) : null}
      </div>
    </div>
  );
}

function PickTag(props: {
  readonly pick: MatchPick | null | undefined;
  readonly options: ReadonlyArray<string>;
}) {
  const { pick } = props;
  if (pick === undefined) return null;
  if (pick === null || pick === "dontKnow")
    return (
      <span className="rounded-full border border-muted-foreground/60 border-dashed px-2.5 py-0.5 text-muted-foreground text-xs">
        I don't know
      </span>
    );
  return (
    <span className="rounded-full bg-primary/8 px-2.5 py-0.5 font-semibold text-primary text-xs dark:bg-primary/16">
      <LabelMarkdown text={props.options[pick] ?? ""} />
    </span>
  );
}

type Grade =
  /** No pick to show: they gave up, or the problem was replaced. */
  | { readonly kind: "none" }
  | { readonly kind: "right" | "wrong" | "picked"; readonly pick: number }
  | { readonly kind: "dontKnow" };

const gradeOf = (
  item: LearningProblemMatch["items"][number],
  submitted: ReadonlyArray<number | null> | undefined,
  index: number,
): Grade => {
  if (submitted === undefined || submitted.length === 0) return { kind: "none" };
  const pick = submitted[index] ?? null;
  if (pick === null) return { kind: "dontKnow" };
  return {
    kind: item.correct === true ? "right" : item.correct === false ? "wrong" : "picked",
    pick,
  };
};

function AnswerMark(props: { readonly size: "sm" | "lg" }) {
  return (
    <span
      aria-hidden
      className={cn(
        "inline-flex shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground",
        props.size === "lg" ? "size-5.5" : "size-4.5",
      )}
    >
      <CheckIcon className={props.size === "lg" ? "size-3.5" : "size-3"} strokeWidth={3} />
    </span>
  );
}

function WrongPickMark(props: { readonly size: "sm" | "lg" }) {
  return (
    <span
      aria-hidden
      className={cn(
        "inline-flex shrink-0 items-center justify-center rounded-full border-2 border-wrong-pick bg-background",
        props.size === "lg" ? "size-5.5" : "size-4.5",
      )}
    >
      <span
        className={cn("rounded-full bg-wrong-pick", props.size === "lg" ? "size-2" : "size-1.5")}
      />
    </span>
  );
}

const STATUS = {
  right: { label: "Right", className: "text-primary" },
  wrong: { label: "Not quite", className: "text-wrong-pick" },
  dontKnow: { label: "Didn't know", className: "text-muted-foreground" },
} as const;

function GradedGrid(props: {
  readonly problemId: string;
  readonly match: LearningProblemMatch;
  readonly submitted: ReadonlyArray<number | null> | undefined;
}) {
  const { match } = props;
  const option = (at: number | null) => <LabelMarkdown text={match.options[at ?? -1] ?? ""} />;
  return (
    <Grid
      match={match}
      laneId={(at) => `${props.problemId}-graded-lane-${at}`}
      keys={false}
      corner={null}
    >
      {match.items.map((item, index) => {
        const grade = gradeOf(item, props.submitted, index);
        const pick =
          grade.kind === "right" || grade.kind === "wrong" || grade.kind === "picked"
            ? grade.pick
            : null;
        const last = index === match.items.length - 1;
        const wrong = grade.kind === "wrong";
        const status = grade.kind === "none" || grade.kind === "picked" ? null : STATUS[grade.kind];
        return (
          // oxlint-disable-next-line react/no-array-index-key -- items never reorder.
          <div key={index} className="col-span-full grid grid-cols-subgrid">
            <GridPrompt index={index} text={item.prompt} className={cn(wrong && WRONG_ROW)} />
            {match.options.map((name, at) => (
              <div
                key={name}
                aria-hidden
                className={cn(
                  laneClass(
                    item.answer === at || (grade.kind === "picked" && pick === at),
                    last,
                    wrong,
                  ),
                  "flex-col items-center justify-center gap-1 py-2",
                )}
              >
                {item.answer === at ? (
                  <>
                    <AnswerMark size="lg" />
                    {grade.kind === "wrong" || grade.kind === "dontKnow" ? (
                      <span className="font-semibold text-2xs text-primary leading-none">
                        answer
                      </span>
                    ) : null}
                  </>
                ) : wrong && pick === at ? (
                  <>
                    <WrongPickMark size="lg" />
                    <span className="font-semibold text-2xs text-wrong-pick leading-none">
                      your pick
                    </span>
                  </>
                ) : grade.kind === "picked" && pick === at ? (
                  <RadioMark size="lg" checked />
                ) : null}
              </div>
            ))}
            <div
              className={cn(
                "flex items-center justify-center border-t px-1 text-center font-semibold text-xs",
                wrong && WRONG_ROW,
                status?.className,
              )}
            >
              {status?.label}
              <span className="sr-only">
                {grade.kind === "right" ? (
                  <>: {option(pick)}</>
                ) : grade.kind === "picked" ? (
                  <>Your pick: {option(pick)}</>
                ) : (
                  <>
                    {status === null ? null : ". "}
                    {wrong ? <>Your pick: {option(pick)}. </> : null}
                    {item.answer === null ? null : <>Answer: {option(item.answer)}</>}
                  </>
                )}
              </span>
            </div>
          </div>
        );
      })}
    </Grid>
  );
}

function GradedList(props: {
  readonly match: LearningProblemMatch;
  readonly submitted: ReadonlyArray<number | null> | undefined;
}) {
  const { match } = props;
  const option = (at: number) => <LabelMarkdown text={match.options[at] ?? ""} />;
  return (
    <ol className="divide-y rounded-xl border text-sm">
      {match.items.map((item, index) => {
        const grade = gradeOf(item, props.submitted, index);
        const answer =
          item.answer === null ? null : (
            <span>
              Answer: <strong className="font-semibold">{option(item.answer)}</strong>
            </span>
          );
        const separator = (
          <span aria-hidden className="text-border">
            ·
          </span>
        );
        return (
          <li
            // oxlint-disable-next-line react/no-array-index-key -- items never reorder.
            key={index}
            className={cn(
              "flex gap-2.5 px-3 py-2.5",
              grade.kind === "wrong" && cn(WRONG_ROW, "first:rounded-t-xl last:rounded-b-xl"),
            )}
          >
            <span className="flex h-5 w-4.5 shrink-0 items-center">
              {grade.kind === "right" ? (
                <AnswerMark size="sm" />
              ) : grade.kind === "wrong" ? (
                <WrongPickMark size="sm" />
              ) : grade.kind === "dontKnow" ? (
                <span
                  aria-hidden
                  className="size-4.5 rounded-full border border-muted-foreground/60 border-dashed"
                />
              ) : (
                <span aria-hidden className="w-3 text-muted-foreground/70 text-xs tabular-nums">
                  {index + 1}
                </span>
              )}
            </span>
            <div className="min-w-0 flex-1">
              <LabelMarkdown text={item.prompt} />
              {grade.kind === "none" && answer === null ? null : (
                <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs">
                  {grade.kind === "right" ? (
                    <>
                      <span className="font-semibold text-primary">Right</span>
                      {separator}
                      <strong className="font-semibold">{option(grade.pick)}</strong>
                    </>
                  ) : grade.kind === "wrong" ? (
                    <>
                      <span className="font-semibold text-wrong-pick">
                        Your pick: {option(grade.pick)}
                      </span>
                      {separator}
                      {answer}
                    </>
                  ) : grade.kind === "dontKnow" ? (
                    <>
                      <span className="font-semibold text-muted-foreground">You didn't know</span>
                      {answer === null ? null : separator}
                      {answer}
                    </>
                  ) : grade.kind === "picked" ? (
                    <span className="text-muted-foreground">Your pick: {option(grade.pick)}</span>
                  ) : (
                    answer
                  )}
                </p>
              )}
            </div>
          </li>
        );
      })}
    </ol>
  );
}
