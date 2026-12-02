import { describe, expect, it } from "vite-plus/test";

import { summarizeCanvasScene } from "./canvasScene.ts";

const starter = {
  elements: [
    { id: "client", kind: "box" as const, label: "Client", x: 1, y: 1 },
    { id: "server", kind: "box" as const, label: "Server", x: 8, y: 1 },
    { id: "queue", kind: "diamond" as const, label: "Queue", x: 8, y: 6 },
    { id: "call", kind: "arrow" as const, from: "client", to: "server" },
  ],
};

/** An element as Excalidraw 0.18 saves it, styling and all. */
const element = (fields: Record<string, unknown>): Record<string, unknown> => ({
  x: 4321,
  y: 8765,
  width: 160,
  height: 80,
  angle: 0,
  strokeColor: "#e03131",
  backgroundColor: "#ffc9c9",
  fillStyle: "hachure",
  strokeWidth: 2,
  strokeStyle: "solid",
  roughness: 1,
  opacity: 100,
  groupIds: [],
  frameId: null,
  roundness: null,
  seed: 1_234_567,
  version: 3,
  versionNonce: 7_654_321,
  isDeleted: false,
  boundElements: null,
  updated: 1_700_000_000_000,
  link: "https://link.invalid/leak",
  locked: false,
  customData: { secret: "customSecret" },
  ...fields,
});
const shape = (id: string, type: string, label?: string) => [
  element({
    id,
    type,
    boundElements: label === undefined ? null : [{ id: `${id}-label`, type: "text" }],
  }),
  ...(label === undefined
    ? []
    : [element({ id: `${id}-label`, type: "text", text: label, containerId: id })]),
];
const arrow = (id: string, from: string | null, to: string | null, fields = {}) =>
  element({
    id,
    type: "arrow",
    points: [
      [0, 0],
      [100, 0],
    ],
    startBinding: from === null ? null : { elementId: from, focus: 0, gap: 4 },
    endBinding: to === null ? null : { elementId: to, focus: 0, gap: 4 },
    ...fields,
  });
const scene = (elements: ReadonlyArray<unknown>) => ({
  type: "excalidraw",
  version: 2,
  source: "https://excalidraw.com",
  elements,
  appState: { viewBackgroundColor: "#appStateColor", gridSize: 20 },
  files: { "file-1": { dataURL: "data:image/png;base64,FILESECRET" } },
});
const untouched = [
  ...shape("client", "rectangle", "Client"),
  ...shape("server", "rectangle", "Server"),
  ...shape("queue", "diamond", "Queue"),
  arrow("call", "client", "server"),
];

describe("summarizeCanvasScene", () => {
  it("names each element by kind and label, the starter's apart from the learner's", () => {
    const summary = summarizeCanvasScene(
      scene([
        ...shape("client", "rectangle", "Client"),
        ...shape("server", "rectangle", "Server"),
        arrow("call", "client", "server"),
        // A label bound only from the container's side still names it.
        element({ id: "cache", type: "ellipse", boundElements: [{ id: "c-text", type: "text" }] }),
        element({ id: "c-text", type: "text", text: "  Cache\n(Redis) ", containerId: null }),
        arrow("read", "server", "cache", {
          boundElements: [{ id: "read-label", type: "text" }],
        }),
        element({ id: "read-label", type: "text", text: "reads", containerId: "read" }),
        arrow("loose", "cache", null),
        arrow("toBox", null, "box"),
        element({ id: "box", type: "rectangle" }),
        element({ id: "note", type: "text", text: "x".repeat(200), containerId: null }),
        element({ id: "gone", type: "rectangle", isDeleted: true }),
        element({ id: "gone-label", type: "text", text: "Ghost", isDeleted: true }),
        element({ id: "pen", type: "freedraw", points: [] }),
      ]),
      starter,
    );
    expect(summary?.changed).toBe(true);
    expect(summary?.text).toBe(
      [
        "3 boxes, 1 ellipse, 1 text, 4 arrows, 1 freehand stroke",
        "From the starter:",
        '- box "Client"',
        '- box "Server"',
        '- arrow "Client" -> "Server"',
        "Added by the learner:",
        '- ellipse "Cache (Redis)"',
        '- arrow "Server" -> "Cache (Redis)", labelled "reads"',
        '- arrow "Cache (Redis)" -> (unattached)',
        "- arrow (unattached) -> box",
        "- box",
        `- text "${"x".repeat(80)}…"`,
        "- freehand stroke",
        "Deleted from the starter:",
        '- diamond "Queue"',
      ].join("\n"),
    );
    for (const leak of [
      "4321",
      "8765",
      "#e03131",
      "#ffc9c9",
      "hachure",
      "1234567",
      "7654321",
      "link.invalid",
      "customSecret",
      "appStateColor",
      "FILESECRET",
      "Ghost",
    ])
      expect(summary?.text).not.toContain(leak);
  });

  it("finds nothing to grade until the learner adds, deletes, relabels or rewires", () => {
    expect(summarizeCanvasScene(scene(untouched), starter)?.changed).toBe(false);
    const relabeled = untouched.map((entry) =>
      entry.id === "queue-label" ? { ...entry, text: "Broker" } : entry,
    );
    const summary = summarizeCanvasScene(scene(relabeled), starter);
    expect(summary?.changed).toBe(true);
    expect(summary?.text).toContain('- diamond "Broker" (was "Queue")');
    const rewired = untouched.map((entry) =>
      entry.id === "call" ? arrow("call", "client", "queue") : entry,
    );
    expect(summarizeCanvasScene(scene(rewired), starter)?.changed).toBe(true);
    const deleted = untouched.map((entry) =>
      entry.id === "queue" ? { ...entry, isDeleted: true } : entry,
    );
    expect(summarizeCanvasScene(scene(deleted), starter)?.changed).toBe(true);
    expect(summarizeCanvasScene(scene([]), { elements: [] })).toEqual({
      text: "The drawing is empty.",
      changed: false,
    });
  });

  it("cuts a long drawing at about 2,000 characters and counts the rest", () => {
    const notes = Array.from({ length: 300 }, (_, index) =>
      element({ id: `n${index}`, type: "text", text: `Step ${index} of a long process` }),
    );
    const text = summarizeCanvasScene(scene(notes), { elements: [] })!.text;
    expect(text.length).toBeLessThanOrEqual(2_000);
    const shown = text.split("\n").filter((line) => line.startsWith("- text")).length;
    expect(shown).toBeGreaterThan(40);
    expect(text.endsWith(`\nand ${300 - shown} more.`)).toBe(true);
  });

  it("reads what it can of a scene it cannot trust, and never throws", () => {
    for (const input of [null, 42, "scene", [], {}, { elements: "none" }, { elements: null }])
      expect(summarizeCanvasScene(input, starter)).toBeNull();
    const odd = summarizeCanvasScene(
      {
        elements: [
          null,
          7,
          "box",
          { id: 5, type: "rectangle" },
          { type: "rectangle" },
          { id: "bad-bindings", type: "arrow", startBinding: "client", endBinding: 3 },
          { id: "loop", type: "rectangle", boundElements: [{ id: "loop", type: "text" }] },
          { id: "self", type: "text", text: 12, containerId: "self" },
          { id: "real", type: "ellipse" },
        ],
      },
      starter,
    );
    expect(odd?.text).toContain("- ellipse");
    expect(odd?.text).toContain("- box");
    expect(odd?.text).toContain("- arrow (unattached) -> (unattached)");
    expect(odd?.changed).toBe(true);
  });
});
