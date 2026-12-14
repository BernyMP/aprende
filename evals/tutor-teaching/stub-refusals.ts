// The stub's log and the server refusals it replays from it. Pure, so tests can import it.
import type { LearningPlanEdge, LearningPlanNode, LearningStrand } from "@aprende/contracts";
import * as Result from "effect/Result";
import * as Schema from "effect/Schema";

import {
  checkProgram,
  conclusionProblem,
  planApproachProblem,
  planProblem,
  predictFirstProblem,
  problemAsMeant,
  problemDraftProblem,
  questionDraftProblem,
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
  const meant = problemAsMeant(decoded.success as ProblemDraft);
  return { input: meant.draft as unknown as Readonly<Record<string, unknown>>, note: meant.note };
}

const listed = <A>(value: unknown) => (Array.isArray(value) ? value : []) as ReadonlyArray<A>;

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
      return (
        planProblem(nodes, listed<LearningPlanEdge>(input.edges)) ??
        planApproachProblem(nodes, listed<LearningStrand>(measured?.input.strands), plan, predicted)
      );
    }
    case "ask_question":
      return (
        // Every case is a lesson, which refuses no tool and plans before teaching.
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
