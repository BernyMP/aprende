import { describe, expect, it } from "@effect/vitest";
import * as DateTime from "effect/DateTime";

import { assignDueToNotebooks, secondsPerIdea, studiedDays, studiedWeek } from "./studyToday.ts";

const MINUTE = 60_000;

describe("seconds per idea", () => {
  const problems = (minutes: ReadonlyArray<number>, ideas = 1) =>
    minutes.map((value) => ({ durationMs: value * MINUTE, ideas }));

  it.each([
    { name: "falls back to 90 s with fewer than 5 problems", minutes: [1, 2, 3, 4], seconds: 90 },
    { name: "takes the median", minutes: [1, 1, 2, 4, 10], seconds: 120 },
    { name: "averages the middle two of an even count", minutes: [1, 1, 2, 3, 5, 6], seconds: 150 },
    {
      name: "ignores problems over 15 minutes, a card left open",
      minutes: [2, 2, 2, 2, 2, 16, 40, 90],
      seconds: 120,
    },
    {
      name: "falls back when ignoring the long ones leaves fewer than 5",
      minutes: [2, 2, 2, 2, 20],
      seconds: 90,
    },
    { name: "is at least 15 s", minutes: [0.1, 0.1, 0.2, 0.2, 0.2], seconds: 15 },
    { name: "is at most 3 minutes", minutes: [11, 12, 12, 13, 14], seconds: 180 },
  ])("$name", ({ minutes, seconds }) => {
    expect(secondsPerIdea(problems(minutes))).toBe(seconds);
  });

  it("splits a problem's time among the ideas it practices", () => {
    expect(secondsPerIdea(problems([8, 8, 8, 10, 12], 4))).toBe(120);
    // The 15-minute cut applies to the problem, not to each idea's share.
    expect(secondsPerIdea(problems([16, 16, 16, 16, 16], 4))).toBe(90);
    // A problem recorded with no targets counts as one idea.
    expect(secondsPerIdea(problems([1, 1, 1, 1, 1], 0))).toBe(60);
  });
});

describe("studied days", () => {
  const tokyo = DateTime.zoneMakeOffset(9 * 60 * MINUTE);
  const losAngeles = DateTime.zoneMakeOffset(-8 * 60 * MINUTE);
  const now = Date.parse("2026-12-01T12:00:00Z");

  it("counts distinct days of the last 7, today included", () => {
    const times = [
      "2026-12-01T11:00:00Z",
      "2026-12-01T09:00:00Z",
      "2026-11-30T10:00:00Z",
      "2026-11-25T10:00:00Z",
      // Eight days back is outside the week.
      "2026-11-24T10:00:00Z",
      // A value that is not a time is left out, not a failed read.
      "not a time",
      null,
    ];
    expect(studiedDays(times, now, DateTime.zoneMakeOffset(0))).toBe(3);
    // Oldest first: Nov 25, then four empty days, Nov 30 and today.
    expect(studiedWeek(times, now, DateTime.zoneMakeOffset(0))).toEqual([
      true,
      false,
      false,
      false,
      false,
      true,
      true,
    ]);
  });

  it("counts the learner's own calendar day", () => {
    // 2026-11-24T20:00Z is 05:00 on Nov 25 in Tokyo, inside the week, but Nov 24 in Los Angeles.
    const times = ["2026-11-24T20:00:00Z", "2026-11-30T20:00:00Z"];
    expect(studiedDays(times, now, tokyo)).toBe(2);
    expect(studiedDays(times, now, losAngeles)).toBe(1);
  });
});

describe("due ideas by notebook", () => {
  const idea = (id: string, notebookIds: ReadonlyArray<string | null>) => ({ id, notebookIds });
  const listed = new Set(["math", "physics"]);

  it("puts a due idea in every listed notebook that taught it, and apart when none did", () => {
    const vectors = idea("vectors", ["math", "physics", "math"]);
    const result = assignDueToNotebooks(
      [
        idea("limits", ["math"]),
        vectors,
        idea("forces", ["physics"]),
        idea("quick", [null]),
        idea("hidden", ["archived"]),
        idea("moved", ["archived", "math"]),
      ],
      listed,
      10,
    );
    expect(result).toEqual({
      notebooks: [
        {
          projectId: "math",
          due: 3,
          batch: [idea("limits", ["math"]), vectors, idea("moved", ["archived", "math"])],
        },
        { projectId: "physics", due: 2, batch: [vectors, idea("forces", ["physics"])] },
      ],
      loose: 2,
    });
  });

  it("keeps the order given in a batch of at most the batch size", () => {
    const due = ["a", "b", "c"].map((id) => idea(id, ["math"]));
    expect(assignDueToNotebooks(due, listed, 2).notebooks).toEqual([
      { projectId: "math", due: 3, batch: due.slice(0, 2) },
    ]);
  });
});
