import { describe, expect, it } from "vite-plus/test";

import { learnerSearchSnippet } from "./ThreadSearchMatch.logic";

describe("learnerSearchSnippet", () => {
  it.each([
    [
      "[Answer to question q-12ab]\nQuestion: A left join returns how many rows?\nTheir answer: D) 4 rows\nResult: correct.",
      "Question: A left join returns how many rows? Your answer: D) 4 rows",
    ],
    [
      "p-36e4a665-c7b1-410b-8ac7-b01d0a182564: Types are erased at runtime",
      "Types are erased at runtime",
    ],
    [
      "A left join keeps every row of the left table.",
      "A left join keeps every row of the left table.",
    ],
  ])("reads %j as the learner's own words", (snippet, shown) => {
    expect(learnerSearchSnippet(snippet)).toBe(shown);
  });
});
