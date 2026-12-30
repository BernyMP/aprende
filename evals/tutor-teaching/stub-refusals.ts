// The stub's log and the server refusals it replays from it. Pure, so tests can import it.
import type {
  LearningOutlineTopic,
  LearningPlanEdge,
  LearningPlanNode,
  LearningSequenceBeat,
  LearningStrand,
} from "@aprende/contracts";
import * as Result from "effect/Result";
import * as Schema from "effect/Schema";

import {
  checkProgram,
  conclusionProblem,
  draftMapTopics,
  planApproachProblem,
  planProblem,
  placePlanSteps,
  planTopic,
  topicAhead,
  predictFirstProblem,
  problemAsMeant,
  problemDraftProblem,
  questionDraftProblem,
  sequenceDraftProblem,
  type PlanNodeDraft,
  type ProblemDraft,
  type QuestionDraft,
} from "../../apps/server/src/learning/learningLogic.ts";
import { LearnToolkit } from "../../apps/server/src/mcp/toolkits/learn/tools.ts";

/** A tool call the stub answered; a refused one showed no card and changed nothing. */
export interface StubCall {
  readonly name: string;
  readonly input: Readonly<Record<string, unknown>>;
  readonly result: unknown;
  readonly refused?: true;
  readonly acceptedAt?: number;
}

/** Written by run.ts before a turn whose message answers this card: question, problem or sequence. */
export interface StubAnswer {
  readonly answered: string;
}

export type StubLogEntry = StubCall | StubAnswer;

const CARD_IDS: Readonly<Record<string, string>> = {
  ask_question: "questionId",
  pose_problem: "problemId",
  run_sequence: "sequenceId",
};

/** Whether the learner left the last card unanswered, so a new one replaces it, as the server says. */
export const leavesCardOpen = (log: ReadonlyArray<StubLogEntry>): boolean => {
  const card = log.findLast(
    (entry): entry is StubCall =>
      "name" in entry && entry.refused === undefined && entry.name in CARD_IDS,
  );
  if (card === undefined) return false;
  const id = (card.result as Record<string, unknown>)[CARD_IDS[card.name]!];
  return !log.some((entry) => "answered" in entry && entry.answered === id);
};

export const parseStubLog = (text: string): ReadonlyArray<StubLogEntry> =>
  text
    .split("\n")
    .filter(Boolean)
    .map((line) => JSON.parse(line) as StubLogEntry);

const decoders = new Map(
  Object.entries(LearnToolkit.tools).map(([name, tool]) => [
    name,
    Schema.decodeUnknownResult(
      Schema.toCodecJson(tool.parametersSchema as Schema.Codec<unknown, unknown>),
    ),
  ]),
);

/**
 * Tool input as the server reads it, or why it refuses it: decoded with the tool's own JSON codec
 * (a key set to null is absent), and a problem as `problemAsMeant` leaves it, with the note it
 * gives. Tools outside the learn toolkit pass through.
 */
export function decodeToolInput(
  name: string,
  input: unknown,
  log: ReadonlyArray<StubLogEntry> = [],
):
  | { readonly input: Readonly<Record<string, unknown>>; readonly note?: string | undefined }
  | { readonly refusal: string } {
  const decode = decoders.get(name);
  if (decode === undefined) return { input: (input ?? {}) as Readonly<Record<string, unknown>> };
  const decoded = decode(input ?? {});
  if (Result.isFailure(decoded))
    return { refusal: `Invalid parameters for ${name}: ${decoded.failure.message}` };
  if (name !== "pose_problem")
    return { input: decoded.success as Readonly<Record<string, unknown>> };
  const plan = log.findLast(
    (entry): entry is StubCall => "name" in entry && entry.name === "set_plan" && !entry.refused,
  );
  const meant = problemAsMeant(
    decoded.success as ProblemDraft,
    listed<LearningPlanNode>(plan?.input.nodes),
  );
  return { input: meant.draft as unknown as Readonly<Record<string, unknown>>, note: meant.note };
}

const listed = <A>(value: unknown) => (Array.isArray(value) ? value : []) as ReadonlyArray<A>;

/** The notebook's map at session start: what get_outline returns. */
export interface StubOutline {
  readonly topics?: ReadonlyArray<LearningOutlineTopic>;
  readonly lessonTopicId?: string | null;
}

/**
 * The map and the session's topic as the server would hold them after this log: the stub drafts
 * set_map's topics from the starting map with ids `t-map-1`, `t-map-2`, …, a map moves the session
 * to its first topic left to do, set_plan's topicId moves it there, and work posed on a later
 * topic's plan step moves it on. Topics settling as learned is not simulated.
 */
export function stubLesson(
  log: ReadonlyArray<StubLogEntry>,
  outline: StubOutline,
): { readonly topics: ReadonlyArray<LearningOutlineTopic>; readonly topicId: string | undefined } {
  let topics = outline.topics ?? [];
  let topicId = outline.lessonTopicId ?? undefined;
  let steps: ReadonlyArray<LearningPlanNode> = [];
  for (const entry of log) {
    if (!("name" in entry) || entry.refused === true) continue;
    if (entry.name === "set_map" && Array.isArray(entry.input.topics)) {
      let fresh = 0;
      const drafted = draftMapTopics(
        outline.topics ?? [],
        listed<{ title: string }>(entry.input.topics),
        () => `t-map-${++fresh}`,
      );
      if ("problem" in drafted) continue;
      topics = drafted.topics;
      const current = topics.find((topic) => topic.id === topicId);
      if (current?.status !== "todo") topicId = topics.find((topic) => topic.status === "todo")?.id;
    }
    if (entry.name === "set_plan") {
      const own = planTopic(topics, entry.input.topicId as string | undefined, topicId);
      if ("problem" in own) continue;
      const placed = placePlanSteps(
        listed<LearningPlanNode>(entry.input.nodes),
        topics,
        own.topicId,
      );
      if ("problem" in placed) continue;
      // As the server: an unlinked session takes its first step's topic.
      topicId = own.topicId ?? placed[0]?.topicId;
      steps = placed;
    }
    if (entry.name in CARD_IDS) {
      const step = steps.find((node) => node.id === entry.input.planNodeId);
      topicId = topicAhead(topics, topicId, step?.topicId) ?? topicId;
    }
  }
  return { topics, topicId };
}

/**
 * Why the server would refuse this decoded call, in LearningService's order, or undefined: the draft's
 * own checks, the worked-node gates, then a check program the learner's computer lacks; and a
 * verdict it rejects, such as one on a match the app graded. A predict counts once its card is
 * answered; a refused call is no card or plan.
 */
export function refusalFor(
  name: string,
  input: Readonly<Record<string, unknown>>,
  log: ReadonlyArray<StubLogEntry>,
  missingPrograms: Readonly<Record<string, string>> = {},
  outline: StubOutline = {},
): string | undefined {
  const made = log.filter(
    (entry): entry is StubCall => "name" in entry && entry.refused === undefined,
  );
  const answered = new Set(log.flatMap((entry) => ("answered" in entry ? [entry.answered] : [])));
  const predicted = new Set(
    made.flatMap((call) =>
      call.name === "ask_question" &&
      call.input.purpose === "predict" &&
      typeof call.input.planNodeId === "string" &&
      answered.has((call.result as { questionId?: unknown }).questionId as string)
        ? [call.input.planNodeId]
        : [],
    ),
  );
  const latestPlan = made.findLast((call) => call.name === "set_plan");
  const plan =
    latestPlan === undefined ? null : { nodes: listed<LearningPlanNode>(latestPlan.input.nodes) };
  const planNodeIds = plan === null ? null : new Set(plan.nodes.map((node) => node.id));
  const planNodeId = typeof input.planNodeId === "string" ? input.planNodeId : undefined;
  switch (name) {
    case "set_plan": {
      const nodes = listed<PlanNodeDraft>(input.nodes);
      const measured = made.findLast((call) => call.name === "finish_measuring");
      const lesson = stubLesson(log, outline);
      const own = planTopic(lesson.topics, input.topicId as string | undefined, lesson.topicId);
      const placed = "problem" in own ? own : placePlanSteps(nodes, lesson.topics, own.topicId);
      return (
        planProblem(nodes, listed<LearningPlanEdge>(input.edges)) ??
        planApproachProblem(
          nodes,
          listed<LearningStrand>(measured?.input.strands),
          plan,
          predicted,
        ) ??
        ("problem" in placed ? placed.problem : undefined)
      );
    }
    case "run_sequence":
      return sequenceDraftProblem(
        {
          title: typeof input.title === "string" ? input.title : "",
          ...(planNodeId === undefined ? {} : { planNodeId }),
          targets: listed<string>(input.targets),
          beats: listed<LearningSequenceBeat>(input.beats),
        },
        planNodeIds,
        "lesson",
      );
    case "ask_question":
      return (
        // Match the live lesson rules, including a standalone prediction after review.
        questionDraftProblem(input as unknown as QuestionDraft, planNodeIds, "lesson") ??
        (input.purpose === "check" ? predictFirstProblem(plan, predicted, planNodeId) : undefined)
      );
    case "pose_problem": {
      const command = (input as Partial<ProblemDraft>).workspace?.checkCommand;
      const program = typeof command === "string" ? checkProgram(command) : undefined;
      return (
        problemDraftProblem(input as unknown as ProblemDraft, planNodeIds, "lesson") ??
        (input.retestOf === undefined
          ? predictFirstProblem(plan, predicted, planNodeId)
          : undefined) ??
        (program === undefined ? undefined : missingPrograms[program])
      );
    }
    case "conclude_problem": {
      const posed = made.find(
        (call) =>
          call.name === "pose_problem" &&
          (call.result as { problemId?: unknown }).problemId === input.problemId,
      );
      return conclusionProblem({
        ...(input as unknown as Parameters<typeof conclusionProblem>[0]),
        appGraded: posed?.input.match !== undefined,
      });
    }
    default:
      return undefined;
  }
}
