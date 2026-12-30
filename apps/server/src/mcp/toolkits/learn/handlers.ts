import { OrchestratorMcpFailure, type LearningError } from "@aprende/contracts";
import * as Effect from "effect/Effect";

import * as LearningService from "../../../learning/LearningService.ts";
import { mapLines } from "../../../learning/sessionBriefing.ts";
import * as McpInvocationContext from "../../McpInvocationContext.ts";
import * as McpToolAccess from "../../McpToolAccess.ts";
import { LearnToolkit } from "./tools.ts";

/** What the tutor reads back from each tool; exported so evals replay the same text. */
export const LEARN_TOOL_MESSAGES = {
  ask_question:
    "The learner reads everything you write in this turn, including anything you write now, and then the question below it. They cannot read your thinking. If your reply to their last answer, your teaching, or news such as a problem you could not pose is still unwritten, write it now. If it is written, add one short sentence at most, with nothing about the card, its question or how to answer. Nothing you write this turn may give its answer away. Their answer arrives as their next message.",
  pose_problem:
    "The learner reads everything you write in this turn, including anything you write now, and then the problem below it. They cannot read your thinking. If your reply or your teaching is still unwritten, write it now. If it is written, add one short sentence at most, with nothing about the card, the problem or how to solve it. Their work arrives as their next message.",
  conclude_problem:
    "The learner sees your verdict and the solution. After independent success, close without another task. After a gap, repair the missing move. One fresh try at most.",
  run_sequence:
    "The learner reads everything you write in this turn, then runs these beats below it. Write your words for them now, after this call: what they need before the beats, in two short sentences at most, with nothing about the beats or how to answer, and no fact a beat asks for. Their trace arrives as their next message.",
  preloaded:
    "Preloaded behind the open exercise; it opens at 0ms when they answer right. Do not mention it.",
  replaced:
    "It replaced the card they had not answered, which is gone. Say nothing about the swap or any slip of yours; if what is right changed, one plain sentence about the content, like “Correction: 12, not 14.”",
  finish_measuring: "Recorded and shown to the learner. Plan next with set_plan.",
  finish_measuring_new:
    "Recorded and shown to the learner. Plan next with set_plan: mark worked the nodes they have nothing to attempt with yet, and problem the ones they can attempt from what they hold.",
  set_plan: "The learner sees the plan. Pose the linked application now, before ending this turn.",
  set_plan_worked:
    "For a visual skill like reading a chart, diagram or notation, first show the original with html_render. Draw one small, labeled, static picture. In either case call ask_question now with purpose predict on a changed condition. Then explain the original in a few short steps above the question. Leave the change for them to predict.",
  set_map:
    "The learner sees the change now, with an Undo. Do not describe the map; go on teaching.",
  set_map_shown: "The learner sees the map now, with an Undo.",
  set_map_done:
    "No topics are left to do. A known topic is still unchecked. Let the learner choose whether to continue.",
  set_map_kept: "Saved. The map is unchanged.",
  set_map_same: "That is the map already there, so nothing changed.",
  set_map_ids: "To revise the map, send it whole and give each topic you keep its id.",
  set_map_thin:
    "Unless the goal is one narrow question, a map this short hides where it leads: send it whole again with 5 to 9 topics.",
  set_profile:
    "Saved. It applies from the next session; follow it from now on, and do not ask for these again.",
  set_profile_on_notebook:
    "Their goal kind is saved on this notebook's goal, not their profile, so other subjects keep theirs.",
} as const;

/**
 * What set_map answers: the topic this session now teaches, on a first map how to go on, and the
 * map with its ids, so a revision keeps the topics it means to keep.
 */
export const setMapMessage = (result: {
  readonly first: boolean;
  readonly lessonTopic?: { readonly id: string; readonly title: string } | null;
  readonly topics?: Parameters<typeof mapLines>[0];
  readonly unchanged?: boolean;
  readonly dateNote?: string;
}) => {
  const date = result.dateNote === undefined ? "" : ` ${result.dateNote}`;
  if (result.lessonTopic === undefined) return `${LEARN_TOOL_MESSAGES.set_map_kept}${date}`;
  // The map goes before what to do next, so the instruction is the last thing the tutor reads.
  const thin =
    result.topics !== undefined && result.topics.length < 3
      ? `\n${LEARN_TOOL_MESSAGES.set_map_thin}`
      : "";
  const map =
    result.topics === undefined
      ? ""
      : `\n\n${mapLines(result.topics, result.lessonTopic?.id ?? null).join("\n")}\n${LEARN_TOOL_MESSAGES.set_map_ids}${thin}\n\n`;
  if (result.lessonTopic === null)
    return `${LEARN_TOOL_MESSAGES.set_map_shown}${date}${map || " "}${LEARN_TOOL_MESSAGES.set_map_done}`;
  const topic = `This session teaches “${result.lessonTopic.title}” [${result.lessonTopic.id}].`;
  if (result.unchanged) return `${LEARN_TOOL_MESSAGES.set_map_same}${date}${map || " "}${topic}`;
  return result.first
    ? `${LEARN_TOOL_MESSAGES.set_map_shown}${date}${map || " "}${topic} In this same turn, use their attempt to teach this topic. Call finish_measuring if needed, then set_plan and give them one thing to try. Do not describe the map.`
    : `${LEARN_TOOL_MESSAGES.set_map}${date}${map || " "}${topic}`;
};

/** What set_plan answers, naming the topic the plan teaches when the session has one. */
export const setPlanMessage = (
  nodes: ReadonlyArray<{
    readonly id?: string | undefined;
    readonly approach?: string | undefined;
  }>,
  topic: { readonly id: string; readonly title: string } | undefined,
) => {
  const worked = nodes.find((node) => node.approach === "worked");
  const action = worked ? LEARN_TOOL_MESSAGES.set_plan_worked : LEARN_TOOL_MESSAGES.set_plan;
  const node = worked ?? nodes[0];
  const message = node?.id ? `${action} Use planNodeId ${JSON.stringify(node.id)}.` : action;
  return topic === undefined ? message : `${message} It teaches “${topic.title}” [${topic.id}].`;
};

/** What set_profile answers: where each part went, and what stayed as the learner set it. */
export const setProfileMessage = (saved: {
  readonly kept: ReadonlyArray<string>;
  readonly onNotebook: boolean;
}) =>
  [
    LEARN_TOOL_MESSAGES.set_profile,
    ...(saved.onNotebook ? [LEARN_TOOL_MESSAGES.set_profile_on_notebook] : []),
    ...(saved.kept.length === 0
      ? []
      : [
          `Kept ${saved.kept.join(", ")} as they set it in Settings; follow theirs, and they can change it there.`,
        ]),
  ].join(" ");

/** A card's reply, told when the card replaced one the learner had not answered. */
export const cardMessage = (message: string, replaced: boolean, preloaded = false) =>
  preloaded
    ? LEARN_TOOL_MESSAGES.preloaded
    : replaced
      ? `${message} ${LEARN_TOOL_MESSAGES.replaced}`
      : message;

/** What pose_problem answers, led by what the server dropped from the draft, if anything. */
export const poseProblemMessage = (
  note: string | undefined,
  replaced = false,
  preloaded = false,
) =>
  preloaded
    ? note === undefined
      ? LEARN_TOOL_MESSAGES.preloaded
      : `${note} ${LEARN_TOOL_MESSAGES.preloaded}`
    : cardMessage(
        note === undefined
          ? LEARN_TOOL_MESSAGES.pose_problem
          : `${note} ${LEARN_TOOL_MESSAGES.pose_problem}`,
        replaced,
      );

const toFailure = (error: LearningError) =>
  new OrchestratorMcpFailure({ code: "invalid_request", message: error.message });

// Every learn tool passes here, so a session's mode refuses the tools it does not use.
const callerThread = Effect.fn("LearnTools.callerThread")(function* (
  tool: keyof typeof LearnToolkit.tools,
) {
  const scope = yield* McpInvocationContext.McpInvocationContext;
  const { thread } = yield* McpInvocationContext.requireThreadScope(scope, tool);
  const learning = yield* LearningService.LearningService;
  yield* learning.allowTool(thread.threadId, tool).pipe(Effect.mapError(toFailure));
  return thread.threadId;
});

// These tools change only the caller's own learning record, so read-only sandboxes may use them.
const handlers = {
  ask_question: McpToolAccess.actsAsCaller((input) =>
    Effect.gen(function* () {
      const threadId = yield* callerThread("ask_question");
      const learning = yield* LearningService.LearningService;
      const { questionId, replaced, preloaded } = yield* learning
        .askQuestion(threadId, input)
        .pipe(Effect.mapError(toFailure));
      return {
        questionId,
        message: cardMessage(LEARN_TOOL_MESSAGES.ask_question, replaced, preloaded),
      };
    }),
  ),
  pose_problem: McpToolAccess.actsAsCaller((input) =>
    Effect.gen(function* () {
      const threadId = yield* callerThread("pose_problem");
      const learning = yield* LearningService.LearningService;
      const { problemId, note, replaced, preloaded } = yield* learning
        .poseProblem(threadId, input)
        .pipe(Effect.mapError(toFailure));
      return { problemId, message: poseProblemMessage(note, replaced, preloaded) };
    }),
  ),
  conclude_problem: McpToolAccess.actsAsCaller((input) =>
    Effect.gen(function* () {
      const threadId = yield* callerThread("conclude_problem");
      const learning = yield* LearningService.LearningService;
      const { note } = yield* learning
        .concludeProblem(threadId, input)
        .pipe(Effect.mapError(toFailure));
      return {
        message:
          note === undefined
            ? LEARN_TOOL_MESSAGES.conclude_problem
            : `${LEARN_TOOL_MESSAGES.conclude_problem} ${note}`,
      };
    }),
  ),
  run_sequence: McpToolAccess.actsAsCaller((input) =>
    Effect.gen(function* () {
      const threadId = yield* callerThread("run_sequence");
      const learning = yield* LearningService.LearningService;
      const { sequenceId, replaced, preloaded } = yield* learning
        .poseSequence(threadId, input)
        .pipe(Effect.mapError(toFailure));
      return {
        sequenceId,
        message: cardMessage(LEARN_TOOL_MESSAGES.run_sequence, replaced, preloaded),
      };
    }),
  ),
  finish_measuring: McpToolAccess.actsAsCaller((input) =>
    Effect.gen(function* () {
      const threadId = yield* callerThread("finish_measuring");
      const learning = yield* LearningService.LearningService;
      yield* learning.finishMeasuring(threadId, input).pipe(Effect.mapError(toFailure));
      return {
        message: input.strands.some((strand) => strand.level === "new")
          ? LEARN_TOOL_MESSAGES.finish_measuring_new
          : LEARN_TOOL_MESSAGES.finish_measuring,
      };
    }),
  ),
  set_plan: McpToolAccess.actsAsCaller((input) =>
    Effect.gen(function* () {
      const threadId = yield* callerThread("set_plan");
      const learning = yield* LearningService.LearningService;
      const { version, topic } = yield* learning
        .setPlan(threadId, input)
        .pipe(Effect.mapError(toFailure));
      return { version, message: setPlanMessage(input.nodes, topic) };
    }),
  ),
  graph_search: McpToolAccess.readsAsCaller((input) =>
    Effect.gen(function* () {
      const learning = yield* LearningService.LearningService;
      return yield* learning
        .searchGraph(yield* callerThread("graph_search"), input)
        .pipe(Effect.mapError(toFailure));
    }),
  ),
  graph_record: McpToolAccess.actsAsCaller((input) =>
    Effect.gen(function* () {
      const threadId = yield* callerThread("graph_record");
      const learning = yield* LearningService.LearningService;
      return yield* learning.recordGraph(threadId, input).pipe(Effect.mapError(toFailure));
    }),
  ),
  review_due: McpToolAccess.readsAsCaller((input) =>
    Effect.gen(function* () {
      const learning = yield* LearningService.LearningService;
      return yield* learning
        .dueForReview(yield* callerThread("review_due"), input)
        .pipe(Effect.mapError(toFailure));
    }),
  ),
  set_profile: McpToolAccess.actsAsCaller((input) =>
    Effect.gen(function* () {
      const threadId = yield* callerThread("set_profile");
      const learning = yield* LearningService.LearningService;
      const saved = yield* learning
        .saveTutorProfile(threadId, input)
        .pipe(Effect.mapError(toFailure));
      return { profile: saved.profile, message: setProfileMessage(saved) };
    }),
  ),
  get_outline: McpToolAccess.readsAsCaller(() =>
    Effect.gen(function* () {
      const threadId = yield* callerThread("get_outline");
      const learning = yield* LearningService.LearningService;
      return yield* learning
        .tutorOutline(threadId, { deliverBriefing: true })
        .pipe(Effect.mapError(toFailure));
    }),
  ),
  set_map: McpToolAccess.actsAsCaller((input) =>
    Effect.gen(function* () {
      const threadId = yield* callerThread("set_map");
      const learning = yield* LearningService.LearningService;
      const result = yield* learning.setMap(threadId, input).pipe(Effect.mapError(toFailure));
      return { message: setMapMessage(result) };
    }),
  ),
} satisfies McpToolAccess.Handlers<typeof LearnToolkit.tools>;

export const layer = McpToolAccess.toLayer(LearnToolkit, handlers);
