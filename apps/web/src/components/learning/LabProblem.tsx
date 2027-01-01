import type {
  EnvironmentId,
  LearningLabCheck,
  LearningLabSubmission,
  LearningProblemLabView,
  ScopedThreadRef,
} from "@aprende/contracts";
import type { HtmlRenderLabState } from "@aprende/shared/htmlRender";
import { RotateCcwIcon } from "lucide-react";
import { useState } from "react";

import { cn } from "~/lib/utils";
import { HtmlRenderFrame } from "../chat/HtmlRenderFrame";
import { Button } from "../ui/button";
import { Kicker, Tick } from "./Folio";
import { LabelMarkdown } from "./QuestionCard";

function toLabSubmission(state: HtmlRenderLabState): LearningLabSubmission {
  return {
    summary: state.summary,
    ...(state.valuesJson !== undefined ? { valuesJson: state.valuesJson } : {}),
    ...(state.checks !== undefined && state.checks.length > 0
      ? { checks: state.checks.map((check) => ({ label: check.label, passed: check.passed })) }
      : {}),
    ...(state.autoSolved !== undefined ? { autoSolved: state.autoSolved } : {}),
  };
}

function LabCheckPills(props: { readonly checks: ReadonlyArray<LearningLabCheck> }) {
  if (props.checks.length === 0) return null;
  return (
    <div className="flex flex-wrap gap-1.5">
      {props.checks.map((check, index) => (
        <span
          // oxlint-disable-next-line react/no-array-index-key -- lab checks have no stable id
          key={index}
          className={cn(
            "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 font-medium text-xs",
            check.passed
              ? "border-correct/50 bg-correct-surface text-correct"
              : "border-border bg-card text-muted-foreground",
          )}
        >
          {check.passed ? (
            <Tick className="size-3" />
          ) : (
            <span
              aria-hidden
              className="size-2 shrink-0 rounded-full border border-muted-foreground/50"
            />
          )}
          <span>{check.label}</span>
        </span>
      ))}
    </div>
  );
}

function LabStateSummary(props: { readonly state: LearningLabSubmission }) {
  return (
    <div className="flex flex-col gap-1.5">
      <p className="text-foreground">{props.state.summary}</p>
      {props.state.checks !== undefined ? <LabCheckPills checks={props.state.checks} /> : null}
    </div>
  );
}

export function LabProblem(props: {
  readonly lab: LearningProblemLabView;
  readonly environmentId: EnvironmentId;
  readonly threadRef: ScopedThreadRef;
  readonly locked: boolean;
  readonly liveState: LearningLabSubmission | null;
  readonly onLabState?: ((state: LearningLabSubmission | null) => void) | undefined;
}) {
  const { lab } = props;
  const [resetNonce, setResetNonce] = useState(0);

  return (
    <div className="mt-3 flex flex-col gap-2">
      {lab.goal !== undefined && lab.goal.trim().length > 0 ? (
        <div className="flex items-baseline gap-2 rounded-xl border border-info/30 bg-muted/40 px-3 py-2 text-xs">
          <Kicker as="span" className="shrink-0">
            Goal
          </Kicker>
          <span className="min-w-0 text-foreground">
            <LabelMarkdown text={lab.goal} />
          </span>
        </div>
      ) : null}
      <div className="overflow-hidden rounded-lg border border-border bg-background">
        <HtmlRenderFrame
          environmentId={props.environmentId}
          htmlRender={{
            attachmentId: lab.attachmentId,
            title: lab.title,
            height: lab.height,
          }}
          threadRef={props.threadRef}
          onLabState={
            props.onLabState !== undefined
              ? (next) => props.onLabState?.(toLabSubmission(next))
              : undefined
          }
          labLocked={props.locked}
          labResetNonce={resetNonce}
          hideLabStrip
        />
      </div>
      {!props.locked ? (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-muted/40 px-3 py-2 text-xs">
          <div className="min-w-0 flex-1">
            {props.liveState !== null ? (
              <LabStateSummary state={props.liveState} />
            ) : (
              <p className="text-muted-foreground">
                Interact with the lab above to record your state.
              </p>
            )}
          </div>
          <Button
            type="button"
            size="xs"
            variant="outline"
            onClick={() => {
              props.onLabState?.(null);
              setResetNonce((value) => value + 1);
            }}
          >
            <RotateCcwIcon />
            Reset lab
          </Button>
        </div>
      ) : null}
    </div>
  );
}

export function LabSubmitted(props: { readonly lab: LearningLabSubmission }) {
  return (
    <div className="rounded-xl border border-border bg-muted/40 px-3.5 py-2.5 text-sm">
      <Kicker className="mb-1">Submitted lab state</Kicker>
      <LabStateSummary state={props.lab} />
    </div>
  );
}
