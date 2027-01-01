import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, it } from "@effect/vitest";
import {
  ChatAttachmentId,
  type ChatImageAttachment,
  EnvironmentId,
  type LearningAssessment,
  type LearningProblemView,
  type OrchestrationV2ServerCommand,
  NEW_NOTEBOOK_TITLE,
  ProjectId,
  ProviderInstanceId,
  ThreadId,
  learningAnswerMessageQuestionId,
  learningSolutionMessageProblemId,
} from "@aprende/contracts";
import * as Clock from "effect/Clock";
import * as DateTime from "effect/DateTime";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Fiber from "effect/Fiber";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as Ref from "effect/Ref";
import * as Sink from "effect/Sink";
import * as Stream from "effect/Stream";
import * as TestClock from "effect/testing/TestClock";
import { McpSchema, McpServer } from "effect/ai";
import { ChildProcessSpawner } from "effect/process";
import * as SqlClient from "effect/sql/SqlClient";

import { starterElementBox } from "@aprende/shared/canvasScene";

import { createAttachmentId, createPendingAttachmentId } from "../attachmentStore.ts";
import { ServerConfig } from "../config.ts";
import * as McpHttpServer from "../mcp/McpHttpServer.ts";
import * as McpInvocationContext from "../mcp/McpInvocationContext.ts";
import * as McpToolAccessTestkit from "../mcp/McpToolAccess.testkit.ts";
import * as LearnHandlers from "../mcp/toolkits/learn/handlers.ts";
import { LearnToolkit } from "../mcp/toolkits/learn/tools.ts";
import * as Orchestrator from "../orchestration-v2/Orchestrator.ts";
import * as ThreadManagementService from "../orchestration-v2/ThreadManagementService.ts";
import * as ProcessRunner from "../processRunner.ts";
import * as ManagedProjectFolders from "../project/ManagedProjectFolders.ts";
import * as ProjectService from "../project/ProjectService.ts";
import * as SqlitePersistence from "../persistence/Sqlite.ts";
import * as DocumentText from "../provider/DocumentText.ts";
import { learnerProfileSection } from "./learnerProfile.ts";
import * as LearningService from "./LearningService.ts";
import * as PracticeRuntimes from "./PracticeRuntimes.ts";
import { calendarDay } from "./notebookGoals.ts";
import * as TutorInstructions from "./TutorInstructions.ts";
import { readTutorInstructions } from "./tutorPrompt.ts";

const threadId = ThreadId.make("thread-learning");
const otherThreadId = ThreadId.make("thread-learning-other");

interface Spawned {
  readonly args: ReadonlyArray<string>;
  readonly options: { readonly cwd?: string; readonly env?: NodeJS.ProcessEnv };
}

const makeHandle = (input: {
  readonly stdout: Stream.Stream<Uint8Array>;
  readonly exitCode: Effect.Effect<ChildProcessSpawner.ExitCode>;
}) =>
  ChildProcessSpawner.makeHandle({
    pid: ChildProcessSpawner.ProcessId(1),
    exitCode: input.exitCode,
    isRunning: Effect.succeed(false),
    kill: () => Effect.void,
    unref: Effect.succeed(Effect.void),
    stdin: Sink.drain,
    stdout: input.stdout,
    stderr: Stream.empty,
    all: Stream.empty,
    getInputFd: () => Sink.drain,
    getOutputFd: () => Stream.empty,
  });

const makeLayer = (
  sent: Ref.Ref<ReadonlyArray<string>>,
  options?: {
    readonly sendFails?: boolean;
    /** How a send fails; one before dispatch proves the tutor never got it. */
    readonly sendError?: Orchestrator.OrchestratorV2Error;
    readonly sentAttachments?: Ref.Ref<ReadonlyArray<ReadonlyArray<ChatImageAttachment>>>;
    /** The session's folder, where practice folders go. */
    readonly root?: string;
    /** A worktree an older release recorded for the session. */
    readonly worktreePath?: string;
    readonly dispatched?: Ref.Ref<ReadonlyArray<OrchestrationV2ServerCommand>>;
    readonly spawn?: (command: Spawned) => Effect.Effect<ChildProcessSpawner.ChildProcessHandle>;
    /** Whether the session runs outside any notebook. */
    readonly scratch?: boolean;
    /** Each session's notebook, as the thread shell reports it; "project-learning" otherwise. */
    readonly threadProjects?: Readonly<Record<string, string>>;
    readonly scratchProjects?: ReadonlyArray<string>;
    readonly deletedProjects?: ReadonlyArray<string>;
    readonly archivedProjects?: ReadonlyArray<string>;
    readonly notebook?: { readonly title: string; readonly projectIcon?: unknown };
    readonly projectUpdates?: Ref.Ref<ReadonlyArray<ProjectService.ProjectUpdateInput>>;
    /** Waiting for aprende's Python; succeeds unless given. */
    readonly python?: Effect.Effect<void, PracticeRuntimes.PracticeRuntimeError>;
    /** A database that outlives this layer, to restart the service over it. */
    readonly database?: typeof SqlitePersistence.layerMemory;
    /** Runs while a claim copies an attachment, before the copy is handed back. */
    readonly claiming?: Effect.Effect<void>;
    /** Runs when a message is sent, before it reaches the thread. */
    readonly sending?: Effect.Effect<void>;
    /** Whether the session is gone once an attachment has been claimed. */
    readonly sessionGoneAfterClaim?: boolean;
    /** Sessions that have had a turn. */
    readonly startedThreads?: ReadonlyArray<string>;
    /** Threads the app has no record of. */
    readonly unknownThreads?: ReadonlyArray<string>;
  },
) => {
  let claimed = false;
  const sendToThread: ThreadManagementService.ThreadManagementService["Service"]["sendToThread"] = (
    input,
  ) =>
    options?.sendError !== undefined
      ? Effect.fail(options.sendError)
      : options?.sendFails === true
        ? Effect.fail(
            new ThreadManagementService.ThreadManagementThreadArchivedError({
              threadId: input.threadId,
            }),
          )
        : Ref.update(sent, (texts) => [...texts, input.text]).pipe(
            Effect.andThen(
              options?.sentAttachments === undefined
                ? Effect.void
                : Ref.update(options.sentAttachments, (all) => [
                    ...all,
                    input.attachments as ReadonlyArray<ChatImageAttachment>,
                  ]),
            ),
            Effect.as({} as never),
          );
  return LearningService.layer.pipe(
    Layer.provide(
      Layer.mock(PracticeRuntimes.PracticeRuntimes)({
        env: Effect.succeed({ PATH: "/aprende/bin:/usr/bin" }),
        python: options?.python ?? Effect.void,
        warmPython: Effect.void,
        isMissing: (program) => Effect.succeed(program === "go"),
      }),
    ),
    Layer.provide(
      Layer.mock(ThreadManagementService.ThreadManagementService)({
        getThreadShell: (id) =>
          Effect.sync(() =>
            (options?.sessionGoneAfterClaim === true && claimed) ||
            options?.unknownThreads?.includes(id) === true
              ? null
              : ({
                  projectId: ProjectId.make(options?.threadProjects?.[id] ?? "project-learning"),
                  worktreePath: options?.worktreePath ?? null,
                  latestRunId: options?.startedThreads?.includes(id) === true ? "run-1" : null,
                  activeRunId: null,
                } as never),
          ),
        sendToThread: (input) =>
          (options?.sending ?? Effect.void).pipe(Effect.andThen(() => sendToThread(input))),
        dispatch: (command) =>
          options?.dispatched === undefined
            ? Effect.die("no dispatch expected")
            : Ref.update(options.dispatched, (commands) => [...commands, command]).pipe(
                Effect.as({} as never),
              ),
      }),
    ),
    Layer.provide(
      Layer.mock(ProjectService.ProjectService)({
        getById: (id) =>
          options?.deletedProjects?.includes(id) === true
            ? Effect.succeedNone
            : Effect.succeedSome({
                title: options?.notebook?.title ?? "Linear algebra",
                projectIcon: options?.notebook?.projectIcon ?? null,
                workspaceRoot: options?.root ?? process.cwd(),
                archivedAt:
                  options?.archivedProjects?.includes(id) === true
                    ? "2026-01-01T00:00:00.000Z"
                    : null,
              } as never),
        update: (input) =>
          options?.projectUpdates === undefined
            ? Effect.die("no project update expected")
            : Ref.update(options.projectUpdates, (updates) => [...updates, input]).pipe(
                Effect.as({} as never),
              ),
      }),
    ),
    Layer.provide(
      Layer.mock(ManagedProjectFolders.ManagedProjectFolders)({
        isScratchProject: (id) =>
          Effect.succeed(
            options?.scratch === true || options?.scratchProjects?.includes(id) === true,
          ),
        namedProjectsRoot: process.cwd(),
      }),
    ),
    Layer.provide(
      ProcessRunner.layer.pipe(
        Layer.provide(
          Layer.succeed(
            ChildProcessSpawner.ChildProcessSpawner,
            ChildProcessSpawner.make((command) =>
              options?.spawn === undefined
                ? Effect.die("no process expected")
                : options.spawn(command as unknown as Spawned),
            ),
          ),
        ),
      ),
    ),
    Layer.provideMerge(
      options?.claiming === undefined && options?.sessionGoneAfterClaim === undefined
        ? DocumentText.layer
        : Layer.mock(DocumentText.DocumentText)({
            ensure: () =>
              Effect.sync(() => {
                claimed = true;
              }).pipe(Effect.andThen(options.claiming ?? Effect.void), Effect.as(undefined)),
          }),
    ),
    Layer.provideMerge(ServerConfig.layerTest(process.cwd(), { prefix: "aprende-learning-" })),
    Layer.provideMerge(options?.database ?? SqlitePersistence.layerMemory),
    Layer.provideMerge(Layer.mergeAll(NodeServices.layer, NodeCrypto.layer)),
  );
};

const insertLegacyAssessment = Effect.fn(function* (
  id: ThreadId,
  data: Omit<LearningAssessment, "updatedAt">,
) {
  const sql = yield* SqlClient.SqlClient;
  const assessment = { ...data, updatedAt: DateTime.formatIso(yield* DateTime.now) };
  yield* sql`INSERT INTO learning_assessments (thread_id, assessment_json) VALUES (${id}, ${JSON.stringify(assessment)})`;
});

const measureQuestion = {
  purpose: "measure" as const,
  format: "choice" as const,
  question: "What does an edge mean?",
  options: ["A must come before B", "B must come before A", "They are unrelated"],
  correctOptions: [0],
  explanation: "Edges point from prerequisite to dependent.",
};

it.effect("distinguishes a briefed lesson without its first exercise from a blank thread", () =>
  Effect.gen(function* () {
    const sent = yield* Ref.make<ReadonlyArray<string>>([]);
    yield* Effect.gen(function* () {
      const learning = yield* LearningService.LearningService;
      assert.isUndefined((yield* learning.getThreadState(threadId)).awaitingFirstExercise);
      yield* learning.sessionOpening(threadId);
      assert.isTrue((yield* learning.getThreadState(threadId)).awaitingFirstExercise);
      yield* learning.askQuestion(threadId, measureQuestion);
      assert.isUndefined((yield* learning.getThreadState(threadId)).awaitingFirstExercise);
    }).pipe(Effect.provide(makeLayer(sent)));
  }),
);

it.effect("keeps the committed answer on the server until the learner answers once", () =>
  Effect.gen(function* () {
    const sent = yield* Ref.make<ReadonlyArray<string>>([]);
    yield* Effect.gen(function* () {
      const learning = yield* LearningService.LearningService;
      const { questionId } = yield* learning.askQuestion(threadId, measureQuestion);

      const before = (yield* learning.getThreadState(threadId)).questions[0]!;
      assert.equal(before.status, "open");
      assert.isNull(before.reveal);
      const correctIndex = before.options.indexOf("A must come before B");

      const result = yield* learning.answer({
        threadId,
        questionId,
        selectedOptions: [correctIndex],
        dontKnow: false,
      });
      assert.isTrue(result.question.answer?.correct);
      assert.deepEqual(result.question.reveal?.correctOptions, [correctIndex]);

      const texts = yield* Ref.get(sent);
      assert.equal(texts.length, 1);
      assert.equal(learningAnswerMessageQuestionId(texts[0]!), questionId);

      const again = yield* learning
        .answer({ threadId, questionId, selectedOptions: [correctIndex], dontKnow: false })
        .pipe(Effect.exit);
      assert.isTrue(Exit.isFailure(again));
      assert.equal((yield* Ref.get(sent)).length, 1);

      const wrongThread = yield* learning
        .answer({ threadId: otherThreadId, questionId, selectedOptions: [0], dontKnow: false })
        .pipe(Effect.exit);
      assert.isTrue(Exit.isFailure(wrongThread));
    }).pipe(Effect.provide(makeLayer(sent)));
  }),
);

it.effect("reopens the question when the answer cannot reach the tutor", () =>
  Effect.gen(function* () {
    const sent = yield* Ref.make<ReadonlyArray<string>>([]);
    yield* Effect.gen(function* () {
      const learning = yield* LearningService.LearningService;
      const { questionId } = yield* learning.askQuestion(threadId, measureQuestion);
      const exit = yield* learning
        .answer({ threadId, questionId, selectedOptions: [0], dontKnow: false })
        .pipe(Effect.exit);
      assert.isTrue(Exit.isFailure(exit));
      const question = (yield* learning.getThreadState(threadId)).questions[0]!;
      assert.equal(question.status, "open");
      assert.isNull(question.answer);
    }).pipe(Effect.provide(makeLayer(sent, { sendFails: true })));
  }),
);

it.effect("sends the learner's opening taps with their next answer, once", () =>
  Effect.gen(function* () {
    const sent = yield* Ref.make<ReadonlyArray<string>>([]);
    yield* Effect.gen(function* () {
      const learning = yield* LearningService.LearningService;
      yield* learning.setOpeningContext({ threadId, familiarity: "new", purpose: null });
      yield* learning.setOpeningContext({ threadId, familiarity: "basics", purpose: "exam" });
      yield* learning.setOpeningContext({
        threadId: otherThreadId,
        familiarity: "fluent",
        purpose: null,
      });
      const answerNext = Effect.gen(function* () {
        const { questionId } = yield* learning.askQuestion(threadId, measureQuestion);
        yield* learning.answer({ threadId, questionId, selectedOptions: [0], dontKnow: false });
        return (yield* Ref.get(sent)).at(-1)!;
      });

      const first = yield* answerNext;
      assert.include(first, "I know some basics");
      assert.include(first, "an exam");
      assert.notInclude(first, "new to me");
      assert.notInclude(first, "I use it often");
      assert.notInclude(yield* answerNext, "About me");
    }).pipe(Effect.provide(makeLayer(sent)));
  }),
);

it.effect("replaces an unanswered question and derives the phase and current node", () =>
  Effect.gen(function* () {
    const sent = yield* Ref.make<ReadonlyArray<string>>([]);
    yield* Effect.gen(function* () {
      const learning = yield* LearningService.LearningService;
      const first = yield* learning.askQuestion(threadId, measureQuestion);
      assert.equal((yield* learning.getThreadState(threadId)).phase, "measure");

      yield* insertLegacyAssessment(threadId, {
        goal: "Understand plans",
        strands: [{ name: "Graphs", level: "partial", solid: "Nodes", breaksAt: "Edges" }],
      });
      const measured = yield* learning.getThreadState(threadId);
      assert.equal(measured.phase, "plan");
      assert.deepEqual(
        { strands: measured.assessment?.strands, summary: measured.assessment?.summary },
        {
          strands: [{ name: "Graphs", level: "partial", solid: "Nodes", breaksAt: "Edges" }],
          summary: undefined,
        },
      );

      const cycle = yield* learning
        .setPlan(threadId, {
          nodes: [
            { id: "a", title: "A", approach: "problem" },
            { id: "b", title: "B", approach: "problem" },
          ],
          edges: [
            { from: "a", to: "b" },
            { from: "b", to: "a" },
          ],
        })
        .pipe(Effect.exit);
      assert.isTrue(Exit.isFailure(cycle));
      yield* learning.setPlan(threadId, {
        nodes: [
          { id: "a", title: "A", approach: "problem" },
          { id: "b", title: "B", approach: "problem" },
        ],
        edges: [{ from: "a", to: "b" }],
      });

      const second = yield* learning.askQuestion(threadId, {
        ...measureQuestion,
        purpose: "check",
        planNodeId: "b",
      });
      const state = yield* learning.getThreadState(threadId);
      assert.equal(state.phase, "teach");
      assert.equal(state.currentNodeId, "b");
      assert.deepEqual(
        state.questions.map((question) => [question.id, question.status]),
        [
          [first.questionId, "skipped"],
          [second.questionId, "open"],
        ],
      );
    }).pipe(Effect.provide(makeLayer(sent)));
  }),
);

const problemDraft = {
  written: "writing" as const,
  mode: "compose" as const,
  statement: "Order: build, test, deploy, where deploy needs test and test needs build.",
  targets: ["prerequisites first"],
  modelSolution: "Build, then test, then deploy.",
  hints: ["What has no prerequisite?", "Build comes first."],
};

it.effect("keeps the solution and unrevealed hints on the server until the tutor concludes", () =>
  Effect.gen(function* () {
    const sent = yield* Ref.make<ReadonlyArray<string>>([]);
    yield* Effect.gen(function* () {
      const learning = yield* LearningService.LearningService;
      const { problemId } = yield* learning.poseProblem(threadId, problemDraft);
      const problemOf = Effect.map(
        learning.getThreadState(threadId),
        (state) => state.problems[0]!,
      );

      const posed = yield* problemOf;
      assert.equal(posed.status, "open");
      assert.isNull(posed.workspace);
      assert.deepEqual(posed.parts, []);
      assert.deepEqual(posed.hints, []);
      assert.equal(posed.hintCount, 2);
      assert.isNull(posed.modelSolution);

      const first = yield* learning.revealHint({ threadId, problemId });
      assert.deepEqual(first.problem.hints, ["What has no prerequisite?"]);
      const second = yield* learning.revealHint({ threadId, problemId });
      assert.deepEqual(second.problem.hints, problemDraft.hints);
      assert.equal(second.problem.hintsUsed, 2);
      assert.isTrue(
        Exit.isFailure(yield* learning.revealHint({ threadId, problemId }).pipe(Effect.exit)),
      );

      const early = yield* learning
        .concludeProblem(threadId, { problemId, outcome: "solved", verdict: "Yes.", retest: false })
        .pipe(Effect.exit);
      assert.isTrue(Exit.isFailure(early));

      const work = { threadId, problemId, text: "Build, test, deploy.", gaveUp: false };
      const submitted = yield* learning.submitSolution(work);
      assert.equal(submitted.problem.status, "submitted");
      assert.notProperty(submitted.problem.attempt!, "drawing");
      assert.isNull(submitted.problem.modelSolution);
      assert.isTrue(Exit.isFailure(yield* learning.submitSolution(work).pipe(Effect.exit)));
      assert.isTrue(
        Exit.isFailure(yield* learning.revealHint({ threadId, problemId }).pipe(Effect.exit)),
      );
      const texts = yield* Ref.get(sent);
      assert.equal(texts.length, 1);
      assert.equal(learningSolutionMessageProblemId(texts[0]!), problemId);
      assert.include(texts[0]!, "Hints used: 2 of 2");

      const wrongThread = yield* learning
        .concludeProblem(otherThreadId, {
          problemId,
          outcome: "solved",
          verdict: "Yes.",
          retest: false,
        })
        .pipe(Effect.exit);
      assert.isTrue(Exit.isFailure(wrongThread));
      yield* learning.concludeProblem(threadId, {
        problemId,
        outcome: "solved",
        verdict: "Right order.",
        retest: true,
      });
      const concluded = yield* problemOf;
      assert.equal(concluded.status, "concluded");
      assert.equal(concluded.modelSolution, problemDraft.modelSolution);
      assert.equal(concluded.conclusion?.retest, true);
      assert.isTrue(
        Exit.isFailure(
          yield* learning
            .concludeProblem(threadId, {
              problemId,
              outcome: "missed",
              verdict: "No.",
              retest: false,
            })
            .pipe(Effect.exit),
        ),
      );
    }).pipe(Effect.provide(makeLayer(sent)));
  }),
);

it.effect("keeps a problem's parts and one trimmed answer per part", () =>
  Effect.gen(function* () {
    const sent = yield* Ref.make<ReadonlyArray<string>>([]);
    yield* Effect.gen(function* () {
      const learning = yield* LearningService.LearningService;
      const parts = ["Type of `a`", "Type of `theme.mode`"];
      const { problemId } = yield* learning.poseProblem(threadId, { ...problemDraft, parts });
      assert.deepEqual((yield* learning.getThreadState(threadId)).problems[0]!.parts, parts);

      const { problem } = yield* learning.submitSolution({
        threadId,
        problemId,
        gaveUp: false,
        answers: [" number ", ""],
      });
      assert.deepEqual(problem.attempt?.answers, ["number", ""]);
      assert.isUndefined(problem.attempt?.text);
    }).pipe(Effect.provide(makeLayer(sent)));
  }),
);

const matchDraft = {
  mode: "discriminate" as const,
  statement: "Which service fits each scenario?",
  targets: ["Azure Arc", "Azure VMware Solution"],
  modelSolution: "Use Arc for hybrid systems and Azure VMware Solution for vSphere.",
  hints: ["Where does each workload end up running?"],
  match: {
    options: [
      "Azure Arc",
      "Azure VMware Solution",
      "Azure Stack HCI",
      "Azure Migrate",
      "Azure Site Recovery",
    ],
    items: [
      { prompt: "Servers on-premises and in Google Cloud", answer: 0 },
      { prompt: "Everything on vSphere, moving to Azure", answer: 1 },
      { prompt: "Kubernetes in another cloud", answer: 0 },
    ],
  },
};

/** Picks by option name, wherever the shuffle put it; null is "I don't know". */
const picksOf = (problem: LearningProblemView, names: ReadonlyArray<string | null>) =>
  names.map((name) => (name === null ? null : problem.match!.options.indexOf(name)));

it.effect("grades and concludes a match on submit, keeping its answers until then", () =>
  Effect.gen(function* () {
    const sent = yield* Ref.make<ReadonlyArray<string>>([]);
    yield* Effect.gen(function* () {
      const learning = yield* LearningService.LearningService;
      const { problemId } = yield* learning.poseProblem(threadId, matchDraft);
      const posed = (yield* learning.getThreadState(threadId)).problems[0]!;
      assert.sameMembers([...posed.match!.options], matchDraft.match.options);
      // Stored in the learner's order, so picks keep their meaning whatever the shuffle becomes.
      const sql = yield* SqlClient.SqlClient;
      const [stored] = yield* sql<{ match_json: string }>`
        SELECT match_json FROM learning_problems WHERE problem_id = ${problemId}
      `;
      const storedMatch: {
        readonly options: ReadonlyArray<string>;
        readonly items: ReadonlyArray<{ readonly answer: number }>;
      } = JSON.parse(stored!.match_json);
      assert.deepEqual(storedMatch.options, posed.match!.options);
      assert.deepEqual(
        storedMatch.items.map((item) => storedMatch.options[item.answer]),
        ["Azure Arc", "Azure VMware Solution", "Azure Arc"],
      );
      assert.deepEqual(
        posed.match!.items.map((item) => [item.prompt, item.answer, item.correct]),
        matchDraft.match.items.map((item) => [item.prompt, null, null]),
      );
      const conclude = learning.concludeProblem(threadId, {
        problemId,
        outcome: "solved",
        verdict: "Yes.",
        retest: false,
      });
      assert.include((yield* Effect.flip(conclude)).message, "match");

      const work = {
        threadId,
        problemId,
        gaveUp: false,
        picks: picksOf(posed, ["Azure Arc", "Azure Arc", null]),
      };
      const { problem } = yield* learning.submitSolution(work);
      assert.equal(problem.status, "concluded");
      assert.deepEqual(problem.attempt?.picks, work.picks);
      assert.deepEqual(
        problem.match!.items.map((item) => [problem.match!.options[item.answer!], item.correct]),
        [
          ["Azure Arc", true],
          ["Azure VMware Solution", false],
          ["Azure Arc", false],
        ],
      );
      assert.equal(problem.modelSolution, matchDraft.modelSolution);
      assert.deepEqual(
        [problem.conclusion?.outcome, problem.conclusion?.retest, problem.conclusion?.verdict],
        ["partial", false, "1 of 3 right."],
      );
      // Two submits can race; the second grades nothing and tells the tutor nothing.
      assert.isTrue(Exit.isFailure(yield* learning.submitSolution(work).pipe(Effect.exit)));
      const texts = yield* Ref.get(sent);
      assert.equal(texts.length, 1);
      assert.equal(learningSolutionMessageProblemId(texts[0]!), problemId);
      assert.include(texts[0]!, "concluded it: partial, 1 of 3 right.");
      assert.include(texts[0]!, "Do not call conclude_problem");
      assert.include((yield* Effect.flip(conclude)).message, "match");
      assert.equal((yield* learning.getThreadState(threadId)).problems[0]!.status, "concluded");
    }).pipe(Effect.provide(makeLayer(sent)));
  }),
);

it.effect("keeps the app's grade when the result cannot reach the tutor", () =>
  Effect.gen(function* () {
    const sent = yield* Ref.make<ReadonlyArray<string>>([]);
    yield* Effect.gen(function* () {
      const learning = yield* LearningService.LearningService;
      const { problemId } = yield* learning.poseProblem(threadId, matchDraft);
      // Giving up scores no picks, even ones a client sends.
      const { problem } = yield* learning.submitSolution({
        threadId,
        problemId,
        gaveUp: true,
        picks: [0, 1, null],
      });
      assert.equal(problem.status, "concluded");
      assert.equal(problem.conclusion?.outcome, "missed");
      assert.isUndefined(problem.attempt?.picks);
      assert.deepEqual((yield* learning.getThreadState(threadId)).problems[0], problem);
    }).pipe(Effect.provide(makeLayer(sent, { sendFails: true })));
  }),
);

it.effect("reopens the problem when the work cannot reach the tutor", () =>
  Effect.gen(function* () {
    const sent = yield* Ref.make<ReadonlyArray<string>>([]);
    yield* Effect.gen(function* () {
      const learning = yield* LearningService.LearningService;
      const { problemId } = yield* learning.poseProblem(threadId, problemDraft);
      const exit = yield* learning
        .submitSolution({ threadId, problemId, gaveUp: true })
        .pipe(Effect.exit);
      assert.isTrue(Exit.isFailure(exit));
      const problem = (yield* learning.getThreadState(threadId)).problems[0]!;
      assert.equal(problem.status, "open");
      assert.isNull(problem.attempt);
    }).pipe(Effect.provide(makeLayer(sent, { sendFails: true })));
  }),
);

it.effect("keeps one card open at a time and retests only problems of the same session", () =>
  Effect.gen(function* () {
    const sent = yield* Ref.make<ReadonlyArray<string>>([]);
    yield* Effect.gen(function* () {
      const learning = yield* LearningService.LearningService;
      const question = yield* learning.askQuestion(threadId, measureQuestion);
      const first = yield* learning.poseProblem(threadId, problemDraft);
      const second = yield* learning.poseProblem(threadId, problemDraft);
      // The tutor is told when a card replaced one the learner had not answered.
      assert.deepEqual([question.replaced, first.replaced, second.replaced], [false, true, true]);
      const state = yield* learning.getThreadState(threadId);
      assert.equal(state.questions[0]!.id, question.questionId);
      assert.equal(state.questions[0]!.status, "skipped");
      assert.deepEqual(
        state.problems.map((problem) => [problem.id, problem.status]),
        [
          [first.problemId, "skipped"],
          [second.problemId, "open"],
        ],
      );

      yield* learning.submitSolution({ threadId, problemId: second.problemId, gaveUp: true });
      // Work waiting for a verdict blocks the next problem, so no attempt goes unjudged.
      const unjudged = yield* learning.poseProblem(threadId, problemDraft).pipe(Effect.exit);
      assert.isTrue(Exit.isFailure(unjudged));
      yield* learning.concludeProblem(threadId, {
        problemId: second.problemId,
        outcome: "missed",
        verdict: "Start from what has no prerequisite.",
        missType: "gap",
        retest: true,
      });

      const recorded = yield* learning.recordGraph(otherThreadId, {
        propositions: [{ key: "edge", name: "Edges", statement: "Edges point forward." }],
        chains: [],
      });
      const edgeId = recorded.propositions[0]!.id;
      const elsewhere = yield* learning.poseProblem(otherThreadId, {
        ...problemDraft,
        targets: [edgeId, "cycles"],
      });
      assert.deepEqual((yield* learning.getThreadState(otherThreadId)).problems[0]!.targets, [
        { name: "Edges", propositionId: edgeId },
        { name: "cycles", propositionId: null },
      ]);
      const foreign = yield* learning
        .poseProblem(threadId, { ...problemDraft, retestOf: elsewhere.problemId })
        .pipe(Effect.exit);
      assert.isTrue(Exit.isFailure(foreign));
      yield* learning.poseProblem(threadId, { ...problemDraft, retestOf: second.problemId });
      const retest = (yield* learning.getThreadState(threadId)).problems.at(-1)!;
      assert.equal(retest.retestOf, second.problemId);
    }).pipe(Effect.provide(makeLayer(sent)));
  }),
);

type Learning = LearningService.LearningService["Service"];

/** Poses a problem, submits work and concludes it, a second apart so the order is clear. */
const practise = Effect.fn(function* (
  learning: Learning,
  outcome: "solved" | "partial" | "missed",
  planNodeId?: string,
) {
  yield* TestClock.adjust("1 second");
  const { problemId } = yield* learning.poseProblem(threadId, {
    ...problemDraft,
    ...(planNodeId === undefined ? {} : { planNodeId }),
  });
  yield* learning.submitSolution({ threadId, problemId, text: "Work.", gaveUp: false });
  return yield* learning.concludeProblem(threadId, {
    problemId,
    outcome,
    verdict: "Judged.",
    retest: false,
  });
});

/** Asks a question on a plan node and answers it, a second after whatever came before. */
const answerOn = Effect.fn(function* (
  learning: Learning,
  planNodeId: string,
  answer: "right" | "wrong" | "dontKnow" | "recall" | "recallDontKnow",
  purpose: "predict" | "check" = "check",
) {
  yield* TestClock.adjust("1 second");
  const recall = answer === "recall" || answer === "recallDontKnow";
  const { questionId } = yield* learning.askQuestion(
    threadId,
    recall
      ? {
          purpose,
          format: "recall",
          written: "proof",
          question: "What does an edge mean?",
          modelAnswer: "A must come before B.",
          explanation: "Edges point from prerequisite to dependent.",
          planNodeId,
        }
      : { ...measureQuestion, purpose, planNodeId },
  );
  const options = (yield* learning.getThreadState(threadId)).questions.at(-1)!.options;
  const right = options.indexOf("A must come before B");
  yield* learning.answer({
    threadId,
    questionId,
    selectedOptions:
      recall || answer === "dontKnow"
        ? []
        : [answer === "right" ? right : (right + 1) % options.length],
    ...(answer === "recall" ? { text: "A comes first." } : {}),
    dontKnow: answer === "dontKnow" || answer === "recallDontKnow",
  });
});

it.effect("links a problem to a node of the plan and follows it as the current step", () =>
  Effect.gen(function* () {
    const sent = yield* Ref.make<ReadonlyArray<string>>([]);
    yield* Effect.gen(function* () {
      const learning = yield* LearningService.LearningService;
      const early = yield* learning
        .poseProblem(threadId, { ...problemDraft, planNodeId: "a" })
        .pipe(Effect.flip);
      assert.include(early.message, "set_plan");
      yield* learning.setPlan(threadId, {
        nodes: [
          { id: "a", title: "A", approach: "problem" },
          { id: "b", title: "B", approach: "problem" },
        ],
        edges: [{ from: "a", to: "b" }],
      });
      const unknown = yield* learning
        .poseProblem(threadId, { ...problemDraft, planNodeId: "zz" })
        .pipe(Effect.flip);
      assert.include(unknown.message, "not a node");

      yield* answerOn(learning, "a", "right");
      assert.equal((yield* learning.getThreadState(threadId)).currentNodeId, "a");
      yield* practise(learning, "solved", "b");
      const state = yield* learning.getThreadState(threadId);
      assert.equal(state.problems.at(-1)?.planNodeId, "b");
      assert.equal(state.currentNodeId, "b");

      // A problem on no node leaves the learner where they were.
      yield* practise(learning, "solved");
      const after = yield* learning.getThreadState(threadId);
      assert.isNull(after.problems.at(-1)?.planNodeId);
      assert.equal(after.currentNodeId, "b");
      yield* answerOn(learning, "a", "right");
      assert.equal((yield* learning.getThreadState(threadId)).currentNodeId, "a");
    }).pipe(Effect.provide(makeLayer(sent)));
  }),
);

it.effect("keeps an earned result with the completed topic until the learner starts another", () =>
  Effect.gen(function* () {
    const sent = yield* Ref.make<ReadonlyArray<string>>([]);
    yield* Effect.gen(function* () {
      const learning = yield* LearningService.LearningService;
      const projectId = ProjectId.make("project-learning");
      const outline = yield* learning.editOutline({
        projectId,
        ops: [
          { type: "add", title: "Plans" },
          { type: "add", title: "Schedules" },
        ],
      });
      const [plans, schedules] = outline.topics;
      const topic = Effect.map(learning.getThreadState(threadId), (state) => state.topic);
      // A session with no topic yet plans on the notebook's map and takes its steps' topic.
      assert.isNull(yield* topic);
      yield* learning.setPlan(threadId, {
        nodes: [
          ["edges", "Edges"],
          ["cycles", "Cycles"],
          ["order", "Order"],
          ["schedule", "Scheduling"],
          ["sort", "Sorting"],
        ].map(([id, title]) => ({
          id: id!,
          title: title!,
          approach: "problem",
          topicId: "Plans",
        })),
        edges: [],
      });
      assert.deepEqual(yield* topic, plans);

      yield* answerOn(learning, "edges", "wrong", "predict");
      yield* answerOn(learning, "cycles", "wrong");
      yield* answerOn(learning, "order", "recallDontKnow");
      yield* practise(learning, "missed", "schedule");
      yield* answerOn(learning, "sort", "right");
      // A prediction starts a step, and an ungraded recall does not clear a failed check.
      yield* answerOn(learning, "edges", "dontKnow", "predict");
      yield* answerOn(learning, "cycles", "recall");
      yield* answerOn(learning, "edges", "right");
      yield* practise(learning, "solved", "cycles");
      yield* answerOn(learning, "order", "recall");
      yield* practise(learning, "partial", "schedule");
      assert.deepEqual(yield* topic, plans);

      yield* answerOn(learning, "schedule", "right");
      const notebook = Option.getOrThrow(
        yield* learning.subscribeNotebook(projectId).pipe(Stream.runHead),
      );
      assert.deepEqual(
        notebook.outline.topics.map((entry) => entry.status),
        ["learned", "todo"],
      );
      // The next topic is a suggestion. The completed session is still the learner’s evidence.
      assert.deepEqual(yield* topic, { ...plans, status: "learned" });
      assert.equal(notebook.lessons.find((link) => link.threadId === threadId)?.topicId, plans!.id);
      assert.include((yield* Ref.get(sent)).at(-1), "“Schedules”");
      const statuses = Effect.map(learning.tutorOutline(threadId), (view) =>
        view.topics.map((entry) => entry.status),
      );

      // The finished topic's plan is not the next topic's, so more answers on it settle nothing.
      yield* answerOn(learning, "edges", "dontKnow", "predict");
      assert.deepEqual(yield* statuses, ["learned", "todo"]);

      // A plan for the next topic starts over, even on a step id the last plan used.
      yield* learning.setPlan(threadId, {
        nodes: [{ id: "edges", title: "Edges again", approach: "problem", topicId: schedules!.id }],
        edges: [],
      });
      assert.deepEqual(yield* topic, schedules);
      yield* answerOn(learning, "edges", "right");
      assert.deepEqual(yield* statuses, ["learned", "todo"]);
      yield* answerOn(learning, "edges", "right");
      assert.deepEqual(yield* statuses, ["learned", "todo"]);
      yield* practise(learning, "solved", "edges");
      assert.deepEqual(yield* statuses, ["learned", "learned"]);
    }).pipe(Effect.provide(makeLayer(sent)));
  }),
);

it.effect("settles a plan with no topic of its own only for the topic it was made for", () =>
  Effect.gen(function* () {
    const sent = yield* Ref.make<ReadonlyArray<string>>([]);
    yield* Effect.gen(function* () {
      const learning = yield* LearningService.LearningService;
      const projectId = ProjectId.make("project-learning");
      // Planned before the notebook had a map, so neither the plan nor its step names a topic.
      yield* learning.setPlan(threadId, {
        nodes: [{ id: "edges", title: "Edges", approach: "problem" }],
        edges: [],
      });
      const outline = yield* learning.editOutline({
        projectId,
        ops: [
          { type: "add", title: "Plans" },
          { type: "add", title: "Schedules" },
        ],
      });
      const [plans] = outline.topics;
      yield* learning.setLessonTopic({ projectId, threadId, topicId: plans!.id });
      const statuses = Effect.map(learning.tutorOutline(threadId), (view) =>
        view.topics.map((entry) => entry.status),
      );
      yield* practise(learning, "solved", "edges");
      assert.deepEqual(yield* statuses, ["learned", "todo"]);
      assert.equal((yield* learning.tutorOutline(threadId)).lessonTopicId, plans!.id);

      // Its checked steps were Plans' work, so more answers on them do not settle Schedules.
      yield* answerOn(learning, "edges", "right");
      assert.deepEqual(yield* statuses, ["learned", "todo"]);
    }).pipe(Effect.provide(makeLayer(sent)));
  }),
);

it.effect("leaves the topic to do when the answer that checks it cannot reach the tutor", () =>
  Effect.scoped(
    Effect.gen(function* () {
      const sent = yield* Ref.make<ReadonlyArray<string>>([]);
      const database = Layer.succeedContext(
        yield* Layer.build(SqlitePersistence.layerMemory.pipe(Layer.provide(NodeServices.layer))),
      );
      const statuses = Effect.gen(function* () {
        const learning = yield* LearningService.LearningService;
        const view = yield* learning.tutorOutline(threadId);
        return [view.topics.map((entry) => entry.status), view.lessonTopicId] as const;
      });
      const [first] = yield* Effect.gen(function* () {
        const learning = yield* LearningService.LearningService;
        yield* learning.setMap(threadId, mapOf(["Plans", "Schedules"]));
        yield* learning.setPlan(threadId, {
          nodes: [
            { id: "cycle", title: "Cycles", approach: "problem", topicId: "Plans" },
            { id: "edges", title: "Edges", approach: "problem", topicId: "Plans" },
          ],
          edges: [],
        });
        yield* practise(learning, "solved", "cycle");
        return (yield* learning.tutorOutline(threadId)).topics;
      }).pipe(Effect.provide(makeLayer(sent, { database })));

      yield* Effect.gen(function* () {
        const learning = yield* LearningService.LearningService;
        assert.isTrue(Exit.isFailure(yield* Effect.exit(answerOn(learning, "edges", "right"))));
        assert.equal((yield* learning.getThreadState(threadId)).questions.at(-1)?.status, "open");
        assert.deepEqual(yield* statuses, [["todo", "todo"], first!.id]);
      }).pipe(Effect.provide(makeLayer(sent, { database, sendFails: true })));

      // Answered again once the tutor can hear it, the topic settles then.
      yield* Effect.gen(function* () {
        const learning = yield* LearningService.LearningService;
        const open = (yield* learning.getThreadState(threadId)).questions.at(-1)!;
        yield* learning.answer({
          threadId,
          questionId: open.id,
          selectedOptions: [open.options.indexOf("A must come before B")],
          dontKnow: false,
        });
        assert.deepEqual((yield* statuses)[0], ["learned", "todo"]);
        assert.include((yield* Ref.get(sent)).at(-1), "“Plans”");
      }).pipe(Effect.provide(makeLayer(sent, { database })));
    }),
  ),
);

it.effect("moves the session to a later topic once work starts on its steps", () =>
  Effect.gen(function* () {
    const sent = yield* Ref.make<ReadonlyArray<string>>([]);
    yield* Effect.gen(function* () {
      const learning = yield* LearningService.LearningService;
      yield* learning.setMap(threadId, mapOf(["Plans", "Schedules", "Sorting"]));
      const [plans, schedules, sorting] = (yield* learning.tutorOutline(threadId)).topics;
      const view = learning.tutorOutline(threadId);
      const here = Effect.map(view, (outline) => outline.lessonTopicId);
      const step = (id: string, title: string, topicId?: string) => ({
        id,
        title,
        approach: "problem" as const,
        ...(topicId === undefined ? {} : { topicId }),
      });

      const offMap = yield* learning
        .setPlan(threadId, { nodes: [step("edges", "Edges", "t-nope")], edges: [] })
        .pipe(Effect.flip);
      assert.include(offMap.message, "is not on the map");
      // On a map every step says its topic: by id or title, by its own title, or through the plan's.
      const unplaced = yield* learning
        .setPlan(threadId, { nodes: [step("edges", "Edges")], edges: [] })
        .pipe(Effect.flip);
      assert.include(unplaced.message, "Give each step the map topic");
      yield* learning.setPlan(threadId, {
        nodes: [
          step("edges", "Edges", plans!.id),
          step("due", "schedules "),
          step("sort", "Ties", "Sorting"),
        ],
        edges: [],
      });
      const placed = (yield* learning.getThreadState(threadId)).plan?.nodes;
      assert.deepEqual(
        placed?.map((node) => node.topicId),
        [plans!.id, schedules!.id, sorting!.id],
      );

      const statuses = Effect.map(view, (outline) => outline.topics.map((topic) => topic.status));
      yield* answerOn(learning, "edges", "right");
      assert.equal(yield* here, plans!.id);
      // A check on a later topic's step moves the session there, and never back.
      yield* answerOn(learning, "due", "wrong");
      assert.equal(yield* here, schedules!.id);
      assert.equal((yield* learning.getThreadState(threadId)).plan?.topicId, schedules!.id);

      // Finishing a step does not move the session. Beginning the next one does.
      const result = yield* practise(learning, "solved", "due");
      assert.deepEqual(yield* statuses, ["todo", "learned", "todo"]);
      assert.equal(yield* here, schedules!.id);
      assert.include(result.note, "“Sorting”");
      yield* answerOn(learning, "sort", "wrong");
      assert.equal(yield* here, sorting!.id);

      // An earlier topic can still settle from its own work without moving the session.
      const stayed = yield* practise(learning, "solved", "edges");
      assert.deepEqual(yield* statuses, ["learned", "learned", "todo"]);
      assert.equal(yield* here, sorting!.id);
      assert.include(stayed.note, "The session stays on “Sorting”");

      // A plan naming a topic by title moves the session there, keeping what was checked.
      yield* learning.setPlan(threadId, {
        nodes: [step("edges", "Edges", "Plans")],
        edges: [],
        topicId: "Plans",
      });
      assert.equal(yield* here, plans!.id);
    }).pipe(Effect.provide(makeLayer(sent)));
  }),
);

it.effect(
  "a clean linked run settles its topic without a placement, text answer or tutor verdict",
  () =>
    Effect.gen(function* () {
      const sent = yield* Ref.make<ReadonlyArray<string>>([]);
      yield* Effect.gen(function* () {
        const learning = yield* LearningService.LearningService;
        yield* insertThread(threadId, "project-learning");
        yield* insertThread(otherThreadId, "project-learning");
        const { topics } = yield* learning.setMap(threadId, mapOf(["Percentages"]));
        const run = () =>
          learning.poseSequence(threadId, {
            title: "Out of a hundred",
            planNodeId: "rate",
            targets: ["Rates"],
            beats: [10, 20, 30].map((n) => ({
              kind: "cloze" as const,
              prompt: `${n} out of 100 is ___.`,
              options: [`${n}%`, "1%"],
              correct: 0,
              explanation: "The percent sign means out of a hundred.",
            })),
          });
        const topic = Effect.map(learning.getThreadState(threadId), (state) => state.topic?.status);
        const results = [0, 1, 2].map((beatIndex) => ({
          beatIndex,
          response: `${(beatIndex + 1) * 10}%`,
          passed: true,
          attempts: 1,
          durationMs: 200,
        }));
        const first = yield* run();
        const opening = yield* learning.getThreadState(threadId);
        assert.deepEqual(opening.plan?.nodes, [
          { id: "rate", title: "Out of a hundred", topicId: topics![0]!.id },
        ]);
        assert.equal(opening.currentNodeId, "rate");
        assert.equal(opening.plan?.topicId, topics![0]!.id);
        yield* learning
          .submitSequence({ threadId, sequenceId: first.sequenceId, results: results.slice(0, 2) })
          .pipe(Effect.flip);
        for (const invalid of [
          { response: "1%" },
          { response: "" },
          { skipped: true },
          { attempts: 0 },
        ]) {
          const rejected = yield* learning
            .submitSequence({
              threadId,
              sequenceId: first.sequenceId,
              results: results.map((beat, i) => (i === 0 ? { ...beat, ...invalid } : beat)),
            })
            .pipe(Effect.flip);
          assert.include(rejected.message, "Beat 1");
        }
        yield* learning.submitSequence({
          threadId,
          sequenceId: first.sequenceId,
          results: results.map((beat, i) =>
            i === 0 ? { ...beat, response: "1%", passed: false } : beat,
          ),
        });
        const instructions = yield* TutorInstructions.TutorInstructions;
        assert.include(
          yield* instructions.lessonState(threadId),
          "Last practice (needs another try): “Out of a hundred”",
        );
        assert.equal(yield* topic, "todo");
        yield* TestClock.adjust("1 second");
        const next = yield* run();
        assert.deepEqual((yield* learning.getThreadState(threadId)).plan, opening.plan);
        yield* learning.submitSequence({ threadId, sequenceId: next.sequenceId, results });
        assert.equal(yield* topic, "learned");
        const summary = "Last practice (verified): “Out of a hundred”";
        for (const record of [
          yield* instructions.lessonState(threadId),
          yield* learning.sessionOpening(otherThreadId),
        ]) {
          assert.include(record, summary);
          assert.notInclude(record, "The percent sign");
          assert.notInclude(record, "30%");
        }
        assert.include((yield* Ref.get(sent)).at(-1)!, "verified");
      }).pipe(Effect.provide(TutorInstructions.layer.pipe(Layer.provideMerge(makeLayer(sent)))));
    }),
);

it.effect("allows immediate practice on new ground and on previously worked steps", () =>
  Effect.gen(function* () {
    const sent = yield* Ref.make<ReadonlyArray<string>>([]);
    yield* Effect.gen(function* () {
      const learning = yield* LearningService.LearningService;
      const refusal = <A, E extends { readonly message: string }, R>(
        effect: Effect.Effect<A, E, R>,
      ) => Effect.map(Effect.flip(effect), (error) => error.message);
      yield* insertLegacyAssessment(threadId, {
        goal: "Understand plans",
        strands: [{ name: "Cycles", level: "new" }],
      });
      yield* learning.setPlan(threadId, { nodes: [{ id: "a", title: "A" }], edges: [] });
      yield* learning.poseProblem(threadId, { ...matchDraft, planNodeId: "a" });
      yield* learning.setPlan(threadId, {
        nodes: [{ id: "w", title: "W", approach: "worked" }],
        edges: [],
      });
      yield* learning.askQuestion(threadId, {
        ...measureQuestion,
        purpose: "check",
        planNodeId: "w",
      });
      assert.include(
        yield* refusal(learning.poseProblem(threadId, { ...matchDraft, planNodeId: "unknown" })),
        "not a node",
      );
      yield* learning.poseProblem(threadId, { ...matchDraft, planNodeId: "w", targets: [] });
      const linked = (yield* learning.getThreadState(threadId)).problems.at(-1)!;
      assert.deepEqual(linked.targets, [{ name: "W", propositionId: null }]);
      assert.include(
        yield* refusal(learning.poseProblem(threadId, { ...problemDraft, targets: [] })),
        "target",
      );
      yield* learning.poseProblem(threadId, problemDraft);
    }).pipe(Effect.provide(makeLayer(sent)));
  }),
);

it.effect("links propositions across sessions instead of duplicating them", () =>
  Effect.gen(function* () {
    const sent = yield* Ref.make<ReadonlyArray<string>>([]);
    yield* Effect.gen(function* () {
      const learning = yield* LearningService.LearningService;
      const first = yield* learning.recordGraph(threadId, {
        propositions: [
          {
            key: "edge",
            name: "Edges",
            statement: "An edge points from prerequisite to dependent.",
          },
          { key: "order", name: "Order", statement: "A valid order lists prerequisites first." },
        ],
        chains: [{ premises: ["edge"], conclusion: "order" }],
      });
      const edgeId = first.propositions.find((entry) => entry.key === "edge")!.id;

      yield* learning.recordGraph(otherThreadId, {
        propositions: [{ key: "same", name: "Edges", statement: "Same idea.", sameAs: edgeId }],
        chains: [],
      });
      const unknown = yield* learning
        .recordGraph(otherThreadId, {
          propositions: [],
          chains: [{ premises: ["missing"], conclusion: edgeId }],
        })
        .pipe(Effect.exit);
      assert.isTrue(Exit.isFailure(unknown));

      const sql = yield* SqlClient.SqlClient;
      for (const [id, deletedAt] of [
        [threadId, null],
        [otherThreadId, "2026-01-02T00:00:00.000Z"],
      ] as const) {
        yield* sql`INSERT INTO orchestration_v2_projection_threads ${sql.insert({
          thread_id: id,
          project_id: "project-learning",
          title: "Dependency maps",
          default_provider: "claude",
          runtime_mode: "auto",
          interaction_mode: "default",
          created_at: "2026-01-01T00:00:00.000Z",
          updated_at: "2026-01-01T00:00:00.000Z",
          deleted_at: deletedAt,
          payload_json: "{}",
        })}`;
      }

      const knowledge = yield* learning.getKnowledge();
      // Deleted sessions drop out, so the client never links to a thread that is gone.
      assert.deepEqual(knowledge.sessions, [
        {
          threadId,
          projectId: ProjectId.make("project-learning"),
          title: "Dependency maps",
          createdAt: "2026-01-01T00:00:00.000Z",
        },
      ]);
      assert.equal(knowledge.propositions.length, 2);
      assert.sameMembers(
        [...knowledge.propositions.find((entry) => entry.id === edgeId)!.sourceThreadIds],
        [threadId, otherThreadId],
      );
      assert.equal(knowledge.chains.length, 1);
      const found = yield* learning.searchGraph(threadId, { query: "prerequisites order" });
      // The chain into "Order" brings its premise along.
      assert.deepEqual(
        found.propositions.map((entry) => entry.name),
        ["Order", "Edges"],
      );
    }).pipe(Effect.provide(makeLayer(sent)));
  }),
);

it.effect("keeps search and review to the lesson's notebook, and loses nothing outside one", () =>
  Effect.gen(function* () {
    const sent = yield* Ref.make<ReadonlyArray<string>>([]);
    const thread = (name: string) => ThreadId.make(`thread-${name}`);
    const threadProjects = {
      [thread("algebra")]: "algebra",
      [thread("chemistry")]: "chemistry",
      [thread("scratch")]: "scratch",
      // Recorded in chemistry, then moved to algebra.
      [thread("moved")]: "chemistry",
      // Deleted outright, so only the recorded notebook is left.
      [thread("gone")]: "algebra",
      [thread("closed")]: "closed",
      [thread("shelved")]: "shelved",
    };
    yield* Effect.gen(function* () {
      const learning = yield* LearningService.LearningService;
      const sql = yield* SqlClient.SqlClient;
      const record = Effect.fn(function* (
        name: string,
        propositions: ReadonlyArray<{ name: string; statement: string; sameAs?: string }>,
        chains: ReadonlyArray<{ premises: ReadonlyArray<string>; conclusion: string }> = [],
      ) {
        const recorded = yield* learning.recordGraph(thread(name), {
          propositions: propositions.map((entry, index) => ({ key: `k${index}`, ...entry })),
          chains,
        });
        return recorded.propositions.map((entry) => entry.id);
      });
      const [quadratic, degree, discriminant] = yield* record(
        "algebra",
        [
          { name: "Ecuación cuadrática", statement: "Una ecuación de grado dos." },
          { name: "Grado", statement: "El mayor exponente." },
          { name: "Discriminante", statement: "Dice cuántas raíces hay." },
        ],
        [
          { premises: ["k1"], conclusion: "k0" },
          { premises: ["k0"], conclusion: "k2" },
        ],
      );
      const [chemical] = yield* record("chemistry", [
        { name: "Ecuación química", statement: "Balancea átomos." },
        // Met again in chemistry, so it belongs there too.
        { name: "Ecuación cuadrática", statement: "Same idea.", sameAs: quadratic! },
      ]);
      const [line] = yield* record("scratch", [
        { name: "Ecuación de la recta", statement: "y = mx + b." },
      ]);
      const [linear] = yield* record("moved", [
        { name: "Ecuación lineal", statement: "ax + b = 0." },
      ]);
      const [cubic] = yield* record("gone", [
        { name: "Ecuación cúbica", statement: "Grado tres." },
      ]);
      const [exponential] = yield* record("closed", [
        { name: "Ecuación exponencial", statement: "La incógnita en el exponente." },
      ]);
      const [shelved] = yield* record("shelved", [
        { name: "Logaritmo", statement: "El exponente que da un número." },
      ]);
      yield* sql`INSERT INTO orchestration_v2_projection_threads ${sql.insert({
        thread_id: thread("moved"),
        project_id: "algebra",
        title: "Lineales",
        default_provider: "claude",
        runtime_mode: "auto",
        interaction_mode: "default",
        created_at: "2026-01-01T00:00:00.000Z",
        updated_at: "2026-01-01T00:00:00.000Z",
        deleted_at: null,
        payload_json: "{}",
      })}`;

      const search = (from: ThreadId, allNotebooks?: boolean) =>
        learning.searchGraph(from, { query: "ecuacion", allNotebooks });
      const everyEquation = [quadratic, chemical, line, linear, cubic, exponential];

      const inAlgebra = yield* search(thread("algebra"));
      assert.equal(inAlgebra.propositions[0]?.id, quadratic);
      // Chains both ways around a match bring the propositions they name.
      assert.sameMembers(
        inAlgebra.propositions.map((entry) => entry.id),
        [quadratic, line, linear, cubic, exponential, degree, discriminant],
      );
      assert.equal(inAlgebra.chains.length, 2);

      const inChemistry = yield* search(thread("chemistry"));
      assert.sameMembers(
        inChemistry.propositions.map((entry) => entry.id),
        [chemical, quadratic, line, exponential, degree, discriminant],
      );
      for (const everywhere of [
        yield* search(thread("chemistry"), true),
        yield* search(thread("scratch")),
      ])
        assert.sameMembers(
          everywhere.propositions.map((entry) => entry.id),
          [...everyEquation, degree, discriminant],
        );

      yield* TestClock.adjust("1 day");
      const dueFrom = (from: ThreadId, allNotebooks?: boolean) =>
        Effect.map(learning.dueForReview(from, { allNotebooks }), (due) =>
          due.propositions.map((entry) => entry.id),
        );
      assert.sameMembers(yield* dueFrom(thread("chemistry")), [
        chemical,
        quadratic,
        line,
        exponential,
      ]);
      assert.sameMembers(yield* dueFrom(thread("chemistry"), true), [
        ...everyEquation,
        degree,
        discriminant,
        shelved,
      ]);

      // Home lists neither quick questions nor archived or deleted notebooks, so their ideas are
      // apart; a snoozed idea is in none.
      yield* learning.snoozeReview({ propositionIds: [degree!], days: 7 });
      const today = yield* learning.studyToday();
      assert.sameMembers(
        today.notebooks.map((notebook) => notebook.projectId),
        ["algebra", "chemistry"],
      );
      assert.notInclude(
        today.notebooks.flatMap((notebook) => notebook.batch.map((entry) => entry.id)),
        degree,
      );
      assert.deepEqual(today.loose, { due: 3 });
    }).pipe(
      Effect.provide(
        makeLayer(sent, {
          threadProjects,
          scratchProjects: ["scratch"],
          deletedProjects: ["closed"],
          archivedProjects: ["shelved"],
        }),
      ),
    );
  }),
);

interface StoredReview {
  readonly box: number;
  readonly stability: number | null;
  readonly difficulty: number | null;
  readonly reps: number;
  readonly lapses: number;
  readonly last_reviewed_at: string | null;
  readonly last_lapse_at: string | null;
  readonly snoozed_until: string | null;
}

const storedReview = Effect.fn(function* (propositionId: string) {
  const sql = yield* SqlClient.SqlClient;
  const rows = yield* sql<StoredReview>`
    SELECT box, stability, difficulty, reps, lapses, last_reviewed_at, last_lapse_at, snoozed_until
    FROM learning_reviews WHERE proposition_id = ${propositionId}
  `;
  return rows[0] ?? null;
});

it.effect("a missed sequence lapses a single surviving target once after a merge", () =>
  Effect.gen(function* () {
    const sent = yield* Ref.make<ReadonlyArray<string>>([]);
    yield* Effect.gen(function* () {
      const learning = yield* LearningService.LearningService;
      const { propositions } = yield* learning.recordGraph(threadId, {
        propositions: [
          { key: "half", name: "Half", statement: "One of two equal shares." },
          { key: "mid", name: "Fifty percent", statement: "One half of the whole." },
        ],
        chains: [],
      });
      const keepId = propositions[0]!.id;
      const mergeId = propositions[1]!.id;
      const { sequenceId } = yield* learning.poseSequence(threadId, {
        title: "Equal shares",
        targets: [keepId, mergeId],
        beats: [4, 6].map((value) => ({
          kind: "choice" as const,
          prompt: `What is half of ${value}?`,
          options: [String(value / 2), String(value)],
          correct: 0,
          explanation: "Divide the whole by two.",
        })),
      });
      yield* learning.mergePropositions({ keepId, mergeIds: [mergeId] });
      yield* learning.submitSequence({
        threadId,
        sequenceId,
        results: [4, 6].map((value, beatIndex) => ({
          beatIndex,
          passed: false,
          attempts: 1,
          durationMs: 300,
          response: String(value),
        })),
      });
      assert.deepInclude(yield* storedReview(keepId), { lapses: 1, reps: 1 });
      assert.isNull(yield* storedReview(mergeId));
    }).pipe(Effect.provide(makeLayer(sent)));
  }),
);

it.effect("schedules practiced propositions for spaced review from practice outcomes", () =>
  Effect.gen(function* () {
    const sent = yield* Ref.make<ReadonlyArray<string>>([]);
    yield* Effect.gen(function* () {
      const learning = yield* LearningService.LearningService;
      const recorded = yield* learning.recordGraph(threadId, {
        propositions: [
          { key: "edge", name: "Edges", statement: "Edges point forward." },
          { key: "order", name: "Order", statement: "Prerequisites come first." },
        ],
        chains: [],
      });
      const [edgeId, orderId] = recorded.propositions.map((entry) => entry.id) as [string, string];
      const dueIds = Effect.map(learning.dueForReview(threadId, {}), (due) =>
        due.propositions.map((entry) => entry.id),
      );
      const practice = Effect.fn(function* (
        targets: ReadonlyArray<string>,
        outcome: "solved" | "missed",
      ) {
        const { problemId } = yield* learning.poseProblem(threadId, { ...problemDraft, targets });
        yield* learning.submitSolution({ threadId, problemId, text: "Work.", gaveUp: false });
        yield* learning.concludeProblem(threadId, {
          problemId,
          outcome,
          verdict: "Judged.",
          retest: false,
        });
      });

      assert.deepEqual(yield* dueIds, []);
      yield* TestClock.adjust("1 day");
      assert.sameMembers(yield* dueIds, [edgeId, orderId]);

      yield* practice([edgeId], "solved");
      assert.deepInclude(yield* storedReview(edgeId), { box: 1, reps: 1, stability: 2.3065 });
      assert.deepEqual(yield* dueIds, [orderId]);
      yield* practice([edgeId], "missed");
      assert.deepInclude(yield* storedReview(edgeId), { box: 0, reps: 2, lapses: 1 });

      yield* learning.snoozeReview({ propositionIds: [orderId], days: 7 });
      assert.deepEqual(yield* dueIds, []);
      // A snooze leaves a never-reviewed proposition without memory state.
      assert.deepInclude(yield* storedReview(orderId), {
        stability: null,
        reps: 0,
        last_reviewed_at: null,
      });
      yield* learning.snoozeReview({ propositionIds: [orderId], days: null });
      assert.deepEqual(yield* dueIds, [orderId]);

      // A weekly learner's first review waits five days, applied to what is already scheduled.
      yield* learning.updateProfile({ returnCadence: "weekly" });
      assert.deepEqual(yield* dueIds, []);
      yield* TestClock.adjust("4 days");
      assert.sameMembers(yield* dueIds, [edgeId, orderId]);

      // Home's pace is per idea: each problem's time split among its targets, the two quick
      // problems above taking none, one left open over 15 minutes ignored.
      const { questionId } = yield* learning.askQuestion(threadId, measureQuestion);
      yield* learning.answer({ threadId, questionId, selectedOptions: [0], dontKnow: false });
      yield* TestClock.adjust("1 day");
      for (const [minutes, targets] of [
        [4, [edgeId, orderId]],
        [6, [edgeId, orderId]],
        [2, [edgeId]],
        [20, [edgeId]],
      ] as const) {
        const { problemId } = yield* learning.poseProblem(threadId, { ...problemDraft, targets });
        yield* TestClock.adjust(`${minutes} minutes`);
        yield* learning.submitSolution({ threadId, problemId, text: "Work.", gaveUp: false });
        yield* learning.concludeProblem(threadId, {
          problemId,
          outcome: "solved",
          verdict: "Judged.",
          retest: false,
        });
      }
      // Problems on the first and last days, the answer between them.
      assert.deepInclude(yield* learning.studyToday(), { secondsPerIdea: 120, studiedDays: 3 });
    }).pipe(Effect.provide(makeLayer(sent)));
  }),
);

it.effect("moves reviews only for retests and the targets a verdict names as failed", () =>
  Effect.gen(function* () {
    const sent = yield* Ref.make<ReadonlyArray<string>>([]);
    yield* Effect.gen(function* () {
      const learning = yield* LearningService.LearningService;
      const recorded = yield* learning.recordGraph(threadId, {
        propositions: [
          { key: "edge", name: "Edges", statement: "Edges point forward." },
          { key: "order", name: "Order", statement: "Prerequisites come first." },
        ],
        chains: [],
      });
      const [edgeId, orderId] = recorded.propositions.map((entry) => entry.id) as [string, string];
      const dueOf = (id: string) =>
        Effect.map(
          learning.getKnowledge(),
          (knowledge) => knowledge.reviews.find((entry) => entry.propositionId === id)!.due,
        );
      const pose = Effect.fn(function* (
        targets: ReadonlyArray<string>,
        retestOf?: string | undefined,
      ) {
        const { problemId } = yield* learning.poseProblem(threadId, {
          ...problemDraft,
          targets,
          ...(retestOf === undefined ? {} : { retestOf }),
        });
        yield* learning.submitSolution({ threadId, problemId, text: "Work.", gaveUp: false });
        return problemId;
      });
      const conclude = (
        problemId: string,
        outcome: "solved" | "partial" | "missed",
        extra?: { readonly retest?: boolean; readonly failedTargets?: ReadonlyArray<string> },
      ) =>
        learning.concludeProblem(threadId, {
          problemId,
          outcome,
          verdict: "Judged.",
          retest: extra?.retest ?? false,
          ...(extra?.failedTargets === undefined ? {} : { failedTargets: extra.failedTargets }),
        });
      const problemOf = (problemId: string) =>
        Effect.map(learning.getThreadState(threadId), (state) =>
          state.problems.find((problem) => problem.id === problemId)!,
        );

      yield* TestClock.adjust("1 day");
      // A clean solve on a retest is the same session checking a repair, not a spaced review.
      const original = yield* pose(["prerequisites first"]);
      yield* conclude(original, "missed");
      yield* conclude(yield* pose([edgeId], original), "solved");
      assert.isNull(yield* storedReview(edgeId));

      // retest marks a later problem; it does not stop a miss from lapsing.
      yield* conclude(yield* pose([orderId]), "solved");
      yield* TestClock.adjust("2 days");
      yield* conclude(yield* pose([orderId]), "missed", { retest: true });
      assert.deepInclude(yield* storedReview(orderId), { reps: 2, lapses: 1 });
      // A second miss within 12 hours is the same lapse.
      yield* TestClock.adjust("11 hours");
      const lapsed = yield* storedReview(orderId);
      yield* conclude(yield* pose([orderId]), "missed");
      assert.deepEqual(yield* storedReview(orderId), lapsed);

      // A miss naming edge lapses it and leaves order beside it alone.
      yield* conclude(yield* pose([edgeId]), "solved");
      const order = yield* storedReview(orderId);
      yield* TestClock.adjust("1 day");
      yield* conclude(yield* pose([edgeId, orderId]), "missed", { failedTargets: [edgeId] });
      assert.deepInclude(yield* storedReview(edgeId), { box: 0, lapses: 1 });
      assert.deepEqual(yield* storedReview(orderId), order);

      // A partial answer lapses the named target and holds a due one beside it.
      yield* TestClock.adjust("2 days");
      assert.isTrue(yield* dueOf(edgeId));
      const edge = yield* storedReview(edgeId);
      yield* conclude(yield* pose([orderId, edgeId]), "partial", { failedTargets: [orderId] });
      assert.deepInclude(yield* storedReview(orderId), { lapses: 2 });
      const held = yield* storedReview(edgeId);
      assert.deepEqual(held, { ...edge!, last_reviewed_at: held!.last_reviewed_at });
      assert.notEqual(held!.last_reviewed_at, edge!.last_reviewed_at);
      assert.isFalse(yield* dueOf(edgeId));
      // ...and leaves one alone that is not due.
      yield* conclude(yield* pose([orderId, edgeId]), "partial", { failedTargets: [orderId] });
      assert.deepEqual(yield* storedReview(edgeId), held);

      // A name-only target still counts, so an unattributed miss cannot be blamed on edge.
      yield* conclude(yield* pose([edgeId, "cycles"]), "missed");
      assert.deepEqual(yield* storedReview(edgeId), held);
      yield* conclude(yield* pose([edgeId, "cycles"]), "missed", { failedTargets: [edgeId] });
      assert.deepInclude(yield* storedReview(edgeId), { lapses: 2 });

      const judged = yield* pose([edgeId, orderId]);
      for (const refused of [
        conclude(judged, "solved", { failedTargets: [edgeId] }),
        conclude(judged, "missed", { failedTargets: ["prop-unknown"] }),
        conclude(judged, "missed", { failedTargets: [" "] }),
      ]) {
        assert.isTrue(Exit.isFailure(yield* refused.pipe(Effect.exit)));
        const problem = yield* problemOf(judged);
        assert.equal(problem.status, "submitted");
        assert.isNull(problem.conclusion);
      }
      yield* conclude(judged, "missed", { failedTargets: [edgeId, ` ${edgeId} `, edgeId] });
      assert.deepEqual((yield* problemOf(judged)).conclusion?.failedTargets, [edgeId]);
    }).pipe(Effect.provide(makeLayer(sent)));
  }),
);

it.effect("holds a review on a solved match where a typed solve would lengthen it", () =>
  Effect.gen(function* () {
    const sent = yield* Ref.make<ReadonlyArray<string>>([]);
    yield* Effect.gen(function* () {
      const learning = yield* LearningService.LearningService;
      const recorded = yield* learning.recordGraph(threadId, {
        propositions: [
          { key: "judged", name: "Judged", statement: "The tutor judges it." },
          { key: "graded", name: "Graded", statement: "The app grades it." },
        ],
        chains: [],
      });
      const [judgedId, gradedId] = recorded.propositions.map((entry) => entry.id) as [
        string,
        string,
      ];
      const byTutor = Effect.fn(function* (outcome: "solved" | "partial" | "missed") {
        const { problemId } = yield* learning.poseProblem(threadId, {
          ...problemDraft,
          targets: [judgedId],
        });
        yield* learning.submitSolution({ threadId, problemId, text: "Work.", gaveUp: false });
        yield* learning.concludeProblem(threadId, {
          problemId,
          outcome,
          verdict: "Judged.",
          retest: false,
        });
      });
      // One target and no item targets, like a sort that practises one proposition.
      const byApp = Effect.fn(function* (names: ReadonlyArray<string | null> | "giveUp") {
        const { problemId } = yield* learning.poseProblem(threadId, {
          ...matchDraft,
          targets: [gradedId],
        });
        const posed = (yield* learning.getThreadState(threadId)).problems.at(-1)!;
        const { problem } = yield* learning.submitSolution(
          names === "giveUp"
            ? { threadId, problemId, gaveUp: true }
            : { threadId, problemId, gaveUp: false, picks: picksOf(posed, names) },
        );
        return problem.conclusion!;
      });
      const right = ["Azure Arc", "Azure VMware Solution", "Azure Arc"];
      // Weekly, so the first review falls due between four and five days in, in any time zone.
      yield* learning.updateProfile({ returnCadence: "weekly" });

      // A solved match before it is due changes nothing.
      yield* TestClock.adjust("13 hours");
      assert.equal((yield* byApp(right)).outcome, "solved");
      assert.isNull(yield* storedReview(gradedId));

      yield* TestClock.adjust("107 hours");
      yield* byTutor("solved");
      assert.equal((yield* byApp(right)).outcome, "solved");
      assert.deepInclude(yield* storedReview(judgedId), { reps: 1, stability: 2.3065 });
      assert.deepInclude(yield* storedReview(gradedId), {
        reps: 0,
        difficulty: null,
        box: 0,
        last_reviewed_at: DateTime.formatIso(yield* DateTime.now),
      });

      // A miss lapses either way.
      yield* TestClock.adjust("2 days");
      yield* byTutor("missed");
      assert.equal((yield* byApp("giveUp")).outcome, "missed");
      assert.deepInclude(yield* storedReview(gradedId), { lapses: 1, reps: 1 });
      assert.deepInclude(yield* storedReview(judgedId), { lapses: 1, reps: 2 });
    }).pipe(Effect.provide(makeLayer(sent)));
  }),
);

it.effect("moves Leitner reviews to FSRS on first read, keeping their due dates", () =>
  Effect.gen(function* () {
    const sent = yield* Ref.make<ReadonlyArray<string>>([]);
    yield* Effect.gen(function* () {
      const learning = yield* LearningService.LearningService;
      const sql = yield* SqlClient.SqlClient;
      const recorded = yield* learning.recordGraph(threadId, {
        propositions: [0, 1, 2, 3].map((box) => ({
          key: `box-${box}`,
          name: `Box ${box}`,
          statement: `Reviewed into box ${box}.`,
        })),
        chains: [],
      });
      const ids = recorded.propositions.map((entry) => entry.id);
      yield* learning.updateProfile({ returnCadence: "fewTimesAWeek" });
      yield* TestClock.adjust("1 day");
      const reviewedAt = DateTime.formatIso(yield* DateTime.now);
      // As an older build left them: three reviewed, one snoozed but never reviewed.
      for (const [box, id] of ids.entries())
        yield* sql`
          INSERT INTO learning_reviews (proposition_id, box, last_reviewed_at, snoozed_until)
          VALUES (${id}, ${box}, ${box === 3 ? null : reviewedAt}, ${box === 3 ? "2027-01-01T00:00:00.000Z" : null})
        `;

      // Home's read and the lesson's own list work the state out without saving it.
      const changesBefore = yield* sql<{ n: number }>`SELECT total_changes() AS n`;
      yield* learning.studyToday();
      const lessonIdeas = (yield* learning.getThreadState(threadId)).ideas;
      assert.deepEqual(yield* sql<{ n: number }>`SELECT total_changes() AS n`, changesBefore);

      // A read still answers when it cannot save the state it worked out.
      yield* sql`
        CREATE TRIGGER block_fsrs BEFORE UPDATE OF stability ON learning_reviews
        BEGIN SELECT RAISE(ABORT, 'read-only'); END
      `;
      const unsaved = (yield* learning.getKnowledge()).reviews;
      yield* learning.dueForReview(threadId, {});
      assert.isNull((yield* storedReview(ids[1]!))!.stability);
      yield* sql`DROP TRIGGER block_fsrs`;

      const reviews = (yield* learning.getKnowledge()).reviews;
      assert.deepEqual(unsaved, reviews);
      // Leitner for a few times a week waited 2, 4 and 8 days, to the start of the learner's day.
      const leitnerDue = (days: number) =>
        DateTime.formatIso(
          DateTime.startOf(
            DateTime.makeZonedUnsafe(Date.parse(reviewedAt) + days * 86_400_000, {
              timeZone: DateTime.zoneMakeLocal(),
            }),
            "day",
          ).pipe(DateTime.toUtc),
        );
      assert.deepEqual(
        ids.slice(0, 3).map((id) => reviews.find((review) => review.propositionId === id)!.dueAt),
        [2, 4, 8].map(leitnerDue),
      );
      assert.deepEqual(
        lessonIdeas.map((idea) => [idea.name, idea.dueAt, idea.due]),
        ids.map((id, box) => {
          const review = reviews.find((entry) => entry.propositionId === id)!;
          return [`Box ${box}`, review.dueAt, review.due];
        }),
      );
      for (const [box, id] of ids.slice(0, 3).entries())
        assert.deepInclude(yield* storedReview(id), {
          box,
          reps: box,
          last_reviewed_at: reviewedAt,
        });
      for (const id of ids.slice(0, 3)) assert.isNotNull((yield* storedReview(id))!.stability);
      assert.deepInclude(yield* storedReview(ids[3]!), { stability: null, last_reviewed_at: null });

      // A snooze moves the date the lesson that recorded the idea shows.
      const lessonShown = yield* Deferred.make<void>();
      const lesson = yield* learning.subscribeThread(threadId).pipe(
        Stream.tap(() => Deferred.succeed(lessonShown, undefined)),
        Stream.map((state) => state.ideas[0]!.dueAt),
        Stream.take(2),
        Stream.runCollect,
        Effect.forkChild({ startImmediately: true }),
      );
      yield* Deferred.await(lessonShown);
      yield* learning.snoozeReview({ propositionIds: [ids[0]!], days: 30 });
      const [dueBefore, dueAfter] = yield* Fiber.join(lesson);
      assert.isAbove(Date.parse(dueAfter!), Date.parse(dueBefore!));
    }).pipe(Effect.provide(makeLayer(sent)));
  }),
);

it.effect("lists due reviews the least retained first", () =>
  Effect.gen(function* () {
    const sent = yield* Ref.make<ReadonlyArray<string>>([]);
    yield* Effect.gen(function* () {
      const learning = yield* LearningService.LearningService;
      const sql = yield* SqlClient.SqlClient;
      const recorded = yield* learning.recordGraph(threadId, {
        propositions: [
          { key: "steady", name: "Steady", statement: "Long known, long overdue." },
          { key: "shaky", name: "Shaky", statement: "Barely known, just overdue." },
        ],
        chains: [],
      });
      const [steadyId, shakyId] = recorded.propositions.map((entry) => entry.id) as [
        string,
        string,
      ];
      yield* TestClock.adjust("60 days");
      const daysAgo = (days: number) =>
        Effect.map(DateTime.now, (now) => DateTime.formatIso(DateTime.subtract(now, { days })));
      for (const [id, stability, last] of [
        [steadyId, 30, yield* daysAgo(40)],
        [shakyId, 1, yield* daysAgo(3)],
      ] as const)
        yield* sql`
          INSERT INTO learning_reviews (proposition_id, box, stability, difficulty, reps, last_reviewed_at)
          VALUES (${id}, 3, ${stability}, 5, 3, ${last})
        `;

      const due = yield* learning.dueForReview(threadId, {});
      // Steady fell due ten days ago, shaky two; shaky is the more likely forgotten.
      assert.deepEqual(
        due.propositions.map((entry) => entry.id),
        [shakyId, steadyId],
      );
      assert.isTrue(due.propositions[1]!.dueAt < due.propositions[0]!.dueAt);
    }).pipe(Effect.provide(makeLayer(sent)));
  }),
);

it.effect("adds the learner profile to what the tutor runs on, never to the editable prompt", () =>
  Effect.gen(function* () {
    const sent = yield* Ref.make<ReadonlyArray<string>>([]);
    yield* Effect.gen(function* () {
      const learning = yield* LearningService.LearningService;
      assert.deepEqual(yield* learning.getProfile(), {});
      const empty = yield* learning.updateProfile({}).pipe(Effect.exit);
      assert.isTrue(Exit.isFailure(empty));

      yield* learning.updateProfile({ goalKind: "exam", language: "Spanish" });
      const saved = yield* learning.updateProfile({ language: null, explanationLength: "brief" });
      assert.deepEqual(saved, { goalKind: "exam", explanationLength: "brief" });
      const prompt = yield* learning.getTutorPrompt();
      assert.isTrue(prompt.isDefault);
      assert.equal(prompt.prompt, prompt.defaultPrompt);

      const { stateDir } = yield* ServerConfig;
      const instructions = yield* readTutorInstructions({
        fileSystem: yield* FileSystem.FileSystem,
        path: yield* Path.Path,
        stateDir,
      });
      assert.equal(instructions, `${prompt.defaultPrompt}\n\n${learnerProfileSection(saved)}`);
    }).pipe(Effect.provide(makeLayer(sent)));
  }),
);

const codingProblem = {
  ...problemDraft,
  statement: "Print the build order.",
  workspace: {
    name: "Build order",
    files: [
      { path: "main.py", contents: "print('todo')\n" },
      { path: "tests/test_main.py", contents: "import unittest\n" },
    ],
    checkCommand: "python3 -m unittest",
  },
};

it.effect("writes starter files into a fresh practice folder and never into an existing one", () =>
  Effect.gen(function* () {
    const fileSystem = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const root = yield* fileSystem.makeTempDirectoryScoped({ prefix: "aprende-practice-" });
    const removedWorktree = path.join(root, "removed-worktree");
    const sent = yield* Ref.make<ReadonlyArray<string>>([]);
    const dispatched = yield* Ref.make<ReadonlyArray<OrchestrationV2ServerCommand>>([]);
    yield* Effect.gen(function* () {
      const learning = yield* LearningService.LearningService;
      // A check whose program the learner lacks is refused before anything is written.
      const lacking = yield* Effect.flip(
        learning.poseProblem(threadId, {
          ...codingProblem,
          workspace: { ...codingProblem.workspace, checkCommand: "go test ./..." },
        }),
      );
      assert.include(lacking.message, "`go` is not installed");
      assert.isFalse(yield* fileSystem.exists(path.join(root, "practice")));

      const first = yield* learning.poseProblem(threadId, codingProblem);
      assert.deepInclude((yield* Ref.get(dispatched))[0], {
        type: "thread.metadata.update",
        threadId,
        worktreePath: null,
        expectedWorktreePath: removedWorktree,
      });
      const workspace = (yield* learning.getThreadState(threadId)).problems[0]!.workspace!;
      assert.match(workspace.folder, /^practice\/build-order-[0-9a-f]{8}$/);
      assert.deepEqual(workspace.files, ["main.py", "tests/test_main.py"]);
      assert.equal(workspace.checkCommand, "python3 -m unittest");
      const main = path.join(root, workspace.folder, "main.py");
      assert.equal(
        yield* fileSystem.readFileString(path.join(root, workspace.folder, "tests/test_main.py")),
        "import unittest\n",
      );

      yield* fileSystem.writeFileString(main, "print('mine')\n");
      yield* learning.poseProblem(threadId, { ...codingProblem, retestOf: first.problemId });
      const second = (yield* learning.getThreadState(threadId)).problems[1]!.workspace!;
      assert.notEqual(second.folder, workspace.folder);
      assert.equal(yield* fileSystem.readFileString(main), "print('mine')\n");

      // A folder that cannot be made leaves no problem behind for the learner.
      yield* fileSystem.remove(path.join(root, "practice"), { recursive: true });
      yield* fileSystem.writeFileString(path.join(root, "practice"), "not a folder");
      const blocked = yield* learning.poseProblem(otherThreadId, codingProblem).pipe(Effect.exit);
      assert.isTrue(Exit.isFailure(blocked));
      assert.deepEqual((yield* learning.getThreadState(otherThreadId)).problems, []);

      // A symlinked practice folder must not carry starter files out of the session folder.
      const outside = yield* fileSystem.makeTempDirectoryScoped({ prefix: "aprende-outside-" });
      yield* fileSystem.remove(path.join(root, "practice"));
      yield* fileSystem.symlink(outside, path.join(root, "practice"));
      const escaped = yield* learning.poseProblem(otherThreadId, codingProblem).pipe(Effect.exit);
      assert.isTrue(Exit.isFailure(escaped));
      assert.deepEqual(yield* fileSystem.readDirectory(outside), []);
    }).pipe(
      // A removed worktree leaves the session in its project folder, and the thread forgets it.
      Effect.provide(makeLayer(sent, { root, worktreePath: removedWorktree, dispatched })),
    );
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect("runs the check in the practice folder, capping its output and stopping it at 30 s", () =>
  Effect.gen(function* () {
    const fileSystem = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const root = yield* fileSystem.makeTempDirectoryScoped({ prefix: "aprende-practice-" });
    const sent = yield* Ref.make<ReadonlyArray<string>>([]);
    const spawned = yield* Ref.make<ReadonlyArray<Spawned>>([]);
    const spawnedAt = yield* Ref.make<ReadonlyArray<number>>([]);
    const hang = yield* Ref.make(false);
    const pythonDown = yield* Ref.make(false);
    const python = Ref.get(pythonDown).pipe(
      Effect.flatMap((down) =>
        down
          ? Effect.fail(new PracticeRuntimes.PracticeRuntimeError({ step: "download" }))
          : Effect.void,
      ),
    );
    const drained = yield* Deferred.make<void>();
    const spawn = (command: Spawned) =>
      Effect.gen(function* () {
        yield* Ref.update(spawned, (all) => [...all, command]);
        const now = yield* Clock.currentTimeMillis;
        yield* Ref.update(spawnedAt, (all) => [...all, now]);
        if (yield* Ref.get(hang))
          return makeHandle({
            stdout: Stream.encodeText(Stream.make("started\n")).pipe(
              Stream.ensuring(Deferred.succeed(drained, undefined)),
            ),
            exitCode: Effect.never,
          });
        return makeHandle({
          stdout: Stream.encodeText(Stream.make("x".repeat(40_000), "y".repeat(40_000))),
          exitCode: Effect.succeed(ChildProcessSpawner.ExitCode(1)),
        });
      });
    yield* Effect.gen(function* () {
      const learning = yield* LearningService.LearningService;
      const { problemId } = yield* learning.poseProblem(threadId, codingProblem);
      const folder = (yield* learning.getThreadState(threadId)).problems[0]!.workspace!.folder;

      const capped = yield* learning.runCheck({ threadId, problemId });
      assert.equal(capped.exitCode, 1);
      assert.isFalse(capped.timedOut);
      assert.isTrue(capped.truncated);
      assert.equal(capped.output.length, 64 * 1024);
      const [command] = yield* Ref.get(spawned);
      assert.equal(command!.options.cwd, path.join(root, folder));
      assert.equal(
        yield* learning.practiceFolder({ threadId, problemId }),
        path.join(root, folder),
      );
      assert.include(command!.args.join(" "), "python3 -m unittest");
      assert.equal(command!.options.env?.["PATH"], "/aprende/bin:/usr/bin");

      yield* Ref.set(hang, true);
      const running = yield* learning
        .runCheck({ threadId, problemId })
        .pipe(Effect.forkChild({ startImmediately: true }));
      yield* Deferred.await(drained);
      yield* Ref.set(hang, false);
      const overlapping = yield* learning
        .runCheck({ threadId, problemId })
        .pipe(Effect.forkChild({ startImmediately: true }));
      yield* TestClock.adjust("30 seconds");
      // Output written before the timeout still reaches the learner.
      assert.deepEqual(yield* Fiber.join(running), {
        exitCode: null,
        timedOut: true,
        output: "started\n",
        truncated: false,
      });
      // A second check in the same folder waits for the first instead of overlapping it.
      assert.equal((yield* Fiber.join(overlapping)).exitCode, 1);
      assert.isAtLeast((yield* Ref.get(spawnedAt))[2]!, 30_000);

      // Without aprende's Python the check still runs, on the learner's own if they have one.
      // When it fails, the learner reads why before its output.
      yield* Ref.set(pythonDown, true);
      const noPython = yield* learning.runCheck({ threadId, problemId });
      assert.equal(noPython.exitCode, 1);
      assert.match(noPython.output, /^aprende could not set up Python.*\n\nx/);
      assert.equal((yield* Ref.get(spawned)).length, 4);
      yield* Ref.set(pythonDown, false);

      yield* fileSystem.remove(path.join(root, folder), { recursive: true });
      const gone = yield* learning.runCheck({ threadId, problemId });
      assert.isNull(gone.exitCode);
      assert.include(gone.output, "is gone");
      assert.equal((yield* Ref.get(spawned)).length, 4);
      assert.include(
        (yield* Effect.flip(learning.practiceFolder({ threadId, problemId }))).message,
        "is gone",
      );

      yield* learning.poseProblem(threadId, problemDraft);
      const plain = (yield* learning.getThreadState(threadId)).problems[1]!;
      assert.isTrue(
        Exit.isFailure(
          yield* learning.runCheck({ threadId, problemId: plain.id }).pipe(Effect.exit),
        ),
      );
      assert.equal(
        (yield* Effect.flip(learning.practiceFolder({ threadId, problemId: plain.id }))).message,
        "This problem has no practice folder.",
      );
    }).pipe(Effect.provide(makeLayer(sent, { root, spawn, python })));
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect("runs the check once more on submit and hands the tutor the folder and the result", () =>
  Effect.gen(function* () {
    const fileSystem = yield* FileSystem.FileSystem;
    const root = yield* fileSystem.makeTempDirectoryScoped({ prefix: "aprende-practice-" });
    const sent = yield* Ref.make<ReadonlyArray<string>>([]);
    const runs = yield* Ref.make(0);
    const spawn = () =>
      Ref.update(runs, (count) => count + 1).pipe(
        Effect.as(
          makeHandle({
            stdout: Stream.encodeText(Stream.make("Ran 2 tests\nOK\n")),
            exitCode: Effect.succeed(ChildProcessSpawner.ExitCode(0)),
          }),
        ),
      );
    yield* Effect.gen(function* () {
      const learning = yield* LearningService.LearningService;
      const { problemId } = yield* learning.poseProblem(threadId, codingProblem);
      const folder = (yield* learning.getThreadState(threadId)).problems[0]!.workspace!.folder;

      const { problem } = yield* learning.submitSolution({
        threadId,
        problemId,
        gaveUp: false,
      });
      assert.equal(problem.status, "submitted");
      assert.deepEqual(problem.attempt?.check, { exitCode: 0, timedOut: false });
      assert.equal(yield* Ref.get(runs), 1);
      const [text] = yield* Ref.get(sent);
      assert.equal(learningSolutionMessageProblemId(text!), problemId);
      assert.include(
        text!,
        `Practice folder: ${folder}/ (starter files: main.py, tests/test_main.py)`,
      );
      assert.include(text!, "Check `python3 -m unittest` exited with code 0. Output:");
      assert.include(text!, "Ran 2 tests\nOK");

      // Text-only problems still need written work.
      const plain = yield* learning.poseProblem(otherThreadId, problemDraft);
      const empty = yield* learning
        .submitSolution({ threadId: otherThreadId, problemId: plain.problemId, gaveUp: false })
        .pipe(Effect.exit);
      assert.isTrue(Exit.isFailure(empty));
    }).pipe(Effect.provide(makeLayer(sent, { root, spawn })));
  }).pipe(Effect.provide(NodeServices.layer)),
);

const canvasProblem = {
  ...problemDraft,
  statement: "Put a cache where it saves the database the most reads.",
  targets: ["read-through cache"],
  canvas: {
    background: "grid" as const,
    elements: [
      { id: "server", kind: "box" as const, label: "Server", x: 2, y: 2, fixed: true },
      { id: "db", kind: "box" as const, label: "Database", x: 14, y: 2 },
      { id: "query", kind: "arrow" as const, from: "server", to: "db" },
    ],
  },
};

const sceneElement = (id: string, type: string, fields: Record<string, unknown> = {}) => ({
  id,
  type,
  x: 0,
  y: 0,
  isDeleted: false,
  ...fields,
});
const labelled = (id: string, type: string, label: string, at = {}) => [
  sceneElement(id, type, { ...at, boundElements: [{ id: `${id}-label`, type: "text" }] }),
  sceneElement(`${id}-label`, "text", { text: label, containerId: id }),
];
/** Where the client compiles a starter element. */
const startAt = (id: string) =>
  starterElementBox(canvasProblem.canvas.elements.find((element) => element.id === id)!)!;
const starterScene = [
  ...labelled("server", "rectangle", "Server", startAt("server")),
  ...labelled("db", "rectangle", "Database", startAt("db")),
  sceneElement("query", "arrow", {
    startBinding: { elementId: "server" },
    endBinding: { elementId: "db" },
  }),
];
const sceneFile = (elements: ReadonlyArray<unknown>, padding = 0) =>
  JSON.stringify({ type: "excalidraw", version: 2, elements, appState: {}, files: {} }) +
  " ".repeat(padding);
const drawnScene = sceneFile([...starterScene, ...labelled("cache", "ellipse", "Cache")]);

/** A drawing uploaded the way the client uploads one, waiting to be claimed by a message. */
const stageDrawing = Effect.fn("test.stageDrawing")(function* (
  options: { readonly mimeType?: string; readonly id?: string } = {},
) {
  const config = yield* ServerConfig;
  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const id = options.id ?? createPendingAttachmentId();
  const bytes = new Uint8Array([137, 80, 78, 71]);
  yield* fileSystem.makeDirectory(config.attachmentsDir, { recursive: true });
  yield* fileSystem.writeFile(path.join(config.attachmentsDir, `${id}.png`), bytes);
  return {
    type: "image",
    id: ChatAttachmentId.make(id),
    name: "drawing.png",
    mimeType: options.mimeType ?? "image/png",
    sizeBytes: bytes.byteLength,
  } satisfies ChatImageAttachment;
});

const attachmentFiles = Effect.gen(function* () {
  const fileSystem = yield* FileSystem.FileSystem;
  return (yield* fileSystem.readDirectory((yield* ServerConfig).attachmentsDir)).toSorted();
});

it.effect("makes a canvas problem's folder at pose time, keeping it only once saved", () =>
  Effect.gen(function* () {
    const fileSystem = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const root = yield* fileSystem.makeTempDirectoryScoped({ prefix: "aprende-canvas-" });
    const sent = yield* Ref.make<ReadonlyArray<string>>([]);
    yield* Effect.gen(function* () {
      const learning = yield* LearningService.LearningService;
      const note = { id: "note", kind: "text" as const, label: "Reads", x: 2, y: 6 };
      // Empty axes on a grid and a size on text are dropped, not refused, and the tutor is told.
      const { problemId, note: dropped } = yield* learning.poseProblem(threadId, {
        ...canvasProblem,
        canvas: {
          ...canvasProblem.canvas,
          axes: {},
          elements: [...canvasProblem.canvas.elements, { ...note, w: 3, h: 1 }],
        },
      });
      assert.include(dropped, "sizes itself to its words");
      const canvas = (yield* learning.getThreadState(threadId)).problems[0]!.canvas!;
      assert.match(canvas.sketch, /^practice\/read-through-cache-[0-9a-f]{8}\/sketch\.excalidraw$/);
      assert.deepEqual(
        { ...canvas, sketch: undefined },
        {
          ...canvasProblem.canvas,
          elements: [...canvasProblem.canvas.elements, note],
          sketch: undefined,
        },
      );
      // The learner's client writes the sketch; the server only makes its folder.
      const folder = path.join(root, path.dirname(canvas.sketch));
      assert.deepEqual(yield* fileSystem.readDirectory(folder), []);
      assert.equal(yield* learning.practiceFolder({ threadId, problemId }), folder);
      // Giving up needs no drawing, and one with nothing to grade is left out.
      const drawing = yield* stageDrawing();
      yield* learning.submitSolution({ threadId, problemId, gaveUp: true, canvasImage: drawing });
      assert.include((yield* Ref.get(sent))[0]!, "They gave up without an attempt.");
      assert.deepEqual(yield* attachmentFiles, [`${drawing.id}.png`]);

      const sql = yield* SqlClient.SqlClient;
      yield* sql`CREATE TRIGGER refuse_problems BEFORE INSERT ON learning_problems
        BEGIN SELECT RAISE(ABORT, 'refused'); END`;
      const refused = yield* learning.poseProblem(otherThreadId, canvasProblem).pipe(Effect.exit);
      assert.isTrue(Exit.isFailure(refused));
      assert.deepEqual(yield* fileSystem.readDirectory(path.join(root, "practice")), [
        path.basename(folder),
      ]);
    }).pipe(Effect.provide(makeLayer(sent, { root })));
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect("hands the tutor the learner's drawing and a summary of it, once there is one", () =>
  Effect.gen(function* () {
    const fileSystem = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const root = yield* fileSystem.makeTempDirectoryScoped({ prefix: "aprende-canvas-" });
    const sent = yield* Ref.make<ReadonlyArray<string>>([]);
    const sentAttachments = yield* Ref.make<ReadonlyArray<ReadonlyArray<ChatImageAttachment>>>([]);
    yield* Effect.gen(function* () {
      const learning = yield* LearningService.LearningService;
      const { problemId } = yield* learning.poseProblem(threadId, canvasProblem);
      const sketch = path.join(
        root,
        (yield* learning.getThreadState(threadId)).problems[0]!.canvas!.sketch,
      );
      const drawing = yield* stageDrawing();
      const submit = (input: {
        readonly canvasImage?: ChatImageAttachment;
        readonly text?: string;
      }) => learning.submitSolution({ threadId, problemId, gaveUp: false, ...input });
      const refusal = (input: Parameters<typeof submit>[0]) =>
        Effect.flip(submit(input)).pipe(Effect.map((error) => error.message));
      const untouched = Effect.gen(function* () {
        const problem = (yield* learning.getThreadState(threadId)).problems[0]!;
        assert.equal(problem.status, "open");
        assert.isNull(problem.attempt);
        assert.deepEqual(yield* attachmentFiles, [`${drawing.id}.png`]);
      });

      assert.include(yield* refusal({ text: "A cache." }), "Draw your answer");
      assert.include(yield* refusal({ canvasImage: drawing }), "nothing to grade");
      yield* untouched;
      yield* fileSystem.writeFileString(sketch, sceneFile(starterScene));
      assert.include(yield* refusal({ canvasImage: drawing }), "nothing to grade");
      yield* fileSystem.writeFileString(sketch, "{ not json");
      assert.include(yield* refusal({ canvasImage: drawing }), "nothing to grade");
      yield* fileSystem.writeFileString(
        sketch,
        sceneFile([...starterScene, ...labelled("cache", "ellipse", "Cache")], 1024 * 1024),
      );
      assert.include(yield* refusal({ canvasImage: drawing }), "1 MB");
      yield* untouched;
      yield* fileSystem.writeFileString(sketch, drawnScene);
      assert.include(
        yield* refusal({ canvasImage: { ...drawing, mimeType: "image/jpeg" } }),
        "PNG",
      );
      const expired = { ...drawing, id: ChatAttachmentId.make(createPendingAttachmentId()) };
      assert.equal(
        yield* refusal({ canvasImage: expired }),
        "The picture of your drawing did not arrive. Submit it again.",
      );
      yield* untouched;
      const elsewhere = yield* stageDrawing({ id: createAttachmentId(otherThreadId)! });
      assert.include(yield* refusal({ canvasImage: elsewhere }), "PNG");
      yield* fileSystem.remove(
        path.join((yield* ServerConfig).attachmentsDir, `${elsewhere.id}.png`),
      );
      yield* untouched;
      // A sketch that leads out of the session folder is not the learner's drawing.
      const outside = yield* fileSystem.makeTempDirectoryScoped({ prefix: "aprende-outside-" });
      yield* fileSystem.writeFileString(path.join(outside, "scene.excalidraw"), drawnScene);
      yield* fileSystem.remove(sketch);
      yield* fileSystem.symlink(path.join(outside, "scene.excalidraw"), sketch);
      assert.include(yield* refusal({ canvasImage: drawing }), "nothing to grade");
      yield* untouched;
      yield* fileSystem.remove(sketch);
      yield* fileSystem.writeFileString(sketch, drawnScene);
      // Only a changed database holds such a path, but it must not lead out either.
      const sql = yield* SqlClient.SqlClient;
      const relative = path.relative(root, path.join(outside, "scene.excalidraw"));
      yield* sql`UPDATE learning_problems SET canvas_json = json_set(canvas_json, '$.sketch', ${relative})`;
      assert.include(yield* refusal({ canvasImage: drawing }), "nothing to grade");
      yield* untouched;
      yield* sql`UPDATE learning_problems SET canvas_json = json_set(canvas_json, '$.sketch', ${path.relative(root, sketch)})`;

      const { problem } = yield* submit({ canvasImage: drawing, text: "Reads stop at the cache." });
      assert.equal(problem.status, "submitted");
      assert.equal(problem.attempt?.text, "Reads stop at the cache.");
      const [text] = yield* Ref.get(sent);
      assert.equal(learningSolutionMessageProblemId(text!), problemId);
      assert.include(
        text!,
        `The picture shows the layout; this summary, read from the drawing itself, gives its labels and connections:\n2 boxes, 1 ellipse, 1 arrow\nFrom the starter:\n- box "Server"\n- box "Database"\n- arrow "Server" -> "Database"\nAdded by the learner:\n- ellipse "Cache"\nWhat they wrote: Reads stop at the cache.`,
      );
      const [[claimed]] = (yield* Ref.get(sentAttachments)) as [[ChatImageAttachment]];
      assert.equal(claimed.mimeType, "image/png");
      assert.isTrue(claimed.id.startsWith(`${threadId}-`));
      assert.deepEqual(problem.attempt?.drawing, claimed);
      assert.deepEqual(
        yield* attachmentFiles,
        [`${claimed.id}.png`, `${drawing.id}.png`].toSorted(),
      );
    }).pipe(Effect.provide(makeLayer(sent, { root, sentAttachments })));
  }).pipe(Effect.provide(NodeServices.layer)),
);

const recallQuestion = {
  purpose: "measure" as const,
  format: "recall" as const,
  written: "writing" as const,
  question: "Where does the cache go?",
  modelAnswer: "Between the server and the database.",
  explanation: "Reads stop there before the database.",
};

it.effect("hands the tutor the learner's sketch with their answer, or as their answer", () =>
  Effect.gen(function* () {
    const sent = yield* Ref.make<ReadonlyArray<string>>([]);
    const sentAttachments = yield* Ref.make<ReadonlyArray<ReadonlyArray<ChatImageAttachment>>>([]);
    yield* Effect.gen(function* () {
      const learning = yield* LearningService.LearningService;
      const sketch = yield* stageDrawing();
      const ask = (question: Parameters<typeof learning.askQuestion>[1] = recallQuestion) =>
        learning.askQuestion(threadId, question).pipe(Effect.map((asked) => asked.questionId));
      const answer = (
        questionId: string,
        fields: { readonly text?: string; readonly sketch?: ChatImageAttachment } = {},
      ) =>
        learning.answer({ threadId, questionId, selectedOptions: [], dontKnow: false, ...fields });
      const refusal = (questionId: string, fields: Parameters<typeof answer>[1]) =>
        Effect.flip(answer(questionId, fields)).pipe(Effect.map((error) => error.message));
      const untouched = Effect.gen(function* () {
        const question = (yield* learning.getThreadState(threadId)).questions.at(-1)!;
        assert.equal(question.status, "open");
        assert.isNull(question.answer);
        assert.deepEqual(yield* attachmentFiles, [`${sketch.id}.png`]);
        assert.deepEqual(yield* Ref.get(sent), []);
      });

      const choice = yield* ask(measureQuestion);
      assert.equal(
        yield* Effect.flip(
          learning.answer({
            threadId,
            questionId: choice,
            selectedOptions: [0],
            sketch,
            dontKnow: false,
          }),
        ).pipe(Effect.map((error) => error.message)),
        "This question takes no sketch.",
      );
      const questionId = yield* ask();
      yield* untouched;
      assert.include(
        yield* refusal(questionId, { sketch: { ...sketch, mimeType: "image/jpeg" } }),
        "PNG",
      );
      const elsewhere = yield* stageDrawing({ id: createAttachmentId(otherThreadId)! });
      assert.include(yield* refusal(questionId, { sketch: elsewhere }), "PNG");
      yield* (yield* FileSystem.FileSystem).remove(
        (yield* Path.Path).join((yield* ServerConfig).attachmentsDir, `${elsewhere.id}.png`),
      );
      const expired = { ...sketch, id: ChatAttachmentId.make(createPendingAttachmentId()) };
      assert.equal(
        yield* refusal(questionId, { sketch: expired, text: "Before the database." }),
        "The picture of your sketch did not arrive. Answer again.",
      );
      yield* untouched;

      const withWords = yield* answer(questionId, { sketch, text: "Before the database." });
      const [[claimed]] = (yield* Ref.get(sentAttachments)) as [[ChatImageAttachment]];
      assert.equal(claimed.mimeType, "image/png");
      assert.isTrue(claimed.id.startsWith(`${threadId}-`));
      assert.deepEqual(withWords.question.answer?.sketch, claimed);
      assert.equal(withWords.question.answer?.text, "Before the database.");
      assert.deepEqual(
        (yield* learning.getThreadState(threadId)).questions.at(-1)!.answer?.sketch,
        claimed,
      );
      const [message] = yield* Ref.get(sent);
      assert.equal(learningAnswerMessageQuestionId(message!), questionId);
      assert.include(
        message!,
        "Their answer: Before the database.\nTheir sketch is attached as an image.",
      );

      const alone = yield* ask();
      const second = yield* stageDrawing();
      const { question } = yield* answer(alone, { sketch: second });
      assert.notProperty(question.answer!, "text");
      assert.isDefined(question.answer?.sketch);
      assert.include((yield* Ref.get(sent))[1]!, "They answered with a sketch alone");
    }).pipe(Effect.provide(makeLayer(sent, { sentAttachments })));
  }).pipe(Effect.provide(NodeServices.layer)),
);

const rejectedSend = new Orchestrator.OrchestratorCommandRejectedError({
  commandId: "learning-solution-1" as never,
  commandType: "message.dispatch",
});

/**
 * Hands in a picture of the learner's work, a canvas problem's drawing or a recall question's
 * sketch, and reads back what is left open.
 */
const handInPicture = Effect.fn("test.handInPicture")(function* (
  kind: "problem" | "question",
  root: string,
) {
  const learning = yield* LearningService.LearningService;
  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  if (kind === "problem") {
    const { problemId } = yield* learning.poseProblem(threadId, canvasProblem);
    const canvas = (yield* learning.getThreadState(threadId)).problems[0]!.canvas!;
    yield* fileSystem.writeFileString(path.join(root, canvas.sketch), drawnScene);
    const picture = yield* stageDrawing();
    return {
      picture,
      table: "learning_problems",
      handIn: learning
        .submitSolution({ threadId, problemId, gaveUp: false, canvasImage: picture })
        .pipe(Effect.asVoid),
      left: learning.getThreadState(threadId).pipe(
        Effect.map(({ problems: [problem] }) => ({
          status: problem!.status,
          work: problem!.attempt,
        })),
      ),
    };
  }
  const { questionId } = yield* learning.askQuestion(threadId, recallQuestion);
  const picture = yield* stageDrawing();
  return {
    picture,
    table: "learning_questions",
    handIn: learning
      .answer({ threadId, questionId, selectedOptions: [], sketch: picture, dontKnow: false })
      .pipe(Effect.asVoid),
    left: learning.getThreadState(threadId).pipe(
      Effect.map(({ questions: [question] }) => ({
        status: question!.status,
        work: question!.answer,
      })),
    ),
  };
});

const handInKinds = ["problem", "question"] as const;

it.effect.each(
  handInKinds.flatMap((kind) =>
    (
      [
        [
          "releases it when the tutor provably never got it",
          { sendError: rejectedSend },
          null,
          false,
        ],
        ["keeps it when the tutor may have got it", { sendFails: true }, null, true],
        ["releases it when another hand-in moved it first", {}, "IGNORE", false],
        ["releases it when it cannot be saved", {}, "ABORT, 'refused'", false],
        [
          "releases it when the session is gone at send",
          { sessionGoneAfterClaim: true },
          null,
          false,
        ],
      ] as const
    ).map((row) => [kind, ...row] as const),
  ),
)(
  "a %s handed in with a picture that fails stays open and %s",
  ([kind, , options, refuseUpdate, kept]) =>
    Effect.gen(function* () {
      const fileSystem = yield* FileSystem.FileSystem;
      const root = yield* fileSystem.makeTempDirectoryScoped({ prefix: "aprende-canvas-" });
      const sent = yield* Ref.make<ReadonlyArray<string>>([]);
      yield* Effect.gen(function* () {
        const work = yield* handInPicture(kind, root);
        if (refuseUpdate !== null)
          yield* (yield* SqlClient.SqlClient).unsafe(
            `CREATE TRIGGER refuse_hand_in BEFORE UPDATE ON ${work.table} BEGIN SELECT RAISE(${refuseUpdate}); END`,
          );
        assert.isTrue(Exit.isFailure(yield* Effect.exit(work.handIn)));
        const left = yield* work.left;
        assert.equal(left.status, "open");
        // Reopened, it keeps no reference to a picture that may be gone.
        assert.isNull(left.work);
        assert.equal((yield* attachmentFiles).length, kept ? 2 : 1);
      }).pipe(Effect.provide(makeLayer(sent, { root, ...options })));
    }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect.each([
  ["no picture", "none", false],
  ["a picture that is not a PNG", "jpeg", false],
  ["an upload that expired", "expired", false],
  ["another session's attachment", "elsewhere", false],
  ["a fresh PNG", "fresh", true],
  ["a fresh PNG of a scene too large to read", "fresh", true, "huge"],
] as const)("gives up with the drawing so far and %s", ([, image, attached, scene]) =>
  Effect.gen(function* () {
    const fileSystem = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const root = yield* fileSystem.makeTempDirectoryScoped({ prefix: "aprende-canvas-" });
    const sent = yield* Ref.make<ReadonlyArray<string>>([]);
    const sentAttachments = yield* Ref.make<ReadonlyArray<ReadonlyArray<ChatImageAttachment>>>([]);
    yield* Effect.gen(function* () {
      const learning = yield* LearningService.LearningService;
      const { problemId } = yield* learning.poseProblem(threadId, canvasProblem);
      const canvas = (yield* learning.getThreadState(threadId)).problems[0]!.canvas!;
      yield* fileSystem.writeFileString(
        path.join(root, canvas.sketch),
        scene === "huge" ? sceneFile([], 1024 * 1024) : drawnScene,
      );
      const staged = yield* stageDrawing();
      const canvasImage = {
        none: undefined,
        jpeg: { ...staged, mimeType: "image/jpeg" },
        expired: { ...staged, id: ChatAttachmentId.make(createPendingAttachmentId()) },
        elsewhere: { ...staged, id: ChatAttachmentId.make(createAttachmentId(otherThreadId)!) },
        fresh: staged,
      }[image];
      const { problem } = yield* learning.submitSolution({
        threadId,
        problemId,
        gaveUp: true,
        ...(canvasImage === undefined ? {} : { canvasImage }),
      });
      assert.equal(problem.status, "submitted");
      const [text] = yield* Ref.get(sent);
      assert.include(
        text!,
        scene === "huge"
          ? "They gave up. Their drawing so far is attached as an image. The drawing's file is over 1 MB, too large to summarise."
          : '- ellipse "Cache"',
      );
      const [pictures] = yield* Ref.get(sentAttachments);
      if (attached) {
        assert.include(text!, "They gave up. Their drawing so far is attached as an image. ");
        assert.deepEqual(problem.attempt?.drawing, pictures![0]);
        assert.notEqual(problem.attempt?.drawing?.id, staged.id);
      } else {
        assert.include(text!, "They gave up. No picture of their drawing so far was sent. ");
        assert.deepEqual(pictures, []);
        assert.notProperty(problem.attempt!, "drawing");
        assert.deepEqual(yield* attachmentFiles, [`${staged.id}.png`]);
      }
    }).pipe(Effect.provide(makeLayer(sent, { root, sentAttachments })));
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect.each(
  handInKinds.flatMap((kind) =>
    (
      [
        ["claims the picture", "claiming", 0],
        ["sends it, when the tutor may already hold the copy,", "sending", 1],
      ] as const
    ).map((row) => [kind, ...row] as const),
  ),
)("an interrupt while a %s's hand-in %s leaves it open", ([kind, , at, copiesKept]) =>
  Effect.gen(function* () {
    const fileSystem = yield* FileSystem.FileSystem;
    const root = yield* fileSystem.makeTempDirectoryScoped({ prefix: "aprende-canvas-" });
    const sent = yield* Ref.make<ReadonlyArray<string>>([]);
    const reached = yield* Deferred.make<void>();
    const resume = yield* Deferred.make<void>();
    const pause = Deferred.succeed(reached, undefined).pipe(Effect.andThen(Deferred.await(resume)));
    yield* Effect.gen(function* () {
      const work = yield* handInPicture(kind, root);
      const handingIn = yield* work.handIn.pipe(Effect.forkChild);
      yield* Deferred.await(reached);
      // Sent without waiting, so the claim, which cannot be interrupted, can then finish.
      handingIn.interruptUnsafe();
      yield* Deferred.succeed(resume, undefined);
      assert.isTrue(Exit.hasInterrupts(yield* Fiber.await(handingIn)));
      const left = yield* work.left;
      assert.equal(left.status, "open");
      assert.isNull(left.work);
      const files = yield* attachmentFiles;
      assert.include(files, `${work.picture.id}.png`);
      assert.lengthOf(files, 1 + copiesKept);
      assert.deepEqual(yield* Ref.get(sent), []);
    }).pipe(Effect.provide(makeLayer(sent, { root, [at]: pause })));
  }).pipe(Effect.provide(NodeServices.layer)),
);

const mapOf = (titles: ReadonlyArray<string>, reason = "A first map.") => ({
  topics: titles.map((title) => ({ title })),
  reason,
});

it.effect("applies the tutor's map at once and lets the learner undo its latest change", () =>
  Effect.gen(function* () {
    const sent = yield* Ref.make<ReadonlyArray<string>>([]);
    yield* Effect.gen(function* () {
      const learning = yield* LearningService.LearningService;
      const projectId = ProjectId.make("project-learning");
      const topicsNow = Effect.map(learning.tutorOutline(threadId), (outline) =>
        outline.topics.map((topic) => [topic.title, topic.status]),
      );
      const changeNow = Effect.map(
        learning.subscribeNotebook(projectId).pipe(Stream.runHead),
        (view) => Option.getOrThrow(view).mapChange ?? null,
      );

      // The first map applies with no card to accept, and the session moves to its first topic
      // left to do. Placement alone is not verified work.
      const first = yield* learning.setMap(threadId, {
        topics: [
          { title: "Vectors", held: true },
          { title: "Matrices" },
          { title: "Eigenvectors" },
        ],
        reason: "From what you hold to eigenvectors.",
      });
      assert.isTrue(first.first);
      assert.equal(first.lessonTopic?.title, "Matrices");
      assert.deepEqual(yield* topicsNow, [
        ["Vectors", "known"],
        ["Matrices", "todo"],
        ["Eigenvectors", "todo"],
      ]);
      const state = yield* learning.getThreadState(threadId);
      assert.equal(state.topic?.title, "Matrices");
      assert.deepInclude(state.mapChange, { threadId, first: true });
      const [vectors, matrices, eigen] = (yield* learning.tutorOutline(threadId)).topics;

      // A later map keeps topics by id, with their status, and drops the ones it leaves out.
      const second = yield* learning.setMap(threadId, {
        topics: [
          { id: vectors!.id, title: "Vectors" },
          { id: matrices!.id, title: "Matrices as maps" },
          { title: "Determinants" },
          { id: eigen!.id, title: "Eigenvectors" },
        ],
        reason: "Determinants come before eigenvectors.",
      });
      assert.isFalse(second.first);
      assert.equal(second.lessonTopic?.id, matrices!.id);
      assert.deepEqual(yield* topicsNow, [
        ["Vectors", "known"],
        ["Matrices as maps", "todo"],
        ["Determinants", "todo"],
        ["Eigenvectors", "todo"],
      ]);
      const change = yield* changeNow;
      assert.equal(change?.reason, "Determinants come before eigenvectors.");

      // A date alone leaves the map, and the change the learner can undo, as they were.
      const dated = yield* learning.setMap(threadId, { date: "2020-03-01", reason: "Exam date." });
      // It says where the date stands from today, so a wrong year shows.
      assert.include(dated.dateNote, "Exam on 2020-03-01, in");
      assert.isUndefined(dated.lessonTopic);
      assert.lengthOf(yield* topicsNow, 4);
      assert.deepEqual(yield* changeNow, change);

      // Undo restores the map from before the change, once.
      const stale = yield* learning
        .undoMapChange({ projectId, changedAt: "2020-01-01T00:00:00.000Z" })
        .pipe(Effect.flip);
      assert.include(stale.message, "can no longer be undone");
      yield* learning.undoMapChange({ projectId, changedAt: change!.changedAt });
      assert.deepEqual(yield* topicsNow, [
        ["Vectors", "known"],
        ["Matrices", "todo"],
        ["Eigenvectors", "todo"],
      ]);
      assert.isNull(yield* changeNow);
      assert.isTrue(
        Exit.isFailure(
          yield* learning
            .undoMapChange({ projectId, changedAt: change!.changedAt })
            .pipe(Effect.exit),
        ),
      );

      // Undo takes the session back to its topic from before the change, and the tutor hears of
      // the undo once, with its next message, so it does not make the change again.
      const replaced = yield* learning.setMap(threadId, {
        topics: [{ title: "Spans" }, { title: "Bases" }],
        reason: "Start from spans.",
      });
      assert.equal(replaced.lessonTopic?.title, "Spans");
      yield* learning.undoMapChange({ projectId, changedAt: (yield* changeNow)!.changedAt });
      assert.equal((yield* learning.getThreadState(threadId)).topic?.id, matrices!.id);
      const undone = yield* learning.takeTurnNote(threadId);
      assert.include(undone, "Start from spans.");
      assert.include(undone, `[${matrices!.id}]: to do <- this session`);
      assert.isUndefined(yield* learning.takeTurnNote(threadId));

      // A topic resent by its title, as a tutor that never saw the ids would, keeps its status
      // and its sessions; the reply lists the ids to keep next time.
      const byTitle = yield* learning.setMap(
        threadId,
        mapOf(["Vectors", "Matrices", "Bridge", "Eigenvectors"], "A bridge first."),
      );
      assert.deepEqual(yield* topicsNow, [
        ["Vectors", "known"],
        ["Matrices", "todo"],
        ["Bridge", "todo"],
        ["Eigenvectors", "todo"],
      ]);
      assert.equal(byTitle.lessonTopic?.id, matrices!.id);
      assert.deepEqual(
        byTitle.topics?.map((entry) => entry.id),
        (yield* learning.tutorOutline(threadId)).topics.map((entry) => entry.id),
      );
      // Sent again unchanged, as a retried call is, it leaves the change to undo as it was.
      const bridged = yield* changeNow;
      const again = yield* learning.setMap(
        threadId,
        mapOf(["Vectors", "Matrices", "Bridge", "Eigenvectors"], "Retried."),
      );
      assert.isTrue(again.unchanged);
      assert.deepEqual(yield* changeNow, bridged);

      // The learner's own edit ends the undo, so undoing never throws their edit away.
      yield* learning.setMap(threadId, {
        topics: [{ id: vectors!.id, title: "Vectors" }, { title: "Matrices" }],
        reason: "Shorter.",
      });
      assert.isNotNull(yield* changeNow);
      yield* learning.editOutline({
        projectId,
        ops: [{ type: "add", title: "Bases" }],
      });
      assert.isNull(yield* changeNow);
      assert.isNull((yield* learning.getThreadState(threadId)).mapChange);

      const bad = yield* learning.setMap(threadId, mapOf([])).pipe(Effect.flip);
      assert.include(bad.message, "at least one topic");

      // Skipping placement does not prevent demonstrating the skill later.
      yield* learning.setPlan(threadId, {
        topicId: vectors!.id,
        nodes: [
          {
            id: "direction",
            title: "Find the direction",
            approach: "problem",
            topicId: vectors!.id,
          },
        ],
        edges: [],
      });
      yield* practise(learning, "solved", "direction");
      assert.deepEqual((yield* topicsNow)[0], ["Vectors", "learned"]);
    }).pipe(Effect.provide(makeLayer(sent)));
  }),
);

it.effect("still lets the learner decide a suggestion an earlier tutor left waiting", () =>
  Effect.gen(function* () {
    const sent = yield* Ref.make<ReadonlyArray<string>>([]);
    yield* Effect.gen(function* () {
      const learning = yield* LearningService.LearningService;
      const sql = yield* SqlClient.SqlClient;
      const projectId = ProjectId.make("project-learning");
      yield* learning.setMap(threadId, mapOf(["Vectors", "Matrices"]));
      const [vectors] = (yield* learning.tutorOutline(threadId)).topics;
      const suggest = (proposalId: string, ops: unknown) =>
        sql`INSERT INTO learning_outline_proposals ${sql.insert({
          proposal_id: proposalId,
          project_id: projectId,
          thread_id: threadId,
          ops_json: JSON.stringify(ops),
          reason: "They hold vectors.",
          status: "pending",
          created_at: "2026-01-01T00:00:00.000Z",
        })}`;
      yield* suggest("op-old", [{ type: "setStatus", topicId: vectors!.id, status: "known" }]);
      assert.isTrue((yield* learning.tutorOutline(threadId)).pendingProposal);
      yield* learning.resolveProposal({ proposalId: "op-old", accept: true });
      assert.equal((yield* learning.tutorOutline(threadId)).topics[0]?.status, "known");

      // A map set while one waits replaces it: its ops named the map before.
      yield* suggest("op-older", [{ type: "remove", topicId: vectors!.id }]);
      yield* learning.setMap(threadId, mapOf(["Vectors", "Matrices"], "Again."));
      assert.deepEqual(
        (yield* learning.getThreadState(threadId)).proposals.map((entry) => entry.status),
        ["accepted", "replaced"],
      );
    }).pipe(Effect.provide(makeLayer(sent)));
  }),
);

it.effect("counts a lesson on its topic once its thread exists, and only in its notebook", () =>
  Effect.gen(function* () {
    const sent = yield* Ref.make<ReadonlyArray<string>>([]);
    yield* Effect.gen(function* () {
      const learning = yield* LearningService.LearningService;
      const projectId = ProjectId.make("project-learning");
      yield* learning.setMap(threadId, mapOf(["Vectors", "Eigenvectors"]));
      const [, eigen] = (yield* learning.tutorOutline(threadId)).topics;

      // Starting a lesson links it before its thread reaches the projection; the notebook lists it
      // at once, so the learner is not offered the same topic again.
      yield* learning.setLessonTopic({ projectId, threadId, topicId: eigen!.id });
      const notebook = yield* learning.subscribeNotebook(projectId).pipe(Stream.runHead);
      assert.deepEqual(Option.getOrThrow(notebook).lessons, [{ threadId, topicId: eigen!.id }]);
      const lessonsOnEigen = Effect.map(
        learning.tutorOutline(threadId),
        (read) => read.topics.find((topic) => topic.id === eigen!.id)?.lessons,
      );
      assert.equal((yield* learning.tutorOutline(threadId)).lessonTopicId, eigen!.id);
      // The tutor counts a lesson once its thread exists, as the learner's notebook does.
      assert.equal(yield* lessonsOnEigen, 0);
      yield* insertThread(threadId, projectId);
      assert.equal(yield* lessonsOnEigen, 1);
      const elsewhere = yield* learning
        .setLessonTopic({ projectId: ProjectId.make("project-other"), threadId, topicId: null })
        .pipe(Effect.exit);
      assert.isTrue(Exit.isFailure(elsewhere));

      // A lesson moved to another notebook stops counting here.
      const sql = yield* SqlClient.SqlClient;
      const moveTo = (to: ProjectId) =>
        sql`UPDATE orchestration_v2_projection_threads SET project_id = ${to} WHERE thread_id = ${threadId}`;
      yield* moveTo(ProjectId.make("project-other"));
      assert.isNull((yield* learning.tutorOutline(threadId)).lessonTopicId);
      assert.equal(yield* lessonsOnEigen, 0);
      yield* moveTo(projectId);

      // Ideas a lesson records show on its topic and in the lesson at once.
      const shown = yield* Deferred.make<void>();
      const untestedOnEigen = yield* learning.subscribeNotebook(projectId).pipe(
        Stream.tap(() => Deferred.succeed(shown, undefined)),
        Stream.map(
          (view) => view.topicReviews.find((review) => review.topicId === eigen!.id)?.untested ?? 0,
        ),
        Stream.take(2),
        Stream.runCollect,
        Effect.forkChild({ startImmediately: true }),
      );
      const lessonShown = yield* Deferred.make<void>();
      const lessonIdeas = yield* learning.subscribeThread(threadId).pipe(
        Stream.tap(() => Deferred.succeed(lessonShown, undefined)),
        Stream.map((state) => state.ideas.map((idea) => idea.name)),
        Stream.take(2),
        Stream.runCollect,
        Effect.forkChild({ startImmediately: true }),
      );
      yield* Deferred.await(shown);
      yield* Deferred.await(lessonShown);
      yield* learning.recordGraph(threadId, {
        propositions: [{ key: "eigen", name: "Eigenvector", statement: "Av is a multiple of v." }],
        chains: [],
      });
      const [before, after] = yield* Fiber.join(untestedOnEigen);
      assert.equal(after, before! + 1);
      const [ideasBefore, ideasAfter] = yield* Fiber.join(lessonIdeas);
      assert.deepEqual(ideasAfter, [...ideasBefore!, "Eigenvector"]);

      // Removing the topic leaves the lesson loose rather than deleting it.
      yield* learning.editOutline({ projectId, ops: [{ type: "remove", topicId: eigen!.id }] });
      assert.isNull((yield* learning.getThreadState(threadId)).topic);
    }).pipe(Effect.provide(makeLayer(sent)));
  }),
);

it.effect("names a notebook from its first map, never over a name the learner gave", () =>
  Effect.gen(function* () {
    const sent = yield* Ref.make<ReadonlyArray<string>>([]);
    const named = Effect.fn(function* (
      notebook: { readonly title: string; readonly projectIcon?: unknown },
      maps: number,
    ) {
      const projectUpdates = yield* Ref.make<ReadonlyArray<ProjectService.ProjectUpdateInput>>([]);
      return yield* Effect.gen(function* () {
        const learning = yield* LearningService.LearningService;
        for (let index = 0; index < maps; index += 1)
          yield* learning.setMap(threadId, { ...mapOf(["Cloud basics"]), title: "Azure AZ-900" });
        return yield* Ref.get(projectUpdates);
      }).pipe(Effect.provide(makeLayer(sent, { notebook, projectUpdates })));
    });

    // The learner's own words name a new goal; the first map may sharpen them.
    const [fromWords] = yield* named({ title: "i need to pass az 900" }, 1);
    assert.equal(fromWords?.title, "Azure AZ-900");
    assert.deepInclude(fromWords?.projectIcon, { kind: "monogram", text: "AA" });
    const [chosen] = yield* named(
      { title: NEW_NOTEBOOK_TITLE, projectIcon: { kind: "emoji", emoji: "☁️" } },
      1,
    );
    assert.equal(chosen?.title, "Azure AZ-900");
    assert.isUndefined(chosen?.projectIcon);
    // After the first map, the name is the learner's.
    assert.lengthOf(yield* named({ title: "Cloud" }, 2), 1);
  }),
);

it.effect("keeps sessions outside any notebook out of maps", () =>
  Effect.gen(function* () {
    const sent = yield* Ref.make<ReadonlyArray<string>>([]);
    yield* Effect.gen(function* () {
      const learning = yield* LearningService.LearningService;
      assert.isFalse((yield* learning.tutorOutline(threadId)).inNotebook);
      const mapped = yield* learning.setMap(threadId, mapOf(["Vectors"])).pipe(Effect.exit);
      assert.isTrue(Exit.isFailure(mapped));
      assert.include(yield* learning.sessionOpening(threadId), "outside any goal");
    }).pipe(Effect.provide(makeLayer(sent, { scratch: true })));
  }),
);

const insertThread = Effect.fn(function* (id: ThreadId, projectId: string) {
  const sql = yield* SqlClient.SqlClient;
  yield* sql`INSERT INTO orchestration_v2_projection_threads ${sql.insert({
    thread_id: id,
    project_id: projectId,
    title: "Lesson",
    default_provider: "claude",
    runtime_mode: "auto",
    interaction_mode: "default",
    created_at: "2026-01-01T00:00:00.000Z",
    updated_at: "2026-01-01T00:00:00.000Z",
    deleted_at: null,
    payload_json: "{}",
  })}`;
});

it.effect("keeps a goal per notebook and clears to nothing", () =>
  Effect.gen(function* () {
    const sent = yield* Ref.make<ReadonlyArray<string>>([]);
    const scratchThread = ThreadId.make("thread-scratch");
    const goneThread = ThreadId.make("thread-gone");
    const algebra = ProjectId.make("algebra");
    yield* Effect.gen(function* () {
      const learning = yield* LearningService.LearningService;
      const instructions = yield* TutorInstructions.TutorInstructions;
      const sql = yield* SqlClient.SqlClient;
      yield* insertThread(threadId, "algebra");
      yield* insertThread(otherThreadId, "chemistry");
      const goalOf = (projectId: string) =>
        learning.subscribeNotebook(ProjectId.make(projectId)).pipe(
          Stream.runHead,
          Effect.map((notebook) => Option.getOrThrow(notebook).goal),
        );

      const { goal: saved } = yield* learning.setNotebookGoal(
        { threadId },
        { goalKind: "exam", goalText: "Pass the final", examDate: "2026-12-18" },
      );
      assert.deepEqual(saved, {
        goalKind: "exam",
        goalText: "Pass the final",
        examDate: "2026-12-18",
      });
      yield* learning.setNotebookGoal(
        { projectId: ProjectId.make("chemistry") },
        { goalText: "Read papers" },
      );
      // An exam date moves the review of ideas other notebooks share, so they hear of it; one whose
      // view stays the same sends nothing.
      const chemistryShown = yield* Deferred.make<void>();
      const chemistry = yield* learning.subscribeNotebook(ProjectId.make("chemistry")).pipe(
        Stream.tap(() => Deferred.succeed(chemistryShown, undefined)),
        Stream.take(2),
        Stream.runCollect,
        Effect.forkChild({ startImmediately: true }),
      );
      yield* Deferred.await(chemistryShown);
      yield* learning.setNotebookGoal({ projectId: algebra }, { examDate: "2027-01-08" });
      yield* learning.setNotebookGoal(
        { projectId: ProjectId.make("chemistry") },
        { goalText: "Read chemistry papers" },
      );
      assert.deepEqual(
        (yield* Fiber.join(chemistry)).map((view) => view.goal),
        [{ goalText: "Read papers" }, { goalText: "Read chemistry papers" }],
      );
      assert.equal((yield* goalOf("algebra"))?.examDate, "2027-01-08");
      assert.deepEqual(yield* goalOf("chemistry"), { goalText: "Read chemistry papers" });

      // The notebook's goal kind replaces the profile's in its sessions only.
      const profile = yield* learning.updateProfile({ goalKind: "understanding" });
      const examLine = "They are preparing for an exam.";
      const understandingLine = "They want deep understanding.";
      const inAlgebra = yield* instructions.read(threadId);
      assert.include(inAlgebra, examLine);
      assert.notInclude(inAlgebra, understandingLine);
      assert.include(inAlgebra, learnerProfileSection({ ...profile, goalKind: "exam" }));
      for (const elsewhere of [otherThreadId, null]) {
        const text = yield* instructions.read(elsewhere);
        assert.include(text, understandingLine);
        assert.notInclude(text, examLine);
      }

      // What the tutor saves from a notebook's session puts the goal kind on that notebook and
      // only fills profile fields the learner left unset. How often they study is theirs to set
      // in Settings: a session never writes it.
      const fromTutor = yield* learning.saveTutorProfile(otherThreadId, {
        goalKind: "skill",
        returnCadence: "weekly",
        language: null,
      });
      assert.deepEqual(fromTutor, {
        profile: { goalKind: "understanding" },
        kept: [],
        onNotebook: true,
      });
      assert.equal((yield* goalOf("chemistry"))?.goalKind, "skill");
      assert.isUndefined((yield* learning.getProfile()).returnCadence);
      yield* learning.updateProfile({ returnCadence: "weekly" });
      const again = yield* learning.saveTutorProfile(otherThreadId, { returnCadence: "daily" });
      assert.equal(again.profile.returnCadence, "weekly");
      const outside = yield* learning.saveTutorProfile(scratchThread, { goalKind: "gist" });
      assert.deepEqual(outside, {
        profile: { goalKind: "understanding", returnCadence: "weekly" },
        kept: ["goalKind"],
        onNotebook: false,
      });
      yield* learning.setNotebookGoal(
        { projectId: ProjectId.make("chemistry") },
        { goalKind: null },
      );

      const { goal: cleared } = yield* learning.setNotebookGoal(
        { projectId: algebra },
        { goalKind: null, goalText: null, examDate: null },
      );
      assert.deepEqual(cleared, {});
      assert.deepEqual(yield* goalOf("algebra"), {});
      const rows = yield* sql`SELECT project_id FROM learning_notebook_goals`;
      assert.deepEqual(rows, [{ project_id: "chemistry" }]);
      assert.include(yield* instructions.read(threadId), understandingLine);

      for (const [notebook, patch, message] of [
        [{ projectId: algebra }, {}, "at least one field"],
        [{ threadId: scratchThread }, { goalText: "x" }, "not in one"],
        [{ threadId: goneThread }, { goalText: "x" }, "Could not find"],
      ] as const)
        assert.include(
          (yield* learning.setNotebookGoal(notebook, patch).pipe(Effect.flip)).message,
          message,
        );
    }).pipe(
      Effect.provide(
        TutorInstructions.layer.pipe(
          Layer.provideMerge(
            makeLayer(sent, {
              threadProjects: {
                [threadId]: "algebra",
                [otherThreadId]: "chemistry",
                [scratchThread]: "scratch",
                [goneThread]: "gone",
              },
              scratchProjects: ["scratch"],
              deletedProjects: ["gone"],
            }),
          ),
        ),
      ),
    );
  }),
);

it.effect("holds a notebook's ideas to 95% recall from three weeks before its exam", () =>
  Effect.gen(function* () {
    const sent = yield* Ref.make<ReadonlyArray<string>>([]);
    const goneThread = ThreadId.make("thread-gone");
    yield* TestClock.setTime(Date.parse("2026-11-20T12:00:00.000Z"));
    yield* Effect.gen(function* () {
      const learning = yield* LearningService.LearningService;
      const sql = yield* SqlClient.SqlClient;
      const idea = (key: string) => ({ key, name: key, statement: `${key} holds.` });
      const [algebraOnly, shared] = (yield* learning.recordGraph(threadId, {
        propositions: [idea("algebra-only"), idea("shared")],
        chains: [],
      })).propositions.map((entry) => entry.id) as [string, string];
      const [chemistryOnly] = (yield* learning.recordGraph(otherThreadId, {
        propositions: [
          idea("chemistry-only"),
          { key: "same", name: "shared", statement: "Same.", sameAs: shared },
        ],
        chains: [],
      })).propositions.map((entry) => entry.id) as [string];
      const [gone] = (yield* learning.recordGraph(goneThread, {
        propositions: [idea("gone")],
        chains: [],
      })).propositions.map((entry) => entry.id) as [string];
      const reviewedAt = DateTime.formatIso(yield* DateTime.now);
      for (const id of [algebraOnly, shared, chemistryOnly, gone])
        yield* sql`
          INSERT INTO learning_reviews (proposition_id, box, stability, difficulty, reps, last_reviewed_at)
          VALUES (${id}, 2, 10, 5, 2, ${reviewedAt})
        `;
      const dueDates = Effect.map(
        learning.getKnowledge(),
        ({ reviews }) => new Map(reviews.map((review) => [review.propositionId, review.dueAt])),
      );
      const zone = DateTime.zoneMakeLocal();
      const today = calendarDay(Date.parse(reviewedAt), zone);
      // dueAt is the start of a local day, written in UTC, so compare calendar days.
      const dayOf = (dueAt: string) => calendarDay(Date.parse(dueAt), zone);
      const inDays = (days: number) =>
        DateTime.formatIsoDate(DateTime.add(DateTime.makeUnsafe(`${today}T00:00:00Z`), { days }));

      const before = yield* dueDates;
      // Ten days at the usual 90%.
      assert.equal(dayOf(before.get(shared)!), inDays(10));
      yield* learning.setNotebookGoal(
        { projectId: ProjectId.make("chemistry") },
        { examDate: inDays(10) },
      );
      yield* learning.setNotebookGoal(
        { projectId: ProjectId.make("algebra") },
        { goalKind: "exam" },
      );
      yield* sql`
        INSERT INTO learning_notebook_goals (project_id, exam_date, updated_at)
        VALUES ('gone', ${inDays(10)}, ${reviewedAt})
      `;
      const during = yield* dueDates;
      // The idea in both notebooks takes the exam's 95%; a deleted notebook's exam holds nothing.
      for (const id of [shared, chemistryOnly]) {
        assert.isTrue(during.get(id)! < before.get(id)!);
        assert.equal(dayOf(during.get(id)!), inDays(4));
      }
      for (const id of [algebraOnly, gone]) assert.equal(during.get(id), before.get(id));

      // On the exam day the window still holds; the day after, every date is its usual one.
      yield* TestClock.adjust("10 days");
      assert.deepEqual(yield* dueDates, during);
      yield* TestClock.adjust("1 day");
      assert.deepEqual(yield* dueDates, before);
    }).pipe(
      Effect.provide(
        makeLayer(sent, {
          threadProjects: {
            [threadId]: "algebra",
            [otherThreadId]: "chemistry",
            [goneThread]: "gone",
          },
          deletedProjects: ["gone"],
        }),
      ),
    );
  }),
);

it.effect("briefs a session on its first outline read or never, across a restart", () =>
  Effect.scoped(
    Effect.gen(function* () {
      const sent = yield* Ref.make<ReadonlyArray<string>>([]);
      const projectId = ProjectId.make("project-learning");
      const setupThread = ThreadId.make("thread-setup");
      const earlyThread = ThreadId.make("thread-early");
      const thirdThread = ThreadId.make("thread-third");
      const lateThread = ThreadId.make("thread-late");
      const database = Layer.succeedContext(
        yield* Layer.build(SqlitePersistence.layerMemory.pipe(Layer.provide(NodeServices.layer))),
      );
      const briefingOf = Effect.fn(function* (id: ThreadId) {
        const learning = yield* LearningService.LearningService;
        return (yield* learning.tutorOutline(id, { deliverBriefing: true })).briefing;
      });
      const misconceptionOn = Effect.fn(function* (id: ThreadId, target: string) {
        const learning = yield* LearningService.LearningService;
        const { problemId } = yield* learning.poseProblem(id, {
          ...problemDraft,
          targets: [target],
        });
        yield* learning.submitSolution({ threadId: id, problemId, text: "Work.", gaveUp: false });
        yield* learning.concludeProblem(id, {
          problemId,
          outcome: "missed",
          verdict: "Thinks a span is a line.",
          retest: false,
          missType: "misconception",
        });
      });

      yield* Effect.gen(function* () {
        const learning = yield* LearningService.LearningService;
        for (const id of [
          threadId,
          otherThreadId,
          setupThread,
          earlyThread,
          thirdThread,
          lateThread,
        ])
          yield* insertThread(id, projectId);
        // A first read with nothing to brief on uses the session's turn.
        assert.isUndefined(yield* briefingOf(earlyThread));
        yield* learning.editOutline({
          projectId,
          ops: [
            { type: "add", title: "Spans" },
            { type: "add", title: "Eigenvectors" },
          ],
        });
        const [spans, eigen] = (yield* learning.tutorOutline(threadId)).topics;
        yield* learning.setLessonTopic({ projectId, threadId: otherThreadId, topicId: spans!.id });
        yield* learning.setLessonTopic({ projectId, threadId, topicId: eigen!.id });
        const [span] = (yield* learning.recordGraph(otherThreadId, {
          propositions: [{ key: "span", name: "Span", statement: "All combinations." }],
          chains: [],
        })).propositions;
        yield* insertLegacyAssessment(otherThreadId, {
          goal: "Spans",
          strands: [{ name: "Spans", level: "partial", breaksAt: "parallel vectors" }],
        });
        // Seen in two earlier sessions, and in this one, which does not count.
        for (const id of [otherThreadId, thirdThread, threadId])
          yield* misconceptionOn(id, span!.id);
        assert.isUndefined((yield* learning.tutorOutline(threadId)).goal);
        yield* learning.setNotebookGoal({ projectId }, { examDate: "2026-12-18" });
        assert.deepEqual((yield* learning.tutorOutline(threadId)).goal, { examDate: "2026-12-18" });

        // Only a read that delivers it takes it.
        assert.isUndefined((yield* learning.tutorOutline(threadId)).briefing);
        const briefing = yield* briefingOf(threadId);
        assert.isDefined(briefing);
        for (const part of [
          "Topic 2 of 2: “Eigenvectors”",
          "Exam on 2026-12-18",
          "breaks at “parallel vectors”",
          "- “Span”",
          "- “Span”, 2 sessions: “Thinks a span is a line.”",
        ])
          assert.include(briefing, part);
        assert.isUndefined(yield* briefingOf(threadId));
        assert.isUndefined(yield* briefingOf(earlyThread));
        // Each session gets its own.
        assert.isDefined(yield* briefingOf(otherThreadId));
      }).pipe(Effect.provide(makeLayer(sent, { database })));

      yield* Effect.gen(function* () {
        const learning = yield* LearningService.LearningService;
        yield* learning.setPlan(threadId, {
          nodes: [
            {
              id: "stretch",
              title: "Stretch a vector",
              approach: "problem",
              topicId: "Eigenvectors",
            },
          ],
          edges: [],
        });
        yield* TestClock.adjust("1 second");
        yield* insertLegacyAssessment(threadId, {
          goal: "Eigenvectors",
          strands: [
            {
              name: "Eigenvectors",
              level: "partial",
              breaksAt: "direction after a transformation",
            },
          ],
        });
        const attempt = Effect.fn(function* (hint: boolean) {
          yield* TestClock.adjust("1 second");
          const { problemId } = yield* learning.poseProblem(threadId, {
            ...problemDraft,
            planNodeId: "stretch",
            statement: "Identify the unchanged direction in a new transformation.",
          });
          if (hint) yield* learning.revealHint({ threadId, problemId });
          yield* learning.submitSolution({
            threadId,
            problemId,
            text: "Private work.",
            gaveUp: false,
          });
          yield* learning.concludeProblem(threadId, {
            problemId,
            outcome: "solved",
            verdict: "Private verdict.",
            retest: false,
          });
        });
        yield* attempt(true);
        assert.include(yield* learning.sessionOpening(thirdThread), "solved with support");
        assert.equal((yield* learning.getThreadState(threadId)).topic?.status, "todo");
        yield* attempt(false);
      }).pipe(Effect.provide(makeLayer(sent, { database })));

      // A session's opening message carries its briefing with the map, so a read does not repeat it.
      yield* Effect.gen(function* () {
        const learning = yield* LearningService.LearningService;
        const opening = yield* learning.sessionOpening(setupThread);
        for (const part of [
          "The map, in order (this session is on no topic yet):",
          "1. “Spans” [",
          "2. “Eigenvectors” [",
          "Exam on 2026-12-18",
          // Advancing the lesson to Spans did not measure a starting point there.
          ", “Eigenvectors”):",
          "breaks at “direction after a transformation”",
          "- “Span”, 3 sessions",
          "solved independently",
          "Identify the unchanged direction in a new transformation.",
        ])
          assert.include(opening, part);
        for (const hidden of [
          "Private work.",
          "Private verdict.",
          problemDraft.modelSolution,
          ...problemDraft.hints,
        ])
          assert.notInclude(opening, hidden);
        assert.isUndefined(yield* briefingOf(setupThread));
      }).pipe(Effect.provide(makeLayer(sent, { database })));

      // A restarted server repeats none.
      yield* Effect.gen(function* () {
        assert.isUndefined(yield* briefingOf(threadId));
        assert.isUndefined(yield* briefingOf(setupThread));
        // A record that cannot be read costs the briefing, never the outline.
        const sql = yield* SqlClient.SqlClient;
        yield* sql`INSERT INTO learning_assessments (thread_id, assessment_json) VALUES (${thirdThread}, '{')`;
        const learning = yield* LearningService.LearningService;
        const late = yield* learning.tutorOutline(lateThread, { deliverBriefing: true });
        assert.equal(late.topics.length, 2);
        assert.isUndefined(late.briefing);
      }).pipe(Effect.provide(makeLayer(sent, { database })));
    }),
  ),
);

const practiseOn = Effect.fn(function* (
  id: ThreadId,
  targets: ReadonlyArray<string>,
  outcome: "solved" | "missed",
  missType?: "misconception",
) {
  const learning = yield* LearningService.LearningService;
  const { problemId } = yield* learning.poseProblem(id, { ...problemDraft, targets });
  yield* learning.submitSolution({ threadId: id, problemId, text: "Work.", gaveUp: false });
  yield* learning.concludeProblem(id, {
    problemId,
    outcome,
    verdict: "Thinks a span is a line.",
    retest: false,
    ...(missType === undefined ? {} : { missType }),
  });
});

const refusalOf = <A, R>(effect: Effect.Effect<A, { readonly message: string }, R>) =>
  Effect.map(Effect.flip(effect), (error) => error.message);

/** Lessons on one topic of a notebook, so its counts, briefing and Today all read them. */
const spansNotebook = Effect.fn(function* (threads: ReadonlyArray<ThreadId>) {
  const learning = yield* LearningService.LearningService;
  const projectId = ProjectId.make("project-learning");
  for (const id of threads) yield* insertThread(id, projectId);
  yield* learning.editOutline({ projectId, ops: [{ type: "add", title: "Spans" }] });
  const [spans] = (yield* learning.tutorOutline(threads[0]!)).topics;
  for (const id of threads)
    yield* learning.setLessonTopic({ projectId, threadId: id, topicId: spans!.id });
  const topicCount = learning.subscribeNotebook(projectId).pipe(
    Stream.runHead,
    Effect.map(
      (view) =>
        Option.getOrThrow(view).topicReviews.find((review) => review.topicId === spans!.id)
          ?.propositions,
    ),
  );
  const today = Effect.map(learning.studyToday(), (study) =>
    study.notebooks
      .filter((notebook) => notebook.projectId === projectId)
      .flatMap((notebook) => notebook.batch.map((idea) => idea.id)),
  );
  const due = Effect.map(learning.dueForReview(threads[0]!, {}), (reviews) =>
    reviews.propositions.map((entry) => entry.id),
  );
  const search = (query?: string) =>
    Effect.map(learning.searchGraph(threads[0]!, { query }), (found) =>
      found.propositions.map((entry) => entry.id),
    );
  return { topicCount, today, due, search };
});

it.effect(
  "hides a deleted idea from every reader until it is restored on the schedule it had",
  () =>
    Effect.gen(function* () {
      const sent = yield* Ref.make<ReadonlyArray<string>>([]);
      const thirdThread = ThreadId.make("thread-third");
      yield* Effect.gen(function* () {
        const learning = yield* LearningService.LearningService;
        const notebook = yield* spansNotebook([threadId, otherThreadId, thirdThread]);
        const [span, basis] = (yield* learning.recordGraph(otherThreadId, {
          propositions: [
            { key: "span", name: "Span", statement: "All combinations." },
            { key: "basis", name: "Basis", statement: "An independent spanning set." },
          ],
          chains: [{ premises: ["span"], conclusion: "basis" }],
        })).propositions.map((entry) => entry.id) as [string, string];
        for (const id of [otherThreadId, thirdThread])
          yield* practiseOn(id, [span], "missed", "misconception");
        yield* TestClock.adjust("1 day");
        const review = yield* storedReview(span);
        assert.sameMembers(yield* notebook.due, [span, basis]);
        const posedBefore = yield* Effect.forEach([otherThreadId, thirdThread], (id) =>
          Effect.map(
            learning.poseProblem(id, { ...problemDraft, targets: [span, basis] }),
            ({ problemId }) => ({ threadId: id, problemId }),
          ),
        );

        yield* learning.deletePropositions({ ids: [span] });

        assert.deepEqual(yield* notebook.search("span"), [basis]);
        assert.deepEqual(yield* notebook.due, [basis]);
        assert.deepEqual(yield* notebook.today, [basis]);
        assert.equal(yield* notebook.topicCount, 1);
        const briefing = (yield* learning.tutorOutline(threadId, { deliverBriefing: true }))
          .briefing;
        assert.isDefined(briefing);
        assert.notInclude(briefing, "“Span”");
        const knowledge = yield* learning.getKnowledge();
        assert.deepEqual(
          knowledge.propositions.map((entry) => entry.id),
          [basis],
        );
        assert.deepEqual(knowledge.chains, []);
        assert.notInclude(
          knowledge.reviews.map((entry) => entry.propositionId),
          span,
        );
        assert.deepEqual(knowledge.deleted, [
          {
            id: span,
            name: "Span",
            statement: "All combinations.",
            deletedAt: knowledge.deleted[0]!.deletedAt,
          },
        ]);
        assert.equal(
          yield* refusalOf(
            learning.recordGraph(threadId, {
              propositions: [{ key: "same", name: "Span", statement: "Same.", sameAs: span }],
              chains: [],
            }),
          ),
          `sameAs "${span}" is not a known proposition id.`,
        );
        yield* learning.poseProblem(threadId, { ...problemDraft, targets: [span] });
        assert.deepEqual((yield* learning.getThreadState(threadId)).problems.at(-1)?.targets, [
          { name: "Span", propositionId: null },
        ]);
        yield* learning.snoozeReview({ propositionIds: [span], days: 7 });
        assert.equal(
          yield* refusalOf(
            learning.editProposition({ id: span, name: "Spans", statement: "All." }),
          ),
          `"Span" is deleted. Restore it first.`,
        );

        // Missed after the delete, once naming the deleted target as the one failed: it takes no
        // review, and still shares a miss that names none.
        for (const [index, posed] of posedBefore.entries()) {
          yield* learning.submitSolution({ ...posed, text: "Work.", gaveUp: false });
          yield* learning.concludeProblem(posed.threadId, {
            problemId: posed.problemId,
            outcome: "missed",
            verdict: "Mixed the two up.",
            retest: false,
            ...(index === 0 ? { failedTargets: [span] } : {}),
          });
        }
        assert.equal((yield* storedReview(basis))?.lapses ?? 0, 0);

        yield* learning.restorePropositions({ ids: [span] });
        assert.deepEqual(yield* storedReview(span), review);
        assert.sameMembers(yield* notebook.due, [span, basis]);
        assert.deepEqual((yield* learning.getKnowledge()).deleted, []);
      }).pipe(Effect.provide(makeLayer(sent)));
    }),
);

it.effect("reads a merged idea as its survivor everywhere until it is unmerged", () =>
  Effect.gen(function* () {
    const sent = yield* Ref.make<ReadonlyArray<string>>([]);
    const thirdThread = ThreadId.make("thread-third");
    yield* Effect.gen(function* () {
      const learning = yield* LearningService.LearningService;
      const notebook = yield* spansNotebook([threadId, otherThreadId, thirdThread]);
      const [span, combination] = (yield* learning.recordGraph(otherThreadId, {
        propositions: [
          { key: "span", name: "Span", statement: "All combinations." },
          { key: "combination", name: "Linear combination", statement: "Scaled and added." },
        ],
        chains: [{ premises: ["combination"], conclusion: "span" }],
      })).propositions.map((entry) => entry.id) as [string, string];
      yield* TestClock.adjust("1 hour");
      const [spanning, basis] = (yield* learning.recordGraph(threadId, {
        propositions: [
          { key: "spanning", name: "Spanning set", statement: "Its combinations fill the space." },
          { key: "basis", name: "Basis", statement: "An independent spanning set." },
        ],
        chains: [
          { premises: ["spanning"], conclusion: "basis" },
          { premises: [span], conclusion: "basis" },
          { premises: ["spanning"], conclusion: span },
        ],
      })).propositions.map((entry) => entry.id) as [string, string];
      yield* practiseOn(otherThreadId, [span], "missed", "misconception");
      yield* practiseOn(thirdThread, [spanning], "missed", "misconception");
      // Posed before the merge, worked on and settled after it.
      const { problemId } = yield* learning.poseProblem(threadId, {
        ...problemDraft,
        targets: [span, spanning],
      });
      const matchPosed = yield* learning.poseProblem(thirdThread, {
        ...matchDraft,
        targets: [span, spanning, basis],
        modelSolution: "Arc for hybrid systems and Azure VMware Solution for vSphere.",
        match: {
          ...matchDraft.match,
          items: [
            { prompt: "Servers on-premises and in Google Cloud", answer: 0, target: span },
            { prompt: "Everything on vSphere, moving to Azure", answer: 1, target: basis },
          ],
        },
      });
      yield* TestClock.adjust("1 day");
      const spanReview = yield* storedReview(span);
      const dueBefore = new Map(
        (yield* learning.getKnowledge()).reviews.map((entry) => [entry.propositionId, entry.dueAt]),
      );
      assert.equal(yield* notebook.topicCount, 4);

      assert.equal(
        yield* refusalOf(learning.mergePropositions({ keepId: spanning, mergeIds: [spanning] })),
        "An idea cannot be merged into itself.",
      );
      const lessonShown = yield* Deferred.make<void>();
      const otherLesson = yield* learning.subscribeThread(otherThreadId).pipe(
        Stream.tap(() => Deferred.succeed(lessonShown, undefined)),
        Stream.map((state) => state.ideas.map((idea) => idea.name)),
        Stream.take(2),
        Stream.runCollect,
        Effect.forkChild({ startImmediately: true }),
      );
      yield* Deferred.await(lessonShown);
      yield* learning.mergePropositions({ keepId: spanning, mergeIds: [span] });
      // Each lesson hears of it and lists what it recorded as it reads now: span as its keeper.
      assert.deepEqual(yield* Fiber.join(otherLesson), [
        ["Span", "Linear combination"],
        ["Spanning set", "Linear combination"],
      ]);
      const lessonIdeas = (yield* learning.getThreadState(threadId)).ideas;
      assert.deepEqual(
        lessonIdeas.map((idea) => idea.name),
        ["Spanning set", "Basis"],
      );

      const knowledge = yield* learning.getKnowledge();
      assert.notInclude(
        knowledge.propositions.map((entry) => entry.id),
        span,
      );
      assert.sameMembers(
        [...knowledge.propositions.find((entry) => entry.id === spanning)!.sourceThreadIds],
        [threadId, otherThreadId],
      );
      assert.deepEqual(knowledge.merged, [{ id: span, name: "Span", into: spanning }]);
      // The loop and the repeat the merge made are gone.
      assert.sameDeepMembers(
        knowledge.chains.map((chain) => [chain.premises, chain.conclusion]),
        [
          [[combination], spanning],
          [[spanning], basis],
        ],
      );
      const merged = knowledge.reviews.find((entry) => entry.propositionId === spanning)!;
      assert.equal(lessonIdeas[0]!.dueAt, merged.dueAt);
      assert.isAtMost(
        Date.parse(merged.dueAt),
        Math.min(Date.parse(dueBefore.get(span)!), Date.parse(dueBefore.get(spanning)!)),
      );
      assert.notInclude(
        knowledge.reviews.map((entry) => entry.propositionId),
        span,
      );
      assert.notInclude(yield* notebook.search("span"), span);
      assert.notInclude(yield* notebook.due, span);
      assert.notInclude(yield* notebook.today, span);
      assert.equal(yield* notebook.topicCount, 3);
      // Two sessions' misconceptions on what is now one idea recur.
      assert.include(
        (yield* learning.tutorOutline(threadId, { deliverBriefing: true })).briefing,
        "- “Spanning set”, 2 sessions",
      );
      assert.deepEqual(
        (yield* learning.getThreadState(threadId)).problems[0]!.targets.map(
          (target) => target.name,
        ),
        ["Spanning set"],
      );

      // A match item aimed at the merged-away idea fails its survivor.
      const beforeMatch = (yield* storedReview(spanning))!;
      const matchView = (yield* learning.getThreadState(thirdThread)).problems.at(-1)!;
      yield* learning.submitSolution({
        threadId: thirdThread,
        problemId: matchPosed.problemId,
        gaveUp: false,
        picks: picksOf(matchView, ["Azure Migrate", "Azure VMware Solution"]),
      });
      assert.deepEqual(
        (yield* learning.getThreadState(thirdThread)).problems.at(-1)?.conclusion?.failedTargets,
        [spanning],
      );
      assert.equal((yield* storedReview(spanning))!.lapses, beforeMatch.lapses + 1);
      assert.deepEqual(yield* storedReview(span), spanReview);

      // Its two targets are one idea now: the tutor reads one target, so it is not asked to name
      // failed ones, a miss lapses it as the sole target, and the merged-away idea keeps its review.
      yield* learning.submitSolution({ threadId, problemId, text: "Work.", gaveUp: false });
      const handedOver = (yield* Ref.get(sent)).at(-1)!;
      assert.include(handedOver, `Targets: Spanning set (${spanning})\n`);
      assert.notInclude(handedOver, "failedTargets");
      const mergedReview = (yield* storedReview(spanning))!;
      // Past the 12 hours in which the match's lapse would hold off another.
      yield* TestClock.adjust("13 hours");
      yield* learning.concludeProblem(threadId, {
        problemId,
        outcome: "missed",
        verdict: "Missed.",
        retest: false,
      });
      assert.deepEqual(yield* storedReview(span), spanReview);
      const reviewed = (yield* storedReview(spanning))!;
      assert.equal(reviewed.lapses, mergedReview.lapses + 1);

      const same = yield* learning.recordGraph(threadId, {
        propositions: [{ key: "same", name: "Span", statement: "Same.", sameAs: span }],
        chains: [],
      });
      assert.deepEqual(same.propositions, [{ key: "same", id: spanning }]);
      yield* learning.poseProblem(threadId, { ...problemDraft, targets: [span] });
      assert.deepEqual((yield* learning.getThreadState(threadId)).problems.at(-1)?.targets, [
        { name: "Spanning set", propositionId: spanning },
      ]);
      for (const write of [
        learning.mergePropositions({ keepId: basis, mergeIds: [span] }),
        learning.deletePropositions({ ids: [span] }),
        learning.editProposition({ id: span, name: "Spans", statement: "All." }),
      ])
        assert.equal(
          yield* refusalOf(write),
          `"Span" is merged into another idea. Unmerge it first.`,
        );

      // Reviewed since the merge, the survivor keeps that review.
      yield* learning.unmergeProposition({ id: span });
      assert.deepEqual(yield* storedReview(spanning), reviewed);
      const unmerged = yield* learning.getKnowledge();
      assert.deepEqual(unmerged.propositions.find((entry) => entry.id === span)?.sourceThreadIds, [
        otherThreadId,
      ]);
      assert.equal(unmerged.chains.length, 4);
      assert.deepEqual(unmerged.merged, []);

      // Two merged at once and undone one by one leave everything as it was.
      const survivorReview = yield* storedReview(spanning);
      yield* learning.mergePropositions({ keepId: spanning, mergeIds: [span, combination] });
      assert.notDeepEqual(yield* storedReview(spanning), survivorReview);
      yield* learning.unmergeProposition({ id: span });
      yield* learning.unmergeProposition({ id: combination });
      assert.deepEqual(yield* storedReview(spanning), survivorReview);
      assert.deepEqual(yield* learning.getKnowledge(), unmerged);

      // Merged in turn, the inner idea stays inside its keeper, and deleting the outer one hides all three.
      yield* learning.mergePropositions({ keepId: combination, mergeIds: [span] });
      yield* learning.mergePropositions({ keepId: spanning, mergeIds: [combination] });
      assert.deepEqual((yield* learning.getKnowledge()).merged, [
        { id: combination, name: "Linear combination", into: spanning },
      ]);
      assert.equal(
        yield* refusalOf(learning.unmergeProposition({ id: span })),
        `"Linear combination" is merged into another idea. Unmerge it first.`,
      );
      yield* learning.deletePropositions({ ids: [spanning] });
      assert.deepEqual(yield* notebook.search(), [basis]);
      assert.deepEqual((yield* learning.getThreadState(otherThreadId)).ideas, []);
      assert.deepEqual(
        (yield* learning.getThreadState(threadId)).ideas.map((idea) => idea.id),
        [basis],
      );
      assert.equal(yield* notebook.topicCount, 1);
      yield* learning.restorePropositions({ ids: [spanning] });
      yield* learning.unmergeProposition({ id: combination });
      yield* learning.unmergeProposition({ id: span });
      assert.deepEqual(yield* storedReview(spanning), survivorReview);
      assert.deepEqual(yield* learning.getKnowledge(), unmerged);

      yield* learning.deletePropositions({ ids: [basis] });
      assert.equal(
        yield* refusalOf(learning.mergePropositions({ keepId: spanning, mergeIds: [basis] })),
        `"Basis" is deleted. Restore it first.`,
      );
      assert.equal(
        yield* refusalOf(learning.unmergeProposition({ id: span })),
        `"Span" is not merged into another idea.`,
      );
    }).pipe(Effect.provide(makeLayer(sent)));
  }),
);

it.effect("chooses a session's mode once, before its first turn, and never changes it", () =>
  Effect.gen(function* () {
    const sent = yield* Ref.make<ReadonlyArray<string>>([]);
    yield* Effect.gen(function* () {
      const learning = yield* LearningService.LearningService;
      yield* learning.setSessionMode({ threadId, mode: "drill" });
      yield* learning.setSessionMode({ threadId, mode: "drill" });
      const changed = yield* learning
        .setSessionMode({ threadId, mode: "teachback" })
        .pipe(Effect.flip);
      assert.equal(
        changed.message,
        "This session is a drill, and a session keeps the mode it started with. Start a new session for a teach-back.",
      );
      const drill = yield* learning.getThreadState(threadId);
      assert.equal(drill.mode, "drill");
      assert.equal(drill.phase, "teach");

      const late = yield* learning
        .setSessionMode({ threadId: otherThreadId, mode: "drill" })
        .pipe(Effect.flip);
      assert.include(late.message, "has started as a lesson");
      yield* learning.setSessionMode({ threadId: otherThreadId, mode: "lesson" });
      const fresh = yield* learning.getThreadState(otherThreadId);
      assert.equal(fresh.mode, "lesson");
      assert.equal(fresh.phase, "teach");

      // A lesson is chosen once too, and only for a session the app knows.
      const lesson = ThreadId.make("thread-learning-lesson");
      yield* learning.setSessionMode({ threadId: lesson, mode: "lesson" });
      const unlessoned = yield* learning
        .setSessionMode({ threadId: lesson, mode: "drill" })
        .pipe(Effect.flip);
      assert.include(unlessoned.message, "This session is a lesson");
      const unknown = yield* learning
        .setSessionMode({ threadId: ThreadId.make("thread-unknown"), mode: "lesson" })
        .pipe(Effect.flip);
      assert.equal(unknown.message, "Could not find the session.");
    }).pipe(
      Effect.provide(
        makeLayer(sent, { startedThreads: [otherThreadId], unknownThreads: ["thread-unknown"] }),
      ),
    );
  }),
);

it.effect("refuses through the learn tools what a session's mode does not use", () =>
  Effect.gen(function* () {
    const sent = yield* Ref.make<ReadonlyArray<string>>([]);
    const drill = ThreadId.make("thread-drill");
    const teachback = ThreadId.make("thread-teachback");
    const client = McpSchema.McpServerClient.of({
      clientId: 1,
      clientCapabilities: {},
      clientInfo: { name: "learn-modes-test", version: "1.0.0" },
      protocolVersion: "2025-06-18",
      initializePayload: {
        protocolVersion: "2025-06-18",
        capabilities: {},
        clientInfo: { name: "learn-modes-test", version: "1.0.0" },
      },
      getClient: Effect.die("unused"),
    });
    const call = (caller: ThreadId, name: string, args: Record<string, unknown>) =>
      Effect.gen(function* () {
        const server = yield* McpServer.McpServer;
        const result = yield* server.callTool({ name, arguments: args }).pipe(
          Effect.provideService(McpInvocationContext.McpInvocationContext, {
            environmentId: EnvironmentId.make("environment-learn-modes"),
            requestNamespace: "session-learn-modes",
            thread: {
              threadId: caller,
              providerSessionId: "session-learn-modes",
              // The provider liveThreadsLayer's shells run on.
              providerInstanceId: ProviderInstanceId.make("codex"),
            },
            client: undefined,
            capabilities: new Set(["orchestration"] as const),
            issuedAt: 1,
          }),
          Effect.provideService(McpSchema.McpServerClient, client),
        );
        const content = result.content[0];
        return {
          refused: result.isError === true,
          text: content?.type === "text" ? content.text : "",
        };
      });
    const plan = { nodes: [{ id: "a", title: "A", approach: "problem" }], edges: [] };
    const planlessCheck = { ...measureQuestion, purpose: "check" };
    yield* Effect.gen(function* () {
      const learning = yield* LearningService.LearningService;
      yield* learning.setSessionMode({ threadId: drill, mode: "drill" });
      yield* learning.setSessionMode({ threadId: teachback, mode: "teachback" });

      for (const [caller, purpose] of [
        [drill, "rapid drill"],
        [teachback, "teach-back"],
      ] as const) {
        const refused = yield* call(caller, "set_plan", plan);
        assert.isTrue(refused.refused);
        assert.include(refused.text, purpose);
        assert.include(refused.text, "set_plan is not available");
        assert.isFalse((yield* call(caller, "ask_question", planlessCheck)).refused);
      }
      assert.isFalse((yield* call(threadId, "set_plan", plan)).refused);
      assert.isTrue((yield* call(threadId, "ask_question", planlessCheck)).refused);
    }).pipe(
      Effect.provide(
        McpHttpServer.toolkitRegistration(LearnToolkit, LearnHandlers.layer).pipe(
          Layer.provideMerge(McpHttpServer.layerInProcessMcpServer),
          Layer.provideMerge(makeLayer(sent)),
          Layer.provide(McpToolAccessTestkit.liveThreadsLayer),
        ),
      ),
    );
  }),
);

it.effect(
  "hands the tutor its session's state with no committed answer, solution or unasked hint",
  () =>
    Effect.gen(function* () {
      const sent = yield* Ref.make<ReadonlyArray<string>>([]);
      const drill = ThreadId.make("thread-drill-state");
      yield* Effect.gen(function* () {
        const learning = yield* LearningService.LearningService;
        const instructions = yield* TutorInstructions.TutorInstructions;
        assert.isUndefined(yield* instructions.lessonState(threadId));

        const { questionId } = yield* learning.askQuestion(threadId, measureQuestion);
        const asked = yield* instructions.lessonState(threadId);
        assert.include(
          asked,
          `Open card: measure question ${questionId}, on the learner's screen now: "${measureQuestion.question}"`,
        );
        assert.notInclude(asked, measureQuestion.explanation);

        const { problemId } = yield* learning.poseProblem(threadId, problemDraft);
        const posed = yield* instructions.lessonState(threadId);
        assert.include(posed, `Open card: problem ${problemId}`);
        for (const hidden of [problemDraft.modelSolution, ...problemDraft.hints])
          assert.notInclude(posed, hidden);
        assert.notInclude(posed, questionId);

        yield* learning.setSessionMode({ threadId: drill, mode: "drill" });
        assert.include(yield* instructions.lessonState(drill), "Mode: drill. This mode refuses");

        // A record that does not decode gives no state rather than failing the turn.
        const sql = yield* SqlClient.SqlClient;
        yield* sql`
          INSERT INTO learning_plans (thread_id, plan_json) VALUES (${drill}, ${"{not json"})
        `;
        assert.isUndefined(yield* instructions.lessonState(drill));
      }).pipe(Effect.provide(TutorInstructions.layer.pipe(Layer.provideMerge(makeLayer(sent)))));
    }),
);

it.effect(
  "propagates FIRe implicit review credit down derivation chains and flags fragile premises",
  () =>
    Effect.gen(function* () {
      const sent = yield* Ref.make<ReadonlyArray<string>>([]);
      yield* Effect.gen(function* () {
        const learning = yield* LearningService.LearningService;
        const recorded = yield* learning.recordGraph(threadId, {
          propositions: [
            { key: "deriv", name: "Derivative", statement: "Instantaneous rate of change." },
            { key: "chain", name: "Chain rule", statement: "Derivative of a composition." },
            { key: "backprop", name: "Backprop", statement: "Reverse-mode chain rule." },
          ],
          chains: [
            { premises: ["deriv"], conclusion: "chain" },
            { premises: ["chain"], conclusion: "backprop" },
          ],
        });
        const idOf = (key: string) => recorded.propositions.find((p) => p.key === key)!.id;
        const derivId = idOf("deriv");
        const chainId = idOf("chain");
        const backpropId = idOf("backprop");

        // Advance past the 12-hour spacing floor and daily due threshold so ancestors are due.
        yield* TestClock.adjust("2 days");
        const before = yield* learning.getKnowledge();
        const backpropBefore = before.reviews.find((r) => r.propositionId === backpropId)!;
        assert.deepEqual(backpropBefore.fragilePremiseIds, [chainId, derivId].toSorted());

        // Solve a produced problem targeting Backprop cleanly -> FIRe reinforces Chain rule and Derivative.
        const { problemId } = yield* learning.poseProblem(threadId, {
          ...problemDraft,
          targets: [backpropId],
        });
        yield* learning.submitSolution({
          threadId,
          problemId,
          text: "Apply chain rule backwards through each layer.",
          gaveUp: false,
        });
        yield* learning.concludeProblem(threadId, {
          problemId,
          outcome: "solved",
          verdict: "Clean derivation.",
          retest: false,
        });

        const after = yield* learning.getKnowledge();
        const chainAfter = after.reviews.find((r) => r.propositionId === chainId)!;
        const derivAfter = after.reviews.find((r) => r.propositionId === derivId)!;
        assert.equal(chainAfter.implicitBoosts, 1);
        assert.equal(derivAfter.implicitBoosts, 1);
        assert.isString(chainAfter.lastImplicitAt);
        assert.isFalse(chainAfter.due);
        assert.isFalse(derivAfter.due);

        // Both ideas were reinforced by this one solution. Combining and separating
        // them must keep the original timestamps without counting the solution twice.
        yield* TestClock.adjust("1 minute");
        yield* learning.mergePropositions({ keepId: chainId, mergeIds: [derivId] });
        const combined = (yield* learning.getKnowledge()).reviews.find(
          (r) => r.propositionId === chainId,
        )!;
        assert.equal(combined.implicitBoosts, 1);
        assert.equal(combined.lastImplicitAt, chainAfter.lastImplicitAt);
        yield* learning.unmergeProposition({ id: derivId });
        const restored = (yield* learning.getKnowledge()).reviews;
        for (const previous of [derivAfter, chainAfter]) {
          const review = restored.find((r) => r.propositionId === previous.propositionId)!;
          assert.equal(review.implicitBoosts, previous.implicitBoosts);
          assert.equal(review.lastImplicitAt, previous.lastImplicitAt);
          assert.equal(review.dueAt, previous.dueAt);
        }
      }).pipe(Effect.provide(makeLayer(sent)));
    }),
);

it.effect("runs interactive lab, faded worked example, and spot-the-flaw critique problems", () =>
  Effect.gen(function* () {
    const sent = yield* Ref.make<ReadonlyArray<string>>([]);
    yield* Effect.gen(function* () {
      const learning = yield* LearningService.LearningService;
      const fileSystem = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const config = yield* ServerConfig;

      // 1. Interactive micro-lab problem
      const { problemId: labId } = yield* learning.poseProblem(threadId, {
        ...problemDraft,
        statement: "Tune the damping ratio until the system is critically damped.",
        lab: {
          title: "Damped oscillator",
          html: "<!doctype html><html><body><input type='range' id='z'></body></html>",
          height: 360,
          goal: "Reach zeta = 1.0 with zero overshoot.",
        },
      });
      const openLab = (yield* learning.getThreadState(threadId)).problems.find(
        (p) => p.id === labId,
      )!;
      assert.isNotNull(openLab.lab);
      assert.equal(openLab.lab!.title, "Damped oscillator");
      const storedHtml = yield* fileSystem.readFileString(
        path.join(config.attachmentsDir, `${openLab.lab!.attachmentId}.html`),
      );
      assert.include(storedHtml, "window.aprendeLab=");

      yield* learning.submitSolution({
        threadId,
        problemId: labId,
        lab: {
          summary: "zeta = 1.00 (critically damped)",
          valuesJson: JSON.stringify({ zeta: 1 }),
          checks: [{ label: "No overshoot", passed: true }],
          autoSolved: true,
        },
        text: "Settled without oscillating.",
        gaveUp: false,
      });
      assert.include((yield* Ref.get(sent)).at(-1)!, "Lab state: zeta = 1.00 (critically damped)");
      yield* learning.concludeProblem(threadId, {
        problemId: labId,
        outcome: "solved",
        verdict: "Exact critical damping.",
        retest: false,
      });

      // 2. Faded worked example problem
      const { problemId: fadedId } = yield* learning.poseProblem(threadId, {
        ...problemDraft,
        statement: "Complete the final derivative step.",
        faded: [
          {
            kind: "given",
            label: "Identify outer and inner",
            content: "$f(u) = \\sin(u)$ and $u = x^2$",
            reason: "Split the composition before differentiating.",
          },
          {
            kind: "blank",
            label: "Multiply derivatives",
            prompt: "Write $f'(u) \\cdot u'(x)$ in terms of $x$.",
            expected: "$2x \\cos(x^2)$",
            options: ["$2x \\cos(x^2)$", "$\\cos(x^2)$"],
          },
        ],
      });
      const openFaded = (yield* learning.getThreadState(threadId)).problems.find(
        (p) => p.id === fadedId,
      )!;
      assert.isNotNull(openFaded.faded);
      const blankBefore = openFaded.faded!.steps[1]!;
      assert.equal(blankBefore.kind, "blank");
      if (blankBefore.kind === "blank") assert.isNull(blankBefore.expected);

      const selectBlank = (answer: string) =>
        learning.submitSolution({
          threadId,
          problemId: fadedId,
          fadedAnswers: [answer],
          gaveUp: false,
        });
      yield* selectBlank("not an option").pipe(Effect.flip);
      const { problem: solvedBlank } = yield* selectBlank("$2x \\cos(x^2)$");
      assert.equal(solvedBlank.status, "concluded");
      assert.equal(solvedBlank.conclusion?.outcome, "solved");
      assert.include((yield* Ref.get(sent)).at(-1)!, "Do not call conclude_problem");
      yield* learning
        .concludeProblem(threadId, {
          problemId: fadedId,
          outcome: "missed",
          verdict: "Cannot override the app.",
          retest: false,
        })
        .pipe(Effect.flip);
      const concludedFaded = (yield* learning.getThreadState(threadId)).problems.find(
        (p) => p.id === fadedId,
      )!;
      const blankAfter = concludedFaded.faded!.steps[1]!;
      if (blankAfter.kind === "blank") assert.equal(blankAfter.expected, "$2x \\cos(x^2)$");

      // 3. Spot-the-flaw critique problem
      const { problemId: critiqueId } = yield* learning.poseProblem(threadId, {
        ...problemDraft,
        statement: "Find the illegal algebraic move in this proof that 1 = 2.",
        critique: {
          steps: [
            { label: "Start", content: "Let $a = b$ with $a \\neq 0$." },
            { label: "Factor", content: "$(a + b)(a - b) = b(a - b)$" },
            { label: "Cancel", content: "Divide both sides by $(a - b)$ to get $a + b = b$." },
          ],
          flawedSteps: [2],
        },
      });
      const openCritique = (yield* learning.getThreadState(threadId)).problems.find(
        (p) => p.id === critiqueId,
      )!;
      assert.isNull(openCritique.critique!.flawedSteps);

      const { problem: submittedCritique } = yield* learning.submitSolution({
        threadId,
        problemId: critiqueId,
        critiqueSteps: [2],
        gaveUp: false,
      });
      assert.deepEqual(submittedCritique.critique!.flawedSteps, [2]);
      assert.isTrue(submittedCritique.critique!.pickedCorrect);
      assert.equal(submittedCritique.status, "concluded");
      assert.equal(submittedCritique.conclusion?.outcome, "solved");
      assert.include((yield* Ref.get(sent)).at(-1)!, "matched the committed flaw");
    }).pipe(Effect.provide(makeLayer(sent)));
  }),
);

it.effect(
  "compiles 0ms sequences, publishes living field guides, and compresses due reviews to the FIRe frontier",
  () =>
    Effect.gen(function* () {
      const sent = yield* Ref.make<ReadonlyArray<string>>([]);
      yield* Effect.gen(function* () {
        const learning = yield* LearningService.LearningService;

        // Build a 3-node due derivation chain A -> B -> C.
        const recorded = yield* learning.recordGraph(threadId, {
          propositions: [
            { key: "a", name: "Base types", statement: "Primitive values carry literal types." },
            { key: "b", name: "Widening", statement: "Mutable bindings widen literals." },
            { key: "c", name: "Const assertions", statement: "as const preserves literal types." },
          ],
          chains: [
            { premises: ["a"], conclusion: "b" },
            { premises: ["b"], conclusion: "c" },
          ],
        });
        const idOf = (key: string) => recorded.propositions.find((p) => p.key === key)!.id;
        const aId = idOf("a");
        const bId = idOf("b");
        const cId = idOf("c");

        yield* TestClock.adjust("2 days");

        // 1. FIRe frontier compression across getKnowledge and dueForReview.
        const knowledge = yield* learning.getKnowledge();
        const cReview = knowledge.reviews.find((r) => r.propositionId === cId)!;
        const aReview = knowledge.reviews.find((r) => r.propositionId === aId)!;
        assert.isTrue(cReview.isFrontier);
        assert.equal(cReview.coversCount, 2);
        assert.isUndefined(aReview.isFrontier);

        const due = yield* learning.dueForReview(threadId, { allNotebooks: true });
        assert.equal(due.total, 3);
        assert.equal(due.frontierTotal, 1);
        assert.equal(due.propositions[0]!.id, cId);
        assert.equal(due.propositions[0]!.coversCount, 2);

        // 2. Compiled 0ms sequence: pose + submit clean pass -> sends trace & boosts ancestors via FIRe.
        const { sequenceId } = yield* learning.poseSequence(threadId, {
          title: "Widening rapid check",
          targets: [cId],
          beats: [
            {
              kind: "choice",
              prompt: "What is the type of `let x = 'hi'`?",
              options: ["string", "'hi'", "unknown"],
              correct: 0,
              explanation: "Mutable let widens literals to string.",
            },
            {
              kind: "order",
              prompt: "Order the inference steps.",
              items: ["Read literal", "Check mutability", "Widen to string"],
              explanation: "Inference reads literal, checks let, then widens.",
            },
          ],
        });
        const openState = yield* learning.getThreadState(threadId);
        assert.equal(openState.sequences?.length, 1);
        assert.equal(openState.sequences![0]!.id, sequenceId);

        const { sequence } = yield* learning.submitSequence({
          threadId,
          sequenceId,
          results: [
            { beatIndex: 0, passed: true, attempts: 1, durationMs: 1400, response: "string" },
            {
              beatIndex: 1,
              passed: true,
              attempts: 1,
              durationMs: 2200,
              response: "Read literal -> Check mutability -> Widen to string",
            },
          ],
        });
        assert.equal(sequence.status, "completed");
        assert.include(
          (yield* Ref.get(sent)).at(-1)!,
          'Sequence "Widening rapid check": completed (2/2 passed).',
        );
        // The next trace carries the pace over the beats since the plan began, not the
        // placement before it.
        yield* TestClock.adjust("1 second");
        yield* learning.setPlan(threadId, {
          nodes: [{ id: "widen", title: "Widening", approach: "problem" }],
          edges: [],
        });
        const next = yield* learning.poseSequence(threadId, {
          title: "Widening again",
          targets: [cId],
          beats: [
            {
              kind: "choice",
              prompt: "What is the type of `const x = 'hi'`?",
              options: ["string", "'hi'"],
              correct: 1,
              explanation: "A const keeps the literal.",
            },
            {
              kind: "choice",
              prompt: "And `let y = x`?",
              options: ["string", "'hi'"],
              correct: 0,
              explanation: "let widens again.",
            },
            {
              kind: "choice",
              prompt: "And `const z = y`?",
              options: ["string", "'hi'"],
              correct: 0,
              explanation: "y is already a string.",
            },
          ],
        });
        yield* learning.submitSequence({
          threadId,
          sequenceId: next.sequenceId,
          results: [
            { beatIndex: 0, passed: true, attempts: 1, durationMs: 900, response: "'hi'" },
            { beatIndex: 1, passed: true, attempts: 1, durationMs: 1100, response: "string" },
            { beatIndex: 2, passed: true, attempts: 1, durationMs: 1000, response: "string" },
          ],
        });
        assert.include(
          (yield* Ref.get(sent)).at(-1)!,
          "Pace: 3 of the last 3 beats right on the first try (aim for 80 to 90%). 3 clean in a row",
        );

        const afterKnowledge = yield* learning.getKnowledge();
        assert.equal(
          afterKnowledge.reviews.find((r) => r.propositionId === bId)!.implicitBoosts,
          1,
        );
        assert.equal(
          afterKnowledge.reviews.find((r) => r.propositionId === aId)!.implicitBoosts,
          1,
        );
      }).pipe(Effect.provide(makeLayer(sent)));
    }),
);

it.effect(
  "buildSprint compresses due ideas to frontier cards and gradeSprintCard updates FSRS + FIRe premises at 0ms",
  () =>
    Effect.gen(function* () {
      const sent = yield* Ref.make<ReadonlyArray<string>>([]);
      yield* Effect.gen(function* () {
        const learning = yield* LearningService.LearningService;
        const recorded = yield* learning.recordGraph(threadId, {
          propositions: [
            { key: "p1", name: "Base rule", statement: "Base rule holds." },
            { key: "p2", name: "Middle step", statement: "Middle step follows from base." },
            { key: "p3", name: "Top theorem", statement: "Top theorem follows from middle." },
          ],
          chains: [
            { premises: ["p1"], conclusion: "p2" },
            { premises: ["p2"], conclusion: "p3" },
          ],
        });
        const idOf = (key: string) => recorded.propositions.find((p) => p.key === key)!.id;
        const p1 = idOf("p1");
        const p2 = idOf("p2");
        const p3 = idOf("p3");

        yield* TestClock.adjust("2 days");

        const sprint = yield* learning.buildSprint({});
        assert.equal(sprint.totalDue, 3);
        assert.equal(sprint.frontierCount, 1);
        assert.equal(sprint.coveredByFrontier, 2);
        assert.equal(sprint.cards.length, 1);
        assert.equal(sprint.cards[0]!.propositionId, p3);
        assert.equal(sprint.cards[0]!.coversCount, 2);
        assert.sameMembers([...sprint.cards[0]!.coversNames], ["Base rule", "Middle step"]);

        // A sprint for one subject holds only that subject's ideas, whichever ideas were asked for.
        const asked = { propositionIds: [p1, p2, p3] };
        const elsewhere = yield* learning.buildSprint({
          ...asked,
          projectId: ProjectId.make("project-other"),
        });
        assert.deepEqual(elsewhere.cards, []);
        assert.equal(elsewhere.totalDue, 0);
        const here = yield* learning.buildSprint({
          ...asked,
          projectId: ProjectId.make("project-learning"),
        });
        assert.equal(here.cards[0]!.propositionId, p3);

        // Grading the frontier card as "instant" refreshes both underlying premises via FIRe.
        const graded = yield* learning.gradeSprintCard({
          propositionId: p3,
          grade: "instant",
        });
        assert.equal(graded.propositionId, p3);
        assert.equal(graded.refreshedPremises.length, 2);
        assert.sameMembers(
          graded.refreshedPremises.map((p) => p.propositionId),
          [p1, p2],
        );

        const afterSprint = yield* learning.buildSprint({});
        assert.isFalse(afterSprint.cards.some((c) => c.propositionId === p3));

        // Grading a targeted proposition as "missed" records a lapse without FIRe credit.
        const missed = yield* learning.gradeSprintCard({
          propositionId: p1,
          grade: "missed",
        });
        assert.equal(missed.refreshedPremises.length, 0);
      }).pipe(Effect.provide(makeLayer(sent)));
    }),
);

it.effect(
  "preloads follow-up exercises behind an open card and promotes them at 0ms on clean passes",
  () =>
    Effect.gen(function* () {
      const sent = yield* Ref.make<ReadonlyArray<string>>([]);
      yield* Effect.gen(function* () {
        const learning = yield* LearningService.LearningService;
        yield* learning.setPlan(threadId, {
          nodes: [{ id: "n1", title: "Compare rates", approach: "problem" }],
          edges: [],
        });

        // Preload with nothing open opens immediately.
        const q1 = yield* learning.askQuestion(threadId, {
          purpose: "check",
          format: "choice",
          preload: true,
          question: "Which rate is higher: 3/4 or 2/3?",
          options: ["3/4", "2/3"],
          correctOptions: [0],
          explanation: "0.75 > 0.67.",
          planNodeId: "n1",
        });
        assert.isFalse(q1.preloaded);
        assert.isFalse(q1.replaced);

        // Preload with q1 open stages q2 as queued without replacing q1.
        const q2 = yield* learning.askQuestion(threadId, {
          purpose: "check",
          format: "choice",
          preload: true,
          question: "Which rate is lower: 1/5 or 1/4?",
          options: ["1/5", "1/4"],
          correctOptions: [0],
          explanation: "0.20 < 0.25.",
          planNodeId: "n1",
        });
        assert.isTrue(q2.preloaded);
        assert.isFalse(q2.replaced);

        const staged = yield* learning.getThreadState(threadId);
        assert.equal(staged.questions.find((q) => q.id === q1.questionId)!.status, "open");
        assert.equal(staged.questions.find((q) => q.id === q2.questionId)!.status, "queued");

        // Answering q1 right promotes q2 immediately to open and tells the tutor.
        const q1View = staged.questions.find((q) => q.id === q1.questionId)!;
        const rightIndex = q1View.options.indexOf("3/4");
        yield* learning.answer({
          threadId,
          questionId: q1.questionId,
          selectedOptions: [rightIndex],
          dontKnow: false,
        });
        const afterRight = yield* learning.getThreadState(threadId);
        assert.equal(afterRight.questions.find((q) => q.id === q1.questionId)!.status, "answered");
        assert.equal(afterRight.questions.find((q) => q.id === q2.questionId)!.status, "open");
        assert.include(
          (yield* Ref.get(sent)).at(-1)!,
          `Preloaded exercise ${q2.questionId} is already open`,
        );

        // Stage a sequence behind q2, then answer q2 wrong: queued sequence is skipped so tutor repairs.
        const seq = yield* learning.poseSequence(threadId, {
          title: "Quick rates",
          preload: true,
          planNodeId: "n1",
          targets: ["Rates"],
          beats: [
            {
              kind: "choice",
              prompt: "2/5 as percent?",
              options: ["40%", "25%"],
              correct: 0,
              explanation: "2/5 = 0.40.",
            },
            {
              kind: "choice",
              prompt: "3/10 as percent?",
              options: ["30%", "3%"],
              correct: 0,
              explanation: "3/10 = 0.30.",
            },
            {
              kind: "cloze",
              prompt: "6 out of 10 is ___.",
              options: ["60%", "6%"],
              correct: 0,
              explanation: "Six tenths is sixty hundredths.",
            },
          ],
        });
        assert.isTrue(seq.preloaded);
        const q2View = (yield* learning.getThreadState(threadId)).questions.find(
          (q) => q.id === q2.questionId,
        )!;
        const wrongIndex = q2View.options.indexOf("1/4");
        yield* learning.answer({
          threadId,
          questionId: q2.questionId,
          selectedOptions: [wrongIndex],
          dontKnow: false,
        });
        const afterMiss = yield* learning.getThreadState(threadId);
        assert.equal(afterMiss.sequences!.find((s) => s.id === seq.sequenceId)!.status, "skipped");
        assert.notInclude((yield* Ref.get(sent)).at(-1)!, "is already open");

        // Clean sequence completion promotes a preloaded problem.
        const seq2 = yield* learning.poseSequence(threadId, {
          title: "Warmup rates",
          planNodeId: "n1",
          targets: ["Rates"],
          beats: [
            {
              kind: "choice",
              prompt: "1/2 as percent?",
              options: ["50%", "20%"],
              correct: 0,
              explanation: "1/2 = 0.50.",
            },
            {
              kind: "choice",
              prompt: "1/4 as percent?",
              options: ["25%", "40%"],
              correct: 0,
              explanation: "1/4 = 0.25.",
            },
            {
              kind: "cloze",
              prompt: "6 out of 10 is ___.",
              options: ["60%", "6%"],
              correct: 0,
              explanation: "Six tenths is sixty hundredths.",
            },
          ],
        });
        const prob = yield* learning.poseProblem(threadId, {
          ...problemDraft,
          preload: true,
          planNodeId: "n1",
        });
        assert.isTrue(prob.preloaded);
        yield* learning.submitSequence({
          threadId,
          sequenceId: seq2.sequenceId,
          results: [
            { beatIndex: 0, passed: true, attempts: 1, durationMs: 500, response: "50%" },
            { beatIndex: 1, passed: true, attempts: 1, durationMs: 500, response: "25%" },
            { beatIndex: 2, passed: true, attempts: 1, durationMs: 500, response: "60%" },
          ],
        });
        const afterSeq = yield* learning.getThreadState(threadId);
        assert.equal(afterSeq.problems.find((p) => p.id === prob.problemId)!.status, "open");
        assert.include(
          (yield* Ref.get(sent)).at(-1)!,
          `Preloaded exercise ${prob.problemId} is already open`,
        );
      }).pipe(Effect.provide(makeLayer(sent)));
    }),
);

it.effect(
  "reverts both promoted and skipped preloaded cards back to queued when sending the answer fails",
  () =>
    Effect.gen(function* () {
      const sent = yield* Ref.make<ReadonlyArray<string>>([]);
      yield* Effect.gen(function* () {
        const learning = yield* LearningService.LearningService;
        const q1 = yield* learning.askQuestion(threadId, measureQuestion);
        const q2 = yield* learning.askQuestion(threadId, {
          ...measureQuestion,
          preload: true,
          question: "Follow-up measure?",
        });
        assert.isTrue(q2.preloaded);
        const q1View = (yield* learning.getThreadState(threadId)).questions[0]!;
        const rightIndex = q1View.options.indexOf("A must come before B");
        const wrongIndex = q1View.options.indexOf("B must come before A");
        assert.isAtLeast(rightIndex, 0);
        assert.isAtLeast(wrongIndex, 0);

        // Right answer failing to send must revert q1 -> open AND q2 -> queued (never [open, open]).
        assert.isTrue(
          Exit.isFailure(
            yield* Effect.exit(
              learning.answer({
                threadId,
                questionId: q1.questionId,
                selectedOptions: [rightIndex],
                dontKnow: false,
              }),
            ),
          ),
        );
        const afterRightFail = yield* learning.getThreadState(threadId);
        assert.equal(afterRightFail.questions.find((q) => q.id === q1.questionId)!.status, "open");
        assert.equal(
          afterRightFail.questions.find((q) => q.id === q2.questionId)!.status,
          "queued",
        );

        // Wrong answer failing to send must revert q1 -> open AND q2 -> queued (never [open, skipped]).
        assert.isTrue(
          Exit.isFailure(
            yield* Effect.exit(
              learning.answer({
                threadId,
                questionId: q1.questionId,
                selectedOptions: [wrongIndex],
                dontKnow: false,
              }),
            ),
          ),
        );
        const afterWrongFail = yield* learning.getThreadState(threadId);
        assert.equal(afterWrongFail.questions.find((q) => q.id === q1.questionId)!.status, "open");
        assert.equal(
          afterWrongFail.questions.find((q) => q.id === q2.questionId)!.status,
          "queued",
        );
      }).pipe(Effect.provide(makeLayer(sent, { sendFails: true })));
    }),
);

it.effect(
  "preserves mixed-type FIFO, settles tutor-graded problems and recalls, and keeps currentNodeId on open cards",
  () =>
    Effect.gen(function* () {
      const sent = yield* Ref.make<ReadonlyArray<string>>([]);
      yield* Effect.gen(function* () {
        const learning = yield* LearningService.LearningService;
        yield* learning.setPlan(threadId, {
          nodes: [
            { id: "n1", title: "Step 1", approach: "problem" },
            { id: "n2", title: "Step 2", approach: "problem" },
          ],
          edges: [{ from: "n1", to: "n2" }],
        });

        // Open question on n1, then preload a problem FIRST and a question SECOND on n2 at the same TestClock instant.
        const q1 = yield* learning.askQuestion(threadId, {
          purpose: "check",
          format: "choice",
          question: "Which rate is higher: 3/4 or 2/3?",
          options: ["3/4", "2/3"],
          correctOptions: [0],
          explanation: "0.75 > 0.67.",
          planNodeId: "n1",
        });
        const stagedProblem = yield* learning.poseProblem(threadId, {
          ...problemDraft,
          preload: true,
          planNodeId: "n2",
        });
        const stagedQuestion = yield* learning.askQuestion(threadId, {
          purpose: "check",
          format: "choice",
          preload: true,
          question: "Which rate is lower: 1/5 or 1/4?",
          options: ["1/5", "1/4"],
          correctOptions: [0],
          explanation: "0.20 < 0.25.",
          planNodeId: "n2",
        });
        assert.isTrue(stagedProblem.preloaded);
        assert.isTrue(stagedQuestion.preloaded);

        // Queued cards on n2 must NOT advance currentNodeId ahead of open n1.
        const beforeAnswer = yield* learning.getThreadState(threadId);
        assert.equal(beforeAnswer.currentNodeId, "n1");

        // Answering q1 right promotes the FIRST-staged exercise (stagedProblem, strict FIFO across types) and moves currentNodeId to n2.
        const q1View = beforeAnswer.questions.find((q) => q.id === q1.questionId)!;
        yield* learning.answer({
          threadId,
          questionId: q1.questionId,
          selectedOptions: [q1View.options.indexOf("3/4")],
          dontKnow: false,
        });
        const afterQ1 = yield* learning.getThreadState(threadId);
        assert.equal(
          afterQ1.problems.find((p) => p.id === stagedProblem.problemId)!.status,
          "open",
        );
        assert.equal(
          afterQ1.questions.find((q) => q.id === stagedQuestion.questionId)!.status,
          "queued",
        );
        assert.equal(afterQ1.currentNodeId, "n2");

        // Submitting & concluding the tutor-graded problem as solved promotes stagedQuestion and tells the tutor in note.
        yield* learning.submitSolution({
          threadId,
          problemId: stagedProblem.problemId,
          text: "Worked out the rate.",
          gaveUp: false,
        });
        const concluded = yield* learning.concludeProblem(threadId, {
          problemId: stagedProblem.problemId,
          outcome: "solved",
          verdict: "Clean solution.",
          retest: false,
        });
        assert.include(
          concluded.note ?? "",
          `Preloaded exercise ${stagedQuestion.questionId} is already open`,
        );
        const afterConclude = yield* learning.getThreadState(threadId);
        assert.equal(
          afterConclude.questions.find((q) => q.id === stagedQuestion.questionId)!.status,
          "open",
        );

        // Ungraded recall question skips queued follow-ups so nothing strands in queued status.
        const recall = yield* learning.askQuestion(threadId, {
          ...recallQuestion,
          purpose: "check",
          planNodeId: "n2",
        });
        const queuedAfterRecall = yield* learning.askQuestion(threadId, {
          ...measureQuestion,
          purpose: "check",
          preload: true,
          planNodeId: "n2",
        });
        assert.isTrue(queuedAfterRecall.preloaded);
        yield* learning.answer({
          threadId,
          questionId: recall.questionId,
          selectedOptions: [],
          text: "My explanation.",
          dontKnow: false,
        });
        const afterRecall = yield* learning.getThreadState(threadId);
        assert.equal(
          afterRecall.questions.find((q) => q.id === queuedAfterRecall.questionId)!.status,
          "skipped",
        );

        // S2: Concluding an older submitted problem never promotes a newer open card's queue.
        const pOld = yield* learning.poseProblem(threadId, { ...problemDraft, planNodeId: "n2" });
        yield* learning.submitSolution({
          threadId,
          problemId: pOld.problemId,
          text: "First attempt.",
          gaveUp: false,
        });
        const qNew = yield* learning.askQuestion(threadId, {
          ...measureQuestion,
          purpose: "check",
          planNodeId: "n2",
        });
        const qStagedBehindNew = yield* learning.askQuestion(threadId, {
          ...measureQuestion,
          purpose: "check",
          preload: true,
          planNodeId: "n2",
          question: "Queued behind newer open card?",
        });
        assert.isTrue(qStagedBehindNew.preloaded);
        yield* learning.concludeProblem(threadId, {
          problemId: pOld.problemId,
          outcome: "solved",
          verdict: "Looks good.",
          retest: false,
        });
        const afterOldConclude = yield* learning.getThreadState(threadId);
        assert.equal(
          afterOldConclude.questions.find((q) => q.id === qNew.questionId)!.status,
          "open",
        );
        assert.equal(
          afterOldConclude.questions.find((q) => q.id === qStagedBehindNew.questionId)!.status,
          "queued",
        );

        // S9: Promoting a preloaded exercise updates its createdAt to the actual opening time.
        const stagedBeforeAdvance = afterOldConclude.questions.find(
          (q) => q.id === qStagedBehindNew.questionId,
        )!.createdAt;
        yield* TestClock.adjust("5 minutes");
        const qNewView = afterOldConclude.questions.find((q) => q.id === qNew.questionId)!;
        yield* learning.answer({
          threadId,
          questionId: qNew.questionId,
          selectedOptions: [qNewView.options.indexOf("A must come before B")],
          dontKnow: false,
        });
        const promotedAt = (yield* learning.getThreadState(threadId)).questions.find(
          (q) => q.id === qStagedBehindNew.questionId,
        )!.createdAt;
        assert.isAbove(Date.parse(promotedAt), Date.parse(stagedBeforeAdvance));
      }).pipe(Effect.provide(makeLayer(sent)));
    }),
);

it.effect(
  "serializes a concurrent exercise write against an in-flight answer rollback so two cards never open",
  () =>
    Effect.gen(function* () {
      const sent = yield* Ref.make<ReadonlyArray<string>>([]);
      const reached = yield* Deferred.make<void>();
      const resume = yield* Deferred.make<void>();
      const pause = Deferred.succeed(reached, undefined).pipe(
        Effect.andThen(Deferred.await(resume)),
      );
      yield* Effect.gen(function* () {
        const learning = yield* LearningService.LearningService;
        const q1 = yield* learning.askQuestion(threadId, measureQuestion);
        const q2 = yield* learning.askQuestion(threadId, {
          ...measureQuestion,
          preload: true,
          question: "Staged Q2?",
        });
        assert.isTrue(q2.preloaded);
        const q1View = (yield* learning.getThreadState(threadId)).questions[0]!;
        const rightIndex = q1View.options.indexOf("A must come before B");

        const answering = yield* learning
          .answer({
            threadId,
            questionId: q1.questionId,
            selectedOptions: [rightIndex],
            dontKnow: false,
          })
          .pipe(Effect.forkChild);
        yield* Deferred.await(reached);

        // A concurrent askQuestion arrives while answer is sending; threadWriteLock holds it until rollback completes.
        const asking = yield* learning
          .askQuestion(threadId, { ...measureQuestion, question: "Replacement Q3?" })
          .pipe(Effect.forkChild);
        yield* Deferred.succeed(resume, undefined);

        assert.isTrue(Exit.isFailure(yield* Fiber.await(answering)));
        const q3 = yield* Fiber.join(asking);

        const state = yield* learning.getThreadState(threadId);
        const openIds = state.questions.filter((q) => q.status === "open").map((q) => q.id);
        assert.deepEqual(openIds, [q3.questionId]);
      }).pipe(Effect.provide(makeLayer(sent, { sendFails: true, sending: pause })));

      // Same lock guarantees an in-flight tutor-graded problem rollback cannot leave two cards open.
      const reachedProb = yield* Deferred.make<void>();
      const resumeProb = yield* Deferred.make<void>();
      const probPause = Deferred.succeed(reachedProb, undefined).pipe(
        Effect.andThen(Deferred.await(resumeProb)),
      );
      yield* Effect.gen(function* () {
        const probLearning = yield* LearningService.LearningService;
        const p1 = yield* probLearning.poseProblem(threadId, problemDraft);
        const submitting = yield* probLearning
          .submitSolution({
            threadId,
            problemId: p1.problemId,
            text: "My solution.",
            gaveUp: false,
          })
          .pipe(Effect.forkChild);
        yield* Deferred.await(reachedProb);
        const replacing = yield* probLearning
          .askQuestion(threadId, { ...measureQuestion, question: "Replacement Q4?" })
          .pipe(Effect.forkChild);
        yield* Deferred.succeed(resumeProb, undefined);
        assert.isTrue(Exit.isFailure(yield* Fiber.await(submitting)));
        const q4 = yield* Fiber.join(replacing);
        const probState = yield* probLearning.getThreadState(threadId);
        assert.equal(probState.problems.find((p) => p.id === p1.problemId)!.status, "skipped");
        assert.deepEqual(
          probState.questions.filter((q) => q.status === "open").map((q) => q.id),
          [q4.questionId],
        );
      }).pipe(Effect.provide(makeLayer(sent, { sendFails: true, sending: probPause })));
    }),
);
