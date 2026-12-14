import { planNodeMastery } from "@aprende/contracts";
import { scopedThreadKey } from "@aprende/client-runtime/environment";
import {
  ArrowDownIcon,
  BookOpenIcon,
  EyeIcon,
  EyeOffIcon,
  MapIcon,
  MessageCircleReplyIcon,
} from "lucide-react";
import { Activity, type ReactNode, useRef, useState } from "react";
import { useStableCallback } from "~/hooks/useStableCallback";
import type { TimelineEntry } from "../../session-logic";
import { useChatCanvas } from "../chat/ChatCanvasContext";
import { closeThreadFind } from "../chat/threadFindStore";
import { Button } from "../ui/button";
import { FieldGuideCard } from "./FieldGuideCard";
import { SHEET_CLASS } from "./Folio";
import { CurrentStepContext } from "./LearningTimelineRow";
import { LessonStepContent, type StepContentProps } from "./LessonStepContent";
import {
  currentLessonCard,
  isRepeatAttempt,
  isStepSubmission,
  lessonStep,
  type SettledStep,
} from "./lessonStep";
import { PlanMap, PlanStatus, PlanStrip } from "./PlanMap";
import { planProgress } from "./PlanMap.logic";
import { ProblemCard } from "./ProblemCard";
import { QuestionCard } from "./QuestionCard";
import { SequenceStage } from "./SequenceStage";
import { useLearningThreadQuery } from "./useLearningThread";

type Panel = "active" | "history" | "path" | "guide";
interface StageProps extends StepContentProps {
  readonly entries: ReadonlyArray<TimelineEntry>;
  readonly busy: boolean;
  readonly footer: ReactNode;
  readonly failed: boolean;
  readonly findOpen: boolean;
  readonly awaitingUser: boolean;
  readonly citationKey: string | null;
  readonly inset: number;
  readonly children: ReactNode;
  readonly attachPageScroll: ((node: HTMLElement) => () => void) | undefined;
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
  const { data: state, isPending, error, refresh } = useLearningThreadQuery(threadRef);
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
  const plan = state?.plan;
  const guide = state?.fieldGuide;
  const mastery = state && plan ? planNodeMastery(state.questions, state.problems) : null;
  const progress = plan && mastery ? planProgress(plan.nodes, mastery) : null;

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
      : (selection === "path" && !plan) || (selection === "guide" && !guide)
        ? defaultPanel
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
  const paired =
    hasContext &&
    (!canCover || (explanation?.key === explanationKey ? explanation.shown : !fromMemory));
  const explanationLabel = `${paired ? "Hide" : "Show"} ${repeat && fromMemory ? "feedback" : "explanation"}`;
  const tab = (value: Panel, label: string, contents?: ReactNode) => (
    <Button
      size="xs"
      variant={panel === value ? "secondary" : "ghost-muted"}
      aria-label={label}
      title={contents ? label : undefined}
      aria-pressed={panel === value}
      onClick={() => {
        if (value === "active" && panel === "active") {
          work.current?.closest("[data-lesson-studio-panel]")?.scrollTo({ top: 0 });
        }
        select(value);
      }}
    >
      {contents ?? label}
    </Button>
  );
  const scroller = (value: Exclude<Panel, "history">, contents: ReactNode) => (
    <div
      key={`${threadKey}:${value}`}
      data-lesson-studio-panel={value}
      ref={attachScroller}
      role="region"
      tabIndex={0}
      data-workspace-focus-default
      aria-label={value === "active" ? "Current step" : value === "path" ? "Path" : "Field guide"}
      className="messages-timeline-scroll scrollbar-gutter-both @container/study min-h-0 flex-1 overflow-x-hidden overflow-y-auto overscroll-y-contain outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
      style={{ scrollPaddingBottom: value === "active" ? "1rem" : inset }}
    >
      <div
        className={
          paired && value === "active"
            ? "chat-content-lane flex flex-col gap-6 px-1 pt-5 sm:pt-9 @min-[58rem]/study:grid @min-[58rem]/study:max-w-[78rem] @min-[58rem]/study:grid-cols-[minmax(0,1fr)_minmax(0,1.07fr)] @min-[58rem]/study:items-start @min-[58rem]/study:gap-10"
            : "chat-content-lane flex flex-col gap-6 px-1 pt-5 sm:pt-9"
        }
        style={{ paddingBottom: value === "active" ? "1.5rem" : `calc(${inset}px + 2rem)` }}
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
        <span role="status">Opening your lesson…</span>
        <Button variant="ghost-muted" size="sm" onClick={() => select("history")}>
          View history
        </Button>
      </div>
    );
  }
  return (
    <>
      {missingRecord && error && (
        <div
          role="alert"
          className="chat-content-lane flex items-center justify-between gap-3 py-2 text-sm text-muted-foreground"
        >
          <span>Couldn’t load the lesson. Your conversation is still here.</span>
          <Button variant="outline" size="sm" onClick={refresh}>
            Try again
          </Button>
        </div>
      )}
      {!findOpen && !awaitingUser && (step || plan || guide) ? (
        <div
          className="chat-composer-lane @container/rail shrink-0 border-b border-border/60 py-2"
          data-lesson-studio-stage
          data-lesson-view={panel}
        >
          <div
            role="group"
            aria-label="Lesson view"
            className={
              step?.content.length
                ? "mx-auto flex max-w-[78rem] flex-wrap items-center gap-1 px-1"
                : "chat-content-lane flex flex-wrap items-center gap-1 px-1"
            }
          >
            {step &&
              tab(
                "active",
                "Current step",
                <>
                  <span className="@max-[30rem]/rail:hidden">Current step</span>
                  <span className="@min-[30rem]/rail:hidden">Step</span>
                </>,
              )}
            {paired && (
              <div className="@min-[58rem]/rail:hidden">
                <Button
                  size="icon-xs"
                  variant="ghost-muted"
                  aria-label="Jump to your work"
                  onClick={() => {
                    work.current?.scrollIntoView({ block: "start" });
                    work.current?.focus({ preventScroll: true });
                  }}
                >
                  <ArrowDownIcon aria-hidden />
                </Button>
              </div>
            )}
            {tab("history", "History")}
            {paired && step?.replyId && (
              <Button
                size="xs"
                variant="ghost-muted"
                aria-label="Latest reply"
                title="Latest reply"
                onClick={() => reply.current?.scrollIntoView({ block: "start" })}
              >
                <MessageCircleReplyIcon aria-hidden />
                <span className="@max-[36rem]/rail:hidden">Latest reply</span>
              </Button>
            )}
            {progress &&
              tab(
                "path",
                `Path · ${progress.checked}/${progress.steps}`,
                <>
                  <MapIcon aria-hidden />
                  <span>
                    <span className="@max-[30rem]/rail:hidden">Path · </span>
                    {progress.checked}/{progress.steps}
                  </span>
                </>,
              )}
            {guide &&
              tab(
                "guide",
                "Field guide",
                <>
                  <BookOpenIcon aria-hidden />
                  <span className="@max-[30rem]/rail:hidden">Field guide</span>
                </>,
              )}
            {canCover && (
              <div className="ms-auto">
                <Button
                  size="xs"
                  variant="ghost-muted"
                  aria-label={explanationLabel}
                  aria-expanded={paired}
                  title={explanationLabel}
                  onClick={() => setExplanation({ key: explanationKey, shown: !paired })}
                >
                  {paired ? <EyeOffIcon aria-hidden /> : <EyeIcon aria-hidden />}
                  <span className="@max-[36rem]/rail:hidden">{explanationLabel}</span>
                  {fromMemory && (
                    <span className="@max-[21rem]/rail:hidden @min-[36rem]/rail:hidden">
                      {repeat ? "Feedback" : "Explanation"}
                    </span>
                  )}
                </Button>
              </div>
            )}
          </div>
        </div>
      ) : null}
      {mountCard && current && (waiting || panel === "active") ? (
        <Activity key={stepKey} mode={panel === "active" ? "visible" : "hidden"}>
          {scroller(
            "active",
            <>
              {paired && (
                <div
                  key="framing"
                  className="flex min-w-0 flex-col gap-5 @min-[58rem]/study:sticky @min-[58rem]/study:top-6"
                >
                  {step?.content.map((entry) => (
                    <div
                      key={entry.id}
                      ref={entry.id === step.replyId ? reply : undefined}
                      className="min-w-0 scroll-mt-6"
                    >
                      <LessonStepContent entry={entry} {...content} />
                    </div>
                  ))}
                </div>
              )}
              <div
                key="work"
                ref={work}
                tabIndex={-1}
                className="min-w-0 scroll-mt-5 outline-none @min-[58rem]/study:sticky @min-[58rem]/study:top-6"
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
      {panel === "path" && plan && mastery && state
        ? scroller(
            "path",
            <section
              className={`${SHEET_CLASS} flex flex-col gap-3 px-5 py-4 text-sm sm:px-6 sm:py-5`}
              aria-label="Your path"
            >
              <PlanStrip plan={plan} currentNodeId={state.currentNodeId} mastery={mastery} />
              <PlanStatus plan={plan} currentNodeId={state.currentNodeId} mastery={mastery} />
              <PlanMap plan={plan} currentNodeId={state.currentNodeId} mastery={mastery} />
            </section>,
          )
        : null}
      {panel === "guide" && guide
        ? scroller(
            "guide",
            <FieldGuideCard
              guide={guide}
              environmentId={threadRef.environmentId}
              threadRef={threadRef}
              markdownCwd={markdownCwd}
            />,
          )
        : null}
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
