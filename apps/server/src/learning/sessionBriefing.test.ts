import { describe, expect, it } from "@effect/vitest";

import { BRIEFING_MAX_BYTES, type BriefingInput, sessionBriefing } from "./sessionBriefing.ts";

const topics: BriefingInput["topics"] = [
  { id: "t-vectors", title: "Vectors and spans", status: "known", lessons: 0 },
  { id: "t-maps", title: "Matrices as linear maps", status: "learned", lessons: 2 },
  { id: "t-eigen", title: "Eigenvectors", status: "todo", lessons: 2 },
  { id: "t-diag", title: "Diagonalization", status: "todo", lessons: 0 },
];

const proposition = (
  id: string,
  overrides: Partial<BriefingInput["propositions"][number]> = {},
): BriefingInput["propositions"][number] => ({
  id,
  name: `Idea ${id}`,
  createdAt: "2026-11-20T10:00:00.000Z",
  topicIndexes: [],
  retrievability: 0.97,
  retention: 0.9,
  due: false,
  reviewed: true,
  ...overrides,
});

const base: BriefingInput = {
  notebook: "Linear algebra",
  topics,
  lessonTopicId: "t-eigen",
  goal: {},
  today: "2026-12-01",
  assessments: [],
  propositions: [],
  misconceptions: [],
};

const bytes = (text: string) => Buffer.byteLength(text, "utf8");

describe("sessionBriefing", () => {
  it("states position, goal, last starting point, what they hold, what fades, and what recurs", () => {
    const briefing = sessionBriefing({
      ...base,
      goal: { goalKind: "exam", goalText: "Pass the final", examDate: "2026-12-18" },
      assessments: [
        {
          threadId: "th-old",
          topicId: "t-maps",
          updatedAt: "2026-11-10T09:00:00.000Z",
          strands: [{ name: "Composition", breaksAt: "order of composition" }],
        },
        {
          threadId: "th-eigen",
          topicId: "t-eigen",
          updatedAt: "2026-11-28T09:00:00.000Z",
          strands: [
            { name: "Matrix-vector product", solid: "computes it", breaksAt: "None" },
            {
              name: "Determinants",
              breaksAt: "det(A - λI) as a polynomial",
              misconceptions: "thinks det is linear",
            },
          ],
        },
      ],
      propositions: [
        proposition("p-other", { topicIndexes: [3], retrievability: 0.5 }),
        proposition("p-span", { topicIndexes: [0], retrievability: 0.8, due: true }),
        proposition("p-map", { topicIndexes: [1], retrievability: 0.85 }),
        proposition("p-eigen", { topicIndexes: [2], retrievability: 0.99, reviewed: false }),
      ],
      misconceptions: [
        { key: "p-map", label: "Matrix as a map", threadId: "a", text: "old", at: "2026-11-01" },
        {
          key: "p-map",
          label: "Matrix as a map",
          threadId: "b",
          text: "AB = BA",
          at: "2026-11-20",
        },
        { key: "p-span", label: "Span", threadId: "a", text: "once only", at: "2026-11-02" },
      ],
    });
    expect(briefing).toBe(
      [
        "Briefing from earlier sessions in the “Linear algebra” notebook:",
        "Topic 3 of 4: “Eigenvectors” (to do, 1 earlier lesson).",
        "Before it: “Vectors and spans” (known, not checked), “Matrices as linear maps” (learned).",
        "Next: “Diagonalization”.",
        "Goal: Pass the final (after an exam).",
        "Exam on 2026-12-18, in 17 days.",
        "Last starting point measured (2026-11-28, “Eigenvectors”):",
        "- “Determinants”: breaks at det(A - λI) as a polynomial; misconception: thinks det is linear.",
        "Recorded in this notebook, most relevant first:",
        "- “Idea p-eigen” (p-eigen), never reviewed",
        "- “Idea p-map” (p-map)",
        "- “Idea p-span” (p-span), due",
        "- “Idea p-other” (p-other)",
        "Fading prerequisites this topic builds on. Make your first measure question ask them to recall one, without restating it first; repair a miss before teaching:",
        "- “Idea p-span” (p-span)",
        "- “Idea p-map” (p-map)",
        "Misconceptions seen in more than one session:",
        "- “Matrix as a map”, 2 sessions: AB = BA",
        "This is no substitute for measuring: it is what was recorded, not what they hold today. Measure as usual before you teach; known and learned topics are claims, not checks.",
      ].join("\n"),
    );
  });

  it.each([
    { examDate: "2026-12-01", line: "Exam today (2026-12-01)." },
    { examDate: "2026-12-02", line: "Exam on 2026-12-02, in 1 day." },
    { examDate: "2026-11-30", line: "Exam passed (2026-11-30)." },
  ])("says $line", ({ examDate, line }) => {
    expect(sessionBriefing({ ...base, goal: { examDate } }).split("\n")).toContain(line);
  });

  it("falls back to the notebook's latest starting point, and a lesson on no topic warms up anything", () => {
    const briefing = sessionBriefing({
      ...base,
      lessonTopicId: null,
      assessments: [
        {
          threadId: "th",
          topicId: null,
          updatedAt: "2026-11-02T00:00:00.000Z",
          strands: [{ name: "Spans", misconceptions: "a span is a line" }],
        },
      ],
      propositions: [proposition("p-x", { topicIndexes: [3], due: true, retrievability: 0.7 })],
    });
    expect(briefing).toContain("This lesson is on no outline topic. The outline has 4 topics.");
    expect(briefing).toContain("Last starting point measured (2026-11-02):");
    expect(briefing).toContain("Fading prerequisites this topic builds on.");
  });

  it("does not offer a later topic's ideas as prerequisites", () => {
    const briefing = sessionBriefing({
      ...base,
      propositions: [proposition("p-later", { topicIndexes: [3], due: true })],
    });
    expect(briefing).toContain("- “Idea p-later” (p-later), due");
    expect(briefing).not.toContain("Fading prerequisites");
  });

  describe("at its cap", () => {
    // Four-byte characters in every free-text field, and every list at its longest.
    const wide = "𝔸".repeat(300);
    const worst: BriefingInput = {
      notebook: wide,
      topics: Array.from({ length: 12 }, (_, index) => ({
        id: `t-${index}`,
        title: `${index} ${wide}`,
        status: "known" as const,
        lessons: 99,
      })),
      lessonTopicId: "t-6",
      goal: { goalKind: "understanding", goalText: wide.slice(0, 200), examDate: "2026-12-30" },
      today: "2026-12-01",
      assessments: Array.from({ length: 5 }, (_, index) => ({
        threadId: `th-${index}`,
        topicId: "t-6",
        updatedAt: `2026-11-0${index + 1}T00:00:00.000Z`,
        strands: Array.from({ length: 6 }, (_, strand) => ({
          name: `${strand} ${wide}`,
          breaksAt: wide,
          misconceptions: wide,
        })),
      })),
      propositions: Array.from({ length: 40 }, (_, index) =>
        proposition(`p-${String(index).padStart(36, "0")}`, {
          name: wide,
          topicIndexes: [index % 7],
          due: true,
          retrievability: index / 100,
        }),
      ),
      misconceptions: Array.from({ length: 20 }, (_, index) => ({
        key: `k-${index % 5}`,
        label: wide,
        threadId: `th-${index}`,
        text: wide,
        at: `2026-11-${String(10 + index).padStart(2, "0")}`,
      })),
    };

    it("stays within its byte cap, whole lines only", () => {
      const briefing = sessionBriefing(worst);
      expect(bytes(briefing)).toBeLessThanOrEqual(BRIEFING_MAX_BYTES);
      expect(briefing.split("\n").at(-1)).toMatch(/^This is no substitute for measuring/);
      expect(briefing).toContain("Topic 7 of 12:");
      for (const line of briefing.split("\n")) expect(line.endsWith("\uD835")).toBe(false);
    });

    it("drops the lowest sections first, line by line, never a heading alone", () => {
      const lines = sessionBriefing(worst).split("\n");
      expect(lines.some((line) => line.startsWith("Goal:"))).toBe(true);
      expect(lines.some((line) => line.startsWith("Misconceptions seen"))).toBe(false);
      expect(lines.some((line) => line.startsWith("Fading prerequisites"))).toBe(false);
      for (const heading of ["Last starting point", "Recorded in this notebook"]) {
        const at = lines.findIndex((line) => line.startsWith(heading));
        if (at !== -1) expect(lines[at + 1]).toMatch(/^- /);
      }
    });

    it("comes out the same for the same input", () => {
      const shuffled = {
        ...worst,
        propositions: worst.propositions.toReversed(),
        misconceptions: worst.misconceptions.toReversed(),
        assessments: worst.assessments.toReversed(),
      };
      expect(sessionBriefing(shuffled)).toBe(sessionBriefing(worst));
    });
  });

  it("keeps everything when it fits", () => {
    const briefing = sessionBriefing({
      ...base,
      propositions: Array.from({ length: 10 }, (_, index) =>
        proposition(`p-${index}`, {
          topicIndexes: [1],
          due: index < 6,
          retrievability: index / 10,
        }),
      ),
    });
    expect(briefing.match(/^- /gm)).toHaveLength(8 + 5);
    expect(bytes(briefing)).toBeLessThanOrEqual(BRIEFING_MAX_BYTES);
  });
});
