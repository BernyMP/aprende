import type { EnvironmentThreadShell } from "@aprende/client-runtime/state/models";
import { ThreadId } from "@aprende/contracts";
import { describe, expect, it } from "vite-plus/test";

import { goalNext, goalNextLine, goalOnToday, goalsByRecency, weekRhythm } from "./today.logic";

const session = (id: string, usedAt: string | null, overrides: object = {}) =>
  ({
    id: ThreadId.make(id),
    environmentId: "env",
    projectId: "goal",
    archivedAt: null,
    deletedAt: null,
    lineage: { relationshipToParent: null, sideChat: false },
    createdAt: "2026-12-01T00:00:00.000Z",
    latestUserMessageAt: usedAt,
    ...overrides,
  }) as unknown as EnvironmentThreadShell;

const topic = (id: string, status: "todo" | "learned" | "known" = "todo") => ({
  id,
  title: id.toUpperCase(),
  status,
});

describe("goalsByRecency", () => {
  it("lists goals the learner has studied, the one touched last first", () => {
    const sessions: Record<string, ReadonlyArray<EnvironmentThreadShell>> = {
      older: [session("o", "2026-12-02T09:00:00.000Z")],
      // Its newest session was archived; the older one still counts.
      recent: [
        session("r1", "2026-12-05T09:00:00.000Z"),
        session("r2", "2026-12-09T09:00:00.000Z", { archivedAt: "2026-12-10T00:00:00.000Z" }),
      ],
      // A folder the app made by itself: a session nobody has typed in.
      untouched: [session("u", null)],
      sideChatOnly: [
        session("s", "2026-12-11T09:00:00.000Z", {
          lineage: { relationshipToParent: null, sideChat: true },
        }),
      ],
      empty: [],
    };
    expect(goalsByRecency(Object.keys(sessions), (goal) => sessions[goal] ?? [])).toEqual([
      "recent",
      "older",
    ]);
  });
});

describe("goalNext", () => {
  const next = (input: {
    topics?: ReadonlyArray<ReturnType<typeof topic>>;
    sessions?: ReadonlyArray<EnvironmentThreadShell>;
    links?: Record<string, string>;
  }) => {
    const step = goalNext({
      environmentId: "env",
      projectId: "goal",
      topics: (input.topics ?? []) as never,
      sessions: input.sessions ?? [],
      links: Object.entries(input.links ?? {}).map(([threadId, topicId]) => ({
        threadId,
        topicId,
      })) as never,
    });
    return step.kind === "resume"
      ? `resume ${step.session.id} on ${step.topic?.id ?? "no topic"}`
      : step.kind === "start"
        ? `start ${step.topic.id}`
        : step.kind;
  };
  const monday = session("mon", "2026-12-07T09:00:00.000Z");
  const tuesday = session("tue", "2026-12-08T09:00:00.000Z");

  it.each([
    ["nothing started", {}, "open"],
    [
      "no map yet: the session that is drawing it",
      { sessions: [monday, tuesday] },
      "resume tue on no topic",
    ],
    [
      "two topics in progress: the one touched last, not the first in the map",
      {
        topics: [topic("a"), topic("b"), topic("c")],
        sessions: [monday, tuesday],
        links: { mon: "a", tue: "b" },
      },
      "resume tue on b",
    ],
    [
      "the last session's topic is done: the next topic not begun",
      {
        topics: [topic("a", "learned"), topic("b")],
        sessions: [tuesday],
        links: { tue: "a" },
      },
      "start b",
    ],
    [
      "a map but no topic begun: the first session is the one in progress",
      {
        topics: [topic("a"), topic("b")],
        sessions: [
          session("first", "2026-12-07T09:00:00.000Z", { createdAt: "2026-12-07T08:00:00.000Z" }),
          session("later", "2026-12-08T09:00:00.000Z", { createdAt: "2026-12-08T08:00:00.000Z" }),
        ],
      },
      "resume first on no topic",
    ],
    [
      "a session on no topic after a topic was begun does not hide the next topic",
      {
        topics: [topic("a", "learned"), topic("b")],
        sessions: [monday, tuesday],
        links: { mon: "a" },
      },
      "start b",
    ],
    ["every topic done", { topics: [topic("a", "learned"), topic("b", "known")] }, "open"],
  ] as const)("with %s", (_name, input, expected) => {
    expect(next(input)).toBe(expected);
  });
});

describe("goalOnToday", () => {
  const now = Date.parse("2026-12-13T12:00:00.000Z");
  const yesterday = session("y", "2026-12-12T12:00:00.000Z");
  const failed = (lastErrorClass: string | null) =>
    session("f", "2026-12-12T12:00:00.000Z", { runtime: { status: "failed", lastErrorClass } });

  it.each([
    [
      "a goal with a map, untouched for months",
      true,
      [session("o", "2026-06-01T09:00:00.000Z")],
      true,
    ],
    ["a start from yesterday, map not drawn yet", false, [yesterday], true],
    [
      "a start the learner walked away from",
      false,
      [session("o", "2026-12-05T09:00:00.000Z")],
      false,
    ],
    ["a start whose tutor could not run", false, [failed("provider_unavailable")], false],
    ["a start waiting on usage to come back", false, [failed("usage_limit")], true],
    ["a folder with no session", false, [], false],
  ] as const)("%s", (_name, hasMap, sessions, expected) => {
    expect(goalOnToday({ hasMap, sessions }, now)).toBe(expected);
  });
});

describe("goalNextLine", () => {
  const start = { kind: "start", topic: topic("why position matters") } as never;

  it("names a warm-up of at most three ideas, never the backlog", () => {
    expect(goalNextLine(start, 0, true)).toBe("Next: WHY POSITION MATTERS");
    expect(goalNextLine(start, 1, true)).toBe("1 idea to warm up, then: WHY POSITION MATTERS");
    expect(goalNextLine(start, 37, true)).toBe("3 ideas to warm up, then: WHY POSITION MATTERS");
  });

  it("says the first session is still where the learner is, with or without a map", () => {
    const resume = { kind: "resume", session: session("s", null), topic: null } as never;
    expect(goalNextLine(resume, 0, true)).toBe("Where you left off: your first steps.");
    expect(goalNextLine(resume, 0, false)).toBe("Your first steps, and the map they draw.");
  });
});

describe("weekRhythm", () => {
  it("names each of the last seven days in the learner's own calendar, today last", () => {
    // Sunday 13 December 2026, local time.
    const days = weekRhythm([true, false, false, false, false, true, true], new Date(2026, 11, 13));
    expect(days.map((day) => day.weekday)).toEqual([
      "Mon",
      "Tue",
      "Wed",
      "Thu",
      "Fri",
      "Sat",
      "Sun",
    ]);
    expect(days.filter((day) => day.studied).map((day) => day.weekday)).toEqual([
      "Mon",
      "Sat",
      "Sun",
    ]);
    expect(days.map((day) => day.today)).toEqual([false, false, false, false, false, false, true]);
  });
});
