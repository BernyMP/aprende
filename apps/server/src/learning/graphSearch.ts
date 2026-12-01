import { foldSearchQuery } from "@aprende/shared/paletteSearch";

interface Searchable {
  readonly name: string;
  readonly statement: string;
  readonly createdAt: string;
}

const NOT_A_WORD = /[^\p{L}\p{N}]+/u;

/** Case- and accent-folded words, so "ecuacion" finds "Ecuación". */
const words = (text: string) =>
  foldSearchQuery(text)
    .split(NOT_A_WORD)
    .filter((word) => word.length > 0);

/** One-letter words prefix too much ("a", "y"), so they count only when nothing else is asked. */
const queryWords = (query: string) => {
  const all = [...new Set(words(query))];
  const longer = all.filter((word) => Array.from(word).length > 1);
  return longer.length > 0 ? longer : all;
};

const anyStartsWith = (fieldWords: ReadonlyArray<string>, word: string) =>
  fieldWords.some((fieldWord) => fieldWord.startsWith(word));

/**
 * Entries where some field word starts with some query word, best first: a query word in the
 * name scores 2 and in the statement 1, then more query words matched, then newest. An empty
 * query lists the newest.
 */
export function rankGraph<T extends Searchable>(
  entries: ReadonlyArray<T>,
  query: string,
  limit: number,
): Array<T> {
  const newestFirst = entries.toSorted((left, right) =>
    right.createdAt.localeCompare(left.createdAt),
  );
  const asked = queryWords(query);
  if (asked.length === 0) return newestFirst.slice(0, limit);
  return newestFirst
    .flatMap((entry) => {
      const name = words(entry.name);
      const statement = words(entry.statement);
      let weight = 0;
      let matched = 0;
      for (const word of asked) {
        const inName = anyStartsWith(name, word);
        const inStatement = anyStartsWith(statement, word);
        weight += (inName ? 2 : 0) + (inStatement ? 1 : 0);
        if (inName || inStatement) matched += 1;
      }
      return matched === 0 ? [] : [{ entry, weight, matched }];
    })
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
