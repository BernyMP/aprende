import { foldSearchQuery } from "@aprende/shared/paletteSearch";

interface Searchable {
  readonly name: string;
  readonly statement: string;
  readonly createdAt: string;
}

// Marks stay inside a word: Devanagari, Thai and vowelled Arabic write vowels with them.
const NOT_A_WORD = /[^\p{L}\p{N}\p{M}]+/u;
// Chinese, Japanese and Korean run words together, so their query words match anywhere.
const UNSPACED = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u;

/** Case- and accent-folded words, so "ecuacion" finds "Ecuación". */
const words = (text: string) =>
  foldSearchQuery(text)
    .split(NOT_A_WORD)
    .filter((word) => word.length > 0);

/** Words as written, for acronyms, which match case and accents exactly. */
const writtenWords = (text: string) =>
  text
    .normalize("NFC")
    .split(NOT_A_WORD)
    .filter((word) => word.length > 0);

// "VM", "API", "S3", "EC2", "VMs" as typed; "The" or "De" opening a sentence is not one.
const ACRONYM = /^\p{Lu}[\p{Lu}\p{N}]{1,2}s?$/u;

/**
 * Folded query words, each with its acronym as typed, less a plural "s", when it is one. One-letter
 * words ("a", "y") say little, so they count only when nothing else is asked.
 */
const queryWords = (query: string) => {
  const all = new Map<string, string | null>();
  for (const typed of writtenWords(query)) {
    const acronym = ACRONYM.test(typed) ? typed.replace(/s$/, "") : null;
    for (const word of words(typed)) all.set(word, acronym ?? all.get(word) ?? null);
  }
  const asked = [...all].map(([word, acronym]) => ({ word, acronym }));
  const longer = asked.filter(({ word }) => Array.from(word).length > 1);
  return longer.length > 0 ? longer : asked;
};

const isShort = (word: string) => !UNSPACED.test(word) && Array.from(word).length < 4;

/** A word starts a field word, except a one-letter word or a short one beside longer ones. */
const matcher = (word: string, whole: boolean): ((fieldWord: string) => boolean) => {
  if (UNSPACED.test(word)) return (fieldWord) => fieldWord.includes(word);
  if (whole || Array.from(word).length === 1) return (fieldWord) => fieldWord === word;
  return (fieldWord) => fieldWord.startsWith(word);
};

/**
 * Best first: a query word in the name scores 2, in the statement 1, then words matched, then
 * newest. Beside longer words or acronyms a short one only ranks what they found; one in over half
 * the entries counts only when the rest find nothing. Entries matching under half the best's
 * finding words drop out, unless one is in their name.
 */
export function rankGraph<T extends Searchable>(
  entries: ReadonlyArray<T>,
  query: string,
  limit: number,
): Array<T> {
  const newestFirst = entries.toSorted((left, right) =>
    right.createdAt.localeCompare(left.createdAt),
  );
  if (query.trim().length === 0) return newestFirst.slice(0, limit);
  const fields = newestFirst.map((entry) => ({
    entry,
    name: words(entry.name),
    statement: words(entry.statement),
    writtenName: writtenWords(entry.name),
    writtenStatement: writtenWords(entry.statement),
  }));
  const asked = queryWords(query);
  const finds = (word: (typeof asked)[number]) => word.acronym !== null || !isShort(word.word);
  const hasLong = asked.some(finds);
  const scoredWords = asked.map((word) => {
    const anchor = !hasLong || finds(word);
    const { acronym } = word;
    const hits = fields.map((field) => {
      if (acronym !== null) {
        // "VM" finds "VMs" and "VMware", not a longer acronym such as "VMSS".
        const matches = (fieldWord: string) =>
          fieldWord.startsWith(acronym) && !/^[\p{Lu}\p{N}]/u.test(fieldWord.slice(acronym.length));
        return {
          inName: field.writtenName.some(matches),
          inStatement: field.writtenStatement.some(matches),
        };
      }
      const matches = matcher(word.word, !anchor);
      return { inName: field.name.some(matches), inStatement: field.statement.some(matches) };
    });
    const found = hits.filter((hit) => hit.inName || hit.inStatement).length;
    return { anchor, hits, common: found * 2 > fields.length };
  });

  const rank = (telling: typeof scoredWords) => {
    const scored = fields.flatMap(({ entry }, index) => {
      let weight = 0;
      let matched = 0;
      let anchors = 0;
      let named = false;
      for (const word of telling) {
        const { inName, inStatement } = word.hits[index]!;
        weight += (inName ? 2 : 0) + (inStatement ? 1 : 0);
        if (!inName && !inStatement) continue;
        matched += 1;
        if (word.anchor) anchors += 1;
        if (word.anchor && inName) named = true;
      }
      return anchors === 0 ? [] : [{ entry, weight, matched, anchors, named }];
    });
    const most = Math.max(0, ...scored.map(({ anchors }) => anchors));
    return scored.filter(({ anchors, named }) => named || anchors * 2 >= most);
  };
  const rare = scoredWords.filter((word) => !word.common);
  const found = asked.length > 1 && rare.length > 0 ? rank(rare) : [];
  return (found.length > 0 ? found : rank(scoredWords))
    .toSorted((left, right) => right.weight - left.weight || right.matched - left.matched)
    .slice(0, limit)
    .map(({ entry }) => entry);
}

export interface NotebookScope {
  readonly notebookId: string;
  /** Notebooks that exist: not deleted and not the scratch project for questions outside one. */
  readonly liveNotebookIds: ReadonlySet<string>;
}

/**
 * Whether a proposition belongs in a notebook's search, from the notebook of each session that
 * recorded it. One learned in no live notebook (outside notebooks, or in a deleted one) belongs
 * everywhere, so it is never lost.
 */
export function inNotebookScope(
  sourceNotebookIds: ReadonlyArray<string | null>,
  scope: NotebookScope | null,
): boolean {
  if (scope === null) return true;
  return (
    sourceNotebookIds.includes(scope.notebookId) ||
    !sourceNotebookIds.some((id) => id !== null && scope.liveNotebookIds.has(id))
  );
}
