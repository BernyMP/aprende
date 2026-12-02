import { ProjectId, ThreadId, type LearningStudyToday } from "@aprende/contracts";
import { describe, expect, it } from "vite-plus/test";

import {
  buildPracticeMessage,
  defaultKeepId,
  defaultPracticeProjectId,
  includedIdeas,
  knowledgeSubject,
  propositionMatches,
  reviewDueLabel,
  reviewMinutes,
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
});

describe("the knowledge page's subject", () => {
  const subjects = [{ id: "algebra" }, { id: "chemistry" }];
  const session = (threadId: string, projectId: string) => ({
    threadId: ThreadId.make(threadId),
    projectId: ProjectId.make(projectId),
    title: "Lesson",
    createdAt: "2026-01-01T00:00:00.000Z",
  });

  it.each([
    ["algebra", "algebra"],
    // Archived, deleted or never taught here: every subject instead.
    ["history", null],
    [undefined, null],
  ])("%s in the URL keeps to %s", (requested, expected) => {
    expect(knowledgeSubject(requested, subjects)).toBe(expected);
  });

  it("keeps the ideas a session in the subject taught", () => {
    const sessions = [session("t-algebra", "algebra"), session("t-chemistry", "chemistry")];
    const idea = { sourceThreadIds: [ThreadId.make("t-algebra")] };
    expect(
      [null, "algebra", "chemistry"].map((subject) => taughtInSubject(idea, subject, sessions)),
    ).toEqual([true, true, false]);
  });
});

describe("includedIdeas", () => {
  it("lists what each idea took in, oldest merge first", () => {
    const included = includedIdeas([
      { id: "a", name: "Span", into: "keep" },
      { id: "b", name: "Spans", into: "other" },
      { id: "c", name: "Linear span", into: "keep" },
    ]);
    expect(included.get("keep")).toEqual([
      { id: "a", name: "Span" },
      { id: "c", name: "Linear span" },
    ]);
    expect(included.get("b")).toBeUndefined();
  });
});

describe("defaultKeepId", () => {
  it("keeps the idea recorded first", () => {
    expect(
      defaultKeepId([
        { id: "late", createdAt: "2026-02-01T00:00:00.000Z" },
        { id: "b", createdAt: "2026-01-01T00:00:00.000Z" },
        { id: "a", createdAt: "2026-01-01T00:00:00.000Z" },
      ]),
    ).toBe("a");
    expect(defaultKeepId([])).toBeNull();
  });
});
