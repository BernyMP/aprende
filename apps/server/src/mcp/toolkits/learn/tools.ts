import {
  LEARNING_CANVAS_GRID_CELLS,
  LEARNING_CHECK_TIMEOUT_SECONDS,
  LEARNING_MAX_CRITIQUE_STEPS,
  LEARNING_MAX_FADED_STEPS,
  LEARNING_MAX_MATCH_ITEMS,
  LEARNING_MAX_MATCH_OPTIONS,
  LEARNING_MAX_OPTIONS,
  LEARNING_MAX_ORDER_ITEMS,
  LEARNING_MAX_SPOT_FLAW_STEPS,
  LEARNING_MIN_PRACTICE_BEATS,
  LEARNING_MAX_PROBLEM_PARTS,
  LEARNING_MAX_PRACTICE_BEATS,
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
  LearningPlanEdge,
  LearningPlanNode,
  LearningProblemCanvas,
  LearningProblemCritique,
  LearningProblemLab,
  LearningProblemMode,
  LearningProblemOutcome,
  LearningQuestionFormat,
  LearningWrittenTask,
  LearningSequenceBeat,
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

const Written = Schema.optional(
  LearningWrittenTask.annotate({
    description: "Set only for a learner's explicit request to practice writing or proofs.",
  }),
);
const Preload = Schema.optional(
  Schema.Boolean.annotate({
    description: "Queue behind the open exercise for instant promotion on success.",
  }),
);

const AskQuestionTool = Tool.make("ask_question", {
  description:
    "After a miss, ask one pointed contrast. Default to a choice. Never start with a cold guess. Shown last, answered next turn.",
  parameters: Schema.Struct({
    purpose: Schema.Literal("check"),
    format: LearningQuestionFormat.annotate({
      description: "choice for taps. recall requires written.",
    }),
    written: Written,
    frame: Schema.optional(Text),
    question: Text.annotate({ description: "35 words including any frame. Leave the answer out." }),
    options: Schema.optional(
      Schema.Array(Text).annotate({
        description: `2 to ${LEARNING_MAX_OPTIONS} balanced, single-line options, up to 12 words each. Shuffled.`,
      }),
    ),
    correctOptions: Schema.optional(
      Schema.Array(Schema.Int).annotate({
        description: "Correct indexes from 0 for choice.",
      }),
    ),
    allowMultiple: Schema.optional(Schema.Boolean),
    modelAnswer: Schema.optional(Text.annotate({ description: "Required for recall." })),
    explanation: Text.annotate({
      description: "Why in 1–2 short sentences. Refer to content, never position.",
    }),
    planNodeId: Schema.optional(Schema.String),
    preload: Preload,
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
  description:
    "Pose one interactive task. Choose match, critique, faded, lab, canvas or workspace. Only explicit writing or proof practice takes text. Match, critique and faded are app-graded.",
  parameters: Schema.Struct({
    mode: LearningProblemMode.annotate({
      description:
        "compose applies a rule to a new case, discriminate sorts similar cases, recall retrieves.",
    }),
    statement: Text.annotate({ description: "One concrete task, at most 35 words." }),
    written: Written,
    parts: Schema.optional(
      Schema.Array(Text).annotate({
        description: `Only for 2 to ${LEARNING_MAX_PROBLEM_PARTS} separate explicitly requested written answers.`,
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
        description: "Classify each item with a tap. The app grades it.",
      }),
    ),
    targets: Schema.Array(Text).annotate({
      description: "At least one target. Use a short idea name if no proposition id exists yet.",
    }),
    modelSolution: Text.annotate({
      description:
        "Shown after grading. Give the result and why in 1–2 short sentences. For a drawing, name the structure.",
    }),
    hints: Schema.Array(Text).annotate({
      description: "1 to 3 hints, gentlest first. Each ≤2 short sentences, no spoilers.",
    }),
    retestOf: Schema.optional(
      Schema.String.annotate({
        description: "The id of an earlier problem this retests in a new form.",
      }),
    ),
    planNodeId: Schema.optional(
      Schema.String.annotate({
        description: "Link the step. An unaided solved interactive problem verifies it.",
      }),
    ),
    preload: Preload,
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
        description: `When the answer is a structure: a tree, a flow, a labelled diagram, points or a rough sketch on axes; never have them type one out as links, indents or brackets. Use choices for definitions or exact values, workspace for code, match for sorting. x, y (an element's top-left corner), w and h count whole cells of a ${LEARNING_CANVAS_GRID_CELLS} by ${LEARNING_CANVAS_GRID_CELLS} grid from the top left. With background axes, axes span the grid: xMin to xMax left to right, yMin to yMax bottom to top. An arrow joins the ids in from and to, the same id for a loop. fixed: they cannot move, delete or label it. Leave the answer out of the starter. The drawing is all they hand in: the card has no answer box, so any words go on the canvas as text.`,
      }),
    ),
    lab: Schema.optional(
      LearningProblemLab.annotate({
        description:
          "Slider or draggable visual with live checks. No text entry. Self-contained HTML/CSS/JS using theme CSS variables and no vh units. Call window.aprendeLab.report({ summary, values?, checks?, autoSolved? }) on every change so their live configuration submits to you, and window.aprendeLab.onReset(fn) to support Reset.",
      }),
    ),
    faded: Schema.optional(
      Schema.Array(LearningFadedStep).annotate({
        description: `2 to ${LEARNING_MAX_FADED_STEPS} steps. Mix given and blank. Each blank needs 2–6 tappable options and an exact expected option, hidden until graded.`,
      }),
    ),
    critique: Schema.optional(
      LearningProblemCritique.annotate({
        description: `Tap the flawed step(s) only. Give 2 to ${LEARNING_MAX_CRITIQUE_STEPS} steps and commit flawedSteps indexes from 0.`,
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
    "Judge submitted workspace, drawing, lab or requested writing. Never regrade match, critique or tap blanks.",
  parameters: Schema.Struct({
    problemId: Schema.String,
    outcome: LearningProblemOutcome.annotate({
      description:
        "solved: correct and complete, including any reasoning requested. partial: the right idea with a gap or an error. missed: wrong, or no real attempt.",
    }),
    verdict: Text.annotate({
      description:
        "One or two short sentences on the decisive success or first gap. The solution follows.",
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

const SetPlanTool = Tool.make("set_plan", {
  description:
    "Revise steps or plan a task outside run_sequence. A single step takes edges: []. A to B puts A first. Keep ids stable.",
  parameters: Schema.Struct({
    nodes: Schema.Array(
      Schema.Struct({
        ...Struct.omit(LearningPlanNode.fields, ["approach"]),
        topicId: Schema.optional(
          Schema.String.annotate({
            description:
              "On a map each step needs the exact topic title or the id returned by set_map. Posing work on a later topic moves there.",
          }),
        ),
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
    "Send distinct skills in teaching order. Keep each rule with the distinction it needs, prerequisites first. Changes apply immediately with undo. Omit topics to save just a title, goal or date. New topics get ids here. Then start linked practice on the current topic.",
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
  description: `Default after teaching one rule. Run ${LEARNING_MIN_PRACTICE_BEATS}–${LEARNING_MAX_PRACTICE_BEATS} local taps with instant feedback, no typing. Use ${LEARNING_MIN_SEQUENCE_BEATS}–3 for an unlinked review. Two misses offer a pause.`,
  parameters: Schema.Struct({
    title: Text.annotate({ description: "Short skill name." }),
    planNodeId: Schema.optional(
      Schema.String.annotate({
        description:
          "Step id. With no plan, a new id saves this title as the first step. Otherwise use an existing id. Omit for review.",
      }),
    ),
    preload: Preload,
    targets: Schema.Array(Text).annotate({ description: "Proposition ids or short skill names." }),
    beats: Schema.Array(LearningSequenceBeat).annotate({
      description: `Choice (2–${LEARNING_MAX_OPTIONS} balanced options) or cloze (one ___ in prompt, tap a token), correct index from 0. Order 3–${LEARNING_MAX_ORDER_ITEMS} items canonically. For spot_flaw give 2–${LEARNING_MAX_SPOT_FLAW_STEPS} steps, index from 0. Prompts ≤35 words, options ≤12. Why 1–2 sentences. No position references or spoilers for later beats.`,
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
  SetPlanTool,
  SetMapTool,
  GraphSearchTool,
  GraphRecordTool,
  ReviewDueTool,
  SetProfileTool,
  GetOutlineTool,
);
