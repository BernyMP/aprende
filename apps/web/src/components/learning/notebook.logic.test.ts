import { describe, expect, it } from "vite-plus/test";

import type { EnvironmentThreadShell } from "@aprende/client-runtime/state/models";
import { ThreadId } from "@aprende/contracts";

import {
  describeOutlineOp,
  examState,
  homeTopicPath,
  listedQuickQuestions,
  NEW_NOTEBOOK_MESSAGE,
  neighborPlacement,
  newNotebookOpening,
  nextTopic,
  notebookLessons,
  notebookNextStep,
  notebookToResume,
  reviewSummary,
  topicFreshness,
} from "./notebook.logic";

const topic = (id: string, status: "todo" | "learned" | "known" = "todo") => ({
  id,
  title: id.toUpperCase(),
  status,
});

describe("neighborPlacement", () => {
  const topics = [topic("a"), topic("b"), topic("c")];
  it.each([
    ["a", "up", undefined],
    ["b", "up", null],
    ["c", "up", "a"],
    ["a", "down", "b"],
    ["c", "down", undefined],
    ["gone", "down", undefined],
  ] as const)("moves %s %s after %s", (id, direction, after) => {
    expect(neighborPlacement(topics, id, direction)).toBe(after);
  });
});

describe("nextTopic", () => {
  it("continues the topic in progress before starting a new one", () => {
    const started = new Set(["c", "a"]);
    expect(nextTopic([topic("a", "learned"), topic("b"), topic("c")], started)?.id).toBe("c");
    expect(nextTopic([topic("a", "known"), topic("b")], started)?.id).toBe("b");
    expect(nextTopic([topic("a", "learned")], started)).toBeUndefined();
  });
});

describe("notebookNextStep", () => {
  const lesson = (id: string) => ({ id: ThreadId.make(id) }) as unknown as EnvironmentThreadShell;
  const step = (input: {
    topics?: ReadonlyArray<ReturnType<typeof topic>>;
    hasProposal?: boolean;
    lessons?: ReadonlyArray<string>;
    links?: Record<string, string>;
  }) => {
    const links = new Map(Object.entries(input.links ?? {}));
    const next = notebookNextStep({
      topics: input.topics ?? [],
      hasProposal: input.hasProposal ?? false,
      lessons: (input.lessons ?? []).map(lesson),
      topicOfLesson: links,
      startedTopicIds: new Set(links.values()),
    });
    return next.kind === "resume"
      ? `resume ${next.lesson.id}`
      : next.kind === "start"
        ? `start ${next.topic.id}`
        : next.kind;
  };

  it.each([
    ["nothing yet", {}, "firstLesson"],
    ["lessons but no topics", { lessons: ["new", "old"] }, "resume new"],
    ["suggested topics waiting", { hasProposal: true, lessons: ["new"] }, "review"],
    ["a topic not started", { topics: [topic("a", "learned"), topic("b")] }, "start b"],
    [
      "a topic in progress",
      { topics: [topic("a"), topic("b")], lessons: ["loose", "l-b"], links: { "l-b": "b" } },
      "resume l-b",
    ],
    ["every topic done", { topics: [topic("a", "learned"), topic("b", "known")] }, "done"],
  ] as const)("offers one next step with %s", (_name, input, expected) => {
    expect(step(input)).toBe(expected);
  });
});

describe("homeTopicPath", () => {
  it("puts known and learned topics behind the learner and marks only the next one", () => {
    const path = homeTopicPath(
      [topic("a", "learned"), topic("b", "known"), topic("c"), topic("d")],
      "c",
    );
    expect(path.map((entry) => entry.state)).toEqual(["done", "done", "now", "todo"]);
    expect(homeTopicPath([topic("a"), topic("b")], null).map((entry) => entry.state)).toEqual([
      "todo",
      "todo",
    ]);
  });
});

describe("notebookToResume", () => {
  it("skips notebooks with no lesson left to return to", () => {
    const thread = (overrides: Partial<EnvironmentThreadShell> = {}) =>
      ({
        archivedAt: null,
        deletedAt: null,
        lineage: { relationshipToParent: null, sideChat: false },
        ...overrides,
      }) as unknown as EnvironmentThreadShell;
    const threads: Record<string, ReadonlyArray<EnvironmentThreadShell>> = {
      empty: [],
      archived: [thread({ archivedAt: "2026-01-02T00:00:00.000Z" })],
      sideChatOnly: [thread({ lineage: { relationshipToParent: null, sideChat: true } as never })],
      studied: [thread({ deletedAt: "2026-01-02T00:00:00.000Z" }), thread()],
      older: [thread()],
    };
    const resume = (names: ReadonlyArray<string>) =>
      notebookToResume(names, (name) => threads[name] ?? []);
    expect(resume(["empty", "archived", "sideChatOnly", "studied", "older"])).toBe("studied");
    expect(resume(["empty", "archived", "sideChatOnly"])).toBeUndefined();
  });
});

describe("listedQuickQuestions", () => {
  it("lists the questions still in use, the one used last first", () => {
    const question = (id: string, overrides: Partial<EnvironmentThreadShell> = {}) =>
      ({
        id: ThreadId.make(id),
        projectId: "quick",
        archivedAt: null,
        deletedAt: null,
        lineage: { relationshipToParent: null, sideChat: false },
        settledOverride: null,
        latestUserMessageAt: null,
        createdAt: "2026-01-01T00:00:00.000Z",
        ...overrides,
      }) as unknown as EnvironmentThreadShell;
    const listed = listedQuickQuestions(
      [
        question("asked-first"),
        question("lesson", { projectId: "notebook" as never }),
        question("done", { settledOverride: "settled" }),
        question("archived", { archivedAt: "2026-01-02T00:00:00.000Z" }),
        question("used-last", { latestUserMessageAt: "2026-01-03T00:00:00.000Z" }),
        question("asked-later", { createdAt: "2026-01-02T00:00:00.000Z" }),
      ],
      (thread) => thread.projectId === "quick",
    );
    expect(listed.map((thread) => thread.id)).toEqual(["used-last", "asked-later", "asked-first"]);
  });
});

describe("describeOutlineOp", () => {
  it("names topics by title, and a topic that is gone as such", () => {
    const titles = new Map([["a", "Vectors"]]);
    expect(describeOutlineOp({ type: "add", title: "Spans", after: "a" }, titles)).toBe(
      "Add “Spans” after “Vectors”",
    );
    expect(describeOutlineOp({ type: "move", topicId: "x", after: null }, titles)).toBe(
      "Move a topic that is gone to the start",
    );
  });
});

describe("notebookLessons", () => {
  const thread = (id: string, overrides: Partial<EnvironmentThreadShell> = {}) =>
    ({
      environmentId: "env",
      id: ThreadId.make(id),
      projectId: "notebook",
      archivedAt: null,
      deletedAt: null,
      lineage: { relationshipToParent: null, sideChat: false },
      createdAt: `2026-01-0${id.length}T00:00:00.000Z`,
      ...overrides,
    }) as unknown as EnvironmentThreadShell;

  it("counts only listed lessons in this notebook that exist, newest first", () => {
    const { lessons, startedTopicIds } = notebookLessons(
      [
        thread("a"),
        thread("bb"),
        thread("side", { lineage: { relationshipToParent: null, sideChat: true } as never }),
        thread("elsewhere", { projectId: "other" as never }),
        thread("old", { archivedAt: "2026-01-02T00:00:00.000Z" }),
      ],
      {
        environmentId: "env",
        projectId: "notebook",
        links: [
          { threadId: ThreadId.make("a"), topicId: "t-1" },
          { threadId: ThreadId.make("side"), topicId: "t-2" },
          { threadId: ThreadId.make("never-started"), topicId: "t-3" },
        ],
      },
    );
    expect(lessons.map((entry) => entry.id)).toEqual(["bb", "a"]);
    expect([...startedTopicIds]).toEqual(["t-1"]);
  });
});

describe("newNotebookOpening", () => {
  it("opens with the learner's own words, exactly, and asks for a plain notebook without them", () => {
    const typed = "  Organic chemistry, for my\nexam in May  ";
    expect(newNotebookOpening(typed)).toBe(typed);
    for (const blank of [undefined, "", "  \n "]) {
      expect(newNotebookOpening(blank)).toBe(NEW_NOTEBOOK_MESSAGE);
    }
  });
});

describe("topicFreshness", () => {
  const review = (counts: { due?: number; fading?: number; untested?: number }) => ({
    topicId: "a",
    propositions: 4,
    due: 0,
    fading: 0,
    untested: 0,
    ...counts,
  });
  it.each([
    ["due", review({ due: 1, fading: 2, untested: 1 })],
    ["fading", review({ fading: 1, untested: 3 })],
    ["untested", review({ untested: 4 })],
    // One idea held well is enough to call the topic fresh until the rest fall due.
    ["fresh", review({ untested: 3 })],
    ["fresh", review({})],
  ] as const)("is %s", (freshness, topicReview) => {
    expect(topicFreshness(topicReview)).toBe(freshness);
  });

  it("says nothing for a topic with no recorded ideas", () => {
    expect(topicFreshness(undefined)).toBeNull();
    expect(topicFreshness({ ...review({}), propositions: 0 })).toBeNull();
  });

  it("counts topics, not ideas, for the header", () => {
    expect(
      reviewSummary([
        review({ due: 3 }),
        { ...review({ due: 1 }), topicId: "b" },
        { ...review({ fading: 2 }), topicId: "c" },
        { ...review({}), topicId: "d" },
      ]),
    ).toBe("2 topics due · 1 fading");
    expect(reviewSummary([review({ due: 1 })])).toBe("1 topic due");
    expect(reviewSummary([review({})])).toBeNull();
  });
});

describe("examState", () => {
  it.each([
    ["2026-12-18", { kind: "upcoming", daysLeft: 17 }],
    ["2026-12-02", { kind: "upcoming", daysLeft: 1 }],
    ["2026-12-01", { kind: "today" }],
    ["2026-11-30", { kind: "passed" }],
    // Across a daylight-saving change the count is still whole days.
    ["2027-04-01", { kind: "upcoming", daysLeft: 121 }],
  ] as const)("for an exam on %s", (examDate, state) => {
    expect(examState(examDate, "2026-12-01")).toEqual(state);
  });
});
