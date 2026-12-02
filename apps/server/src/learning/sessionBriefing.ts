import {
  isBlankStrandPhrase,
  type LearnerGoalKind,
  type LearningNotebookGoal,
  type LearningProblemConclusion,
  type LearningProblemTarget,
  type LearningStrand,
  type LearningTopicStatus,
} from "@aprende/contracts";
import { foldSearchQuery } from "@aprende/shared/paletteSearch";

import { daysUntil } from "./notebookGoals.ts";

/** The most a briefing may take in the tutor's context, in UTF-8 bytes. */
export const BRIEFING_MAX_BYTES = 1_600;

const MAX_PROPOSITIONS = 8;
const MAX_FADING = 5;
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
    readonly retrievability: number;
    /** The recall its reviews are held to. */
    readonly retention: number;
    readonly due: boolean;
    readonly reviewed: boolean;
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

const clip = (text: string, max: number) => {
  const chars = Array.from(text.replace(/\s+/g, " ").trim());
  return chars.length <= max ? chars.join("") : `${chars.slice(0, max - 1).join("")}…`;
};
const quote = (text: string, max = 60) => `“${clip(text, max)}”`;

const STATUS: Record<LearningTopicStatus, string> = {
  todo: "to do",
  learned: "learned",
  known: "known, not checked",
};

const GOAL_KIND: Record<LearnerGoalKind, string> = {
  understanding: "deep understanding",
  exam: "an exam",
  skill: "a skill to use",
  gist: "the gist",
};

const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? "" : "s"}`;

function positionLines(input: BriefingInput): Array<string> {
  const { topics } = input;
  const index = topics.findIndex((topic) => topic.id === input.lessonTopicId);
  const topic = topics[index];
  if (topic === undefined)
    return [
      `This lesson is on no outline topic. The outline has ${plural(topics.length, "topic")}.`,
    ];
  const earlier = Math.max(0, topic.lessons - 1);
  const lines = [
    `Topic ${index + 1} of ${topics.length}: ${quote(topic.title, 50)} (${STATUS[topic.status]}, ${plural(earlier, "earlier lesson")}).`,
  ];
  const before = topics.slice(Math.max(0, index - MAX_TOPICS_BEFORE), index);
  if (before.length > 0)
    lines.push(
      `Before it: ${before.map((entry) => `${quote(entry.title, 30)} (${STATUS[entry.status]})`).join(", ")}.`,
    );
  const next = topics[index + 1];
  if (next !== undefined) lines.push(`Next: ${quote(next.title, 30)}.`);
  return lines;
}

function goalLines(input: BriefingInput): Array<string> {
  const { goal } = input;
  const lines: Array<string> = [];
  if (goal.goalText !== undefined || goal.goalKind !== undefined)
    lines.push(
      `Goal: ${[
        goal.goalText === undefined ? null : clip(goal.goalText, 80),
        goal.goalKind === undefined ? null : `(after ${GOAL_KIND[goal.goalKind]})`,
      ]
        .filter((part) => part !== null)
        .join(" ")}.`,
    );
  if (goal.examDate !== undefined) {
    const left = daysUntil(goal.examDate, input.today);
    lines.push(
      left < 0
        ? `Exam passed (${goal.examDate}).`
        : left === 0
          ? `Exam today (${goal.examDate}).`
          : `Exam on ${goal.examDate}, in ${plural(left, "day")}.`,
    );
  }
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
        isBlankStrandPhrase(strand.breaksAt) ? null : `breaks at ${clip(strand.breaksAt!, 90)}`,
        isBlankStrandPhrase(strand.misconceptions)
          ? null
          : `misconception: ${clip(strand.misconceptions!, 90)}`,
      ].filter((part) => part !== null);
      return parts.length === 0 ? null : `- ${quote(strand.name, 50)}: ${parts.join("; ")}.`;
    })
    .filter((line) => line !== null)
    .slice(0, MAX_STRANDS);
  if (strands.length === 0) return [];
  const topic = input.topics.find((entry) => entry.id === last.topicId);
  const where = topic === undefined ? "" : `, ${quote(topic.title, 40)}`;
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
  const held = ranked.slice(0, MAX_PROPOSITIONS).map(({ proposition }) => {
    const state = proposition.due ? ", due" : proposition.reviewed ? "" : ", never reviewed";
    return `- ${quote(proposition.name)} (${proposition.id})${state}`;
  });
  // Without a topic, everything the notebook recorded comes before this lesson.
  const hasTopic = input.topics.some((topic) => topic.id === input.lessonTopicId);
  const fading = ranked
    .filter(
      ({ proposition, group }) =>
        (!hasTopic || group < 2) &&
        (proposition.due || proposition.retrievability < proposition.retention),
    )
    .toSorted(
      (left, right) =>
        left.proposition.retrievability - right.proposition.retrievability ||
        left.proposition.id.localeCompare(right.proposition.id),
    )
    .slice(0, MAX_FADING)
    .map(({ proposition }) => `- ${quote(proposition.name)} (${proposition.id})`);
  return {
    held: held.length === 0 ? [] : ["Recorded in this notebook, most relevant first:", ...held],
    fading:
      fading.length === 0
        ? []
        : [
            "Fading prerequisites this topic builds on. Make your first measure question ask them to recall one, without restating it first; repair a miss before teaching:",
            ...fading,
          ],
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
        `- ${quote(latest.label, 50)}, ${sessions} sessions: ${clip(latest.text, 100)}`,
    );
  return recurring.length === 0
    ? []
    : ["Misconceptions seen in more than one session:", ...recurring];
}

const GUARD =
  "This is no substitute for measuring: it is what was recorded, not what they hold today. Measure as usual before you teach; known and learned topics are claims, not checks.";

const bytes = (lines: ReadonlyArray<string>) => Buffer.byteLength(lines.join("\n"), "utf8");

/**
 * What earlier sessions in this notebook recorded, for the tutor at the start of a session.
 * Sections come in priority order; past `BRIEFING_MAX_BYTES` the lowest one loses its last line
 * first, a section left with only its heading goes, and the opening and the guard always stay.
 */
export function sessionBriefing(input: BriefingInput): string {
  const { held, fading } = propositionSections(input);
  const opening = [
    `Briefing from earlier sessions in the ${quote(input.notebook, 30)} notebook:`,
    ...positionLines(input),
  ];
  // Lowest priority last.
  const sections = [
    goalLines(input),
    assessmentLines(input),
    held,
    fading,
    misconceptionLines(input),
  ];
  const all = () => [...opening, ...sections.flat(), GUARD];
  while (bytes(all()) > BRIEFING_MAX_BYTES) {
    const lowest = sections.findLast((section) => section.length > 0);
    if (lowest === undefined) break;
    lowest.pop();
    // A list's heading says nothing alone; the goal section has none.
    if (lowest.length === 1 && lowest !== sections[0]) lowest.pop();
  }
  return all().join("\n");
}
