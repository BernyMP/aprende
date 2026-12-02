import { ProjectId, ThreadId, type LearningStudyToday } from "@aprende/contracts";
import { describe, expect, it } from "vite-plus/test";

import {
  buildPracticeMessage,
  defaultPracticeProjectId,
  propositionMatches,
  reviewDueLabel,
  reviewMinutes,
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
  const notebook = (id: string) => ({ id: ProjectId.make(id) });
  const idea = (id: string) => ({ id, name: id, statement: id });
  const study = (overrides: Partial<LearningStudyToday> = {}): LearningStudyToday => ({
    notebooks: [],
    loose: { due: 0 },
    secondsPerIdea: 90,
    studiedDays: 3,
    ...overrides,
  });

  it("shows nothing when nothing is due and no lesson is next, whatever was studied", () => {
    expect(todaysStudy(study(), [notebook("maths")], false)).toBeNull();
  });

  it("shows a next lesson alone", () => {
    expect(todaysStudy(study(), [notebook("maths")], true)).toEqual({ rows: [], otherDue: 0 });
  });

  it("orders rows as Home orders notebooks, and counts a notebook Home does not show as other", () => {
    const result = todaysStudy(
      study({
        notebooks: [
          { projectId: ProjectId.make("physics"), due: 2, batch: [idea("a"), idea("b")] },
          { projectId: ProjectId.make("archived"), due: 4, batch: [idea("c")] },
          { projectId: ProjectId.make("maths"), due: 1, batch: [idea("d")] },
        ],
        loose: { due: 3 },
      }),
      [notebook("maths"), notebook("music"), notebook("physics")],
      false,
    );
    expect(result?.rows.map((row) => [row.notebook.id, row.due])).toEqual([
      ["maths", 1],
      ["physics", 2],
    ]);
    expect(result?.otherDue).toBe(7);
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
