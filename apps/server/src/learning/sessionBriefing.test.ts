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
  freshness: "fresh",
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

const brief = (input: BriefingInput) => sessionBriefing(input) ?? "";

describe("sessionBriefing", () => {
  it("is not given when nothing is recorded, since the outline already shows where the lesson sits", () => {
    expect(sessionBriefing(base)).toBeUndefined();
    expect(sessionBriefing({ ...base, goal: { examDate: "2026-12-18" } })).toBeDefined();
  });

  it("states position, goal, last starting point, what they hold, what fades, and what recurs", () => {
    const briefing = brief({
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
        proposition("p-span", { topicIndexes: [0], retrievability: 0.8, freshness: "due" }),
        proposition("p-map", { topicIndexes: [1], retrievability: 0.85, freshness: "fading" }),
        proposition("p-eigen", { topicIndexes: [2], retrievability: 0.99, freshness: "untested" }),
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
        "Before it: “Vectors and spans” (known, not checked), “Matrices as linear maps” (learned)",
        "Next: “Diagonalization”",
        "Goal (exam preparation): “Pass the final”",
        "Exam on 2026-12-18, in 17 days.",
        "Last starting point measured (2026-11-28, “Eigenvectors”):",
        "- “Determinants”: breaks at “det(A - λI) as a polynomial”; misconception: “thinks det is linear”",
        "Fading prerequisites this topic builds on. Make your first measure question ask them to recall one, without restating it first; repair a miss before teaching:",
        "- “Idea p-span”",
        "- “Idea p-map”",
        "Misconceptions seen in more than one session:",
        "- “Matrix as a map”, 2 sessions: “AB = BA”",
        "Also recorded in this notebook, most relevant first:",
        "- “Idea p-eigen”, never reviewed",
        "- “Idea p-other”",
        "This is no substitute for measuring: it is what was recorded, not what they hold today. Measure as usual before you teach; known and learned topics are claims, not checks.",
      ].join("\n"),
    );
    // A to-do topic with lessons reads as the notebook page shows it.
    expect(
      brief({
        ...base,
        goal: { goalText: "Pass the final" },
        topics: topics.map((topic) =>
          topic.id === "t-maps" ? { ...topic, status: "todo" as const } : topic,
        ),
      }),
    ).toContain("“Matrices as linear maps” (in progress)");
  });

  it.each([
    { examDate: "2026-12-01", line: "Exam today (2026-12-01)." },
    { examDate: "2026-12-02", line: "Exam on 2026-12-02, in 1 day." },
    { examDate: "2026-11-30", line: "Exam passed (2026-11-30)." },
  ])("says $line", ({ examDate, line }) => {
    expect(brief({ ...base, goal: { examDate } }).split("\n")).toContain(line);
  });

  it("falls back to the notebook's latest starting point, and a lesson on no topic warms up anything", () => {
    const briefing = brief({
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
      propositions: [
        proposition("p-x", { topicIndexes: [3], freshness: "due", retrievability: 0.7 }),
      ],
    });
    expect(briefing).toContain("This lesson is on no outline topic. The outline has 4 topics.");
    expect(briefing).toContain("Last starting point measured (2026-11-02):");
    expect(briefing).toContain("Fading ideas from this notebook.");
    expect(briefing).not.toContain("this topic builds on");
  });

  it("does not offer a later topic's ideas as prerequisites", () => {
    const briefing = brief({
      ...base,
      propositions: [proposition("p-later", { topicIndexes: [3], freshness: "due" })],
    });
    expect(briefing).toContain("- “Idea p-later”, due");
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
          freshness: "due",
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
      const briefing = brief(worst);
      expect(bytes(briefing)).toBeLessThanOrEqual(BRIEFING_MAX_BYTES);
      expect(briefing.split("\n").at(-1)).toMatch(/^This is no substitute for measuring/);
      expect(briefing).toContain("Topic 7 of 12:");
      for (const line of briefing.split("\n")) expect(line.endsWith("\uD835")).toBe(false);
    });

    it("drops the lowest sections first, line by line, never a heading alone", () => {
      const lines = brief(worst).split("\n");
      expect(lines.some((line) => line.startsWith("Goal ("))).toBe(true);
      expect(lines.some((line) => line.startsWith("Also recorded"))).toBe(false);
      for (const heading of [
        "Last starting point",
        "Fading prerequisites",
        "Misconceptions seen",
      ]) {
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
      expect(brief(shuffled)).toBe(brief(worst));
    });
  });

  it("keeps everything when it fits", () => {
    const briefing = brief({
      ...base,
      propositions: Array.from({ length: 14 }, (_, index) =>
        proposition(`p-${index}`, {
          topicIndexes: [1],
          freshness: index < 6 ? "fading" : "fresh",
          retrievability: index / 14,
        }),
      ),
    });
    // Five to warm up, then eight more, each idea once.
    expect(briefing.match(/^- /gm)).toHaveLength(5 + 8);
    expect(new Set(briefing.match(/^- .*$/gm)).size).toBe(13);
    expect(bytes(briefing)).toBeLessThanOrEqual(BRIEFING_MAX_BYTES);
  });

  it("keeps the warm-up and the guard under the cap with a full record from real sessions", () => {
    const names = [
      "Shared responsibility: the customer always owns data and identities",
      "IaaS gives you VMs; you patch the OS yourself",
      "PaaS runs your app; Azure patches the platform underneath",
      "SaaS is finished software you configure, like Microsoft 365",
      "Consumption-based pricing: pay for what you use, no upfront cost",
      "Elasticity scales automatically with demand; scalability is the capacity to grow",
      "A region is a set of datacenters within a latency perimeter",
      "Availability zones are separate datacenters inside one region",
      "Region pairs replicate across at least 300 miles for disaster recovery",
      "Resource groups hold resources that share a lifecycle",
      "Subscriptions are billing and access boundaries",
      "Management groups apply policy across subscriptions",
    ];
    const id = (index: number) => `p-${String(index).padStart(8, "0")}-0000-4000-8000-000000000000`;
    const record: BriefingInput = {
      notebook: "AZ-900",
      topics: [
        { id: "t-1", title: "Cloud concepts and service models", status: "learned", lessons: 2 },
        {
          id: "t-2",
          title: "Resiliency: regions, zones and region pairs",
          status: "learned",
          lessons: 1,
        },
        { id: "t-3", title: "Core Azure architecture", status: "todo", lessons: 2 },
        { id: "t-4", title: "Compute and networking services", status: "todo", lessons: 0 },
      ],
      lessonTopicId: "t-3",
      goal: { goalKind: "exam", goalText: "Pass AZ-900 on the first try", examDate: "2026-12-18" },
      today: "2026-12-01",
      assessments: [
        {
          threadId: "th-arch",
          topicId: "t-3",
          updatedAt: "2026-11-28T09:00:00.000Z",
          strands: [
            {
              name: "Service models",
              breaksAt: "telling PaaS from SaaS in tricky examples like Azure SQL Database.",
              misconceptions: "thinks PaaS means no configuration at all",
            },
            {
              name: "Resource hierarchy",
              breaksAt:
                "where policy applies: management group vs subscription (e.g. private cloud tenants).",
            },
          ],
        },
      ],
      propositions: names.map((name, index) =>
        proposition(id(index), {
          name,
          topicIndexes: [index < 6 ? 0 : index < 9 ? 1 : 2],
          retrievability: index < 5 ? 0.7 + index / 100 : 0.97,
          freshness: index < 5 ? "fading" : "fresh",
        }),
      ),
      misconceptions: [
        {
          key: id(1),
          label: names[1]!,
          threadId: "a",
          text: "Azure patches IaaS VMs",
          at: "2026-11-03",
        },
        {
          key: id(1),
          label: names[1]!,
          threadId: "b",
          text: "Azure patches the VM's OS",
          at: "2026-11-20",
        },
      ],
    };
    const briefing = brief(record);
    const lines = briefing.split("\n");
    expect(bytes(briefing)).toBeLessThanOrEqual(BRIEFING_MAX_BYTES);
    expect(lines.at(-1)).toMatch(/^This is no substitute for measuring/);
    const warmUp = lines.findIndex((line) => line.startsWith("Fading prerequisites"));
    expect(lines.slice(warmUp + 1, warmUp + 6)).toEqual(
      names.slice(0, 5).map((name) => `- “${name}”`),
    );
    expect(briefing).toContain("Goal (exam preparation): “Pass AZ-900 on the first try”");
    expect(briefing).toContain("Exam on 2026-12-18, in 17 days.");
    expect(briefing).toContain("- “Service models”: breaks at");
    expect(briefing).toContain("- “Resource hierarchy”: breaks at");
    // Each idea once: a fading one is not listed again with the rest.
    for (const name of names)
      expect(
        lines.filter((line) => line.startsWith(`- “${name}”`) && !line.includes(" sessions: "))
          .length,
      ).toBeLessThanOrEqual(1);
  });

  it("clips long text at a word, quotes free text, and never doubles a period", () => {
    const longTitle = `${"Cloud concepts and service models ".repeat(4)}end`;
    const briefing = brief({
      ...base,
      topics: [{ id: "t-long", title: longTitle, status: "todo", lessons: 1 }],
      lessonTopicId: "t-long",
      goal: { goalText: "Pass the “real” exam." },
      assessments: [
        {
          threadId: "th",
          topicId: "t-long",
          updatedAt: "2026-11-02T00:00:00.000Z",
          strands: [{ name: "Models", breaksAt: "tricky SaaS/PaaS examples." }],
        },
      ],
    });
    expect(briefing).toContain(
      "Topic 1 of 1: “Cloud concepts and service models Cloud concepts and service models Cloud concepts and service…” (to do,",
    );
    expect(briefing).toContain("Goal: “Pass the 'real' exam.”");
    expect(briefing).toContain("- “Models”: breaks at “tricky SaaS/PaaS examples.”");
    expect(briefing).not.toMatch(/\.\.|…\./);
  });
});
