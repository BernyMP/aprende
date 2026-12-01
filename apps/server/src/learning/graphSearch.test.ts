import { describe, expect, it } from "@effect/vitest";

import { inNotebookScope, rankGraph } from "./graphSearch.ts";

const entry = (name: string, statement: string, createdAt: string) => ({
  name,
  statement,
  createdAt,
});

const graph = [
  entry("Ecuación cuadrática", "Una ecuación de grado dos.", "2026-01-01"),
  entry("Discriminant", "b² − 4ac says how many real roots a quadratic has.", "2026-01-02"),
  entry(
    "Quadratic formula",
    "x equals −b plus or minus the root of the discriminant.",
    "2026-01-03",
  ),
  entry("Roots", "Roots are where a polynomial is zero.", "2026-01-04"),
  entry("Naïve Bayes", "Treats features as independent given the class.", "2026-01-05"),
  entry("Double roots", "A root counted twice.", "2026-01-06"),
];

const names = (query: string, limit = 50) =>
  rankGraph(graph, query, limit).map((found) => found.name);

describe("rankGraph", () => {
  it.each([
    ["folds accents in the query", "ecuacion", ["Ecuación cuadrática"]],
    ["folds accents in the text", "naive", ["Naïve Bayes"]],
    ["folds case", "NAÏVE", ["Naïve Bayes"]],
    ["matches word prefixes", "quadr", ["Quadratic formula", "Discriminant"]],
    ["does not match inside a word", "riminant", []],
    ["matches any query word", "bayes ecuación", ["Ecuación cuadrática", "Naïve Bayes"]],
    // A name hit scores 2, a statement hit 1.
    [
      "weighs a name hit over a statement hit",
      "discriminant",
      ["Discriminant", "Quadratic formula"],
    ],
    // Name and statement (3), then name only (2), then statement only (1).
    ["adds name and statement hits", "roots", ["Roots", "Double roots", "Discriminant"]],
    // Three score 3; "Quadratic formula" matches both words, the other two only "root".
    [
      "breaks ties by words matched, then recency",
      "quadratic root",
      ["Quadratic formula", "Double roots", "Roots", "Discriminant"],
    ],
    [
      "ignores one-letter words beside longer ones",
      "x roots",
      ["Roots", "Double roots", "Discriminant"],
    ],
    ["keeps one-letter words when nothing else is asked", "x", ["Quadratic formula"]],
    [
      "lists the most recent for an empty query",
      "  ",
      [
        "Double roots",
        "Naïve Bayes",
        "Roots",
        "Quadratic formula",
        "Discriminant",
        "Ecuación cuadrática",
      ],
    ],
  ])("%s", (_, query, expected) => {
    expect(names(query)).toEqual(expected);
  });

  it("breaks equal scores by recency and limits after ranking", () => {
    const same = [
      entry("Older", "Limits", "2026-01-01"),
      entry("Newer", "Limits", "2026-01-02"),
      entry("Limits", "Best match, oldest.", "2025-01-01"),
    ];
    expect(rankGraph(same, "limits", 2).map((found) => found.name)).toEqual(["Limits", "Newer"]);
    expect(rankGraph(same, "", 2).map((found) => found.name)).toEqual(["Newer", "Older"]);
  });
});

describe("inNotebookScope", () => {
  const scope = { notebookId: "algebra", liveNotebookIds: new Set(["algebra", "spanish"]) };

  it.each([
    ["learned in this notebook", ["algebra"], true],
    ["learned in another notebook", ["spanish"], false],
    // A sameAs from a second notebook adds a source there; it belongs to both.
    ["learned in both", ["spanish", "algebra"], true],
    ["learned only outside notebooks", ["scratch"], true],
    ["learned in a deleted notebook", ["deleted"], true],
    ["with no known notebook", [null], true],
    ["with no source", [], true],
    ["learned in another notebook and outside notebooks", ["spanish", "scratch"], false],
  ] as const)("a proposition %s", (_, notebooks, expected) => {
    expect(inNotebookScope(notebooks, scope)).toBe(expected);
  });

  it("lets everything through without a scope", () => {
    expect(inNotebookScope(["spanish"], null)).toBe(true);
  });
});
