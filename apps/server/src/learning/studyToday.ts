import { calendarDaysBetween } from "@aprende/contracts";
import type * as DateTime from "effect/DateTime";

import { calendarDay } from "./notebookGoals.ts";

const FALLBACK_SECONDS = 90;
// Recalling one idea and reading the feedback takes longer than this.
const MIN_SECONDS = 15;
const MAX_SECONDS = 180;
const MIN_SAMPLES = 5;
// A problem open longer than this was left open, not worked on.
const MAX_WORKING_MS = 15 * 60_000;

/**
 * The learner's median time per idea, in whole seconds, from recent problems: each problem's
 * time split among the ideas it practices.
 */
export function secondsPerIdea(
  problems: ReadonlyArray<{ readonly durationMs: number; readonly ideas: number }>,
): number {
  const working = problems
    .filter(({ durationMs }) => durationMs >= 0 && durationMs <= MAX_WORKING_MS)
    .map(({ durationMs, ideas }) => durationMs / Math.max(1, ideas))
    .toSorted((left, right) => left - right);
  if (working.length < MIN_SAMPLES) return FALLBACK_SECONDS;
  const middle = working.length / 2;
  const medianMs =
    working.length % 2 === 1
      ? working[Math.floor(middle)]!
      : (working[middle - 1]! + working[middle]!) / 2;
  return Math.min(MAX_SECONDS, Math.max(MIN_SECONDS, Math.round(medianMs / 1000)));
}

/** The last 7 calendar days in `zone`, oldest first and today last: whether each holds any of `times`. */
export function studiedWeek(
  times: ReadonlyArray<string | null>,
  nowMs: number,
  zone: DateTime.TimeZone,
): ReadonlyArray<boolean> {
  const today = calendarDay(nowMs, zone);
  const week = Array.from({ length: 7 }, () => false);
  for (const time of times) {
    const ms = time === null ? Number.NaN : Date.parse(time);
    if (!Number.isFinite(ms)) continue;
    const ago = calendarDaysBetween(calendarDay(ms, zone), today);
    if (ago >= 0 && ago < 7) week[6 - ago] = true;
  }
  return week;
}

/** How many of the last 7 calendar days in `zone`, today included, hold any of `times`. */
export const studiedDays = (
  times: ReadonlyArray<string | null>,
  nowMs: number,
  zone: DateTime.TimeZone,
): number => studiedWeek(times, nowMs, zone).filter(Boolean).length;

/**
 * Due ideas grouped by notebook: an idea is in every listed notebook whose lessons taught it, and
 * loose when none did (quick questions, archived or deleted notebooks). `due` comes in review
 * order, and each batch keeps it.
 */
export function assignDueToNotebooks<
  Idea extends { readonly notebookIds: ReadonlyArray<string | null> },
>(due: ReadonlyArray<Idea>, listedNotebookIds: ReadonlySet<string>, batchSize: number) {
  const byNotebook = new Map<string, { projectId: string; due: number; batch: Array<Idea> }>();
  let loose = 0;
  for (const idea of due) {
    const notebookIds = new Set(
      idea.notebookIds.filter((id): id is string => id !== null && listedNotebookIds.has(id)),
    );
    if (notebookIds.size === 0) loose += 1;
    for (const notebookId of notebookIds) {
      const entry = byNotebook.get(notebookId) ?? { projectId: notebookId, due: 0, batch: [] };
      entry.due += 1;
      if (entry.batch.length < batchSize) entry.batch.push(idea);
      byNotebook.set(notebookId, entry);
    }
  }
  return { notebooks: [...byNotebook.values()], loose };
}
