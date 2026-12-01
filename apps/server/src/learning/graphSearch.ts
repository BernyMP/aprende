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

/** One-letter words ("a", "y") say little, so they count only when nothing else is asked. */
const queryWords = (query: string) => {
  const all = [...new Set(words(query))];
  const longer = all.filter((word) => Array.from(word).length > 1);
  return longer.length > 0 ? longer : all;
};

const isShort = (word: string) => !UNSPACED.test(word) && Array.from(word).length < 4;

/** A word starts a field word; beside longer words a short one ("de", "the") must be whole. */
const matcher = (word: string, wholeIfShort: boolean): ((fieldWord: string) => boolean) => {
  if (UNSPACED.test(word)) return (fieldWord) => fieldWord.includes(word);
  if (wholeIfShort && isShort(word)) return (fieldWord) => fieldWord === word;
  return (fieldWord) => fieldWord.startsWith(word);
};

/**
 * Best first: a query word in the name scores 2, in the statement 1, then words matched, then
 * newest. Beside longer words a short one only ranks what they found, and one in over half the
 * entries counts only when the rest find nothing. Entries matching under half the best's longer
 * words drop out, unless one is in their name.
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
  }));
  const asked = queryWords(query);
  const hasLong = asked.some((word) => !isShort(word));
  const scoredWords = asked.map((word) => {
    const matches = matcher(word, hasLong);
    const hits = fields.map(({ name, statement }) => ({
      inName: name.some(matches),
      inStatement: statement.some(matches),
    }));
    const found = hits.filter((hit) => hit.inName || hit.inStatement).length;
    return { anchor: !hasLong || !isShort(word), hits, common: found * 2 > fields.length };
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
