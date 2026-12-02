import {
  byLeastRetained,
  LEARNING_REVIEW_BATCH_SIZE,
  type LearningKnowledgeSession,
  type LearningProposition,
  type LearningReview,
  type LearningStudyToday,
  type ProjectId,
} from "@aprende/contracts";
import { foldSearchQuery } from "@aprende/shared/paletteSearch";

/** Every word must appear in the name or statement, ignoring case and accents. */
export function propositionMatches(proposition: LearningProposition, query: string): boolean {
  const haystack = foldSearchQuery(`${proposition.name} ${proposition.statement}`);
  return foldSearchQuery(query)
    .split(" ")
    .every((word) => haystack.includes(word));
}

const oneLine = (text: string) => text.replace(/\s+/g, " ").trim();

export type PracticeKind = "practice" | "review";

/**
 * The tutor prompt tells the tutor to find these with graph_search and pose problems naming
 * their ids, so a review's outcomes reach the schedule.
 */
export function buildPracticeMessage(
  propositions: ReadonlyArray<Pick<LearningProposition, "id" | "name" | "statement">>,
  kind: PracticeKind = "practice",
): string {
  const lines = propositions.map(
    (proposition) =>
      `- ${proposition.id}: ${oneLine(proposition.name)}: ${oneLine(proposition.statement)}`,
  );
  const opening =
    kind === "review"
      ? "Let's review these propositions, which are due for review:"
      : "Let's practice these propositions:";
  return [opening, "", ...lines].join("\n");
}

/** Due propositions, the most likely forgotten first. */
export function dueForReview(
  propositions: ReadonlyArray<LearningProposition>,
  reviews: ReadonlyArray<LearningReview>,
): ReadonlyArray<LearningProposition> {
  const byId = new Map(propositions.map((proposition) => [proposition.id, proposition]));
  return reviews
    .filter((review) => review.due)
    .toSorted(byLeastRetained)
    .flatMap((review) => {
      const proposition = byId.get(review.propositionId);
      return proposition === undefined ? [] : [proposition];
    });
}

/** The subject of the newest session that taught any of the propositions. */
export function defaultPracticeProjectId(
  propositions: ReadonlyArray<Pick<LearningProposition, "sourceThreadIds">>,
  sessions: ReadonlyArray<LearningKnowledgeSession>,
): ProjectId | null {
  const sourceIds = new Set(propositions.flatMap((proposition) => proposition.sourceThreadIds));
  let newest: LearningKnowledgeSession | null = null;
  for (const session of sessions) {
    if (!sourceIds.has(session.threadId)) continue;
    if (newest === null || session.createdAt > newest.createdAt) newest = session;
  }
  return newest?.projectId ?? null;
}

/**
 * Home's Today: a row per notebook Home shows with ideas due, in Home's order, and every other
 * due idea counted together. Null when there is nothing to review and no lesson to offer.
 */
export function todaysStudy<Notebook extends { readonly id: ProjectId }>(
  study: LearningStudyToday,
  notebooks: ReadonlyArray<Notebook>,
  hasNextLesson: boolean,
) {
  const rows = notebooks.flatMap((notebook) => {
    const entry = study.notebooks.find((candidate) => candidate.projectId === notebook.id);
    return entry === undefined ? [] : [{ notebook, due: entry.due, batch: entry.batch }];
  });
  const shown = new Set(rows.map((row) => row.notebook.id));
  const otherDue = study.notebooks.reduce(
    (sum, entry) => (shown.has(entry.projectId) ? sum : sum + entry.due),
    study.loose.due,
  );
  return rows.length === 0 && otherDue === 0 && !hasNextLesson ? null : { rows, otherDue };
}

export const reviewDueLabel = (due: number) =>
  due > LEARNING_REVIEW_BATCH_SIZE
    ? `${LEARNING_REVIEW_BATCH_SIZE} of ${due} ideas to review`
    : due === 1
      ? "1 idea to review"
      : `${due} ideas to review`;

/** Minutes for one review session of these, rounded up, at least one. */
export const reviewMinutes = (due: number, secondsPerIdea: number) =>
  Math.max(1, Math.ceil((Math.min(due, LEARNING_REVIEW_BATCH_SIZE) * secondsPerIdea) / 60));
