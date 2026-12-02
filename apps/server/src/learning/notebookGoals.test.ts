import { describe, expect, it } from "@effect/vitest";
import * as DateTime from "effect/DateTime";

import {
  applyGoalPatch,
  calendarDay,
  examWindowOpen,
  goalOfRow,
  savedExamNote,
} from "./notebookGoals.ts";

describe("exam window", () => {
  it.each([
    { today: "2026-11-26", open: false },
    { today: "2026-11-27", open: true },
    { today: "2026-12-10", open: true },
    { today: "2026-12-18", open: true },
    { today: "2026-12-19", open: false },
  ])("for an exam on 2026-12-18 is open on $today: $open", ({ today, open }) => {
    expect(examWindowOpen("2026-12-18", today)).toBe(open);
  });

  // A learner who says "December 18" leaves the year to the tutor, which can pick a past one.
  it.each([
    ["2026-12-18", "Exam on 2026-12-18, in 17 days. Today is 2026-12-01."],
    ["2026-12-02", "Exam on 2026-12-02, in 1 day. Today is 2026-12-01."],
    ["2026-12-01", "Exam today (2026-12-01)."],
    [
      "2025-12-18",
      "2025-12-18 has passed; today is 2026-12-01. If they meant a coming date, save that.",
    ],
  ])("tells the tutor where a saved exam on %s stands", (examDate, note) => {
    expect(savedExamNote(examDate, "2026-12-01")).toBe(note);
  });

  it("is closed without an exam date", () => {
    expect(examWindowOpen(undefined, "2026-12-18")).toBe(false);
  });

  it("counts the learner's own day", () => {
    const evening = Date.parse("2026-12-18T23:30:00.000Z");
    expect(calendarDay(evening, DateTime.zoneMakeOffset(0))).toBe("2026-12-18");
    expect(calendarDay(evening, DateTime.zoneMakeOffset(2 * 60 * 60 * 1000))).toBe("2026-12-19");
  });
});

describe("notebook goal", () => {
  it("changes only what a patch names, and null clears", () => {
    const goal = { goalKind: "exam", goalText: "Pass AZ-900", examDate: "2026-12-18" } as const;
    expect(applyGoalPatch(goal, { examDate: "2027-01-08" })).toEqual({
      ...goal,
      examDate: "2027-01-08",
    });
    expect(applyGoalPatch(goal, { examDate: null, goalKind: null })).toEqual({
      goalText: "Pass AZ-900",
    });
  });

  it("reads a stored field that no longer decodes as unset", () => {
    expect(
      goalOfRow({ goal_kind: "speedrun", goal_text: "Pass", exam_date: "2026-02-30" }),
    ).toEqual({ goalText: "Pass" });
  });
});
