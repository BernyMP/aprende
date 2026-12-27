import type { EnvironmentProject } from "@aprende/client-runtime/state/shell";
import type { OrchestrationV2RunStatus, RunId, ScopedThreadRef } from "@aprende/contracts";
import { type ComponentProps, type ReactNode, useLayoutEffect } from "react";
import { useIncrementalTimelineEntries } from "../../hooks/useIncrementalTimelineEntries";
import type { TimelineEntriesInput, TimelineEntry } from "../../session-logic";
import { useTimelineVisibleTurnItems } from "../../state/entities";
import {
  peekRememberedThreadTimeline,
  rememberReadyThreadTimeline,
  resolveThreadSwitchTimeline,
  timelineHasEphemeralPreviewUrls,
} from "../ChatView.logic";
import { LessonStudioStage } from "../learning/LessonStudioStage";
import { MessagesTimeline } from "./MessagesTimeline";
import { ThreadActivityAnnouncer } from "./ThreadActivityAnnouncer";
import { answerCardsLastInTurn, deriveUnsettledRunId } from "./MessagesTimeline.logic";

/**
 * The timeline with the streamed text. ChatView reads the thread through its quiet
 * atoms, which hold through text deltas; this reads the live turn items, so a
 * reasoning delta re-renders the timeline without re-rendering ChatView. Streamed
 * assistant text reaches only its own row, through useAssistantMessageText.
 */
export function ThreadTimeline({
  threadDetailRef,
  lessonThreadRef,
  lessonProject,
  retryAfterSignIn = false,
  wrapUp,
  attachPageScroll,
  scrollToEndButton,
  entriesInput,
  draftEntries,
  activeThreadKey,
  syncing,
  detailLoading,
  awaitingRequestId,
  announcedRun,
  detailBehindShell,
  announceTurnStatus,
  ...timelineProps
}: Omit<ComponentProps<typeof MessagesTimeline>, "timelineEntries"> & {
  /** Which request is waiting, so a second one of the same kind is announced too. */
  awaitingRequestId?: string | null;
  /** The run the screen reader announcer follows; see announcedRun. */
  announcedRun?: { readonly runId: RunId; readonly status: OrchestrationV2RunStatus } | null;
  /** See isDetailBehindShell. */
  detailBehindShell?: boolean;
  /** Off where another region already speaks the thread's status, like a subagent's bar. */
  announceTurnStatus?: boolean;
  /** Null until the thread's detail may load; see resolveThreadDetailRef. */
  threadDetailRef: ScopedThreadRef | null;
  lessonThreadRef: ScopedThreadRef | null;
  /** The goal a lesson belongs to; null for a one-off question. */
  lessonProject: EnvironmentProject | null;
  retryAfterSignIn?: boolean;
  /** The wrap-up the learner asked for, shown in place of the session until they go on. */
  wrapUp: ReactNode;
  attachPageScroll?: (node: HTMLElement) => () => void;
  scrollToEndButton?: ReactNode;
  entriesInput: Omit<TimelineEntriesInput, "visibleTurnItems">;
  /** A local draft's optimistic rows; null for a server thread. */
  draftEntries: ReadonlyArray<TimelineEntry> | null;
  activeThreadKey: string | null;
  syncing: boolean;
  detailLoading: boolean;
}) {
  const visibleTurnItems = useTimelineVisibleTurnItems(threadDetailRef);
  const serverEntries = useIncrementalTimelineEntries(activeThreadKey, {
    ...entriesInput,
    visibleTurnItems,
  });
  const entries = draftEntries ?? serverEntries;
  const displayedEntries = resolveThreadSwitchTimeline({
    loading: entries.length === 0 && syncing,
    activeThreadKey,
    nextEntries: entries,
    rememberedForActive: peekRememberedThreadTimeline<typeof entries>(activeThreadKey),
  });
  // oxlint-disable-next-line aprende/no-unreasoned-state-sync -- stores the committed ready timeline in the module-level cache used during thread switches
  useLayoutEffect(() => {
    if (detailLoading || entries.length === 0 || timelineHasEphemeralPreviewUrls(entries)) {
      return;
    }
    rememberReadyThreadTimeline({ threadKey: activeThreadKey, entries });
  }, [activeThreadKey, detailLoading, entries]);
  const unsettledRunId = deriveUnsettledRunId(
    timelineProps.latestRun ?? null,
    timelineProps.runningRunId ?? null,
  );
  const orderedEntries = answerCardsLastInTurn(displayedEntries, unsettledRunId);
  const history = (
    <>
      <MessagesTimeline {...timelineProps} timelineEntries={orderedEntries} />
      {scrollToEndButton}
    </>
  );

  return (
    <>
      <ThreadActivityAnnouncer
        threadKey={
          announceTurnStatus === false
            ? null
            : (timelineProps.displayThreadKey ?? timelineProps.routeThreadKey)
        }
        status={timelineProps.awaitingUser ?? (timelineProps.isWorking ? "working" : "idle")}
        requestId={awaitingRequestId ?? null}
        runId={announcedRun?.runId ?? null}
        runStatus={announcedRun?.status ?? null}
        detailBehind={detailBehindShell ?? false}
      />
      {lessonThreadRef ? (
        <LessonStudioStage
          threadRef={lessonThreadRef}
          project={lessonProject}
          wrapUp={wrapUp}
          attachPageScroll={attachPageScroll}
          entries={orderedEntries}
          busy={unsettledRunId !== null || timelineProps.isWorking || detailLoading}
          footer={timelineProps.footer}
          failed={timelineProps.latestRun?.status === "failed"}
          retryAfterSignIn={retryAfterSignIn}
          findOpen={timelineProps.findOpen === true}
          awaitingUser={
            timelineProps.awaitingUser != null || !!timelineProps.pendingApprovals?.length
          }
          citationKey={timelineProps.citationRequest?.key ?? null}
          markdownCwd={timelineProps.markdownCwd}
          onImageExpand={timelineProps.onImageExpand}
          onSendAppMessage={timelineProps.onSendAppMessage}
          onUseArtifactTemplate={timelineProps.onUseArtifactTemplate}
          skills={timelineProps.skills}
        >
          {history}
        </LessonStudioStage>
      ) : (
        history
      )}
    </>
  );
}
