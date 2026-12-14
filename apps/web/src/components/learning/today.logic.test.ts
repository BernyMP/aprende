import type { EnvironmentThreadShell } from "@aprende/client-runtime/state/models";
import { ThreadId } from "@aprende/contracts";
import { describe, expect, it } from "vite-plus/test";

import {
  dueToday,
  goalHeadline,
  goalNext,
  goalNextLine,
  goalOnToday,
  goalsByRecency,
  lastStudiedLabel,
  weekRhythm,
} from "./today.logic";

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
      // Made on purpose with nothing to list yet: they count from when they were made.
      sideChatOnly: [
        session("s", "2026-12-11T09:00:00.000Z", {
          lineage: { relationshipToParent: null, sideChat: true },
        }),
      ],
      opened: [],
      allArchived: [
        session("a", "2026-12-12T09:00:00.000Z", { archivedAt: "2026-12-12T10:00:00.000Z" }),
      ],
    };
    const madeAt: Record<string, string> = {
      sideChatOnly: "2026-12-01T09:00:00.000Z",
      opened: "2026-12-04T09:00:00.000Z",
      allArchived: "2026-11-01T09:00:00.000Z",
    };
    expect(
      goalsByRecency(
        Object.keys(sessions),
        (goal) => sessions[goal] ?? [],
        (goal) => madeAt[goal] ?? "2026-01-01T00:00:00.000Z",
      ),
    ).toEqual(["recent", "opened", "older", "sideChatOnly", "allArchived"]);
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
    ["a goal opened as a folder, nothing begun", false, [], true],
    [
      "a goal whose sessions were all archived",
      false,
      [session("a", "2026-06-01T09:00:00.000Z", { archivedAt: "2026-06-02T09:00:00.000Z" })],
      true,
    ],
  ] as const)("%s", (_name, hasMap, sessions, expected) => {
    expect(goalOnToday({ hasMap, sessions }, now)).toBe(expected);
  });
});

describe("goalHeadline", () => {
  const topics = [topic("a", "learned"), topic("b"), topic("c")];
  const first = session("s", null);

  it.each([
    [
      "a topic in progress leads, with its place in the goal under it",
      { kind: "resume", session: first, topic: topics[1] },
      { kicker: "Pick up where you left off", title: "B", goal: "Chess", detail: "Topic 2 of 3" },
    ],
    [
      "a topic not begun is what comes next",
      { kind: "start", topic: topics[2] },
      { kicker: "Next up", title: "C", goal: "Chess", detail: "Topic 3 of 3" },
    ],
    [
      "the first session has no topic to name, so the goal leads",
      { kind: "resume", session: first, topic: null },
      {
        kicker: "Pick up where you left off",
        title: "Chess",
        goal: null,
        detail: "Where you left off: your first steps.",
      },
    ],
    [
      "nothing left to start",
      { kind: "open" },
      { kicker: "Up to date", title: "Chess", goal: null, detail: "Every topic is done." },
    ],
  ] as const)("%s", (_name, next, expected) => {
    expect(goalHeadline(next as never, "Chess", topics as never)).toEqual(expected);
  });

  it("speaks of the path before a goal has one", () => {
    const resume = { kind: "resume", session: first, topic: null } as never;
    expect(goalNextLine(resume, false)).toBe("Your first steps, and the path they build.");
  });
});

describe("dueToday", () => {
  const idea = (id: string) => ({ id, name: id, statement: "" });
  const entry = (
    projectId: string,
    due: number,
    batch: ReadonlyArray<string>,
    frontier?: ReadonlyArray<string>,
  ) => ({
    projectId,
    due,
    batch: batch.map(idea),
    ...(frontier === undefined ? {} : { frontier: frontier.map(idea) }),
  });
  const titles: Record<string, string> = { stats: "Statistics", js: "JavaScript", music: "Music" };
  const due = (notebooks: ReadonlyArray<ReturnType<typeof entry>>, loose = 0) => {
    const result = dueToday({ notebooks, loose: { due: loose } } as never, (id) => titles[id]);
    return { ideas: result.ideas.map((shown) => `${shown.goal}: ${shown.id}`), more: result.more };
  };

  it("offers at most three ideas, each goal's most faded in turn, and never the backlog", () => {
    expect(
      due([entry("stats", 30, ["s1", "s2", "s3", "s4"]), entry("js", 7, ["j1", "j2"])]),
    ).toEqual({ ideas: ["Statistics: s1", "JavaScript: j1", "Statistics: s2"], more: true });
  });

  it("prefers the ideas that refresh the ones under them, and shows an idea once", () => {
    expect(
      due([entry("stats", 3, ["s1", "s2", "s3"], ["top"]), entry("music", 1, [], ["top"])]),
    ).toEqual({ ideas: ["Statistics: top"], more: true });
  });

  it("leaves out ideas of a goal Today does not list", () => {
    expect(due([entry("gone", 2, ["g1", "g2"]), entry("js", 1, ["j1"])])).toEqual({
      ideas: ["JavaScript: j1"],
      more: true,
    });
    expect(due([entry("js", 2, ["j1", "j2"])])).toEqual({
      ideas: ["JavaScript: j1", "JavaScript: j2"],
      more: false,
    });
  });
});

describe("lastStudiedLabel", () => {
  it("names the day, and past a week the date, never how long the learner was away", () => {
    // Sunday 13 December 2026, local time.
    const today = new Date(2026, 11, 13, 21);
    const at = (day: number, hour: number) => new Date(2026, 11, day, hour).toISOString();
    expect(lastStudiedLabel(at(13, 1), today)).toBe("Today");
    expect(lastStudiedLabel(at(12, 23), today)).toBe("Yesterday");
    expect(lastStudiedLabel(at(9, 9), today)).toBe("Wednesday");
    expect(lastStudiedLabel(at(2, 9), today)).toBe("Dec 2");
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
