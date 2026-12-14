import { scopedThreadKey } from "@aprende/client-runtime/environment";
import type { LearningThreadState, ProjectId, ScopedThreadRef } from "@aprende/contracts";
import { ArrowDownIcon, EyeIcon, EyeOffIcon, MessageCircleReplyIcon } from "lucide-react";
import { Activity, type ReactNode, useRef, useState } from "react";
import { useStableCallback } from "~/hooks/useStableCallback";
import { observeResize } from "~/lib/observeResize";
import { cn } from "~/lib/utils";
import type { TimelineEntry } from "../../session-logic";
import { useChatCanvas } from "../chat/ChatCanvasContext";
import { closeThreadFind } from "../chat/threadFindStore";
import { Button } from "../ui/button";
import { Kicker, Tick } from "./Folio";
import { CurrentStepContext } from "./LearningTimelineRow";
import { MAP_STEP_STATE_LABEL, sessionPath } from "./lessonMap.logic";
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
import { useNotebook } from "./useNotebook";
import { landOnWaitingCard } from "./waitingCardFocus";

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
  /** The goal the session belongs to, for its place on the path. */
  readonly projectId: ProjectId | null;
  /** The wrap-up the learner asked for; while set it is all the stage shows. */
  readonly wrapUp: ReactNode;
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
  projectId,
  wrapUp,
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
  // Decided once per opening, when the record first arrives: was a card already waiting?
  const [opened, setOpened] = useState<{ thread: string; onCard: boolean } | null>(null);
  if (state && opened?.thread !== threadKey) setOpened({ thread: threadKey, onCard: waiting });
  const landsOnCard = opened?.thread === threadKey && opened.onCard;
  const attachWork = useStableCallback((node: HTMLDivElement | null) => {
    work.current = node;
    if (!node || !landsOnCard) return;
    return observeResize(node, () => landOnWaitingCard(threadRef.threadId, node));
  });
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
  // A card waiting for an answer is where the session is, whatever else the turn recorded.
  const defaultPanel =
    step && !newCitation && (waiting || (!step.needsHistory && !failed)) ? "active" : "history";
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
  if (wrapUp !== null && wrapUp !== undefined && !findOpen && !awaitingUser) {
    return (
      <div className="scrollbar-gutter-both min-h-0 flex-1 overflow-y-auto">
        <div
          className="chat-content-lane px-1 pt-5 sm:pt-9"
          style={{ paddingBottom: `calc(${inset}px + 1.5rem)` }}
        >
          {wrapUp}
        </div>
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
              {state ? (
                <StepHeading
                  threadRef={threadRef}
                  projectId={projectId}
                  state={state}
                  veiled={waiting && guessesFirst(current)}
                />
              ) : null}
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
                ref={attachWork}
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

type CurrentCard = NonNullable<ReturnType<typeof currentLessonCard>>;

/** A card that asks for a guess before the idea is taught: naming the idea above it gives it away. */
const guessesFirst = (card: CurrentCard) =>
  card.tool === "run_sequence" ||
  (card.tool === "ask_question" &&
    (card.card.purpose === "predict" || card.card.purpose === "measure"));

/** Names the card's place on the path, after the step just before it when that one held. */
function StepHeading(props: {
  readonly threadRef: ScopedThreadRef;
  readonly projectId: ProjectId | null;
  readonly state: LearningThreadState;
  /** Leaves the idea's title out until the learner has answered. */
  readonly veiled: boolean;
}) {
  const notebook = useNotebook(props.threadRef.environmentId, props.projectId);
  const path = sessionPath(props.state, notebook);
  const { here } = path;
  if (here === null) return null;
  const steps = path.topics.find((topic) => topic.current)?.steps ?? path.steps;
  const before = here.kind === "step" ? steps[here.index - 1] : undefined;
  const place = here.kind === "step" ? `Step ${here.index + 1}` : `Topic ${path.place?.place ?? 1}`;
  const title = here.kind === "step" ? here.step.title : here.topic.title;
  return (
    <div className="flex flex-col items-start gap-4">
      {here.kind === "step" &&
      before &&
      (before.state === "solid" || before.state === "growing") ? (
        <p className="flex items-center gap-2 rounded-xl bg-correct/10 px-3 py-2 font-medium text-correct text-sm">
          <Tick />
          Step {here.index} · {before.title}
          <span className="font-normal text-muted-foreground">
            {MAP_STEP_STATE_LABEL[before.state]}.
          </span>
        </p>
      ) : null}
      <Kicker className="text-info">{props.veiled ? place : `${place} · ${title}`}</Kicker>
    </div>
  );
}
