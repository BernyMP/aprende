import {
  LEARNING_CANVAS_GRID_CELLS,
  LEARNING_CHECK_TIMEOUT_SECONDS,
  LEARNING_MAX_CRITIQUE_STEPS,
  LEARNING_MAX_FADED_STEPS,
  LEARNING_MAX_GUIDE_INVARIANTS,
  LEARNING_MAX_GUIDE_TRAPS,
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
  LearningFieldGuideTrap,
  LearningKnowledge,
  LearningMissType,
  LearningNotebookGoal,
  LearningNotebookGoalPatch,
  LearningOutlineOp,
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
  description: `Show the learner one question as a card, placed below everything you write in this turn. Commit the answer before they see it. Their answer arrives as their next message. Asking a new question replaces an unanswered one.`,
  parameters: Schema.Struct({
    purpose: LearningQuestionPurpose.annotate({
      description:
        "goal: ungraded (what they want, how they like to learn). measure: probe a prerequisite. predict: a guess before a step is taught. check: apply a step after teaching it. predict and check need a plan from set_plan.",
    }),
    format: LearningQuestionFormat.annotate({
      description: "choice: options the app grades. recall: free text you grade next turn.",
    }),
    question: Text,
    options: Schema.optional(
      Schema.Array(Text).annotate({
        description: `choice only: 2 to ${LEARNING_MAX_OPTIONS} plain claims of similar length and form. Each shows as one line of Markdown: put code in backticks, and put a multi-line snippet in the question and name it in the options. The app shuffles graded options.`,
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
          "Why the answer is right, shown after they answer. Required unless purpose is goal.",
      }),
    ),
    planNodeId: Schema.optional(
      Schema.String.annotate({
        description: "The plan node this question teaches. Required for predict and check.",
      }),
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
  description: `Show the learner one practice problem as a card, below everything you write this turn. Commit a complete model solution and graded hints first. Choose one format: plain text box, parts, match, canvas, workspace, lab (an interactive HTML simulation whose state they submit via window.aprendeLab.report), faded (worked steps followed by blanks they complete), or critique (numbered steps where they flag the flaw and explain why). Their work and hints used arrive next turn. Posing replaces an unanswered question or problem.`,
  parameters: Schema.Struct({
    mode: LearningProblemMode.annotate({
      description:
        "recall: produce a fact, definition or derivation from memory. discriminate: tell apart cases that look alike, or spot which idea applies. compose: combine several ideas to solve something new.",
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
      description:
        "What it practices: proposition ids from graph_search, or short names for ideas not in the graph.",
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
        description: "Optional plan node id this problem practices.",
      }),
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
    "Judge the learner's submitted work on a problem against your model solution. They then see your verdict, the model solution and every hint. The app counts the hints they used.",
  parameters: Schema.Struct({
    problemId: Schema.String,
    outcome: LearningProblemOutcome.annotate({
      description:
        "solved: right and complete. partial: the right idea with a gap or an error. missed: wrong, or no real attempt.",
    }),
    verdict: Text.annotate({
      description:
        "Feedback the learner reads on the card, in Markdown. Open with one sentence on the outcome. For a problem with parts, follow with a numbered list: one short line per part, in order, saying right or not and why in a clause. Otherwise short paragraphs: what held, then where the work went wrong. The model solution shows right below, so do not restate it.",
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
      description: "true to pose it again in a new form before practice ends, after a miss.",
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
    "Record where the learner's understanding ends, once measuring is done. They read it at a glance as their starting point. Write each phrase as the idea itself in ten words or fewer, never as a report on the learner: `Narrowing a union with typeof`, not `Doesn't know how to narrow` or `Not yet tested`. Then plan with set_plan, unless the result asks for an outline instead.",
  parameters: Schema.Struct({
    goal: Text.annotate({ description: "The concrete goal, in a sentence." }),
    strands: Schema.Array(
      Schema.Struct({
        name: Text.annotate({ description: "The idea or skill, in a few words." }),
        level: LearningStrandLevel.annotate({
          description:
            "solid: it holds. partial: part holds and part does not. new: they have not met it.",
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
    "Set or replace the learning plan: a dependency map from what the learner holds to the goal. An edge from A to B means A must be understood before B. Must be acyclic. Keep node ids stable when you revise it. The learner sees it live.",
  parameters: Schema.Struct({
    nodes: Schema.Array(
      Schema.Struct({
        ...LearningPlanNode.fields,
        approach: LearningPlanApproach.annotate({
          description:
            "worked: they have nothing to attempt it with yet; a worked example and an answered predict come before any check or problem. problem: they can attempt it from what they hold, even when the idea is new; open with a problem.",
        }),
      }),
    ),
    edges: Schema.Array(LearningPlanEdge),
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
    "Search the learner's knowledge graph in this notebook: propositions taught in earlier sessions, and the chains that link them. Best matches first; omit the query to list the most recent.",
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
    "Add what this session taught to the knowledge graph. Propositions are short claims that make sense on their own. When one is the same idea as an existing proposition (find it with graph_search), set sameAs to its id instead of duplicating it. Chains say which propositions together imply another; refer to propositions by their key here or an existing id.",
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
    "List the propositions due for spaced review in this notebook, least retained first. Review them with pose_problem, naming their ids in targets: each problem's outcome schedules the next review.",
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
    "Save the learner's preferences. Save only what they chose on a card or asked for in their own words. Fields you leave out stay as they are; null clears one.",
  parameters: LearnerProfilePatch.annotate({
    description:
      "goalKind: understanding, exam, skill or gist. returnCadence: how often they will come back to study. language: the language to teach in. interests: what to draw examples from. diagrams and explanationLength: comfort, not a learning style.",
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
    "Read the outline of the notebook this session is in: the learner's ordered topics for the subject, each todo, learned (a lesson checked it) or known (the learner says so, unchecked), with how many lessons each has had. Also names this lesson's topic and whether a suggestion of yours still waits for the learner.",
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
    needsName: Schema.Boolean.annotate({
      description:
        "true for a notebook the learner just created: find out what they want, then name it with name_notebook.",
    }),
    needsOutline: Schema.Boolean.annotate({
      description:
        "true when this session sets the notebook up: its outline is empty and you have not planned here. After finish_measuring, suggest the outline with propose_outline and end the session there.",
    }),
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
  .annotate(Tool.Title, "Read the notebook outline")
  .annotate(Tool.Readonly, true)
  .annotate(Tool.Destructive, false)
  .annotate(Tool.Idempotent, true)
  .annotate(Tool.OpenWorld, false);

const ProposeOutlineTool = Tool.make("propose_outline", {
  description:
    "Suggest a change to the notebook outline. The learner owns it: they see your suggestion as a card and accept or dismiss it, so nothing changes until they do. A new suggestion replaces one still waiting. Name topics by id from get_outline; `after` places a topic after another, null puts it first, and leaving it out of add puts it last. Adds with the same `after` keep their order. The result says how to go on.",
  parameters: Schema.Struct({
    ops: Schema.Array(LearningOutlineOp).annotate({
      description:
        "Applied in order. add a topic, rename one, move one, remove one, or setStatus (todo, learned, known).",
    }),
    reason: Text.annotate({ description: "One sentence the learner reads: why this change." }),
  }),
  success: Schema.Struct({ proposalId: Schema.String, message: Schema.String }),
  failure: OrchestratorMcpFailure,
  failureMode: "return",
  dependencies,
})
  .annotate(Tool.Title, "Suggest an outline change")
  .annotate(Tool.Readonly, true)
  .annotate(Tool.Destructive, false)
  .annotate(Tool.Idempotent, false)
  .annotate(Tool.OpenWorld, false);

const MarkTopicLearnedTool = Tool.make("mark_topic_learned", {
  description:
    "Mark this lesson's outline topic learned, once its checks pass and the idea feels obvious to the learner. Only this lesson's own topic; suggest changes to others with propose_outline.",
  parameters: Tool.EmptyParams,
  success: Schema.Struct({ message: Schema.String }),
  failure: OrchestratorMcpFailure,
  failureMode: "return",
  dependencies,
})
  .annotate(Tool.Title, "Mark the topic learned")
  .annotate(Tool.Readonly, true)
  .annotate(Tool.Destructive, false)
  .annotate(Tool.Idempotent, true)
  .annotate(Tool.OpenWorld, false);

const NameNotebookTool = Tool.make("name_notebook", {
  description:
    "Name the notebook this session is in, once you know what the learner wants to learn and what for. Use it when get_outline shows needsName. The learner sees the new name at once.",
  parameters: Schema.Struct({
    name: NotebookName.annotate({
      description:
        'Two or three plain words for the subject, like "Azure AZ-900" or "Linear algebra". Leave out the learner\'s reason and level.',
    }),
  }),
  success: Schema.Struct({ message: Schema.String }),
  failure: OrchestratorMcpFailure,
  failureMode: "return",
  dependencies,
})
  .annotate(Tool.Title, "Name the notebook")
  .annotate(Tool.Readonly, true)
  .annotate(Tool.Destructive, false)
  .annotate(Tool.Idempotent, true)
  .annotate(Tool.OpenWorld, false);

const SetNotebookGoalTool = Tool.make("set_notebook_goal", {
  description:
    "Save this notebook's goal and exam date. Record only what they said. Fields you leave out stay as they are; null clears one. In a notebook, a goalKind goes here, not to set_profile.",
  parameters: LearningNotebookGoalPatch.annotate({
    description:
      "goalText: what the whole notebook is for, a few of their words like “Pass the bar exam”, without this lesson's topic. examDate: YYYY-MM-DD.",
  }),
  success: Schema.Struct({ goal: LearningNotebookGoal, message: Schema.String }),
  failure: OrchestratorMcpFailure,
  failureMode: "return",
  dependencies,
})
  .annotate(Tool.Title, "Save the notebook's goal")
  .annotate(Tool.Readonly, true)
  .annotate(Tool.Destructive, false)
  .annotate(Tool.Idempotent, true)
  .annotate(Tool.OpenWorld, false);

const RunSequenceTool = Tool.make("run_sequence", {
  description: `Compile a ${LEARNING_MIN_SEQUENCE_BEATS} to ${LEARNING_MAX_SEQUENCE_BEATS} beat interactive sequence the learner runs locally at 0ms latency (no waiting between beats). Mix beat kinds: choice, order (Parsons/causal steps given in correct order), spot_flaw, faded_blank, or predict. The app tracks accuracy, retries and timing, pauses automatically if they miss twice or ask for help, and returns the full trace next turn.`,
  parameters: Schema.Struct({
    title: Text.annotate({ description: "Short sequence title, like 'Narrowing quick check'." }),
    planNodeId: Schema.optional(Schema.String.annotate({ description: "Optional plan node id." })),
    targets: Schema.Array(Text).annotate({
      description: "Proposition ids from graph_search, or short names for ideas not in the graph.",
    }),
    beats: Schema.Array(LearningSequenceBeat).annotate({
      description: `${LEARNING_MIN_SEQUENCE_BEATS} to ${LEARNING_MAX_SEQUENCE_BEATS} beats executed in order.`,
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

const PublishFieldGuideTool = Tool.make("publish_field_guide", {
  description:
    "Publish or update this lesson's permanent Living Field Guide: the compact mental model (core invariants, traps repaired, and optional pinned interactive lab) that stays on the notebook so the learner can reload the whole idea in seconds later.",
  parameters: Schema.Struct({
    title: Text.annotate({ description: "Topic or mental model title." }),
    summary: Text.annotate({ description: "One or two crisp sentences capturing the big idea." }),
    invariants: Schema.Array(Text).annotate({
      description: `1 to ${LEARNING_MAX_GUIDE_INVARIANTS} load-bearing principles from which the rest can be re-derived.`,
    }),
    traps: Schema.optional(
      Schema.Array(LearningFieldGuideTrap).annotate({
        description: `Up to ${LEARNING_MAX_GUIDE_TRAPS} misconceptions repaired in this lesson (mistake + fix).`,
      }),
    ),
    labProblemId: Schema.optional(
      Schema.String.annotate({
        description:
          "Optional problemId of an interactive lab from this lesson to pin; defaults to the latest lab if any.",
      }),
    ),
  }),
  success: Schema.Struct({ guideId: Schema.String, message: Schema.String }),
  failure: OrchestratorMcpFailure,
  failureMode: "return",
  dependencies,
})
  .annotate(Tool.Title, "Publish a field guide")
  .annotate(Tool.Readonly, true)
  .annotate(Tool.Destructive, false)
  .annotate(Tool.Idempotent, true)
  .annotate(Tool.OpenWorld, false);

export const LearnToolkit = Toolkit.make(
  AskQuestionTool,
  PoseProblemTool,
  ConcludeProblemTool,
  RunSequenceTool,
  PublishFieldGuideTool,
  FinishMeasuringTool,
  SetPlanTool,
  GraphSearchTool,
  GraphRecordTool,
  ReviewDueTool,
  SetProfileTool,
  GetOutlineTool,
  ProposeOutlineTool,
  MarkTopicLearnedTool,
  NameNotebookTool,
  SetNotebookGoalTool,
);
