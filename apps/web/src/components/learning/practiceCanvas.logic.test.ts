import type { ChatImageAttachment } from "@aprende/contracts";
import { describe, expect, it, vi } from "vite-plus/test";

import {
  type CanvasElement,
  type CanvasSubmitSteps,
  canvasExportSize,
  fixedReference,
  hiddenCanvasShortcut,
  keepFixedElements,
  snapshotScene,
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
    // Past the version Excalidraw reached, not the starter's, or the scene keeps what it has.
    expect(find(keep(edit(starter, "a", { x: 120, version: 9 })), "a")!.version).toBe(10);
  });

  it("puts back a fixed text or arrow that was moved, restyled, turned, rebound or reshaped", () => {
    const note: CanvasElement = { ...label("note", "", "Note"), containerId: null, fontSize: 28 };
    const fixedArrow = arrow("ab", "a", "b");
    const scene = [...starter.filter((entry) => entry.id !== "ab"), fixedArrow, note, box("mine")];
    const ref = fixedReference(scene, new Set(["a", "ab", "note"]));
    const cases: ReadonlyArray<readonly [string, string, ReadonlyArray<CanvasElement>]> = [
      ["text moved", "note", edit(scene, "note", { x: 90 })],
      ["text resized", "note", edit(scene, "note", { fontSize: 40 })],
      ["text turned", "note", edit(scene, "note", { angle: 1 })],
      [
        "text put in a box",
        "note",
        edit(edit(scene, "note", { containerId: "mine" }), "mine", {
          boundElements: [{ id: "note", type: "text" }],
        }),
      ],
      [
        "arrow bent",
        "ab",
        edit(scene, "ab", {
          points: [
            [0, 0],
            [188, 40],
          ],
        }),
      ],
      ["arrow unbound", "ab", edit(scene, "ab", { endBinding: null })],
      ["arrow rebound", "ab", edit(scene, "ab", { endBinding: { elementId: "mine" } })],
    ];
    for (const [name, id, current] of cases) {
      const kept = keepFixedElements(current, ref, new Map(), () => 7);
      expect(find(kept, id), name).toMatchObject({
        ...find(scene, id),
        version: 2,
        versionNonce: 7,
      });
      // A box that took the fixed text in lets it go.
      expect(find(kept, "mine")?.boundElements ?? [], name).toEqual([]);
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

    // Resizing it leaves an arrow end where it was; that arrow is not touched.
    const resized = edit(withMine, "a", { width: 300 });
    expect(find(keep(resized, withMine), "mine")).toBe(find(resized, "mine"));
  });

  it("puts back an arrow that deleting a fixed element unbound", () => {
    // Excalidraw deletes the label with the box, and lets go of the arrow's end there.
    const deleted = edit(
      edit(edit(starter, "a", { isDeleted: true }), "label:a", { isDeleted: true }),
      "ab",
      { startBinding: null },
    );
    const kept = keep(deleted, starter);
    expect(find(kept, "ab")).toMatchObject({
      startBinding: { elementId: "a" },
      endBinding: { elementId: "b" },
    });
    expect(find(kept, "a")?.boundElements).toEqual(
      expect.arrayContaining([
        { id: "label:a", type: "text" },
        { id: "ab", type: "arrow" },
      ]),
    );
  });

  it("compares with a snapshot that Excalidraw's edits in place do not reach", () => {
    // Excalidraw changes its element objects in place, so the last kept scene must be a copy.
    const mine = arrow("mine", "b", "a", { x: 300, y: 300 });
    const live = structuredClone([
      ...edit(starter, "a", {
        boundElements: [...fixedBox.boundElements!, { id: "mine", type: "arrow" }],
      }),
      mine,
    ]);
    const previous = snapshotScene(live);
    const box = live.find((entry) => entry.id === "a")! as { x: number };
    box.x = 140;
    const dragged = live.find((entry) => entry.id === "mine") as unknown as {
      x: number;
      points: Array<[number, number]>;
    };
    dragged.x = 320;
    dragged.points[1]![0] = -60;
    const kept = keepFixedElements(live, reference, previous, () => 7);
    expect(find(kept, "mine")).toMatchObject({ x: 300, points: mine.points });
  });
});

describe("hiddenCanvasShortcut", () => {
  const press = (key: string, code: string, held: ReadonlyArray<string> = []) => ({
    key,
    code,
    metaKey: held.includes("meta"),
    ctrlKey: held.includes("ctrl"),
    altKey: held.includes("alt"),
    shiftKey: held.includes("shift"),
  });
  it.each([
    ["help", press("?", "Slash", ["shift"]), true],
    ["laser", press("k", "KeyK"), true],
    ["frame", press("f", "KeyF"), true],
    ["hand", press("h", "KeyH"), true],
    ["line", press("6", "Digit6"), true],
    ["image", press("9", "Digit9"), true],
    ["tool lock", press("q", "KeyQ"), true],
    ["search", press("f", "KeyF", ["meta"]), true],
    ["save", press("s", "KeyS", ["meta"]), true],
    ["export", press("E", "KeyE", ["meta", "shift"]), true],
    ["link", press("k", "KeyK", ["meta"]), true],
    ["element lock", press("L", "KeyL", ["meta", "shift"]), true],
    ["grid", press("'", "Quote", ["meta"]), true],
    ["stats", press("÷", "Slash", ["alt"]), true],
    ["zen", press("Ω", "KeyZ", ["alt"]), true],
    ["view mode", press("®", "KeyR", ["alt"]), true],
    // Alt beside the command key: Excalidraw still opens the link editor and search.
    ["link, alt held", press("k", "KeyK", ["meta", "alt"]), true],
    ["link, alt changing the key", press("˚", "KeyK", ["meta", "alt"]), true],
    ["search, alt held", press("ƒ", "KeyF", ["meta", "alt"]), true],
    // The drawing's own keys.
    ["rectangle", press("r", "KeyR"), false],
    ["text", press("t", "KeyT"), false],
    ["flip", press("H", "KeyH", ["shift"]), false],
    ["font picker", press("F", "KeyF", ["shift"]), false],
    ["duplicate", press("d", "KeyD", ["meta"]), false],
    ["undo", press("z", "KeyZ", ["meta"]), false],
    ["copy styles", press("c", "KeyC", ["meta", "alt"]), false],
  ] as const)("%s", (_name, event, hidden) => {
    expect(hiddenCanvasShortcut(event, true)).toBe(hidden);
  });

  it("reads ctrl as the command key off a Mac", () => {
    expect(hiddenCanvasShortcut(press("f", "KeyF", ["ctrl"]), false)).toBe(true);
    expect(hiddenCanvasShortcut(press("k", "KeyK", ["ctrl", "alt"]), false)).toBe(true);
    expect(hiddenCanvasShortcut(press("d", "KeyD", ["ctrl"]), false)).toBe(false);
    expect(hiddenCanvasShortcut(press("d", "KeyD", ["meta"]), true)).toBe(false);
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
    exportPng: vi.fn(
      async (_contents: string): Promise<Blob | null> => (order.push("export"), png),
    ),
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
      ["empty", { exportPng: async () => null }, "draw your answer first", ["read"]],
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
      { exportPng: async () => null },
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
