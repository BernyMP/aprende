import {
  composerDraftHasUserContent,
  useComposerDraftStore,
  type ComposerThreadTarget,
} from "~/composerDraftStore";

import { Button } from "../ui/button";

/** Each shows one way to use the tutor; its request reads as complete when sent unchanged. */
const STARTER_QUESTIONS = [
  {
    label: "Explain compound interest",
    request: "Explain compound interest in two lines. Just the explanation, please.",
  },
  {
    label: "Practice comparing prices",
    request: "Show me how to compare prices per unit, then give me three quick examples to try.",
  },
  {
    label: "Study from my notes",
    request: "Teach me one key idea from my attached notes, then let me practice it.",
  },
  {
    label: "Spot the mistake",
    request: "Show me how percentage discounts work. Let me spot the mistake in a calculation.",
  },
  {
    label: "What's due for review today?",
    request: "What have I learned so far, and what's due for review today?",
  },
] as const;

/** Shown under an empty quick-question composer; picking one fills the composer for the learner to edit. */
export function StarterQuestions(props: {
  readonly target: ComposerThreadTarget;
  readonly onPick: (request: string) => void;
}) {
  // A boolean, so typing does not re-render the list.
  const empty = useComposerDraftStore(
    (store) => !composerDraftHasUserContent(store.getComposerDraft(props.target)),
  );
  if (!empty) return null;
  return (
    <section aria-label="Questions to try" className="flex flex-col items-center gap-2">
      <p className="text-muted-foreground text-xs">Not sure how to start? Try one of these.</p>
      <div className="flex flex-wrap justify-center gap-1.5">
        {STARTER_QUESTIONS.map((question) => (
          <Button
            key={question.label}
            variant="outline"
            size="sm"
            onClick={() => props.onPick(question.request)}
          >
            {question.label}
          </Button>
        ))}
      </div>
    </section>
  );
}
