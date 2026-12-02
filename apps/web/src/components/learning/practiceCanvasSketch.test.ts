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
  flushFileSaveFolder: (async () => (h.order.push("write"), true)) as never,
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
  sketchHasDrawing,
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
      { error: expect.stringContaining("over 1 MB") },
    ],
    ["unreadable", { _tag: "Failure", cause: null }, { error: "Could not read it." }],
  ])("%s", async (_name, result, expected) => {
    h.pending = null;
    h.read = result;
    expect(await readSketch(file, true)).toEqual(expected);
  });

  it("reopens with edits still waiting to be written, and submits only what is written", async () => {
    h.pending = { contents: "unsaved" };
    h.read = read({ exists: true, truncated: false, contents: "written" });
    expect(await readSketch(file, true)).toEqual({ contents: "unsaved" });
    expect(await readSketch(file, false)).toEqual({ contents: "written" });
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

it.each([
  ["no file", null, false],
  ["a blank canvas", '{"type":"excalidraw","elements":[]}', false],
  ["only erased strokes", '{"elements":[{"id":"a","isDeleted":true}]}', false],
  ["a stroke", '{"elements":[{"id":"a","type":"freedraw"}]}', true],
  // The canvas says it cannot open it; the card does not drop it without a word.
  ["a file it cannot read", "{ not json", true],
])("knows whether a sketch holds a drawing: %s", (_name, contents, drawn) => {
  expect(sketchHasDrawing(contents)).toBe(drawn);
});

it("names a canvas tab by its practice folder, or a sketch by its question", () => {
  expect(
    practiceCanvasTarget.problem("prob-1", "practice/cache-path-1a2b/sketch.excalidraw"),
  ).toEqual({ problemId: "prob-1", folder: "practice/cache-path-1a2b" });
  expect(
    practiceCanvasTarget.question("q-1", "Why does **a cache** go\nbefore the `database`?"),
  ).toEqual({ questionId: "q-1", label: "Why does a cache go before the database?" });
  expect(practiceCanvasTarget.question("q-2", "Draw $x^2$.").label).toBe("Draw x^2.");
  expect(
    practiceCanvasTarget.question("q-3", "Sketch where a read-through cache sits.").label,
  ).toBe("Where a read-through cache sits.");
});
