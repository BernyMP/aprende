import {
  ProjectId,
  ThreadId,
  type LearningProposition,
  type LearningReview,
  type LearningStudyToday,
} from "@aprende/contracts";
import { describe, expect, it } from "vite-plus/test";

import {
  buildPracticeMessage,
  defaultKeepId,
  defaultPracticeProjectId,
  frontierDueForReview,
  frontierReviewLabel,
  propositionMatches,
  reviewDueLabel,
  reviewMinutes,
  reviewSummary,
  studyTodayCounts,
  taughtInSubject,
  todaysStudy,
} from "./knowledge.logic";

describe("propositionMatches", () => {
  const proposition = {
    id: "p-1",
    name: "Ecuación cuadrática",
    statement: "Una ecuación de grado dos.",
    createdAt: "2026-01-01T00:00:00.000Z",
    sourceThreadIds: [],
  };

  it.each([
    ["ecuacion", true],
    ["CUADRÁTICA grado", true],
    ["drát", true],
    ["cuadrática tres", false],
  ])("%s → %s", (query, expected) => {
    expect(propositionMatches(proposition, query)).toBe(expected);
  });
});

describe("buildPracticeMessage", () => {
  it("asks for help on an idea already rated instead of starting another due review", () => {
    const text = buildPracticeMessage(
      [{ id: "p-1", name: "Quarter", statement: "Divide the whole by four." }],
      "repair",
    );
    expect(text).toContain("short worked example");
    expect(text).toContain("ask_question with purpose predict");
    expect(text).toContain("Wait for my answer");
    expect(text).toContain("compose mode");
    expect(text).not.toContain("due for review");
  });
  it("asks for a new decision on the recalled idea, with a hidden solution", () => {
    const message = buildPracticeMessage(
      [{ id: "p-1", name: "Base", statement: "Choose the whole." }],
      "apply",
    );
    expect(message).toContain("new situation");
    expect(message).toContain("pose_problem in compose mode");
    expect(message).toContain("Wait for my work");
    expect(message).toContain("- p-1: Base: Choose the whole.");
  });
  it("lists each proposition on one line by id, name and statement", () => {
    expect(
      buildPracticeMessage([
        { id: "p-1", name: "Edges", statement: "An edge points\nfrom prerequisite to dependent." },
        { id: "p-2", name: "Order", statement: "A valid order lists prerequisites first." },
      ]),
    ).toBe(
      [
        "Let's practice these propositions:",
        "",
        "- p-1: Edges: An edge points from prerequisite to dependent.",
        "- p-2: Order: A valid order lists prerequisites first.",
      ].join("\n"),
    );
  });
});

describe("defaultPracticeProjectId", () => {
  const session = (threadId: string, projectId: string, createdAt: string) => ({
    threadId: ThreadId.make(threadId),
    projectId: ProjectId.make(projectId),
    title: threadId,
    createdAt,
  });
  const sessions = [
    session("t-old", "maths", "2026-01-01T00:00:00.000Z"),
    session("t-new", "physics", "2026-03-01T00:00:00.000Z"),
    session("t-unrelated", "music", "2026-05-01T00:00:00.000Z"),
  ];

  it("picks the subject of the newest session that taught the selection", () => {
    expect(
      defaultPracticeProjectId(
        [
          { sourceThreadIds: [ThreadId.make("t-old")] },
          { sourceThreadIds: [ThreadId.make("t-new"), ThreadId.make("t-deleted")] },
        ],
        sessions,
      ),
    ).toBe("physics");
  });

  it("has no default when every source session is gone", () => {
    expect(
      defaultPracticeProjectId([{ sourceThreadIds: [ThreadId.make("t-deleted")] }], sessions),
    ).toBeNull();
  });
});

describe("todaysStudy", () => {
  const notebook = (id: string, title = id) => ({ id: ProjectId.make(id), title });
  const idea = (id: string) => ({ id, name: id, statement: id });
  const due = (projectId: string, count: number) => ({
    projectId: ProjectId.make(projectId),
    due: count,
    batch: [idea(`${projectId}-1`)],
  });
  const study = (overrides: Partial<LearningStudyToday> = {}): LearningStudyToday => ({
    notebooks: [],
    loose: { due: 0 },
    secondsPerIdea: 90,
    studiedDays: 3,
    ...overrides,
  });

  it("shows nothing when nothing is due, whatever was studied", () => {
    expect(todaysStudy(study(), [notebook("maths")])).toBeNull();
    // A notebook Home no longer lists has no row to show.
    expect(todaysStudy(study({ notebooks: [due("gone", 2)] }), [notebook("maths")])).toBeNull();
  });

  it("orders rows by how much is due, then by name, never by recency", () => {
    const result = todaysStudy(
      study({
        notebooks: [due("b", 2), due("a", 2), due("c", 5), due("z", 2), due("gone", 9)],
        loose: { due: 3 },
      }),
      [
        notebook("z", "Algebra"),
        notebook("a", "Physics"),
        notebook("b", "Algebra"),
        notebook("c", "Zoology"),
      ],
    );
    // Two notebooks with one name and count keep one order, whichever was studied last.
    expect(result?.rows.map((row) => [row.notebook.id, row.notebook.title, row.due])).toEqual([
      ["c", "Zoology", 5],
      ["b", "Algebra", 2],
      ["z", "Algebra", 2],
      ["a", "Physics", 2],
    ]);
    expect(result?.otherDue).toBe(3);
  });

  it("keeps counts but no ideas for the next first paint", () => {
    const kept = studyTodayCounts(study({ notebooks: [due("a", 2)], loose: { due: 3 } }));
    expect(kept.notebooks).toEqual([{ projectId: "a", due: 2, batch: [] }]);
    expect(JSON.stringify(kept)).not.toContain("a-1");
  });

  it("shows ideas apart from any notebook on their own", () => {
    expect(todaysStudy(study({ loose: { due: 29 } }), [])).toEqual({ rows: [], otherDue: 29 });
  });

  it("carries compressed frontier batches, counts, and covered totals", () => {
    const frontierEntry = {
      projectId: ProjectId.make("maths"),
      due: 17,
      batch: [idea("m-1"), idea("m-2")],
      frontier: [idea("m-root-1"), idea("m-root-2"), idea("m-root-3")],
      coveredByFrontier: 14,
    };
    const plainEntry = due("physics", 4);
    const result = todaysStudy(study({ notebooks: [frontierEntry, plainEntry] }), [
      notebook("maths", "Maths"),
      notebook("physics", "Physics"),
    ]);

    expect(result?.rows).toEqual([
      {
        notebook: notebook("maths", "Maths"),
        due: 17,
        batch: frontierEntry.batch,
        frontier: frontierEntry.frontier,
        frontierCount: 3,
        coveredByFrontier: 14,
      },
      {
        notebook: notebook("physics", "Physics"),
        due: 4,
        batch: plainEntry.batch,
        frontier: plainEntry.batch,
        frontierCount: 4,
        coveredByFrontier: 0,
      },
    ]);

    // First-paint cache drops frontier ideas too, while preserving counts without shifting copy.
    const cached = studyTodayCounts(study({ notebooks: [frontierEntry] }));
    expect(cached.notebooks).toEqual([
      { projectId: "maths", due: 17, batch: [], frontier: [], coveredByFrontier: 14 },
    ]);
    expect(JSON.stringify(cached)).not.toContain("m-root-1");
    expect(todaysStudy(cached, [notebook("maths", "Maths")])?.rows[0]).toMatchObject({
      frontier: [],
      frontierCount: 3,
      coveredByFrontier: 14,
    });
  });
});

describe("frontierReviewLabel", () => {
  it.each([
    {
      frontier: 3,
      covered: 14,
      due: 17,
      expected: "3 checks · refreshes 14 related ideas",
    },
    {
      frontier: 1,
      covered: 1,
      due: 2,
      expected: "1 check · refreshes 1 related idea",
    },
    {
      frontier: 1,
      covered: 5,
      due: 6,
      expected: "1 check · refreshes 5 related ideas",
    },
    {
      frontier: 2,
      covered: 1,
      due: 3,
      expected: "2 checks · refreshes 1 related idea",
    },
    { frontier: 4, covered: 0, due: 4, expected: "4 ideas to review" },
    { frontier: 0, covered: 4, due: 24, expected: "10 of 24 ideas to review" },
  ])("($frontier, $covered, $due) → $expected", ({ frontier, covered, due, expected }) => {
    expect(frontierReviewLabel(frontier, covered, due)).toBe(expected);
  });
});

describe("frontierDueForReview", () => {
  const prop = (id: string): LearningProposition =>
    ({
      id,
      name: id,
      statement: id,
      createdAt: "2026-01-01T00:00:00.000Z",
      sourceThreadIds: [],
    }) as unknown as LearningProposition;

  const review = (
    propositionId: string,
    retrievability: number,
    overrides: Partial<LearningReview> = {},
  ): LearningReview =>
    ({
      propositionId,
      dueAt: "2026-11-10T00:00:00.000Z",
      due: true,
      retrievability,
      lastReviewedAt: "2026-11-01T00:00:00.000Z",
      snoozedUntil: null,
      ...overrides,
    }) as unknown as LearningReview;

  it("returns only due frontier roots sorted by least retained", () => {
    const propositions = [prop("p-1"), prop("p-2"), prop("p-3"), prop("p-4")];
    const reviews = [
      review("p-1", 0.2, { isFrontier: false }),
      review("p-2", 0.7, { isFrontier: true, coversCount: 1 }),
      review("p-3", 0.4, { isFrontier: true, coversCount: 2 }),
      review("p-4", 0.1, { due: false, isFrontier: true }),
    ];

    expect(frontierDueForReview(propositions, reviews).map((entry) => entry.id)).toEqual([
      "p-3",
      "p-2",
    ]);
  });

  it("falls back to all due propositions when no reviews carry isFrontier", () => {
    const propositions = [prop("p-1"), prop("p-2")];
    const reviews = [review("p-1", 0.8), review("p-2", 0.3)];

    expect(frontierDueForReview(propositions, reviews).map((entry) => entry.id)).toEqual([
      "p-2",
      "p-1",
    ]);
  });
});

describe("review estimate", () => {
  it.each([
    { due: 1, label: "1 idea to review", minutes: 2 },
    { due: 3, label: "3 ideas to review", minutes: 5 },
    { due: 10, label: "10 ideas to review", minutes: 15 },
    // One session takes ten, so the estimate does too.
    { due: 24, label: "10 of 24 ideas to review", minutes: 15 },
  ])("$due due at 90 s each: $label, about $minutes min", ({ due, label, minutes }) => {
    expect(reviewDueLabel(due)).toBe(label);
    expect(reviewMinutes(due, 90)).toBe(minutes);
  });

  it("rounds up to a whole minute, and says at least one", () => {
    expect(reviewMinutes(1, 30)).toBe(1);
    expect(reviewMinutes(3, 30)).toBe(2);
  });

  it("sums a finished review from one set of grades: asked plus related is reviewed", () => {
    const grade = (propositionId: string, grade: "missed" | "shaky" | "solid" | "instant") => ({
      propositionId,
      grade,
    });
    // p2 was also asked, and r1 is behind two cards: each idea counts once.
    expect(
      reviewSummary(
        [grade("p1", "solid"), grade("p2", "instant"), grade("p3", "shaky")],
        ["r1", "r2", "p2", "r1", "r3"],
      ),
    ).toEqual({ recalled: 3, clean: 2, needsRepair: 1, related: 3, reviewed: 6 });
  });
});

describe("the knowledge page's subject", () => {
  const session = (threadId: string, projectId: string) => ({
    threadId: ThreadId.make(threadId),
    projectId: ProjectId.make(projectId),
    title: "Lesson",
    createdAt: "2026-01-01T00:00:00.000Z",
  });

  it("keeps the ideas a session in the subject taught", () => {
    const sessions = new Map(
      [session("t-algebra", "algebra"), session("t-chemistry", "chemistry")].map((item) => [
        item.threadId,
        item,
      ]),
    );
    const idea = { sourceThreadIds: [ThreadId.make("t-algebra")] };
    expect(
      [null, "algebra", "chemistry"].map((subject) => taughtInSubject(idea, subject, sessions)),
    ).toEqual([false, true, false]);
    expect(taughtInSubject({ sourceThreadIds: [ThreadId.make("missing")] }, null, sessions)).toBe(
      true,
    );
  });
});

describe("defaultKeepId", () => {
  it("keeps the idea recorded first, and the first listed of those recorded together", () => {
    expect(
      defaultKeepId([
        { id: "late", createdAt: "2026-02-01T00:00:00.000Z" },
        { id: "b", createdAt: "2026-01-01T00:00:00.000Z" },
        { id: "a", createdAt: "2026-01-01T00:00:00.000Z" },
      ]),
    ).toBe("b");
    expect(defaultKeepId([])).toBeNull();
  });
});
