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
    // "root" is in four of the six, so only "quadratic" counts.
    ["ignores a word most entries have", "quadratic root", ["Quadratic formula", "Discriminant"]],
    // An entry named after a query word stays, however few of the words it matches.
    [
      "drops no entry named after a query word",
      "discriminant roots quadratic",
      ["Discriminant", "Quadratic formula", "Roots", "Double roots"],
    ],
    ["finds nothing for a query with no words", "???", []],
    [
      "ignores one-letter words beside longer ones",
      "x roots",
      ["Roots", "Double roots", "Discriminant"],
    ],
    ["keeps one-letter words when nothing else is asked", "x", ["Quadratic formula"]],
    ["matches a lone one-letter word only whole", "a", ["Double roots", "Roots", "Discriminant"]],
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

  it("breaks equal scores by words matched before recency", () => {
    const collections = [
      entry("Bags", "Like sets, but they keep duplicates.", "2026-01-01"),
      entry("Lists", "Ordered and indexed.", "2026-01-02"),
      entry("Sets", "Collections without repeats.", "2026-01-03"),
      entry("Maps", "Keys to values.", "2026-01-04"),
    ];
    expect(rankGraph(collections, "sets duplicates", 50).map((found) => found.name)).toEqual([
      "Bags",
      "Sets",
    ]);
  });

  const unrelated = [
    entry("Types are erased", "TypeScript types do not exist at runtime.", "2026-01-01"),
    entry("Literal types", "In TypeScript one value can be a type of its own.", "2026-01-02"),
    entry(
      "Structural typing",
      "A value fits an object type if it has the properties.",
      "2026-01-03",
    ),
    entry(
      "Management of vs in the cloud",
      "Management in the cloud is the portal you use; management of the cloud is the work.",
      "2026-01-04",
    ),
    entry(
      "Private cloud is CapEx",
      "A private cloud the company buys is a capital expense.",
      "2026-01-05",
    ),
    entry(
      "Serverless is PaaS-like",
      "With serverless the provider runs the servers.",
      "2026-01-06",
    ),
    entry(
      "Resource groups",
      "A resource group holds resources that share a lifecycle.",
      "2026-01-07",
    ),
    entry(
      "Shared responsibility",
      "In every cloud model the data depends on the customer.",
      "2026-01-08",
    ),
  ];

  it.each([
    ["the derivative of a product", []],
    ["la derivada de un producto", []],
    ["what is a closure", []],
    ["types in typescript", ["Literal types", "Types are erased"]],
    // "the" is in most entries; "cloud" finds three.
    [
      "the cloud",
      ["Private cloud is CapEx", "Management of vs in the cloud", "Shared responsibility"],
    ],
    // Entries matching under half as many words as the best drop out.
    ["resource group lifecycle typescript", ["Resource groups"]],
  ])("finds only what %s is about", (query, expected) => {
    expect(rankGraph(unrelated, query, 50).map((found) => found.name)).toEqual(expected);
  });

  it.each([
    [
      "a one-entry notebook",
      [entry("Closures capture variables", "A function keeps its scope alive.", "2026-01-01")],
      [
        ["javascript closures", ["Closures capture variables"]],
        ["closures in javascript", ["Closures capture variables"]],
      ],
    ],
    [
      "a two-entry notebook",
      [
        entry("Quadratic equations", "An equation whose highest power is two.", "2026-01-01"),
        entry(
          "Discriminant",
          "Its sign tells how many roots quadratic equations have.",
          "2026-01-02",
        ),
      ],
      [["solving quadratic equations", ["Quadratic equations", "Discriminant"]]],
    ],
    [
      "a notebook about one thing",
      [
        entry("Virtual machines", "Azure runs VMs; you manage the operating system.", "2026-01-01"),
        entry("Azure regions", "Azure groups datacenters into regions.", "2026-01-02"),
        entry("Azure Functions", "Azure runs code when a trigger fires.", "2026-01-03"),
      ],
      [["azure networking", ["Azure Functions", "Azure regions", "Virtual machines"]]],
    ],
    [
      "a graph where small words are everywhere",
      [
        entry("Derivative", "How fast a function changes.", "2026-01-01"),
        entry("Product rule", "The derivative of a product is f′g + fg′.", "2026-01-02"),
        entry(
          "Chain rule",
          "The derivative of a composition multiplies derivatives.",
          "2026-01-03",
        ),
        entry("Limits", "What a function approaches near a point.", "2026-01-04"),
        entry("Integral", "The area under a curve.", "2026-01-05"),
        entry("Continuity", "No jumps or holes in a graph.", "2026-01-06"),
        entry("Tangent line", "A line touching a curve at one point.", "2026-01-07"),
        entry("Quotient rule", "Divide carefully.", "2026-01-08"),
      ],
      [["the derivative of a product", ["Product rule", "Chain rule", "Derivative"]]],
    ],
    [
      "acronyms",
      [
        entry("VMs are IaaS", "You manage the operating system.", "2026-01-01"),
        entry("APIs", "Programs call each other through them.", "2026-01-02"),
        entry("Logs", "Records of what happened.", "2026-01-03"),
        entry("Sets", "Collections without repeats.", "2026-01-04"),
        entry("Azure regions", "A region is a set of datacenters.", "2026-01-05"),
      ],
      // With no longer word, short words start words as long ones do.
      [
        ["VM", ["VMs are IaaS"]],
        ["API", ["APIs"]],
        ["log", ["Logs"]],
        ["set", ["Sets", "Azure regions"]],
      ],
    ],
    [
      "short words beside longer ones",
      [
        entry("Scale units", "A VM grows in units.", "2026-01-01"),
        entry("Scale sets", "Many VMs grow together.", "2026-01-02"),
        entry("Regions", "Datacenters near each other.", "2026-01-03"),
        entry("Logs", "Records of what happened.", "2026-01-04"),
        entry("Queues", "Messages wait their turn.", "2026-01-05"),
      ],
      // "vm" matches only the whole word, so it ranks "Scale units" first but finds nothing alone.
      [["scale vm", ["Scale units", "Scale sets"]]],
    ],
    [
      "acronyms beside longer words",
      [
        entry("VMs are IaaS", "You manage the operating system.", "2026-01-01"),
        entry("Scale sets", "Many VMs grow together.", "2026-01-02"),
        entry("APIs", "Programs call each other through them.", "2026-01-03"),
        entry("Regions", "Datacenters near each other.", "2026-01-04"),
        entry("Management of the cloud", "What you do to keep it running.", "2026-01-05"),
        entry("Availability", "Use two copies or more.", "2026-01-06"),
        entry("S3 storage", "Object storage in the cloud.", "2026-01-07"),
        entry("EC2", "Rented servers.", "2026-01-08"),
        entry("USB", "A plug, and VMSS is a longer acronym.", "2026-01-09"),
      ],
      // Two or three capitals or digits, the first a capital, maybe a plural "s", is an acronym and
      // finds entries as a longer word does.
      [
        ["VM sizes", ["VMs are IaaS", "Scale sets"]],
        ["API gateway", ["APIs"]],
        ["what is a VM", ["VMs are IaaS", "Management of the cloud", "Scale sets"]],
        ["vm sizes", []],
        // An acronym matches as written, so "US" is not "use" and "OR" is not "or".
        // Nor is it the start of a longer acronym such as "USB" or "VMSS".
        ["US regions", ["Regions"]],
        ["IaaS OR PaaS", ["VMs are IaaS"]],
        ["VMs sizes", ["VMs are IaaS", "Scale sets"]],
        ["S3 buckets", ["S3 storage"]],
        ["EC2 pricing", ["EC2"]],
      ],
    ],
  ] as const)("finds what a query is about in %s", (_, graph, rows) => {
    for (const [query, expected] of rows)
      expect(
        rankGraph(graph, query, 50).map((found) => found.name),
        query,
      ).toEqual(expected);
  });

  it.each([
    // Vowel signs are combining marks, so a word must not split at them.
    ["हिन्दी", ["हिन्दी"]],
    // Chinese and Japanese write words together, so a word matches inside a longer run.
    ["方程", ["一元二次方程", "二次方程式"]],
  ])("matches %s in its own script", (query, expected) => {
    const scripts = [
      entry("हिन्दी", "भारत की एक भाषा।", "2026-01-01"),
      entry("गणित", "संख्याओं और नियमों का अध्ययन।", "2026-01-02"),
      entry("二次方程式", "二次の方程式。", "2026-01-03"),
      entry("一元二次方程", "含有一个未知数的方程。", "2026-01-04"),
    ];
    expect(rankGraph(scripts, query, 50).map((found) => found.name)).toEqual(expected);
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
