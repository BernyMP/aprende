import { LearningNotebookGoal, type LearningNotebookGoalPatch } from "@aprende/contracts";
import * as DateTime from "effect/DateTime";
import * as Schema from "effect/Schema";

import { EXAM_WINDOW_DAYS } from "./reviewSchedule.ts";

const DAY_MS = 24 * 60 * 60 * 1000;

/** The learner's calendar day at `nowMs`, as YYYY-MM-DD. */
export const calendarDay = (nowMs: number, zone: DateTime.TimeZone) =>
  DateTime.formatIsoDate(DateTime.makeZonedUnsafe(nowMs, { timeZone: zone }));

const dayNumber = (date: string) => {
  const [year, month, day] = date.split("-").map(Number);
  return Date.UTC(year!, month! - 1, day!) / DAY_MS;
};

/** Whole days from `today` to `date`: 0 on the day itself, negative once it has passed. */
const daysUntil = (date: string, today: string) => Math.round(dayNumber(date) - dayNumber(today));

/** Where an exam date stands on `today`, in the words the tutor reads. */
export const examLine = (examDate: string, today: string) => {
  const left = daysUntil(examDate, today);
  if (left < 0) return `Exam passed (${examDate}).`;
  if (left === 0) return `Exam today (${examDate}).`;
  return `Exam on ${examDate}, in ${left} ${left === 1 ? "day" : "days"}.`;
};

/** What the tutor reads after saving an exam date, so a wrongly guessed year shows at once. */
export const savedExamNote = (examDate: string, today: string) => {
  const left = daysUntil(examDate, today);
  if (left < 0)
    return `${examDate} has passed; today is ${today}. If they meant a coming date, save that.`;
  return left === 0 ? examLine(examDate, today) : `${examLine(examDate, today)} Today is ${today}.`;
};

/** From `EXAM_WINDOW_DAYS` before the exam through the exam day itself. */
export const examWindowOpen = (examDate: string | undefined, today: string) => {
  if (examDate === undefined) return false;
  const left = daysUntil(examDate, today);
  return left >= 0 && left <= EXAM_WINDOW_DAYS;
};

export const applyGoalPatch = (
  goal: LearningNotebookGoal,
  patch: LearningNotebookGoalPatch,
): LearningNotebookGoal => {
  const next: Record<string, unknown> = { ...goal };
  for (const [key, value] of Object.entries(patch)) {
    if (value === undefined) continue;
    if (value === null) delete next[key];
    else next[key] = value;
  }
  return next as LearningNotebookGoal;
};

export const isEmptyGoal = (goal: LearningNotebookGoal) =>
  goal.goalKind === undefined && goal.goalText === undefined && goal.examDate === undefined;

const decodeGoal = Schema.decodeUnknownOption(LearningNotebookGoal);

/** A stored row as a goal; a field that no longer decodes reads as unset. */
export function goalOfRow(row: {
  readonly goal_kind: string | null;
  readonly goal_text: string | null;
  readonly exam_date: string | null;
}): LearningNotebookGoal {
  const fields = {
    goalKind: row.goal_kind ?? undefined,
    goalText: row.goal_text ?? undefined,
    examDate: row.exam_date ?? undefined,
  };
  const goal: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(fields)) {
    if (value === undefined) continue;
    const decoded = decodeGoal({ [key]: value });
    if (decoded._tag === "Some") goal[key] = value;
  }
  return goal as LearningNotebookGoal;
}
