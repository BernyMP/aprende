import { scopedThreadKey } from "@aprende/client-runtime/environment";
import { planNodeMastery, type LearningThreadState } from "@aprende/contracts";
import { ArrowDownIcon, EyeIcon, EyeOffIcon, MessageCircleReplyIcon } from "lucide-react";
import { Activity, type ReactNode, useRef, useState } from "react";
import { useStableCallback } from "~/hooks/useStableCallback";
import { cn } from "~/lib/utils";
import type { TimelineEntry } from "../../session-logic";
import { useChatCanvas } from "../chat/ChatCanvasContext";
import { closeThreadFind } from "../chat/threadFindStore";
import { Button } from "../ui/button";
import { Kicker, Tick } from "./Folio";
import { CurrentStepContext } from "./LearningTimelineRow";
import { MAP_STEP_STATE_LABEL, mapSteps } from "./lessonMap.logic";
import { LessonStepContent, type StepContentProps } from "./LessonStepContent";
import {
  currentLessonCard,
  isRepeatAttempt,
  isStepSubmission,
  lessonStep,
  type SettledStep,
} from "./lessonStep";
import { ProblemCard } from "./ProblemCard";
import { QuestionCard } from "./QuestionCard";
import { READING_TYPE } from "./readingType";
import { SequenceStage } from "./SequenceStage";
import { useLearningThreadQuery } from "./useLearningThread";

type Panel = "active" | "history";
interface StageProps extends StepContentProps {
  readonly entries: ReadonlyArray<TimelineEntry>;
  readonly busy: boolean;
  readonly footer: ReactNode;
  readonly failed: boolean;
  readonly findOpen: boolean;
  readonly awaitingUser: boolean;
  readonly citationKey: string | null;
  readonly children: ReactNode;
  readonly attachPageScroll: ((node: HTMLElement) => () => void) | undefined;
  /** Height of the composer that overlays the bottom of the stage. */
  readonly inset: number;
}

interface Selection {
  readonly panel: Panel;
  readonly stepKey: string | null;
  readonly citationKey: string | null;
  readonly messageKey: string | null;
}

export function LessonStudioStage({
  children,
  attachPageScroll,
  entries,
  busy,
  footer,
  failed,
  findOpen,
  awaitingUser,
  citationKey,
  inset,
  ...content
}: StageProps) {
  const { threadRef, markdownCwd, onImageExpand } = content;
  const { data: state, isPending, error } = useLearningThreadQuery(threadRef);
  const [selections, setSelections] = useState<Record<string, Selection>>({});
  const [explanation, setExplanation] = useState<{ key: string; shown: boolean } | null>(null);
  const register = useChatCanvas()?.registerTimeline;
  const attachScroller = useStableCallback((node: HTMLDivElement | null) => {
    if (!node) return;
    register?.(node);
    const detach = attachPageScroll?.(node);
    return () => {
      detach?.();
      register?.(null);
    };
  });
  const threadKey = scopedThreadKey(threadRef);
  const reply = useRef<HTMLDivElement>(null);
  const work = useRef<HTMLDivElement>(null);
  const lastUser = entries.findLast(
    (entry) => entry.kind === "message" && entry.message.role === "user",
  );
  const messageKey = lastUser?.id ?? null;
  const message = lastUser?.kind === "message" ? lastUser.message.text : "";
  const [settled, setSettled] = useState<SettledStep | null>(null);
  const previous = settled?.thread === threadKey ? settled : null;
  const current = currentLessonCard(state, previous, messageKey, message);
  const stepKey = current ? `${threadKey}:${current.tool}:${current.card.id}` : null;
  const step = lessonStep(entries, current, busy);
  const sameStep = current && previous?.id === current.card.id && previous.tool === current.tool;
  const waiting = current?.card.status === "open";
  if (step && current && (!sameStep || (waiting && previous?.messageKey !== messageKey))) {
    setSettled({ thread: threadKey, id: current.card.id, tool: current.tool, messageKey });
  }
  const recording = waiting && busy && previous && sameStep && isStepSubmission(previous, message);
  const mountCard = step !== null || sameStep;
  const send = content.onSendAppMessage;
  const next =
    !busy &&
    send &&
    current?.tool === "pose_problem" &&
    current.card.status === "concluded" &&
    state?.problems.at(-1)?.id === current.card.id
      ? () => send("Next problem.")
      : undefined;
  const saved = selections[threadKey];
  const remember = (panel: Panel) => {
    setSelections((previous) => ({
      ...previous,
      [threadKey]: { panel, stepKey, citationKey, messageKey },
    }));
  };
  const select = (panel: Panel) => {
    if (findOpen) closeThreadFind();
    remember(panel);
  };
  const selection =
    saved?.stepKey === stepKey &&
    saved.citationKey === citationKey &&
    saved.messageKey === messageKey
      ? saved.panel
      : null;
  const newCitation = citationKey !== null && citationKey !== saved?.citationKey;
  // A citation activates History once. The URL may stay put for subsequent turns.
  if (newCitation && step) remember("history");
  const defaultPanel = step && !step.needsHistory && !failed && !newCitation ? "active" : "history";
  const panel =
    findOpen || awaitingUser || (selection === "active" && !step)
      ? "history"
      : (selection ?? defaultPanel);
  const showStep = () => select("active");
  const hasContext = panel === "active" && !!step?.content.length;
  const canCover =
    hasContext &&
    waiting &&
    step.content.every((entry) => entry.kind === "message" && !entry.message.attachments?.length);
  const explanationKey = JSON.stringify([stepKey, messageKey, step?.replyId]);
  const repeat = waiting && isRepeatAttempt(current, state);
  const fromMemory =
    repeat &&
    !step?.replyId &&
    step?.content.every((entry) => entry.kind === "message" && entry.message.role === "assistant");
  const framed =
    hasContext &&
    (!canCover || (explanation?.key === explanationKey ? explanation.shown : !fromMemory));
  const explanationLabel = `${framed ? "Hide" : "Show"} ${repeat && fromMemory ? "feedback" : "explanation"}`;
  const tab = (value: Panel, label: string) => (
    <Button
      size="xs"
      variant={panel === value ? "secondary" : "ghost-muted"}
      aria-pressed={panel === value}
      onClick={() => {
        if (value === "active" && panel === "active") {
          work.current?.closest("[data-lesson-studio-panel]")?.scrollTo({ top: 0 });
        }
        select(value);
      }}
    >
      {label}
    </Button>
  );
  const scroller = (contents: ReactNode) => (
    <div
      key={`${threadKey}:active`}
      data-lesson-studio-panel="active"
      ref={attachScroller}
      role="region"
      tabIndex={0}
      data-workspace-focus-default
      aria-label="Current step"
      className="messages-timeline-scroll scrollbar-gutter-both min-h-0 flex-1 overflow-x-hidden overflow-y-auto overscroll-y-contain outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
      style={{ scrollPaddingBottom: `calc(${inset}px + 1rem)` }}
    >
      <div
        className="chat-content-lane flex flex-col gap-6 px-1 pt-5 sm:pt-9"
        style={{ paddingBottom: `calc(${inset}px + 1.5rem)` }}
      >
        {contents}
      </div>
    </div>
  );
  const cardProps = { threadRef, markdownCwd, onImageExpand };
  const missingRecord =
    !state &&
    !findOpen &&
    !awaitingUser &&
    !citationKey &&
    entries.some((entry) => entry.kind === "learning");
  if (missingRecord && isPending && !busy && !error && selection !== "history") {
    return (
      <div className="chat-content-lane flex items-center justify-between gap-3 py-6 text-sm text-muted-foreground">
        <span role="status">Opening your session…</span>
        <Button variant="ghost-muted" size="sm" onClick={() => select("history")}>
          View history
        </Button>
      </div>
    );
  }
  return (
    <>
      {!findOpen && !awaitingUser && step ? (
        <div
          className="chat-composer-lane shrink-0 border-b border-border/60 py-2"
          data-lesson-studio-stage
          data-lesson-view={panel}
        >
          <div
            role="group"
            aria-label="Session view"
            className="chat-content-lane flex flex-wrap items-center gap-1 px-1"
          >
            {tab("active", "Current step")}
            {tab("history", "History")}
            {framed && (
              <Button
                size="icon-xs"
                variant="ghost-muted"
                aria-label="Jump to your work"
                title="Jump to your work"
                onClick={() => {
                  work.current?.scrollIntoView({ block: "start" });
                  work.current?.focus({ preventScroll: true });
                }}
              >
                <ArrowDownIcon aria-hidden />
              </Button>
            )}
            {framed && step.replyId && (
              <Button
                size="icon-xs"
                variant="ghost-muted"
                aria-label="Latest reply"
                title="Latest reply"
                onClick={() => reply.current?.scrollIntoView({ block: "start" })}
              >
                <MessageCircleReplyIcon aria-hidden />
              </Button>
            )}
            {canCover && (
              <Button
                size="xs"
                variant="ghost-muted"
                className="ms-auto"
                aria-label={explanationLabel}
                aria-expanded={framed}
                onClick={() => setExplanation({ key: explanationKey, shown: !framed })}
              >
                {framed ? <EyeOffIcon aria-hidden /> : <EyeIcon aria-hidden />}
                {explanationLabel}
              </Button>
            )}
          </div>
        </div>
      ) : null}
      {mountCard && current && (waiting || panel === "active") ? (
        <Activity key={stepKey} mode={panel === "active" ? "visible" : "hidden"}>
          {scroller(
            <>
              {state ? <StepHeading state={state} /> : null}
              {framed &&
                step?.content.map((entry) => (
                  <div
                    key={entry.id}
                    ref={entry.id === step.replyId ? reply : undefined}
                    className={cn("min-w-0 scroll-mt-6", READING_TYPE)}
                  >
                    <LessonStepContent entry={entry} {...content} />
                  </div>
                ))}
              <div
                key="work"
                ref={work}
                tabIndex={-1}
                data-current-step
                className="min-w-0 scroll-mt-5 outline-none"
              >
                {recording ? (
                  <p role="status">Recording your answer…</p>
                ) : current.tool === "pose_problem" ? (
                  <ProblemCard {...cardProps} problem={current.card} onNextProblem={next} />
                ) : current.tool === "ask_question" ? (
                  <QuestionCard {...cardProps} question={current.card} />
                ) : (
                  <SequenceStage
                    threadRef={threadRef}
                    markdownCwd={markdownCwd}
                    sequence={current.card}
                  />
                )}
              </div>
            </>,
          )}
        </Activity>
      ) : null}
      {panel === "active" && (
        <div className="max-h-[25dvh] shrink-0 overflow-y-auto">
          {busy && (
            <p role="status" className="chat-content-lane py-1 text-xs text-muted-foreground">
              Tutor is working…
            </p>
          )}
          {footer}
        </div>
      )}
      {panel === "history" ? (
        <CurrentStepContext
          value={
            current && waiting
              ? {
                  tool: current.tool,
                  recordId: current.card.id,
                  show: awaitingUser ? undefined : showStep,
                }
              : null
          }
        >
          {children}
        </CurrentStepContext>
      ) : null}
    </>
  );
}

/** Names the step on the path the card belongs to, after the step just made solid. */
function StepHeading(props: { readonly state: LearningThreadState }) {
  const { plan, questions, problems, currentNodeId } = props.state;
  if (plan === null) return null;
  const steps = mapSteps(plan, planNodeMastery(questions, problems, plan.since), currentNodeId);
  const here = steps.findIndex((step) => step.current);
  if (here < 0) return null;
  const before = steps[here - 1];
  return (
    <div className="flex flex-col items-start gap-4">
      {before && (before.state === "solid" || before.state === "growing") ? (
        <p className="flex items-center gap-2 rounded-xl bg-correct/10 px-3 py-2 font-medium text-correct text-sm">
          <Tick />
          Step {here} · {before.title}
          <span className="font-normal text-muted-foreground">
            {MAP_STEP_STATE_LABEL[before.state]}.
          </span>
        </p>
      ) : null}
      <Kicker className="text-logo">
        Step {here + 1} · {steps[here]!.title}
      </Kicker>
    </div>
  );
}
