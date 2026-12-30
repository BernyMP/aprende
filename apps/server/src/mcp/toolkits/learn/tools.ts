import {
  LEARNING_CANVAS_GRID_CELLS,
  LEARNING_CHECK_TIMEOUT_SECONDS,
  LEARNING_MAX_CRITIQUE_STEPS,
  LEARNING_MAX_FADED_STEPS,
  LEARNING_MAX_MATCH_ITEMS,
  LEARNING_MAX_MATCH_OPTIONS,
  LEARNING_MAX_OPTIONS,
  LEARNING_MAX_PROBLEM_PARTS,
  LEARNING_MAX_SEQUENCE_BEATS,
  LEARNING_MAX_WORKSPACE_FILES,
  LEARNING_MIN_SEQUENCE_BEATS,
  LearnerProfile,
  LearnerProfilePatch,
  LearningDueReviews,
  LearningFadedStep,
  LearningKnowledge,
  LearningMissType,
  LearningCalendarDate,
  LearningNotebookGoal,
  LearningOutlineTopic,
  NotebookName,
  LearningPlanApproach,
  LearningPlanEdge,
  LearningPlanNode,
  LearningProblemCanvas,
  LearningProblemCritique,
  LearningProblemLab,
  LearningProblemMode,
  LearningProblemOutcome,
  LearningQuestionFormat,
  LearningQuestionPurpose,
  LearningSequenceBeat,
  LearningStrandLevel,
  OrchestratorMcpFailure,
} from "@aprende/contracts";
import * as Schema from "effect/Schema";
import * as Struct from "effect/Struct";
import { Tool, Toolkit } from "effect/ai";

import * as LearningService from "../../../learning/LearningService.ts";
import * as ThreadManagementService from "../../../orchestration-v2/ThreadManagementService.ts";
import * as McpInvocationContext from "../../McpInvocationContext.ts";

const Text = Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(8_000));

const dependencies = [
  McpInvocationContext.McpInvocationContext,
  ThreadManagementService.ThreadManagementService,
  LearningService.LearningService,
];

const AskQuestionTool = Tool.make("ask_question", {
  description: `Show one question as a card below everything you write this turn, replacing an unanswered one. Commit the answer first; nothing you write this turn may give it away. Their answer arrives next turn.`,
  parameters: Schema.Struct({
    purpose: LearningQuestionPurpose.annotate({
      description:
        "measure: the opening decision. predict: a guess about a changed condition before the reveal. check: quick practice. For a missed review, predict after a worked example without a plan. No question verifies independent application. goal: ungraded.",
    }),
    format: LearningQuestionFormat.annotate({
      description: "choice: options the app grades. recall: free text you grade next turn.",
    }),
    frame: Schema.optional(
      Text.annotate({
        description:
          "predict and check: what they need to reason it out (the picture, the terms, what it builds on), shown on the card above the question. Never its answer; the app refuses a frame that says the right option.",
      }),
    ),
    question: Text,
    options: Schema.optional(
      Schema.Array(Text).annotate({
        description: `choice only: 2 to ${LEARNING_MAX_OPTIONS} plain claims of similar length and form; the app refuses a right option far longer than the rest. Each shows as one line of Markdown: put code in backticks, and put a multi-line snippet in the question and name it in the options. The app shuffles graded options.`,
      }),
    ),
    correctOptions: Schema.optional(
      Schema.Array(Schema.Int).annotate({
        description:
          "choice only: indexes of the correct options, counting from 0. Omit for goal questions.",
      }),
    ),
    allowMultiple: Schema.optional(Schema.Boolean),
    modelAnswer: Schema.optional(
      Text.annotate({ description: "recall only: the answer you will grade against." }),
    ),
    explanation: Schema.optional(
      Text.annotate({
        description:
          "One short reason shown after they answer. Save feedback specific to their choice for your reply. Required unless purpose is goal.",
      }),
    ),
    planNodeId: Schema.optional(
      Schema.String.annotate({
        description: "In lessons, check needs a plan node. For predict, give it if a plan exists.",
      }),
    ),
    preload: Schema.optional(
      Schema.Boolean.annotate({ description: "Stage behind an open card for 0ms next-step flow." }),
    ),
  }),
  success: Schema.Struct({ questionId: Schema.String, message: Schema.String }),
  failure: OrchestratorMcpFailure,
  failureMode: "return",
  dependencies,
})
  .annotate(Tool.Title, "Ask the learner")
  .annotate(Tool.Readonly, true)
  .annotate(Tool.Destructive, false)
  .annotate(Tool.Idempotent, false)
  .annotate(Tool.OpenWorld, false);

const PoseProblemTool = Tool.make("pose_problem", {
  description: `Pose one problem last in this turn, replacing any unanswered card. Commit a model solution and hints. Choose one format (text, parts, match, canvas, workspace, lab, faded or critique). Work and hints used arrive next turn.`,
  parameters: Schema.Struct({
    mode: LearningProblemMode.annotate({
      description:
        "compose: independently apply the idea to a different realistic situation. Change the decision or constraints, not just names or numbers. recall retrieves from memory. discriminate tells similar cases apart.",
    }),
    statement: Text.annotate({
      description:
        "The task, and what to hand in. With parts: only what they share, such as the code they refer to.",
    }),
    parts: Schema.optional(
      Schema.Array(Text).annotate({
        description: `Only when the problem wants several separate typed answers: 2 to ${LEARNING_MAX_PROBLEM_PARTS} short prompts, each asking for one, like "The type of \`theme.mode\`" or "Does line 4 compile? Say why." Say in the prompt what it refers to, never by a letter in a code comment. Never the steps of one solution.`,
      }),
    ),
    match: Schema.optional(
      Schema.Struct({
        options: Schema.Array(Schema.String).annotate({
          description: `2 to ${LEARNING_MAX_MATCH_OPTIONS} short names. One may fit several items or none, so no pick follows by elimination.`,
        }),
        items: Schema.Array(
          Schema.Struct({
            prompt: Schema.String,
            answer: Schema.Int.annotate({ description: "Index of its option, from 0." }),
            target: Schema.optional(Schema.String.annotate({ description: "One of targets." })),
          }),
        ).annotate({ description: `2 to ${LEARNING_MAX_MATCH_ITEMS}.` }),
      }).annotate({
        description:
          "When the answer is which of a few named things fits each item, or which category each belongs to; not when it must be produced or explained. The app grades and concludes it.",
      }),
    ),
    targets: Schema.Array(Text).annotate({
      description: "At least one target. Use a short idea name if no proposition id exists yet.",
    }),
    modelSolution: Text.annotate({
      description:
        "A complete worked solution; with parts, a numbered list with the answer to each; with a canvas, the labels, connections or shape to expect. Shown after you conclude.",
    }),
    hints: Schema.Array(Text).annotate({
      description:
        "1 to 3 hints, gentlest first. Each points to the next move without giving the answer.",
    }),
    retestOf: Schema.optional(
      Schema.String.annotate({
        description: "The id of an earlier problem this retests in a new form.",
      }),
    ),
    planNodeId: Schema.optional(
      Schema.String.annotate({
        description:
          "Link the lesson step. Only an unaided solved compose problem (no match/faded) verifies it.",
      }),
    ),
    preload: Schema.optional(
      Schema.Boolean.annotate({ description: "Stage behind an open card for 0ms next-step flow." }),
    ),
    workspace: Schema.optional(
      Schema.Struct({
        name: Schema.optional(
          Schema.String.annotate({ description: "A short folder name, like fizzbuzz." }),
        ),
        files: Schema.Array(
          Schema.Struct({
            path: Schema.String.annotate({ description: "Relative, with /, like src/main.py." }),
            contents: Schema.String.annotate({
              description: "Starter code that leaves out the part to write. Never the solution.",
            }),
          }),
        ).annotate({
          description: `1 to ${LEARNING_MAX_WORKSPACE_FILES} files, the one to edit first.`,
        }),
        checkCommand: Schema.optional(
          Schema.String.annotate({
            description: `Run in the folder by the learner and on submit, stopped after ${LEARNING_CHECK_TIMEOUT_SECONDS} s. Test the behavior asked for, like \`python3 -m unittest\`.`,
          }),
        ),
      }),
    ),
    canvas: Schema.optional(
      LearningProblemCanvas.annotate({
        description: `When the answer is a structure: a tree, a flow, a labelled diagram, points or a rough sketch on axes; never have them type one out as links, indents or brackets. Not for a definition (text), code (workspace), a pairing or sorting (match), or a point or curve whose exact position is the answer (have them write its values). x, y (an element's top-left corner), w and h count whole cells of a ${LEARNING_CANVAS_GRID_CELLS} by ${LEARNING_CANVAS_GRID_CELLS} grid from the top left. With background axes, axes span the grid: xMin to xMax left to right, yMin to yMax bottom to top. An arrow joins the ids in from and to, the same id for a loop. fixed: they cannot move, delete or label it. Leave the answer out of the starter. The drawing is all they hand in: the card has no answer box, so any words go on the canvas as text.`,
      }),
    ),
    lab: Schema.optional(
      LearningProblemLab.annotate({
        description:
          "Interactive HTML micro-lab the learner manipulates to solve the task (sliders, draggable points, live simulation). Self-contained HTML/CSS/JS using theme CSS variables and no vh units. Call window.aprendeLab.report({ summary, values?, checks?, autoSolved? }) on every change so their live configuration submits to you, and window.aprendeLab.onReset(fn) to support Reset.",
      }),
    ),
    faded: Schema.optional(
      Schema.Array(LearningFadedStep).annotate({
        description: `Faded worked example: 2 to ${LEARNING_MAX_FADED_STEPS} ordered steps mixing kind "given" (content + optional reason) and kind "blank" (prompt + optional expected answer hidden until concluded). Start with only the last step blank, then fade earlier steps across examples.`,
      }),
    ),
    critique: Schema.optional(
      LearningProblemCritique.annotate({
        description: `Spot-the-flaw critique: 2 to ${LEARNING_MAX_CRITIQUE_STEPS} numbered steps of an argument, proof or snippet with 0-based flawedSteps committed up front (hidden until submit). The learner flags the flawed step(s) and explains why it fails.`,
      }),
    ),
  }),
  success: Schema.Struct({ problemId: Schema.String, message: Schema.String }),
  failure: OrchestratorMcpFailure,
  failureMode: "return",
  dependencies,
})
  .annotate(Tool.Title, "Pose a problem")
  .annotate(Tool.Readonly, true)
  .annotate(Tool.Destructive, false)
  .annotate(Tool.Idempotent, false)
  .annotate(Tool.OpenWorld, false);

const ConcludeProblemTool = Tool.make("conclude_problem", {
  description:
    "Judge submitted work against the model solution. Both are revealed with your verdict.",
  parameters: Schema.Struct({
    problemId: Schema.String,
    outcome: LearningProblemOutcome.annotate({
      description:
        "solved: correct and complete, including any reasoning requested. partial: the right idea with a gap or an error. missed: wrong, or no real attempt.",
    }),
    verdict: Text.annotate({
      description:
        "Cite the decisive part of their work and why it holds or the first place it breaks. With parts, add a short numbered judgment per answer in order. Use Markdown. The model solution follows automatically.",
    }),
    missType: Schema.optional(
      LearningMissType.annotate({
        description:
          "partial or missed only. slip: they know it but erred. gap: a missing piece. misconception: a wrong idea they hold.",
      }),
    ),
    failedTargets: Schema.optional(
      Schema.Array(Schema.String).annotate({
        description:
          "partial or missed multi-target problems only: proposition ids from this problem's targets the learner got wrong or could not do (omit targets they got right).",
      }),
    ),
    retest: Schema.Boolean.annotate({
      description: "true when one fresh attempt would help after a gap. Never loop on a retest.",
    }),
  }),
  success: Schema.Struct({ message: Schema.String }),
  failure: OrchestratorMcpFailure,
  failureMode: "return",
  dependencies,
})
  .annotate(Tool.Title, "Conclude a problem")
  .annotate(Tool.Readonly, true)
  .annotate(Tool.Destructive, false)
  .annotate(Tool.Idempotent, false)
  .annotate(Tool.OpenWorld, false);

const FinishMeasuringTool = Tool.make("finish_measuring", {
  description:
    "Record where the learner's understanding ends, as their starting point. Write each phrase as the idea itself in ten words or fewer, never as a report on the learner: `Narrowing a union with typeof`, not `Doesn't know how to narrow`.",
  parameters: Schema.Struct({
    goal: Text.annotate({ description: "The one action this lesson will teach, in a sentence." }),
    strands: Schema.Array(
      Schema.Struct({
        name: Text.annotate({ description: "The idea or skill, in a few words." }),
        level: LearningStrandLevel.annotate({
          description:
            "solid: demonstrated. partial: some grounding. new: no foothold, requires a worked step. Leave untested strands out.",
        }),
        solid: Schema.optional(
          Schema.String.annotate({
            description:
              "The ideas that hold, like `Adding and scaling vectors`. Leave out when new.",
          }),
        ),
        breaksAt: Schema.optional(
          Schema.String.annotate({
            description:
              "The first idea that does not hold yet, like `What a zero determinant means`. Leave out when solid.",
          }),
        ),
        misconceptions: Schema.optional(
          Schema.String.annotate({
            description:
              "A wrong idea they were sure of, like `Optional means loosely checked`. Leave out if none.",
          }),
        ),
      }),
    ).annotate({
      description: "What the goal depends on, six at most, from what holds best to what is new.",
    }),
    summary: Schema.optional(
      Schema.String.annotate({
        description:
          "One or two sentences to the learner: what they bring, and what you will build on it.",
      }),
    ),
  }),
  success: Schema.Struct({ message: Schema.String }),
  failure: OrchestratorMcpFailure,
  failureMode: "return",
  dependencies,
})
  .annotate(Tool.Title, "Finish measuring")
  .annotate(Tool.Readonly, true)
  .annotate(Tool.Destructive, false)
  .annotate(Tool.Idempotent, true)
  .annotate(Tool.OpenWorld, false);

const SetPlanTool = Tool.make("set_plan", {
  description:
    "Plan this lesson around one action the learner can demonstrate. A single step takes edges: []. On a larger plan an edge from A to B puts A first. Keep ids stable on revision.",
  parameters: Schema.Struct({
    nodes: Schema.Array(
      Schema.Struct({
        ...LearningPlanNode.fields,
        topicId: Schema.optional(
          Schema.String.annotate({
            description:
              "On a map each step needs the exact topic title or the id returned by set_map. Posing work on a later topic moves there.",
          }),
        ),
        approach: LearningPlanApproach.annotate({
          description:
            "worked: they have nothing to attempt it with yet; a worked example and an answered predict come before any check or problem. problem: they can attempt it from what they hold, even when the idea is new; open with a problem.",
        }),
      }),
    ),
    edges: Schema.Array(LearningPlanEdge),
    topicId: Schema.optional(
      Schema.String.annotate({
        description: "To change topics, give its exact title or saved id.",
      }),
    ),
  }),
  success: Schema.Struct({ version: Schema.Int, message: Schema.String }),
  failure: OrchestratorMcpFailure,
  failureMode: "return",
  dependencies,
})
  .annotate(Tool.Title, "Set the plan")
  .annotate(Tool.Readonly, true)
  .annotate(Tool.Destructive, false)
  .annotate(Tool.Idempotent, true)
  .annotate(Tool.OpenWorld, false);

const AllNotebooks = Schema.optional(
  Schema.Boolean.annotate({ description: "Every notebook, not only this one." }),
);

const GraphSearchTool = Tool.make("graph_search", {
  description:
    "Find ideas recorded in this notebook and the chains linking them. Best matches first, newest if no query.",
  parameters: Schema.Struct({
    query: Schema.optional(Schema.String),
    limit: Schema.optional(Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 200 }))),
    allNotebooks: AllNotebooks,
  }),
  success: LearningKnowledge,
  failure: OrchestratorMcpFailure,
  failureMode: "return",
  dependencies,
})
  .annotate(Tool.Title, "Search what they know")
  .annotate(Tool.Readonly, true)
  .annotate(Tool.Destructive, false)
  .annotate(Tool.Idempotent, true)
  .annotate(Tool.OpenWorld, false);

const GraphRecordTool = Tool.make("graph_record", {
  description:
    "Record the few ideas this session taught that they should use again, as short claims that stand alone. For an idea already recorded, set sameAs to its id. Chains say which propositions imply another, by key or id.",
  parameters: Schema.Struct({
    propositions: Schema.Array(
      Schema.Struct({
        key: Schema.String.check(Schema.isMinLength(1)).annotate({
          description: "Your local name for it within this call.",
        }),
        name: Text.annotate({ description: "A few words." }),
        statement: Text,
        sameAs: Schema.optional(Schema.String),
      }),
    ),
    chains: Schema.Array(
      Schema.Struct({
        premises: Schema.Array(Schema.String),
        conclusion: Schema.String,
      }),
    ),
  }),
  success: Schema.Struct({
    propositions: Schema.Array(Schema.Struct({ key: Schema.String, id: Schema.String })),
  }),
  failure: OrchestratorMcpFailure,
  failureMode: "return",
  dependencies,
})
  .annotate(Tool.Title, "Record what they learned")
  .annotate(Tool.Readonly, true)
  .annotate(Tool.Destructive, false)
  .annotate(Tool.Idempotent, false)
  .annotate(Tool.OpenWorld, false);

const ReviewDueTool = Tool.make("review_due", {
  description:
    "List ideas due for review in this notebook, least retained first. Review them with cards naming their ids in targets; outcomes schedule the next review.",
  parameters: Schema.Struct({
    limit: Schema.optional(Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 50 }))),
    allNotebooks: AllNotebooks,
  }),
  success: LearningDueReviews,
  failure: OrchestratorMcpFailure,
  failureMode: "return",
  dependencies,
})
  .annotate(Tool.Title, "List what is due for review")
  .annotate(Tool.Readonly, true)
  .annotate(Tool.Destructive, false)
  .annotate(Tool.Idempotent, true)
  .annotate(Tool.OpenWorld, false);

const SetProfileTool = Tool.make("set_profile", {
  description:
    "Save a preference the learner said outright, never one you infer. Fields left out stay, and a profile field they already set stays theirs. In a notebook, goalKind goes on that notebook's goal.",
  parameters: LearnerProfilePatch.mapFields(Struct.omit(["returnCadence"])).annotate({
    description:
      "goalKind: understanding, exam, skill or gist. language: the language to teach in. interests: what to draw examples from. diagrams and explanationLength: comfort, not a learning style.",
  }),
  success: Schema.Struct({ profile: LearnerProfile, message: Schema.String }),
  failure: OrchestratorMcpFailure,
  failureMode: "return",
  dependencies,
})
  .annotate(Tool.Title, "Save their preferences")
  .annotate(Tool.Readonly, true)
  .annotate(Tool.Destructive, false)
  .annotate(Tool.Idempotent, true)
  .annotate(Tool.OpenWorld, false);

const GetOutlineTool = Tool.make("get_outline", {
  description:
    "Re-read the map mid-session: the topics in order, each todo, learned or known (unchecked placement), with lessons so far, and this session's topic. The session's opening message already carries it.",
  parameters: Tool.EmptyParams,
  success: Schema.Struct({
    inNotebook: Schema.Boolean.annotate({
      description: "false outside a notebook: there is no outline, so skip outline work.",
    }),
    notebook: Schema.NullOr(Schema.String),
    topics: Schema.Array(Schema.Struct({ ...LearningOutlineTopic.fields, lessons: Schema.Int })),
    lessonTopicId: Schema.NullOr(Schema.String).annotate({
      description: "The topic this lesson teaches; null for a lesson on no topic.",
    }),
    pendingProposal: Schema.Boolean,
    goal: Schema.optional(LearningNotebookGoal),
    briefing: Schema.optional(Schema.String).annotate({
      description:
        "On the session's first read only: what earlier sessions recorded, not measured today.",
    }),
    message: Schema.optional(Schema.String),
  }),
  failure: OrchestratorMcpFailure,
  failureMode: "return",
  dependencies,
})
  .annotate(Tool.Title, "Read the map")
  .annotate(Tool.Readonly, true)
  .annotate(Tool.Destructive, false)
  .annotate(Tool.Idempotent, true)
  .annotate(Tool.OpenWorld, false);

const SetMapTool = Tool.make("set_map", {
  description:
    "Send the whole map in teaching order, foundations first. Changes apply immediately with undo. Omit topics to save just a title, goal or date. New topics get ids here. Use the returned id or exact title in set_plan.",
  parameters: Schema.Struct({
    title: Schema.optional(
      NotebookName.annotate({
        description: 'Two or three plain words for the subject, like "Linear algebra".',
      }),
    ),
    goal: Schema.optional(
      Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(200)).annotate({
        description: "What they want to be able to do, as one testable sentence.",
      }),
    ),
    date: Schema.optional(
      Schema.NullOr(LearningCalendarDate).annotate({
        description: "A date they named for the goal, YYYY-MM-DD; null clears it.",
      }),
    ),
    topics: Schema.optional(
      Schema.Array(
        Schema.Struct({
          id: Schema.optional(
            Schema.String.annotate({ description: "Existing topics only. Omit for new topics." }),
          ),
          title: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(200)),
          summary: Schema.optional(Schema.String.check(Schema.isMaxLength(1_000))),
          held: Schema.optional(
            Schema.Boolean.annotate({
              description:
                "Skip as known but unverified when they explicitly want to skip it. Never from a guess. Only completed work can mark a topic learned.",
            }),
          ),
        }),
      ).annotate({ description: "5 to 9 topics; fewer for a small goal." }),
    ),
    reason: Text.annotate({ description: "One sentence the learner reads: what changed and why." }),
  }),
  success: Schema.Struct({ message: Schema.String }),
  failure: OrchestratorMcpFailure,
  failureMode: "return",
  dependencies,
})
  .annotate(Tool.Title, "Set the map")
  .annotate(Tool.Readonly, true)
  .annotate(Tool.Destructive, false)
  .annotate(Tool.Idempotent, true)
  .annotate(Tool.OpenWorld, false);

const RunSequenceTool = Tool.make("run_sequence", {
  description: `Run ${LEARNING_MIN_SEQUENCE_BEATS} to ${LEARNING_MAX_SEQUENCE_BEATS} local 0ms beats (choice, order, spot_flaw, faded_blank with given+blankPrompt, predict for short answer) below your words without leaking answers. Draw visuals first with html_render. Two misses or help pause it.`,
  parameters: Schema.Struct({
    title: Text.annotate({ description: "Short sequence title, like 'Narrowing quick check'." }),
    planNodeId: Schema.optional(Schema.String.annotate({ description: "Optional plan node id." })),
    preload: Schema.optional(
      Schema.Boolean.annotate({ description: "Stage behind an open card for 0ms next-step flow." }),
    ),
    targets: Schema.Array(Text).annotate({
      description: "Proposition ids from graph_search, or short names for ideas not in the graph.",
    }),
    beats: Schema.Array(LearningSequenceBeat).annotate({
      description: `${LEARNING_MIN_SEQUENCE_BEATS} to ${LEARNING_MAX_SEQUENCE_BEATS} beats executed in order, the background first. Each beat's explanation shows before the next beat, so it never answers a later one.`,
    }),
  }),
  success: Schema.Struct({ sequenceId: Schema.String, message: Schema.String }),
  failure: OrchestratorMcpFailure,
  failureMode: "return",
  dependencies,
})
  .annotate(Tool.Title, "Run an interactive sequence")
  .annotate(Tool.Readonly, true)
  .annotate(Tool.Destructive, false)
  .annotate(Tool.Idempotent, false)
  .annotate(Tool.OpenWorld, false);

export const LearnToolkit = Toolkit.make(
  AskQuestionTool,
  PoseProblemTool,
  ConcludeProblemTool,
  RunSequenceTool,
  FinishMeasuringTool,
  SetPlanTool,
  SetMapTool,
  GraphSearchTool,
  GraphRecordTool,
  ReviewDueTool,
  SetProfileTool,
  GetOutlineTool,
);
