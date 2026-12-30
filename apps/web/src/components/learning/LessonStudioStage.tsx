import type { EnvironmentProject } from "@aprende/client-runtime/state/shell";
import { scopedThreadKey } from "@aprende/client-runtime/environment";
import {
  isLearningSessionStartMessage,
  LEARNING_GUIDED_TRY as GUIDED_TRY,
  LEARNING_NEW_SITUATION as NEW_SITUATION,
  type LearningThreadState,
  type ProjectId,
  type ScopedThreadRef,
} from "@aprende/contracts";
import {
  ArrowDownIcon,
  EyeIcon,
  EyeOffIcon,
  HistoryIcon,
  MessageCircleReplyIcon,
  Volume2Icon,
  VolumeXIcon,
} from "lucide-react";
import { Link } from "@tanstack/react-router";
import { Activity, type ReactNode, useRef, useState } from "react";
import { useMediaQuery } from "~/hooks/useMediaQuery";
import { updateClientSettings, useClientSettings } from "~/hooks/useSettings";
import { useStableCallback } from "~/hooks/useStableCallback";
import { playCorrectSound } from "~/learningSounds";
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
  submissionCard,
  type SettledStep,
} from "./lessonStep";
import { useOpeningSessionStore } from "./openingSession";
import { OpeningTapsPanel } from "./OpeningTaps";
import { openingPracticeKind } from "./knowledge.logic";
import { ApplicationResult } from "./SessionWrapUp";
import { latestApplication } from "./lesson.logic";
import { ProblemCard, useConcludedProblemSounds } from "./ProblemCard";
import { QuestionCard } from "./QuestionCard";
import { READING_TYPE } from "./readingType";
import { SequenceStage } from "./SequenceStage";
import { useLearningThreadQuery } from "./useLearningThread";
import { useNotebook } from "./useNotebook";
import { landOnWaitingCard } from "./waitingCardFocus";

type Panel = "active" | "history";
const RETRY_OPENING = "Give me one short question I can try now.";
interface StageProps extends StepContentProps {
  readonly entries: ReadonlyArray<TimelineEntry>;
  readonly busy: boolean;
  readonly footer: ReactNode;
  readonly failed: boolean;
  readonly retryAfterSignIn?: boolean;
  readonly findOpen: boolean;
  readonly awaitingUser: boolean;
  readonly citationKey: string | null;
  readonly children: ReactNode;
  readonly attachPageScroll: ((node: HTMLElement) => () => void) | undefined;
  /** The goal the session belongs to, for its place on the path. */
  readonly project: EnvironmentProject | null;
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
  retryAfterSignIn = false,
  findOpen,
  awaitingUser,
  citationKey,
  project,
  wrapUp,
  ...content
}: StageProps) {
  const { threadRef, markdownCwd, onImageExpand } = content;
  const { data: state, isPending, error } = useLearningThreadQuery(threadRef);
  useConcludedProblemSounds(state?.problems);
  const opening = useOpeningSessionStore(
    (s) =>
      s.opening?.threadId === threadRef.threadId &&
      s.opening.environmentId === threadRef.environmentId,
  );
  const [selections, setSelections] = useState<Record<string, Selection>>({});
  const [explanation, setExplanation] = useState<{ key: string; shown: boolean } | null>(null);
  const narrow = useMediaQuery("max-sm");
  const soundsEnabled = useClientSettings((settings) => settings.learningSoundsEnabled);
  const toggleSounds = () => {
    const next = !soundsEnabled;
    void updateClientSettings({ learningSoundsEnabled: next });
    if (next) playCorrectSound(1, { force: true });
  };
  const [choiceActions, setChoiceActions] = useState<HTMLDivElement | null>(null);
  const [overflowing, setOverflowing] = useState(false);
  const register = useChatCanvas()?.registerTimeline;
  const attachScroller = useStableCallback((node: HTMLDivElement | null) => {
    if (!node) return;
    register?.(node);
    const detach = attachPageScroll?.(node);
    const unobserve = observeResize(node.children[0] ? [node, node.children[0]] : node, () => {
      setOverflowing(node.scrollHeight > node.clientHeight + 2);
    });
    return () => {
      unobserve();
      detach?.();
      register?.(null);
    };
  });
  const threadKey = scopedThreadKey(threadRef);
  const reply = useRef<HTMLDivElement>(null);
  const work = useRef<HTMLDivElement>(null);
  const lastUserIndex = entries.findLastIndex(
    (entry) => entry.kind === "message" && entry.message.role === "user",
  );
  const lastUser = entries[lastUserIndex];
  const messageKey = lastUser?.id ?? null;
  const message = lastUser?.kind === "message" ? lastUser.message.text : "";
  const [settled, setSettled] = useState<SettledStep | null>(null);
  const previous = settled?.thread === threadKey ? settled : null;
  const candidate = currentLessonCard(state, previous, messageKey, message);
  const proposedStep = lessonStep(entries, candidate, busy, state);
  // The live learning record can name the next exercise before its turn reaches the timeline.
  // Leave the answer on screen until the next exercise and its explanation can appear together.
  const submitted = submissionCard(state, message);
  const current =
    !proposedStep && candidate?.card.status === "open" && submitted ? submitted : candidate;
  const step = current === candidate ? proposedStep : lessonStep(entries, current, busy, state);
  const stepKey = current ? `${threadKey}:${current.tool}:${current.card.id}` : null;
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
      ? () => send(NEW_SITUATION)
      : undefined;
  const application =
    !failed &&
    current?.tool === "pose_problem" &&
    current.card.status === "concluded" &&
    submitted?.card.id === current.card.id
      ? latestApplication(state)
      : null;
  const completed = application !== null && state !== null && application.id === current?.card.id;
  const closing = step?.content.findLast(
    (entry) => entry.kind === "message" && entry.message.role === "assistant",
  );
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
  const hasContext = panel === "active" && !completed && !!step?.content.length;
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
  // The answer already showed its correction, and a prediction carries its own worked
  // frame. Keep the previous walkthrough with that answer, out of the way of the new task.
  const inReview =
    canCover &&
    !step.replyId &&
    submitted?.tool === "ask_question" &&
    current?.tool === "ask_question" &&
    current.card.purpose === "predict" &&
    step.content.every((entry) => entry.kind === "message" && entry.message.role === "assistant");
  const framed =
    hasContext &&
    !inReview &&
    (!canCover || (explanation?.key === explanationKey ? explanation.shown : !fromMemory));
  const explanationLabel = `${framed ? "Hide" : "Show"} ${repeat && fromMemory ? "feedback" : "explanation"}`;
  const tab = (value: Panel, label: string) => (
    <Button
      size="xs"
      variant={panel === value && panel === "history" ? "secondary" : "ghost-muted"}
      className={value === "active" ? "me-auto" : ""}
      aria-label={label}
      title={value === "active" ? "Back to the current step" : "Session history"}
      aria-pressed={panel === value}
      onClick={() => {
        if (value === "active" && panel === "active") {
          work.current?.closest("[data-lesson-studio-panel]")?.scrollTo({ top: 0 });
        }
        select(value);
      }}
    >
      {value === "active" && current ? (
        <LessonPhases current={current} />
      ) : (
        <>
          <HistoryIcon aria-hidden />
          <span className="max-sm:hidden">{label}</span>
        </>
      )}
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
      style={{ scrollPaddingBottom: "1rem" }}
    >
      <div className="chat-content-lane flex flex-col gap-4 px-1 pt-4 pb-6 sm:gap-5 sm:pt-6">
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
  const starting = opening || isLearningSessionStartMessage(message) || message === RETRY_OPENING;
  const requested = message === NEW_SITUATION || message === GUIDED_TRY;
  const retryOpening = failed && retryAfterSignIn && isLearningSessionStartMessage(message);
  // An opening or a requested exercise can end with words alone when a tool was declined.
  // Keep the tutor’s explanation, then offer one concrete action without spending another turn
  // unless the learner asks. Preserve interactive material and the full transcript in History.
  if (
    (starting || requested) &&
    lastUser &&
    !busy &&
    // This subscription keeps waiting for updates after the first record arrives.
    state &&
    (!failed || retryOpening) &&
    !error &&
    !current &&
    send &&
    !findOpen &&
    !awaitingUser &&
    !citationKey &&
    !wrapUp
  ) {
    const after = entries.slice(lastUserIndex + 1);
    const interactive = after.some(
      (entry) =>
        entry.kind === "html-render" ||
        entry.kind === "mcp-app" ||
        (entry.kind === "learning" &&
          (entry.tool === "ask_question" ||
            entry.tool === "run_sequence" ||
            entry.tool === "pose_problem")),
    );
    if (!interactive) {
      if (selection === "history") {
        return (
          <>
            <div className="chat-content-lane py-2">
              <Button size="sm" variant="ghost-muted" onClick={() => select("active")}>
                Back to lesson
              </Button>
            </div>
            {children}
          </>
        );
      }
      const replies = after.filter(
        (entry) => entry.kind === "message" && entry.message.role === "assistant",
      );
      const resume = (
        <PracticeNext
          key={messageKey}
          send={send}
          label={retryOpening ? "Retry lesson" : starting ? "Try a question" : "Try using it"}
          request={retryOpening ? message : starting ? RETRY_OPENING : NEW_SITUATION}
        />
      );
      return (
        <>
          <div
            data-lesson-view="active"
            className="chat-content-lane flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto px-5 pt-10"
          >
            <div className="flex items-center justify-between gap-3">
              <Kicker>{retryOpening ? "Tutor connected" : "Keep learning"}</Kicker>
              <Button size="sm" variant="ghost-muted" onClick={() => select("history")}>
                History
              </Button>
            </div>
            {replies.map((entry, index) => {
              if (entry.kind !== "message") return null;
              const previousReply = replies[index - 1];
              if (
                previousReply?.kind === "message" &&
                previousReply.message.text.trim() === entry.message.text.trim()
              )
                return null;
              return (
                <div key={entry.id} className={READING_TYPE}>
                  <LessonStepContent entry={entry} {...content} />
                </div>
              );
            })}
            {retryOpening ? (
              <p>
                Your lesson paused at sign-in. Retry to send your original goal and any sources you
                added.
              </p>
            ) : replies.length === 0 ? (
              <p>Your exercise didn’t load. Try a short question to get started.</p>
            ) : null}
            {!narrow && resume}
            {footer}
          </div>
          {narrow && <div className="chat-composer-lane shrink-0 py-2">{resume}</div>}
        </>
      );
    }
  }
  if (
    starting &&
    !step &&
    !failed &&
    !error &&
    !findOpen &&
    !awaitingUser &&
    !citationKey &&
    !entries.some(
      (entry) =>
        entry.kind === "learning" || entry.kind === "html-render" || entry.kind === "mcp-app",
    ) &&
    (busy || (opening && entries.length === 0 && isPending)) &&
    !wrapUp
  ) {
    const practice = openingPracticeKind(message);
    // The learner can read the example while the tutor finishes its question.
    const example =
      practice === "repair"
        ? entries
            .slice(lastUserIndex + 1)
            .find(
              (entry) =>
                entry.kind === "message" &&
                entry.message.role === "assistant" &&
                entry.message.text.trim() &&
                !entry.message.streaming,
            )
        : undefined;
    if (example?.kind === "message")
      return scroller(
        <>
          <Kicker>Worked example</Kicker>
          <div className={READING_TYPE}>
            <LessonStepContent entry={example} {...content} />
          </div>
          <p role="status" className="text-sm text-muted-foreground">
            Preparing your question…
          </p>
        </>,
      );
    return (
      <div className="min-h-0 flex-1 overflow-y-auto px-5 pt-10" data-lesson-view="active">
        <OpeningTapsPanel
          environmentId={threadRef.environmentId}
          threadId={threadRef.threadId}
          practice={practice}
        />
      </div>
    );
  }
  if (
    requested &&
    busy &&
    !step &&
    !failed &&
    !error &&
    !findOpen &&
    !awaitingUser &&
    !citationKey &&
    !wrapUp &&
    selection !== "history"
  ) {
    return (
      <div
        className="chat-content-lane flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto px-5 pt-10"
        data-lesson-view="active"
      >
        <div className="flex items-center justify-between gap-3">
          <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground">
            <span
              className="size-2 rounded-full bg-logo-spark motion-safe:animate-pulse"
              aria-hidden
            />
            {message === GUIDED_TRY ? "Preparing a worked example…" : "Preparing a new situation…"}
          </p>
          <Button size="sm" variant="ghost-muted" onClick={() => select("history")}>
            History
          </Button>
        </div>
        {state && latestApplication(state)?.conclusion?.verdict && (
          <p className="border-s-2 border-primary/50 ps-4 font-reading leading-relaxed wrap-anywhere">
            {latestApplication(state)?.conclusion?.verdict}
          </p>
        )}
        {footer}
      </div>
    );
  }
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
      <div
        data-lesson-view="active"
        className="scrollbar-gutter-both min-h-0 flex-1 overflow-y-auto px-4"
      >
        <div className="chat-content-lane px-1 pt-5 pb-6 sm:pt-9">{wrapUp}</div>
      </div>
    );
  }
  // Some tutor turns end with a short explanation alone. Keep a next step
  // available without starting another turn until the learner asks.
  const needsHelp =
    current?.tool === "ask_question" &&
    current.card.purpose === "measure" &&
    current.card.answer?.dontKnow;
  const practice =
    !waiting &&
    !completed &&
    !busy &&
    !failed &&
    send &&
    submitted &&
    current &&
    current.tool !== "pose_problem" &&
    submitted.card.id === current.card.id ? (
      <PracticeNext
        send={send}
        label={needsHelp ? "Try with help" : "Try using it"}
        request={needsHelp ? GUIDED_TRY : NEW_SITUATION}
      />
    ) : null;
  const context =
    (framed || inReview) &&
    step?.content.map((entry) => (
      <div
        key={entry.id}
        ref={entry.id === step.replyId ? reply : undefined}
        className={cn("min-w-0 scroll-mt-6", READING_TYPE)}
      >
        <LessonStepContent entry={entry} {...content} />
      </div>
    ));
  return (
    <>
      {!findOpen && !awaitingUser && step ? (
        <div
          className="chat-composer-lane @container/stage shrink-0 py-2"
          data-lesson-studio-stage
          data-lesson-view={panel}
        >
          <div
            role="group"
            aria-label="Session view"
            className="chat-content-lane flex flex-nowrap items-center gap-0.5 border-b border-border/60 px-1 pb-2 sm:gap-1"
          >
            {tab("active", "Current step")}
            {framed && waiting && overflowing && (
              <Button
                size="xs"
                variant="ghost-muted"
                aria-label="Jump to your work"
                title="Jump to your work"
                onClick={() => {
                  work.current?.scrollIntoView({ block: "start" });
                  work.current?.focus({ preventScroll: true });
                }}
              >
                <span className="hidden @xs/stage:inline">Your work</span>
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
            {canCover && !inReview && (overflowing || !framed || repeat) && (
              <Button
                size="xs"
                variant="ghost-muted"
                aria-label={explanationLabel}
                aria-expanded={framed}
                onClick={() => setExplanation({ key: explanationKey, shown: !framed })}
              >
                {framed ? <EyeOffIcon aria-hidden /> : <EyeIcon aria-hidden />}
                <span className={cn(framed && "max-md:hidden")}>{explanationLabel}</span>
              </Button>
            )}
            <Button
              size="icon-xs"
              variant="ghost-muted"
              aria-label={soundsEnabled ? "Mute sound effects" : "Enable sound effects"}
              title={soundsEnabled ? "Mute sound effects" : "Enable sound effects"}
              aria-pressed={soundsEnabled}
              onClick={toggleSounds}
            >
              {soundsEnabled ? <Volume2Icon aria-hidden /> : <VolumeXIcon aria-hidden />}
            </Button>
            {tab("history", "History")}
          </div>
        </div>
      ) : null}
      {mountCard && current && (waiting || panel === "active") ? (
        <Activity key={stepKey} mode={panel === "active" ? "visible" : "hidden"}>
          {scroller(
            <>
              {completed ? (
                <ApplicationResult
                  threadRef={threadRef}
                  state={state}
                  project={project}
                  problem={application}
                  finishing={busy}
                  cue={
                    !busy && closing?.kind === "message"
                      ? closing.message.text.trim() || null
                      : null
                  }
                  markdownCwd={markdownCwd}
                  onPractice={next}
                />
              ) : state ? (
                <StepHeading
                  threadRef={threadRef}
                  projectId={project?.id ?? null}
                  state={state}
                  veiled={waiting}
                />
              ) : null}
              {waiting && !repeat && submitted?.tool === "ask_question" && (
                <details
                  key={submitted.card.id}
                  className="group rounded-xl border border-border/70 bg-card/55 px-4 text-sm"
                >
                  <summary className="flex cursor-pointer items-center gap-2 py-2.5 font-medium text-muted-foreground hover:text-foreground">
                    {submitted.card.answer?.correct === true ? (
                      <span className="inline-flex items-center gap-1 rounded-full bg-correct-surface px-2 py-0.5 font-semibold font-ui text-correct text-xs animate-verdict-pop">
                        <Tick className="size-3" draw />
                        Right
                      </span>
                    ) : null}
                    <span>Review your answer</span>
                  </summary>
                  <QuestionCard {...cardProps} question={submitted.card} reviewOnly />
                  {inReview && <div className="flex flex-col gap-3 pb-4 text-base">{context}</div>}
                </details>
              )}
              {waiting && !inReview && context}
              {!completed && (
                <div
                  key={stepKey ?? "work"}
                  ref={attachWork}
                  tabIndex={-1}
                  data-current-step
                  aria-busy={!!recording}
                  inert={!!recording}
                  className="min-w-0 scroll-mt-5 outline-none animate-exercise-enter"
                >
                  {current.tool === "pose_problem" ? (
                    <ProblemCard {...cardProps} problem={current.card} onNextProblem={next} />
                  ) : current.tool === "ask_question" ? (
                    <QuestionCard
                      {...cardProps}
                      question={current.card}
                      choiceActions={narrow ? choiceActions : null}
                    />
                  ) : (
                    <SequenceStage
                      threadRef={threadRef}
                      markdownCwd={markdownCwd}
                      sequence={current.card}
                    />
                  )}
                </div>
              )}
              {!waiting && context}
              {!narrow && practice}
            </>,
          )}
          {narrow && practice && <div className="chat-composer-lane shrink-0 py-2">{practice}</div>}
          {narrow &&
            waiting &&
            current.tool === "ask_question" &&
            current.card.format === "choice" && (
              <div
                ref={setChoiceActions}
                data-question-bar
                role="group"
                aria-label="Answer controls"
                inert={!!recording}
                className="chat-composer-lane shrink-0"
              />
            )}
        </Activity>
      ) : null}
      {panel === "active" && (
        <div className="max-h-[25dvh] shrink-0 overflow-y-auto">
          {busy && !completed && (
            <div className="chat-content-lane flex items-center justify-between gap-2 px-3 py-1.5">
              <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground">
                <span
                  className="size-1.5 rounded-full bg-logo-spark motion-safe:animate-pulse"
                  aria-hidden
                />
                {recording
                  ? "Recording your answer…"
                  : current?.card.status === "submitted"
                    ? "Checking your work…"
                    : waiting
                      ? "Thinking it through…"
                      : "Preparing your next step…"}
              </p>
              {current?.card.status === "submitted" && (
                <Button size="sm" variant="press-outline" render={<Link to="/" />}>
                  Check later
                </Button>
              )}
            </div>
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

/** A stopped turn or a short explanation can end without a next card. */
function PracticeNext({
  send,
  label,
  request,
}: {
  readonly send: (message: string) => Promise<void>;
  readonly label: string;
  readonly request: string;
}) {
  const [status, setStatus] = useState<"ready" | "starting" | "failed">("ready");
  return (
    <div className="flex flex-wrap items-center gap-3">
      <Button
        size="lg"
        variant="press"
        disabled={status === "starting"}
        onClick={async () => {
          setStatus("starting");
          try {
            await send(request);
          } catch {
            setStatus("failed");
          }
        }}
      >
        {status === "starting" ? "Starting…" : label}
      </Button>
      {status === "failed" && (
        <p role="alert" className="text-sm text-destructive">
          Couldn’t start the exercise. Try again.
        </p>
      )}
    </div>
  );
}

/** The current activity, never a claim of mastery or a fixed step count. */
function LessonPhases({ current }: { readonly current: CurrentCard }) {
  const phase =
    current.tool === "pose_problem" &&
    current.card.mode === "compose" &&
    !current.card.faded &&
    !current.card.match
      ? "Apply"
      : current.card.status === "open" &&
          guessesFirst(current) &&
          (current.tool !== "ask_question" || current.card.purpose !== "predict")
        ? "Try"
        : "Understand";
  return (
    <span className="flex items-center gap-1.5 text-xs sm:gap-2.5 sm:text-sm">
      {["Try", "Understand", "Apply"].map((label) => (
        <span
          key={label}
          aria-current={phase === label ? "step" : undefined}
          className={cn(
            "inline-flex items-center gap-1.5 sm:gap-2.5 [&:not(:first-child)]:before:h-px [&:not(:first-child)]:before:w-2 [&:not(:first-child)]:before:bg-border sm:[&:not(:first-child)]:before:w-5",
            phase === label ? "font-bold text-foreground" : "text-muted-foreground",
          )}
        >
          {label}
        </span>
      ))}
    </span>
  );
}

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
  if (here.kind !== "step" || steps.length < 2) return null;
  const before = steps[here.index - 1];
  const place = `Step ${here.index + 1}`;
  const title = here.step.title;
  return (
    <div className="flex flex-col items-start gap-4">
      {!props.veiled && before && (before.state === "solid" || before.state === "growing") ? (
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
