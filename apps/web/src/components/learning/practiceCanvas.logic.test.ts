import type { ChatImageAttachment } from "@aprende/contracts";
import { describe, expect, it, vi } from "vite-plus/test";

import {
  type CanvasElement,
  type CanvasSubmitSteps,
  canvasExportSize,
  fixedReference,
  keepFixedElements,
  sceneSaveGate,
  submitCanvas,
} from "./practiceCanvas.logic";

const base = {
  version: 1,
  versionNonce: 1,
  isDeleted: false,
  angle: 0,
  width: 160,
  height: 80,
  boundElements: null,
} satisfies Partial<CanvasElement>;
const box = (id: string, fields: Partial<CanvasElement> = {}): CanvasElement => ({
  ...base,
  id,
  type: "rectangle",
  x: 40,
  y: 40,
  ...fields,
});
const label = (id: string, containerId: string, text: string, fields = {}): CanvasElement => ({
  ...base,
  id,
  type: "text",
  x: 60,
  y: 60,
  text,
  originalText: text,
  containerId,
  ...fields,
});
const arrow = (id: string, from: string | null, to: string | null, fields = {}): CanvasElement => ({
  ...base,
  id,
  type: "arrow",
  x: 206,
  y: 80,
  points: [
    [0, 0],
    [188, 0],
  ],
  startBinding: from === null ? null : { elementId: from },
  endBinding: to === null ? null : { elementId: to },
  ...fields,
});

const fixedBox = box("a", { boundElements: [{ id: "label:a", type: "text" }] });
const starter = [fixedBox, label("label:a", "a", "A"), box("b", { x: 400 }), arrow("ab", "a", "b")];
const reference = fixedReference(starter, new Set(["a"]));
const keep = (current: ReadonlyArray<CanvasElement>, previous = current) =>
  keepFixedElements(
    current,
    reference,
    new Map(previous.map((entry) => [entry.id, entry])),
    () => 7,
  );
const edit = (elements: ReadonlyArray<CanvasElement>, id: string, patch: Partial<CanvasElement>) =>
  elements.map((entry) => (entry.id === id ? { ...entry, ...patch } : entry));
const sceneVersion = (elements: ReadonlyArray<CanvasElement>) =>
  elements.reduce((sum, entry) => sum + entry.version, 0);
const find = (elements: ReadonlyArray<CanvasElement> | null, id: string) =>
  elements?.find((entry) => entry.id === id);

describe("keepFixedElements", () => {
  it("leaves a scene alone while its fixed elements are where the starter put them", () => {
    expect(keep(starter)).toBeNull();
    // Restyling and binding a learner arrow do not move it.
    const arrowed = edit(
      [...edit(starter, "a", { strokeColor: "#e03131" } as Partial<CanvasElement>)],
      "a",
      { boundElements: [...fixedBox.boundElements!, { id: "mine", type: "arrow" }] },
    );
    expect(keep([...arrowed, arrow("mine", "a", null, { x: 0 })])).toBeNull();
    // Excalidraw re-measures a label when its font loads.
    expect(keep(edit(starter, "label:a", { width: 31, x: 99 }))).toBeNull();
  });

  it("puts back a fixed element that was moved, resized, turned, relabelled or deleted", () => {
    const cases: ReadonlyArray<readonly [string, ReadonlyArray<CanvasElement>]> = [
      // A label moves with its container.
      ["moved", edit(edit(starter, "a", { x: 120, y: 200 }), "label:a", { x: 140, y: 220 })],
      ["resized", edit(starter, "a", { width: 300 })],
      ["turned", edit(starter, "a", { angle: 1 })],
      ["relabelled", edit(starter, "label:a", { text: "B", originalText: "B" })],
      ["deleted", edit(edit(starter, "a", { isDeleted: true }), "label:a", { isDeleted: true })],
      ["removed", starter.filter((entry) => entry.id !== "a")],
    ];
    for (const [name, current] of cases) {
      const kept = keep(current);
      expect(find(kept, "a"), name).toMatchObject({ x: 40, y: 40, width: 160, angle: 0 });
      expect(find(kept, "a")?.isDeleted, name).toBe(false);
      expect(find(kept, "label:a"), name).toMatchObject({
        text: "A",
        isDeleted: false,
        x: 60,
        y: 60,
      });
      // New versions, so the scene saves and redraws what came back.
      expect(sceneVersion(kept!), name).toBeGreaterThan(sceneVersion(current));
    }
  });

  it("drops a label typed into a fixed element that had none", () => {
    const plain = [box("p", { boundElements: null })];
    const ref = fixedReference(plain, new Set(["p"]));
    const typed = [
      box("p", { boundElements: [{ id: "typed", type: "text" }] }),
      label("typed", "p", "Hello"),
    ];
    const kept = keepFixedElements(typed, ref, new Map(), () => 7);
    expect(find(kept, "typed")?.isDeleted).toBe(true);
    expect(find(kept, "p")?.boundElements ?? []).toEqual([]);
  });

  it("keeps the learner's arrows on a fixed element, and puts back those it dragged along", () => {
    const mine = arrow("mine", "b", "a", { x: 300, y: 300 });
    const withMine = [
      ...edit(starter, "a", {
        boundElements: [...fixedBox.boundElements!, { id: "mine", type: "arrow" }],
      }),
      mine,
    ];
    expect(keep(withMine)).toBeNull();
    // Dragging the fixed box drags the learner's arrow end with it; both go back.
    const dragged = edit(edit(withMine, "a", { x: 140 }), "mine", {
      points: [
        [0, 0],
        [-60, -220],
      ],
    });
    const kept = keep(dragged, withMine);
    expect(find(kept, "a")).toMatchObject({ x: 40 });
    expect(find(kept, "a")?.boundElements).toEqual(
      expect.arrayContaining([
        { id: "mine", type: "arrow" },
        { id: "label:a", type: "text" },
      ]),
    );
    expect(find(kept, "mine")).toMatchObject({
      points: mine.points,
      endBinding: { elementId: "a" },
    });
    expect(find(kept, "mine")!.version).toBeGreaterThan(mine.version);
    expect(find(kept, "b")).toBe(find(dragged, "b"));
  });
});

describe("sceneSaveGate", () => {
  it("hands a scene over only when its version changed and no gesture is under way", () => {
    const gate = sceneSaveGate(10);
    // Selection, scrolling and zooming leave the version as it was.
    expect([gate(10, false), gate(10, false)]).toEqual([false, false]);
    // Mid-drag, then the drag ends.
    expect([gate(11, true), gate(12, true), gate(12, false), gate(12, false)]).toEqual([
      false,
      false,
      true,
      false,
    ]);
    expect(gate(13, false)).toBe(true);
  });
});

describe("canvasExportSize", () => {
  it.each([
    [400, 300, { width: 800, height: 600, scale: 2 }],
    [2000, 500, { width: 2000, height: 500, scale: 1 }],
    [4000, 1000, { width: 2000, height: 500, scale: 0.5 }],
  ])("%s x %s", (width, height, expected) => {
    expect(canvasExportSize(width, height)).toEqual(expected);
  });
});

const picture: ChatImageAttachment = {
  type: "image",
  id: "pending-1",
  name: "drawing.png",
  mimeType: "image/png",
  sizeBytes: 10,
};
const png = new Blob(["png"], { type: "image/png" });

function steps(overrides: Partial<CanvasSubmitSteps> = {}) {
  const order: Array<string> = [];
  const release = vi.fn(() => void order.push("release"));
  const mocks = {
    flush: vi.fn(async () => (order.push("flush"), true)),
    readSketch: vi.fn(async () => (order.push("read"), { contents: '{"elements":[]}' })),
    exportPng: vi.fn(async (_contents: string) => (order.push("export"), png)),
    upload: vi.fn(async (_png: Blob) => (order.push("upload"), { attachment: picture, release })),
    submit: vi.fn(async (_image: ChatImageAttachment | undefined) => (order.push("submit"), null)),
    ...overrides,
  } satisfies CanvasSubmitSteps;
  return { mocks, order, release };
}

describe("submitCanvas", () => {
  it("saves, reads the saved sketch, pictures it, uploads it once, then submits", async () => {
    const { mocks, order, release } = steps();
    expect(await submitCanvas(false, mocks)).toBeNull();
    expect(order).toEqual(["flush", "read", "export", "upload", "submit", "release"]);
    expect(mocks.exportPng).toHaveBeenCalledWith('{"elements":[]}');
    expect(mocks.submit).toHaveBeenCalledWith(picture);
    expect(release).toHaveBeenCalledOnce();
  });

  it("stops with a sentence the card shows, uploading nothing twice", async () => {
    const cases: ReadonlyArray<
      readonly [string, Partial<CanvasSubmitSteps>, string, ReadonlyArray<string>]
    > = [
      ["unsaved", { flush: async () => false }, "not saved", []],
      ["never opened", { readSketch: async () => null }, "Open the canvas", []],
      [
        "unreadable",
        { readSketch: async () => ({ error: "Could not read it." }) },
        "Could not read it.",
        [],
      ],
      [
        "export failed",
        {
          exportPng: async () => {
            throw new Error("canvas");
          },
        },
        "picture",
        ["read"],
      ],
      [
        "upload failed",
        { upload: async () => ({ error: "did not upload" }) },
        "did not upload",
        ["read", "export"],
      ],
      [
        "refused",
        { submit: async () => "There is nothing to grade yet." },
        "nothing to grade",
        ["read", "export", "upload", "release"],
      ],
    ];
    for (const [name, override, message, ran] of cases) {
      const { mocks, order } = steps(override);
      expect(await submitCanvas(false, mocks), name).toContain(message);
      expect(
        order.filter((step) => step !== "flush"),
        name,
      ).toEqual(ran);
    }
  });

  it("gives up with a picture when there is one, and without one when there is not", async () => {
    const drawn = steps();
    expect(await submitCanvas(true, drawn.mocks)).toBeNull();
    expect(drawn.mocks.submit).toHaveBeenCalledWith(picture);

    for (const override of [
      { readSketch: async () => null },
      { upload: async () => ({ error: "did not upload" }) },
      {
        exportPng: async () => {
          throw new Error("canvas");
        },
      },
    ] satisfies ReadonlyArray<Partial<CanvasSubmitSteps>>) {
      const { mocks } = steps(override);
      expect(await submitCanvas(true, mocks)).toBeNull();
      expect(mocks.submit).toHaveBeenCalledWith(undefined);
    }
  });
});
