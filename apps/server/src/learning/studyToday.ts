import { calendarDaysBetween } from "@aprende/contracts";
import type * as DateTime from "effect/DateTime";

import { calendarDay } from "./notebookGoals.ts";

const FALLBACK_SECONDS = 90;
const MIN_SECONDS = 30;
const MAX_SECONDS = 600;
const MIN_SAMPLES = 5;
// A problem open longer than this was left open, not worked on.
const MAX_WORKING_MS = 15 * 60_000;

/** The learner's median time on a problem, from recent problem durations, in whole seconds. */
export function secondsPerIdea(durationsMs: ReadonlyArray<number>): number {
  const working = durationsMs
    .filter((ms) => ms >= 0 && ms <= MAX_WORKING_MS)
    .toSorted((left, right) => left - right);
  if (working.length < MIN_SAMPLES) return FALLBACK_SECONDS;
  const middle = working.length / 2;
  const medianMs =
    working.length % 2 === 1
      ? working[Math.floor(middle)]!
      : (working[middle - 1]! + working[middle]!) / 2;
  return Math.min(MAX_SECONDS, Math.max(MIN_SECONDS, Math.round(medianMs / 1000)));
}

/** How many of the last 7 calendar days in `zone`, today included, hold any of `times`. */
export function studiedDays(
  times: ReadonlyArray<string>,
  nowMs: number,
  zone: DateTime.TimeZone,
): number {
  const today = calendarDay(nowMs, zone);
  const days = new Set(
    times
      .map((time) => calendarDay(Date.parse(time), zone))
      .filter((day) => {
        const ago = calendarDaysBetween(day, today);
        return ago >= 0 && ago < 7;
      }),
  );
  return days.size;
}

/**
 * Due ideas grouped by notebook, each counted once: in the live notebook whose lesson recorded it
 * last, or as loose when no live notebook did (quick questions, deleted notebooks). `due` comes in
 * review order, and each batch keeps it.
 */
export function assignDueToNotebooks<
  Idea extends { readonly notebookIds: ReadonlyArray<string | null> },
>(due: ReadonlyArray<Idea>, liveNotebookIds: ReadonlySet<string>, batchSize: number) {
  const byNotebook = new Map<string, { projectId: string; due: number; batch: Array<Idea> }>();
  let loose = 0;
  for (const idea of due) {
    const notebookId = idea.notebookIds.findLast((id) => id !== null && liveNotebookIds.has(id));
    if (notebookId == null) {
      loose += 1;
      continue;
    }
    const entry = byNotebook.get(notebookId) ?? { projectId: notebookId, due: 0, batch: [] };
    entry.due += 1;
    if (entry.batch.length < batchSize) entry.batch.push(idea);
    byNotebook.set(notebookId, entry);
  }
  return { notebooks: [...byNotebook.values()], loose };
}
