/** Things a learner might type, shown as chips that fill the input. */
export const EXAMPLE_GOALS: ReadonlyArray<string> = [
  "How transformers pay attention",
  "Reading sheet music",
  "SQL joins",
  "Why interest rates move",
  "Organic reaction mechanisms",
];

const TITLE_MAX = 60;
// Only whole lead-ins that carry no subject: "learn how to X" keeps its "how to X".
const LEAD_IN =
  /^(?:(?:i(?:['’]d| would)? (?:want|like|need) to|help me|teach me to) (?:learn|understand|study)(?: about)?|teach me(?: about)?|learn(?: about)?)\s+/i;

/** A title for what the learner typed: their words, without the ask around them. */
export function goalTitle(words: string): string {
  const clean = words.trim().replace(/\s+/g, " ");
  const subject = clean.replace(LEAD_IN, "").replace(/[.?!\s]+$/, "") || clean;
  const capped =
    subject.length <= TITLE_MAX
      ? subject
      : `${subject
          .slice(0, TITLE_MAX)
          .replace(/\s+\S*$/, "")
          .trimEnd()}…`;
  return capped.charAt(0).toUpperCase() + capped.slice(1);
}

/** The session's opening message: what the learner typed, word for word, then their material. */
export function goalOpening(words: string, sources: ReadonlyArray<string>): string {
  const lines = [words.trim()];
  if (sources.length > 0)
    lines.push("", "Teach me from my own material:", ...sources.map((source) => `- ${source}`));
  return lines.join("\n");
}
