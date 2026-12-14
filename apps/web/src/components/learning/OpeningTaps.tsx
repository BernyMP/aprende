import type {
  EnvironmentId,
  LearningFamiliarity,
  LearningPurpose,
  LearningThreadState,
  ThreadId,
} from "@aprende/contracts";
import { AsyncResult } from "effect/reactivity";
import { useId } from "react";

import { cn } from "~/lib/utils";
import { useEnvironmentQuerySelector } from "~/state/query";
import { serverEnvironment } from "~/state/server";
import { useAtomCommand } from "~/state/use-atom-command";

import { Button } from "../ui/button";
import { type OpeningTaps as Taps, useOpeningSessionStore } from "./openingSession";

const FAMILIARITY: ReadonlyArray<readonly [LearningFamiliarity, string]> = [
  ["new", "New to me"],
  ["basics", "Some basics"],
  ["rusty", "Used it, rusty"],
  ["fluent", "Use it often"],
];

const PURPOSE: ReadonlyArray<readonly [LearningPurpose, string]> = [
  ["curiosity", "Curiosity"],
  ["exam", "An exam"],
  ["work", "Work"],
  ["build", "To build something"],
];

function TapRow<Value extends string>(props: {
  readonly question: string;
  readonly options: ReadonlyArray<readonly [Value, string]>;
  readonly picked: Value | null;
  readonly onPick: (value: Value | null) => void;
}) {
  const labelId = useId();
  return (
    <div role="group" aria-labelledby={labelId} className="flex flex-col gap-2">
      <p id={labelId} className="font-medium text-foreground text-sm">
        {props.question}
      </p>
      <div className="flex flex-wrap gap-2">
        {props.options.map(([value, label]) => (
          <Button
            key={value}
            size="sm"
            variant={props.picked === value ? "secondary" : "outline"}
            aria-pressed={props.picked === value}
            onClick={() => props.onPick(props.picked === value ? null : value)}
          >
            {label}
          </Button>
        ))}
      </div>
    </div>
  );
}

/**
 * Two optional taps for the wait before a new session's first step. Each tap goes to the server
 * at once and reaches the tutor with the learner's first answers; skipping changes nothing.
 * Renders nothing for any session but the one the learner just started.
 */
export function OpeningTapsPanel(props: {
  readonly environmentId: EnvironmentId;
  readonly threadId: ThreadId;
  readonly className?: string;
}) {
  const { environmentId, threadId } = props;
  const opening = useOpeningSessionStore((state) =>
    state.opening?.threadId === threadId ? state.opening : null,
  );
  const tap = useOpeningSessionStore((state) => state.tap);
  const setOpeningContext = useAtomCommand(serverEnvironment.setOpeningContext, {
    reportFailure: false,
  });
  if (opening === null) return null;

  const pick = (taps: Partial<Taps>) => {
    const next = tap(threadId, taps);
    // A tap that does not arrive is a skipped tap; the session goes on either way.
    if (next !== null) void setOpeningContext({ environmentId, input: { threadId, ...next } });
  };

  return (
    <section
      aria-label="While your first step is prepared"
      className={cn("flex animate-enter flex-col gap-5", props.className)}
    >
      <p className="text-muted-foreground text-sm">
        Two optional taps while your first step is prepared.
      </p>
      <TapRow
        question="How much of this do you already know?"
        options={FAMILIARITY}
        picked={opening.familiarity}
        onPick={(familiarity) => pick({ familiarity })}
      />
      <TapRow
        question="What is it for?"
        options={PURPOSE}
        picked={opening.purpose}
        onPick={(purpose) => pick({ purpose })}
      />
    </section>
  );
}

const selectHasCard = (result: AsyncResult.AsyncResult<LearningThreadState, unknown>): boolean => {
  const state = AsyncResult.getOrElse(result, () => null);
  return (
    state !== null &&
    state.questions.length + state.problems.length + (state.sequences?.length ?? 0) > 0
  );
};

/**
 * The opening taps for a session screen: shown while the first tutor turn runs, gone for good
 * once the session has its first card.
 */
export function OpeningTaps(props: {
  readonly environmentId: EnvironmentId;
  readonly threadId: ThreadId;
  readonly className?: string;
}) {
  const { environmentId, threadId } = props;
  const isOpening = useOpeningSessionStore((state) => state.opening?.threadId === threadId);
  const hasCard = useEnvironmentQuerySelector(
    isOpening ? serverEnvironment.learningThreadLive({ environmentId, input: { threadId } }) : null,
    selectHasCard,
  );
  return isOpening && !hasCard ? <OpeningTapsPanel {...props} /> : null;
}
