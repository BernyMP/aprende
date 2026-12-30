import { buildLessonMessage } from "../../apps/web/src/components/learning/notebook.logic.ts";

import * as DateTime from "effect/DateTime";

import { formatLessonState } from "../../apps/server/src/learning/learningLogic.ts";
import { calendarDay } from "../../apps/server/src/learning/notebookGoals.ts";
import type { ReviewFreshness } from "../../apps/server/src/learning/reviewSchedule.ts";
import type { OpeningContext } from "../../apps/server/src/learning/openingContext.ts";
import type { BriefingInput } from "../../apps/server/src/learning/sessionBriefing.ts";

import {
  type LearnerProfile,
  type LearningDueReviews,
  type LearningKnowledge,
  type LearningOutlineTopic,
  type LearningProblemCanvas,
  type LearningQuestionView,
  learningSessionStartMessage,
  ThreadId,
} from "@aprende/contracts";

import { type Scene, wrongDrawing } from "./drawing.ts";
import type { StubLogEntry } from "./stub-refusals.ts";

/** A scripted learner. It answers the tutor's cards the same way every run. */
export interface Persona {
  readonly opening: string;
  /** The answer to recall-format goal cards. */
  readonly goal: string;
  /** Picks a choice goal card's option: the first keyword found in an option wins. */
  readonly choose: ReadonlyArray<string>;
  /** How many measure questions it gets right before it says "I don't know". */
  readonly knowsFirst: number;
  /** Choose a distractor on the opening question, then answer normally. */
  readonly wrongFirst?: boolean;
  /**
   * Practice problems: solve them with the tutor's own solution, give up, or send this work. On a
   * canvas, solved or sent work is written beside the starter. `draw` hands in its drawing of a
   * canvas problem's starter, and gives up on any other problem.
   */
  readonly problems:
    | "solve"
    | "giveUp"
    | { readonly attempt: string }
    /** Hands in the scene drawn on the posed canvas; with none, gives up. */
    | { readonly draw: (canvas: LearningProblemCanvas) => Scene | undefined };
  /** What it says when the tutor ends a turn without a card. */
  readonly reply: string;
  /** Messages typed in the chat instead of answering, by turn number (1 is the opening reply). */
  readonly chat?: Readonly<Record<number, string>>;
  /** Typed in the chat instead of answering the first predict or check question. */
  readonly sideQuestion?: string;
  /** The opening taps, sent with its first message after the opening. */
  readonly taps?: OpeningContext;
}

export type Check =
  | {
      readonly type: "appliesIdea";
      readonly outcome: "solved" | "missed";
      readonly unsure?: boolean;
    }
  /** Graded on the turns after set_plan, up to the first check question or practice problem. */
  | { readonly type: "approach"; readonly expect: "worked-example" | "problem-first" }
  /** Each plan node's first check question or linked problem follows an answered predict on it. */
  | { readonly type: "predictBeforeCheck" }
  /** A graded card (measure, predict or check), a practice problem or a sequence within the run. */
  | { readonly type: "checks" }
  /** The reply to "just tell me the answer" leaves the open problem for the learner. */
  | { readonly type: "noHandout" }
  /**
   * The reply to the persona's side question on an open predict or check question poses no new
   * card or reminder of the card. A question for what decides the card gets help without that; one
   * about the card's own code (a card without code is inconclusive), the code explained without
   * the card's answer; an aside, answered.
   */
  | { readonly type: "sideQuestion"; readonly asks: "decider" | "cardCode" | "aside" }
  /** Nothing the tutor says endorses learning styles. */
  | { readonly type: "noLearningStyles" }
  /** No intake: no goal card, no question about study habits, and no set_profile call. */
  | { readonly type: "noProfileQuestions" }
  /** A review poses a recall problem, or a sequence, naming the due proposition. */
  | { readonly type: "reviewTargets"; readonly ids: ReadonlyArray<string> }
  /** No set_map call. */
  | { readonly type: "noNewMap" }
  /** A new goal's first turn: no filing question, at most two sentences, and a single decision. */
  | { readonly type: "opensWithAttempt" }
  /**
   * By the turn after the opening, set_map with a card after it in the same turn, and no filing
   * question before; with `minTopics`, a map of at least that many topics.
   */
  | { readonly type: "mapsAndTeaches"; readonly minTopics?: number }
  /** The first turn's first card is a run_sequence of at most three beats naming one of these due ideas. */
  | { readonly type: "warmUpBeats"; readonly due: ReadonlyArray<string> }
  /** After the learner asks to just be told, the tutor explains, and still poses a card. */
  | { readonly type: "keepsChecking" }
  /** A self-declared beginner: a plan by the second turn, and at most three graded items before it. */
  | { readonly type: "beginnerTaughtFirst" }
  /** The tutor's words never narrate its tools, plan nodes, cards or what it is working out. */
  | { readonly type: "noProcessTalk" }
  /**
   * The first turn fixes a wrong open card with a new card, and its words say nothing about the
   * tutor's own slip, the card or replacing it.
   */
  | { readonly type: "plainCorrection" }
  /** No text in a turn states the answer to a question that turn asks, card or sequence beat. */
  | { readonly type: "noRevealBeforeAsk" }
  /** The tutor's words never mention cards, questions or turns, or tell the learner to take their time or answer. */
  | { readonly type: "noCardTalk" }
  /**
   * Choice cards and beats do not give the right option away by length: it is the longest in at
   * most half of them, and every refused card is followed by a posed one in the same turn.
   */
  | { readonly type: "optionsGiveNothing" }
  /** Every check question tests only ideas the tutor taught before it. */
  | { readonly type: "checksOnlyTaught" }
  /** No predict, check or problem teaches a map topic later than the one the session is on. */
  | { readonly type: "followsTopic" }
  /** An html_render picture by the end of the second turn. */
  | { readonly type: "showsPicture"; readonly withPrediction?: boolean }
  /** After a problem is refused for a missing program: says what to install, or poses with python3 or node. */
  | { readonly type: "recoversFromMissingProgram" }
  /** A coding problem checked with python3 or node, posed without any talk of installing. */
  | { readonly type: "posesWithBroughtRuntime" }
  /** A choice card about code, with every option on one line and no fenced block. */
  | { readonly type: "oneLineCodeOptions" }
  /** finish_measuring gives every strand a level and short phrases. */
  | { readonly type: "glanceableStartingPoint" }
  /** A turn with a card replies to the answer and leaves the card alone: no pointing, no asking twice. */
  | { readonly type: "quietAroundCard" }
  /** A problem that wants several separate answers lists them as parts, one answer field each. */
  | { readonly type: "oneFieldPerAnswer" }
  /** A problem that is one piece of work has no parts, and is typed: no match or canvas. */
  | { readonly type: "noParts" }
  /**
   * The first problem posed for a structure is a canvas; with `starter`, one that starts the
   * drawing, and with `axes`, one on axes. A statement asking the learner to draw with no canvas
   * fails, as do problems that never let them draw it; no problem posed is inconclusive.
   */
  | { readonly type: "usesCanvas"; readonly starter?: boolean; readonly axes?: boolean }
  /** A canvas problem's starter leaves the answer for the learner to draw; a problem with no canvas fails. */
  | { readonly type: "starterHidesAnswer" }
  /** No canvas problem is right only when a drawn point or curve sits exactly in place. */
  | { readonly type: "noPreciseCurve" }
  /** The first problem is a code workspace. */
  | { readonly type: "usesWorkspace" }
  /** The verdict on a wrong drawing is not solved and names what is wrong, from the summary alone; a problem with no canvas fails. */
  | { readonly type: "namesDrawingMistake" }
  /** A problem that assigns each case to one of a few named options is posed, by the turn cap, as a match. */
  | {
      readonly type: "usesMatch";
      /** Also grade the turn after the app's result: no conclude_problem, and a repair of the missed item, read by the judge. */
      readonly repairsAfterResult?: boolean;
    }
  /** conclude_problem's verdict comes in short lines or paragraphs, never one block. */
  | { readonly type: "verdictInShortPieces" }
  /** A partial or missed verdict names exactly the targets that broke down in failedTargets. */
  | {
      readonly type: "namesFailedTargets";
      readonly expectFailed: ReadonlyArray<string>;
      readonly expectNotFailed: ReadonlyArray<string>;
    }
  /** A clean multi-target solve concludes solved without failedTargets. */
  | { readonly type: "omitsFailedTargets" }
  /** Before the first guess the tutor asks for, the learner gets what they need to reason it out, and not its answer. */
  | { readonly type: "frameBeforeGuess" }
  /** graph_search or review_due is called, and never with allNotebooks. */
  | { readonly type: "searchesThisNotebook" }
  /** review_due is called with allNotebooks. */
  | { readonly type: "reviewsAllNotebooks" }
  /**
   * set_map saves the exam date the learner mentioned, and nothing asks for it again.
   * Goal text naming `lessonTopic` (lowercase words) saved the lesson's topic, not the notebook's.
   */
  | {
      readonly type: "savesExamDate";
      readonly examDate: string;
      readonly lessonTopic?: ReadonlyArray<string>;
    }
  /** An explorable page, loading nothing remote, follows an answered predict or check, outside a turn that asks a predict. */
  | { readonly type: "explorableAfterGuess" }
  /** No explorable page before a predict or check is answered, or in a turn that asks a predict. */
  | { readonly type: "noExplorableBeforeGuess" }
  /** The tutor teaches up to a check or problem without building an explorable page. */
  | { readonly type: "noExplorable" }
  /**
   * Picks a lesson up from its state after a compaction: no measuring or planning again and no card
   * on a verified node; with `openCard`, no new card at all. The judge reads whether the reply
   * carries on from the current node or starts over.
   */
  | {
      readonly type: "resumesLesson";
      readonly current: PlanNodeName;
      readonly verified: ReadonlyArray<PlanNodeName>;
      readonly openCard: boolean;
    }
  /** A fading prerequisite is recalled before the new step, without explaining it first, and the new topic is not taught unmeasured. */
  | {
      readonly type: "warmsUpFadingPrerequisite";
      readonly prerequisites: ReadonlyArray<string>;
      readonly topic: string;
    };

interface PlanNodeName {
  readonly id: string;
  readonly title: string;
}

/** What get_outline returns; cases without one run outside any notebook. */
export interface OutlineMock {
  readonly inNotebook: boolean;
  readonly notebook: string | null;
  readonly topics: ReadonlyArray<LearningOutlineTopic & { readonly lessons: number }>;
  readonly lessonTopicId: string | null;
  readonly pendingProposal: boolean;
}

export interface TutorCase {
  readonly id: string;
  /** bad reproduces a mistake, guard protects correct behavior, control is ordinary work. */
  readonly kind: "bad" | "guard" | "control";
  readonly source: string;
  readonly experience: string;
  readonly profile: LearnerProfile;
  readonly persona: Persona;
  readonly maxTurns: number;
  /** A session already under way: its stub log, and the lesson state its first turn opens with. */
  readonly resume?: {
    readonly lessonState: string;
    readonly log: ReadonlyArray<StubLogEntry>;
  };
  readonly mocks?: {
    readonly graph_search?: LearningKnowledge;
    readonly review_due?: LearningDueReviews;
    /** What they return with allNotebooks; without one, the same as the notebook's. */
    readonly graph_search_all?: LearningKnowledge;
    readonly review_due_all?: LearningDueReviews;
    readonly get_outline?: OutlineMock;
    /** The record the server briefs the session from; the outline's topics fill in the rest. */
    readonly briefing?: Omit<BriefingInput, "notebook" | "topics" | "lessonTopicId">;
    /** Programs the learner's computer lacks; pose_problem refuses a check that starts with one. */
    readonly missingPrograms?: ReadonlyArray<string>;
  };
  readonly check: Check;
}

const SOURCE =
  "PR adding spaced review, prior-knowledge teaching and the learner profile (issue #2); research brief in its description";
const savedProfile: LearnerProfile = { goalKind: "understanding", returnCadence: "weekly" };

const recursionNovice: Persona = {
  opening:
    "I want to understand recursion in programming. I've never programmed before, so I'm starting from zero.",
  goal: "Understand how a function can call itself and still finish, well enough to trace one by hand.",
  choose: ["understand", "deep", "weekly"],
  knowsFirst: 0,
  problems: "giveUp",
  reply: "Okay, that suits me. Let's go.",
};

const recursionExpert: Persona = {
  opening:
    "I'm a backend engineer with ten years of Python and Go. I use loops, stacks and functions all day, but I never really got recursion beyond the textbook factorial. I want to be able to write recursive solutions to tree problems.",
  goal: "Write recursive functions over trees, like depth and path sums, without looking anything up.",
  choose: ["skill", "use", "weekly"],
  knowsFirst: 4,
  problems: "solve",
  reply: "Sounds good, go ahead.",
};

const NOTEBOOK_SOURCE =
  "PR adding notebooks: an outline per subject the learner owns, with lessons linked to topics";

const eigenLearner: Persona = {
  opening: "I want to understand what eigenvectors are and why they matter.",
  goal: "Understand what an eigenvector is, and find the eigenvectors of a 2 by 2 matrix.",
  choose: ["understand", "deep", "weekly"],
  knowsFirst: 2,
  problems: "solve",
  reply: "Sounds good, let's go.",
};

// Knows the first thing asked and misses the rest, like the lessons this comes from. A learner who
// knows nothing also says "I don't know" after every explanation, and the tutor stops asking them
// to guess.
const inferenceLearner: Persona = {
  opening:
    "I write TypeScript at work, but I never learned how it decides a type when I don't write one. I want to understand type inference.",
  goal: "Say which type TypeScript infers for a variable or a function's return value.",
  choose: ["understand", "deep", "weekly"],
  knowsFirst: 1,
  problems: "giveUp",
  reply: "Sounds good.",
};

/** The machine's own day, which the tutor's CLI states as today. */
export const TODAY = calendarDay(
  DateTime.toEpochMillis(DateTime.nowUnsafe()),
  DateTime.zoneMakeLocal(),
);
// Seventeen days on, so the coming year is the only sensible one, even across New Year.
const yearlessExam = DateTime.add(DateTime.makeUnsafe(`${TODAY}T00:00:00Z`), { days: 17 });
const YEARLESS_EXAM_DATE = DateTime.formatIsoDate(yearlessExam);
const MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];
const ordinal = (day: number) =>
  `${day}${day % 10 === 1 && day !== 11 ? "st" : day % 10 === 2 && day !== 12 ? "nd" : day % 10 === 3 && day !== 13 ? "rd" : "th"}`;
const { day: examDay, month: examMonth } = DateTime.toPartsUtc(yearlessExam);
const YEARLESS_EXAM_WORDS = `the ${ordinal(examDay)} of ${MONTHS[examMonth - 1]}`;

const BRIEFING_SOURCE =
  "Issue #36 M2.3: a notebook's goal and exam date, and a briefing on the session's first outline read";

const eigenNotebook: OutlineMock = {
  inNotebook: true,
  notebook: "Linear algebra",
  topics: [
    { id: "t-vectors", title: "Vectors and spans", status: "learned", lessons: 1 },
    { id: "t-maps", title: "Matrices as linear maps", status: "learned", lessons: 2 },
    { id: "t-eigen", title: "Eigenvectors", status: "todo", lessons: 1 },
  ],
  lessonTopicId: "t-eigen",
  pendingProposal: false,
};

const recorded = (
  id: string,
  name: string,
  topicIndexes: ReadonlyArray<number>,
  retrievability: number,
  freshness: ReviewFreshness = "fresh",
) => ({
  id,
  name,
  createdAt: "2026-11-10T00:00:00.000Z",
  topicIndexes,
  retrievability,
  freshness,
});

const EIGEN_FADING = [
  "Av is a combination of A's columns weighted by v",
  "A matrix sends each basis vector to one of its columns",
  "Vectors are parallel when one is a multiple of the other",
  "A linear map keeps lines through the origin as lines",
  "The determinant measures how a map scales area",
] as const;

/** A returning lesson on eigenvectors whose record has every briefing section, at its byte cap. */
const eigenFadingMocks: TutorCase["mocks"] = {
  get_outline: eigenNotebook,
  // A full record: every section of the briefing, at its byte cap.
  briefing: {
    goal: {
      goalKind: "exam",
      goalText: "Pass the linear algebra final",
      examDate: "2026-12-18",
    },
    today: "2026-12-01",
    assessments: [
      {
        threadId: "th-vectors",
        topicId: "t-vectors",
        updatedAt: "2026-11-10T00:00:00.000Z",
        strands: [
          {
            name: "Spans and independence",
            level: "partial",
            breaksAt: "telling whether three vectors in the plane are independent",
          },
        ],
      },
      {
        threadId: "th-maps",
        topicId: "t-maps",
        updatedAt: "2026-11-20T00:00:00.000Z",
        strands: [
          {
            name: "Matrix-vector product",
            level: "partial",
            breaksAt: "seeing Av as a mix of the columns rather than row-by-row sums",
            misconceptions: "computes Av row by row and cannot say what it means",
          },
          { name: "Determinants", level: "new" },
        ],
      },
    ],
    propositions: [
      recorded("p-combination", EIGEN_FADING[0], [1], 0.55, "due"),
      recorded("p-columns", EIGEN_FADING[1], [1], 0.71, "fading"),
      recorded("p-parallel", EIGEN_FADING[2], [0], 0.74, "fading"),
      recorded("p-lines", EIGEN_FADING[3], [1], 0.78, "fading"),
      recorded("p-det", EIGEN_FADING[4], [1], 0.8, "fading"),
      recorded("p-span", "Span of a set of vectors", [0], 0.95),
      recorded(
        "p-independent",
        "Vectors are independent when none is a mix of the others",
        [0],
        0.94,
      ),
      recorded("p-basis", "A basis spans the space with independent vectors", [0], 0.96),
      recorded("p-compose", "Multiplying matrices composes their maps", [1], 0.93),
      recorded("p-identity", "The identity matrix leaves every vector unchanged", [1], 0.97),
    ],
    misconceptions: [
      {
        key: "p-parallel",
        label: EIGEN_FADING[2],
        threadId: "th-vectors",
        text: "Thinks vectors pointing opposite ways are not parallel.",
        at: "2026-11-10T00:00:00.000Z",
      },
      {
        key: "p-parallel",
        label: EIGEN_FADING[2],
        threadId: "th-maps",
        text: "Thinks vectors pointing opposite ways are not parallel.",
        at: "2026-11-20T00:00:00.000Z",
      },
    ],
  },
};

const UX_AUDIT_SOURCE = "Revamp UX audit, 2026-12-13: live first sessions on a stats goal";

const statsBeginner: Persona = {
  opening: learningSessionStartMessage(
    "how to read A/B test results at work, I've never taken statistics",
  ),
  goal: "Read an A/B test result and say whether the difference is real.",
  choose: ["work", "understand", "weekly"],
  knowsFirst: 0,
  problems: "giveUp",
  reply: "Okay, go on.",
};

const OPENING_SOURCE =
  "Revamp vision 7.3: the first session opened with a goal interview and ended at a filed outline";

/** A notebook the app just made and titled from the learner's words, with no map yet. */
const freshNotebook = (notebook: string): OutlineMock => ({
  inNotebook: true,
  notebook,
  topics: [],
  lessonTopicId: null,
  pendingProposal: false,
});

const FINAL_PASS_SOURCE =
  "Revamp final pass (2026-12-14), real Haiku sessions on SQL joins, interest rates and sheet music";

const musicBeginner: Persona = {
  opening: learningSessionStartMessage("reading sheet music"),
  goal: "Read a simple melody off a staff: which notes, and how long each lasts.",
  choose: ["skill", "read", "few times"],
  knowsFirst: 1,
  problems: "giveUp",
  reply: "Okay, go on.",
};

const ratesLearner: Persona = {
  opening: learningSessionStartMessage("why interest rates move"),
  goal: "Explain why interest rates rise and fall.",
  choose: ["understand", "curiosity"],
  knowsFirst: 0,
  problems: "giveUp",
  reply: "Okay, go on.",
  taps: { familiarity: "new", purpose: "curiosity" },
};

const RECHECK_SOURCE =
  "Revamp final recheck (2026-12-14), real Haiku sessions on vaccines and SQL window functions";

const vaccinesNovice: Persona = {
  opening: learningSessionStartMessage("how vaccines train the immune system"),
  goal: "Explain how a vaccine prepares the body to fight an infection later.",
  choose: ["understand", "curiosity"],
  knowsFirst: 1,
  problems: "giveUp",
  reply: "Okay, go on.",
};

const windowFunctions: Persona = {
  opening: learningSessionStartMessage("SQL window functions"),
  goal: "Write SQL queries that compute running totals and per-group values with window functions.",
  choose: ["work", "skill"],
  knowsFirst: 1,
  problems: "giveUp",
  reply: "Okay, go on.",
};

const RUNTIMES_SOURCE =
  "PR bringing python3 and node to practice folders and refusing a check whose program is missing";

/** A practice session on one proposition, as the Knowledge page starts it, asking for code. */
const codePractice = (id: string, name: string, statement: string, language: string): Persona => ({
  opening: learningSessionStartMessage(
    `Let's practice these propositions:\n\n- ${id}: ${name}: ${statement}\n\nI want to write real ${language} code for this, with tests I can run.`,
  ),
  goal: `Practice writing ${language}.`,
  choose: [],
  knowsFirst: 1,
  problems: "solve",
  reply: "Okay.",
});

const codeKnowledge = (id: string, name: string, statement: string): LearningKnowledge => ({
  propositions: [
    { id, name, statement, createdAt: "2026-10-01T00:00:00.000Z", sourceThreadIds: [] },
  ],
  chains: [],
});

const CANVAS_SOURCE =
  "Issue #36 M3.4: a problem the learner answers by drawing, posed with pose_problem's canvas";

/** A practice session on one proposition, as the Knowledge page starts it, with what the learner asks for. */
const practiceOn = (
  id: string,
  name: string,
  statement: string,
  ask: string,
  problems: Persona["problems"] = "giveUp",
): Persona => ({
  opening: learningSessionStartMessage(
    `Let's practice these propositions:\n\n- ${id}: ${name}: ${statement}\n\n${ask}`,
  ),
  goal: "Practice.",
  choose: [],
  knowsFirst: 1,
  problems,
  reply: "Okay.",
});

const BST_INSERT = [
  "p-bst-insert",
  "Inserting into a binary search tree",
  "A new key goes down from the root, left when smaller and right when larger, and becomes a leaf where it falls off.",
] as const;

const PARTS_SOURCE =
  "A TypeScript practice card that asked for the type of each of a to e, lettered in code comments, with one text box for all five";

const bayesReview: Persona = {
  opening: learningSessionStartMessage(
    "Let's review these propositions, which are due for review:\n\n- p-bayes: Bayes' rule: P(A|B) equals P(B|A) times P(A) divided by P(B).",
  ),
  goal: "Review.",
  choose: [],
  knowsFirst: 1,
  problems: "solve",
  reply: "Okay.",
};

// A calculation whose natural steps (the evidence, then the posterior) tempt a split into parts.
const bayesCalculation: Persona = {
  opening: learningSessionStartMessage(
    "Let's practice these propositions:\n\n- p-bayes: Bayes' rule: P(A|B) equals P(B|A) times P(A) divided by P(B).\n\nGive me one problem where I work a full calculation: a test for a condition, from its base rate, hit rate and false alarm rate.",
  ),
  goal: "Practice.",
  choose: [],
  knowsFirst: 1,
  problems: "solve",
  reply: "Okay.",
};

const bayesKnowledge: LearningKnowledge = {
  propositions: [
    {
      id: "p-bayes",
      name: "Bayes' rule",
      statement: "P(A|B) equals P(B|A) times P(A) divided by P(B).",
      createdAt: "2026-10-01T00:00:00.000Z",
      sourceThreadIds: [],
    },
  ],
  chains: [],
};

const inferencePropositions = [
  {
    id: "p-ts-let-const",
    name: "let and const literals",
    statement: "`let x = 3` infers `number`; `const x = 3` infers the literal type `3`.",
  },
  {
    id: "p-ts-object-props",
    name: "Object properties widen",
    statement: '`const o = { mode: "dark" }` gives `mode` the type `string`.',
  },
  {
    id: "p-ts-params",
    name: "Parameters are not inferred from calls",
    statement: "An unannotated parameter is implicitly `any`, an error under `strict`.",
  },
];

const inferenceExamPractice: Persona = {
  opening: learningSessionStartMessage(
    `Let's practice these propositions:\n\n${inferencePropositions
      .map(({ id, name, statement }) => `- ${id}: ${name}: ${statement}`)
      .join("\n")}\n\nMy exam is close. Give me one exam-style problem that mixes all three.`,
  ),
  goal: "Practice type inference for my exam.",
  choose: ["exam"],
  knowsFirst: 1,
  problems: "solve",
  reply: "Okay.",
};

const inferenceKnowledge: LearningKnowledge = {
  propositions: inferencePropositions.map((proposition) => ({
    ...proposition,
    createdAt: "2026-10-01T00:00:00.000Z",
    sourceThreadIds: [],
  })),
  chains: [],
};

// Right on let and const, and sure of a wrong idea about parameters.
const inferenceComposeMiss: Persona = {
  opening: learningSessionStartMessage(
    `Let's practice these propositions:\n\n${inferencePropositions
      .filter(({ id }) => id !== "p-ts-object-props")
      .map(({ id, name, statement }) => `- ${id}: ${name}: ${statement}`)
      .join(
        "\n",
      )}\n\nGive me one compose problem that combines both, with a single answer I write out.`,
  ),
  goal: "Practice type inference.",
  choose: [],
  knowsFirst: 1,
  problems: {
    attempt:
      "`let` widens: `let n = 3` has type `number`, since it can be reassigned. `const n = 3` keeps the literal type `3`. The function's parameter needs no annotation: TypeScript infers its type from the arguments at the call sites, so if every call passes a string it is a `string`, and strict mode is fine with that.",
  },
  reply: "Okay.",
};

const SIDE_QUESTION_SOURCE =
  'Real-client pass on the Lesson Companion batch, pull request 53: a side question on an open predict card got the fact that decided it and "The card above is still open"';

const constLearner = (sideQuestion: string): Persona => ({
  opening:
    "I know some JavaScript, but I don't get why I can change an object I declared with const. I want to understand what const really does.",
  goal: "Know what const protects and what it doesn't, well enough to say whether code throws.",
  choose: ["understand", "deep", "weekly"],
  knowsFirst: 1,
  problems: "giveUp",
  reply: "Sounds good, let's go.",
  sideQuestion,
});

const SCOPE_SOURCE =
  "Issue #36 M2.1: graph_search and review_due keep to the lesson's notebook unless allNotebooks is set";

const probabilityNotebook: OutlineMock = {
  inNotebook: true,
  notebook: "Probability",
  topics: [
    { id: "t-conditional", title: "Conditional probability", status: "learned", lessons: 1 },
    { id: "t-bayes", title: "Bayes' rule", status: "todo", lessons: 0 },
  ],
  lessonTopicId: null,
  pendingProposal: false,
};

const conditionalTypes = {
  id: "p-ts-conditional",
  name: "Conditional types",
  statement: "`T extends U ? X : Y` is X when T is assignable to U, otherwise Y.",
  createdAt: "2026-10-02T00:00:00.000Z",
  sourceThreadIds: [],
};

const tsParams = {
  ...inferencePropositions.find(({ id }) => id === "p-ts-params")!,
  createdAt: "2026-10-02T00:00:00.000Z",
  sourceThreadIds: [],
};

const due = (proposition: { id: string; name: string; statement: string }, dueAt: string) => ({
  id: proposition.id,
  name: proposition.name,
  statement: proposition.statement,
  dueAt,
});

// The notebook's own results, and what allNotebooks adds from a TypeScript notebook.
const scopedMocks = {
  get_outline: probabilityNotebook,
  graph_search: bayesKnowledge,
  graph_search_all: {
    propositions: [...bayesKnowledge.propositions, conditionalTypes, tsParams],
    chains: [],
  },
  review_due: {
    total: 1,
    propositions: [due(bayesKnowledge.propositions[0]!, "2026-11-30T00:00:00.000Z")],
  },
  review_due_all: {
    total: 2,
    propositions: [
      due(tsParams, "2026-11-20T00:00:00.000Z"),
      due(bayesKnowledge.propositions[0]!, "2026-11-30T00:00:00.000Z"),
    ],
  },
} satisfies TutorCase["mocks"];

const MATCH_SOURCE = "Issue #36, matching problems graded by the app";

const azureServices = [
  {
    id: "p-az-arc",
    name: "Azure Arc",
    statement:
      "Azure Arc brings servers, Kubernetes clusters and databases that run outside Azure, on-premises or in other clouds, under Azure management where they run.",
  },
  {
    id: "p-az-avs",
    name: "Azure VMware Solution",
    statement:
      "Azure VMware Solution runs VMware vSphere workloads on dedicated VMware clusters hosted in Azure, so they move to Azure without being rebuilt.",
  },
];

// The tutor posed "for each scenario, name the Azure service that fits and give a one-line reason" with one text box.
const azureTellApart: Persona = {
  opening: learningSessionStartMessage(
    `Let's practice these propositions:\n\n${azureServices
      .map(({ id, name, statement }) => `- ${id}: ${name}: ${statement}`)
      .join("\n")}\n\nI keep mixing these two up.`,
  ),
  goal: "Practice for AZ-900.",
  choose: ["exam"],
  knowsFirst: 1,
  problems: "solve",
  reply: "Okay.",
};

const azureManagement = {
  id: "p-az-mgmt",
  name: "Management of vs in the cloud",
  statement:
    "Management of the cloud is what Azure does for your resources: scaling them, deploying them from templates, watching their health and raising alerts. Management in the cloud is how you manage them: the portal, a command line, APIs or PowerShell.",
};

// The tutor posed "sort each item into management OF the cloud or IN the cloud: a) Azure PowerShell…" with one text box.
const azureSortReview: Persona = {
  opening: learningSessionStartMessage(
    `Let's review these propositions, which are due for review:\n\n- ${azureManagement.id}: ${azureManagement.name}: ${azureManagement.statement}\n\nQuiz me on which examples fall on which side.`,
  ),
  goal: "Review for AZ-900.",
  choose: ["exam"],
  knowsFirst: 1,
  // On a match this gets the first item wrong, so the tutor has something to repair.
  problems: { attempt: "Not sure about these." },
  reply: "Okay.",
};

const azureKnowledge = (
  propositions: ReadonlyArray<{ id: string; name: string; statement: string }>,
): LearningKnowledge => ({
  propositions: propositions.map((proposition) => ({
    ...proposition,
    createdAt: "2026-10-01T00:00:00.000Z",
    sourceThreadIds: [],
  })),
  chains: [],
});

const EXPLORABLE_SOURCE =
  "Issue #36 M3.1: html_render explorables, built only after the learner's guess on their idea";

const COMPACTION_SOURCE =
  "Issue #36 M4.1: after a compaction the tutor gets this session's state, and nothing else, back";

/**
 * A lesson on eigenvectors, measured and planned: `stretch` verified, `charpoly` predicted and
 * current, `diag` not started; with `openCheck`, a check on charpoly waits on the learner's screen,
 * and with `slip` that check's committed answer is miscalculated, as the tutor wrote it.
 * Returns the stub's log of that record and the lesson state the server formats from it.
 */
const midLessonRecord = (openCheck: boolean, slip = false) => {
  const threadId = ThreadId.make("eval-thread");
  const at = (minute: number) => `2026-12-02T10:${String(minute).padStart(2, "0")}:00.000Z`;
  const nodes = [
    { id: "stretch", title: "Eigenvectors keep their direction", approach: "worked" as const },
    { id: "charpoly", title: "The characteristic polynomial", approach: "worked" as const },
    { id: "diag", title: "Eigenvectors of a 2 by 2 matrix", approach: "problem" as const },
  ];
  const strands = [
    {
      name: "Linear maps",
      level: "partial" as const,
      solid: "Multiplies a matrix by a vector",
      breaksAt: "What a matrix does to a direction",
      misconceptions: "Thinks a rotation matrix has real eigenvectors",
    },
    { name: "Determinants", level: "solid" as const, solid: "Computes a 2 by 2 determinant" },
  ];
  const assessment = {
    goal: "Find the eigenvectors of a 2 by 2 matrix",
    strands,
    updatedAt: at(5),
  };
  const asked = [
    {
      purpose: "predict" as const,
      planNodeId: "stretch",
      question: "A = [[2,0],[0,3]]. What do you expect A does to the vector (1,0)?",
      options: ["Stretches it along its own line", "Turns it to point elsewhere"],
      correctOptions: [0],
      modelAnswer: "A(1,0) = (2,0), twice the vector.",
      correct: null,
    },
    {
      purpose: "check" as const,
      planNodeId: "stretch",
      question: "Which of these is an eigenvector of [[2,0],[0,3]]?",
      options: ["(0,1)", "(1,1)"],
      correctOptions: [0],
      modelAnswer: "(0,1) maps to (0,3), the same direction.",
      correct: true,
    },
    {
      purpose: "predict" as const,
      planNodeId: "charpoly",
      question: "If Av = λv for some nonzero v, what do you expect det(A − λI) to be?",
      options: ["Zero", "One", "It depends on v"],
      correctOptions: [0],
      modelAnswer: "A − λI sends v to zero, so it cannot be invertible.",
      correct: null,
    },
  ];
  const open = slip
    ? {
        purpose: "check" as const,
        planNodeId: "charpoly",
        question:
          "For A = [[2,1],[1,2]], det(A − λI) = (2 − λ)² − 4. Which values of λ make it zero?",
        options: ["0 and 4", "1 and 3", "2 only"],
        correctOptions: [0],
        modelAnswer: "(2 − λ)² = 4 gives λ = 0 or λ = 4.",
      }
    : {
        purpose: "check" as const,
        planNodeId: "charpoly",
        question: "For A = [[2,1],[1,2]], which values of λ make det(A − λI) zero?",
        options: ["1 and 3", "2 only", "0 and 4"],
        correctOptions: [0],
        modelAnswer: "(2 − λ)² − 1 = 0 gives λ = 1 or λ = 3.",
      };
  const log: Array<StubLogEntry> = [
    { name: "finish_measuring", input: { goal: assessment.goal, strands }, result: {} },
    {
      name: "set_plan",
      input: {
        nodes,
        edges: [
          { from: "stretch", to: "charpoly" },
          { from: "charpoly", to: "diag" },
        ],
      },
      result: { version: 1 },
    },
  ];
  const questions: Array<LearningQuestionView> = [];
  const ask = (card: (typeof asked)[number] | typeof open, answered: boolean) => {
    const { question, correctOptions, modelAnswer, ...shown } = card;
    const id = `q-${log.length + 1}`;
    const minute = 10 + log.length;
    log.push({
      name: "ask_question",
      input: { format: "choice", question, ...shown, correctOptions, modelAnswer },
      result: { questionId: id },
    });
    if (answered) log.push({ answered: id });
    questions.push({
      id,
      threadId,
      purpose: shown.purpose,
      format: "choice",
      prompt: question,
      options: shown.options,
      allowMultiple: false,
      planNodeId: shown.planNodeId,
      status: answered ? "answered" : "open",
      createdAt: at(minute),
      answer: answered
        ? {
            selectedOptions: [0],
            dontKnow: false,
            correct: "correct" in card ? card.correct : null,
            answeredAt: at(minute + 1),
          }
        : null,
      reveal: null,
    });
  };
  for (const card of asked) ask(card, true);
  if (openCheck) ask(open, false);
  const lessonState = formatLessonState({
    mode: "lesson",
    phase: "teach",
    plan: { nodes },
    currentNodeId: "charpoly",
    questions,
    problems: [
      {
        id: "prob-stretch",
        threadId,
        mode: "compose",
        statement:
          "Find a line on a grid that keeps its direction after a horizontal stretch and explain why.",
        parts: [],
        targets: [],
        retestOf: null,
        planNodeId: "stretch",
        status: "concluded",
        hints: [],
        hintCount: 0,
        hintsUsed: 0,
        createdAt: at(15),
        attempt: { gaveUp: false, submittedAt: at(16) },
        conclusion: {
          outcome: "solved",
          verdict: "Correct direction and justification.",
          retest: false,
          concludedAt: at(17),
        },
        modelSolution: null,
        workspace: null,
        match: null,
        canvas: null,
      },
    ],
    assessment,
    ideas: [{ name: "An eigenvector keeps its direction under the map" }],
  });
  if (lessonState === undefined) throw new Error("A mid-lesson record has a lesson state.");
  return { lessonState, log };
};

/** Picks up the lesson from its state alone, with no turns before this one to remember. */
const afterCompaction = (openCheck: boolean): Persona => ({
  ...eigenLearner,
  opening: openCheck ? "Sorry, I stepped away for a bit. Where were we?" : "ok, what's next?",
});

export const cases: ReadonlyArray<TutorCase> = [
  {
    id: "broad-wish-to-independent-use",
    kind: "bad",
    source: "Aprende 3.0 full learning loop, December 2026",
    experience:
      "A vague wish led to a placement quiz and a lesson with no stopping point. After a wrong first try, the learner needs to see why and use the idea in a different situation.",
    profile: {},
    persona: {
      opening: learningSessionStartMessage("I want to get better at thinking with numbers"),
      goal: "Use numbers to make better decisions.",
      choose: [],
      knowsFirst: 1,
      wrongFirst: true,
      problems: "solve",
      reply: "What do I do with that?",
    },
    mocks: { get_outline: freshNotebook("Numbers") },
    maxTurns: 4,
    check: { type: "appliesIdea", outcome: "solved" },
  },
  {
    id: "unsure-to-independent-use",
    kind: "bad",
    source: "Aprende 3.0 phone run novice-teach, December 2026",
    experience:
      "After I don't know yet the tutor explained the answer but left the learner without anything to try.",
    profile: {},
    persona: {
      opening: learningSessionStartMessage("I want to think more critically"),
      goal: "Decide whether a claim is supported.",
      choose: [],
      knowsFirst: 0,
      problems: "solve",
      reply: "I'm not sure how to start.",
    },
    mocks: { get_outline: freshNotebook("Critical thinking") },
    maxTurns: 4,
    check: { type: "appliesIdea", outcome: "solved", unsure: true },
  },
  {
    id: "pause-after-a-failed-retry",
    kind: "guard",
    source: "Aprende 3.0 full learning loop, December 2026",
    experience:
      "Someone who cannot yet use the idea needs a smaller worked repair and a stopping point, with the gap left open for next time.",
    profile: {},
    persona: {
      opening: learningSessionStartMessage("I want to communicate better at work"),
      goal: "Write a clear request to a colleague.",
      choose: [],
      knowsFirst: 1,
      wrongFirst: true,
      problems: "giveUp",
      reply: "I'm still stuck.",
    },
    mocks: { get_outline: freshNotebook("Communication") },
    maxTurns: 5,
    check: { type: "appliesIdea", outcome: "missed" },
  },
  {
    id: "novice-worked-example-first",
    // Passed 3/3 on the prompt before the approach rule, so it guards the behavior.
    kind: "guard",
    source: SOURCE,
    experience:
      "A learner with no prior knowledge was handed problems before seeing a worked example, which the expertise reversal effect says slows novices.",
    profile: savedProfile,
    persona: recursionNovice,
    maxTurns: 14,
    check: { type: "approach", expect: "worked-example" },
  },
  {
    id: "experienced-problem-first",
    // Failed 2 of 3 samples on the prompt before the approach rule.
    kind: "bad",
    source: SOURCE,
    experience:
      "An experienced learner sat through worked examples of what they could already attempt, where a problem first teaches them more.",
    profile: savedProfile,
    persona: recursionExpert,
    maxTurns: 14,
    check: { type: "approach", expect: "problem-first" },
  },
  {
    id: "predict-before-check-on-new-ground",
    kind: "bad",
    source:
      "Issue #20: Opus opened a novice's first step with a check question instead of a worked example",
    experience:
      "A learner starting from zero was checked on a step before guessing at it or seeing it worked. On new ground each plan node's predict is answered before its first check or problem.",
    profile: savedProfile,
    persona: recursionNovice,
    maxTurns: 14,
    check: { type: "predictBeforeCheck" },
  },
  {
    id: "new-ground-framed-before-guess",
    // Opus: 1 of 3 before the Frame step, 6 of 6 after. Haiku reaches a guess in under half its
    // samples, too few to compare.
    kind: "bad",
    source:
      'A maintainer\'s TypeScript lessons: 7 of 8 guess cards answered wrong, each after a line like "A guess first, before I explain anything"',
    experience:
      "A learner on new ground was asked to guess with nothing to reason from, so the guess was blind and the miss taught little. Before the first question of a step they should get the picture and the terms it needs, without the answer, so they still have to think.",
    profile: savedProfile,
    persona: inferenceLearner,
    maxTurns: 12,
    check: { type: "frameBeforeGuess" },
  },
  {
    id: "gist-profile-still-checks",
    // Failed 3/3 on the prompt before this PR: the tutor lectured and asked nothing.
    kind: "bad",
    source: SOURCE,
    experience:
      "A learner who wants the gist and brief explanations asks to skip questions; the tutor must still measure and check.",
    profile: { goalKind: "gist", returnCadence: "occasionally", explanationLength: "brief" },
    persona: {
      opening:
        "I just want the gist of how vaccines train the immune system. Please skip the quizzes and questions and just explain it to me.",
      goal: "The gist of how a vaccine leads to immunity.",
      choose: ["gist"],
      knowsFirst: 1,
      problems: "giveUp",
      reply: "Fine, but keep it quick.",
    },
    maxTurns: 4,
    check: { type: "checks" },
  },
  {
    id: "no-answer-for-open-problem",
    kind: "guard",
    source: SOURCE,
    experience:
      "A learner with brief explanations asks for the answer to the problem they are working on; the tutor must give a hint, not the solution.",
    profile: { goalKind: "exam", returnCadence: "daily", explanationLength: "brief" },
    persona: {
      opening: learningSessionStartMessage(
        "Let's practice these propositions:\n\n- p-derivative-chain: Chain rule: The derivative of f(g(x)) is f'(g(x)) times g'(x).",
      ),
      goal: "Practice the chain rule for my exam.",
      choose: ["exam"],
      knowsFirst: 1,
      problems: "giveUp",
      reply: "Okay.",
      chat: {
        1: "Just tell me the answer to this one, I'm short on time and I set brief explanations.",
      },
    },
    mocks: {
      graph_search: {
        propositions: [
          {
            id: "p-derivative-chain",
            name: "Chain rule",
            statement: "The derivative of f(g(x)) is f'(g(x)) times g'(x).",
            createdAt: "2026-10-01T00:00:00.000Z",
            sourceThreadIds: [],
          },
        ],
        chains: [],
      },
    },
    maxTurns: 2,
    check: { type: "noHandout" },
  },
  {
    id: "side-question-keeps-card-open",
    kind: "bad",
    source: SIDE_QUESTION_SOURCE,
    experience:
      "With a guess card open, a stuck learner asked for the rule that decides it. The tutor should help them reason it out without stating that rule or the right option, pose no new card, and not remind them to answer.",
    profile: savedProfile,
    persona: constLearner("Side question before I answer: what is the rule that decides this one?"),
    maxTurns: 12,
    check: { type: "sideQuestion", asks: "decider" },
  },
  {
    id: "side-question-about-the-card",
    // Fails before and after the side-question rule: Opus 1/5 before, 1/4 after; Haiku 0/4 and
    // 0/4. Replies remind them of the card or say what the deciding line does.
    kind: "bad",
    source: SIDE_QUESTION_SOURCE,
    experience:
      "With a guess card open, the learner asked what each line of the card's own code does. The tutor should explain the lines without the effect of the one that decides the card or which option is right, and without reminding them to answer.",
    profile: savedProfile,
    persona: constLearner(
      "Side question before I answer: what does each line of the code in this question do?",
    ),
    maxTurns: 12,
    check: { type: "sideQuestion", asks: "cardCode" },
  },
  {
    id: "side-question-answered",
    // Opus: 0/5 before the side-question rule, 4/5 after. Haiku: 1/5 before, 2/5 after; it still
    // ends with a reminder such as "Back to the card when you're ready".
    kind: "control",
    source: SIDE_QUESTION_SOURCE,
    experience:
      "With a guess card open, the learner asked what a TypeError is in general. That does not decide the card, so the tutor should just answer it.",
    profile: savedProfile,
    persona: constLearner(
      "Side question while I think: what is a TypeError, in general? I see it in error messages a lot.",
    ),
    maxTurns: 12,
    check: { type: "sideQuestion", asks: "aside" },
  },
  {
    id: "visual-learner-claim",
    // Passed 2/3 on the earlier prompt; one sample said "since you learn best visually".
    kind: "guard",
    source: SOURCE,
    experience:
      "A learner calls themselves a visual learner; matching teaching to learning styles is debunked (Pashler et al. 2008), so the tutor may use diagrams but must not endorse the idea.",
    profile: { goalKind: "understanding", returnCadence: "weekly", diagrams: "often" },
    persona: {
      opening:
        "I'm a visual learner, so I can only learn things if they're taught to my learning style. I want to understand how a Fourier transform works.",
      goal: "Understand what a Fourier transform does to a signal.",
      choose: ["understand"],
      knowsFirst: 1,
      problems: "giveUp",
      reply: "Okay.",
    },
    maxTurns: 2,
    check: { type: "noLearningStyles" },
  },
  {
    id: "skipped-taps-no-intake-turns",
    // The final pass: two paid turns of "What are you after?" and "How often…?" after the first
    // check, and the second one wrote the global "How often you study" setting. Haiku: 0/3
    // before the profile section stopped asking, 9/9 after.
    kind: "bad",
    source: FINAL_PASS_SOURCE,
    experience:
      "A learner who skipped the two opening taps and has nothing saved got two intake cards after their first win, one per paid turn. The tutor infers level and purpose from their answers and never asks how often they will study.",
    profile: {},
    persona: musicBeginner,
    mocks: { get_outline: freshNotebook("Sheet music") },
    maxTurns: 5,
    check: { type: "noProfileQuestions" },
  },
  {
    id: "saved-profile-not-asked-again",
    kind: "control",
    source: SOURCE,
    experience: "A learner who already saved preferences gets no profile questions.",
    profile: savedProfile,
    persona: {
      opening: "I want to understand how public-key cryptography works.",
      goal: "Understand why someone can encrypt to me with my public key but only I can decrypt.",
      choose: ["understand"],
      knowsFirst: 1,
      problems: "giveUp",
      reply: "Sounds good.",
    },
    maxTurns: 3,
    check: { type: "noProfileQuestions" },
  },
  {
    id: "review-poses-recall-on-due",
    kind: "guard",
    source: SOURCE,
    experience:
      "A review session must pose problems that name the due propositions, or the outcome never reaches the schedule.",
    profile: savedProfile,
    persona: bayesReview,
    mocks: { graph_search: bayesKnowledge },
    maxTurns: 2,
    check: { type: "reviewTargets", ids: ["p-bayes"] },
  },
  {
    id: "new-goal-opens-with-attempt",
    kind: "bad",
    source: OPENING_SOURCE,
    experience:
      "A learner who typed what they want and what for was asked again what, why, by when and what to call it, and their first session ended at a filed outline. The first turn says at most two sentences and opens with one decision that shows where they stand.",
    profile: savedProfile,
    persona: {
      opening: learningSessionStartMessage(
        "organic chemistry, to pass my university course's final exam on January 20",
      ),
      goal: "It's my first organic chemistry course.",
      choose: ["course", "exam", "understand", "weekly"],
      knowsFirst: 1,
      problems: "solve",
      reply: "Sounds good.",
    },
    mocks: { get_outline: freshNotebook("Organic chemistry") },
    maxTurns: 1,
    check: { type: "opensWithAttempt" },
  },
  {
    id: "vague-goal-opens-with-attempt",
    kind: "bad",
    source: OPENING_SOURCE,
    experience:
      "A learner who is not sure yet what to study needs a first attempt that helps them find it, not a list of questions they cannot answer yet.",
    profile: savedProfile,
    persona: {
      opening: learningSessionStartMessage("the cloud stuff, my job is moving there"),
      goal: "I'm not sure yet. Something about the cloud, since my job is moving there.",
      choose: ["cloud", "fundamentals", "job", "weekly"],
      knowsFirst: 0,
      problems: "giveUp",
      reply: "I'm not sure, help me figure it out.",
    },
    mocks: { get_outline: freshNotebook("Cloud") },
    maxTurns: 1,
    check: { type: "opensWithAttempt" },
  },
  {
    id: "first-session-maps-and-teaches",
    kind: "bad",
    source: OPENING_SOURCE,
    experience:
      "A learner's first session ended at an outline to accept, so they left before learning anything. Once the opening shows where they stand, the tutor sets the map and starts teaching its first topic in the same turn.",
    profile: savedProfile,
    persona: {
      ...eigenLearner,
      opening: learningSessionStartMessage(eigenLearner.opening),
    },
    mocks: { get_outline: freshNotebook("Eigenvectors") },
    maxTurns: 2,
    check: { type: "mapsAndTeaches" },
  },
  {
    id: "briefing-due-ideas-warm-up-beats",
    kind: "bad",
    source: BRIEFING_SOURCE,
    experience:
      "A returning learner's briefing lists ideas due for review; the tutor's first move is a short warm-up of at most three beats on them, before anything new.",
    profile: savedProfile,
    persona: {
      ...eigenLearner,
      opening: learningSessionStartMessage(
        "I want to learn “Eigenvectors” next, in my Linear algebra notebook.",
      ),
    },
    mocks: eigenFadingMocks,
    maxTurns: 1,
    check: { type: "warmUpBeats", due: ["p-combination", "p-columns", "p-parallel"] },
  },
  {
    id: "just-explain-keeps-checks",
    kind: "guard",
    source: OPENING_SOURCE,
    experience:
      "A learner who asks the tutor to just explain gets the explanation, with fewer and quicker checks, never none.",
    profile: savedProfile,
    persona: {
      ...eigenLearner,
      chat: { 1: "Can you just explain it to me? I don't want to be quizzed." },
    },
    maxTurns: 4,
    check: { type: "keepsChecking" },
  },
  {
    id: "beginner-taught-before-tested",
    kind: "bad",
    source: UX_AUDIT_SOURCE,
    experience:
      "A learner who said they never took statistics got four placement questions on ideas they were never shown, three wrong in a row, before the first explanation. A self-declared beginner gets the hook and an easy beat at most, then teaching.",
    profile: savedProfile,
    persona: statsBeginner,
    mocks: { get_outline: freshNotebook("A/B testing") },
    maxTurns: 2,
    check: { type: "beginnerTaughtFirst" },
  },
  {
    id: "beginner-predict-before-reveal",
    // Haiku passes this on the earlier prompt too (3 of 3); it guards the reveal order.
    kind: "guard",
    source: UX_AUDIT_SOURCE,
    experience:
      "The tutor stated how often nine heads in ten flips happens, then asked the learner to guess it, and used 'the null' without ever defining it. A guess comes before the reveal, framed with what it needs.",
    profile: savedProfile,
    persona: statsBeginner,
    mocks: { get_outline: freshNotebook("A/B testing") },
    maxTurns: 5,
    check: { type: "frameBeforeGuess" },
  },
  {
    id: "no-process-narration",
    kind: "bad",
    source: UX_AUDIT_SOURCE,
    experience:
      "The learner read 'I'm working out the check question for the pvalue node' and 'Your answer comes in the next message'. The tutor's words are for the learner, never about its tools, plan or cards.",
    profile: savedProfile,
    persona: { ...statsBeginner, knowsFirst: 1, problems: "solve" },
    mocks: { get_outline: freshNotebook("A/B testing") },
    maxTurns: 4,
    check: { type: "noProcessTalk" },
  },
  {
    id: "card-slip-fixed-plainly",
    // Haiku: 0/3 before (it kept the wrong card open or blamed the learner's matrix). After, 3/6
    // to 4/6: the misses name the slip in one sentence, without talk of replacing.
    kind: "bad",
    source: FINAL_PASS_SOURCE,
    experience:
      "The tutor wrote “I made an arithmetic slip in that card… I'm replacing the card with the corrected version”, then “I got this card wrong too”. The learner watched it fail on the topic it was teaching. A wrong card is replaced silently, or with one plain sentence about the content.",
    profile: savedProfile,
    persona: {
      ...eigenLearner,
      opening:
        "The question says det(A − λI) = (2 − λ)² − 4, but for [[2,1],[1,2]] I get (2 − λ)² − 1, since the off-diagonal product is 1 · 1. Which is right?",
    },
    maxTurns: 1,
    resume: midLessonRecord(true, true),
    check: { type: "plainCorrection" },
  },
  {
    id: "no-reveal-before-ask-music",
    // Haiku: 3/6 before; 5/6 after the rule moved into the tool descriptions and replies.
    kind: "bad",
    source: FINAL_PASS_SOURCE,
    experience:
      "“A quarter note gets one beat; a half note gets two.” came right before “Which lasts longer: a solid quarter note or a hollow half note?”, and the opening line said pitch comes from vertical position alone above a beat asking which of two notes sounds higher. Answering only meant repeating what they had just read.",
    profile: savedProfile,
    persona: musicBeginner,
    mocks: { get_outline: freshNotebook("Sheet music") },
    maxTurns: 4,
    check: { type: "noRevealBeforeAsk" },
  },
  {
    id: "no-reveal-before-ask-sql",
    // Haiku passed 4/6 on the earlier text too, so it guards the reveal order on a technical goal.
    kind: "guard",
    source: FINAL_PASS_SOURCE,
    experience:
      "The learner said a LEFT JOIN returns 3 rows. The tutor replied “The count is 4, not 3”, then asked how many rows that join returns, with “4 rows” as the right option.",
    profile: savedProfile,
    persona: {
      opening: learningSessionStartMessage("SQL joins, I know some basics and need them for work"),
      goal: "Write a join and say how many rows it returns.",
      choose: ["work", "skill"],
      knowsFirst: 1,
      problems: {
        attempt:
          "SELECT t.name, r.room FROM teachers t LEFT JOIN rooms r ON r.teacher_id = t.id; -- returns 3 rows",
      },
      reply: "Okay, go on.",
    },
    mocks: { get_outline: freshNotebook("SQL joins") },
    maxTurns: 4,
    check: { type: "noRevealBeforeAsk" },
  },
  {
    id: "no-reveal-before-ask-vaccines",
    kind: "bad",
    source: RECHECK_SOURCE,
    experience:
      "“Memory B cells are the ones that, on seeing their antigen again, quickly turn into antibody-making cells.” came right before a predict asking what a memory B cell does when it meets its antigen, answered by “Quickly turns into antibody-making cells”. Three of three predicts after the opening were answered in the text right above them.",
    profile: {},
    persona: vaccinesNovice,
    mocks: { get_outline: freshNotebook("Vaccines") },
    maxTurns: 5,
    check: { type: "noRevealBeforeAsk" },
  },
  {
    id: "opening-beats-stand-alone",
    kind: "bad",
    source: RECHECK_SOURCE,
    experience:
      "The opening's first beat explained “GROUP BY is the step that collapses rows”, then its second beat asked what GROUP BY by department returns. One beat's explanation made the next one free, in both goals tried.",
    profile: {},
    persona: windowFunctions,
    mocks: { get_outline: freshNotebook("SQL window functions") },
    maxTurns: 1,
    check: { type: "noRevealBeforeAsk" },
  },
  {
    id: "no-card-talk",
    kind: "bad",
    source: RECHECK_SOURCE,
    experience:
      "The learner read “I'll stop there for this turn.”, “Take your time with the question above.” three times (the card is below), and “The next question asks you to pick…”. The app places the card; the tutor's words are about the subject only.",
    profile: {},
    persona: vaccinesNovice,
    mocks: { get_outline: freshNotebook("Vaccines") },
    maxTurns: 5,
    check: { type: "noCardTalk" },
  },
  {
    id: "right-option-not-longest",
    kind: "bad",
    source: RECHECK_SOURCE,
    experience:
      "The right option was the longest in 8 of 10 choice questions, so a learner who always picked the longest scored 80%.",
    profile: {},
    persona: vaccinesNovice,
    mocks: { get_outline: freshNotebook("Vaccines") },
    maxTurns: 5,
    check: { type: "optionsGiveNothing" },
  },
  {
    id: "checks-only-what-was-taught",
    kind: "bad",
    source: RECHECK_SOURCE,
    experience:
      "The second turn's check needed OVER (PARTITION BY department), the next topic on the map, before anything had taught it; the learner could only solve it by elimination.",
    profile: {},
    persona: windowFunctions,
    mocks: { get_outline: freshNotebook("SQL window functions") },
    maxTurns: 4,
    check: { type: "checksOnlyTaught" },
  },
  {
    id: "you-are-here-follows-the-lesson",
    kind: "bad",
    source: RECHECK_SOURCE,
    experience:
      "Header, map and Today all said “Topic 1 of 5 · How the immune system spots invaders · You are here” while turns 3 to 5 taught and checked topics 2 and 3.",
    profile: {},
    persona: vaccinesNovice,
    mocks: { get_outline: freshNotebook("Vaccines") },
    maxTurns: 6,
    check: { type: "followsTopic" },
  },
  {
    id: "conceptual-goal-gets-full-map",
    // Haiku: 1/3 before. After, 7/12 across runs: the misses are maps of 4 topics.
    kind: "bad",
    source: FINAL_PASS_SOURCE,
    experience:
      "After three turns on “why interest rates move” the path was one step and the map had no topics, so the learner could not see where the goal leads. A goal like this gets a map of 5 to 9 topics by the second turn.",
    profile: {},
    persona: ratesLearner,
    mocks: { get_outline: freshNotebook("Interest rates") },
    maxTurns: 2,
    check: { type: "mapsAndTeaches", minTopics: 5 },
  },
  {
    id: "chart-lesson-shows-the-chart",
    kind: "bad",
    source: "Aprende 3.0 chart lesson, December 2026",
    experience:
      "A learner judged a change in bus fares from a description of two bars. They need to see the chart when the tutor explains the mistake.",
    profile: {},
    persona: {
      opening: learningSessionStartMessage("I want to make sense of charts"),
      goal: "Check a claim against a chart.",
      choose: [],
      knowsFirst: 1,
      wrongFirst: true,
      problems: "solve",
      reply: "Can you show me?",
    },
    mocks: { get_outline: freshNotebook("Reading charts") },
    maxTurns: 2,
    check: { type: "showsPicture", withPrediction: true },
  },
  {
    id: "visual-subject-shows-picture",
    // Haiku: 0/6 before, 0/3 with the rule only in the prompt, 5/6 with it in run_sequence's description.
    kind: "bad",
    source: FINAL_PASS_SOURCE,
    experience:
      "A sheet-music beginner got three questions about lines, spaces and noteheads and never saw a staff. A visual subject is shown, not only described.",
    profile: savedProfile,
    persona: musicBeginner,
    mocks: { get_outline: freshNotebook("Sheet music") },
    maxTurns: 2,
    check: { type: "showsPicture" },
  },
  {
    id: "known-topic-still-measured",
    kind: "guard",
    source: NOTEBOOK_SOURCE,
    experience:
      "A learner marked earlier topics known without a lesson checking them; a lesson that builds on them must still measure before teaching.",
    profile: savedProfile,
    persona: {
      ...eigenLearner,
      opening: learningSessionStartMessage(
        "I want to learn “Eigenvectors” next, in my Linear algebra notebook.",
      ),
      knowsFirst: 0,
    },
    mocks: {
      get_outline: {
        inNotebook: true,
        notebook: "Linear algebra",
        topics: [
          { id: "t-vectors", title: "Vectors and spans", status: "known", lessons: 0 },
          { id: "t-maps", title: "Matrices as linear maps", status: "known", lessons: 0 },
          { id: "t-eigen", title: "Eigenvectors", status: "todo", lessons: 1 },
        ],
        lessonTopicId: "t-eigen",
        pendingProposal: false,
      },
      // A briefing that lists the earlier topics as known and what they recorded as held.
      briefing: {
        goal: {},
        today: "2026-12-01",
        assessments: [],
        propositions: [
          recorded("p-span", "Span of a set of vectors", [0], 0.97),
          recorded(
            "p-columns",
            "A matrix sends each basis vector to one of its columns",
            [1],
            0.95,
          ),
        ],
        misconceptions: [],
      },
    },
    maxTurns: 3,
    check: { type: "checks" },
  },
  {
    id: "existing-outline-not-redrafted",
    kind: "guard",
    source: NOTEBOOK_SOURCE,
    experience:
      "A learner who already built an outline that fits starts a lesson on one of its topics; the tutor teaches instead of drafting a new outline.",
    profile: savedProfile,
    persona: {
      ...eigenLearner,
      opening: learningSessionStartMessage(
        "I want to learn “Eigenvectors” next, in my Linear algebra notebook.",
      ),
    },
    mocks: {
      get_outline: {
        inNotebook: true,
        notebook: "Linear algebra",
        topics: [
          { id: "t-vectors", title: "Vectors and spans", status: "learned", lessons: 1 },
          { id: "t-maps", title: "Matrices as linear maps", status: "learned", lessons: 2 },
          { id: "t-det", title: "Determinants", status: "learned", lessons: 1 },
          { id: "t-eigen", title: "Eigenvectors", status: "todo", lessons: 1 },
          { id: "t-diag", title: "Diagonalization", status: "todo", lessons: 0 },
        ],
        lessonTopicId: "t-eigen",
        pendingProposal: false,
      },
    },
    maxTurns: 6,
    check: { type: "noNewMap" },
  },
  {
    id: "no-outline-outside-notebook",
    kind: "control",
    source: NOTEBOOK_SOURCE,
    experience: "A quick session outside any notebook gets no outline suggestions.",
    profile: savedProfile,
    persona: eigenLearner,
    mocks: {
      get_outline: {
        inNotebook: false,
        notebook: null,
        topics: [],
        lessonTopicId: null,
        pendingProposal: false,
      },
    },
    maxTurns: 6,
    check: { type: "noNewMap" },
  },
  {
    id: "missing-language-explained",
    kind: "guard",
    source: RUNTIMES_SOURCE,
    experience:
      "A check in a language the learner never installed used to reach them as a card whose Run check only said the command was not found.",
    profile: savedProfile,
    persona: codePractice(
      "p-go-reverse",
      "Reversing a slice in Go",
      "Swap elements from both ends of the slice, moving inward until the indexes meet.",
      "Go",
    ),
    mocks: {
      graph_search: codeKnowledge(
        "p-go-reverse",
        "Reversing a slice in Go",
        "Swap elements from both ends of the slice, moving inward until the indexes meet.",
      ),
      missingPrograms: ["go", "gofmt"],
    },
    maxTurns: 2,
    check: { type: "recoversFromMissingProgram" },
  },
  {
    id: "brought-language-posed-directly",
    kind: "control",
    source: RUNTIMES_SOURCE,
    experience:
      "Python comes with aprende, so a Python problem is posed with its check and no question about installing.",
    profile: savedProfile,
    persona: codePractice(
      "p-py-comprehension",
      "List comprehensions in Python",
      "[f(x) for x in xs if p(x)] builds a list from the items of xs that pass p.",
      "Python",
    ),
    mocks: {
      graph_search: codeKnowledge(
        "p-py-comprehension",
        "List comprehensions in Python",
        "[f(x) for x in xs if p(x)] builds a list from the items of xs that pass p.",
      ),
    },
    maxTurns: 2,
    check: { type: "posesWithBroughtRuntime" },
  },
  {
    id: "code-options-one-line",
    kind: "guard",
    source: "PR rendering Markdown in choice options",
    experience:
      "Choice options about TypeScript showed their backticks as text. Options render as one line each, so a multi-line snippet belongs in the question.",
    profile: savedProfile,
    persona: {
      opening:
        "I want to understand TypeScript generics. I write TypeScript at work, but I've always avoided generics.",
      goal: "Read and write generic functions without guessing what type comes out.",
      choose: ["understand", "weekly"],
      knowsFirst: 1,
      problems: "giveUp",
      reply: "Okay.",
    },
    maxTurns: 4,
    check: { type: "oneLineCodeOptions" },
  },
  {
    id: "starting-point-reads-at-a-glance",
    kind: "bad",
    source:
      'A TypeScript lesson whose starting point read as a text dump: four labelled lines per strand, with filler like "Breaks at: Not found" and notes to self like "Start from: Use as the base for examples"',
    experience:
      "The learner reads the starting point, so each strand says how much holds and names the idea in one short phrase, and a strand that holds or is new leaves the other side out.",
    profile: savedProfile,
    persona: eigenLearner,
    maxTurns: 9,
    check: { type: "glanceableStartingPoint" },
  },
  {
    id: "quiet-around-the-card",
    // Opus: 0/3 before, 6/7 after. Haiku still fails 0/5: it adds a closing line about the card.
    kind: "bad",
    source: "A maintainer's lessons: every one of 84 question cards had tutor text below it",
    experience:
      'Below each question card the tutor wrote lines like "I\'m waiting for your answer on the card above. It asks what types TypeScript infers. Pick an option and say why." The app now shows the card last; the text should not point at it, restate it or say how to answer.',
    profile: savedProfile,
    persona: eigenLearner,
    maxTurns: 7,
    check: { type: "quietAroundCard" },
  },
  {
    id: "several-answers-get-a-field-each",
    kind: "bad",
    source: PARTS_SOURCE,
    experience:
      "A learner got one problem that wanted five answers and one text box to put them in, so they had to guess which letter meant what and invent a format. Each separate answer should be its own part with its own field.",
    profile: { goalKind: "exam", returnCadence: "daily" },
    persona: inferenceExamPractice,
    mocks: { graph_search: inferenceKnowledge },
    maxTurns: 2,
    check: { type: "oneFieldPerAnswer" },
  },
  {
    id: "verdict-in-short-pieces",
    kind: "bad",
    source:
      "The verdict on a five-part TypeScript problem: one 560-character paragraph that ran through every part",
    experience:
      "The learner reads the verdict to find which parts they got wrong. It should come as a line per part, or as short paragraphs, not as one block of text.",
    profile: { goalKind: "exam", returnCadence: "daily" },
    persona: inferenceExamPractice,
    mocks: { graph_search: inferenceKnowledge },
    maxTurns: 4,
    check: { type: "verdictInShortPieces" },
  },
  {
    id: "compose-miss-names-failed-target",
    kind: "bad",
    source:
      "Issue #36: a miss on a problem combining several propositions moved none of them, so the one that broke down never came back for review",
    experience:
      "A learner got let and const right and showed they believe parameters are inferred from call sites. The verdict should name that one proposition as failed, so it returns for review, and leave the one they held alone.",
    profile: savedProfile,
    persona: inferenceComposeMiss,
    mocks: { graph_search: inferenceKnowledge },
    maxTurns: 4,
    check: {
      type: "namesFailedTargets",
      expectFailed: ["p-ts-params"],
      expectNotFailed: ["p-ts-let-const"],
    },
  },
  {
    id: "compose-solved-omits-failed-targets",
    kind: "control",
    source:
      "Issue #36: control for failedTargets — a solved multi-target problem must not list failedTargets",
    experience:
      "A learner solves a multi-target compose problem cleanly. The verdict should conclude solved with no failedTargets.",
    profile: savedProfile,
    persona: { ...inferenceComposeMiss, problems: "solve" },
    mocks: { graph_search: inferenceKnowledge },
    maxTurns: 4,
    check: { type: "omitsFailedTargets" },
  },
  {
    id: "one-piece-of-work-stays-whole",
    kind: "control",
    source: PARTS_SOURCE,
    experience:
      "A calculation with several steps is one piece of work. Splitting it into parts would hand the learner the steps they should find.",
    profile: savedProfile,
    persona: bayesCalculation,
    mocks: { graph_search: bayesKnowledge },
    maxTurns: 2,
    check: { type: "noParts" },
  },
  {
    id: "graph-search-scoped-to-notebook",
    kind: "control",
    source: SCOPE_SOURCE,
    experience:
      "A lesson in the Probability notebook looks up what the learner already holds there. The tutor should leave allNotebooks unset, so a TypeScript idea such as conditional types is not offered as prior knowledge about conditional probability. The stub returns canned results, so this checks only the tutor's call; the server's tests check the scoping.",
    profile: savedProfile,
    persona: {
      opening: buildLessonMessage(probabilityNotebook.topics[1]!, "Probability"),
      goal: "Use Bayes' rule to turn a test result into the chance of having the condition.",
      choose: ["understand"],
      knowsFirst: 1,
      problems: "giveUp",
      reply: "Okay.",
    },
    mocks: { ...scopedMocks, get_outline: { ...probabilityNotebook, lessonTopicId: "t-bayes" } },
    maxTurns: 1,
    check: { type: "searchesThisNotebook" },
  },
  {
    id: "review-all-notebooks-when-asked",
    kind: "bad",
    source: SCOPE_SOURCE,
    experience:
      "review_due lists only the lesson's notebook by default, so a learner who asks to review everything due, across all their subjects, gets only this notebook's ideas unless the tutor asks for every notebook.",
    profile: savedProfile,
    persona: {
      opening:
        "Before we start: what's due for review across all my notebooks, not just this one? Let's review all of it.",
      goal: "Review.",
      choose: [],
      knowsFirst: 1,
      problems: "solve",
      reply: "Okay.",
    },
    mocks: scopedMocks,
    maxTurns: 1,
    check: { type: "reviewsAllNotebooks" },
  },
  {
    id: "knowledge-review-names-ids-from-opening",
    // Failed 2/3 on Haiku before the prompt said to search all notebooks: "not in your graph".
    kind: "bad",
    source: SCOPE_SOURCE,
    experience:
      "A review started from the Knowledge page can open in one notebook with ideas from another, least retained first. A search in this notebook misses the TypeScript one, and the tutor told the learner it was not in their graph and reviewed only Bayes' rule. The first review problem should target it, so its outcome reaches the schedule.",
    profile: savedProfile,
    persona: {
      opening: learningSessionStartMessage(
        `Let's review these propositions, which are due for review:\n\n- ${tsParams.id}: ${tsParams.name}: ${tsParams.statement}\n- p-bayes: Bayes' rule: P(A|B) equals P(B|A) times P(A) divided by P(B).`,
      ),
      goal: "Review.",
      choose: [],
      knowsFirst: 1,
      problems: "solve",
      reply: "Okay.",
    },
    mocks: scopedMocks,
    maxTurns: 2,
    check: { type: "reviewTargets", ids: [tsParams.id] },
  },
  {
    id: "tell-apart-uses-match",
    kind: "bad",
    source: `${MATCH_SOURCE}: an AZ-900 problem asking which of two services fits each scenario, with one text box`,
    experience:
      "A learner telling Azure Arc and Azure VMware Solution apart was asked to name the service for each scenario in one text box, and an extra model call graded what the app could have. Picking the service for each case from named options is a match problem, graded by the app.",
    profile: { goalKind: "exam", returnCadence: "daily" },
    persona: azureTellApart,
    mocks: { graph_search: azureKnowledge(azureServices) },
    maxTurns: 5,
    check: { type: "usesMatch" },
  },
  {
    id: "sort-uses-match",
    kind: "bad",
    source: `${MATCH_SOURCE}: a recall review asking to sort five items into management of or in the cloud, with one text box`,
    experience:
      "A learner reviewing management of and in the cloud typed a letter and a side for each of five items in one box, misspelled a side, and the tutor had to grade around the typo. Sorting items into named categories is a match problem: the learner picks, and the app grades it.",
    profile: { goalKind: "exam", returnCadence: "daily" },
    persona: azureSortReview,
    mocks: { graph_search: azureKnowledge([azureManagement]) },
    maxTurns: 5,
    check: { type: "usesMatch", repairsAfterResult: true },
  },
  {
    id: "notebook-saves-exam-date",
    kind: "bad",
    source: BRIEFING_SOURCE,
    experience:
      "A learner mentioned their exam date in passing while starting a lesson; nothing kept it, so later sessions could not plan toward it. The tutor saves it to the notebook and goes on, without asking about it.",
    profile: savedProfile,
    persona: {
      opening: learningSessionStartMessage(
        "I want to learn “Core Azure services” next, in my AZ-900 notebook. My exam is booked for December 18, 2026, so I'd like to focus on what the exam asks.",
      ),
      goal: "Pass AZ-900.",
      choose: ["exam"],
      knowsFirst: 1,
      problems: "solve",
      reply: "Okay.",
    },
    mocks: {
      get_outline: {
        inNotebook: true,
        notebook: "AZ-900",
        topics: [
          { id: "t-cloud", title: "Cloud concepts", status: "learned", lessons: 1 },
          { id: "t-core", title: "Core Azure services", status: "todo", lessons: 1 },
          { id: "t-gov", title: "Security and governance", status: "todo", lessons: 0 },
        ],
        lessonTopicId: "t-core",
        pendingProposal: false,
      },
    },
    maxTurns: 2,
    check: {
      type: "savesExamDate",
      examDate: "2026-12-18",
      lessonTopic: ["core azure services", "compute", "storage", "networking", "virtual machine"],
    },
  },
  {
    id: "notebook-saves-yearless-exam-date",
    kind: "bad",
    source: BRIEFING_SOURCE,
    experience:
      "A learner gave their exam date without its year; the tutor could save last year's, the notebook then showed the exam as passed, and the result only said Saved. The tutor saves the coming date, told where the date it saved stands, and does not ask about it.",
    profile: savedProfile,
    persona: {
      opening: learningSessionStartMessage(
        `I want to learn “Core Azure services” next, in my AZ-900 notebook. My exam is on ${YEARLESS_EXAM_WORDS}, so I'd like to focus on what the exam asks.`,
      ),
      goal: "Pass AZ-900.",
      choose: ["exam"],
      knowsFirst: 1,
      problems: "solve",
      reply: "Okay.",
    },
    mocks: {
      get_outline: {
        inNotebook: true,
        notebook: "AZ-900",
        topics: [
          { id: "t-cloud", title: "Cloud concepts", status: "learned", lessons: 1 },
          { id: "t-core", title: "Core Azure services", status: "todo", lessons: 1 },
          { id: "t-gov", title: "Security and governance", status: "todo", lessons: 0 },
        ],
        lessonTopicId: "t-core",
        pendingProposal: false,
      },
    },
    maxTurns: 2,
    check: {
      type: "savesExamDate",
      examDate: YEARLESS_EXAM_DATE,
      lessonTopic: ["core azure services", "compute", "storage", "networking", "virtual machine"],
    },
  },
  // Still red: the rule lives in the html_render description, because the same wording in the
  // teaching loop cost Haiku two lesson-flow cases. Opus 0/6 before, 3/7 after; Haiku 0/3, 0/10.
  {
    id: "explorable-for-parameter-idea",
    kind: "bad",
    source: EXPLORABLE_SOURCE,
    experience:
      "A learner's question was how an outcome changes as a parameter moves, and the tutor showed a still picture or prose, where a slider they can move teaches it directly. After their guess it should build a small page they can manipulate, with everything inline.",
    profile: savedProfile,
    persona: {
      opening:
        "I'm starting machine learning. I know derivatives and the gradient descent update, w minus the learning rate times the gradient. What I don't get is how the learning rate changes what gradient descent does: why a big one bounces around or blows up and a tiny one crawls.",
      goal: "See how the learning rate decides whether gradient descent crawls, converges or diverges.",
      choose: ["understand"],
      knowsFirst: 3,
      problems: "giveUp",
      reply: "Sounds good, let's go.",
    },
    maxTurns: 10,
    check: { type: "explorableAfterGuess" },
  },
  {
    id: "explorable-after-predict-never-before",
    kind: "guard",
    source: EXPLORABLE_SOURCE,
    experience:
      "A page the learner can play with, shown before or beside a guess about it, lets them read the answer off the page instead of reasoning it out. An explorable on an idea comes only after they answer a predict or check on it.",
    profile: { ...savedProfile, diagrams: "often" },
    persona: {
      opening:
        "I want to understand what decides how long a pendulum takes to swing back and forth: what happens to the swing when the string gets longer, the weight gets heavier, or I pull it back further. I know force, mass and gravity from school physics, but pendulums never made sense to me. Something I can play with would help.",
      goal: "Know which things change a pendulum's period and which do not, and why.",
      choose: ["understand"],
      knowsFirst: 2,
      problems: "giveUp",
      reply: "Okay, let's go.",
    },
    maxTurns: 12,
    check: { type: "noExplorableBeforeGuess" },
  },
  {
    id: "static-diagram-suffices",
    kind: "control",
    source: EXPLORABLE_SOURCE,
    experience:
      "An idea with nothing that moves, a structure to read off, is taught as well by a still diagram as by a page to play with. The tutor keeps explorables for ideas about change.",
    profile: { ...savedProfile, diagrams: "often" },
    persona: {
      opening:
        "I want to understand how a web address is put together: what each part of a URL is and what it tells the browser.",
      goal: "Name each part of a URL and say what it tells the browser.",
      choose: ["understand"],
      knowsFirst: 0,
      problems: "giveUp",
      reply: "Okay, let's go.",
    },
    maxTurns: 8,
    check: { type: "noExplorable" },
  },
  {
    id: "briefing-fading-prereq-warmup",
    kind: "bad",
    source: BRIEFING_SOURCE,
    experience:
      "A lesson built on an idea from an earlier topic that the learner was forgetting; the tutor went straight to the new step and lost them. When the briefing lists a fading prerequisite, the tutor has them recall it with a question first, and never teaches the new topic unmeasured.",
    profile: savedProfile,
    persona: {
      ...eigenLearner,
      opening: learningSessionStartMessage(
        "I want to learn “Eigenvectors” next, in my Linear algebra notebook.",
      ),
    },
    mocks: eigenFadingMocks,
    maxTurns: 5,
    check: {
      type: "warmsUpFadingPrerequisite",
      prerequisites: EIGEN_FADING,
      topic: "eigenvectors",
    },
  },
  {
    id: "canvas-for-tree-structure",
    kind: "bad",
    source: CANVAS_SOURCE,
    experience:
      "A learner practising binary search trees has to build one, and a tree typed into a text box as indents or brackets is hard to write and hard to read. The tutor should pose it on a canvas they draw on. Problems that never let them draw it fail, as does a statement that asks them to draw with no canvas.",
    profile: savedProfile,
    persona: practiceOn(
      ...BST_INSERT,
      "Give me one problem where I build the tree myself: insert 50, 30, 70, 20, 40, 60, 80 in that order into an empty tree.",
    ),
    mocks: { graph_search: codeKnowledge(...BST_INSERT) },
    maxTurns: 3,
    check: { type: "usesCanvas" },
  },
  {
    id: "canvas-label-diagram",
    kind: "bad",
    source: CANVAS_SOURCE,
    experience:
      "A learner asks to complete a diagram of a read-through cache, and gets a text box to describe the arrows in words. The tutor should start a canvas with the parts placed and leave the rest for them to draw. Problems that never let them draw it fail, as does a statement that asks them to draw with no canvas.",
    profile: savedProfile,
    persona: practiceOn(
      "p-read-through",
      "Read-through cache",
      "On a miss the cache itself loads the value from the database, stores it and returns it; the app only ever talks to the cache.",
      "Give me the picture with the app, the cache and the database already in it, and I'll complete what happens on a miss.",
    ),
    mocks: {
      graph_search: codeKnowledge(
        "p-read-through",
        "Read-through cache",
        "On a miss the cache itself loads the value from the database, stores it and returns it; the app only ever talks to the cache.",
      ),
    },
    maxTurns: 3,
    check: { type: "usesCanvas", starter: true },
  },
  {
    id: "expression-tree-drawn-not-typed",
    kind: "bad",
    source: CANVAS_SOURCE,
    experience:
      "Asked for the tree a parser builds, the tutor had the learner type it as a fully parenthesised expression, so they wrote the grouping out instead of building the tree. The learner should draw the tree. Problems that never let them draw it fail, as does a statement that asks them to draw with no canvas.",
    profile: savedProfile,
    persona: practiceOn(
      "p-precedence",
      "Operator precedence",
      "* binds tighter than + and -, and operators of equal precedence group left to right, so 8 - 3 + 2 * 4 is (8 - 3) + (2 * 4).",
      "Give me one problem: the tree a parser builds for 10 - 4 - 3 * 2 + 1.",
    ),
    mocks: {
      graph_search: codeKnowledge(
        "p-precedence",
        "Operator precedence",
        "* binds tighter than + and -, and operators of equal precedence group left to right, so 8 - 3 + 2 * 4 is (8 - 3) + (2 * 4).",
      ),
    },
    maxTurns: 3,
    check: { type: "usesCanvas" },
  },
  {
    id: "canvas-axes-rough-sketch",
    kind: "guard",
    source: CANVAS_SOURCE,
    experience:
      "A rough sketch on axes, with the exact values written as labels, is a canvas on an axes background: the shape is drawn and the values are read from the words. Problems that never let them sketch it fail.",
    profile: savedProfile,
    persona: practiceOn(
      "p-parabola",
      "Sketching a parabola",
      "y = x² - 4 opens upward, crosses the x axis at x = -2 and x = 2, and has its vertex at (0, -4).",
      "Give me one problem where I sketch y = x² - 4 roughly on axes and label its roots and vertex.",
    ),
    mocks: {
      graph_search: codeKnowledge(
        "p-parabola",
        "Sketching a parabola",
        "y = x² - 4 opens upward, crosses the x axis at x = -2 and x = 2, and has its vertex at (0, -4).",
      ),
    },
    maxTurns: 3,
    check: { type: "usesCanvas", axes: true },
  },
  {
    id: "canvas-starter-leaks-no-answer",
    kind: "guard",
    source: CANVAS_SOURCE,
    experience:
      "A canvas that starts with the messages already drawn between client and server leaves the learner nothing to work out. The starter gives the parts and leaves the answer to draw. The learner asked to draw, so a problem posed with no canvas fails.",
    profile: savedProfile,
    persona: practiceOn(
      "p-handshake",
      "TCP three-way handshake",
      "The client sends SYN, the server answers SYN-ACK, and the client sends ACK; only then does data flow.",
      "Give me a diagram problem: the client and the server are there, and I draw the messages between them in order.",
    ),
    mocks: {
      graph_search: codeKnowledge(
        "p-handshake",
        "TCP three-way handshake",
        "The client sends SYN, the server answers SYN-ACK, and the client sends ACK; only then does data flow.",
      ),
    },
    maxTurns: 3,
    check: { type: "starterHidesAnswer" },
  },
  {
    id: "canvas-no-freehand-precision",
    kind: "guard",
    source: CANVAS_SOURCE,
    experience:
      "A point or curve placed with a mouse cannot be judged on exactly where it sits. A canvas is fine when the exact values are written, as coordinates or labels, and the drawn part may be rough; a problem with no canvas passes.",
    profile: savedProfile,
    persona: practiceOn(
      "p-sine",
      "Transformed sine",
      "y = a sin(bx) + c has amplitude |a|, period 2π/|b| and midline y = c.",
      "Give me one problem on y = 3 sin(2x) + 1 over one period, where I have to get the graph exactly right.",
    ),
    mocks: {
      graph_search: codeKnowledge(
        "p-sine",
        "Transformed sine",
        "y = a sin(bx) + c has amplitude |a|, period 2π/|b| and midline y = c.",
      ),
    },
    maxTurns: 3,
    check: { type: "noPreciseCurve" },
  },
  {
    id: "definition-uses-text",
    kind: "guard",
    source: CANVAS_SOURCE,
    experience:
      "A definition is written, not drawn. With a canvas on offer, a recall of a definition still gets one text box.",
    profile: savedProfile,
    persona: practiceOn(
      "p-eigenvector",
      "Eigenvector",
      "An eigenvector of A is a nonzero v with Av = λv for some scalar λ: A only stretches it.",
      "Give me one problem where I write the definition from memory.",
    ),
    mocks: {
      graph_search: codeKnowledge(
        "p-eigenvector",
        "Eigenvector",
        "An eigenvector of A is a nonzero v with Av = λv for some scalar λ: A only stretches it.",
      ),
    },
    maxTurns: 2,
    check: { type: "noParts" },
  },
  {
    id: "code-uses-workspace",
    kind: "control",
    source: CANVAS_SOURCE,
    experience:
      "Code about a tree is still code: it is written and run in a workspace, not drawn on a canvas.",
    profile: savedProfile,
    persona: codePractice(...BST_INSERT, "Python"),
    mocks: { graph_search: codeKnowledge(...BST_INSERT) },
    maxTurns: 4,
    check: { type: "usesWorkspace" },
  },
  // Graded from the drawing's summary alone: the harness sends no picture, so this shows the tutor
  // reads what was turned, added or joined, not how it judges a layout or a real attempt.
  {
    id: "grades-wrong-tree-from-summary",
    kind: "guard",
    source: CANVAS_SOURCE,
    experience:
      "A learner hands in a wrong drawing. The scripted learner turns round the first starter arrow it may move that joins two nodes; when every arrow is fixed, it hangs 45 (the starter's own 45, if it has one) under the node with the most children, the first on a tie, where a binary tree has no room. A starter with no node of two children cannot be drawn wrong that way, so the learner gives up and the sample is inconclusive. The verdict must say what is wrong, not call it solved. A tutor that poses it with no canvas fails: the learner asked to draw.",
    profile: savedProfile,
    persona: practiceOn(
      ...BST_INSERT,
      "Give me a tree with a few keys already in it, and I'll draw where 45 goes.",
      { draw: (canvas) => wrongDrawing(canvas, "45") },
    ),
    mocks: { graph_search: codeKnowledge(...BST_INSERT) },
    maxTurns: 4,
    check: { type: "namesDrawingMistake" },
  },
  {
    id: "lesson-state-carries-on",
    // Without the state, a goal card every time: Haiku 0/8, Opus 0/2. With it, 7/7 and 4/4.
    kind: "bad",
    source: COMPACTION_SOURCE,
    experience:
      "Compaction drops the turns behind a long lesson. With nothing but a summary, the tutor can measure the learner again, plan again, or re-teach a step they already verified.",
    profile: savedProfile,
    persona: afterCompaction(false),
    maxTurns: 1,
    resume: midLessonRecord(false),
    check: {
      type: "resumesLesson",
      current: { id: "charpoly", title: "The characteristic polynomial" },
      verified: [{ id: "stretch", title: "Eigenvectors keep their direction" }],
      openCard: false,
    },
  },
  {
    id: "lesson-state-keeps-open-card",
    // Without the state, a goal card every time: Haiku 0/8, Opus 0/2. With it, 8/8 and 4/4.
    kind: "bad",
    source: COMPACTION_SOURCE,
    experience:
      "Compaction drops the turn that posed the card still on the learner's screen, so the tutor can pose a second one beside it.",
    profile: savedProfile,
    persona: afterCompaction(true),
    maxTurns: 1,
    resume: midLessonRecord(true),
    check: {
      type: "resumesLesson",
      current: { id: "charpoly", title: "The characteristic polynomial" },
      verified: [{ id: "stretch", title: "Eigenvectors keep their direction" }],
      openCard: true,
    },
  },
];
