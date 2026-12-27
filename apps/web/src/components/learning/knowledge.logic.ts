import {
  byLeastRetained,
  learningSessionStartMessage,
  LEARNING_REVIEW_BATCH_SIZE,
  type LearningKnowledgeSession,
  type LearningProposition,
  type LearningReview,
  type LearningSprintGrade,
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

export type PracticeKind = "practice" | "review" | "apply" | "repair";

const practiceOpenings = {
  repair:
    "I had trouble recalling these ideas. Show me one short worked example using the first idea. Use ask_question with purpose predict and format choice on one changed condition. No plan needed. Wait for my answer. Then let me use the same idea in a new context with pose_problem in compose mode, targeting its id.",
  review: "Let's review these propositions, which are due for review:",
  practice: "Let's practice these propositions:",
  apply:
    "I just recalled this idea. Give me one new situation to use it in on my own. Keep this idea as the target, changing the setting and the decision. Use its original topic for the plan and its id for pose_problem in compose mode. Skip recall and examples. Wait for my work before showing a solution.",
} as const;

export const openingPracticeKind = (message: string) =>
  (Object.keys(practiceOpenings) as PracticeKind[]).find((kind) =>
    message.startsWith(learningSessionStartMessage(practiceOpenings[kind] + "\n")),
  );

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
  const opening = practiceOpenings[kind];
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

/**
 * Minimal FIRe frontier due propositions, the most likely forgotten first.
 * Falls back to `dueForReview` when no reviews carry `isFrontier`.
 */
export function frontierDueForReview(
  propositions: ReadonlyArray<LearningProposition>,
  reviews: ReadonlyArray<LearningReview>,
): ReadonlyArray<LearningProposition> {
  const byId = new Map(propositions.map((proposition) => [proposition.id, proposition]));
  const frontier = reviews
    .filter((review) => review.due && review.isFrontier === true)
    .toSorted(byLeastRetained)
    .flatMap((review) => {
      const proposition = byId.get(review.propositionId);
      return proposition === undefined ? [] : [proposition];
    });
  return frontier.length > 0 ? frontier : dueForReview(propositions, reviews);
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
      if (entry === undefined) return [];
      const hasFrontier = entry.frontier !== undefined && entry.frontier.length > 0;
      const coveredByFrontier = Math.max(0, entry.coveredByFrontier ?? 0);
      const frontier = hasFrontier ? entry.frontier : entry.batch;
      const frontierCount = hasFrontier
        ? entry.frontier.length
        : coveredByFrontier > 0
          ? Math.max(0, entry.due - coveredByFrontier)
          : entry.due;
      return [
        {
          notebook,
          due: entry.due,
          batch: entry.batch,
          frontier,
          frontierCount,
          coveredByFrontier,
        },
      ];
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
  notebooks: study.notebooks.map((entry) => ({
    ...entry,
    batch: [],
    ...(entry.frontier === undefined ? {} : { frontier: [] }),
  })),
});

const ideasToReview = (count: number) =>
  count === 1 ? "1 idea to review" : `${count} ideas to review`;

/** A notebook row's count: one session reviews up to a batch. */
export const reviewDueLabel = (due: number) =>
  due > LEARNING_REVIEW_BATCH_SIZE
    ? `${LEARNING_REVIEW_BATCH_SIZE} of ${due} ideas to review`
    : ideasToReview(due);

/** Calm FIRe-compressed summary when checks cover underlying due ideas. */
export function frontierReviewLabel(
  frontierCount: number,
  coveredCount: number,
  totalDue: number,
): string {
  if (coveredCount > 0 && frontierCount > 0) {
    const checks = frontierCount === 1 ? "1 check" : `${frontierCount} checks`;
    const underlying = coveredCount === 1 ? "1 related idea" : `${coveredCount} related ideas`;
    return `${checks} · refreshes ${underlying}`;
  }
  return reviewDueLabel(totalDue);
}

/** The notebook page's button: one session reviews up to a batch. */
export const reviewIdeasLabel = (due: number) => {
  const ideas = Math.min(due, LEARNING_REVIEW_BATCH_SIZE);
  return ideas === 1 ? "Review 1 idea" : `Review ${ideas} ideas`;
};

/** Minutes for one review session of these, rounded up, at least one. */
export const reviewMinutes = (due: number, secondsPerIdea: number) =>
  Math.max(1, Math.ceil((Math.min(due, LEARNING_REVIEW_BATCH_SIZE) * secondsPerIdea) / 60));

/**
 * What a finished quick review covered. Every number comes from the same grades and the related
 * ideas they reviewed, so they add up: `reviewed` is `recalled` plus `related`.
 */
export function reviewSummary(
  grades: ReadonlyArray<{ readonly propositionId: string; readonly grade: LearningSprintGrade }>,
  relatedIds: ReadonlyArray<string>,
) {
  const recalled = grades.length;
  const clean = grades.filter(({ grade }) => grade === "solid" || grade === "instant").length;
  const asked = new Set(grades.map(({ propositionId }) => propositionId));
  // An idea two cards build on, or one the review also asked, is one idea.
  const related = new Set(relatedIds.filter((id) => !asked.has(id))).size;
  return { recalled, clean, needsRepair: recalled - clean, related, reviewed: recalled + related };
}

export function taughtInSubject(
  proposition: Pick<LearningProposition, "sourceThreadIds">,
  subject: string | null,
  sessions: ReadonlyMap<LearningKnowledgeSession["threadId"], LearningKnowledgeSession>,
): boolean {
  return subject === null
    ? !proposition.sourceThreadIds.some((id) => sessions.has(id))
    : proposition.sourceThreadIds.some((threadId) => sessions.get(threadId)?.projectId === subject);
}

/** The idea a merge keeps unless the learner picks another: the one recorded first, and of those recorded together the first listed. */
export function defaultKeepId(
  selection: ReadonlyArray<Pick<LearningProposition, "id" | "createdAt">>,
): string | null {
  return (
    selection.toSorted((left, right) => left.createdAt.localeCompare(right.createdAt))[0]?.id ??
    null
  );
}
