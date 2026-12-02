import { describe, expect, it } from "@effect/vitest";
import * as DateTime from "effect/DateTime";

import { assignDueToNotebooks, secondsPerIdea, studiedDays } from "./studyToday.ts";

const MINUTE = 60_000;

describe("seconds per idea", () => {
  it.each([
    { name: "falls back to 90 s with fewer than 5 problems", minutes: [1, 2, 3, 4], seconds: 90 },
    { name: "takes the median", minutes: [1, 2, 3, 4, 10], seconds: 180 },
    { name: "averages the middle two of an even count", minutes: [1, 2, 3, 4, 5, 6], seconds: 210 },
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
    { name: "is at least 30 s", minutes: [0.1, 0.1, 0.2, 0.2, 0.3], seconds: 30 },
    { name: "is at most 10 minutes", minutes: [11, 12, 12, 13, 14], seconds: 600 },
  ])("$name", ({ minutes, seconds }) => {
    expect(secondsPerIdea(minutes.map((value) => value * MINUTE))).toBe(seconds);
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
    ];
    expect(studiedDays(times, now, DateTime.zoneMakeOffset(0))).toBe(3);
  });

  it("counts the learner's own calendar day", () => {
    // 2026-11-24T20:00Z is 05:00 on Nov 25 in Tokyo, inside the week, but Nov 24 in Los Angeles.
    const times = ["2026-11-24T20:00:00Z", "2026-11-30T20:00:00Z"];
    expect(studiedDays(times, now, tokyo)).toBe(2);
    expect(studiedDays(times, now, losAngeles)).toBe(1);
  });

  it("is 0 with nothing studied", () => {
    expect(studiedDays([], now, tokyo)).toBe(0);
  });
});

describe("due ideas by notebook", () => {
  const idea = (id: string, notebookIds: ReadonlyArray<string | null>) => ({ id, notebookIds });
  const live = new Set(["math", "physics"]);

  it("counts each due idea once, in the notebook that taught it last", () => {
    const result = assignDueToNotebooks(
      [
        idea("limits", ["math"]),
        idea("vectors", ["math", "physics"]),
        idea("forces", ["physics"]),
        idea("quick", [null]),
        idea("deleted", ["gone"]),
        idea("moved", ["gone", "math"]),
      ],
      live,
      10,
    );
    expect(result).toEqual({
      notebooks: [
        {
          projectId: "math",
          due: 2,
          batch: [idea("limits", ["math"]), idea("moved", ["gone", "math"])],
        },
        {
          projectId: "physics",
          due: 2,
          batch: [idea("vectors", ["math", "physics"]), idea("forces", ["physics"])],
        },
      ],
      loose: 2,
    });
  });

  it("keeps the order given in a batch of at most the batch size", () => {
    const due = ["a", "b", "c"].map((id) => idea(id, ["math"]));
    expect(assignDueToNotebooks(due, live, 2).notebooks).toEqual([
      { projectId: "math", due: 3, batch: due.slice(0, 2) },
    ]);
  });
});
