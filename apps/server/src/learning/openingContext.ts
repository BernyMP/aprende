import type { LearningFamiliarity, LearningPurpose } from "@aprende/contracts";

export interface OpeningContext {
  readonly familiarity: LearningFamiliarity | null;
  readonly purpose: LearningPurpose | null;
}

const FAMILIARITY: Record<LearningFamiliarity, string> = {
  new: "it is new to me",
  basics: "I know some basics",
  rusty: "I have used it, but I am rusty",
  fluent: "I use it often",
};

const PURPOSE: Record<LearningPurpose, string> = {
  curiosity: "curiosity",
  exam: "an exam",
  work: "my work",
  build: "something I want to build",
};

/**
 * The learner's taps as lines for the tutor, in the learner's voice since they ride on the
 * learner's message; undefined when nothing was tapped.
 */
function formatOpeningContext(context: OpeningContext): string | undefined {
  const lines = [
    ...(context.familiarity === null
      ? []
      : [`- How much of this I already know: ${FAMILIARITY[context.familiarity]}`]),
    ...(context.purpose === null ? [] : [`- What it is for: ${PURPOSE[context.purpose]}`]),
  ];
  return lines.length === 0
    ? undefined
    : ["About me, tapped while you were preparing:", ...lines].join("\n");
}

/** `text` with the taps under it, or unchanged when there are none. */
export const withOpeningContext = (text: string, context: OpeningContext | undefined): string => {
  const about = context === undefined ? undefined : formatOpeningContext(context);
  return about === undefined ? text : `${text}\n\n${about}`;
};
