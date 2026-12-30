import type {
  EnvironmentId,
  LearningFamiliarity,
  LearningPurpose,
  ThreadId,
} from "@aprende/contracts";
import { ChevronDownIcon } from "lucide-react";
import { useId } from "react";

import { cn } from "~/lib/utils";
import { Flight } from "./Flight";
import type { PracticeKind } from "./knowledge.logic";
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
  readonly practice?: PracticeKind | undefined;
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
  const pick = (taps: Partial<Taps>) => {
    const next = tap(threadId, taps);
    // A tap that does not arrive is a skipped tap; the session goes on either way.
    if (next !== null) void setOpeningContext({ environmentId, input: { threadId, ...next } });
  };

  return (
    <section
      aria-label="Getting started"
      className={cn("mx-auto flex w-full max-w-2xl flex-col gap-5 py-5", props.className)}
    >
      <Flight className="w-32 text-foreground" />
      {opening && (
        <h1 className="type-display text-balance text-display-md wrap-anywhere">{opening.title}</h1>
      )}
      <div role="status" className="flex items-center gap-2.5 text-foreground">
        <span aria-hidden className="size-2 rounded-full bg-logo-spark motion-safe:animate-pulse" />
        {props.practice === "apply"
          ? "Preparing a new situation…"
          : props.practice === "repair"
            ? "Preparing a worked example…"
            : props.practice
              ? "Preparing your practice…"
              : "Preparing your first try…"}
      </div>
      <p className="max-w-[52ch] text-muted-foreground">
        {props.practice === "apply"
          ? "Use the idea you just recalled. Explain how you decide."
          : props.practice === "repair"
            ? "Follow one example, then try it with one detail changed."
            : props.practice
              ? "Try it from memory. We’ll work through anything you miss."
              : "Take your best guess. Your answer helps shape what comes next."}
      </p>
      {opening && (
        <details className="group">
          <summary className="inline-flex cursor-pointer list-none items-center gap-2 rounded-lg py-2 text-sm font-medium text-info hover:underline">
            Adjust the difficulty
            <ChevronDownIcon aria-hidden className="size-4 group-open:rotate-180" />
          </summary>
          <div className="flex flex-col gap-4 py-3">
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
            <p className="text-xs text-muted-foreground">Applies after your first answer.</p>
          </div>
        </details>
      )}
    </section>
  );
}
