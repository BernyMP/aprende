const TUTOR_NOTE_HEADER =
  /\[(?:Answer to question|Work on problem|Sequence) [A-Za-z0-9-]+\]|\[Session start\]/g;
const RECORD_ID = /\b[a-z]{1,4}-[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}\b:?\s*/g;

/**
 * A search snippet as the learner should read it. Answers reach the tutor as notes written about
 * the learner ("Their answer", a result line, record ids); search matches those notes too.
 */
export function learnerSearchSnippet(snippet: string): string {
  return snippet
    .replace(TUTOR_NOTE_HEADER, " ")
    .replace(RECORD_ID, "")
    .replace(/\s*\bResult: [\s\S]*$/, "")
    .replace(/\bTheir (answer|sketch)\b/g, "Your $1")
    .replace(/\bThey answered\b/g, "You answered")
    .replace(/\s+/g, " ")
    .trim();
}
