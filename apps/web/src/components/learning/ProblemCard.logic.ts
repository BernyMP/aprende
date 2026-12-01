import type { LearningProblemMatch } from "@aprende/contracts";

/** A match item's pick while the problem is open: an option's index, or "I don't know". */
export type MatchPick = number | "dontKnow";

// A match shows as a grid, every option a column, only when it reads at a glance: few options
// with short names, and items short enough to wrap to a few lines beside the columns.
const MATCH_GRID_MAX_OPTIONS = 3;
const MATCH_GRID_MAX_OPTION_CHARS = 24;
const MATCH_GRID_MAX_ITEM_CHARS = 90;

/** Whether a match's content fits the answer grid; the card must also be wide enough for it. */
export const matchFitsGrid = (match: LearningProblemMatch) =>
  match.options.length <= MATCH_GRID_MAX_OPTIONS &&
  match.options.every((option) => option.length <= MATCH_GRID_MAX_OPTION_CHARS) &&
  match.items.every((item) => item.prompt.length <= MATCH_GRID_MAX_ITEM_CHARS);

/** Where one-at-a-time stands: an item, or the review list. */
export interface MatchStep {
  readonly at: number | "review";
  /** Set when the learner left the review list to change a pick, so the pick returns there. */
  readonly backToReview: boolean;
}

const firstUnanswered = (picks: ReadonlyArray<MatchPick | undefined>) =>
  picks.findIndex((pick) => pick === undefined);

export const firstMatchStep = (picks: ReadonlyArray<MatchPick | undefined>): MatchStep => {
  const open = firstUnanswered(picks);
  return { at: open === -1 ? "review" : open, backToReview: false };
};

/** The step after a pick on item `at`, given the picks with it made. */
export const matchStepAfterPick = (
  at: number,
  backToReview: boolean,
  picks: ReadonlyArray<MatchPick | undefined>,
): MatchStep => {
  const open = firstUnanswered(picks);
  if (open === -1 && (backToReview || at === picks.length - 1))
    return { at: "review", backToReview: false };
  if (backToReview) return { at: open, backToReview };
  return { at: at + 1 < picks.length ? at + 1 : open, backToReview: false };
};
