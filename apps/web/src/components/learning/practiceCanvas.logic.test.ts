import type { ChatImageAttachment } from "@aprende/contracts";
import { routeArrow } from "@aprende/shared/canvasStarter";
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
  withoutPreviewPoint,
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

/** That `line` runs from just outside `from` to just outside `to`, as the starter draws arrows. */
function expectJoins(line: CanvasElement | undefined, from: CanvasElement, to: CanvasElement) {
  const ends = [line!.points![0]!, line!.points!.at(-1)!].map(([x, y]) => [
    line!.x + x,
    line!.y + y,
  ]);
  const touches = (box: CanvasElement, [x, y]: ReadonlyArray<number>) =>
    x! >= box.x - 7 &&
    x! <= box.x + box.width + 7 &&
    y! >= box.y - 7 &&
    y! <= box.y + box.height + 7;
  expect(touches(from, ends[0]!), `starts at ${ends[0]}`).toBe(true);
  expect(touches(to, ends[1]!), `ends at ${ends[1]}`).toBe(true);
  expect(line!.width).toBeCloseTo(Math.abs(ends[1]![0]! - ends[0]![0]!));
  expect(line!.height).toBeCloseTo(Math.abs(ends[1]![1]! - ends[0]![1]!));
}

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
      ["arrow unbound", "ab", edit(scene, "ab", { endBinding: null })],
      ["arrow rebound", "ab", edit(scene, "ab", { endBinding: { elementId: "mine" } })],
    ];
    for (const [name, id, current] of cases) {
      const kept = keepFixedElements(current, ref, new Map(), () => 7);
      const { width: _width, height: _height, ...placed } = find(scene, id)!;
      expect(find(kept, id), name).toMatchObject({ ...placed, version: 2, versionNonce: 7 });
      // A box that took the fixed text in lets it go.
      expect(find(kept, "mine")?.boundElements ?? [], name).toEqual([]);
    }
  });

  it("puts the copy an Alt drag leaves under a fixed box where the drag ended", () => {
    // Excalidraw drags the original and leaves the copy, label and all, where it was.
    const altDragged = [
      ...edit(edit(starter, "a", { x: 140, y: 200 }), "label:a", { x: 160, y: 220 }),
      box("copy", { boundElements: [{ id: "copy-label", type: "text" }] }),
      label("copy-label", "copy", "A"),
    ];
    const kept = keep(altDragged, starter);
    expect(find(kept, "a")).toMatchObject({ x: 40, y: 40 });
    expect(find(kept, "copy")).toMatchObject({ x: 140, y: 200 });
    expect(find(kept, "copy-label")).toMatchObject({ x: 160, y: 220 });
    expect(find(kept, "copy")!.version).toBeGreaterThan(1);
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
    // Deleted along with the other box, the arrow keeps no end on that one.
    const both = edit(edit(deleted, "b", { isDeleted: true }), "ab", { endBinding: null });
    expect(find(keep(both, starter), "ab")).toMatchObject({
      startBinding: { elementId: "a" },
      endBinding: null,
    });
  });

  it("keeps a fixed arrow on the starter's route between its boxes, however it moved", () => {
    const loopRoute = routeArrow({ ...fixedBox, kind: "box" }, null);
    const scene = [
      ...edit(starter, "ab", { boundElements: [{ id: "label:ab", type: "text" }] }),
      label("label:ab", "ab", "sends", { x: 0, y: 0, width: 60, height: 30 }),
      arrow("loop", "a", "a", { ...loopRoute, width: 61, height: 40 }),
    ];
    const ref = fixedReference(scene, new Set(["a", "ab", "loop"]));
    const routed = (current: ReadonlyArray<CanvasElement>, to: string | null) => {
      const ends = [find(current, "a")!, to === null ? null : find(current, to)!] as const;
      return routeArrow({ ...ends[0], kind: "box" }, ends[1] && { ...ends[1], kind: "box" });
    };
    // The starter's geometry, label and all.
    const centred = keepFixedElements(scene, ref, new Map(), () => 7)!;
    expect(find(centred, "label:ab")).toMatchObject({ x: 270, y: 65 });
    const placed = edit(centred, "label:ab", { version: 1 });
    expect(keepFixedElements(placed, ref, new Map(), () => 7)).toBeNull();

    const down = (element: CanvasElement) => ({ ...element, y: element.y + 300 });
    const cases: ReadonlyArray<readonly [string, ReadonlyArray<CanvasElement>]> = [
      [
        "bent",
        edit(placed, "ab", {
          points: [
            [0, 0],
            [94, 60],
            [188, 0],
          ],
        }),
      ],
      ["dragged by itself", edit(edit(placed, "ab", { x: 256, y: 130 }), "loop", { x: 9 })],
      // Excalidraw drags an arrow's end with its box: the fixed box goes back, the arrows with it.
      [
        "dragged with its fixed box",
        edit(
          edit(edit(placed, "a", { y: 340 }), "ab", {
            y: 334,
            points: [
              [0, 0],
              [245, -208],
            ],
          }),
          "loop",
          {
            points: [
              [0, 0],
              [74, -314],
              [134, -314],
              [134, -274],
              [6, 0],
            ],
          },
        ),
      ],
      [
        "following a box that moved",
        edit(edit(placed, "b", { y: 340 }), "ab", {
          points: [
            [0, 0],
            [188, 300],
          ],
        }),
      ],
      ["all dragged down", placed.map(down)],
    ];
    for (const [name, current] of cases) {
      const kept = keepFixedElements(current, ref, new Map(placed.map((e) => [e.id, e])), () => 7)!;
      expect(kept, name).not.toBeNull();
      expect(find(kept, "a"), name).toMatchObject({ x: 40, y: 40 });
      for (const [id, to] of [
        ["ab", "b"],
        ["loop", null],
      ] as const) {
        const { x, y, points } = routed(kept, to);
        expect(find(kept, id), `${name}: ${id}`).toMatchObject({ x, y, points });
      }
      expect(find(kept, "ab")!.version, name).toBeGreaterThan(find(current, "ab")!.version);
      // Its label sits on its middle, as Excalidraw puts an arrow's label.
      const ab = find(kept, "ab")!;
      const [endX, endY] = ab.points!.at(-1)!;
      expect(find(kept, "label:ab"), name).toMatchObject({
        x: ab.x + endX / 2 - 30,
        y: ab.y + endY / 2 - 15,
      });
    }
    // A fixed arrow made an elbow arrow is put back too.
    const elbowed = keepFixedElements(
      edit(placed, "ab", { elbowed: true }),
      ref,
      new Map(),
      () => 7,
    );
    expect(find(elbowed, "ab")).toMatchObject({ x: 206, y: 80, version: 2 });
    expect(find(elbowed, "ab")!.elbowed).toBeFalsy();
  });

  it("routes an arrow again between where its ends are once a fixed element is back", () => {
    // Selecting everything and dragging it 300 px down: the fixed box goes back, the other stays.
    const down = (element: CanvasElement) => ({ ...element, y: element.y + 300 });
    const dragged = starter.map(down);
    expectJoins(
      find(keep(dragged, starter), "ab"),
      find(keep(dragged, starter), "a")!,
      down(find(starter, "b")!),
    );

    // A learner's arrow keeps the points between its ends; only the end on the box that stayed
    // moved moves.
    const bent = arrow("mine", "a", "b", {
      x: 120,
      y: 120,
      points: [
        [0, 0],
        [180, 180],
        [360, -8],
      ],
    });
    const withBent = [
      ...edit(starter, "a", {
        boundElements: [...fixedBox.boundElements!, { id: "mine", type: "arrow" }],
      }),
      bent,
    ];
    expect(find(keep(withBent.map(down), withBent), "mine")).toMatchObject({
      x: 120,
      y: 120,
      width: 360,
      height: 292,
      points: [
        [0, 0],
        [180, 180],
        [360, 292],
      ],
    });

    // A fixed arrow put back while one of its boxes is elsewhere runs to where that box is now.
    const ref = fixedReference(starter, new Set(["ab"]));
    const moved = edit(edit(starter, "b", { y: 340 }), "ab", { isDeleted: true });
    const kept = keepFixedElements(moved, ref, new Map(), () => 7);
    expect(find(kept, "ab")).toMatchObject({ isDeleted: false, startBinding: { elementId: "a" } });
    expectJoins(find(kept, "ab"), find(starter, "a")!, find(moved, "b")!);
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

describe("withoutPreviewPoint", () => {
  it("leaves out the point that follows the pointer, as finishing the arrow does", () => {
    const committed = [100, 60] as const;
    const drawn = box("drawn", {
      type: "arrow",
      points: [[0, 0], committed, [400, -200]],
      lastCommittedPoint: committed,
    });
    const scene = [box("a"), drawn];
    const drawing = { multiElement: drawn, touch: false };
    expect(withoutPreviewPoint(scene, drawing)).toEqual([
      box("a"),
      { ...drawn, points: [[0, 0], committed], width: 100, height: 60 },
    ]);
    // Its first segment not placed yet: nothing is left to keep.
    const started = {
      ...drawn,
      points: [
        [0, 0],
        [80, 20],
      ] as const,
      lastCommittedPoint: null,
    };
    expect(withoutPreviewPoint([box("a"), started], { ...drawing, multiElement: started })).toEqual(
      [box("a")],
    );
    // On touch the last point is the last tap; a finished point and no arrow at all stay too.
    expect(withoutPreviewPoint(scene, { ...drawing, touch: true })).toBe(scene);
    const placed = { ...drawn, points: [[0, 0], committed] as const };
    expect(withoutPreviewPoint([placed], { ...drawing, multiElement: placed })).toEqual([placed]);
    expect(withoutPreviewPoint(scene, { multiElement: null, touch: false })).toBe(scene);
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
