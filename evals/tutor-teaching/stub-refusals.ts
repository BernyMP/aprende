// The stub's log and the server refusals it replays from it. Pure, so tests can import it.
import type { LearningPlanEdge, LearningPlanNode, LearningStrand } from "@aprende/contracts";

import {
  checkProgram,
  conclusionProblem,
  planApproachProblem,
  planProblem,
  predictFirstProblem,
  problemDraftProblem,
  questionDraftProblem,
  type PlanNodeDraft,
  type ProblemDraft,
  type QuestionDraft,
} from "../../apps/server/src/learning/learningLogic.ts";

/** A tool call the stub answered; a refused one showed no card and changed nothing. */
export interface StubCall {
  readonly name: string;
  readonly input: Readonly<Record<string, unknown>>;
  readonly result: unknown;
  readonly refused?: true;
}

/** Written by run.ts before a turn whose message answers this question card. */
export interface StubAnswer {
  readonly answered: string;
}

export type StubLogEntry = StubCall | StubAnswer;

export const parseStubLog = (text: string): ReadonlyArray<StubLogEntry> =>
  text
    .split("\n")
    .filter(Boolean)
    .map((line) => JSON.parse(line) as StubLogEntry);

/** Tool input as the server's JSON codec decodes it: a key set to null is absent, at any depth. */
export function asDecoded(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(asDecoded);
  if (typeof value !== "object" || value === null) return value;
  return Object.fromEntries(
    Object.entries(value).flatMap(([key, field]) =>
      field === null ? [] : [[key, asDecoded(field)]],
    ),
  );
}

const listed = <A>(value: unknown) => (Array.isArray(value) ? value : []) as ReadonlyArray<A>;

/** The server's draft checks expect a decoded draft; one the schema would reject is passed here. */
const unlessMalformed = (check: () => string | undefined) => {
  try {
    return check();
  } catch {
    return undefined;
  }
};

/**
 * Why the server would refuse this call, in LearningService's order, or undefined: the draft's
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
        unlessMalformed(() => planProblem(nodes, listed<LearningPlanEdge>(input.edges))) ??
        planApproachProblem(nodes, listed<LearningStrand>(measured?.input.strands), plan, predicted)
      );
    }
    case "ask_question":
      return (
        unlessMalformed(() =>
          questionDraftProblem(input as unknown as QuestionDraft, planNodeIds),
        ) ??
        (input.purpose === "check" ? predictFirstProblem(plan, predicted, planNodeId) : undefined)
      );
    case "pose_problem": {
      const command = (input as Partial<ProblemDraft>).workspace?.checkCommand;
      const program = typeof command === "string" ? checkProgram(command) : undefined;
      return (
        unlessMalformed(() => problemDraftProblem(input as unknown as ProblemDraft, planNodeIds)) ??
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
      return unlessMalformed(() =>
        conclusionProblem({
          ...(input as unknown as Parameters<typeof conclusionProblem>[0]),
          appGraded: posed?.input.match !== undefined,
        }),
      );
    }
    default:
      return undefined;
  }
}
