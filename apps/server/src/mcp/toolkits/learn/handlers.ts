import { OrchestratorMcpFailure, type LearningError } from "@aprende/contracts";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";

import * as LearningService from "../../../learning/LearningService.ts";
import { savedExamNote } from "../../../learning/notebookGoals.ts";
import * as McpInvocationContext from "../../McpInvocationContext.ts";
import * as McpToolAccess from "../../McpToolAccess.ts";
import { LearnToolkit } from "./tools.ts";

/** What the tutor reads back from each tool; exported so evals replay the same text. */
export const LEARN_TOOL_MESSAGES = {
  ask_question:
    "The learner reads everything you write in this turn, including anything you write now, and then the question below it. They cannot read your thinking. If your reply to their last answer, your teaching, or news such as a problem you could not pose is still unwritten, write it now. If it is written, add one short sentence at most, with nothing about the card, its question or how to answer. Their answer arrives as their next message.",
  pose_problem:
    "The learner reads everything you write in this turn, including anything you write now, and then the problem below it. They cannot read your thinking. If your reply or your teaching is still unwritten, write it now. If it is written, add one short sentence at most, with nothing about the card, the problem or how to solve it. Their work arrives as their next message.",
  conclude_problem:
    "The learner sees your verdict and the model solution now. After a miss, repair before the next problem.",
  run_sequence:
    "The learner runs this sequence locally at zero latency and sees every beat below your words. Wait for their trace or pause question next turn without restating the beats.",
  publish_field_guide:
    "Published. The Field Guide now lives in this lesson and on the notebook outline.",
  finish_measuring: "Recorded and shown to the learner. Plan next with set_plan.",
  finish_measuring_new:
    "Recorded and shown to the learner. Plan next with set_plan: mark worked the nodes they have nothing to attempt with yet, and problem the ones they can attempt from what they hold.",
  finish_measuring_needs_outline:
    "Recorded and shown to the learner. Their notebook outline is still empty, so do not plan here: call propose_outline now with 4 to 12 topics for the whole subject.",
  set_plan: "The learner sees this plan now.",
  set_plan_worked:
    "The learner sees this plan now. A worked node's check or problem waits until the learner answers its predict.",
  set_profile:
    "Saved. It applies from the next session; follow it from now on, and do not ask for these again.",
  propose_outline:
    "The learner sees your suggestion as a card and decides. Keep teaching without asking them about it; get_outline shows what they chose.",
  propose_outline_first:
    "The learner sees the outline as a card. When they accept it, the app opens their notebook, where each topic starts its own lesson. Say so in a sentence or two and end your turn: no plan, no further question and no teaching in this session, unless they ask to keep learning here.",
  mark_topic_learned: "The learner sees the topic marked learned in their notebook.",
  name_notebook: "The learner sees the new name now. Go on: measure where they stand.",
  get_outline_needs_name:
    "The learner just created this notebook. Before measuring, find out what is still missing: what they want to learn, then what it is for, skipping what goal already holds. One short goal question per card, about one thing: ask which exam, then when, never both at once. Then name it with name_notebook.",
  get_outline_needs_outline:
    "The outline is empty, so this session sets the notebook up. Find the goal and measure as usual. After finish_measuring, suggest an outline for the whole subject with propose_outline instead of planning.",
  set_notebook_goal: "Saved; the learner sees it on their notebook page.",
} as const;

/** What set_notebook_goal answers: an exam date comes back placed against the learner's day. */
export const notebookGoalSavedMessage = (examDate: string | null | undefined, today: string) =>
  typeof examDate === "string"
    ? `${LEARN_TOOL_MESSAGES.set_notebook_goal} ${savedExamNote(examDate, today)}`
    : LEARN_TOOL_MESSAGES.set_notebook_goal;

/** What pose_problem answers, led by what the server dropped from the draft, if anything. */
export const poseProblemMessage = (note: string | undefined) =>
  note === undefined
    ? LEARN_TOOL_MESSAGES.pose_problem
    : `${note} ${LEARN_TOOL_MESSAGES.pose_problem}`;

/** What get_outline answers, with the nudge for a session that sets its notebook up. */
export const outlineToolResult = (outline: LearningService.TutorOutline) => {
  if (outline.needsName) return { ...outline, message: LEARN_TOOL_MESSAGES.get_outline_needs_name };
  return outline.needsOutline
    ? { ...outline, message: LEARN_TOOL_MESSAGES.get_outline_needs_outline }
    : outline;
};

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
      const { questionId } = yield* learning
        .askQuestion(threadId, input)
        .pipe(Effect.mapError(toFailure));
      return {
        questionId,
        message: LEARN_TOOL_MESSAGES.ask_question,
      };
    }),
  ),
  pose_problem: McpToolAccess.actsAsCaller((input) =>
    Effect.gen(function* () {
      const threadId = yield* callerThread("pose_problem");
      const learning = yield* LearningService.LearningService;
      const { problemId, note } = yield* learning
        .poseProblem(threadId, input)
        .pipe(Effect.mapError(toFailure));
      return { problemId, message: poseProblemMessage(note) };
    }),
  ),
  conclude_problem: McpToolAccess.actsAsCaller((input) =>
    Effect.gen(function* () {
      const threadId = yield* callerThread("conclude_problem");
      const learning = yield* LearningService.LearningService;
      yield* learning.concludeProblem(threadId, input).pipe(Effect.mapError(toFailure));
      return {
        message: LEARN_TOOL_MESSAGES.conclude_problem,
      };
    }),
  ),
  run_sequence: McpToolAccess.actsAsCaller((input) =>
    Effect.gen(function* () {
      const threadId = yield* callerThread("run_sequence");
      const learning = yield* LearningService.LearningService;
      const { sequenceId } = yield* learning
        .poseSequence(threadId, input)
        .pipe(Effect.mapError(toFailure));
      return {
        sequenceId,
        message: LEARN_TOOL_MESSAGES.run_sequence,
      };
    }),
  ),
  publish_field_guide: McpToolAccess.actsAsCaller((input) =>
    Effect.gen(function* () {
      const threadId = yield* callerThread("publish_field_guide");
      const learning = yield* LearningService.LearningService;
      const { guideId } = yield* learning
        .publishFieldGuide(threadId, input)
        .pipe(Effect.mapError(toFailure));
      return {
        guideId,
        message: LEARN_TOOL_MESSAGES.publish_field_guide,
      };
    }),
  ),
  finish_measuring: McpToolAccess.actsAsCaller((input) =>
    Effect.gen(function* () {
      const threadId = yield* callerThread("finish_measuring");
      const learning = yield* LearningService.LearningService;
      yield* learning.finishMeasuring(threadId, input).pipe(Effect.mapError(toFailure));
      // Reminds the tutor at the moment it can act; the outline read at the start is turns behind.
      const outline = yield* learning.tutorOutline(threadId).pipe(Effect.option);
      if (Option.isSome(outline) && outline.value.needsOutline)
        return { message: LEARN_TOOL_MESSAGES.finish_measuring_needs_outline };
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
      const { version } = yield* learning.setPlan(threadId, input).pipe(Effect.mapError(toFailure));
      return {
        version,
        message: input.nodes.some((node) => node.approach === "worked")
          ? LEARN_TOOL_MESSAGES.set_plan_worked
          : LEARN_TOOL_MESSAGES.set_plan,
      };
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
      yield* callerThread("set_profile");
      const learning = yield* LearningService.LearningService;
      const profile = yield* learning.updateProfile(input).pipe(Effect.mapError(toFailure));
      return {
        profile,
        message: LEARN_TOOL_MESSAGES.set_profile,
      };
    }),
  ),
  get_outline: McpToolAccess.readsAsCaller(() =>
    Effect.gen(function* () {
      const threadId = yield* callerThread("get_outline");
      const learning = yield* LearningService.LearningService;
      const outline = yield* learning
        .tutorOutline(threadId, { deliverBriefing: true })
        .pipe(Effect.mapError(toFailure));
      return outlineToolResult(outline);
    }),
  ),
  propose_outline: McpToolAccess.actsAsCaller((input) =>
    Effect.gen(function* () {
      const threadId = yield* callerThread("propose_outline");
      const learning = yield* LearningService.LearningService;
      const { proposalId, firstOutline } = yield* learning
        .proposeOutline(threadId, input)
        .pipe(Effect.mapError(toFailure));
      return {
        proposalId,
        message: firstOutline
          ? LEARN_TOOL_MESSAGES.propose_outline_first
          : LEARN_TOOL_MESSAGES.propose_outline,
      };
    }),
  ),
  mark_topic_learned: McpToolAccess.actsAsCaller(() =>
    Effect.gen(function* () {
      const threadId = yield* callerThread("mark_topic_learned");
      const learning = yield* LearningService.LearningService;
      yield* learning.markTopicLearned(threadId).pipe(Effect.mapError(toFailure));
      return { message: LEARN_TOOL_MESSAGES.mark_topic_learned };
    }),
  ),
  name_notebook: McpToolAccess.actsAsCaller((input) =>
    Effect.gen(function* () {
      const threadId = yield* callerThread("name_notebook");
      const learning = yield* LearningService.LearningService;
      yield* learning.nameNotebook(threadId, input.name).pipe(Effect.mapError(toFailure));
      return { message: LEARN_TOOL_MESSAGES.name_notebook };
    }),
  ),
  set_notebook_goal: McpToolAccess.actsAsCaller((input) =>
    Effect.gen(function* () {
      const threadId = yield* callerThread("set_notebook_goal");
      const learning = yield* LearningService.LearningService;
      const { goal, today } = yield* learning
        .setNotebookGoal({ threadId }, input)
        .pipe(Effect.mapError(toFailure));
      return { goal, message: notebookGoalSavedMessage(input.examDate, today) };
    }),
  ),
} satisfies McpToolAccess.Handlers<typeof LearnToolkit.tools>;

export const layer = McpToolAccess.toLayer(LearnToolkit, handlers);
