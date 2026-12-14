import { describe, expect, it } from "vite-plus/test";

import { goalOpening, goalTitle } from "./goalStart.logic";

describe("goalTitle", () => {
  it.each([
    ["how do transformers use attention?", "How do transformers use attention"],
    ["  I want to learn   SQL joins. ", "SQL joins"],
    ["I'd like to understand why interest rates move", "Why interest rates move"],
    ["teach me about organic mechanisms", "Organic mechanisms"],
    // "how to" is the subject, not the ask.
    ["I want to learn how to read sheet music", "How to read sheet music"],
    // Nothing but the ask: keep the words rather than an empty title.
    ["learn ", "Learn"],
    ["Linear algebra", "Linear algebra"],
  ])("titles %j as %j", (words, title) => {
    expect(goalTitle(words)).toBe(title);
  });

  it("cuts a long sentence at a word, inside what a goal's name may hold", () => {
    const title = goalTitle(
      "statistics I can use to read medical studies without being fooled by small samples",
    );
    expect(title).toBe("Statistics I can use to read medical studies without being…");
    expect(title.length).toBeLessThanOrEqual(61);
  });
});

describe("goalOpening", () => {
  it("sends the learner's words unchanged, and names their material only when there is some", () => {
    expect(goalOpening("  Organic chemistry,\nfor my exam in May ", [])).toBe(
      "Organic chemistry,\nfor my exam in May",
    );
    expect(goalOpening("Chapter 3", ["/notes/ch3.pdf", "https://example.com/a"])).toBe(
      "Chapter 3\n\nTeach me from my own material:\n- /notes/ch3.pdf\n- https://example.com/a",
    );
  });
});
