import { EnvironmentId } from "@aprende/contracts";
import { describe, expect, it, vi } from "vite-plus/test";

const h = vi.hoisted(() => ({
  pending: null as null | { contents: string },
  read: null as unknown,
  order: [] as Array<string>,
}));
vi.mock(import("@aprende/client-runtime/state/runtime"), () => ({
  executeAtomQuery: (async () => h.read) as never,
}));
vi.mock(import("../files/projectFilesQueryState"), () => ({
  getOptimisticProjectFileQueryData: (() => h.pending) as never,
}));
vi.mock(import("../files/fileSaveSessions"), () => ({
  flushFileSave: (async () => (h.order.push("write"), true)) as never,
}));
vi.mock(import("~/state/projects"), () => ({
  projectEnvironment: { readFile: () => ({}) } as never,
}));
vi.mock(import("~/state/query"), () => ({
  formatEnvironmentQueryError: (() => "Could not read it.") as never,
}));
vi.mock(import("~/rpc/atomRegistry"), () => ({ appAtomRegistry: {} as never }));
vi.mock(import("~/lib/attachmentUploadQueue"), () => ({}) as never);

import {
  flushSketch,
  holdSketchWriter,
  practiceCanvasTarget,
  readSketch,
  sketchTooLarge,
} from "./practiceCanvasSketch";

const file = {
  environmentId: EnvironmentId.make("environment"),
  cwd: "/notebook",
  relativePath: "practice/draw/sketch.excalidraw",
};
const read = (value: object) => ({ _tag: "Success", value });

describe("readSketch", () => {
  it.each([
    ["saved", read({ exists: true, truncated: false, contents: "{}" }), { contents: "{}" }],
    ["none yet", read({ exists: false }), null],
    [
      "over 1 MB",
      read({ exists: true, truncated: true, contents: "{" }),
      { error: "Your drawing is over 1 MB, too large to open or send. Undo what made it grow." },
    ],
    [
      "a sketch over 1 MB",
      read({ exists: true, truncated: true, contents: "{" }),
      { error: "Your sketch is over 1 MB, too large to open or send. Undo what made it grow." },
      "sketch",
    ],
    ["unreadable", { _tag: "Failure", cause: null }, { error: "Could not read it." }],
  ])("%s", async (_name, result, expected, noun = "drawing") => {
    h.pending = null;
    h.read = result;
    expect(await readSketch(file, true, noun)).toEqual(expected);
  });

  it("reopens with edits still waiting to be written, and submits only what is written", async () => {
    h.pending = { contents: "unsaved" };
    h.read = read({ exists: true, truncated: false, contents: "written" });
    expect(await readSketch(file, true, "drawing")).toEqual({ contents: "unsaved" });
    expect(await readSketch(file, false, "drawing")).toEqual({ contents: "written" });
  });
});

it("saves the open canvas's drawing before writing it", async () => {
  h.order.length = 0;
  const release = holdSketchWriter(file, () => h.order.push("save") > 0);
  expect(await flushSketch(file)).toBe(true);
  release();
  await flushSketch(file);
  expect(h.order).toEqual(["save", "write", "write"]);
});

it("knows a sketch the server could not read back", () => {
  expect(sketchTooLarge("x".repeat(1024 * 1024))).toBe(false);
  expect(sketchTooLarge("x".repeat(1024 * 1024 + 1))).toBe(true);
  // Counted in UTF-8 bytes, as the server reads it.
  expect(sketchTooLarge("é".repeat(600 * 1024))).toBe(true);
});

it("names a canvas tab by its practice folder, or a sketch by its question", () => {
  expect(
    practiceCanvasTarget.problem("prob-1", "practice/cache-path-1a2b/sketch.excalidraw"),
  ).toEqual({ problemId: "prob-1", folder: "practice/cache-path-1a2b" });
  expect(practiceCanvasTarget.question("q-1", "Where does the cache go?")).toEqual({
    questionId: "q-1",
    label: "Where does the cache go?",
  });
  for (const [prompt, label] of [
    ["Why does **a cache** go\nbefore the `database`?", "Why does a cache go before the database?"],
    ["# Sketch the *write* path\n> as it is now", "The write path as it is now"],
    ["Sketch where a read-through cache sits.", "Where a read-through cache sits."],
    ["Sketch: the write path", "The write path"],
    ["Sketch f(x) = x^2", "f(x) = x^2"],
    ["Sketch useEffect cleanup order", "useEffect cleanup order"],
    ["Sketch x against time", "x against time"],
    ["a".repeat(100), "a".repeat(100)],
    ["a".repeat(101), `${"a".repeat(99)}…`],
    [`Sketch ${"bb ".repeat(40)}`, `Bb ${"bb ".repeat(31)}bb…`],
    ["😀".repeat(120), `${"😀".repeat(99)}…`],
    ["Draw $x^2$ for 2 * 3 snake_case keys", "Draw $x^2$ for 2 * 3 snake_case keys"],
    ["where 2 ** 3 goes", "where 2 ** 3 goes"],
    ["Sketch", "Sketch"],
    ["Sketch:", "Sketch"],
    ["", "Sketch"],
    ["## **` `**", "Sketch"],
  ] as const)
    expect(practiceCanvasTarget.question("q", prompt).label, prompt).toBe(label);
});
