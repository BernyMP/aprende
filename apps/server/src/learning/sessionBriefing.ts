import {
  cleanSequenceResults,
  isBlankStrandPhrase,
  isEmptyNotebookGoal,
  isIndependentApplication,
  isVerifiedSequence,
  type LearnerGoalKind,
  type LearningNotebookGoal,
  type LearningOutlineTopic,
  type LearningProblemConclusion,
  type LearningProblemTarget,
  type LearningProblemView,
  type LearningSequenceView,
  type LearningStrand,
  type LearningTopicStatus,
} from "@aprende/contracts";
import { foldSearchQuery } from "@aprende/shared/paletteSearch";

import { examLine } from "./notebookGoals.ts";
import type { ReviewFreshness } from "./reviewSchedule.ts";

/** The most a briefing may take in the tutor's context, in UTF-8 bytes. */
export const BRIEFING_MAX_BYTES = 1_600;

const MAX_PROPOSITIONS = 8;
const MAX_FADING = 3;
const MAX_STRANDS = 4;
const MAX_MISCONCEPTIONS = 3;
const MAX_TOPICS_BEFORE = 3;

export interface BriefingInput {
  readonly notebook: string;
  readonly topics: ReadonlyArray<{
    readonly id: string;
    readonly title: string;
    readonly status: LearningTopicStatus;
    /** Lessons on the topic, this one included. */
    readonly lessons: number;
  }>;
  readonly lessonTopicId: string | null;
  readonly goal: LearningNotebookGoal;
  /** The learner's calendar day, YYYY-MM-DD. */
  readonly today: string;
  readonly lastApplication?: LearningProblemView | LearningSequenceView;
  /** Starting points earlier sessions in this notebook recorded. */
  readonly assessments: ReadonlyArray<{
    readonly threadId: string;
    readonly topicId: string | null;
    readonly updatedAt: string;
    readonly strands: ReadonlyArray<LearningStrand>;
  }>;
  /** The notebook's propositions with their review state. */
  readonly propositions: ReadonlyArray<{
    readonly id: string;
    readonly name: string;
    readonly createdAt: string;
    /** Outline positions of the topics whose lessons recorded it. */
    readonly topicIndexes: ReadonlyArray<number>;
    /** Orders ideas of equal relevance, least likely recalled first. */
    readonly retrievability: number;
    readonly freshness: ReviewFreshness;
  }>;
  /** Misconceptions as sessions recorded them; the same key in two sessions recurs. */
  readonly misconceptions: ReadonlyArray<{
    readonly key: string;
    readonly label: string;
    readonly threadId: string;
    readonly text: string;
    readonly at: string;
  }>;
}

/**
 * Misconceptions the notebook's sessions recorded: a problem judged a misconception, on each
 * proposition it names as failed (else each it targets), and a starting point's misconception,
 * by strand name.
 */
export function recordedMisconceptions(input: {
  readonly problems: ReadonlyArray<{
    readonly threadId: string;
    readonly targets: ReadonlyArray<LearningProblemTarget>;
    readonly conclusion: LearningProblemConclusion;
  }>;
  readonly assessments: BriefingInput["assessments"];
}): BriefingInput["misconceptions"] {
  const fromProblems = input.problems.flatMap(({ threadId, targets, conclusion }) => {
    if (conclusion.missType !== "misconception") return [];
    const failed = new Set(conclusion.failedTargets ?? []);
    return targets.flatMap((target) =>
      target.propositionId === null || (failed.size > 0 && !failed.has(target.propositionId))
        ? []
        : [
            {
              key: target.propositionId,
              label: target.name,
              threadId,
              text: conclusion.verdict,
              at: conclusion.concludedAt,
            },
          ],
    );
  });
  const fromStrands = input.assessments.flatMap(({ threadId, updatedAt, strands }) =>
    strands.flatMap((strand) =>
      isBlankStrandPhrase(strand.misconceptions)
        ? []
        : [
            {
              key: `strand:${foldSearchQuery(strand.name)}`,
              label: strand.name,
              threadId,
              text: strand.misconceptions!,
              at: updatedAt,
            },
          ],
    ),
  );
  return [...fromProblems, ...fromStrands];
}

// Long enough for real titles and phrases; the byte cap and section trimming control size.
const CLIP = { notebook: 60, title: 100, listTitle: 60, name: 80, phrase: 150, goal: 120 } as const;

/** Whole words up to `max` code points, then an ellipsis; text that fits is left alone. */
export const clip = (text: string, max: number) => {
  const chars = Array.from(text.replace(/\s+/g, " ").trim());
  if (chars.length <= max) return chars.join("");
  const cut = chars.slice(0, max - 1).join("");
  const space = cut.lastIndexOf(" ");
  const words = space >= cut.length * 0.6 ? cut.slice(0, space) : cut;
  return `${words.replace(/[\s,;:.(\-–—]+$/u, "")}…`;
};
/** Quoted, with any quote marks inside made plain so the quote ends where it should. */
const quote = (text: string, max: number) => `“${clip(text.replace(/[“”"]/g, "'"), max)}”`;

export function latestPractice(
  problem: LearningProblemView | undefined,
  sequence: LearningSequenceView | undefined,
) {
  return sequence?.completedAt && sequence.completedAt > (problem?.conclusion?.concludedAt ?? "")
    ? sequence
    : problem;
}

/** Keep only the task and the evidence. No answer, verdict, model solution or hints. */
export function applicationLine(problem: LearningProblemView | LearningSequenceView): string {
  if ("beats" in problem) {
    const result = isVerifiedSequence(problem)
      ? "verified"
      : problem.status === "paused"
        ? "paused"
        : problem.results && cleanSequenceResults(problem.results, problem.beats.length)
          ? "completed"
          : "needs another try";
    return `Last practice (${result}): ${quote(problem.title, 160)}`;
  }
  const result = isIndependentApplication(problem)
    ? "solved independently"
    : problem.attempt?.gaveUp
      ? "gave up"
      : problem.conclusion?.outcome === "solved"
        ? "solved with support"
        : (problem.conclusion?.outcome ?? "not yet judged");
  return `Last application (${result}): ${quote(problem.statement, 160)}`;
}

const STATUS: Record<LearningTopicStatus, string> = {
  todo: "to do",
  learned: "learned",
  known: "known, not checked",
};

const GOAL_KIND: Record<LearnerGoalKind, string> = {
  understanding: "deep understanding",
  exam: "exam preparation",
  skill: "a skill to use",
  gist: "the gist",
};

const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? "" : "s"}`;

function openingLines(input: BriefingInput): Array<string> {
  const { topics } = input;
  const header = `Briefing from earlier sessions in the ${quote(input.notebook, CLIP.notebook)} notebook:`;
  const index = topics.findIndex((topic) => topic.id === input.lessonTopicId);
  const topic = topics[index];
  if (topic === undefined)
    return [
      header,
      `This lesson is on no outline topic. The outline has ${plural(topics.length, "topic")}.`,
    ];
  const earlier = Math.max(0, topic.lessons - 1);
  return [
    header,
    `Topic ${index + 1} of ${topics.length}: ${quote(topic.title, CLIP.title)} (${STATUS[topic.status]}, ${plural(earlier, "earlier lesson")}).`,
  ];
}

function positionLines(input: BriefingInput): Array<string> {
  const { topics } = input;
  const index = topics.findIndex((topic) => topic.id === input.lessonTopicId);
  if (index === -1) return [];
  const lines: Array<string> = [];
  const before = topics.slice(Math.max(0, index - MAX_TOPICS_BEFORE), index);
  if (before.length > 0)
    lines.push(
      `Before it: ${before.map((entry) => `${quote(entry.title, CLIP.listTitle)} (${entry.status === "todo" && entry.lessons > 0 ? "in progress" : STATUS[entry.status]})`).join(", ")}`,
    );
  const next = topics[index + 1];
  if (next !== undefined) lines.push(`Next: ${quote(next.title, CLIP.listTitle)}`);
  return lines;
}

function goalLines(input: Pick<BriefingInput, "goal" | "today">): Array<string> {
  const { goal } = input;
  const lines: Array<string> = [];
  const kind = goal.goalKind === undefined ? undefined : GOAL_KIND[goal.goalKind];
  if (goal.goalText !== undefined)
    lines.push(
      `${kind === undefined ? "Goal" : `Goal (${kind})`}: ${quote(goal.goalText, CLIP.goal)}`,
    );
  else if (kind !== undefined) lines.push(`Goal: ${kind}`);
  if (goal.examDate !== undefined) lines.push(examLine(goal.examDate, input.today));
  return lines;
}

function assessmentLines(input: BriefingInput): Array<string> {
  const byRecent = input.assessments.toSorted(
    (left, right) =>
      right.updatedAt.localeCompare(left.updatedAt) || left.threadId.localeCompare(right.threadId),
  );
  const last =
    (input.lessonTopicId === null
      ? undefined
      : byRecent.find((entry) => entry.topicId === input.lessonTopicId)) ?? byRecent[0];
  if (last === undefined) return [];
  const strands = last.strands
    .map((strand) => {
      const parts = [
        isBlankStrandPhrase(strand.breaksAt)
          ? null
          : `breaks at ${quote(strand.breaksAt!, CLIP.phrase)}`,
        isBlankStrandPhrase(strand.misconceptions)
          ? null
          : `misconception: ${quote(strand.misconceptions!, CLIP.phrase)}`,
      ].filter((part) => part !== null);
      return parts.length === 0
        ? null
        : `- ${quote(strand.name, CLIP.listTitle)}: ${parts.join("; ")}`;
    })
    .filter((line) => line !== null)
    .slice(0, MAX_STRANDS);
  if (strands.length === 0) return [];
  const topic = input.topics.find((entry) => entry.id === last.topicId);
  const where = topic === undefined ? "" : `, ${quote(topic.title, CLIP.listTitle)}`;
  return [`Last starting point measured (${last.updatedAt.slice(0, 10)}${where}):`, ...strands];
}

/** 0 for this topic's lessons, 1 for earlier topics', 2 for the rest of the notebook. */
function relevance(input: BriefingInput, topicIndexes: ReadonlyArray<number>) {
  const here = input.topics.findIndex((topic) => topic.id === input.lessonTopicId);
  if (here === -1) return { group: 2, distance: 0 };
  if (topicIndexes.includes(here)) return { group: 0, distance: 0 };
  const earlier = topicIndexes.filter((index) => index < here);
  return earlier.length === 0
    ? { group: 2, distance: 0 }
    : { group: 1, distance: here - Math.max(...earlier) };
}

const FRESHNESS_TAG: Record<ReviewFreshness, string> = {
  due: ", due",
  fading: ", fading",
  untested: ", never reviewed",
  fresh: "",
};

/** Each idea once: the fading ones this lesson builds on, then the rest, most relevant first. */
function propositionSections(input: BriefingInput) {
  const ranked = input.propositions
    .map((proposition) => ({ proposition, ...relevance(input, proposition.topicIndexes) }))
    .toSorted(
      (left, right) =>
        left.group - right.group ||
        left.distance - right.distance ||
        left.proposition.retrievability - right.proposition.retrievability ||
        right.proposition.createdAt.localeCompare(left.proposition.createdAt) ||
        left.proposition.id.localeCompare(right.proposition.id),
    );
  // Without a topic, everything the notebook recorded comes before this lesson.
  const hasTopic = input.topics.some((topic) => topic.id === input.lessonTopicId);
  const fading = ranked
    .filter(
      ({ proposition, group }) =>
        (!hasTopic || group < 2) &&
        (proposition.freshness === "due" || proposition.freshness === "fading"),
    )
    .toSorted(
      (left, right) =>
        left.proposition.retrievability - right.proposition.retrievability ||
        left.proposition.id.localeCompare(right.proposition.id),
    )
    .slice(0, MAX_FADING)
    .map(({ proposition }) => proposition);
  const warmed = new Set(fading.map((proposition) => proposition.id));
  const held = ranked
    .filter(({ proposition }) => !warmed.has(proposition.id))
    .slice(0, MAX_PROPOSITIONS)
    .map(
      ({ proposition }) =>
        `- ${quote(proposition.name, CLIP.name)}${FRESHNESS_TAG[proposition.freshness]}`,
    );
  return {
    fading:
      fading.length === 0
        ? []
        : [
            `${hasTopic ? "Due for a warm-up, ideas this topic builds on." : "Due for a warm-up."} Open with a silent unlinked run_sequence on ${fading.length === 1 ? "it, two beats" : "them, one beat each"}, before any explanation. Repair a miss, then teach the new topic:`,
            ...fading.map(
              (proposition) => `- ${quote(proposition.name, CLIP.name)} (${proposition.id})`,
            ),
          ],
    held:
      held.length === 0 ? [] : ["Also recorded in this notebook, most relevant first:", ...held],
  };
}

function misconceptionLines(input: BriefingInput): Array<string> {
  const byKey = Map.groupBy(input.misconceptions, (entry) => entry.key);
  const recurring = [...byKey.values()]
    .map((entries) => {
      const latest = entries.toSorted(
        (left, right) => right.at.localeCompare(left.at) || left.text.localeCompare(right.text),
      )[0]!;
      return { latest, sessions: new Set(entries.map((entry) => entry.threadId)).size };
    })
    .filter(({ sessions }) => sessions >= 2)
    .toSorted(
      (left, right) =>
        right.sessions - left.sessions ||
        right.latest.at.localeCompare(left.latest.at) ||
        left.latest.key.localeCompare(right.latest.key),
    )
    .slice(0, MAX_MISCONCEPTIONS)
    .map(
      ({ latest, sessions }) =>
        `- ${quote(latest.label, CLIP.listTitle)}, ${sessions} sessions: ${quote(latest.text, CLIP.phrase)}`,
    );
  return recurring.length === 0
    ? []
    : ["Misconceptions seen in more than one session:", ...recurring];
}

const GUARD =
  "This is what was recorded, not what they hold today: an idea counts again only once they show it.";

const bytes = (lines: ReadonlyArray<string>) => Buffer.byteLength(lines.join("\n"), "utf8");

/**
 * What earlier sessions in this notebook recorded. Past `BRIEFING_MAX_BYTES` the lowest-priority
 * section loses its last line first, a heading left alone goes, and the opening and guard stay.
 * Highest first: goal, fading, application, starting point, misconceptions, nearby topics, other ideas.
 * Nothing recorded and no goal gives none: the outline already says where the lesson sits.
 */
export function sessionBriefing(input: BriefingInput): string | undefined {
  if (
    isEmptyNotebookGoal(input.goal) &&
    input.lastApplication === undefined &&
    input.assessments.length === 0 &&
    input.propositions.length === 0 &&
    input.misconceptions.length === 0
  )
    return undefined;
  const { fading, held } = propositionSections(input);
  const goal = { lines: goalLines(input), headed: false };
  const warmUp = { lines: fading, headed: true };
  const application = {
    lines: input.lastApplication === undefined ? [] : [applicationLine(input.lastApplication)],
    headed: false,
  };
  const assessment = { lines: assessmentLines(input), headed: true };
  const misconceptions = { lines: misconceptionLines(input), headed: true };
  const position = { lines: positionLines(input), headed: false };
  const recorded = { lines: held, headed: true };
  const byPriority = [goal, warmUp, application, assessment, misconceptions, position, recorded];
  const all = () => [
    ...openingLines(input),
    ...position.lines,
    ...goal.lines,
    ...assessment.lines,
    ...application.lines,
    ...warmUp.lines,
    ...misconceptions.lines,
    ...recorded.lines,
    GUARD,
  ];
  while (bytes(all()) > BRIEFING_MAX_BYTES) {
    const lowest = byPriority.findLast((section) => section.lines.length > 0);
    if (lowest === undefined) break;
    lowest.lines.pop();
    // A list's heading says nothing alone.
    if (lowest.headed && lowest.lines.length === 1) lowest.lines.pop();
  }
  return all().join("\n");
}

/**
 * What the app tells the tutor with a session's opening message: the goal, the map with each
 * topic's state and this session's topic, and what earlier sessions recorded. A notebook with no
 * map says so, so teaching can start immediately.
 */
export function openingBriefing(
  input:
    | { readonly inNotebook: false; readonly today: string }
    | {
        readonly inNotebook: true;
        readonly today: string;
        readonly topics: BriefingInput["topics"];
        readonly lessonTopicId: string | null;
        readonly goal: LearningNotebookGoal;
        /** sessionBriefing's text, when earlier sessions recorded anything. */
        readonly recorded?: string;
      },
): string {
  const lines = ["[From aprende, not shown to the learner]", `Today is ${input.today}.`];
  if (!input.inNotebook) {
    lines.push("This session is a quick question outside any goal: there is no map to set.");
    return lines.join("\n");
  }
  if (input.topics.length === 0) {
    lines.push(
      "New goal, no map yet. Teach one rule first. Use set_map then run_sequence with a new planNodeId in this reply. Honor any requested format or no-quiz request. No placement question.",
    );
    lines.push(...goalLines(input));
    return lines.join("\n");
  }
  lines.push(...mapLines(input.topics, input.lessonTopicId));
  if (input.recorded === undefined) lines.push(...goalLines(input));
  else lines.push(input.recorded);
  return lines.join("\n");
}

/** The map as the tutor reads it, with the ids that keep each topic when it revises the map. */
export function mapLines(
  topics: ReadonlyArray<
    Pick<LearningOutlineTopic, "id" | "title" | "status"> & { readonly lessons?: number }
  >,
  lessonTopicId: string | null,
): ReadonlyArray<string> {
  const here = topics.findIndex((topic) => topic.id === lessonTopicId);
  return [
    here === -1
      ? "The map, in order (this session is on no topic yet):"
      : `The map, in order (this session teaches topic ${here + 1}):`,
    ...topics.map(
      (topic, index) =>
        `${index + 1}. ${quote(topic.title, CLIP.listTitle)} [${topic.id}]: ${
          topic.status === "todo" && (topic.lessons ?? 0) > 0 ? "in progress" : STATUS[topic.status]
        }${index === here ? " <- this session" : ""}`,
    ),
  ];
}

/** Tells the tutor, with its next message, that the learner undid its map change. */
export function mapUndoneNote(input: {
  readonly reason: string;
  readonly topics: Parameters<typeof mapLines>[0];
  readonly lessonTopicId: string | null;
}): string {
  return [
    "[From aprende, not shown to the learner]",
    `The learner undid your last map change (${quote(input.reason, CLIP.phrase)}).`,
    ...(input.topics.length === 0
      ? ["The map is empty again."]
      : mapLines(input.topics, input.lessonTopicId)),
    "Build on this map, and do not make that change again unless the learner asks for it.",
  ].join("\n");
}
