import {
  byLeastRetained,
  LEARNING_REVIEW_BATCH_SIZE,
  type LearningKnowledgeSession,
  type LearningKnowledgeView,
  type LearningProposition,
  type LearningReview,
  type LearningStudyToday,
  type ProjectId,
} from "@aprende/contracts";
import { foldSearchQuery } from "@aprende/shared/paletteSearch";

/** Every word must appear in the name or statement, ignoring case and accents. */
export function propositionMatches(
  proposition: Pick<LearningProposition, "name" | "statement">,
  query: string,
): boolean {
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
 * Home's Today: a row per notebook Home lists with ideas due, the most due first, then by name, so
 * rows stay put while the learner looks. The server decides which ideas fall outside every listed
 * notebook (`loose`). Null when nothing is due.
 */
export function todaysStudy<Notebook extends { readonly id: ProjectId; readonly title: string }>(
  study: LearningStudyToday,
  notebooks: ReadonlyArray<Notebook>,
) {
  const rows = notebooks
    .flatMap((notebook) => {
      const entry = study.notebooks.find((candidate) => candidate.projectId === notebook.id);
      return entry === undefined ? [] : [{ notebook, due: entry.due, batch: entry.batch }];
    })
    .toSorted(
      (left, right) =>
        right.due - left.due ||
        left.notebook.title.localeCompare(right.notebook.title) ||
        left.notebook.id.localeCompare(right.notebook.id),
    );
  const otherDue = study.loose.due;
  return rows.length === 0 && otherDue === 0 ? null : { rows, otherDue };
}

/** What the browser keeps for Home's first paint: counts, never the ideas themselves. */
export const studyTodayCounts = (study: LearningStudyToday): LearningStudyToday => ({
  ...study,
  notebooks: study.notebooks.map((entry) => ({ ...entry, batch: [] })),
});

export const ideasToReview = (count: number) =>
  count === 1 ? "1 idea to review" : `${count} ideas to review`;

/** A notebook row's count: one session reviews up to a batch. */
export const reviewDueLabel = (due: number) =>
  due > LEARNING_REVIEW_BATCH_SIZE
    ? `${LEARNING_REVIEW_BATCH_SIZE} of ${due} ideas to review`
    : ideasToReview(due);

/** The notebook page's button: one session reviews up to a batch. */
export const reviewIdeasLabel = (due: number) => {
  const ideas = Math.min(due, LEARNING_REVIEW_BATCH_SIZE);
  return ideas === 1 ? "Review 1 idea" : `Review ${ideas} ideas`;
};

/** Minutes for one review session of these, rounded up, at least one. */
export const reviewMinutes = (due: number, secondsPerIdea: number) =>
  Math.max(1, Math.ceil((Math.min(due, LEARNING_REVIEW_BATCH_SIZE) * secondsPerIdea) / 60));

/** The subject the page keeps to: the one in the URL while it is still listed, else every one. */
export function knowledgeSubject(
  requested: string | undefined,
  subjects: ReadonlyArray<{ readonly id: string }>,
): string | null {
  return requested !== undefined && subjects.some((subject) => subject.id === requested)
    ? requested
    : null;
}

/** Whether a session in `subject` taught the idea; every idea is in no subject at all. */
export function taughtInSubject(
  proposition: Pick<LearningProposition, "sourceThreadIds">,
  subject: string | null,
  sessions: ReadonlyArray<LearningKnowledgeSession>,
): boolean {
  if (subject === null) return true;
  const sourceIds = new Set(proposition.sourceThreadIds);
  return sessions.some(
    (session) => session.projectId === subject && sourceIds.has(session.threadId),
  );
}

/** The ideas merged into each idea, oldest merge first, keyed by the idea that kept them. */
export function includedIdeas(
  merged: LearningKnowledgeView["merged"],
): ReadonlyMap<string, ReadonlyArray<{ readonly id: string; readonly name: string }>> {
  const byKeeper = new Map<string, Array<{ readonly id: string; readonly name: string }>>();
  for (const entry of merged)
    byKeeper.set(entry.into, [
      ...(byKeeper.get(entry.into) ?? []),
      { id: entry.id, name: entry.name },
    ]);
  return byKeeper;
}

/** The idea a merge keeps unless the learner picks another: the one recorded first. */
export function defaultKeepId(
  selection: ReadonlyArray<Pick<LearningProposition, "id" | "createdAt">>,
): string | null {
  return (
    selection.toSorted(
      (left, right) =>
        left.createdAt.localeCompare(right.createdAt) || left.id.localeCompare(right.id),
    )[0]?.id ?? null
  );
}
