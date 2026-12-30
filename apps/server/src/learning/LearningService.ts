import * as KeyedLock from "@aprende/shared/KeyedLock";
import * as NodeSqliteClient from "@aprende/shared/nodeSqliteClient";
import {
  CommandId,
  LEARNING_MAX_CANVAS_SCENE_BYTES,
  LEARNING_CHECK_MAX_OUTPUT_BYTES,
  LEARNING_CHECK_TIMEOUT_SECONDS,
  LearningAnswer,
  LearningAssessment,
  LEARNING_REVIEW_BATCH_SIZE,
  LearningError,
  LearningOutlineOp,
  LearningOutlineTopic,
  NEW_NOTEBOOK_TITLE,
  ThreadId,
  ProjectIconColor,
  LearningPlan,
  LearningProblemAttempt,
  LearningProblemCanvasView,
  ChatImageAttachment,
  LearningProblemConclusion,
  LearningProblemWorkspace,
  MessageId,
  byLeastRetained,
  isEmptyNotebookGoal,
  planNodeMastery,
  predictedPlanNodes,
  type LearningAnswerInput,
  type LearningMapChange,
  type LearningUndoMapChangeInput,
  type LearningAnswerResult,
  type LearningBuildSprintInput,
  type LearningGradeSprintCardInput,
  type LearningGradeSprintCardResult,
  type LearningSprint,
  type LearnerProfilePatch,
  type LearnerProfile,
  type LearningChain,
  type LearningDueReviews,
  type LearningCheckRun,
  type LearningEditOutlineInput,
  type LearningNotebook,
  type LearningOutline,
  type LearningOutlineProposal,
  type LearningResolveProposalInput,
  type LearningSetLessonTopicInput,
  type LearningSetOpeningContextInput,
  type LearningSetSessionModeInput,
  type LearningKnowledge,
  type LearningKnowledgeView,
  type LearningMissType,
  type LearningNotebookGoal,
  type LearningNotebookGoalPatch,
  type LearningProblemOutcome,
  type LearningProblemResult,
  type LearningPlanEdge,
  type LearningProposition,
  type LearningRevealHintInput,
  type LearningReview,
  type LearningRunCheckInput,
  type LearningSequenceResult,
  type LearningSetTutorPromptInput,
  type LearningSnoozeReviewInput,
  type LearningSequenceBeatResult,
  type LearningSubmitSequenceInput,
  type LearningEditPropositionInput,
  type LearningPropositionIdsInput,
  type LearningMergePropositionsInput,
  type LearningUnmergePropositionInput,
  type LearningStudyToday,
  type LearningSubmitSolutionInput,
  type LearningThreadState,
  type LearningTutorPrompt,
  ProjectId,
} from "@aprende/contracts";
import { summarizeCanvasScene } from "@aprende/shared/canvasScene";
import * as HostProcess from "@aprende/shared/HostProcess";
import {
  clampHtmlRenderHeight,
  HTML_RENDER_MAX_TITLE_LENGTH,
  injectHtmlRenderBootstrap,
} from "@aprende/shared/htmlRender";
import * as Context from "effect/Context";
import * as SecureRandom from "effect/crypto/SecureRandom";
import * as DateTime from "effect/DateTime";
import * as Cause from "effect/Cause";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as PubSub from "effect/PubSub";
import * as Schema from "effect/Schema";
import * as Semaphore from "effect/Semaphore";
import * as Stream from "effect/Stream";
import * as SqlClient from "effect/sql/SqlClient";
import type { SqlError } from "effect/sql/SqlError";

import { resolveAttachmentRelativePath } from "../attachmentPaths.ts";
import { createAttachmentId } from "../attachmentStore.ts";
import { ServerConfig } from "../config.ts";
import * as AttachmentClaims from "../orchestration-v2/AttachmentClaims.ts";
import * as ThreadManagementService from "../orchestration-v2/ThreadManagementService.ts";
import * as ProcessRunner from "../processRunner.ts";
import * as ManagedProjectFolders from "../project/ManagedProjectFolders.ts";
import * as ProjectService from "../project/ProjectService.ts";
import * as DocumentText from "../provider/DocumentText.ts";
import { forgetRemovedThreadWorktree } from "../workspace/threadWorktree.ts";
import {
  applyImplicitReview,
  compressDueFrontier,
  fragilePremisesByProposition,
  implicitCreditTargets,
} from "./fire.ts";
import { inNotebookScope, type NotebookScope, rankGraph } from "./graphSearch.ts";
import {
  answerProblem,
  applyOutlineOps,
  assessedStrand,
  assessmentProblem,
  checkProgram,
  compileSequenceBeats,
  conclusionProblem,
  draftMapTopics,
  formatAnswerMessage,
  formatSequenceMessage,
  sequencePaceLine,
  formatSolutionMessage,
  gradeAnswer,
  gradeCritique,
  gradeMatch,
  lessonPlanChecked,
  missingProgramMessage,
  planApproachProblem,
  planProblem,
  placePlanSteps,
  planTopic,
  topicAhead,
  practiceFolderName,
  predictFirstProblem,
  problemAsMeant,
  problemDraftProblem,
  questionDraftProblem,
  MODE_NAME,
  sequenceDraftProblem,
  sequenceSubmissionProblem,
  sessionToolProblem,
  shuffleMatch,
  shuffleOptions,
  solutionProblem,
  workspaceUsesPython,
  type MapTopicDraft,
  type PlanNodeDraft,
  type ProblemDraft,
  type QuestionDraft,
  type SequenceDraft,
  type StrandDraft,
  type WorkspaceDraft,
} from "./learningLogic.ts";
import { applyProfilePatch, readLearnerProfile, writeLearnerProfile } from "./learnerProfile.ts";
import {
  applyGoalPatch,
  calendarDay,
  examWindowOpen,
  goalOfRow,
  savedExamNote,
} from "./notebookGoals.ts";
import * as PracticeRuntimes from "./PracticeRuntimes.ts";
import {
  canonicalChains,
  decodeMergeSnapshot,
  encodeMergeSnapshot,
  makeLifecycle,
  mergedBefore,
  mergeReviews,
  type Lifecycle,
  type ReviewEntry,
  unmergeReviews,
} from "./propositionLifecycle.ts";
import {
  desiredRetention,
  migrateLeitner,
  NEW_REVIEW,
  nextReview,
  reviewFreshness,
  reviewView,
  type ReviewRow,
} from "./reviewSchedule.ts";
import {
  mapUndoneNote,
  openingBriefing,
  recordedMisconceptions,
  sessionBriefing,
} from "./sessionBriefing.ts";
import { type OpeningContext, withOpeningContext } from "./openingContext.ts";
import { assignDueToNotebooks, secondsPerIdea, studiedWeek } from "./studyToday.ts";
import {
  CritiqueJson,
  decodeAssessment,
  decodeConclusion,
  decodeStrings,
  decodeTargets,
  FadedJson,
  fieldGuideView,
  type FieldGuideRow,
  IntsJson,
  LabJson,
  makeThreadRecord,
  MatchJson,
  type ProblemRow,
  problemView,
  type QuestionRow,
  questionView,
  SequenceBeatsJson,
  SequenceResultsJson,
  type SequenceRow,
  sequenceView,
  StringsJson,
  storedProblem,
  storedQuestion,
  TargetsJson,
} from "./threadRecord.ts";
import { DEFAULT_TUTOR_PROMPT, readTutorPrompt, writeTutorPrompt } from "./tutorPrompt.ts";

export interface GraphRecordInput {
  readonly propositions: ReadonlyArray<{
    readonly key: string;
    readonly name: string;
    readonly statement: string;
    readonly sameAs?: string | undefined;
  }>;
  readonly chains: ReadonlyArray<{
    readonly premises: ReadonlyArray<string>;
    readonly conclusion: string;
  }>;
}

export interface ConcludeProblemInput {
  readonly problemId: string;
  readonly outcome: LearningProblemOutcome;
  readonly verdict: string;
  readonly missType?: LearningMissType | undefined;
  readonly retest: boolean;
  /** Proposition targets of a partial or missed problem that broke down. */
  readonly failedTargets?: ReadonlyArray<string> | undefined;
}

/** What `get_outline` tells the tutor about the notebook its session is in. */
export interface TutorOutline {
  /** false for a session outside any notebook, which has no outline. */
  readonly inNotebook: boolean;
  readonly notebook: string | null;
  /** `lessons` counts each topic's lessons; a todo topic with lessons is in progress. */
  readonly topics: ReadonlyArray<LearningOutlineTopic & { readonly lessons: number }>;
  readonly lessonTopicId: string | null;
  readonly pendingProposal: boolean;
  /** The notebook's goal and exam date, when any is saved. */
  readonly goal?: LearningNotebookGoal;
  /** What earlier sessions recorded, on the session's first outline read only. */
  readonly briefing?: string;
}

const MONOGRAM_COLORS = ProjectIconColor.literals.filter((color) => color !== "gray");

/** Up to two initials in a color picked from the name, like the scaffolded icon. */
function notebookMonogram(name: string) {
  const words = name.split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  const text = words
    .slice(0, 2)
    .map((word) => Array.from(word)[0] ?? "")
    .join("")
    .toUpperCase();
  let hash = 0;
  for (const char of name) hash = (hash * 31 + (char.codePointAt(0) ?? 0)) >>> 0;
  return text.length === 0
    ? undefined
    : {
        kind: "monogram" as const,
        text,
        color: MONOGRAM_COLORS[hash % MONOGRAM_COLORS.length] ?? "green",
      };
}

export interface MapDraft {
  readonly title?: string | undefined;
  readonly goal?: string | undefined;
  /** YYYY-MM-DD; null clears it. */
  readonly date?: string | null | undefined;
  /** Left out, the map stays as it is and only the title, goal or date change. */
  readonly topics?: ReadonlyArray<MapTopicDraft> | undefined;
  readonly reason: string;
}

export class LearningService extends Context.Service<
  LearningService,
  {
    readonly askQuestion: (
      threadId: ThreadId,
      draft: QuestionDraft,
    ) => Effect.Effect<
      { readonly questionId: string; readonly replaced: boolean; readonly preloaded: boolean },
      LearningError
    >;
    readonly poseProblem: (
      threadId: ThreadId,
      draft: ProblemDraft,
    ) => Effect.Effect<
      {
        readonly problemId: string;
        readonly note?: string | undefined;
        readonly replaced: boolean;
        readonly preloaded: boolean;
      },
      LearningError
    >;
    /** `note` tells the tutor when the conclusion finished the lesson's topic. */
    readonly concludeProblem: (
      threadId: ThreadId,
      input: ConcludeProblemInput,
    ) => Effect.Effect<{ readonly note?: string | undefined }, LearningError>;
    readonly poseSequence: (
      threadId: ThreadId,
      draft: SequenceDraft,
    ) => Effect.Effect<
      { readonly sequenceId: string; readonly replaced: boolean; readonly preloaded: boolean },
      LearningError
    >;
    readonly submitSequence: (
      input: LearningSubmitSequenceInput,
    ) => Effect.Effect<LearningSequenceResult, LearningError>;
    readonly finishMeasuring: (
      threadId: ThreadId,
      input: {
        readonly goal: string;
        readonly strands: ReadonlyArray<StrandDraft>;
        readonly summary?: string | undefined;
      },
    ) => Effect.Effect<void, LearningError>;
    readonly setPlan: (
      threadId: ThreadId,
      input: {
        readonly nodes: ReadonlyArray<PlanNodeDraft>;
        readonly edges: ReadonlyArray<LearningPlanEdge>;
        /** The map topic the plan teaches; naming another moves the session there. */
        readonly topicId?: string | undefined;
      },
    ) => Effect.Effect<
      { readonly version: number; readonly topic?: LearningOutlineTopic | undefined },
      LearningError
    >;
    /** Searches the calling session's notebook unless `allNotebooks`. */
    readonly searchGraph: (
      threadId: ThreadId,
      input: {
        readonly query?: string | undefined;
        readonly limit?: number | undefined;
        readonly allNotebooks?: boolean | undefined;
      },
    ) => Effect.Effect<LearningKnowledge, LearningError>;
    readonly recordGraph: (
      threadId: ThreadId,
      input: GraphRecordInput,
    ) => Effect.Effect<
      { readonly propositions: ReadonlyArray<{ readonly key: string; readonly id: string }> },
      LearningError
    >;
    readonly getThreadState: (
      threadId: ThreadId,
    ) => Effect.Effect<LearningThreadState, LearningError>;
    readonly subscribeThread: (
      threadId: ThreadId,
    ) => Stream.Stream<LearningThreadState, LearningError>;
    readonly answer: (
      input: LearningAnswerInput,
    ) => Effect.Effect<LearningAnswerResult, LearningError>;
    readonly revealHint: (
      input: LearningRevealHintInput,
    ) => Effect.Effect<LearningProblemResult, LearningError>;
    readonly submitSolution: (
      input: LearningSubmitSolutionInput,
    ) => Effect.Effect<LearningProblemResult, LearningError>;
    /** Runs a coding problem's check command in its practice folder, as the learner's own terminal would. */
    readonly runCheck: (
      input: LearningRunCheckInput,
    ) => Effect.Effect<LearningCheckRun, LearningError>;
    /** The absolute path of a problem's practice folder; fails when it has none or it is gone. */
    readonly practiceFolder: (input: LearningRunCheckInput) => Effect.Effect<string, LearningError>;
    readonly getTutorPrompt: () => Effect.Effect<LearningTutorPrompt, LearningError>;
    readonly setTutorPrompt: (
      input: LearningSetTutorPromptInput,
    ) => Effect.Effect<LearningTutorPrompt, LearningError>;
    readonly getKnowledge: () => Effect.Effect<LearningKnowledgeView, LearningError>;
    /** What is due in each notebook, the learner's pace and recent study days; writes nothing. */
    readonly studyToday: () => Effect.Effect<LearningStudyToday, LearningError>;
    /** Builds an instant 0ms FIRe-compressed review sprint directly from SQLite. */
    readonly buildSprint: (
      input: LearningBuildSprintInput,
    ) => Effect.Effect<LearningSprint, LearningError>;
    /** Grades one card in an instant review sprint, updating FSRS and FIRe premises immediately. */
    readonly gradeSprintCard: (
      input: LearningGradeSprintCardInput,
    ) => Effect.Effect<LearningGradeSprintCardResult, LearningError>;
    /** Propositions due for spaced review, the least retained first, scoped as `searchGraph` is. */
    readonly dueForReview: (
      threadId: ThreadId,
      input: {
        readonly limit?: number | undefined;
        readonly allNotebooks?: boolean | undefined;
      },
    ) => Effect.Effect<LearningDueReviews, LearningError>;
    readonly snoozeReview: (input: LearningSnoozeReviewInput) => Effect.Effect<void, LearningError>;
    /** The learner rewords an idea that is neither deleted nor merged into another. */
    readonly editProposition: (
      input: LearningEditPropositionInput,
    ) => Effect.Effect<void, LearningError>;
    /** Hides ideas everywhere, keeping their record and review to restore. */
    readonly deletePropositions: (
      input: LearningPropositionIdsInput,
    ) => Effect.Effect<void, LearningError>;
    readonly restorePropositions: (
      input: LearningPropositionIdsInput,
    ) => Effect.Effect<void, LearningError>;
    /**
     * Makes each of `mergeIds` stand for `keepId` everywhere and folds their reviews into its own,
     * never making it due later than the earliest of them.
     */
    readonly mergePropositions: (
      input: LearningMergePropositionsInput,
    ) => Effect.Effect<void, LearningError>;
    /** Splits a merged idea out again and puts its survivor's review back as it was. */
    readonly unmergeProposition: (
      input: LearningUnmergePropositionInput,
    ) => Effect.Effect<void, LearningError>;
    readonly getProfile: () => Effect.Effect<LearnerProfile, LearningError>;
    readonly updateProfile: (
      patch: LearnerProfilePatch,
    ) => Effect.Effect<LearnerProfile, LearningError>;
    /**
     * The tutor saves what the learner said about themselves. A goal kind said in a notebook
     * belongs to that notebook's goal; the profile only gains fields still unset, so the tutor
     * never overwrites or clears what the learner chose in Settings.
     */
    readonly saveTutorProfile: (
      threadId: ThreadId,
      patch: LearnerProfilePatch,
    ) => Effect.Effect<
      {
        readonly profile: LearnerProfile;
        /** Fields kept as the learner set them. */
        readonly kept: ReadonlyArray<keyof LearnerProfile>;
        readonly onNotebook: boolean;
      },
      LearningError
    >;
    readonly subscribeNotebook: (
      projectId: ProjectId,
    ) => Stream.Stream<LearningNotebook, LearningError>;
    /** The learner's own edits, which apply at once. */
    readonly editOutline: (
      input: LearningEditOutlineInput,
    ) => Effect.Effect<LearningOutline, LearningError>;
    readonly resolveProposal: (
      input: LearningResolveProposalInput,
    ) => Effect.Effect<void, LearningError>;
    /**
     * Chooses what the session is for, once and before its first turn: the same mode again does
     * nothing, and any other change is refused.
     */
    readonly setSessionMode: (
      input: LearningSetSessionModeInput,
    ) => Effect.Effect<void, LearningError>;
    /**
     * Keeps what the learner tapped while the session's first turn ran, to ride on the next
     * message the session sends the tutor for them. Latest call wins; both null clears it.
     */
    readonly setOpeningContext: (input: LearningSetOpeningContextInput) => Effect.Effect<void>;
    /** Refuses a learn tool the session's mode does not use; every learn tool asks first. */
    readonly allowTool: (threadId: ThreadId, tool: string) => Effect.Effect<void, LearningError>;
    readonly setLessonTopic: (
      input: LearningSetLessonTopicInput,
    ) => Effect.Effect<void, LearningError>;
    /**
     * With `deliverBriefing`, a session's first outline read carries its briefing when it is a
     * lesson on a notebook with an outline; no later read in that session ever does.
     */
    readonly tutorOutline: (
      threadId: ThreadId,
      options?: { readonly deliverBriefing?: boolean },
    ) => Effect.Effect<TutorOutline, LearningError>;
    /**
     * The tutor sets the map: the notebook's topics in order, and the title and goal when given.
     * It applies at once and stays undoable until anything else changes the outline. A session
     * on no topic, or on one the map drops, moves to the first topic still to do.
     */
    readonly setMap: (
      threadId: ThreadId,
      draft: MapDraft,
    ) => Effect.Effect<
      {
        readonly first: boolean;
        /** The topic this session teaches now, if any is left to do; absent when the map was kept. */
        readonly lessonTopic?: LearningOutlineTopic | null;
        /** The map as it stands, absent when the call saved only a title, goal or date. */
        readonly topics?: ReadonlyArray<LearningOutlineTopic>;
        /** The map sent was the map already there, so nothing changed. */
        readonly unchanged?: boolean;
        /** Where a date the tutor saved stands from today. */
        readonly dateNote?: string;
      },
      LearningError
    >;
    /**
     * The learner undoes the tutor's latest map change. The session that made it goes back to
     * its topic from before, and its tutor hears of the undo with its next message.
     */
    readonly undoMapChange: (
      input: LearningUndoMapChangeInput,
    ) => Effect.Effect<LearningOutline, LearningError>;
    /** What the tutor must hear with its next message, once; undefined when nothing waits. */
    readonly takeTurnNote: (threadId: ThreadId) => Effect.Effect<string | undefined, LearningError>;
    /**
     * What the tutor should know before its first turn: the goal, the map with each topic's
     * state, ideas due for a warm-up and what earlier sessions recorded. It is the session's
     * briefing, so a later get_outline does not repeat it.
     */
    readonly sessionOpening: (threadId: ThreadId) => Effect.Effect<string, LearningError>;
    /** The learner's goal for a notebook, set by them or by the tutor from a session in it. */
    readonly setNotebookGoal: (
      notebook: { readonly projectId: ProjectId } | { readonly threadId: ThreadId },
      patch: LearningNotebookGoalPatch,
    ) => Effect.Effect<
      {
        readonly goal: LearningNotebookGoal;
        /** The learner's day, YYYY-MM-DD. */ readonly today: string;
      },
      LearningError
    >;
  }
>()("aprende/learning/LearningService") {}

interface PropositionRow {
  readonly proposition_id: string;
  readonly name: string;
  readonly statement: string;
  readonly created_at: string;
}

interface SourceRow {
  readonly proposition_id: string;
  readonly thread_id: string;
  readonly project_id: string | null;
}

interface SessionRow {
  readonly thread_id: string;
  readonly project_id: string;
  readonly title: string;
  readonly created_at: string;
}

interface ReviewJoinRow {
  readonly proposition_id: string;
  readonly created_at: string;
  readonly box: number | null;
  readonly stability: number | null;
  readonly difficulty: number | null;
  readonly reps: number | null;
  readonly lapses: number | null;
  readonly last_reviewed_at: string | null;
  readonly last_lapse_at: string | null;
  readonly snoozed_until: string | null;
  readonly implicit_boosts: number | null;
  readonly last_implicit_at: string | null;
}

const reviewRow = (row: ReviewJoinRow): ReviewRow => ({
  box: row.box ?? 0,
  stability: row.stability,
  difficulty: row.difficulty,
  reps: row.reps ?? 0,
  lapses: row.lapses ?? 0,
  lastReviewedAt: row.last_reviewed_at,
  lastLapseAt: row.last_lapse_at,
  snoozedUntil: row.snoozed_until,
  implicitBoosts: row.implicit_boosts ?? 0,
  lastImplicitAt: row.last_implicit_at,
});

interface ChainRow {
  readonly chain_id: string;
  readonly premises_json: string;
  readonly conclusion_id: string;
  readonly thread_id: string;
  readonly created_at: string;
}

interface ProposalRow {
  readonly proposal_id: string;
  readonly project_id: string;
  readonly thread_id: string;
  readonly ops_json: string;
  readonly reason: string;
  readonly status: string;
  readonly created_at: string;
}

const StoredOutline = Schema.Struct({
  topics: Schema.Array(LearningOutlineTopic),
  updatedAt: Schema.String,
  /** The tutor's latest map change and the topics before it, while it can be undone. */
  mapChange: Schema.optional(
    Schema.Struct({
      previous: Schema.Array(LearningOutlineTopic),
      reason: Schema.String,
      threadId: Schema.NullOr(Schema.String),
      first: Schema.Boolean,
      changedAt: Schema.String,
      /** The topic the changing session was on before, to go back to on undo. */
      lessonTopicId: Schema.optional(Schema.NullOr(Schema.String)),
    }),
  ),
});
type StoredMapChange = NonNullable<typeof StoredOutline.Type.mapChange>;
const decodeOutline = Schema.decodeUnknownSync(Schema.fromJsonString(StoredOutline));
const encodeOutline = Schema.encodeSync(Schema.fromJsonString(StoredOutline));
const OpsJson = Schema.fromJsonString(Schema.Array(LearningOutlineOp));
const decodeOps = Schema.decodeUnknownSync(OpsJson);

const withNote = (message: string, note: string | undefined) =>
  note === undefined ? message : `${message}\n\n${note}`;

const sameMap = (a: ReadonlyArray<LearningOutlineTopic>, b: ReadonlyArray<LearningOutlineTopic>) =>
  a.length === b.length &&
  a.every(
    (topic, index) =>
      topic.id === b[index]!.id &&
      topic.title === b[index]!.title &&
      topic.summary === b[index]!.summary &&
      topic.status === b[index]!.status,
  );

/** The first topic left to do after `afterId`, wrapping round to the start of the map. */
const nextTodoTopic = (topics: ReadonlyArray<LearningOutlineTopic>, afterId: string | null) => {
  const after = afterId === null ? -1 : topics.findIndex((topic) => topic.id === afterId);
  return (
    topics.find((topic, index) => index > after && topic.status === "todo") ??
    topics.find((topic) => topic.status === "todo")
  );
};

const mapChangeView = (projectId: ProjectId, change: StoredMapChange): LearningMapChange => ({
  projectId,
  threadId: change.threadId === null ? null : ThreadId.make(change.threadId),
  reason: change.reason,
  first: change.first,
  changedAt: change.changedAt,
});

const proposalView = (row: ProposalRow): LearningOutlineProposal => ({
  id: row.proposal_id,
  projectId: row.project_id as ProjectId,
  threadId: row.thread_id as ThreadId,
  ops: decodeOps(row.ops_json),
  reason: row.reason,
  status: row.status as LearningOutlineProposal["status"],
  createdAt: row.created_at,
});

const encodeStrings = Schema.encodeSync(StringsJson);
const encodeInts = Schema.encodeSync(IntsJson);
const encodeAnswer = Schema.encodeSync(Schema.fromJsonString(LearningAnswer));
const encodePlan = Schema.encodeSync(Schema.fromJsonString(LearningPlan));
const encodeAssessment = Schema.encodeSync(Schema.fromJsonString(LearningAssessment));
const encodeTargets = Schema.encodeSync(TargetsJson);
const encodeAttempt = Schema.encodeSync(Schema.fromJsonString(LearningProblemAttempt));
const encodeConclusion = Schema.encodeSync(Schema.fromJsonString(LearningProblemConclusion));
const encodeWorkspace = Schema.encodeSync(Schema.fromJsonString(LearningProblemWorkspace));
const decodeJson = Schema.decodeUnknownOption(Schema.fromJsonString(Schema.Unknown));
const encodeCanvas = Schema.encodeSync(Schema.fromJsonString(LearningProblemCanvasView));
const isImageAttachment = Schema.is(ChatImageAttachment);
/** A fresh PNG upload, or undefined: any other id could be another session's attachment. */
const freshPng = (image: ChatImageAttachment | undefined) =>
  image !== undefined &&
  AttachmentClaims.attachmentIsPendingUpload(image) &&
  image.mimeType.toLowerCase() === "image/png"
    ? image
    : undefined;
const encodeMatch = Schema.encodeSync(MatchJson);
const encodeLab = Schema.encodeSync(LabJson);
const encodeFaded = Schema.encodeSync(FadedJson);
const encodeCritique = Schema.encodeSync(CritiqueJson);
const encodeSequenceBeats = Schema.encodeSync(SequenceBeatsJson);
const encodeSequenceResults = Schema.encodeSync(SequenceResultsJson);
const decodeSequenceResults = Schema.decodeUnknownOption(SequenceResultsJson);

const fail = (message: string, cause?: unknown) =>
  new LearningError(cause === undefined ? { message } : { message, cause });

/** Collects output up to a byte cap, remembering whether more arrived. */
const cappedOutput = (maxBytes: number) => {
  const chunks: Array<Uint8Array> = [];
  let bytes = 0;
  let truncated = false;
  return {
    push: (chunk: Uint8Array) => {
      const room = maxBytes - bytes;
      if (chunk.byteLength > room) truncated = true;
      if (room <= 0) return;
      const kept = chunk.byteLength > room ? chunk.subarray(0, room) : chunk;
      chunks.push(kept);
      bytes += kept.byteLength;
    },
    read: () => ({ output: Buffer.concat(chunks).toString("utf8"), truncated }),
  };
};

// stderr joins stdout in the shell, so the learner reads both in the order they were written.
const checkInvocation = (platform: NodeJS.Platform, command: string) =>
  platform === "win32"
    ? { command: "cmd.exe", args: ["/d", "/s", "/c", `(${command}) 2>&1`] }
    : { command: "/bin/sh", args: ["-c", `exec 2>&1\n${command}`] };

const propositionView = (
  row: PropositionRow,
  sources: ReadonlyArray<SourceRow>,
): LearningProposition => ({
  id: row.proposition_id,
  name: row.name,
  statement: row.statement,
  createdAt: row.created_at,
  sourceThreadIds: sources.map((source) => source.thread_id as ThreadId),
});

const chainView = (row: ChainRow): LearningChain => ({
  id: row.chain_id,
  premises: decodeStrings(row.premises_json),
  conclusion: row.conclusion_id,
  sourceThreadId: row.thread_id as ThreadId,
  createdAt: row.created_at,
});

export const layer = Layer.effect(
  LearningService,
  Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient;
    const random = yield* SecureRandom.SecureRandom;
    const threads = yield* ThreadManagementService.ThreadManagementService;
    const projects = yield* ProjectService.ProjectService;
    const managedFolders = yield* ManagedProjectFolders.ManagedProjectFolders;
    const processRunner = yield* ProcessRunner.ProcessRunner;
    const runtimes = yield* PracticeRuntimes.PracticeRuntimes;
    const serverConfig = yield* ServerConfig;
    const fileSystem = yield* FileSystem.FileSystem;
    const claimContext = yield* Effect.context<
      FileSystem.FileSystem | ServerConfig | DocumentText.DocumentText
    >();
    const path = yield* Path.Path;
    const changes = yield* PubSub.unbounded<ThreadId>();
    // null reaches every notebook: a review changed, and an idea can be in several.
    const notebookChanges = yield* PubSub.unbounded<ProjectId | null>();
    const outlineLock = yield* Semaphore.make(1);
    const threadWriteLock = yield* KeyedLock.make<ThreadId>();
    const promptLocation = { fileSystem, path, stateDir: serverConfig.stateDir };
    const {
      loadLifecycle,
      readPlan,
      readSessionMode,
      withCurrentTargets,
      recordedIdeas,
      readThreadRecord,
    } = yield* makeThreadRecord;

    const newId = (prefix: string) =>
      random.uuidV4().pipe(
        Effect.orDie,
        Effect.map((id) => `${prefix}-${id}`),
      );
    const nowIso = DateTime.now.pipe(Effect.map(DateTime.formatIso));
    const dbError = (message: string) => (cause: unknown) => fail(message, cause);
    const changed = (threadId: ThreadId) => PubSub.publish(changes, threadId);
    // Taps live seconds, from a session's first wait to its first answer, so memory is enough.
    const openingContexts = new Map<ThreadId, OpeningContext>();
    const profileLock = yield* Semaphore.make(1);
    let cachedProfile: LearnerProfile | null = null;
    const readProfileCached = Effect.fn("LearningService.readProfileCached")(function* () {
      if (cachedProfile !== null) return cachedProfile;
      const profile = yield* readLearnerProfile(promptLocation);
      cachedProfile = profile;
      return profile;
    });
    const goalLock = yield* Semaphore.make(1);
    // The server runs on the learner's machine, so its zone is the learner's day. A browser on
    // another machine in another zone counts days in its own zone, so near midnight its exam
    // countdown can differ by a day from the window the server holds reviews to.
    const zone = DateTime.zoneMakeLocal();

    const reviewColumns = sql.literal(
      "r.box, r.stability, r.difficulty, r.reps, r.lapses, r.last_reviewed_at, r.last_lapse_at, r.snoozed_until, r.implicit_boosts, r.last_implicit_at",
    );
    const saveReview = (propositionId: string, row: ReviewRow) => sql`
      INSERT INTO learning_reviews (
        proposition_id, box, stability, difficulty, reps, lapses,
        last_reviewed_at, last_lapse_at, snoozed_until, implicit_boosts, last_implicit_at
      )
      VALUES (
        ${propositionId}, ${row.box}, ${row.stability}, ${row.difficulty}, ${row.reps},
        ${row.lapses}, ${row.lastReviewedAt}, ${row.lastLapseAt}, ${row.snoozedUntil},
        ${row.implicitBoosts ?? 0}, ${row.lastImplicitAt ?? null}
      )
      ON CONFLICT (proposition_id) DO UPDATE SET
        box = excluded.box,
        stability = excluded.stability,
        difficulty = excluded.difficulty,
        reps = excluded.reps,
        lapses = excluded.lapses,
        last_reviewed_at = excluded.last_reviewed_at,
        last_lapse_at = excluded.last_lapse_at,
        snoozed_until = excluded.snoozed_until,
        implicit_boosts = excluded.implicit_boosts,
        last_implicit_at = excluded.last_implicit_at
    `;

    const readGoal = Effect.fn("LearningService.readGoal")(function* (projectId: string) {
      const rows = yield* sql<{
        goal_kind: string | null;
        goal_text: string | null;
        exam_date: string | null;
      }>`
        SELECT goal_kind, goal_text, exam_date FROM learning_notebook_goals
        WHERE project_id = ${projectId}
      `;
      return rows[0] === undefined ? ({} as LearningNotebookGoal) : goalOfRow(rows[0]);
    });

    /**
     * Propositions recorded in a live notebook whose exam window is open. A proposition in
     * several notebooks is held to the most any of them asks.
     */
    const examSoonPropositions = Effect.fn("LearningService.examSoonPropositions")(function* (
      nowMs: number,
    ) {
      const today = calendarDay(nowMs, zone);
      const exams = yield* sql<{ project_id: string; exam_date: string }>`
        SELECT project_id, exam_date FROM learning_notebook_goals WHERE exam_date IS NOT NULL
      `;
      const open: Array<string> = [];
      for (const exam of exams) {
        if (
          examWindowOpen(exam.exam_date, today) &&
          Option.isSome(yield* projects.getById(ProjectId.make(exam.project_id)))
        )
          open.push(exam.project_id);
      }
      if (open.length === 0) return new Set<string>();
      const rows = yield* sql<{ proposition_id: string }>`
        SELECT DISTINCT s.proposition_id FROM learning_proposition_sources s
        LEFT JOIN orchestration_v2_projection_threads t ON t.thread_id = s.thread_id
        WHERE COALESCE(t.project_id, s.project_id) IN ${sql.in(open)}
      `;
      return new Set(rows.map((row) => row.proposition_id));
    });

    // A row reviewed under Leitner gets its FSRS state the first time it is read, with the
    // cadence of that moment, so a later cadence change moves it like any other. A read that
    // must not write passes `saveMigrated: false` and works the state out the same way. With
    // null, every live idea; with ids, those ids as given, each counting the ideas merged into it.
    const reviewsOf = Effect.fn("LearningService.reviewsOf")(function* (
      propositionIds: ReadonlyArray<string> | null,
      lifecycle: Lifecycle,
      options?: { readonly saveMigrated?: boolean },
    ) {
      const rows =
        propositionIds === null
          ? yield* sql<ReviewJoinRow>`
              SELECT p.proposition_id, p.created_at, ${reviewColumns}
              FROM learning_propositions p
              LEFT JOIN learning_reviews r ON r.proposition_id = p.proposition_id
              WHERE p.merged_into IS NULL AND p.deleted_at IS NULL
            `
          : propositionIds.length === 0
            ? []
            : yield* sql<ReviewJoinRow>`
              SELECT p.proposition_id, p.created_at, ${reviewColumns}
              FROM learning_propositions p
              LEFT JOIN learning_reviews r ON r.proposition_id = p.proposition_id
              WHERE p.proposition_id IN ${sql.in(propositionIds)}
            `;
      const cadence = (yield* readProfileCached()).returnCadence;
      const nowMs = DateTime.toEpochMillis(yield* DateTime.now);
      const examSoon = yield* examSoonPropositions(nowMs);
      const dueAtMs = (input: {
        readonly createdAt: string;
        readonly examSoon: boolean;
        readonly row: ReviewRow;
      }) => Date.parse(reviewView({ propositionId: "", ...input, cadence, nowMs, zone }).dueAt);
      const reviews = [];
      for (const joined of rows) {
        const stored = reviewRow(joined);
        const migrated = migrateLeitner(stored, cadence);
        if (migrated !== null && options?.saveMigrated !== false)
          yield* sql`
            UPDATE learning_reviews
            SET stability = ${migrated.stability}, difficulty = ${migrated.difficulty}, reps = ${migrated.reps}
            WHERE proposition_id = ${joined.proposition_id} AND stability IS NULL
          `.pipe(
            // The view is already worked out; a later read saves it instead.
            Effect.ignore({ log: true, message: "Could not save a migrated review." }),
          );
        const row = migrated ?? stored;
        const soon = lifecycle
          .members(joined.proposition_id)
          .some((member) => examSoon.has(member));
        const createdAt = lifecycle.createdAt(joined.proposition_id, joined.created_at);
        reviews.push({
          row,
          hasRow: joined.box !== null,
          createdAt,
          examSoon: soon,
          retention: desiredRetention(cadence, soon),
          view: reviewView({
            propositionId: joined.proposition_id,
            createdAt,
            row,
            cadence,
            examSoon: soon,
            nowMs,
            zone,
          }),
        });
      }
      return { cadence, nowMs, reviews, dueAtMs };
    });

    const readPredictedNodes = (threadId: ThreadId, since?: string) =>
      sql<QuestionRow>`SELECT * FROM learning_questions WHERE thread_id = ${threadId}`.pipe(
        Effect.map((rows) => predictedPlanNodes(rows.map(questionView), since)),
        Effect.mapError(dbError("Could not read the questions.")),
      );

    // Read before a card replaces an open one, so a refused check never skips the learner's predict.
    const predictFirst = (
      threadId: ThreadId,
      plan: LearningPlan | null,
      planNodeId: string | undefined,
    ) =>
      readPredictedNodes(threadId, plan?.since).pipe(
        Effect.map((predicted) => predictFirstProblem(plan, predicted, planNodeId)),
      );

    const readOutline = Effect.fn("LearningService.readOutline")(function* (projectId: ProjectId) {
      const rows = yield* sql<{ outline_json: string }>`
        SELECT outline_json FROM learning_outlines WHERE project_id = ${projectId}
      `;
      if (rows[0] === undefined)
        return { projectId, topics: [], updatedAt: null } satisfies LearningOutline;
      const { topics, updatedAt } = decodeOutline(rows[0].outline_json);
      return { projectId, topics, updatedAt } satisfies LearningOutline;
    });

    const readMapChange = Effect.fn("LearningService.readMapChange")(function* (
      projectId: ProjectId,
    ) {
      const rows = yield* sql<{ outline_json: string }>`
        SELECT outline_json FROM learning_outlines WHERE project_id = ${projectId}
      `;
      const change =
        rows[0] === undefined ? undefined : decodeOutline(rows[0].outline_json).mapChange;
      return change === undefined
        ? null
        : { stored: change, view: mapChangeView(projectId, change) };
    });

    const threadProjectId = Effect.fn("LearningService.threadProjectId")(function* (
      threadId: ThreadId,
    ) {
      const shell = yield* threads
        .getThreadShell(threadId)
        .pipe(Effect.mapError(dbError("Could not find the session.")));
      if (shell === null) return yield* fail("Could not find the session.");
      return shell.projectId;
    });

    const projectOfThread = (threadId: ThreadId) =>
      threads.getThreadShell(threadId).pipe(
        Effect.map((shell) => shell?.projectId ?? null),
        Effect.mapError(dbError("Could not find the session.")),
      );

    // A topic id the outline no longer has, or a thread moved to another notebook, leaves the lesson loose.
    const lessonOf = Effect.fn("LearningService.lessonOf")(function* (threadId: ThreadId) {
      const rows = yield* sql<{ project_id: string; topic_id: string }>`
        SELECT l.project_id, l.topic_id FROM learning_lesson_topics l
        LEFT JOIN orchestration_v2_projection_threads t ON t.thread_id = l.thread_id
        WHERE l.thread_id = ${threadId} AND (t.project_id IS NULL OR t.project_id = l.project_id)
      `;
      const row = rows[0];
      if (row === undefined) return null;
      const projectId = row.project_id as ProjectId;
      const outline = yield* readOutline(projectId);
      const topic = outline.topics.find((entry) => entry.id === row.topic_id);
      return topic === undefined ? null : { projectId, outline, topic };
    });

    const lessonLinks = (projectId: ProjectId) =>
      sql<{ thread_id: string; topic_id: string }>`
        SELECT thread_id, topic_id FROM learning_lesson_topics WHERE project_id = ${projectId}
      `;
    const lessonThreadIds = (projectId: ProjectId) =>
      lessonLinks(projectId).pipe(
        Effect.map((rows) => rows.map((row) => row.thread_id as ThreadId)),
      );

    // Older releases moved a session ahead on completion. Its evidence belongs to its plan.
    const evidenceTopics = (projectId: ProjectId) =>
      sql<{ thread_id: string; topic_id: string }>`
        SELECT l.thread_id, COALESCE(json_extract(p.plan_json, '$.topicId'), l.topic_id) AS topic_id
        FROM learning_lesson_topics l
        LEFT JOIN learning_plans p ON p.thread_id = l.thread_id
        LEFT JOIN orchestration_v2_projection_threads t ON t.thread_id = l.thread_id
        WHERE l.project_id = ${projectId} AND (t.project_id IS NULL OR t.project_id = l.project_id)
      `.pipe(Effect.map((rows) => new Map(rows.map((row) => [row.thread_id, row.topic_id]))));

    // Lessons show their topic and proposals show their status, so both hear about outline changes.
    const notebookChanged = Effect.fn("LearningService.notebookChanged")(function* (
      projectId: ProjectId,
      alsoThreadIds: ReadonlyArray<ThreadId> = [],
    ) {
      yield* PubSub.publish(notebookChanges, projectId);
      const lessons = yield* lessonThreadIds(projectId).pipe(Effect.orElseSucceed(() => []));
      for (const threadId of new Set([...lessons, ...alsoThreadIds])) yield* changed(threadId);
    });

    // Any other write drops the undo, so undoing never throws away a later change.
    const writeOutline = (
      projectId: ProjectId,
      outline: LearningOutline,
      mapChange?: StoredMapChange,
    ) =>
      sql`
        INSERT INTO learning_outlines (project_id, outline_json)
        VALUES (${projectId}, ${encodeOutline({
          topics: outline.topics,
          updatedAt: outline.updatedAt ?? "",
          ...(mapChange === undefined ? {} : { mapChange }),
        })})
        ON CONFLICT (project_id) DO UPDATE SET outline_json = excluded.outline_json
      `;

    const newTopicIds = Effect.fn("LearningService.newTopicIds")(function* (count: number) {
      const ids: Array<string> = [];
      for (let index = 0; index < count; index += 1) ids.push((yield* newId("t")).slice(0, 10));
      return ids;
    });

    // Runs under the outline lock, so a learner edit and an accepted proposal never interleave.
    const changeOutline = (
      projectId: ProjectId,
      ops: ReadonlyArray<LearningOutlineOp>,
      options: { readonly strict: boolean },
    ) =>
      Semaphore.withPermit(
        outlineLock,
        Effect.gen(function* () {
          const current = yield* readOutline(projectId).pipe(
            Effect.mapError(dbError("Could not read the outline.")),
          );
          const ids = yield* newTopicIds(ops.filter((op) => op.type === "add").length);
          let nextId = 0;
          const result = applyOutlineOps(current.topics, ops, () => ids[nextId++]!);
          if (options.strict && result.skipped.length > 0)
            return yield* fail(result.skipped.join(" "));
          const outline: LearningOutline = {
            projectId,
            topics: result.topics,
            updatedAt: yield* nowIso,
          };
          yield* writeOutline(projectId, outline).pipe(
            Effect.mapError(dbError("Could not save the outline.")),
          );
          return outline;
        }),
      );

    // Pushed on every change to the thread, so it reads only this thread's ideas and saves nothing.
    const threadIdeas = Effect.fn("LearningService.threadIdeas")(function* (threadId: ThreadId) {
      const { lifecycle, ideas } = yield* recordedIdeas(threadId);
      if (lifecycle === null || ideas.length === 0) return [];
      const reviews = new Map(
        (yield* reviewsOf(
          ideas.map((idea) => idea.id),
          lifecycle,
          { saveMigrated: false },
        )).reviews.map(({ view }) => [view.propositionId, view]),
      );
      return ideas.flatMap(({ id, name }) => {
        const review = reviews.get(id);
        return review === undefined ? [] : [{ id, name, dueAt: review.dueAt, due: review.due }];
      });
    });

    const threadMapChange = Effect.fn("LearningService.threadMapChange")(function* (
      threadId: ThreadId,
    ) {
      const projectId = yield* projectOfThread(threadId);
      if (projectId === null) return null;
      const change = yield* readMapChange(projectId);
      return change !== null && change.view.threadId === threadId ? change.view : null;
    });

    const getThreadState: LearningService["Service"]["getThreadState"] = Effect.fn(
      "LearningService.getThreadState",
    )(
      function* (threadId) {
        const [{ mode, ...record }, lesson, proposalRows, ideas, mapChange] = yield* Effect.all(
          [
            readThreadRecord(threadId),
            lessonOf(threadId),
            sql<ProposalRow>`
              SELECT * FROM learning_outline_proposals WHERE thread_id = ${threadId}
              ORDER BY created_at, rowid
            `,
            threadIdeas(threadId),
            threadMapChange(threadId),
          ],
          { concurrency: "unbounded" },
        );
        // An opening can end with just an introduction. Its briefing is durable even if
        // the first exercise was refused before it could create a topic link or card.
        const awaitingFirstExercise =
          mode === "lesson" &&
          !record.questions.length &&
          !record.problems.length &&
          !record.sequences.length &&
          !record.fieldGuide &&
          (yield* sql`SELECT 1 FROM learning_session_briefings WHERE thread_id = ${threadId}`)
            .length > 0;
        return {
          threadId,
          ...record,
          ...(awaitingFirstExercise ? { awaitingFirstExercise } : {}),
          topic: lesson?.topic ?? null,
          proposals: proposalRows.map(proposalView),
          ideas,
          mapChange,
        } satisfies LearningThreadState;
      },
      NodeSqliteClient.readOnly,
      Effect.mapError(dbError("Could not read the learning state.")),
    );

    const subscribeThread: LearningService["Service"]["subscribeThread"] = (threadId) =>
      Stream.unwrap(
        Effect.gen(function* () {
          // Subscribe before reading so a change between the two is not lost.
          const subscription = yield* PubSub.subscribe(changes);
          return Stream.concat(
            Stream.fromEffect(getThreadState(threadId)),
            Stream.fromSubscription(subscription).pipe(
              Stream.filter((changedThreadId) => changedThreadId === threadId),
              Stream.mapEffect(() => getThreadState(threadId)),
            ),
          );
        }),
      );

    // One card waits for the learner at a time: a normal card replaces open and queued cards,
    // while `preload: true` stages behind an open card for 0ms promotion on a right answer.
    const hasOpenCard = (threadId: ThreadId) =>
      Effect.all([
        sql`SELECT 1 FROM learning_questions WHERE thread_id = ${threadId} AND status = 'open' LIMIT 1`,
        sql`SELECT 1 FROM learning_problems WHERE thread_id = ${threadId} AND status = 'open' LIMIT 1`,
        sql`SELECT 1 FROM learning_sequences WHERE thread_id = ${threadId} AND status = 'open' LIMIT 1`,
      ]).pipe(Effect.map((found) => found.some((rows) => rows.length > 0)));

    /** True when the learner has an open card or a submitted problem waiting for a verdict. */
    const hasActiveCard = (threadId: ThreadId) =>
      Effect.all([
        sql`SELECT 1 FROM learning_questions WHERE thread_id = ${threadId} AND status = 'open' LIMIT 1`,
        sql`SELECT 1 FROM learning_problems WHERE thread_id = ${threadId} AND status IN ('open', 'submitted') LIMIT 1`,
        sql`SELECT 1 FROM learning_sequences WHERE thread_id = ${threadId} AND status = 'open' LIMIT 1`,
      ]).pipe(Effect.map((found) => found.some((rows) => rows.length > 0)));

    /** Skips every open or queued card; true when the learner had an open one left unanswered. */
    const skipOpenItems = Effect.fn("LearningService.skipOpenItems")(function* (
      threadId: ThreadId,
    ) {
      const hadOpen = yield* hasOpenCard(threadId);
      yield* Effect.all(
        [
          sql`UPDATE learning_questions SET status = 'skipped' WHERE thread_id = ${threadId} AND status IN ('open', 'queued')`,
          sql`UPDATE learning_problems SET status = 'skipped' WHERE thread_id = ${threadId} AND status IN ('open', 'queued')`,
          sql`UPDATE learning_sequences SET status = 'skipped' WHERE thread_id = ${threadId} AND status IN ('open', 'queued')`,
        ],
        { discard: true },
      );
      return hadOpen;
    });

    type QueuedItem =
      | {
          readonly kind: "question";
          readonly id: string;
          readonly planNodeId: string | null;
          readonly createdAt: string;
        }
      | {
          readonly kind: "problem";
          readonly id: string;
          readonly planNodeId: string | null;
          readonly createdAt: string;
        }
      | {
          readonly kind: "sequence";
          readonly id: string;
          readonly planNodeId: string | null;
          readonly createdAt: string;
        };

    const nextQueuedCreatedAt = Effect.fn("LearningService.nextQueuedCreatedAt")(function* (
      threadId: ThreadId,
      baseIso: string,
    ) {
      const rows = yield* sql<{ readonly latest: string | null }>`
        SELECT MAX(created_at) AS latest FROM (
          SELECT created_at FROM learning_questions WHERE thread_id = ${threadId} AND status = 'queued'
          UNION ALL
          SELECT created_at FROM learning_problems WHERE thread_id = ${threadId} AND status = 'queued'
          UNION ALL
          SELECT created_at FROM learning_sequences WHERE thread_id = ${threadId} AND status = 'queued'
        )
      `;
      const latest = rows[0]?.latest ?? null;
      if (latest === null || baseIso > latest) return baseIso;
      return DateTime.formatIso(DateTime.add(DateTime.makeUnsafe(latest), { milliseconds: 1 }));
    });

    const skipQueuedItems = Effect.fn("LearningService.skipQueuedItems")(function* (
      threadId: ThreadId,
    ) {
      const [q, p, s] = yield* Effect.all([
        sql<{
          readonly id: string;
          readonly plan_node_id: string | null;
          readonly created_at: string;
        }>`
          UPDATE learning_questions SET status = 'skipped'
          WHERE thread_id = ${threadId} AND status = 'queued'
          RETURNING question_id AS id, plan_node_id, created_at
        `,
        sql<{
          readonly id: string;
          readonly plan_node_id: string | null;
          readonly created_at: string;
        }>`
          UPDATE learning_problems SET status = 'skipped'
          WHERE thread_id = ${threadId} AND status = 'queued'
          RETURNING problem_id AS id, plan_node_id, created_at
        `,
        sql<{
          readonly id: string;
          readonly plan_node_id: string | null;
          readonly created_at: string;
        }>`
          UPDATE learning_sequences SET status = 'skipped'
          WHERE thread_id = ${threadId} AND status = 'queued'
          RETURNING sequence_id AS id, plan_node_id, created_at
        `,
      ]);
      const skipped: ReadonlyArray<QueuedItem> = [
        ...q.map((row) => ({
          kind: "question" as const,
          id: row.id,
          planNodeId: row.plan_node_id,
          createdAt: row.created_at,
        })),
        ...p.map((row) => ({
          kind: "problem" as const,
          id: row.id,
          planNodeId: row.plan_node_id,
          createdAt: row.created_at,
        })),
        ...s.map((row) => ({
          kind: "sequence" as const,
          id: row.id,
          planNodeId: row.plan_node_id,
          createdAt: row.created_at,
        })),
      ];
      return skipped;
    });

    const promoteNextQueued = Effect.fn("LearningService.promoteNextQueued")(function* (
      threadId: ThreadId,
    ) {
      const [q, p, s] = yield* Effect.all([
        sql<{
          readonly id: string;
          readonly created_at: string;
          readonly plan_node_id: string | null;
        }>`
          SELECT question_id AS id, created_at, plan_node_id FROM learning_questions
          WHERE thread_id = ${threadId} AND status = 'queued'
          ORDER BY created_at, rowid LIMIT 1
        `,
        sql<{
          readonly id: string;
          readonly created_at: string;
          readonly plan_node_id: string | null;
        }>`
          SELECT problem_id AS id, created_at, plan_node_id FROM learning_problems
          WHERE thread_id = ${threadId} AND status = 'queued'
          ORDER BY created_at, rowid LIMIT 1
        `,
        sql<{
          readonly id: string;
          readonly created_at: string;
          readonly plan_node_id: string | null;
        }>`
          SELECT sequence_id AS id, created_at, plan_node_id FROM learning_sequences
          WHERE thread_id = ${threadId} AND status = 'queued'
          ORDER BY created_at, rowid LIMIT 1
        `,
      ]);
      const candidates: ReadonlyArray<QueuedItem & { readonly createdAt: string }> = [
        ...(q[0]
          ? [
              {
                kind: "question" as const,
                id: q[0].id,
                planNodeId: q[0].plan_node_id,
                createdAt: q[0].created_at,
              },
            ]
          : []),
        ...(p[0]
          ? [
              {
                kind: "problem" as const,
                id: p[0].id,
                planNodeId: p[0].plan_node_id,
                createdAt: p[0].created_at,
              },
            ]
          : []),
        ...(s[0]
          ? [
              {
                kind: "sequence" as const,
                id: s[0].id,
                planNodeId: s[0].plan_node_id,
                createdAt: s[0].created_at,
              },
            ]
          : []),
      ].toSorted((left, right) => left.createdAt.localeCompare(right.createdAt));
      const next = candidates[0];
      if (next === undefined) return undefined;
      const openedAt = yield* nowIso;
      if (next.kind === "question") {
        yield* sql`UPDATE learning_questions SET status = 'open', created_at = ${openedAt} WHERE question_id = ${next.id} AND status = 'queued'`;
      } else if (next.kind === "problem") {
        yield* sql`UPDATE learning_problems SET status = 'open', created_at = ${openedAt} WHERE problem_id = ${next.id} AND status = 'queued'`;
      } else {
        yield* sql`UPDATE learning_sequences SET status = 'open', created_at = ${openedAt} WHERE sequence_id = ${next.id} AND status = 'queued'`;
      }
      return {
        kind: next.kind,
        id: next.id,
        planNodeId: next.planNodeId,
        createdAt: next.createdAt,
      } satisfies QueuedItem;
    });

    const restoreQueuedItem = (item: QueuedItem, fromStatus: "open" | "skipped") => {
      if (item.kind === "question") {
        return fromStatus === "open"
          ? sql`UPDATE learning_questions SET status = 'queued', created_at = ${item.createdAt} WHERE question_id = ${item.id} AND status = 'open'`
          : sql`UPDATE learning_questions SET status = 'queued' WHERE question_id = ${item.id} AND status = 'skipped'`;
      }
      if (item.kind === "problem") {
        return fromStatus === "open"
          ? sql`UPDATE learning_problems SET status = 'queued', created_at = ${item.createdAt} WHERE problem_id = ${item.id} AND status = 'open'`
          : sql`UPDATE learning_problems SET status = 'queued' WHERE problem_id = ${item.id} AND status = 'skipped'`;
      }
      return fromStatus === "open"
        ? sql`UPDATE learning_sequences SET status = 'queued', created_at = ${item.createdAt} WHERE sequence_id = ${item.id} AND status = 'open'`
        : sql`UPDATE learning_sequences SET status = 'queued' WHERE sequence_id = ${item.id} AND status = 'skipped'`;
    };

    const followPromoted = Effect.fn("LearningService.followPromoted")(function* (
      threadId: ThreadId,
      promoted: QueuedItem | undefined,
    ) {
      if (promoted === undefined || promoted.planNodeId === null) return;
      const plan = yield* readPlan(threadId).pipe(Effect.orElseSucceed(() => null));
      yield* followStep(threadId, plan, promoted.planNodeId);
    });

    const promotedTutorNote = (promoted: QueuedItem | undefined) =>
      promoted === undefined
        ? undefined
        : `[Preloaded exercise ${promoted.id} is already open for the learner. Keep it open unless immediate repair is needed; you may stage the next step ahead with preload: true.]`;

    const releaseClaims = (claimed: AttachmentClaims.ClaimedAttachments) =>
      AttachmentClaims.releaseClaimedAttachments(claimed.claimedPaths).pipe(
        Effect.provide(claimContext),
      );

    /**
     * Claimed attachments go with the message. They are released when it fails before the tutor
     * could have got it, and kept when it may have, since the tutor's copy is the claimed one.
     */
    const sendToTutor = Effect.fn("LearningService.sendToTutor")(function* (
      threadId: ThreadId,
      idPrefix: string,
      text: string,
      claimed: AttachmentClaims.ClaimedAttachments = { attachments: [], claimedPaths: [] },
    ) {
      const shell = yield* threads.getThreadShell(threadId).pipe(
        Effect.mapError(dbError("Could not find the session.")),
        Effect.tapError(() => releaseClaims(claimed)),
      );
      if (shell === null) {
        yield* releaseClaims(claimed);
        return yield* fail("Could not find the session.");
      }
      const sendId = yield* newId(idPrefix);
      const context = openingContexts.get(threadId);
      yield* threads
        .sendToThread({
          projectId: shell.projectId,
          commandId: CommandId.make(sendId),
          threadId,
          messageId: MessageId.make(sendId),
          text: withOpeningContext(text, context),
          attachments: claimed.attachments,
          mode: "queue",
          createdBy: "user",
          creationSource: "web",
        })
        .pipe(
          Effect.tapError((error) =>
            AttachmentClaims.dispatchWasNotAccepted(error) ? releaseClaims(claimed) : Effect.void,
          ),
          Effect.mapError(dbError("Could not send it to the tutor.")),
        );
      // Dropped only once sent, so a failed hand-in carries the taps again on its retry.
      if (openingContexts.get(threadId) === context) openingContexts.delete(threadId);
    });

    const setOpeningContext: LearningService["Service"]["setOpeningContext"] = (input) =>
      Effect.sync(() => {
        if (input.familiarity === null && input.purpose === null)
          openingContexts.delete(input.threadId);
        else
          openingContexts.set(input.threadId, {
            familiarity: input.familiarity,
            purpose: input.purpose,
          });
      });

    // Work posed on a later topic's step moves the session there, so "you are here" keeps up.
    const followStep = Effect.fn("LearningService.followStep")(function* (
      threadId: ThreadId,
      plan: LearningPlan | null,
      planNodeId: string | undefined,
    ) {
      const step = plan?.nodes.find((node) => node.id === planNodeId);
      if (plan === null || step?.topicId === undefined) return;
      const lesson = yield* lessonOf(threadId).pipe(
        Effect.mapError(dbError("Could not read the lesson.")),
      );
      if (lesson === null) return;
      const ahead = topicAhead(lesson.outline.topics, lesson.topic.id, step.topicId);
      if (ahead === undefined) return;
      yield* linkLesson(threadId, lesson.projectId, ahead);
      yield* sql`
        UPDATE learning_plans SET plan_json = ${encodePlan({ ...plan, topicId: ahead })}
        WHERE thread_id = ${threadId}
      `.pipe(Effect.mapError(dbError("Could not save the plan.")));
      yield* notebookChanged(lesson.projectId, [threadId]);
    });

    const askQuestion: LearningService["Service"]["askQuestion"] = Effect.fn(
      "LearningService.askQuestion",
    )(function* (threadId, draft) {
      return yield* threadWriteLock.withLock(
        threadId,
        Effect.gen(function* () {
          const plan = yield* readPlan(threadId).pipe(
            Effect.mapError(dbError("Could not read the plan.")),
          );
          const mode = yield* sessionMode(threadId);
          const problem = questionDraftProblem(
            draft,
            plan === null ? null : new Set(plan.nodes.map((node) => node.id)),
            mode,
          );
          if (problem !== undefined) return yield* fail(problem);
          if (draft.purpose === "check") {
            const waiting = yield* predictFirst(threadId, plan, draft.planNodeId);
            if (waiting !== undefined) return yield* fail(waiting);
          }
          const questionId = yield* newId("q");
          const createdAt = yield* nowIso;
          const options = (draft.options ?? []).map((option) => option.trim());
          const graded = draft.purpose !== "goal" && draft.format === "choice";
          const arranged = graded
            ? shuffleOptions(options, draft.correctOptions ?? [], questionId)
            : { options, correctOptions: draft.correctOptions ?? [] };
          const { replaced, preloaded } = yield* sql
            .withTransaction(
              Effect.gen(function* () {
                const preload = draft.preload === true && (yield* hasActiveCard(threadId));
                const replaced = preload ? false : yield* skipOpenItems(threadId);
                const rowCreatedAt = preload
                  ? yield* nextQueuedCreatedAt(threadId, createdAt)
                  : createdAt;
                yield* sql`INSERT INTO learning_questions ${sql.insert({
                  question_id: questionId,
                  thread_id: threadId,
                  purpose: draft.purpose,
                  format: draft.format,
                  prompt: [draft.frame?.trim(), draft.question.trim()].filter(Boolean).join("\n\n"),
                  options_json: encodeStrings(arranged.options),
                  correct_options_json: encodeInts(arranged.correctOptions),
                  allow_multiple: draft.allowMultiple === true ? 1 : 0,
                  model_answer: draft.modelAnswer?.trim() || null,
                  explanation: draft.explanation?.trim() || null,
                  plan_node_id: draft.planNodeId ?? null,
                  status: preload ? "queued" : "open",
                  answer_json: null,
                  created_at: rowCreatedAt,
                })}`;
                return { replaced, preloaded: preload };
              }),
            )
            .pipe(Effect.mapError(dbError("Could not save the question.")));
          yield* changed(threadId);
          if (!preloaded) yield* followStep(threadId, plan, draft.planNodeId);
          return { questionId, replaced, preloaded };
        }),
      );
    });

    const finishMeasuring: LearningService["Service"]["finishMeasuring"] = Effect.fn(
      "LearningService.finishMeasuring",
    )(function* (threadId, input) {
      return yield* threadWriteLock.withLock(
        threadId,
        Effect.gen(function* () {
          if (input.strands.length === 0) return yield* fail("Describe at least one strand.");
          const problem = assessmentProblem(input);
          if (problem !== undefined) return yield* fail(problem);
          const summary = input.summary?.trim() ?? "";
          const assessment: LearningAssessment = {
            goal: input.goal.trim(),
            strands: input.strands.map(assessedStrand),
            ...(summary.length === 0 ? {} : { summary }),
            updatedAt: yield* nowIso,
          };
          yield* sql`
            INSERT INTO learning_assessments (thread_id, assessment_json)
            VALUES (${threadId}, ${encodeAssessment(assessment)})
            ON CONFLICT (thread_id) DO UPDATE SET assessment_json = excluded.assessment_json
          `.pipe(Effect.mapError(dbError("Could not save the assessment.")));
          yield* changed(threadId);
        }),
      );
    });

    const setPlan: LearningService["Service"]["setPlan"] = Effect.fn("LearningService.setPlan")(
      function* (threadId, input) {
        return yield* threadWriteLock.withLock(
          threadId,
          Effect.gen(function* () {
            const problem = planProblem(input.nodes, input.edges);
            if (problem !== undefined) return yield* fail(problem);
            const assessed = yield* sql<{ assessment_json: string }>`
              SELECT assessment_json FROM learning_assessments WHERE thread_id = ${threadId}
            `.pipe(Effect.mapError(dbError("Could not read the assessment.")));
            const strands =
              assessed[0] === undefined
                ? []
                : decodeAssessment(assessed[0].assessment_json).strands;
            const previous = yield* readPlan(threadId).pipe(
              Effect.mapError(dbError("Could not read the plan.")),
            );
            const unworked = planApproachProblem(
              input.nodes,
              strands,
              previous,
              yield* readPredictedNodes(threadId, previous?.since),
            );
            if (unworked !== undefined) return yield* fail(unworked);
            const lesson = yield* lessonOf(threadId).pipe(
              Effect.mapError(dbError("Could not read the lesson.")),
            );
            const named = input.topicId?.trim();
            const projectId = lesson?.projectId ?? (yield* threadProjectId(threadId));
            // A session not linked to a topic still plans on its notebook's map.
            const topics =
              lesson?.outline.topics ??
              (yield* readOutline(projectId).pipe(
                Effect.mapError(dbError("Could not read the map.")),
              )).topics;
            const own = planTopic(topics, named, lesson?.topic.id);
            if ("problem" in own) return yield* fail(own.problem);
            const nodes = placePlanSteps(input.nodes, topics, own.topicId);
            if ("problem" in nodes) return yield* fail(nodes.problem);
            // Stay with the learner's work until a plan actually starts a different topic. An old
            // link outside the new plan must not lend yesterday's verified steps to the new subject.
            const keepsTopic = !!named || nodes.some((node) => node.topicId === own.topicId);
            const plannedTopicId = keepsTopic ? own.topicId : nodes[0]?.topicId;
            const topic = topics.find((entry) => entry.id === plannedTopicId);
            const topicId = topic?.id;
            const updatedAt = yield* nowIso;
            // A revised plan that still covers its topic keeps what was checked; a plan for a new topic starts over.
            const covered = new Set([
              previous?.topicId,
              ...(previous?.nodes ?? []).map((node) => node.topicId),
            ]);
            const since =
              previous !== null && (previous.topicId === undefined || covered.has(topicId))
                ? previous.since
                : updatedAt;
            const plan: LearningPlan = {
              nodes,
              edges: input.edges,
              version: (previous?.version ?? 0) + 1,
              updatedAt,
              ...(topicId === undefined ? {} : { topicId }),
              ...(since === undefined ? {} : { since }),
            };
            yield* sql`
              INSERT INTO learning_plans (thread_id, plan_json)
              VALUES (${threadId}, ${encodePlan(plan)})
              ON CONFLICT (thread_id) DO UPDATE SET plan_json = excluded.plan_json
            `.pipe(Effect.mapError(dbError("Could not save the plan.")));
            if (topic !== undefined && topic.id !== lesson?.topic.id) {
              yield* linkLesson(threadId, projectId, topic.id);
              yield* notebookChanged(projectId, [threadId]);
            } else yield* changed(threadId);
            return { version: plan.version, topic };
          }),
        );
      },
    );

    // A source's notebook is its session's, so a moved lesson takes what it taught along; the
    // stored notebook answers for a session that is gone.
    // Live ideas only; one that others were merged into carries their sources and their age.
    const readGraph = Effect.fn("LearningService.readGraph")(function* (lifecycle: Lifecycle) {
      const rows = yield* sql<PropositionRow>`
        SELECT proposition_id, name, statement, created_at FROM learning_propositions
        WHERE merged_into IS NULL AND deleted_at IS NULL
      `;
      const sources = yield* sql<SourceRow>`
        SELECT s.proposition_id, s.thread_id, COALESCE(t.project_id, s.project_id) AS project_id
        FROM learning_proposition_sources s
        LEFT JOIN orchestration_v2_projection_threads t ON t.thread_id = s.thread_id
        ORDER BY s.created_at
      `;
      const byProposition = Map.groupBy(sources, (source) =>
        lifecycle.canonical(source.proposition_id),
      );
      return rows
        .map((row) => {
          const own = [
            ...new Map(
              (byProposition.get(row.proposition_id) ?? []).map((source) => [
                source.thread_id,
                source,
              ]),
            ).values(),
          ];
          return {
            view: propositionView(
              { ...row, created_at: lifecycle.createdAt(row.proposition_id, row.created_at) },
              own,
            ),
            notebookIds: own.map((source) => source.project_id),
          };
        })
        .toSorted((left, right) => right.view.createdAt.localeCompare(left.view.createdAt));
    });

    interface LivePropReviewRow extends PropositionRow, ReviewJoinRow {}

    /**
     * Reads all live propositions together with their review rows and sources in one pass, so
     * `getKnowledge`, `studyToday`, and `buildSprint` scan `learning_propositions` once instead
     * of three times.
     */
    const readGraphWithReviews = Effect.fn("LearningService.readGraphWithReviews")(function* (
      lifecycle: Lifecycle,
      options?: { readonly saveMigrated?: boolean },
    ) {
      const joinedRows = yield* sql<LivePropReviewRow>`
        SELECT p.proposition_id, p.name, p.statement, p.created_at, ${reviewColumns}
        FROM learning_propositions p
        LEFT JOIN learning_reviews r ON r.proposition_id = p.proposition_id
        WHERE p.merged_into IS NULL AND p.deleted_at IS NULL
      `;
      const sources = yield* sql<SourceRow>`
        SELECT s.proposition_id, s.thread_id, COALESCE(t.project_id, s.project_id) AS project_id
        FROM learning_proposition_sources s
        LEFT JOIN orchestration_v2_projection_threads t ON t.thread_id = s.thread_id
        ORDER BY s.created_at
      `;
      const byProposition = Map.groupBy(sources, (source) =>
        lifecycle.canonical(source.proposition_id),
      );
      const cadence = (yield* readProfileCached()).returnCadence;
      const nowMs = DateTime.toEpochMillis(yield* DateTime.now);
      const examSoon = yield* examSoonPropositions(nowMs);
      const graph = [];
      const reviews = [];
      for (const joined of joinedRows) {
        const own = [
          ...new Map(
            (byProposition.get(joined.proposition_id) ?? []).map((source) => [
              source.thread_id,
              source,
            ]),
          ).values(),
        ];
        const createdAt = lifecycle.createdAt(joined.proposition_id, joined.created_at);
        graph.push({
          view: propositionView({ ...joined, created_at: createdAt }, own),
          notebookIds: own.map((source) => source.project_id),
        });
        const stored = reviewRow(joined);
        const migrated = migrateLeitner(stored, cadence);
        if (migrated !== null && options?.saveMigrated !== false)
          yield* sql`
            UPDATE learning_reviews
            SET stability = ${migrated.stability}, difficulty = ${migrated.difficulty}, reps = ${migrated.reps}
            WHERE proposition_id = ${joined.proposition_id} AND stability IS NULL
          `.pipe(Effect.ignore({ log: true, message: "Could not save a migrated review." }));
        const row = migrated ?? stored;
        const soon = lifecycle
          .members(joined.proposition_id)
          .some((member) => examSoon.has(member));
        reviews.push({
          row,
          hasRow: joined.box !== null,
          createdAt,
          examSoon: soon,
          retention: desiredRetention(cadence, soon),
          view: reviewView({
            propositionId: joined.proposition_id,
            createdAt,
            row,
            cadence,
            examSoon: soon,
            nowMs,
            zone,
          }),
        });
      }
      graph.sort((left, right) => right.view.createdAt.localeCompare(left.view.createdAt));
      return { cadence, nowMs, graph, reviews };
    });

    /**
     * Of these notebook ids, the ones that exist: not deleted and not the quick-question project.
     * With `listedOnHome`, not archived either, as Home lists notebooks.
     */
    const liveNotebooks = Effect.fn("LearningService.liveNotebooks")(function* (
      notebookIds: ReadonlyArray<string | null>,
      options?: { readonly listedOnHome?: boolean },
    ) {
      const uniqueIds = [...new Set(notebookIds.filter((id): id is string => id !== null))];
      const checks = yield* Effect.forEach(
        uniqueIds,
        (id) =>
          Effect.gen(function* () {
            const project = ProjectId.make(id);
            const found = yield* projects.getById(project);
            if (
              Option.isNone(found) ||
              (options?.listedOnHome === true && found.value.archivedAt != null) ||
              (yield* managedFolders.isScratchProject(project))
            )
              return null;
            return id;
          }),
        { concurrency: "unbounded" },
      );
      return new Set(checks.filter((id): id is string => id !== null));
    });

    const notebookScope = Effect.fn("LearningService.notebookScope")(function* (
      threadId: ThreadId,
      allNotebooks: boolean | undefined,
      graph: ReadonlyArray<{ readonly notebookIds: ReadonlyArray<string | null> }>,
    ) {
      if (allNotebooks === true) return null;
      const notebookId = yield* projectOfThread(threadId);
      if (notebookId === null || (yield* managedFolders.isScratchProject(notebookId))) return null;
      const liveNotebookIds = yield* liveNotebooks(graph.flatMap((entry) => entry.notebookIds));
      return { notebookId, liveNotebookIds } satisfies NotebookScope;
    });

    const scopedGraph = Effect.fn("LearningService.scopedGraph")(function* (
      threadId: ThreadId,
      allNotebooks: boolean | undefined,
      lifecycle: Lifecycle,
    ) {
      const graph = yield* readGraph(lifecycle);
      const scope = yield* notebookScope(threadId, allNotebooks, graph);
      return {
        all: graph.map((entry) => entry.view),
        inScope: graph.flatMap((entry) =>
          inNotebookScope(entry.notebookIds, scope) ? [entry.view] : [],
        ),
      };
    });

    /** Chains, as they read now, where any of `ids` is a premise or the conclusion. */
    const chainsTouching = (ids: ReadonlyArray<string>, lifecycle: Lifecycle) => {
      const members = [...new Set(ids.flatMap(lifecycle.members))];
      return members.length === 0
        ? Effect.succeed([])
        : sql<ChainRow>`
            SELECT * FROM learning_chains
            WHERE conclusion_id IN ${sql.in(members)}
              OR EXISTS (SELECT 1 FROM json_each(premises_json) WHERE value IN ${sql.in(members)})
            ORDER BY created_at
          `.pipe(Effect.map((rows) => canonicalChains(rows.map(chainView), lifecycle)));
    };

    const searchGraph: LearningService["Service"]["searchGraph"] = Effect.fn(
      "LearningService.searchGraph",
    )(
      function* (threadId, input) {
        const lifecycle = yield* loadLifecycle();
        const graph = yield* scopedGraph(threadId, input.allNotebooks, lifecycle);
        const matches = rankGraph(graph.inScope, input.query ?? "", input.limit ?? 50);
        const found = new Set(matches.map((entry) => entry.id));
        const chains = yield* chainsTouching([...found], lifecycle);
        // Chains name propositions by id; return the other end so the tutor can read them.
        const linked = new Set(
          chains
            .flatMap((chain) => [...chain.premises, chain.conclusion])
            .filter((id) => !found.has(id)),
        );
        return {
          propositions: [...matches, ...graph.all.filter((entry) => linked.has(entry.id))],
          chains,
        };
      },
      Effect.mapError(dbError("Could not search the knowledge graph.")),
    );

    const recordGraph: LearningService["Service"]["recordGraph"] = Effect.fn(
      "LearningService.recordGraph",
    )(function* (threadId, input) {
      const createdAt = yield* nowIso;
      const keys = new Map<string, string>();
      const named = [
        ...new Set([
          ...input.propositions.flatMap((entry) =>
            entry.sameAs === undefined ? [] : [entry.sameAs],
          ),
          ...input.chains.flatMap((chain) => [...chain.premises, chain.conclusion]),
        ]),
      ];
      const existing = new Set(
        named.length === 0
          ? []
          : (yield* sql<{ proposition_id: string }>`
              SELECT proposition_id FROM learning_propositions
              WHERE proposition_id IN ${sql.in(named)}
            `.pipe(Effect.mapError(dbError("Could not read the knowledge graph.")))).map(
              (row) => row.proposition_id,
            ),
      );
      const lifecycle = yield* loadLifecycle().pipe(
        Effect.mapError(dbError("Could not read the knowledge graph.")),
      );
      // A merged-away id stands for its survivor; a deleted one is not known.
      const known = (id: string) =>
        existing.has(id) && lifecycle.isLive(id) ? lifecycle.canonical(id) : undefined;
      const projectId = yield* projectOfThread(threadId);
      const inserts: Array<Effect.Effect<unknown, SqlError>> = [];
      for (const entry of input.propositions) {
        if (keys.has(entry.key)) return yield* fail(`Key "${entry.key}" appears twice.`);
        if (entry.sameAs !== undefined) {
          const same = known(entry.sameAs);
          if (same === undefined)
            return yield* fail(`sameAs "${entry.sameAs}" is not a known proposition id.`);
          keys.set(entry.key, same);
        } else {
          const id = yield* newId("p");
          keys.set(entry.key, id);
          inserts.push(
            sql`INSERT INTO learning_propositions ${sql.insert({
              proposition_id: id,
              name: entry.name.trim(),
              statement: entry.statement.trim(),
              created_at: createdAt,
            })}`,
          );
        }
        inserts.push(sql`
          INSERT OR IGNORE INTO learning_proposition_sources
            (proposition_id, thread_id, project_id, created_at)
          VALUES (${keys.get(entry.key)!}, ${threadId}, ${projectId}, ${createdAt})
        `);
      }
      const resolve = (reference: string) => keys.get(reference) ?? known(reference);
      for (const chain of input.chains) {
        const premises = chain.premises.map(resolve);
        const conclusion = resolve(chain.conclusion);
        if (
          premises.length === 0 ||
          premises.some((id) => id === undefined) ||
          conclusion === undefined
        )
          return yield* fail(
            "Chains must name premises and a conclusion by a key in this call or an existing proposition id.",
          );
        inserts.push(
          sql`INSERT INTO learning_chains ${sql.insert({
            chain_id: yield* newId("c"),
            premises_json: encodeStrings(premises as Array<string>),
            conclusion_id: conclusion,
            thread_id: threadId,
            created_at: createdAt,
          })}`,
        );
      }
      yield* sql
        .withTransaction(Effect.all(inserts, { discard: true }))
        .pipe(Effect.mapError(dbError("Could not save to the knowledge graph.")));
      // The notebook page counts each topic's ideas for review; the lesson lists what it recorded.
      if (projectId !== null) yield* PubSub.publish(notebookChanges, projectId);
      yield* changed(threadId);
      return { propositions: [...keys].map(([key, id]) => ({ key, id })) };
    });

    const answer: LearningService["Service"]["answer"] = Effect.fn("LearningService.answer")(
      function* (input) {
        return yield* threadWriteLock.withLock(
          input.threadId,
          Effect.gen(function* () {
            const rows = yield* sql<QuestionRow>`
              SELECT * FROM learning_questions WHERE question_id = ${input.questionId}
            `.pipe(Effect.mapError(dbError("Could not read the question.")));
            const row = rows[0];
            if (row === undefined || row.thread_id !== input.threadId)
              return yield* fail("That question does not exist in this session.");
            if (row.status !== "open")
              return yield* fail("That question was already answered or replaced.");
            const question = storedQuestion(row);
            const problem = answerProblem(question, input);
            if (problem !== undefined) return yield* fail(problem);
            const image = freshPng(input.sketch);
            if (input.sketch !== undefined && image === undefined)
              return yield* fail("Send the sketch as a new PNG upload.");
            const answeredAt = yield* nowIso;
            const settled: {
              found?: Effect.Success<ReturnType<typeof topicSettlement>>;
              promoted?: QueuedItem | undefined;
              skippedQueued?: ReadonlyArray<QueuedItem>;
            } = {};
            const recorded = yield* handIn({
              threadId: input.threadId,
              idPrefix: "learning-answer",
              picture:
                image === undefined
                  ? Effect.undefined
                  : claimPicture(
                      input.threadId,
                      image,
                      "The picture of your sketch did not arrive. Answer again.",
                    ),
              save: (sketch) => {
                const recorded: LearningAnswer = {
                  selectedOptions: input.dontKnow ? [] : [...input.selectedOptions].toSorted(),
                  ...(input.text?.trim() ? { text: input.text.trim() } : {}),
                  ...(sketch === undefined ? {} : { sketch }),
                  dontKnow: input.dontKnow,
                  correct: gradeAnswer(question, input.selectedOptions, input.dontKnow),
                  answeredAt,
                };
                // Two submits can race; only the one that flipped the row sends the message.
                return sql
                  .withTransaction(
                    Effect.gen(function* () {
                      const flipped = yield* sql<{ question_id: string }>`
                        UPDATE learning_questions SET status = 'answered', answer_json = ${encodeAnswer(recorded)}
                        WHERE question_id = ${row.question_id} AND status = 'open'
                        RETURNING question_id
                      `;
                      if (flipped.length === 0) return undefined;
                      if (recorded.correct === true && !recorded.dontKnow) {
                        settled.promoted = yield* promoteNextQueued(input.threadId);
                      } else {
                        settled.skippedQueued = yield* skipQueuedItems(input.threadId);
                      }
                      return recorded;
                    }),
                  )
                  .pipe(Effect.mapError(dbError("Could not save the answer.")));
              },
              taken: "That question was already answered.",
              // Suspended so rollback reads settled.promoted/skippedQueued after save ran.
              reopen: Effect.suspend(() =>
                sql
                  .withTransaction(
                    Effect.gen(function* () {
                      yield* sql`
                        UPDATE learning_questions SET status = 'open', answer_json = NULL
                        WHERE question_id = ${row.question_id}
                      `;
                      if (settled.promoted !== undefined) {
                        yield* restoreQueuedItem(settled.promoted, "open");
                      }
                      for (const item of settled.skippedQueued ?? []) {
                        yield* restoreQueuedItem(item, "skipped");
                      }
                    }),
                  )
                  .pipe(Effect.ignore),
              ),
              message: (recorded) =>
                quietly(topicSettlement(input.threadId)).pipe(
                  Effect.map((found) => {
                    settled.found = found;
                    const combinedNote = [found?.note, promotedTutorNote(settled.promoted)]
                      .filter((note): note is string => note !== undefined)
                      .join("\n");
                    return withNote(
                      formatAnswerMessage(question, recorded),
                      combinedNote.length > 0 ? combinedNote : undefined,
                    );
                  }),
                ),
            });
            // Only once the tutor has the answer, since a failed send takes the answer back.
            if (settled.found !== undefined) yield* quietly(settled.found.apply);
            yield* followPromoted(input.threadId, settled.promoted);
            yield* changed(input.threadId);
            return {
              question: questionView({
                ...row,
                status: "answered",
                answer_json: encodeAnswer(recorded),
              }),
            };
          }),
        );
      },
    );

    const readProblem = (threadId: ThreadId, problemId: string) =>
      sql<ProblemRow>`SELECT * FROM learning_problems WHERE problem_id = ${problemId}`.pipe(
        Effect.mapError(dbError("Could not read the problem.")),
        Effect.flatMap((rows) =>
          rows[0] === undefined || rows[0].thread_id !== threadId
            ? Effect.fail(fail("That problem does not exist in this session."))
            : Effect.succeed(rows[0]),
        ),
      );

    // The folder the session's CLI runs in, which practice folders live under.
    const sessionRoot = Effect.fn("LearningService.sessionRoot")(function* (threadId: ThreadId) {
      const shell = yield* threads
        .getThreadShell(threadId)
        .pipe(Effect.mapError(dbError("Could not find the session.")));
      if (shell === null) return yield* fail("Could not find the session.");
      const worktree = yield* forgetRemovedThreadWorktree(fileSystem, threads.dispatch, {
        id: threadId,
        worktreePath: shell.worktreePath,
      });
      if (worktree !== null) return worktree;
      const project = yield* projects
        .getById(shell.projectId)
        .pipe(Effect.mapError(dbError("Could not find the session's project.")));
      if (Option.isNone(project)) return yield* fail("Could not find the session's project.");
      return project.value.workspaceRoot;
    });

    /** A new practice folder, with `files` written into it; none of it may exist yet. */
    const createPracticeFolder = Effect.fn("LearningService.createPracticeFolder")(function* (
      threadId: ThreadId,
      problemId: string,
      name: string,
      files: WorkspaceDraft["files"],
    ) {
      const root = yield* sessionRoot(threadId);
      const folder = `practice/${practiceFolderName(name, problemId)}`;
      const absolute = path.join(root, ...folder.split("/"));
      yield* Effect.gen(function* () {
        const practice = path.join(root, "practice");
        yield* fileSystem.makeDirectory(practice, { recursive: true });
        // A symlinked practice folder would put starter files outside the session folder.
        const realRoot = yield* fileSystem.realPath(root);
        if ((yield* fileSystem.realPath(practice)) !== path.join(realRoot, "practice"))
          return yield* fail(`${folder} must stay inside the session folder.`);
        // Neither the folder nor its files may exist yet, so nothing of the learner's is overwritten.
        yield* fileSystem.makeDirectory(absolute);
        for (const file of files) {
          const target = path.join(absolute, ...file.path.split("/"));
          yield* fileSystem.makeDirectory(path.dirname(target), { recursive: true });
          yield* fileSystem.writeFileString(target, file.contents, { flag: "wx" });
        }
      }).pipe(Effect.mapError(dbError(`Could not create the practice folder ${folder}.`)));
      return { folder, absolute };
    });

    const createWorkspace = Effect.fn("LearningService.createWorkspace")(function* (
      threadId: ThreadId,
      problemId: string,
      name: string,
      draft: WorkspaceDraft,
    ) {
      const { folder, absolute } = yield* createPracticeFolder(
        threadId,
        problemId,
        name,
        draft.files,
      );
      const workspace: LearningProblemWorkspace = {
        folder,
        files: draft.files.map((file) => file.path),
        checkCommand: draft.checkCommand?.trim() || null,
      };
      // Started now, so Python is usually there by the time the learner first runs the check.
      if (workspaceUsesPython(workspace)) yield* runtimes.warmPython;
      return { workspace, absolute };
    });

    // Overlapping checks in one folder can fail correct work, so each problem runs one at a time.
    const checkLocks = new Map<string, Semaphore.Semaphore>();
    const checkLock = (problemId: string) => {
      const existing = checkLocks.get(problemId);
      if (existing !== undefined) return existing;
      const lock = Semaphore.makeUnsafe(1);
      checkLocks.set(problemId, lock);
      return lock;
    };

    const existingWorkspaceFolder = Effect.fn("LearningService.existingWorkspaceFolder")(function* (
      threadId: ThreadId,
      workspace: LearningProblemWorkspace,
    ) {
      const absolute = path.join(yield* sessionRoot(threadId), ...workspace.folder.split("/"));
      return (yield* fileSystem.exists(absolute).pipe(Effect.orElseSucceed(() => false)))
        ? absolute
        : null;
    });

    const runWorkspaceCheck = Effect.fn("LearningService.runWorkspaceCheck")(function* (
      threadId: ThreadId,
      problemId: string,
      workspace: LearningProblemWorkspace & { readonly checkCommand: string },
    ) {
      return yield* Semaphore.withPermit(
        checkLock(problemId),
        runWorkspaceCheckUnlocked(threadId, workspace),
      );
    });

    const runWorkspaceCheckUnlocked = Effect.fn("LearningService.runWorkspaceCheckUnlocked")(
      function* (
        threadId: ThreadId,
        workspace: LearningProblemWorkspace & { readonly checkCommand: string },
      ) {
        const failed = (output: string): LearningCheckRun => ({
          exitCode: null,
          output,
          truncated: false,
          timedOut: false,
        });
        const cwd = yield* existingWorkspaceFolder(threadId, workspace);
        if (cwd === null) return failed(`The practice folder ${workspace.folder} is gone.`);
        // Without aprende's Python the check still runs, since the learner may have their own.
        const noPython = workspaceUsesPython(workspace)
          ? yield* runtimes.python.pipe(
              Effect.match({ onFailure: (error) => error.message, onSuccess: () => undefined }),
            )
          : undefined;
        const output = cappedOutput(LEARNING_CHECK_MAX_OUTPUT_BYTES);
        const result = yield* processRunner
          .run({
            ...checkInvocation(yield* HostProcess.Platform, workspace.checkCommand),
            cwd,
            // Unbuffered, so Python's prints and tracebacks arrive in order and survive a timeout.
            env: { PYTHONUNBUFFERED: "1", ...(yield* runtimes.env) },
            timeout: `${LEARNING_CHECK_TIMEOUT_SECONDS} seconds`,
            timeoutBehavior: "timedOutResult",
            maxOutputBytes: LEARNING_CHECK_MAX_OUTPUT_BYTES,
            outputMode: "truncate",
            onStdoutChunk: output.push,
          })
          .pipe(Effect.result);
        if (result._tag === "Failure") return failed(result.failure.message);
        const run = result.success;
        if (run.stderr.length > 0) output.push(Buffer.from(run.stderr));
        const exitCode = run.timedOut || run.code === null ? null : Number(run.code);
        const read = output.read();
        return {
          exitCode,
          timedOut: run.timedOut,
          truncated: read.truncated,
          // A check that may have failed for want of Python says so before its own output.
          output:
            noPython === undefined || exitCode === 0
              ? read.output
              : `${noPython} This check ran without aprende's Python:\n\n${read.output}`,
        } satisfies LearningCheckRun;
      },
    );

    const poseProblem: LearningService["Service"]["poseProblem"] = Effect.fn(
      "LearningService.poseProblem",
    )(function* (threadId, posed) {
      return yield* threadWriteLock.withLock(
        threadId,
        Effect.gen(function* () {
          const plan = yield* readPlan(threadId).pipe(
            Effect.mapError(dbError("Could not read the plan.")),
          );
          const { draft, note } = problemAsMeant(posed, plan?.nodes);
          const problem = problemDraftProblem(
            draft,
            plan === null ? null : new Set(plan.nodes.map((node) => node.id)),
            yield* sessionMode(threadId),
          );
          if (problem !== undefined) return yield* fail(problem);
          if (draft.retestOf === undefined) {
            const waiting = yield* predictFirst(threadId, plan, draft.planNodeId);
            if (waiting !== undefined) return yield* fail(waiting);
          }
          const program = checkProgram(draft.workspace?.checkCommand ?? "");
          if (program !== undefined && (yield* runtimes.isMissing(program)))
            return yield* fail(missingProgramMessage(program));
          const existing = yield* sql<{ problem_id: string; status: string }>`
            SELECT problem_id, status FROM learning_problems WHERE thread_id = ${threadId}
          `.pipe(Effect.mapError(dbError("Could not read the problems.")));
          const awaiting = existing.find((row) => row.status === "submitted");
          if (awaiting !== undefined)
            return yield* fail(
              `The learner's work on problem ${awaiting.problem_id} is waiting for your verdict. Call conclude_problem first.`,
            );
          if (
            draft.retestOf !== undefined &&
            !existing.some((row) => row.problem_id === draft.retestOf)
          )
            return yield* fail(`retestOf "${draft.retestOf}" is not a problem in this session.`);
          const lifecycle = yield* loadLifecycle().pipe(
            Effect.mapError(dbError("Could not read the knowledge graph.")),
          );
          const named = [...new Set(draft.targets.map((target) => target.trim()))];
          const names = new Map(
            (yield* sql<{ proposition_id: string; name: string }>`
              SELECT proposition_id, name FROM learning_propositions
              WHERE proposition_id IN ${sql.in([...new Set([...named, ...named.map(lifecycle.canonical)])])}
            `.pipe(Effect.mapError(dbError("Could not read the knowledge graph.")))).map((row) => [
              row.proposition_id,
              row.name,
            ]),
          );
          // A merged-away idea is practised as its survivor; a deleted one only by its name.
          const targets = draft.targets.map((target) => {
            const id = target.trim();
            const name = names.get(id);
            if (name === undefined || !lifecycle.isLive(id))
              return { name: name ?? id, propositionId: null };
            const survivor = lifecycle.canonical(id);
            return { name: names.get(survivor) ?? name, propositionId: survivor };
          });
          const problemId = yield* newId("prob");
          const createdAt = yield* nowIso;
          const created =
            draft.workspace === undefined
              ? null
              : yield* createWorkspace(
                  threadId,
                  problemId,
                  draft.workspace.name ?? targets[0]!.name,
                  draft.workspace,
                );
          const canvasFolder =
            draft.canvas === undefined
              ? null
              : yield* createPracticeFolder(threadId, problemId, targets[0]!.name, []);
          const createdLab =
            draft.lab === undefined
              ? null
              : yield* Effect.gen(function* () {
                  const attachmentId = createAttachmentId(threadId, "html");
                  const filePath =
                    attachmentId === null
                      ? null
                      : resolveAttachmentRelativePath({
                          attachmentsDir: serverConfig.attachmentsDir,
                          relativePath: `${attachmentId}.html`,
                        });
                  if (attachmentId === null || filePath === null)
                    return yield* fail("Could not allocate an attachment for the interactive lab.");
                  yield* fileSystem
                    .makeDirectory(serverConfig.attachmentsDir, { recursive: true })
                    .pipe(Effect.mapError(dbError("Could not store the interactive lab.")));
                  yield* fileSystem
                    .writeFileString(filePath, injectHtmlRenderBootstrap(draft.lab!.html))
                    .pipe(Effect.mapError(dbError("Could not store the interactive lab.")));
                  return {
                    filePath,
                    view: {
                      title:
                        draft.lab!.title.trim().slice(0, HTML_RENDER_MAX_TITLE_LENGTH) || "Lab",
                      attachmentId,
                      height: clampHtmlRenderHeight(draft.lab!.height),
                      ...(draft.lab!.goal?.trim() ? { goal: draft.lab!.goal.trim() } : {}),
                    },
                  };
                });
          const createdFolder = created?.absolute ?? canvasFolder?.absolute ?? null;
          const { replaced, preloaded } = yield* sql
            .withTransaction(
              Effect.gen(function* () {
                const preload = draft.preload === true && (yield* hasActiveCard(threadId));
                const replaced = preload ? false : yield* skipOpenItems(threadId);
                const rowCreatedAt = preload
                  ? yield* nextQueuedCreatedAt(threadId, createdAt)
                  : createdAt;
                yield* sql`INSERT INTO learning_problems ${sql.insert({
                  problem_id: problemId,
                  thread_id: threadId,
                  mode: draft.mode,
                  statement: draft.statement.trim(),
                  parts_json:
                    draft.parts === undefined || draft.parts.length === 0
                      ? null
                      : encodeStrings(draft.parts.map((part) => part.trim())),
                  targets_json: encodeTargets(targets),
                  model_solution: draft.modelSolution.trim(),
                  hints_json: encodeStrings(draft.hints.map((hint) => hint.trim())),
                  hints_used: 0,
                  retest_of: draft.retestOf ?? null,
                  plan_node_id: draft.planNodeId ?? null,
                  status: preload ? "queued" : "open",
                  attempt_json: null,
                  conclusion_json: null,
                  workspace_json: created === null ? null : encodeWorkspace(created.workspace),
                  match_json:
                    draft.match === undefined
                      ? null
                      : encodeMatch(shuffleMatch(draft.match, problemId)),
                  canvas_json:
                    draft.canvas === undefined || canvasFolder === null
                      ? null
                      : encodeCanvas({
                          ...draft.canvas,
                          elements: draft.canvas.elements ?? [],
                          sketch: `${canvasFolder.folder}/sketch.excalidraw`,
                        }),
                  lab_json: createdLab === null ? null : encodeLab(createdLab.view),
                  faded_json:
                    draft.faded === undefined
                      ? null
                      : encodeFaded(
                          draft.faded.map((step) =>
                            step.kind === "given"
                              ? {
                                  kind: "given" as const,
                                  ...(step.label?.trim() ? { label: step.label.trim() } : {}),
                                  content: step.content.trim(),
                                  ...(step.reason?.trim() ? { reason: step.reason.trim() } : {}),
                                }
                              : {
                                  kind: "blank" as const,
                                  ...(step.label?.trim() ? { label: step.label.trim() } : {}),
                                  prompt: step.prompt.trim(),
                                  ...(step.expected?.trim()
                                    ? { expected: step.expected.trim() }
                                    : {}),
                                },
                          ),
                        ),
                  critique_json:
                    draft.critique === undefined
                      ? null
                      : encodeCritique({
                          steps: draft.critique.steps.map((step) => ({
                            ...(step.label?.trim() ? { label: step.label.trim() } : {}),
                            content: step.content.trim(),
                          })),
                          flawedSteps: [...draft.critique.flawedSteps].toSorted((a, b) => a - b),
                          ...(draft.critique.allowMultiple === true ? { allowMultiple: true } : {}),
                        }),
                  created_at: rowCreatedAt,
                })}`;
                return { replaced, preloaded: preload };
              }),
            )
            .pipe(
              Effect.mapError(dbError("Could not save the problem.")),
              Effect.onError(() =>
                Effect.all(
                  [
                    createdFolder === null
                      ? Effect.void
                      : fileSystem.remove(createdFolder, { recursive: true }).pipe(Effect.ignore),
                    createdLab === null
                      ? Effect.void
                      : fileSystem.remove(createdLab.filePath, { force: true }).pipe(Effect.ignore),
                  ],
                  { discard: true },
                ),
              ),
            );
          yield* changed(threadId);
          if (!preloaded) yield* followStep(threadId, plan, draft.planNodeId);
          return { problemId, note, replaced, preloaded };
        }),
      );
    });

    const revealHint: LearningService["Service"]["revealHint"] = Effect.fn(
      "LearningService.revealHint",
    )(function* (input) {
      const revealed = yield* sql<ProblemRow>`
        UPDATE learning_problems SET hints_used = hints_used + 1
        WHERE problem_id = ${input.problemId} AND thread_id = ${input.threadId} AND status = 'open'
          AND hints_used < json_array_length(hints_json)
        RETURNING *
      `.pipe(Effect.mapError(dbError("Could not reveal the hint.")));
      const row = revealed[0];
      if (row === undefined) {
        const current = yield* readProblem(input.threadId, input.problemId);
        return yield* fail(
          current.status === "open"
            ? "There are no more hints."
            : "That problem was already submitted or replaced.",
        );
      }
      yield* changed(input.threadId);
      return { problem: problemView(row) };
    });

    const unconcludable = (status: string) =>
      status === "open"
        ? "The learner has not submitted their work yet. Wait for it before concluding."
        : status === "concluded"
          ? "That problem is already concluded."
          : "That problem was replaced before the learner submitted it.";

    /**
     * Concludes a problem that still has status `from`, and moves each proposition target's
     * review, in one transaction; the tutor's verdict and the app's grade both land here. The
     * app's grade claims an open problem with the learner's attempt. Undefined when not claimed.
     */
    // A topic that cannot be settled now settles on the next check; the work still goes through.
    const quietly = <A, E, R>(settling: Effect.Effect<A | undefined, E, R>) =>
      settling.pipe(
        Effect.catchCause((cause) =>
          Effect.logWarning("Could not settle the lesson's topic.", cause).pipe(
            Effect.as(undefined),
          ),
        ),
      );
    /** Settles the lesson's topic now, for a reply the tutor reads at once. */
    const topicNote = (threadId: ThreadId) =>
      quietly(
        topicSettlement(threadId).pipe(
          Effect.flatMap((settled) =>
            settled === undefined ? Effect.undefined : Effect.as(settled.apply, settled.note),
          ),
        ),
      );

    const settleProblem = Effect.fn("LearningService.settleProblem")(function* (
      threadId: ThreadId,
      problemId: string,
      conclusion: LearningProblemConclusion,
      claim:
        | { readonly from: "submitted" }
        | { readonly from: "open"; readonly attempt: LearningProblemAttempt },
    ) {
      const settled = yield* sql
        .withTransaction(
          Effect.gen(function* () {
            const rows =
              claim.from === "open"
                ? yield* sql<ProblemRow>`
                    UPDATE learning_problems SET status = 'concluded',
                      attempt_json = ${encodeAttempt(claim.attempt)},
                      conclusion_json = ${encodeConclusion(conclusion)}
                    WHERE problem_id = ${problemId} AND thread_id = ${threadId} AND status = 'open'
                    RETURNING *
                  `
                : yield* sql<ProblemRow>`
                    UPDATE learning_problems SET status = 'concluded', conclusion_json = ${encodeConclusion(conclusion)}
                    WHERE problem_id = ${problemId} AND thread_id = ${threadId} AND status = 'submitted'
                    RETURNING *
                  `;
            const row = rows[0];
            if (row === undefined) return undefined;
            // A problem posed before a merge practises the survivor, once; a deleted idea still
            // counts as a target but keeps no review.
            const lifecycle = yield* loadLifecycle();
            const targets = decodeTargets(row.targets_json);
            const propositionIds = [
              ...new Set(
                targets.flatMap((target) =>
                  target.propositionId === null || !lifecycle.isLive(target.propositionId)
                    ? []
                    : [lifecycle.canonical(target.propositionId)],
                ),
              ),
            ];
            // Name-only targets count too: a miss on a problem with one is not the proposition's alone.
            const targetCount = new Set(
              targets.map((target) =>
                target.propositionId === null
                  ? `name:${target.name}`
                  : lifecycle.canonical(target.propositionId),
              ),
            ).size;
            const failedSet = new Set(conclusion.failedTargets?.map(lifecycle.canonical));
            const { cadence, reviews } = yield* reviewsOf(propositionIds, lifecycle);
            for (const { row: current, createdAt, view } of reviews) {
              const next = nextReview({
                row: current,
                createdAt,
                due: view.due,
                outcome: conclusion.outcome,
                hintsUsed: row.hints_used,
                isRetest: row.retest_of !== null,
                // A match is picked, not produced: it holds a due review and never raises stability.
                recognition: row.match_json !== null,
                targetCount,
                failedTarget:
                  failedSet.size === 0
                    ? undefined
                    : failedSet.has(view.propositionId)
                      ? "failed"
                      : "unlisted",
                cadence,
                now: conclusion.concludedAt,
              });
              if (next !== null) yield* saveReview(view.propositionId, next);
            }
            // FIRe: a clean produced solve fractionally reinforces ancestor premises along derivation chains.
            const boostedIds: Array<string> = [];
            if (
              conclusion.outcome === "solved" &&
              row.hints_used === 0 &&
              row.retest_of === null &&
              row.match_json === null &&
              propositionIds.length > 0
            ) {
              const chains = canonicalChains(
                (yield* sql<ChainRow>`SELECT * FROM learning_chains ORDER BY created_at`).map(
                  chainView,
                ),
                lifecycle,
              );
              const credits = implicitCreditTargets(propositionIds, chains);
              if (credits.length > 0) {
                const creditById = new Map(
                  credits.map((entry) => [entry.propositionId, entry.weight]),
                );
                const ancestors = yield* reviewsOf(
                  credits.map((entry) => entry.propositionId),
                  lifecycle,
                );
                for (const { row: current, createdAt, view } of ancestors.reviews) {
                  const weight = creditById.get(view.propositionId);
                  if (weight === undefined) continue;
                  const boosted = applyImplicitReview({
                    row: current,
                    createdAt,
                    weight,
                    cadence,
                    now: conclusion.concludedAt,
                  });
                  if (boosted !== null) {
                    yield* saveReview(view.propositionId, boosted);
                    boostedIds.push(view.propositionId);
                  }
                }
              }
            }
            // Leave another open exercise's queue untouched if a newer card already opened.
            const otherOpen = yield* hasOpenCard(threadId);
            const promoted = otherOpen
              ? undefined
              : conclusion.outcome === "solved" && !conclusion.retest
                ? yield* promoteNextQueued(threadId)
                : yield* skipQueuedItems(threadId).pipe(Effect.as(undefined));
            return { row, boostedIds, promoted };
          }),
        )
        .pipe(Effect.mapError(dbError("Could not save the verdict.")));
      if (settled !== undefined) {
        yield* followPromoted(threadId, settled.promoted);
        yield* ideasChanged(
          [
            ...decodeTargets(settled.row.targets_json).flatMap((target) =>
              target.propositionId === null ? [] : [target.propositionId],
            ),
            ...settled.boostedIds,
          ],
          [threadId],
        );
      }
      return settled === undefined ? undefined : { row: settled.row, promoted: settled.promoted };
    });

    /** The summary of a canvas problem's drawing, or why there is nothing to hand in. */
    const readDrawing = Effect.fn("LearningService.readDrawing")(function* (
      threadId: ThreadId,
      canvas: LearningProblemCanvasView,
    ) {
      const nothing = {
        problem: "There is nothing to grade yet: draw your answer on the canvas first.",
      } as const;
      const root = yield* sessionRoot(threadId);
      const file = path.join(root, ...canvas.sketch.split("/"));
      // Only the sketch file itself counts: a link or `..` could lead out of the session folder.
      const real = yield* Effect.all([fileSystem.realPath(root), fileSystem.realPath(file)]).pipe(
        Effect.option,
      );
      if (
        Option.isNone(real) ||
        !real.value[1].startsWith(real.value[0] + path.sep) ||
        real.value[1] !== path.join(real.value[0], ...canvas.sketch.split("/"))
      )
        return nothing;
      const info = yield* fileSystem.stat(file).pipe(Effect.option);
      if (Option.isNone(info) || info.value.type !== "File") return nothing;
      if (Number(info.value.size) > LEARNING_MAX_CANVAS_SCENE_BYTES)
        return {
          problem: "Your drawing is over 1 MB, too large to send. Remove an image and try again.",
          tooLarge: true,
        } as const;
      const scene = Option.flatMap(
        yield* fileSystem.readFileString(file).pipe(Effect.option),
        decodeJson,
      );
      const summary = Option.isNone(scene) ? null : summarizeCanvasScene(scene.value, canvas);
      return summary === null || !summary.changed ? nothing : { summary: summary.text };
    });

    /**
     * What the tutor is told of a canvas problem's drawing, and the picture to claim for it. A
     * give-up is never refused: it sends what there is, without a picture that cannot be used.
     */
    const prepareDrawing = Effect.fn("LearningService.prepareDrawing")(function* (
      input: LearningSubmitSolutionInput,
      canvas: LearningProblemCanvasView,
    ) {
      const image = freshPng(input.canvasImage);
      if (!input.gaveUp && image === undefined)
        return yield* fail("Send the drawing as a new PNG upload.");
      const drawing = yield* readDrawing(input.threadId, canvas);
      if ("summary" in drawing) return { report: { summary: drawing.summary }, image };
      if (!input.gaveUp) return yield* fail(drawing.problem);
      return "tooLarge" in drawing
        ? { report: { tooLarge: true } as const, image }
        : { report: undefined, image: undefined };
    });

    /** Claims a picture of the learner's work; with no `missing` it goes on without one it cannot. */
    const claimPicture = Effect.fn("LearningService.claimPicture")(function* (
      threadId: ThreadId,
      image: ChatImageAttachment,
      missing: string | undefined,
    ) {
      const claim = AttachmentClaims.claimPendingAttachments({
        threadId,
        attachments: [image],
      }).pipe(Effect.provide(claimContext));
      const claimed =
        missing === undefined
          ? Option.getOrUndefined(yield* Effect.option(claim))
          : yield* claim.pipe(Effect.mapError((error) => fail(missing, error)));
      const picture = claimed?.attachments[0];
      return claimed === undefined || !isImageAttachment(picture)
        ? undefined
        : { claimed, picture };
    });

    /**
     * Hands the learner's work to the tutor with its picture. The picture is claimed before `save`
     * moves the row, and let go when the save fails, another hand-in moved it first, or the send
     * fails before the tutor could hold it; a failed send moves the row back with `reopen`.
     */
    const handIn = Effect.fn("LearningService.handIn")(function* <Saved>(work: {
      readonly threadId: ThreadId;
      readonly idPrefix: string;
      readonly picture: Effect.Effect<
        | {
            readonly claimed: AttachmentClaims.ClaimedAttachments;
            readonly picture: ChatImageAttachment;
          }
        | undefined,
        LearningError
      >;
      /** Moves the row; undefined when another hand-in moved it first. */
      readonly save: (
        picture: ChatImageAttachment | undefined,
      ) => Effect.Effect<Saved | undefined, LearningError>;
      readonly taken: string;
      readonly reopen: Effect.Effect<void>;
      readonly message: (saved: Saved) => Effect.Effect<string, LearningError>;
    }) {
      // Claim to save cannot be interrupted, or a claimed copy could be left that nothing releases.
      // An interrupt that arrives meanwhile lands before the send, which reopens and releases.
      return yield* Effect.uninterruptibleMask((restore) =>
        Effect.gen(function* () {
          const picture = yield* work.picture;
          const release = picture === undefined ? Effect.void : releaseClaims(picture.claimed);
          const saved = yield* work.save(picture?.picture).pipe(Effect.onError(() => release));
          if (saved === undefined) {
            yield* release;
            return yield* fail(work.taken);
          }
          let dispatching = false;
          yield* restore(
            Effect.gen(function* () {
              const text = yield* work.message(saved).pipe(Effect.tapError(() => release));
              dispatching = true;
              yield* sendToTutor(work.threadId, work.idPrefix, text, picture?.claimed);
            }),
          ).pipe(
            // Interrupted, it reopens so the learner hands it in again. Once the send has started
            // the tutor may already hold the picture, so the copy is released only before that.
            Effect.onError((cause) =>
              Cause.hasInterruptsOnly(cause) && !dispatching
                ? Effect.andThen(work.reopen, release)
                : work.reopen,
            ),
          );
          return saved;
        }),
      );
    });

    const submitSolution: LearningService["Service"]["submitSolution"] = Effect.fn(
      "LearningService.submitSolution",
    )(function* (input) {
      const current = yield* readProblem(input.threadId, input.problemId);
      if (current.status !== "open")
        return yield* fail("That problem was already submitted or replaced.");
      const stored = storedProblem(current);
      const { workspace, parts, match, lab, faded, critique } = stored;
      const fadedBlankCount =
        faded === undefined || faded === null
          ? 0
          : faded.filter((step) => step.kind === "blank").length;
      const problem = solutionProblem(input, {
        hasWorkspace: workspace !== null,
        hasCanvas: stored.canvas !== null,
        hasLab: lab !== undefined && lab !== null,
        fadedBlankCount,
        critique:
          critique === undefined || critique === null
            ? null
            : { stepCount: critique.steps.length, allowMultiple: critique.allowMultiple === true },
        partCount: parts.length,
        match:
          match === null
            ? null
            : { optionCount: match.options.length, itemCount: match.items.length },
      });
      if (problem !== undefined) return yield* fail(problem);
      if (match !== null) {
        const attempt: LearningProblemAttempt = {
          ...(input.picks === undefined || input.gaveUp ? {} : { picks: [...input.picks] }),
          gaveUp: input.gaveUp,
          submittedAt: yield* nowIso,
        };
        // Graded on the ideas as they are now, so two targets merged into one count once.
        const lifecycle = yield* loadLifecycle().pipe(
          Effect.mapError(dbError("Could not read the knowledge graph.")),
        );
        const graded = gradeMatch(
          {
            ...match,
            items: match.items.map((item) =>
              item.target === undefined
                ? item
                : { ...item, target: lifecycle.canonical(item.target) },
            ),
          },
          stored.targets.map((target) =>
            target.propositionId === null
              ? target
              : { ...target, propositionId: lifecycle.canonical(target.propositionId) },
          ),
          attempt,
        );
        const settledMatch = yield* threadWriteLock.withLock(
          input.threadId,
          settleProblem(
            input.threadId,
            input.problemId,
            {
              outcome: graded.outcome,
              verdict: graded.verdict,
              retest: false,
              ...(graded.failedTargets.length === 0 ? {} : { failedTargets: graded.failedTargets }),
              concludedAt: attempt.submittedAt,
            },
            { from: "open", attempt },
          ),
        );
        // Two submits can race; only the one that graded it tells the tutor.
        if (settledMatch === undefined)
          return yield* fail("That problem was already submitted or replaced.");
        const { row, promoted } = settledMatch;
        // The grade stands when the send fails, so the card shows it and the tutor is not told.
        yield* Effect.gen(function* () {
          const [problem] = yield* withCurrentTargets([storedProblem(row)]);
          const settlement = yield* quietly(topicSettlement(input.threadId));
          const combinedNote = [settlement?.note, promotedTutorNote(promoted)]
            .filter((note): note is string => note !== undefined)
            .join("\n");
          yield* sendToTutor(
            input.threadId,
            "learning-solution",
            withNote(
              formatSolutionMessage(problem!, attempt, row.hints_used),
              combinedNote.length > 0 ? combinedNote : undefined,
            ),
          );
          // Unsent, the topic settles with the next result the tutor does hear.
          if (settlement !== undefined) yield* quietly(settlement.apply);
        }).pipe(
          Effect.ignore({ log: true, message: "Could not send a match result to the tutor." }),
        );
        return { problem: problemView(row) };
      }
      const checkCommand = workspace?.checkCommand ?? null;
      const check =
        workspace === null || checkCommand === null || input.gaveUp
          ? undefined
          : yield* runWorkspaceCheck(input.threadId, input.problemId, {
              ...workspace,
              checkCommand,
            });
      const drawing =
        stored.canvas === null ? undefined : yield* prepareDrawing(input, stored.canvas);
      const submittedAt = yield* nowIso;
      const { row } = yield* threadWriteLock.withLock(
        input.threadId,
        handIn({
          threadId: input.threadId,
          idPrefix: "learning-solution",
          picture:
            drawing?.image === undefined
              ? Effect.undefined
              : claimPicture(
                  input.threadId,
                  drawing.image,
                  input.gaveUp
                    ? undefined
                    : "The picture of your drawing did not arrive. Submit it again.",
                ),
          save: (picture) => {
            const critiqueSteps =
              critique === undefined || critique === null || input.gaveUp
                ? undefined
                : [...new Set(input.critiqueSteps ?? [])].toSorted((a, b) => a - b);
            const attempt: LearningProblemAttempt = {
              ...(parts.length > 0
                ? { answers: parts.map((_, index) => input.answers?.[index]?.trim() ?? "") }
                : fadedBlankCount > 0
                  ? {
                      fadedAnswers: Array.from(
                        { length: fadedBlankCount },
                        (_, index) => input.fadedAnswers?.[index]?.trim() ?? "",
                      ),
                    }
                  : input.text?.trim()
                    ? { text: input.text.trim() }
                    : {}),
              ...(lab !== undefined && lab !== null && input.lab !== undefined
                ? { lab: input.lab }
                : {}),
              ...(critique !== undefined && critique !== null
                ? {
                    ...(critiqueSteps === undefined ? {} : { critiqueSteps }),
                    critiqueCorrect: gradeCritique(critique, critiqueSteps, input.gaveUp),
                  }
                : {}),
              ...(check === undefined
                ? {}
                : { check: { exitCode: check.exitCode, timedOut: check.timedOut } }),
              ...(picture === undefined ? {} : { drawing: picture }),
              gaveUp: input.gaveUp,
              submittedAt,
            };
            // Two submits can race; only the one that flipped the row sends the message.
            return sql<ProblemRow>`
              UPDATE learning_problems SET status = 'submitted', attempt_json = ${encodeAttempt(attempt)}
              WHERE problem_id = ${input.problemId} AND thread_id = ${input.threadId} AND status = 'open'
              RETURNING *
            `.pipe(
              Effect.mapError(dbError("Could not save your work.")),
              Effect.map(([row]) => (row === undefined ? undefined : { row, attempt })),
            );
          },
          taken: "That problem was already submitted or replaced.",
          reopen: sql`
            UPDATE learning_problems SET status = 'open', attempt_json = NULL
            WHERE problem_id = ${input.problemId} AND status = 'submitted'
          `.pipe(Effect.ignore),
          message: ({ row, attempt }) =>
            withCurrentTargets([storedProblem(row)]).pipe(
              Effect.mapError(dbError("Could not send it to the tutor.")),
              Effect.map(([problem]) =>
                formatSolutionMessage(problem!, attempt, row.hints_used, {
                  check,
                  drawing: drawing?.report,
                }),
              ),
            ),
        }),
      );
      yield* changed(input.threadId);
      return { problem: problemView(row) };
    });

    const runCheck: LearningService["Service"]["runCheck"] = Effect.fn("LearningService.runCheck")(
      function* (input) {
        const { workspace } = storedProblem(yield* readProblem(input.threadId, input.problemId));
        const checkCommand = workspace?.checkCommand ?? null;
        if (workspace === null || checkCommand === null)
          return yield* fail("This problem has no check to run.");
        return yield* runWorkspaceCheck(input.threadId, input.problemId, {
          ...workspace,
          checkCommand,
        });
      },
    );

    const practiceFolder: LearningService["Service"]["practiceFolder"] = Effect.fn(
      "LearningService.practiceFolder",
    )(function* (input) {
      const { workspace, canvas } = storedProblem(
        yield* readProblem(input.threadId, input.problemId),
      );
      if (canvas !== null) {
        // The folder the sketch is saved in, made when the problem was posed.
        const folder = canvas.sketch.split("/").slice(0, -1).join("/");
        const absolute = path.join(yield* sessionRoot(input.threadId), ...folder.split("/"));
        return (yield* fileSystem.exists(absolute).pipe(Effect.orElseSucceed(() => false)))
          ? absolute
          : yield* fail(`The practice folder ${folder} is gone.`);
      }
      if (workspace === null) return yield* fail("This problem has no practice folder.");
      const folder = yield* existingWorkspaceFolder(input.threadId, workspace);
      if (folder === null) return yield* fail(`The practice folder ${workspace.folder} is gone.`);
      if (workspaceUsesPython(workspace)) yield* runtimes.warmPython;
      return folder;
    });

    const concludeProblem: LearningService["Service"]["concludeProblem"] = Effect.fn(
      "LearningService.concludeProblem",
    )(function* (threadId, input) {
      const current = yield* readProblem(threadId, input.problemId);
      const problem = conclusionProblem({ ...input, appGraded: current.match_json !== null });
      if (problem !== undefined) return yield* fail(problem);
      // Targets never change after the problem is posed, so these checks need no transaction.
      if (current.status !== "submitted") return yield* fail(unconcludable(current.status));
      const failedTargets = [...new Set(input.failedTargets?.map((id) => id.trim()))];
      if (failedTargets.length > 0) {
        const validIds = [
          ...new Set(
            decodeTargets(current.targets_json).flatMap((target) =>
              target.propositionId === null ? [] : [target.propositionId],
            ),
          ),
        ];
        // The ids the tutor was given stay valid after a merge, and so do their survivors'.
        const lifecycle = yield* loadLifecycle().pipe(
          Effect.mapError(dbError("Could not read the knowledge graph.")),
        );
        const unknown = failedTargets.find(
          (id) =>
            !validIds.some(
              (valid) => valid === id || lifecycle.canonical(valid) === lifecycle.canonical(id),
            ),
        );
        if (unknown !== undefined)
          return yield* fail(
            validIds.length === 0
              ? `failedTargets "${unknown}" is not valid: this problem has no proposition targets.`
              : `failedTargets "${unknown}" is not a proposition target of this problem. Valid target ids: ${validIds.join(", ")}.`,
          );
      }
      const settled = yield* threadWriteLock.withLock(
        threadId,
        settleProblem(
          threadId,
          input.problemId,
          {
            outcome: input.outcome,
            verdict: input.verdict.trim(),
            ...(input.missType === undefined ? {} : { missType: input.missType }),
            retest: input.retest,
            ...(failedTargets.length === 0 ? {} : { failedTargets }),
            concludedAt: yield* nowIso,
          },
          { from: "submitted" },
        ),
      );
      if (settled === undefined)
        return yield* fail(unconcludable((yield* readProblem(threadId, input.problemId)).status));
      const note = [yield* topicNote(threadId), promotedTutorNote(settled.promoted)]
        .filter((part): part is string => part !== undefined)
        .join("\n");
      return note.length === 0 ? {} : { note };
    });

    const poseSequence: LearningService["Service"]["poseSequence"] = Effect.fn(
      "LearningService.poseSequence",
    )(function* (threadId, draft) {
      return yield* threadWriteLock.withLock(
        threadId,
        Effect.gen(function* () {
          const plan = yield* readPlan(threadId).pipe(
            Effect.mapError(dbError("Could not read the plan.")),
          );
          const problem = sequenceDraftProblem(
            draft,
            plan === null ? null : new Set(plan.nodes.map((node) => node.id)),
            yield* sessionMode(threadId),
          );
          if (problem !== undefined) return yield* fail(problem);
          const lifecycle = yield* loadLifecycle().pipe(
            Effect.mapError(dbError("Could not read the knowledge graph.")),
          );
          const named = [...new Set(draft.targets.map((target) => target.trim()))];
          const names = new Map(
            (yield* sql<{ proposition_id: string; name: string }>`
              SELECT proposition_id, name FROM learning_propositions
              WHERE proposition_id IN ${sql.in([...new Set([...named, ...named.map(lifecycle.canonical)])])}
            `.pipe(Effect.mapError(dbError("Could not read the knowledge graph.")))).map((row) => [
              row.proposition_id,
              row.name,
            ]),
          );
          const targets = draft.targets.map((target) => {
            const id = target.trim();
            const name = names.get(id);
            if (name === undefined || !lifecycle.isLive(id))
              return { name: name ?? id, propositionId: null };
            const survivor = lifecycle.canonical(id);
            return { name: names.get(survivor) ?? name, propositionId: survivor };
          });
          const sequenceId = yield* newId("seq");
          const createdAt = yield* nowIso;
          const compiled = compileSequenceBeats(draft.beats, sequenceId);
          const { replaced, preloaded } = yield* sql
            .withTransaction(
              Effect.gen(function* () {
                const preload = draft.preload === true && (yield* hasActiveCard(threadId));
                const replaced = preload ? false : yield* skipOpenItems(threadId);
                const rowCreatedAt = preload
                  ? yield* nextQueuedCreatedAt(threadId, createdAt)
                  : createdAt;
                yield* sql`INSERT INTO learning_sequences ${sql.insert({
                  sequence_id: sequenceId,
                  thread_id: threadId,
                  title: draft.title.trim(),
                  plan_node_id: draft.planNodeId ?? null,
                  targets_json: encodeTargets(targets),
                  beats_json: encodeSequenceBeats(compiled),
                  status: preload ? "queued" : "open",
                  results_json: null,
                  paused_at_beat: null,
                  completed_at: null,
                  created_at: rowCreatedAt,
                })}`;
                return { replaced, preloaded: preload };
              }),
            )
            .pipe(Effect.mapError(dbError("Could not save the sequence.")));
          yield* changed(threadId);
          if (!preloaded) yield* followStep(threadId, plan, draft.planNodeId);
          return { sequenceId, replaced, preloaded };
        }),
      );
    });

    const submitSequence: LearningService["Service"]["submitSequence"] = Effect.fn(
      "LearningService.submitSequence",
    )(function* (input) {
      const existing = yield* sql<SequenceRow>`
        SELECT * FROM learning_sequences WHERE sequence_id = ${input.sequenceId} AND thread_id = ${input.threadId}
      `.pipe(Effect.mapError(dbError("Could not read the sequence.")));
      const row = existing[0];
      if (row === undefined) return yield* fail("That sequence does not exist in this session.");
      if (row.status !== "open")
        return yield* fail("That sequence was already finished or replaced.");
      const view = sequenceView(row);
      const pausedAtBeat = input.pausedAtBeat ?? null;
      const validation = sequenceSubmissionProblem(input.results, view.beats.length, pausedAtBeat);
      if (validation !== undefined) return yield* fail(validation);

      const completedAt = yield* nowIso;
      const status = pausedAtBeat !== null ? "paused" : "completed";
      const settled = yield* threadWriteLock.withLock(
        input.threadId,
        sql
          .withTransaction(
            Effect.gen(function* () {
              const updated = yield* sql<SequenceRow>`
                UPDATE learning_sequences
                SET status = ${status},
                    results_json = ${encodeSequenceResults(input.results)},
                    paused_at_beat = ${pausedAtBeat},
                    completed_at = ${completedAt}
                WHERE sequence_id = ${input.sequenceId} AND thread_id = ${input.threadId} AND status = 'open'
                RETURNING *
              `;
              const nextRow = updated[0];
              if (nextRow === undefined) return undefined;

              // Update FSRS + FIRe when a completed sequence cleanly verifies targets.
              const lifecycle = yield* loadLifecycle();
              const propositionIds = [
                ...new Set(
                  view.targets.flatMap((target) =>
                    target.propositionId === null || !lifecycle.isLive(target.propositionId)
                      ? []
                      : [lifecycle.canonical(target.propositionId)],
                  ),
                ),
              ];
              const boostedIds: Array<string> = [];
              if (status === "completed" && propositionIds.length > 0 && input.results.length > 0) {
                const allPassed = input.results.every((r) => r.passed && r.attempts <= 1);
                const anyMissed = input.results.some((r) => !r.passed);
                const outcome: LearningProblemOutcome = allPassed
                  ? "solved"
                  : anyMissed
                    ? "partial"
                    : "solved";
                const { cadence, reviews } = yield* reviewsOf(propositionIds, lifecycle);
                for (const { row: current, createdAt, view: review } of reviews) {
                  const next = nextReview({
                    row: current,
                    createdAt,
                    due: review.due,
                    outcome,
                    hintsUsed: 0,
                    isRetest: false,
                    recognition: false,
                    targetCount: propositionIds.length,
                    cadence,
                    now: completedAt,
                  });
                  if (next !== null) yield* saveReview(review.propositionId, next);
                }
                if (allPassed) {
                  const chains = canonicalChains(
                    (yield* sql<ChainRow>`SELECT * FROM learning_chains ORDER BY created_at`).map(
                      chainView,
                    ),
                    lifecycle,
                  );
                  const credits = implicitCreditTargets(propositionIds, chains);
                  if (credits.length > 0) {
                    const creditById = new Map(
                      credits.map((entry) => [entry.propositionId, entry.weight]),
                    );
                    const ancestors = yield* reviewsOf(
                      credits.map((entry) => entry.propositionId),
                      lifecycle,
                    );
                    for (const { row: current, createdAt, view: anc } of ancestors.reviews) {
                      const weight = creditById.get(anc.propositionId);
                      if (weight === undefined) continue;
                      const boosted = applyImplicitReview({
                        row: current,
                        createdAt,
                        weight,
                        cadence,
                        now: completedAt,
                      });
                      if (boosted !== null) {
                        yield* saveReview(anc.propositionId, boosted);
                        boostedIds.push(anc.propositionId);
                      }
                    }
                  }
                }
              }
              const cleanPass =
                status === "completed" &&
                input.results.length === view.beats.length &&
                input.results.every((r) => r.passed);
              const promoted = cleanPass
                ? yield* promoteNextQueued(input.threadId)
                : yield* skipQueuedItems(input.threadId).pipe(Effect.as(undefined));
              return { nextRow, boostedIds, propositionIds, promoted };
            }),
          )
          .pipe(
            Effect.mapError(dbError("Could not save the sequence results.")),
            Effect.tap((result) =>
              result === undefined ? Effect.void : followPromoted(input.threadId, result.promoted),
            ),
          ),
      );
      if (settled === undefined)
        return yield* fail("That sequence was already finished or replaced.");

      yield* ideasChanged([...settled.propositionIds, ...settled.boostedIds], [input.threadId]);
      const byBeat = (results: ReadonlyArray<LearningSequenceBeatResult>) =>
        results.toSorted((a, b) => a.beatIndex - b.beatIndex);
      // Placement beats are built to be missed, so the pace counts sequences posed since the plan
      // began. It is advice, so a failed read skips it.
      const plan = yield* readPlan(input.threadId).pipe(Effect.orElseSucceed(() => null));
      const paceSince = plan === null ? undefined : (plan.since ?? "");
      const earlier = yield* sql<{ readonly results_json: string }>`
        SELECT results_json FROM learning_sequences
        WHERE thread_id = ${input.threadId} AND sequence_id != ${input.sequenceId}
          AND results_json IS NOT NULL AND created_at >= ${paceSince ?? ""}
        ORDER BY completed_at, created_at
      `.pipe(
        Effect.map((rows) =>
          rows.flatMap((row) =>
            byBeat(Option.getOrElse(decodeSequenceResults(row.results_json), () => [])),
          ),
        ),
        Effect.orElseSucceed(() => []),
      );
      const [currentSeq] = yield* withCurrentTargets([sequenceView(settled.nextRow)]).pipe(
        Effect.mapError(dbError("Could not read updated sequence targets.")),
      );
      yield* sendToTutor(
        input.threadId,
        "learning-sequence",
        withNote(
          formatSequenceMessage({
            id: currentSeq!.id,
            title: currentSeq!.title,
            targets: currentSeq!.targets,
            beats: currentSeq!.beats,
            results: input.results,
            pausedAtBeat,
            note: input.note,
            pace:
              paceSince === undefined || row.created_at < paceSince
                ? undefined
                : sequencePaceLine([...earlier, ...byBeat(input.results)]),
          }),
          promotedTutorNote(settled.promoted),
        ),
      ).pipe(Effect.ignore({ log: true, message: "Could not send sequence trace to the tutor." }));
      return { sequence: currentSeq! };
    });

    const pendingProposal = (projectId: ProjectId) =>
      sql<ProposalRow>`
        SELECT * FROM learning_outline_proposals
        WHERE project_id = ${projectId} AND status = 'pending'
        ORDER BY created_at DESC, rowid DESC LIMIT 1
      `.pipe(Effect.map((rows) => (rows[0] === undefined ? null : proposalView(rows[0]))));

    /** How each topic's recorded ideas stand for review, from the lessons filed under it. */
    const topicReviews = Effect.fn("LearningService.topicReviews")(function* (
      projectId: ProjectId,
      topicIds: ReadonlySet<string>,
    ) {
      const topicOf = yield* evidenceTopics(projectId);
      if (topicOf.size === 0) return [];
      const lifecycle = yield* loadLifecycle();
      const sources = (yield* sql<{ proposition_id: string; thread_id: string }>`
        SELECT proposition_id, thread_id FROM learning_proposition_sources
        WHERE thread_id IN ${sql.in([...topicOf.keys()])}
      `).flatMap((source) =>
        lifecycle.isLive(source.proposition_id)
          ? [{ ...source, proposition_id: lifecycle.canonical(source.proposition_id) }]
          : [],
      );
      const { nowMs, reviews } = yield* reviewsOf(
        [...new Set(sources.map((source) => source.proposition_id))],
        lifecycle,
      );
      const freshness = new Map(
        reviews.map(({ row, view, retention }) => [
          view.propositionId,
          reviewFreshness({ row, view, retention, nowMs }),
        ]),
      );
      const byTopic = new Map<string, Set<string>>();
      for (const source of sources) {
        const topicId = topicOf.get(source.thread_id);
        if (topicId === undefined || !topicIds.has(topicId)) continue;
        byTopic.set(topicId, (byTopic.get(topicId) ?? new Set()).add(source.proposition_id));
      }
      return [...byTopic].map(([topicId, ids]) => {
        const states = [...ids].map((id) => freshness.get(id));
        const count = (state: string) => states.filter((entry) => entry === state).length;
        return {
          topicId,
          propositions: ids.size,
          due: count("due"),
          fading: count("fading"),
          untested: count("untested"),
        };
      });
    });

    const getNotebook = Effect.fn("LearningService.getNotebook")(
      function* (projectId: ProjectId) {
        const outline = yield* readOutline(projectId);
        const lessons = yield* lessonLinks(projectId);
        const topicIds = new Set(outline.topics.map((topic) => topic.id));
        const guideRows = yield* sql<FieldGuideRow>`
          SELECT * FROM learning_field_guides WHERE project_id = ${projectId}
          ORDER BY updated_at DESC, rowid DESC
        `;
        return {
          outline,
          lessons: lessons
            .filter((row) => topicIds.has(row.topic_id))
            .map((row) => ({ threadId: row.thread_id as ThreadId, topicId: row.topic_id })),
          proposal: yield* pendingProposal(projectId),
          goal: yield* readGoal(projectId),
          topicReviews: yield* topicReviews(projectId, topicIds),
          fieldGuides: guideRows.map(fieldGuideView),
          mapChange: (yield* readMapChange(projectId))?.view ?? null,
        } satisfies LearningNotebook;
      },
      Effect.mapError(dbError("Could not read the notebook.")),
    );

    const subscribeNotebook: LearningService["Service"]["subscribeNotebook"] = (projectId) =>
      Stream.unwrap(
        Effect.gen(function* () {
          const subscription = yield* PubSub.subscribe(notebookChanges);
          return Stream.concat(
            Stream.fromEffect(getNotebook(projectId)),
            Stream.fromSubscription(subscription).pipe(
              Stream.filter(
                (changedProjectId) => changedProjectId === projectId || changedProjectId === null,
              ),
              Stream.mapEffect(() => getNotebook(projectId)),
            ),
          ).pipe(
            // A change that reaches every notebook leaves most of them as they were.
            Stream.map((view) => ({ view, encoded: JSON.stringify(view) })),
            Stream.changesWith((previous, next) => previous.encoded === next.encoded),
            Stream.map(({ view }) => view),
          );
        }),
      );

    const editOutline: LearningService["Service"]["editOutline"] = Effect.fn(
      "LearningService.editOutline",
    )(function* (input) {
      const outline = yield* changeOutline(input.projectId, input.ops, { strict: true });
      yield* notebookChanged(input.projectId);
      return outline;
    });

    const resolveProposal: LearningService["Service"]["resolveProposal"] = Effect.fn(
      "LearningService.resolveProposal",
    )(function* (input) {
      const rows = yield* sql<ProposalRow>`
        UPDATE learning_outline_proposals SET status = ${input.accept ? "accepted" : "dismissed"}
        WHERE proposal_id = ${input.proposalId} AND status = 'pending'
        RETURNING *
      `.pipe(Effect.mapError(dbError("Could not save your choice.")));
      const row = rows[0];
      if (row === undefined) return yield* fail("That suggestion was already handled or replaced.");
      const proposal = proposalView(row);
      if (input.accept)
        yield* changeOutline(proposal.projectId, proposal.ops, { strict: false }).pipe(
          Effect.onError(() =>
            sql`UPDATE learning_outline_proposals SET status = 'pending' WHERE proposal_id = ${row.proposal_id}`.pipe(
              Effect.ignore,
            ),
          ),
        );
      yield* notebookChanged(proposal.projectId, [proposal.threadId]);
    });

    const sessionMode = (threadId: ThreadId) =>
      readSessionMode(threadId).pipe(
        Effect.map((mode) => mode ?? "lesson"),
        Effect.mapError(dbError("Could not read the session's mode.")),
      );

    const setSessionMode: LearningService["Service"]["setSessionMode"] = Effect.fn(
      "LearningService.setSessionMode",
    )(function* ({ threadId, mode }) {
      const stored = yield* readSessionMode(threadId).pipe(
        Effect.mapError(dbError("Could not read the session's mode.")),
      );
      if (stored !== null)
        return mode === stored
          ? undefined
          : yield* fail(
              `This session is a ${MODE_NAME[stored]}, and a session keeps the mode it started with. Start a new session for a ${MODE_NAME[mode]}.`,
            );
      const shell = yield* threads
        .getThreadShell(threadId)
        .pipe(Effect.mapError(dbError("Could not find the session.")));
      if (shell === null) return yield* fail("Could not find the session.");
      // A session starts with its first turn; one that started with no mode chosen is a lesson.
      if (shell.latestRunId !== null || shell.activeRunId !== null)
        return mode === "lesson"
          ? undefined
          : yield* fail(
              `This session has started as a lesson, and a session keeps the mode it started with. Start a new session for a ${MODE_NAME[mode]}.`,
            );
      yield* sql`
        INSERT INTO learning_sessions (thread_id, mode, created_at)
        VALUES (${threadId}, ${mode}, ${yield* nowIso})
      `.pipe(Effect.mapError(dbError("Could not save the session's mode.")));
      yield* changed(threadId);
    });

    const allowTool: LearningService["Service"]["allowTool"] = Effect.fn(
      "LearningService.allowTool",
    )(function* (threadId, tool) {
      const problem = sessionToolProblem(yield* sessionMode(threadId), tool);
      if (problem !== undefined) return yield* fail(problem);
    });

    const setLessonTopic: LearningService["Service"]["setLessonTopic"] = Effect.fn(
      "LearningService.setLessonTopic",
    )(function* (input) {
      // Starting a lesson links it before the thread exists; an existing one must be in the notebook.
      const shell = yield* threads
        .getThreadShell(input.threadId)
        .pipe(Effect.mapError(dbError("Could not find the session.")));
      if (shell !== null && shell.projectId !== input.projectId)
        return yield* fail("That lesson is in another notebook.");
      if (input.topicId === null) {
        yield* sql`DELETE FROM learning_lesson_topics WHERE thread_id = ${input.threadId}`.pipe(
          Effect.mapError(dbError("Could not change the lesson.")),
        );
      } else {
        const outline = yield* readOutline(input.projectId).pipe(
          Effect.mapError(dbError("Could not read the outline.")),
        );
        if (!outline.topics.some((entry) => entry.id === input.topicId))
          return yield* fail("That topic is no longer in the outline.");
        yield* sql`
          INSERT INTO learning_lesson_topics (thread_id, project_id, topic_id)
          VALUES (${input.threadId}, ${input.projectId}, ${input.topicId})
          ON CONFLICT (thread_id) DO UPDATE SET
            project_id = excluded.project_id,
            topic_id = excluded.topic_id
        `.pipe(Effect.mapError(dbError("Could not change the lesson.")));
      }
      yield* notebookChanged(input.projectId, [input.threadId]);
    });

    const tutorOutline: LearningService["Service"]["tutorOutline"] = Effect.fn(
      "LearningService.tutorOutline",
    )(function* (threadId, options) {
      const projectId = yield* threadProjectId(threadId);
      // Claimed before the reply reaches the tutor, so an interrupted turn loses its briefing.
      const firstRead =
        options?.deliverBriefing === true &&
        (yield* sql`
          INSERT INTO learning_session_briefings (thread_id, delivered_at)
          VALUES (${threadId}, ${yield* nowIso})
          ON CONFLICT (thread_id) DO NOTHING
          RETURNING thread_id
        `.pipe(Effect.mapError(dbError("Could not read the outline.")))).length > 0;
      if (yield* managedFolders.isScratchProject(projectId))
        return {
          inNotebook: false,
          notebook: null,
          topics: [],
          lessonTopicId: null,
          pendingProposal: false,
        } satisfies TutorOutline;
      const read = dbError("Could not read the outline.");
      const project = yield* projects.getById(projectId).pipe(Effect.mapError(read));
      const outline = yield* readOutline(projectId).pipe(Effect.mapError(read));
      const lesson = yield* lessonOf(threadId).pipe(Effect.mapError(read));
      const pending = yield* pendingProposal(projectId).pipe(Effect.mapError(read));
      // Only lessons whose session exists count; archived ones still happened.
      const links = yield* sql<{ topic_id: string }>`
        SELECT l.topic_id FROM learning_lesson_topics l
        JOIN orchestration_v2_projection_threads t ON t.thread_id = l.thread_id
        WHERE l.project_id = ${projectId} AND t.project_id = l.project_id AND t.deleted_at IS NULL
      `.pipe(Effect.mapError(read));
      const goal = yield* readGoal(projectId).pipe(Effect.mapError(read));
      const view = {
        inNotebook: true,
        notebook: Option.isSome(project) ? project.value.title : null,
        topics: outline.topics.map((topic) => ({
          ...topic,
          lessons: links.filter((link) => link.topic_id === topic.id).length,
        })),
        lessonTopicId: lesson?.topic.id ?? null,
        pendingProposal: pending !== null,
        ...(isEmptyNotebookGoal(goal) ? {} : { goal }),
      } satisfies TutorOutline;
      if (!firstRead || view.topics.length === 0) return view;
      // A record that cannot be read costs the session its briefing, never its outline.
      const briefing = yield* briefingFor(threadId, projectId, view).pipe(
        Effect.asSome,
        Effect.catchCause((cause) =>
          Effect.logWarning("Could not build the session briefing.", cause).pipe(
            Effect.as(Option.none<string>()),
          ),
        ),
      );
      return Option.isSome(briefing) && briefing.value !== undefined
        ? { ...view, briefing: briefing.value }
        : view;
    });

    const briefingFor = Effect.fn("LearningService.briefingFor")(function* (
      threadId: ThreadId,
      projectId: ProjectId,
      outline: TutorOutline,
    ) {
      const topicOf = yield* evidenceTopics(projectId);
      // Earlier sessions only: this one's record is already in the tutor's context.
      const assessments = (yield* sql<{ thread_id: string; assessment_json: string }>`
        SELECT a.thread_id, a.assessment_json FROM learning_assessments a
        JOIN orchestration_v2_projection_threads t ON t.thread_id = a.thread_id
        WHERE t.project_id = ${projectId} AND t.deleted_at IS NULL AND a.thread_id != ${threadId}
      `).map((row) => {
        const assessment = decodeAssessment(row.assessment_json);
        return {
          threadId: row.thread_id,
          topicId: topicOf.get(row.thread_id) ?? null,
          updatedAt: assessment.updatedAt,
          strands: assessment.strands,
        };
      });
      const lifecycle = yield* loadLifecycle();
      const everything = yield* readGraph(lifecycle);
      const names = new Map(everything.map(({ view }) => [view.id, view.name]));
      // Misconceptions are keyed by the idea as it is now, and a deleted idea has none.
      const problems = (yield* sql<{
        thread_id: string;
        targets_json: string;
        conclusion_json: string;
      }>`
        SELECT p.thread_id, p.targets_json, p.conclusion_json FROM learning_problems p
        JOIN orchestration_v2_projection_threads t ON t.thread_id = p.thread_id
        WHERE t.project_id = ${projectId} AND t.deleted_at IS NULL
          AND p.thread_id != ${threadId} AND p.conclusion_json IS NOT NULL
      `).map((row) => {
        const conclusion = decodeConclusion(row.conclusion_json);
        return {
          threadId: row.thread_id,
          targets: decodeTargets(row.targets_json).flatMap((target) => {
            if (target.propositionId === null) return [target];
            if (!lifecycle.isLive(target.propositionId)) return [];
            const id = lifecycle.canonical(target.propositionId);
            return [{ name: names.get(id) ?? target.name, propositionId: id }];
          }),
          conclusion:
            conclusion.failedTargets === undefined
              ? conclusion
              : { ...conclusion, failedTargets: conclusion.failedTargets.map(lifecycle.canonical) },
        };
      });
      const [application] = yield* sql<ProblemRow>`
        SELECT p.* FROM learning_problems p
        JOIN orchestration_v2_projection_threads t ON t.thread_id = p.thread_id
        WHERE t.project_id = ${projectId} AND t.deleted_at IS NULL AND p.thread_id != ${threadId}
          AND p.plan_node_id IS NOT NULL AND p.mode = 'compose' AND p.status = 'concluded'
        ORDER BY p.created_at DESC, p.rowid DESC LIMIT 1
      `;
      const graph = everything.filter((entry) => entry.notebookIds.includes(projectId));
      const { nowMs, reviews } = yield* reviewsOf(
        graph.map((entry) => entry.view.id),
        lifecycle,
      );
      const review = new Map(reviews.map((entry) => [entry.view.propositionId, entry]));
      const topicIndex = new Map(outline.topics.map((topic, index) => [topic.id, index]));
      return sessionBriefing({
        notebook: outline.notebook ?? "",
        topics: outline.topics,
        lessonTopicId: outline.lessonTopicId,
        goal: outline.goal ?? {},
        today: calendarDay(nowMs, zone),
        assessments,
        ...(application === undefined ? {} : { lastApplication: problemView(application) }),
        propositions: graph.flatMap(({ view }) => {
          const state = review.get(view.id);
          if (state === undefined) return [];
          return [
            {
              id: view.id,
              name: view.name,
              createdAt: view.createdAt,
              topicIndexes: view.sourceThreadIds.flatMap((source) => {
                const index = topicIndex.get(topicOf.get(source) ?? "");
                return index === undefined ? [] : [index];
              }),
              retrievability: state.view.retrievability,
              freshness: reviewFreshness({ ...state, nowMs }),
            },
          ];
        }),
        misconceptions: recordedMisconceptions({ problems, assessments }),
      });
    });

    // The map a learner is shown is theirs, so the tutor renames only one still in setup.
    const renameNotebook = Effect.fn("LearningService.renameNotebook")(function* (
      projectId: ProjectId,
      name: string,
      setup: boolean,
    ) {
      const title = name.trim();
      if (title.length === 0) return;
      const project = yield* projects
        .getById(projectId)
        .pipe(Effect.mapError(dbError("Could not read the notebook.")));
      if (Option.isNone(project) || project.value.title === title) return;
      if (!setup && project.value.title !== NEW_NOTEBOOK_TITLE) return;
      // The scaffolded icon shows the old name's initials, so a renamed notebook gets its own.
      const projectIcon = project.value.projectIcon == null ? notebookMonogram(title) : undefined;
      yield* projects
        .update({
          commandId: CommandId.make(yield* newId("name-notebook")),
          projectId,
          title,
          ...(projectIcon === undefined ? {} : { projectIcon }),
        })
        .pipe(Effect.mapError(dbError("Could not name the notebook.")));
    });

    /** Moves a session to the first topic left to do when its own topic is done or gone. */
    const followMap = Effect.fn("LearningService.followMap")(function* (
      threadId: ThreadId,
      projectId: ProjectId,
      topics: ReadonlyArray<LearningOutlineTopic>,
    ) {
      const linked = yield* lessonOf(threadId).pipe(
        Effect.mapError(dbError("Could not read the lesson.")),
      );
      if (linked !== null && linked.topic.status === "todo") return linked.topic;
      const next = nextTodoTopic(topics, linked?.topic.id ?? null);
      if (next === undefined) return null;
      yield* linkLesson(threadId, projectId, next.id);
      return next;
    });

    const linkLesson = (threadId: ThreadId, projectId: ProjectId, topicId: string) =>
      sql`
        INSERT INTO learning_lesson_topics (thread_id, project_id, topic_id)
        VALUES (${threadId}, ${projectId}, ${topicId})
        ON CONFLICT (thread_id) DO UPDATE SET
          project_id = excluded.project_id,
          topic_id = excluded.topic_id
      `.pipe(Effect.mapError(dbError("Could not change the lesson.")));

    const setMap: LearningService["Service"]["setMap"] = Effect.fn("LearningService.setMap")(
      function* (threadId, draft) {
        const projectId = yield* threadProjectId(threadId);
        if (yield* managedFolders.isScratchProject(projectId))
          return yield* fail("This session is not in a notebook, so it has no map.");
        const reason = draft.reason.trim();
        if (reason.length === 0) return yield* fail("Say in one sentence what the map changes.");
        const drafts = draft.topics;
        const ids = yield* newTopicIds(drafts?.length ?? 0);
        let nextId = 0;
        const changed = yield* Semaphore.withPermit(
          outlineLock,
          Effect.gen(function* () {
            const current = yield* readOutline(projectId).pipe(
              Effect.mapError(dbError("Could not read the outline.")),
            );
            if (drafts === undefined)
              return { outline: current, first: false, mapped: false, unchanged: false };
            const drafted = draftMapTopics(current.topics, drafts, () => ids[nextId++]!);
            if ("problem" in drafted) return yield* fail(drafted.problem);
            // A resent map, such as a retried call, keeps the change the learner can undo.
            if (sameMap(drafted.topics, current.topics))
              return { outline: current, first: false, mapped: true, unchanged: true };
            const linked = yield* sql<{ topic_id: string }>`
              SELECT topic_id FROM learning_lesson_topics WHERE thread_id = ${threadId}
            `.pipe(Effect.mapError(dbError("Could not read the lesson.")));
            const changedAt = yield* nowIso;
            const outline: LearningOutline = {
              projectId,
              topics: drafted.topics,
              updatedAt: changedAt,
            };
            yield* writeOutline(projectId, outline, {
              previous: current.topics,
              reason,
              threadId,
              first: current.topics.length === 0,
              changedAt,
              lessonTopicId: linked[0]?.topic_id ?? null,
            }).pipe(Effect.mapError(dbError("Could not save the map.")));
            return { outline, first: current.topics.length === 0, mapped: true, unchanged: false };
          }),
        );
        // A suggestion made before this map would apply to topics it may no longer have.
        const replaced = changed.mapped
          ? yield* sql<{ thread_id: string }>`
              UPDATE learning_outline_proposals SET status = 'replaced'
              WHERE project_id = ${projectId} AND status = 'pending'
              RETURNING thread_id
            `.pipe(Effect.mapError(dbError("Could not save the map.")))
          : [];
        if (draft.title !== undefined) yield* renameNotebook(projectId, draft.title, changed.first);
        const goalPatch = {
          ...(draft.goal?.trim() ? { goalText: draft.goal.trim() } : {}),
          ...(draft.date === undefined ? {} : { examDate: draft.date }),
        };
        const saved =
          Object.keys(goalPatch).length > 0
            ? yield* setNotebookGoal({ projectId }, goalPatch)
            : undefined;
        const lessonTopic = changed.mapped
          ? yield* followMap(threadId, projectId, changed.outline.topics)
          : undefined;
        yield* notebookChanged(projectId, [
          threadId,
          ...replaced.map((row) => row.thread_id as ThreadId),
        ]);
        return {
          first: changed.first,
          ...(lessonTopic === undefined
            ? {}
            : { lessonTopic, topics: changed.outline.topics, unchanged: changed.unchanged }),
          ...(saved?.goal.examDate === undefined || typeof draft.date !== "string"
            ? {}
            : { dateNote: savedExamNote(saved.goal.examDate, saved.today) }),
        };
      },
    );

    const undoMapChange: LearningService["Service"]["undoMapChange"] = Effect.fn(
      "LearningService.undoMapChange",
    )(function* (input) {
      const outline = yield* Semaphore.withPermit(
        outlineLock,
        Effect.gen(function* () {
          const change = yield* readMapChange(input.projectId).pipe(
            Effect.mapError(dbError("Could not read the map.")),
          );
          if (change === null || change.view.changedAt !== input.changedAt)
            return yield* fail("That map change can no longer be undone.");
          const undoneAt = yield* nowIso;
          const restored: LearningOutline = {
            projectId: input.projectId,
            topics: change.stored.previous,
            updatedAt: undoneAt,
          };
          yield* writeOutline(input.projectId, restored).pipe(
            Effect.mapError(dbError("Could not restore the map.")),
          );
          const threadId = change.view.threadId;
          if (threadId === null) return { restored, threadId };
          // The change moved its session onto the new map, so the undo moves it back.
          const before = change.stored.lessonTopicId;
          if (before != null && restored.topics.some((topic) => topic.id === before))
            yield* linkLesson(threadId, input.projectId, before);
          else yield* followMap(threadId, input.projectId, restored.topics);
          yield* sql`
            INSERT INTO learning_map_undos (thread_id, reason, undone_at)
            VALUES (${threadId}, ${change.stored.reason}, ${undoneAt})
            ON CONFLICT (thread_id) DO UPDATE SET
              reason = excluded.reason,
              undone_at = excluded.undone_at
          `.pipe(Effect.mapError(dbError("Could not restore the map.")));
          return { restored, threadId };
        }),
      );
      yield* notebookChanged(input.projectId, outline.threadId === null ? [] : [outline.threadId]);
      return outline.restored;
    });

    const takeTurnNote: LearningService["Service"]["takeTurnNote"] = Effect.fn(
      "LearningService.takeTurnNote",
    )(function* (threadId) {
      const undone = yield* sql<{ reason: string }>`
        DELETE FROM learning_map_undos WHERE thread_id = ${threadId} RETURNING reason
      `.pipe(Effect.mapError(dbError("Could not read the map.")));
      if (undone[0] === undefined) return undefined;
      const view = yield* tutorOutline(threadId);
      return mapUndoneNote({
        reason: undone[0].reason,
        topics: view.topics,
        lessonTopicId: view.lessonTopicId,
      });
    });

    /**
     * Mark only the topics demonstrated by this work. Keep the session attached to that work.
     * A suggestion for next time must not move its answers, drafts or review to a different topic.
     */
    const topicSettlement = Effect.fn("LearningService.topicSettlement")(function* (
      threadId: ThreadId,
    ) {
      const lesson = yield* lessonOf(threadId);
      if (lesson === null) return undefined;
      const { plan, questions, problems } = yield* readThreadRecord(threadId);
      if (plan === null) return undefined;
      const topics = lesson.outline.topics;
      const mastery = planNodeMastery(questions, problems, plan.since);
      const placed = plan.nodes.some((node) => node.topicId !== undefined);
      const stepsOf = (topicId: string) =>
        placed ? plan.nodes.filter((node) => node.topicId === topicId) : plan.nodes;
      const candidates = placed
        ? topics.filter((topic) => plan.nodes.some((node) => node.topicId === topic.id))
        : topics.filter((topic) => topic.id === (plan.topicId ?? lesson.topic.id));
      const settled = candidates.filter(
        (topic) =>
          topic.status !== "learned" &&
          lessonPlanChecked({ ...plan, nodes: stepsOf(topic.id) }, mastery),
      );
      if (settled.length === 0) return undefined;
      const settledIds = new Set(settled.map((topic) => topic.id));
      const after = topics.map((topic) =>
        settledIds.has(topic.id) ? { ...topic, status: "learned" as const } : topic,
      );
      const completedHere = settledIds.has(lesson.topic.id);
      const next = completedHere ? nextTodoTopic(after, lesson.topic.id) : undefined;
      const stampedTopicId = placed ? plan.topicId : settled[0]!.id;
      const apply = Effect.gen(function* () {
        yield* changeOutline(
          lesson.projectId,
          settled.map((topic) => ({
            type: "setStatus" as const,
            topicId: topic.id,
            status: "learned" as const,
          })),
          { strict: false },
        );
        if (stampedTopicId !== plan.topicId)
          yield* sql`
            UPDATE learning_plans SET plan_json = ${encodePlan({ ...plan, topicId: stampedTopicId })}
            WHERE thread_id = ${threadId}
          `.pipe(Effect.mapError(dbError("Could not save the plan.")));
        yield* notebookChanged(lesson.projectId, [threadId]);
      });
      const titles = settled.map((topic) => `“${topic.title}”`).join(" and ");
      const learned = `Independent application recorded for ${titles}. Close with what their work showed. Wait for them to ask before starting more work.`;
      return {
        apply,
        note: !completedHere
          ? `${learned} The session stays on “${lesson.topic.title}”.`
          : next === undefined
            ? `${learned} No topics are left to do.`
            : `${learned} Next time: “${next.title}” [${next.id}].`,
      };
    });

    const sessionOpening: LearningService["Service"]["sessionOpening"] = Effect.fn(
      "LearningService.sessionOpening",
    )(function* (threadId) {
      const projectId = yield* threadProjectId(threadId);
      const read = dbError("Could not read the notebook.");
      yield* sql`
        INSERT INTO learning_session_briefings (thread_id, delivered_at)
        VALUES (${threadId}, ${yield* nowIso})
        ON CONFLICT (thread_id) DO NOTHING
      `.pipe(Effect.mapError(read));
      const today = calendarDay(DateTime.toEpochMillis(yield* DateTime.now), zone);
      if (yield* managedFolders.isScratchProject(projectId))
        return openingBriefing({ inNotebook: false, today });
      const view = yield* tutorOutline(threadId);
      const recorded =
        view.topics.length === 0
          ? undefined
          : yield* briefingFor(threadId, projectId, view).pipe(
              Effect.catchCause((cause) =>
                Effect.logWarning("Could not build the session briefing.", cause).pipe(
                  Effect.as(undefined),
                ),
              ),
            );
      return openingBriefing({
        inNotebook: true,
        today,
        topics: view.topics,
        lessonTopicId: view.lessonTopicId,
        goal: view.goal ?? {},
        ...(recorded === undefined ? {} : { recorded }),
      });
    });

    const setNotebookGoal: LearningService["Service"]["setNotebookGoal"] = Effect.fn(
      "LearningService.setNotebookGoal",
    )(function* (notebook, patch) {
      if (Object.values(patch).every((value) => value === undefined))
        return yield* fail("Name at least one field to save.");
      const projectId =
        "projectId" in notebook ? notebook.projectId : yield* threadProjectId(notebook.threadId);
      if (yield* managedFolders.isScratchProject(projectId))
        return yield* fail("Only a notebook has a goal; this is not in one.");
      const project = yield* projects
        .getById(projectId)
        .pipe(Effect.mapError(dbError("Could not read the notebook.")));
      if (Option.isNone(project)) return yield* fail("Could not find the notebook.");
      const goal = yield* Semaphore.withPermit(
        goalLock,
        Effect.gen(function* () {
          const next = applyGoalPatch(yield* readGoal(projectId), patch);
          if (isEmptyNotebookGoal(next))
            yield* sql`DELETE FROM learning_notebook_goals WHERE project_id = ${projectId}`;
          else
            yield* sql`
              INSERT INTO learning_notebook_goals (project_id, goal_kind, goal_text, exam_date, updated_at)
              VALUES (
                ${projectId}, ${next.goalKind ?? null}, ${next.goalText ?? null},
                ${next.examDate ?? null}, ${yield* nowIso}
              )
              ON CONFLICT (project_id) DO UPDATE SET
                goal_kind = excluded.goal_kind,
                goal_text = excluded.goal_text,
                exam_date = excluded.exam_date,
                updated_at = excluded.updated_at
            `;
          return next;
        }),
      ).pipe(Effect.mapError(dbError("Could not save the notebook's goal.")));
      yield* notebookChanged(projectId);
      // The exam window moves the review of ideas other notebooks share.
      if (patch.examDate !== undefined) yield* PubSub.publish(notebookChanges, null);
      return { goal, today: calendarDay(DateTime.toEpochMillis(yield* DateTime.now), zone) };
    });

    const getTutorPrompt: LearningService["Service"]["getTutorPrompt"] = () =>
      readTutorPrompt(promptLocation).pipe(
        Effect.map((current) => ({ ...current, defaultPrompt: DEFAULT_TUTOR_PROMPT })),
      );

    const setTutorPrompt: LearningService["Service"]["setTutorPrompt"] = (input) =>
      writeTutorPrompt(promptLocation, input.prompt).pipe(
        Effect.mapError(dbError("Could not save the tutor prompt.")),
        Effect.andThen(getTutorPrompt()),
      );

    const getKnowledge: LearningService["Service"]["getKnowledge"] = Effect.fn(
      "LearningService.getKnowledge",
    )(
      function* () {
        const retired = yield* sql<{
          proposition_id: string;
          name: string;
          statement: string;
          created_at: string;
          deleted_at: string | null;
          merged_into: string | null;
          merge_snapshot_json: string | null;
        }>`
          SELECT proposition_id, name, statement, created_at, deleted_at, merged_into, merge_snapshot_json
          FROM learning_propositions
          WHERE deleted_at IS NOT NULL OR merged_into IS NOT NULL
        `;
        const lifecycle = makeLifecycle(
          retired.map((row) => ({
            id: row.proposition_id,
            createdAt: row.created_at,
            deletedAt: row.deleted_at,
            mergedInto: row.merged_into,
          })),
        );
        const { nowMs, graph, reviews: reviewEntries } = yield* readGraphWithReviews(lifecycle);
        const propositions = graph.map((entry) => entry.view);
        const chains = canonicalChains(
          (yield* sql<ChainRow>`SELECT * FROM learning_chains ORDER BY created_at`).map(chainView),
          lifecycle,
        );
        const sessions = yield* sql<SessionRow>`
          SELECT thread_id, project_id, title, created_at FROM orchestration_v2_projection_threads
          WHERE deleted_at IS NULL AND thread_id IN (
            SELECT thread_id FROM learning_proposition_sources
            UNION SELECT thread_id FROM learning_chains
          )
        `;
        const freshnessById = new Map(
          reviewEntries.map(({ row, view, retention }) => [
            view.propositionId,
            reviewFreshness({ row, view, retention, nowMs }),
          ]),
        );
        const fragileById = fragilePremisesByProposition(chains, freshnessById);
        const dueOrderedIds = reviewEntries
          .map(({ view }) => view)
          .filter((view) => view.due)
          .toSorted(byLeastRetained)
          .map((view) => view.propositionId);
        const { frontier } = compressDueFrontier(dueOrderedIds, chains);
        const frontierCoversById = new Map(
          frontier.map((entry) => [entry.propositionId, entry.covers.length]),
        );
        const reviews: Array<LearningReview> = reviewEntries.map(({ view }) => {
          const fragile = fragileById.get(view.propositionId);
          const coversCount = frontierCoversById.get(view.propositionId);
          return {
            ...view,
            ...(fragile !== undefined && fragile.length > 0
              ? { fragilePremiseIds: [...fragile] }
              : {}),
            ...(coversCount !== undefined
              ? { isFrontier: true, ...(coversCount > 0 ? { coversCount } : {}) }
              : {}),
          };
        });
        // Only an idea merged straight into a live one can be split out; one merged into a
        // merged-away idea comes back with it.
        const merged = retired
          .flatMap((row) => {
            const into = row.merged_into;
            return into === null ||
              row.merge_snapshot_json === null ||
              !lifecycle.isLive(into) ||
              lifecycle.isMergedAway(into)
              ? []
              : [{ row, into, snapshot: decodeMergeSnapshot(row.merge_snapshot_json) }];
          })
          .toSorted((left, right) => (mergedBefore(left.snapshot, right.snapshot) ? -1 : 1))
          .map(({ row, into }) => ({ id: row.proposition_id, name: row.name, into }));
        const deleted = retired
          .flatMap((row) =>
            row.deleted_at === null || row.merged_into !== null
              ? []
              : [
                  {
                    id: row.proposition_id,
                    name: row.name,
                    statement: row.statement,
                    deletedAt: row.deleted_at,
                  },
                ],
          )
          .toSorted((left, right) => right.deletedAt.localeCompare(left.deletedAt));
        return {
          propositions,
          chains,
          reviews,
          merged,
          deleted,
          sessions: sessions.map((row) => ({
            threadId: row.thread_id as ThreadId,
            projectId: row.project_id as ProjectId,
            title: row.title,
            createdAt: row.created_at,
          })),
        };
      },
      Effect.mapError(dbError("Could not read the knowledge graph.")),
    );

    const studyToday: LearningService["Service"]["studyToday"] = Effect.fn(
      "LearningService.studyToday",
    )(
      function* () {
        const lifecycle = yield* loadLifecycle();
        const {
          nowMs,
          graph: graphEntries,
          reviews,
        } = yield* readGraphWithReviews(lifecycle, { saveMigrated: false });
        const graph = new Map(graphEntries.map((entry) => [entry.view.id, entry]));
        const due = reviews
          .map(({ view }) => view)
          .filter((view) => view.due)
          .toSorted(byLeastRetained)
          .flatMap((view) => {
            const entry = graph.get(view.propositionId);
            return entry === undefined ? [] : [entry];
          });
        const assigned = assignDueToNotebooks(
          due,
          yield* liveNotebooks(
            due.flatMap((entry) => entry.notebookIds),
            { listedOnHome: true },
          ),
          LEARNING_REVIEW_BATCH_SIZE,
        );
        const chains = canonicalChains(
          (yield* sql<ChainRow>`SELECT * FROM learning_chains ORDER BY created_at`).map(chainView),
          lifecycle,
        );
        const dueByNotebook = new Map<string, Array<(typeof due)[number]>>();
        for (const entry of due) {
          for (const projectId of entry.notebookIds) {
            if (projectId === null) continue;
            const list = dueByNotebook.get(projectId) ?? [];
            list.push(entry);
            dueByNotebook.set(projectId, list);
          }
        }
        const recentProblems = yield* sql<{
          created_at: string;
          submitted_at: string | null;
          targets_json: string;
        }>`
          SELECT created_at, json_extract(attempt_json, '$.submittedAt') AS submitted_at,
            targets_json
          FROM learning_problems WHERE attempt_json IS NOT NULL
          ORDER BY submitted_at DESC LIMIT 50
        `;
        // A day's margin past the week, so every zone's seventh day is read whole.
        const since = DateTime.formatIso(DateTime.makeUnsafe(nowMs - 8 * 24 * 60 * 60 * 1000));
        const studied = yield* sql<{ at: string | null }>`
          SELECT json_extract(answer_json, '$.answeredAt') AS at FROM learning_questions
          WHERE answer_json IS NOT NULL AND json_extract(answer_json, '$.answeredAt') >= ${since}
          UNION ALL
          SELECT json_extract(attempt_json, '$.submittedAt') AS at FROM learning_problems
          WHERE attempt_json IS NOT NULL AND json_extract(attempt_json, '$.submittedAt') >= ${since}
        `;
        const week = studiedWeek(
          studied.map((row) => row.at),
          nowMs,
          zone,
        );
        return {
          notebooks: assigned.notebooks.map((notebook) => {
            const nbDue = dueByNotebook.get(notebook.projectId) ?? [];
            const nbById = new Map(nbDue.map((entry) => [entry.view.id, entry.view]));
            const compressed = compressDueFrontier(
              nbDue.map((entry) => entry.view.id),
              chains,
            );
            const frontierIdeas = compressed.frontier
              .slice(0, LEARNING_REVIEW_BATCH_SIZE)
              .flatMap((entry) => {
                const view = nbById.get(entry.propositionId);
                return view === undefined
                  ? []
                  : [{ id: view.id, name: view.name, statement: view.statement }];
              });
            return {
              projectId: ProjectId.make(notebook.projectId),
              due: notebook.due,
              batch: notebook.batch.map(({ view }) => ({
                id: view.id,
                name: view.name,
                statement: view.statement,
              })),
              frontier: frontierIdeas,
              coveredByFrontier: compressed.coveredCount,
            };
          }),
          loose: { due: assigned.loose },
          secondsPerIdea: secondsPerIdea(
            recentProblems.map((row) => ({
              durationMs:
                row.submitted_at === null
                  ? Number.NaN
                  : Date.parse(row.submitted_at) - Date.parse(row.created_at),
              // Ideas as they are now: merged ones count once, deleted ones not at all.
              ideas: new Set(
                decodeTargets(row.targets_json).flatMap((target) =>
                  target.propositionId === null
                    ? [`name:${target.name}`]
                    : lifecycle.isLive(target.propositionId)
                      ? [lifecycle.canonical(target.propositionId)]
                      : [],
                ),
              ).size,
            })),
          ),
          studiedDays: week.filter(Boolean).length,
          studiedWeek: week,
        };
      },
      Effect.mapError(dbError("Could not read today's study.")),
    );

    const buildSprint: LearningService["Service"]["buildSprint"] = Effect.fn(
      "LearningService.buildSprint",
    )(
      function* (input) {
        const lifecycle = yield* loadLifecycle();
        const {
          nowMs,
          graph: graphEntries,
          reviews: reviewEntries,
        } = yield* readGraphWithReviews(lifecycle, { saveMigrated: false });
        const chains = canonicalChains(
          (yield* sql<ChainRow>`SELECT * FROM learning_chains ORDER BY created_at`).map(chainView),
          lifecycle,
        );
        const entryById = new Map(graphEntries.map((entry) => [entry.view.id, entry]));
        const reviewById = new Map(reviewEntries.map((entry) => [entry.view.propositionId, entry]));
        const freshnessById = new Map(
          reviewEntries.map(({ row, view, retention }) => [
            view.propositionId,
            reviewFreshness({ row, view, retention, nowMs }),
          ]),
        );
        const fragileById = fragilePremisesByProposition(chains, freshnessById);

        // A subject, when given, bounds the sprint whether or not ideas were asked for by id.
        const inSubject = (id: string) =>
          input.projectId === undefined ||
          entryById.get(id)?.notebookIds.includes(input.projectId) === true;
        let candidateIds: Array<string>;
        if (input.propositionIds !== undefined && input.propositionIds.length > 0) {
          const requested = [
            ...new Set(
              input.propositionIds
                .map(lifecycle.canonical)
                .filter((id) => entryById.has(id) && reviewById.has(id) && inSubject(id)),
            ),
          ];
          candidateIds = requested.toSorted((left, right) =>
            byLeastRetained(reviewById.get(left)!.view, reviewById.get(right)!.view),
          );
        } else {
          candidateIds = reviewEntries
            .map(({ view }) => view)
            .filter(
              (view) =>
                view.due && entryById.has(view.propositionId) && inSubject(view.propositionId),
            )
            .toSorted(byLeastRetained)
            .map((view) => view.propositionId);
        }

        const compressed = compressDueFrontier(candidateIds, chains);
        const limit = input.limit ?? LEARNING_REVIEW_BATCH_SIZE;
        const cards = compressed.frontier.slice(0, limit).flatMap((entry) => {
          const graphEntry = entryById.get(entry.propositionId);
          const reviewEntry = reviewById.get(entry.propositionId);
          if (graphEntry === undefined || reviewEntry === undefined) return [];
          const coversNames = entry.covers.flatMap((id) => {
            const covered = entryById.get(id);
            return covered === undefined ? [] : [covered.view.name];
          });
          const fragilePremiseNames = (fragileById.get(entry.propositionId) ?? []).flatMap((id) => {
            const premise = entryById.get(id);
            return premise === undefined ? [] : [premise.view.name];
          });
          return [
            {
              propositionId: graphEntry.view.id,
              name: graphEntry.view.name,
              statement: graphEntry.view.statement,
              retrievability: reviewEntry.view.retrievability,
              coversCount: entry.covers.length,
              coversNames,
              fragilePremiseNames,
            },
          ];
        });
        return {
          cards,
          totalDue: candidateIds.length,
          frontierCount: compressed.frontier.length,
          coveredByFrontier: compressed.coveredCount,
        };
      },
      Effect.mapError(dbError("Could not build the review sprint.")),
    );

    const gradeSprintCard: LearningService["Service"]["gradeSprintCard"] = Effect.fn(
      "LearningService.gradeSprintCard",
    )(function* (input) {
      const lifecycle = yield* loadLifecycle().pipe(
        Effect.mapError(dbError("Could not read proposition lifecycle.")),
      );
      const canonicalId = lifecycle.canonical(input.propositionId);
      const now = yield* nowIso;
      const nowMs = Date.parse(now);
      const graded = yield* sql
        .withTransaction(
          Effect.gen(function* () {
            yield* ideasIn([canonicalId], "live");
            const { cadence, reviews } = yield* reviewsOf([canonicalId], lifecycle);
            const target = reviews[0];
            if (target === undefined) return yield* fail("That idea no longer exists.");
            const outcome: LearningProblemOutcome =
              input.grade === "missed" ? "missed" : input.grade === "shaky" ? "partial" : "solved";
            const hintsUsed = input.grade === "shaky" ? 1 : 0;
            const computed = nextReview({
              row: target.row,
              createdAt: target.createdAt,
              due: target.view.due,
              outcome,
              hintsUsed,
              isRetest: false,
              recognition: false,
              targetCount: 1,
              cadence,
              now,
            });
            const nextRow =
              computed !== null && input.grade === "instant" && computed.stability !== null
                ? { ...computed, stability: computed.stability * 1.25 }
                : computed;
            if (nextRow !== null) yield* saveReview(canonicalId, nextRow);

            const refreshedPremises: Array<{
              readonly propositionId: string;
              readonly name: string;
              readonly credit: number;
            }> = [];
            if (input.grade === "solid" || input.grade === "instant") {
              const chains = canonicalChains(
                (yield* sql<ChainRow>`SELECT * FROM learning_chains ORDER BY created_at`).map(
                  chainView,
                ),
                lifecycle,
              );
              const credits = implicitCreditTargets([canonicalId], chains);
              if (credits.length > 0) {
                const creditById = new Map(
                  credits.map((entry) => [entry.propositionId, entry.weight]),
                );
                const ancestorIds = credits.map((entry) => entry.propositionId);
                const ancestors = yield* reviewsOf(ancestorIds, lifecycle);
                const nameRows = yield* sql<{ proposition_id: string; name: string }>`
                  SELECT proposition_id, name FROM learning_propositions
                  WHERE proposition_id IN ${sql.in(ancestorIds)}
                `;
                const nameById = new Map(nameRows.map((row) => [row.proposition_id, row.name]));
                for (const { row: current, createdAt, view: anc } of ancestors.reviews) {
                  const weight = creditById.get(anc.propositionId);
                  if (weight === undefined) continue;
                  const boosted = applyImplicitReview({
                    row: current,
                    createdAt,
                    weight,
                    cadence,
                    now,
                  });
                  if (boosted !== null) {
                    yield* saveReview(anc.propositionId, boosted);
                    refreshedPremises.push({
                      propositionId: anc.propositionId,
                      name: nameById.get(anc.propositionId) ?? anc.propositionId,
                      credit: weight,
                    });
                  }
                }
              }
            }
            const effectiveRow = nextRow ?? target.row;
            const nextView = reviewView({
              propositionId: canonicalId,
              createdAt: target.createdAt,
              row: effectiveRow,
              cadence,
              examSoon: target.examSoon,
              nowMs,
              zone,
            });
            return { nextDueAt: nextView.dueAt, refreshedPremises };
          }),
        )
        .pipe(Effect.mapError(keepRefusal("Could not save the sprint grade.")));

      yield* ideasChanged([
        canonicalId,
        ...graded.refreshedPremises.map((entry) => entry.propositionId),
      ]);
      return {
        propositionId: canonicalId,
        nextDueAt: graded.nextDueAt,
        refreshedPremises: graded.refreshedPremises,
      };
    });

    const dueForReview: LearningService["Service"]["dueForReview"] = Effect.fn(
      "LearningService.dueForReview",
    )(
      function* (threadId, input) {
        const lifecycle = yield* loadLifecycle();
        const graph = yield* scopedGraph(threadId, input.allNotebooks, lifecycle);
        const names = new Map(graph.inScope.map((proposition) => [proposition.id, proposition]));
        const due = (yield* reviewsOf(null, lifecycle)).reviews
          .map(({ view }) => view)
          .filter((view) => view.due && names.has(view.propositionId))
          .toSorted(byLeastRetained);
        const chains = canonicalChains(
          (yield* sql<ChainRow>`SELECT * FROM learning_chains ORDER BY created_at`).map(chainView),
          lifecycle,
        );
        const compressed = compressDueFrontier(
          due.map((view) => view.propositionId),
          chains,
        );
        const dueById = new Map(due.map((view) => [view.propositionId, view]));
        const frontierCovers = new Map(
          compressed.frontier.map((entry) => [entry.propositionId, entry.covers.length]),
        );
        // Put minimal FIRe frontier roots first so the tutor tests highest-leverage ideas first,
        // while keeping covered due propositions visible behind them.
        const orderedIds = [
          ...compressed.frontier.map((entry) => entry.propositionId),
          ...due.map((view) => view.propositionId).filter((id) => !frontierCovers.has(id)),
        ];
        const shown = orderedIds.slice(0, input.limit ?? 20);
        return {
          total: due.length,
          frontierTotal: compressed.frontier.length,
          propositions: shown.flatMap((id) => {
            const view = dueById.get(id);
            const proposition = names.get(id);
            const coversCount = frontierCovers.get(id) ?? 0;
            return proposition === undefined || view === undefined
              ? []
              : [
                  {
                    id: proposition.id,
                    name: proposition.name,
                    statement: proposition.statement,
                    dueAt: view.dueAt,
                    ...(coversCount > 0 ? { coversCount } : {}),
                  },
                ];
          }),
        };
      },
      Effect.mapError(dbError("Could not read what is due for review.")),
    );

    const snoozeReview: LearningService["Service"]["snoozeReview"] = Effect.fn(
      "LearningService.snoozeReview",
    )(
      function* (input) {
        const until =
          input.days === null
            ? null
            : DateTime.formatIso(DateTime.add(yield* DateTime.now, { days: input.days }));
        const lifecycle = yield* loadLifecycle();
        const ids = [
          ...new Set(input.propositionIds.filter(lifecycle.isLive).map(lifecycle.canonical)),
        ];
        // Only the snooze column, so a review concluded meanwhile keeps its schedule; a new row
        // stays never reviewed, with no FSRS state.
        if (ids.length > 0)
          yield* sql`
            INSERT INTO learning_reviews (proposition_id, box, last_reviewed_at, snoozed_until)
            SELECT proposition_id, 0, NULL, ${until} FROM learning_propositions
            WHERE proposition_id IN ${sql.in(ids)}
            ON CONFLICT (proposition_id) DO UPDATE SET snoozed_until = excluded.snoozed_until
          `;
        yield* ideasChanged(ids);
      },
      Effect.mapError(dbError("Could not change the review.")),
    );

    // A refusal raised inside a transaction reaches the learner as it is; anything else is a
    // failure to read or save.
    const isRefusal = Schema.is(LearningError);
    const keepRefusal = (message: string) => (cause: unknown) =>
      isRefusal(cause) ? cause : fail(message, cause);

    interface IdeaRow {
      readonly proposition_id: string;
      readonly name: string;
      readonly created_at: string;
      readonly deleted_at: string | null;
      readonly merged_into: string | null;
      readonly merge_snapshot_json: string | null;
    }

    /** These ideas, failing with the learner's reason when one is gone or not in `state`. */
    const ideasIn = Effect.fn("LearningService.ideasIn")(function* (
      ids: ReadonlyArray<string>,
      state: "live" | "notMergedAway",
    ) {
      const rows = new Map(
        (yield* sql<IdeaRow>`
          SELECT proposition_id, name, created_at, deleted_at, merged_into, merge_snapshot_json
          FROM learning_propositions WHERE proposition_id IN ${sql.in([...new Set(ids)])}
        `).map((row) => [row.proposition_id, row]),
      );
      for (const id of ids) {
        const row = rows.get(id);
        if (row === undefined) return yield* fail("That idea no longer exists.");
        if (row.merged_into !== null)
          return yield* fail(`"${row.name}" is merged into another idea. Unmerge it first.`);
        if (state === "live" && row.deleted_at !== null)
          return yield* fail(`"${row.name}" is deleted. Restore it first.`);
      }
      return rows;
    });

    // Open views re-read: the knowledge list, notebook counts and Today, every card that names
    // one of these ideas or an idea merged into one, and every lesson that recorded one.
    const ideasChanged = Effect.fn("LearningService.ideasChanged")(function* (
      ids: ReadonlyArray<string>,
      alsoThreadIds: ReadonlyArray<ThreadId> = [],
    ) {
      yield* PubSub.publish(notebookChanges, null);
      const threadIds =
        ids.length === 0
          ? []
          : yield* loadLifecycle().pipe(
              Effect.flatMap((lifecycle) => {
                const named = [
                  ...new Set(
                    ids.flatMap((id) => [id, ...lifecycle.members(lifecycle.canonical(id))]),
                  ),
                ];
                return sql<{ thread_id: string }>`
                  SELECT p.thread_id FROM learning_problems p, json_each(p.targets_json) t
                  WHERE json_extract(t.value, '$.propositionId') IN ${sql.in(named)}
                  UNION
                  SELECT thread_id FROM learning_proposition_sources
                  WHERE proposition_id IN ${sql.in(named)}
                `;
              }),
              Effect.orElseSucceed(() => []),
            );
      for (const threadId of new Set([
        ...alsoThreadIds,
        ...threadIds.map((row) => row.thread_id as ThreadId),
      ]))
        yield* changed(threadId);
    });

    const editProposition: LearningService["Service"]["editProposition"] = Effect.fn(
      "LearningService.editProposition",
    )(function* (input) {
      yield* sql
        .withTransaction(
          Effect.gen(function* () {
            yield* ideasIn([input.id], "live");
            yield* sql`
              UPDATE learning_propositions
              SET name = ${input.name.trim()}, statement = ${input.statement.trim()}
              WHERE proposition_id = ${input.id}
            `;
          }),
        )
        .pipe(Effect.mapError(keepRefusal("Could not save the idea.")));
      yield* ideasChanged([input.id]);
    });

    const deletePropositions: LearningService["Service"]["deletePropositions"] = Effect.fn(
      "LearningService.deletePropositions",
    )(function* (input) {
      const deletedAt = yield* nowIso;
      yield* sql
        .withTransaction(
          Effect.gen(function* () {
            yield* ideasIn(input.ids, "notMergedAway");
            yield* sql`
              UPDATE learning_propositions SET deleted_at = ${deletedAt}
              WHERE proposition_id IN ${sql.in([...new Set(input.ids)])} AND deleted_at IS NULL
            `;
          }),
        )
        .pipe(Effect.mapError(keepRefusal("Could not delete the ideas.")));
      yield* ideasChanged(input.ids);
    });

    const restorePropositions: LearningService["Service"]["restorePropositions"] = Effect.fn(
      "LearningService.restorePropositions",
    )(function* (input) {
      // The review was never touched, so the idea comes back on the schedule it had.
      yield* sql
        .withTransaction(
          Effect.gen(function* () {
            yield* ideasIn(input.ids, "notMergedAway");
            yield* sql`
              UPDATE learning_propositions SET deleted_at = NULL
              WHERE proposition_id IN ${sql.in([...new Set(input.ids)])}
            `;
          }),
        )
        .pipe(Effect.mapError(keepRefusal("Could not restore the ideas.")));
      yield* ideasChanged(input.ids);
    });

    const mergePropositions: LearningService["Service"]["mergePropositions"] = Effect.fn(
      "LearningService.mergePropositions",
    )(function* (input) {
      const mergeIds = [...new Set(input.mergeIds)];
      if (mergeIds.includes(input.keepId))
        return yield* fail("An idea cannot be merged into itself.");
      const mergedAt = yield* nowIso;
      yield* sql
        .withTransaction(
          Effect.gen(function* () {
            yield* ideasIn([input.keepId, ...mergeIds], "live");
            const lifecycle = yield* loadLifecycle();
            const { reviews, dueAtMs } = yield* reviewsOf([input.keepId, ...mergeIds], lifecycle);
            const byId = new Map(reviews.map((entry) => [entry.view.propositionId, entry]));
            const entry = (id: string): ReviewEntry => {
              const review = byId.get(id)!;
              return {
                row: review.hasRow ? review.row : null,
                dueAtMs: Date.parse(review.view.dueAt),
              };
            };
            // The survivor is as old as the oldest idea merged into it, and held to every exam.
            const survivorDueAtMs = (row: ReviewRow) =>
              dueAtMs({
                createdAt: reviews.map((review) => review.createdAt).toSorted()[0]!,
                examSoon: reviews.some((review) => review.examSoon),
                row,
              });
            let survivor = entry(input.keepId);
            for (const [order, id] of mergeIds.entries()) {
              yield* sql`
                UPDATE learning_propositions
                SET merged_into = ${input.keepId},
                  merge_snapshot_json = ${encodeMergeSnapshot({
                    mergedAt,
                    order,
                    survivorReviewBefore: survivor.row,
                  })}
                WHERE proposition_id = ${id}
              `;
              const row = mergeReviews([survivor, entry(id)]);
              survivor = row === null ? survivor : { row, dueAtMs: survivorDueAtMs(row) };
            }
            if (survivor.row !== null) yield* saveReview(input.keepId, survivor.row);
          }),
        )
        .pipe(Effect.mapError(keepRefusal("Could not merge the ideas.")));
      yield* ideasChanged([input.keepId, ...mergeIds]);
    });

    const unmergeProposition: LearningService["Service"]["unmergeProposition"] = Effect.fn(
      "LearningService.unmergeProposition",
    )(function* (input) {
      const survivorId = yield* sql
        .withTransaction(
          Effect.gen(function* () {
            const rows = yield* sql<IdeaRow>`
              SELECT proposition_id, name, created_at, deleted_at, merged_into, merge_snapshot_json
              FROM learning_propositions WHERE proposition_id = ${input.id}
            `;
            const row = rows[0];
            if (row === undefined) return yield* fail("That idea no longer exists.");
            if (row.merged_into === null || row.merge_snapshot_json === null)
              return yield* fail(`"${row.name}" is not merged into another idea.`);
            const survivorId = row.merged_into;
            yield* ideasIn([survivorId], "live");
            const undone = decodeMergeSnapshot(row.merge_snapshot_json);
            const later = (yield* sql<IdeaRow>`
              SELECT proposition_id, name, created_at, deleted_at, merged_into, merge_snapshot_json
              FROM learning_propositions
              WHERE merged_into = ${survivorId} AND proposition_id != ${input.id}
                AND merge_snapshot_json IS NOT NULL
            `).flatMap((sibling) => {
              const snapshot = decodeMergeSnapshot(sibling.merge_snapshot_json!);
              return mergedBefore(undone, snapshot)
                ? [{ id: sibling.proposition_id, snapshot }]
                : [];
            });
            yield* sql`
              UPDATE learning_propositions SET merged_into = NULL, merge_snapshot_json = NULL
              WHERE proposition_id = ${input.id}
            `;
            const lifecycle = yield* loadLifecycle();
            const { reviews, dueAtMs } = yield* reviewsOf(
              [survivorId, ...later.map((merge) => merge.id)],
              lifecycle,
            );
            const byId = new Map(reviews.map((entry) => [entry.view.propositionId, entry]));
            const survivor = byId.get(survivorId)!;
            const result = unmergeReviews({
              current: survivor.hasRow ? survivor.row : null,
              undone,
              later: later.map((merge) => {
                const review = byId.get(merge.id)!;
                return {
                  ...merge,
                  entry: {
                    row: review.hasRow ? review.row : null,
                    dueAtMs: Date.parse(review.view.dueAt),
                  },
                };
              }),
              survivorDueAtMs: (review) =>
                dueAtMs({
                  createdAt: survivor.createdAt,
                  examSoon: survivor.examSoon,
                  row: review ?? NEW_REVIEW,
                }),
            });
            if (!result.survivor.keep) {
              if (result.survivor.row === null)
                yield* sql`DELETE FROM learning_reviews WHERE proposition_id = ${survivorId}`;
              else yield* saveReview(survivorId, result.survivor.row);
            }
            for (const merge of result.snapshots)
              yield* sql`
                UPDATE learning_propositions
                SET merge_snapshot_json = ${encodeMergeSnapshot(merge.snapshot)}
                WHERE proposition_id = ${merge.id}
              `;
            return survivorId;
          }),
        )
        .pipe(Effect.mapError(keepRefusal("Could not unmerge the idea.")));
      yield* ideasChanged([input.id, survivorId]);
    });

    const getProfile: LearningService["Service"]["getProfile"] = () => readProfileCached();

    const updateProfile: LearningService["Service"]["updateProfile"] = (patch) =>
      Object.values(patch).every((value) => value === undefined)
        ? Effect.fail(fail("Name at least one preference to save."))
        : Semaphore.withPermit(
            profileLock,
            Effect.gen(function* () {
              const next = applyProfilePatch(yield* readLearnerProfile(promptLocation), patch);
              yield* writeLearnerProfile(promptLocation, next);
              cachedProfile = next;
              return next;
            }),
          ).pipe(Effect.mapError(dbError("Could not save your preferences.")));

    const saveTutorProfile: LearningService["Service"]["saveTutorProfile"] = Effect.fn(
      "LearningService.saveTutorProfile",
    )(function* (threadId, patch) {
      const projectId = yield* threadProjectId(threadId);
      const inNotebook = !(yield* managedFolders.isScratchProject(projectId));
      const onNotebook = inNotebook && typeof patch.goalKind === "string";
      if (onNotebook) yield* setNotebookGoal({ projectId }, { goalKind: patch.goalKind });
      return yield* Semaphore.withPermit(
        profileLock,
        Effect.gen(function* () {
          const current = yield* readLearnerProfile(promptLocation);
          const kept: Array<keyof LearnerProfile> = [];
          const fill: Record<string, unknown> = {};
          for (const [key, value] of Object.entries(patch) as Array<
            [keyof LearnerProfile, unknown]
          >) {
            if (value === undefined || value === null) continue;
            if (key === "goalKind" && onNotebook) continue;
            // How often they study is global and theirs to set in Settings, never from a session.
            if (key === "returnCadence") continue;
            if (current[key] === undefined) fill[key] = value;
            else if (current[key] !== value) kept.push(key);
          }
          if (Object.keys(fill).length === 0) return { profile: current, kept, onNotebook };
          const next = applyProfilePatch(current, fill as LearnerProfilePatch);
          yield* writeLearnerProfile(promptLocation, next);
          cachedProfile = next;
          return { profile: next, kept, onNotebook };
        }).pipe(Effect.mapError(dbError("Could not save their preferences."))),
      );
    });

    return LearningService.of({
      askQuestion,
      poseProblem,
      concludeProblem,
      poseSequence,
      submitSequence,
      finishMeasuring,
      setPlan,
      searchGraph,
      recordGraph,
      getThreadState,
      subscribeThread,
      answer,
      revealHint,
      submitSolution,
      runCheck,
      practiceFolder,
      getTutorPrompt,
      setTutorPrompt,
      getKnowledge,
      studyToday,
      buildSprint,
      gradeSprintCard,
      dueForReview,
      snoozeReview,
      editProposition,
      deletePropositions,
      restorePropositions,
      mergePropositions,
      unmergeProposition,
      getProfile,
      updateProfile,
      saveTutorProfile,
      subscribeNotebook,
      editOutline,
      resolveProposal,
      setSessionMode,
      setOpeningContext,
      allowTool,
      setLessonTopic,
      tutorOutline,
      setMap,
      undoMapChange,
      takeTurnNote,
      sessionOpening,
      setNotebookGoal,
    });
  }),
);
