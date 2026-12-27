import { EnvironmentId, ThreadId } from "@aprende/contracts";
import { AtomRegistry } from "effect/reactivity";
import { expect, it, vi } from "vite-plus/test";

import {
  answers,
  attempts,
  clearLessonDrafts,
  emptyAnswer,
  emptySequence,
  EMPTY_DRAFT,
  lastRuns,
  workDrafts,
} from "./lessonDraft";

const thread = { environmentId: EnvironmentId.make("home"), threadId: ThreadId.make("one") };

function setup() {
  const items = new Map<string, string>();
  const localStorage: Storage = {
    get length() {
      return items.size;
    },
    key: (index) => [...items.keys()][index] ?? null,
    clear: () => items.clear(),
    getItem: (key) => items.get(key) ?? null,
    setItem: (key, value) => items.set(key, value),
    removeItem: (key) => items.delete(key),
  };
  vi.stubGlobal("window", Object.assign(new EventTarget(), { localStorage }));
  const registries = new DisposableStack();
  registries.defer(() => vi.unstubAllGlobals());
  return {
    items,
    localStorage,
    open: () => registries.adopt(AtomRegistry.make(), (registry) => registry.dispose()),
    [Symbol.dispose]: () => registries.dispose(),
  };
}

it("restores an unfinished answer in a fresh registry and forgets a successful submission", () => {
  using client = setup();
  const question = answers(thread, "card");
  const answer = { text: "  Halfway\n", selected: [] };
  const first = client.open();
  first.set(question, answer);
  const choice = answers(thread, "choice");
  first.set(choice, { ...emptyAnswer, selected: [0, 3] });
  const reopened = client.open();
  expect(reopened.get(question)).toEqual(answer);
  expect(reopened.get(choice).selected).toEqual([0, 3]);
  reopened.set(question, emptyAnswer);
  reopened.set(choice, { ...emptyAnswer, selected: [] });
  expect(client.items.size).toBe(0);
  expect(client.open().get(question)).toEqual(emptyAnswer);
  window.dispatchEvent(Object.assign(new Event("storage"), { key: null }));
  expect(first.get(question)).toEqual(emptyAnswer);
});

it("keeps partial work and unpicked match slots without saving lab payloads or check output", () => {
  using client = setup();
  const first = client.open();
  const work = workDrafts(thread, "practice");
  const draft = {
    ...EMPTY_DRAFT,
    answers: ["A", "", "C"],
    picks: [0, undefined, "dontKnow"],
    fadedAnswers: ["", "an example"],
    critiqueSteps: [0, 2],
    text: "Observation",
  } as const;
  first.set(work, { ...draft, lab: { summary: "lab data", valuesJson: "private" } });
  const run = lastRuns(thread, "practice");
  first.set(run, { exitCode: 1, timedOut: false, truncated: false, output: "terminal output" });
  expect(first.get(work).lab?.summary).toBe("lab data");
  expect([...client.items.values()].join("")).not.toMatch(/lab data|private|terminal output/);
  const reopened = client.open();
  expect(reopened.get(work)).toStrictEqual(draft);
  expect(reopened.get(run)).toBeNull();
  reopened.set(work, EMPTY_DRAFT);
  expect(client.open().get(work)).toEqual(EMPTY_DRAFT);
});

it("preserves sequence progress and rejects late unmount writes from an older window", () => {
  using client = setup();
  const sequence = attempts(thread, "sequence");
  const previous = client.open();
  const draft = {
    ...emptySequence,
    currentIndex: 1,
    results: [{ beatIndex: 0, passed: true, attempts: 1, durationMs: 435, response: "A" }],
    order: [2, 0, 1],
    pauseComposerOpen: true,
    pauseNote: "What if",
  };
  previous.set(sequence, draft);
  const reopened = client.open();
  expect(reopened.get(sequence)).toEqual(draft);
  const newer = { ...draft, pauseNote: "What if I switch them?" };
  reopened.set(sequence, newer);
  previous.set(sequence, { ...draft, elapsedMs: 100 });
  expect(client.open().get(sequence)).toEqual(newer);
  reopened.set(sequence, emptySequence);
  previous.set(sequence, { ...newer, elapsedMs: 200 });
  expect(client.open().get(sequence)).toEqual(emptySequence);
  previous.set(sequence, { ...emptySequence, elapsedMs: 300 });
  expect(client.items.size).toBe(0);
  const prediction = { ...emptySequence, selfCheckPending: true, textDraft: "It goes first" };
  reopened.set(sequence, prediction);
  expect(client.open().get(sequence)).toEqual(prediction);
});

it("clears only the deleted session or removed environment, including idle drafts", () => {
  using client = setup();
  const first = client.open();
  const here = answers(thread, "id");
  const other = answers({ ...thread, threadId: ThreadId.make("one-extra") }, "id");
  const away = answers({ ...thread, environmentId: EnvironmentId.make("home-extra") }, "id");
  for (const [index, atom] of [here, other, away].entries()) {
    first.set(atom, { text: String(index), selected: [] });
    expect(first.get(atom).text).toBe(String(index));
  }
  clearLessonDrafts(thread.environmentId, thread.threadId);
  expect(first.get(here)).toEqual(emptyAnswer);
  const reopened = client.open();
  expect(reopened.get(here)).toEqual(emptyAnswer);
  expect(reopened.get(other).text).toBe("1");
  clearLessonDrafts(thread.environmentId);
  expect(first.get(other)).toEqual(emptyAnswer);
  expect(reopened.get(other)).toEqual(emptyAnswer);
  expect(client.open().get(away).text).toBe("2");
});

it("recovers from corrupt storage and keeps edits usable when over quota", () => {
  using client = setup();
  const question = answers(thread, "card");
  client.open().set(question, { text: "original", selected: [] });
  const key = client.localStorage.key(0)!;
  client.localStorage.setItem(key, "bad data");
  const reopened = client.open();
  expect(reopened.get(question)).toEqual(emptyAnswer);
  reopened.set(question, { text: "replacement", selected: [] });
  expect(client.open().get(question).text).toBe("replacement");
  using _quota = vi.spyOn(client.localStorage, "setItem").mockImplementation(() => {
    throw new Error("Quota exceeded");
  });
  reopened.set(question, { text: "edit in progress", selected: [] });
  expect(reopened.get(question).text).toBe("edit in progress");
  reopened.set(question, emptyAnswer);
  expect(client.items.size).toBe(0);

  using _blocked = vi.spyOn(client.localStorage, "getItem").mockImplementation(() => {
    throw new Error("Storage disabled");
  });
  const blocked = client.open();
  blocked.set(question, { text: "still editable", selected: [] });
  expect(blocked.get(question).text).toBe("still editable");
  clearLessonDrafts(thread.environmentId);
  expect(blocked.get(question)).toEqual(emptyAnswer);
});

it("bounds the number and size of local answers without evicting other settings", () => {
  using client = setup();
  const first = client.open();
  client.localStorage.setItem("settings", "untouched");
  using now = vi.spyOn(Date, "now");
  for (let i = 0; i <= 24; i++) {
    now.mockReturnValue(1000 + i);
    first.set(answers(thread, String(i)), { text: String(i), selected: [] });
  }
  expect(client.items.size).toBe(25);
  expect(client.localStorage.getItem("settings")).toBe("untouched");
  const reopened = client.open();
  expect(reopened.get(answers(thread, "0"))).toEqual(emptyAnswer);
  const latest = answers(thread, "24");
  expect(reopened.get(latest).text).toBe("24");
  const large = { text: "a".repeat(100_000), selected: [] };
  reopened.set(latest, large);
  expect(reopened.get(latest)).toEqual(large);
  expect(client.open().get(latest)).toEqual(emptyAnswer);
});
