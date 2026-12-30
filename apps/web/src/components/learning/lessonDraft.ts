import { scopedThreadKey } from "@aprende/client-runtime/environment";
import {
  type EnvironmentId,
  LEARNING_MAX_SEQUENCE_BEATS,
  type LearningCheckRun,
  type LearningLabSubmission,
  LearningSequenceBeatResult,
  type ScopedThreadRef,
  type ThreadId,
} from "@aprende/contracts";
import * as Schema from "effect/Schema";
import { Atom } from "effect/reactivity";
import { useEffect } from "react";

import type { MatchPick } from "./ProblemCard.logic";

// Run output stays in this registry only.
const runs = Atom.family((_key: string) =>
  Atom.make<LearningCheckRun | null>(null).pipe(Atom.setIdleTTL("30 minutes")),
);
export const lastRuns = (thread: ScopedThreadRef, recordId: string) =>
  runs(`${scopedThreadKey(thread)}\0${recordId}`);

const PREFIX = "aprende:lesson-draft:v1:";
const MAX_DRAFTS = 24;
const MAX_CHARS = 96 * 1024;
type Kind = "question" | "problem" | "sequence";

const draftKey = (thread: ScopedThreadRef, kind: Kind, id: string) =>
  PREFIX + JSON.stringify([thread.environmentId, thread.threadId, kind, id]);

function keys(storage: Storage, prefix: string) {
  const matching: string[] = [];
  for (let i = 0; i < storage.length; i++) {
    const key = storage.key(i);
    if (key?.startsWith(prefix)) matching.push(key);
  }
  return matching;
}

// Removing access must also forget drafts still held by idle registries in this window.
const listeners = new Set<(prefix: string, forget: boolean) => void>();

function onStorage(event: StorageEvent) {
  if (event.key !== null && !event.key.startsWith(PREFIX)) return;
  for (const listener of listeners) listener(event.key ?? PREFIX, false);
}

function clear(prefix: string, exact: boolean) {
  for (const listener of listeners) listener(prefix, true);
  try {
    const storage = window.localStorage;
    for (const key of exact ? [prefix] : keys(storage, prefix)) storage.removeItem(key);
  } catch {
    // Browser storage can be disabled.
  }
}

export function clearLessonDrafts(environmentId: EnvironmentId, threadId?: ThreadId) {
  const scope = threadId === undefined ? [environmentId] : [environmentId, threadId];
  clear(PREFIX + JSON.stringify(scope).slice(0, -1) + ",", false);
}

export function useClearClosedDraft(
  thread: ScopedThreadRef,
  kind: Kind,
  record: { readonly id: string; readonly status: string },
) {
  const key = record.status === "open" ? null : draftKey(thread, kind, record.id);
  // oxlint-disable-next-line aprende/no-unreasoned-state-sync -- another client or the tutor can close an attempt
  useEffect(() => {
    if (key !== null) clear(key, true);
  }, [key]);
}

function trimDrafts(storage: Storage, newest: string) {
  const drafts = keys(storage, PREFIX);
  if (drafts.length <= MAX_DRAFTS) return;
  const oldest = drafts
    .filter((key) => key !== newest)
    .map((key) => {
      const raw = storage.getItem(key) ?? "";
      return { key, savedAt: Number(raw.slice(0, raw.indexOf("\n"))) || 0 };
    })
    .sort((a, b) => a.savedAt - b.savedAt);
  for (const { key } of oldest.slice(0, drafts.length - MAX_DRAFTS)) clear(key, true);
}

type Snapshot<A> = { readonly value: A; readonly raw: string | null };

function persistentDrafts<A extends Stored, Stored>(
  kind: Kind,
  empty: A,
  schema: Schema.Codec<Stored>,
  hasWork: (value: A) => boolean,
  restore: (stored: Stored) => A,
) {
  const json = Schema.fromJsonString(schema);
  const encode = Schema.encodeSync(json);
  const decode = Schema.decodeSync(json);
  const drafts = Atom.family((key: string) => {
    const load = (): Snapshot<A> => {
      let raw = null;
      try {
        raw = window.localStorage.getItem(key);
        if (raw !== null) {
          const content = raw.slice(raw.indexOf("\n") + 1);
          if (content.length <= MAX_CHARS) return { value: restore(decode(content)), raw };
        }
      } catch {
        // A damaged or unavailable entry must never block answering.
      }
      return { value: empty, raw };
    };
    const state = Atom.writable(
      (get) => {
        const update = (prefix: string, forget: boolean) => {
          if (key.startsWith(prefix)) get.setSelf(forget ? { value: empty, raw: null } : load());
        };
        if (listeners.size === 0 && typeof window !== "undefined") {
          window.addEventListener("storage", onStorage);
        }
        listeners.add(update);
        get.addFinalizer(() => {
          listeners.delete(update);
          if (listeners.size === 0 && typeof window !== "undefined") {
            window.removeEventListener("storage", onStorage);
          }
        });
        return load();
      },
      (ctx, next: Snapshot<A>) => ctx.setSelf(next),
    );
    return Atom.writable(
      (get) => get(state).value,
      (ctx, value: A) => {
        const current = ctx.get(state);
        let raw = current.raw;
        try {
          const storage = window.localStorage;
          // A previous window's delayed cleanup must not overwrite a newer answer.
          if (value !== empty && storage.getItem(key) !== raw) {
            ctx.set(state, load());
            return;
          }
          // A lab may report many changes without changing the learner's note.
          const content = hasWork(value) ? encode(value) : null;
          if (content === null || content.length > MAX_CHARS) {
            if (raw !== null || value === empty) storage.removeItem(key);
            raw = null;
          } else if (raw === null || raw.slice(raw.indexOf("\n") + 1) !== content) {
            const next = `${Date.now()}\n${content}`;
            storage.setItem(key, next);
            raw = next;
            if (current.raw === null) trimDrafts(storage, key);
          }
        } catch {
          // Even over quota the current registry keeps the edit.
        }
        ctx.set(state, { value, raw });
      },
    ).pipe(Atom.setIdleTTL("30 minutes"));
  });
  return (thread: ScopedThreadRef, id: string) => drafts(draftKey(thread, kind, id));
}

const Index = Schema.Int.check(Schema.isGreaterThanOrEqualTo(0));
const Answer = Schema.Struct({ text: Schema.String, selected: Schema.Array(Index) });
export const emptyAnswer: typeof Answer.Type = { selected: [], text: "" };
export const answers = persistentDrafts(
  "question",
  emptyAnswer,
  Answer,
  (answer) => answer.text !== "" || answer.selected.length > 0,
  (answer) => answer,
);

const Work = Schema.Struct({
  text: Schema.String,
  answers: Schema.Array(Schema.String),
  picks: Schema.Array(Schema.NullishOr(Schema.Union([Index, Schema.Literal("dontKnow")]))),
  fadedAnswers: Schema.Array(Schema.String),
  critiqueSteps: Schema.Array(Index),
});

export interface WorkDraft extends Omit<typeof Work.Type, "picks"> {
  readonly picks: ReadonlyArray<MatchPick | undefined>;
  readonly lab: LearningLabSubmission | null;
}

export const EMPTY_DRAFT: WorkDraft = {
  text: "",
  answers: [],
  picks: [],
  fadedAnswers: [],
  critiqueSteps: [],
  lab: null,
};

export const workDrafts = persistentDrafts(
  "problem",
  EMPTY_DRAFT,
  Work,
  (work) =>
    work.text !== "" ||
    work.answers.some(Boolean) ||
    work.fadedAnswers.some(Boolean) ||
    work.picks.some((pick) => pick !== undefined) ||
    work.critiqueSteps.length > 0,
  // Struct encoding omits lab data. JSON turns unanswered match slots into null.
  (work) => ({ ...work, picks: work.picks.map((pick) => pick ?? undefined), lab: null }),
);

const Sequence = Schema.Struct({
  currentIndex: Index.check(Schema.isLessThan(LEARNING_MAX_SEQUENCE_BEATS)),
  results: Schema.Array(LearningSequenceBeatResult).check(
    Schema.isMaxLength(LEARNING_MAX_SEQUENCE_BEATS),
  ),
  consecutiveMisses: Index,
  pauseComposerOpen: Schema.Boolean,
  pauseNote: Schema.String,
  picked: Schema.NullOr(Index),
  order: Schema.NullOr(Schema.Array(Index)),
  textDraft: Schema.String,
  selfCheckPending: Schema.Boolean,
  elapsedMs: Schema.Finite,
});

export const emptySequence: typeof Sequence.Type = {
  currentIndex: 0,
  results: [],
  consecutiveMisses: 0,
  pauseComposerOpen: false,
  pauseNote: "",
  picked: null,
  order: null,
  textDraft: "",
  selfCheckPending: false,
  elapsedMs: 0,
};

export const attempts = persistentDrafts(
  "sequence",
  emptySequence,
  Sequence,
  (attempt) =>
    attempt.results.length > 0 ||
    attempt.textDraft !== "" ||
    attempt.pauseNote !== "" ||
    attempt.order !== null,
  (attempt) => attempt,
);
