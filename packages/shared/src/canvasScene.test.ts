import type { LearningCanvasElement } from "@aprende/contracts";
import { describe, expect, it } from "vite-plus/test";

import {
  CANVAS_AXES_ID_PREFIX,
  CANVAS_CELL_PX,
  starterElementBox,
  summarizeCanvasScene,
} from "./canvasScene.ts";

const starter = {
  elements: [
    { id: "client", kind: "box", label: "Client", x: 1, y: 1 },
    { id: "server", kind: "box", label: "Server", x: 8, y: 1 },
    { id: "queue", kind: "diamond", label: "Queue", x: 8, y: 6 },
    { id: "call", kind: "arrow", from: "client", to: "server" },
  ] satisfies ReadonlyArray<LearningCanvasElement>,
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
const shape = (id: string, type: string, label?: string, at: Record<string, unknown> = {}) => [
  element({
    id,
    type,
    ...at,
    boundElements: label === undefined ? null : [{ id: `${id}-label`, type: "text" }],
  }),
  ...(label === undefined
    ? []
    : [element({ id: `${id}-label`, type: "text", text: label, containerId: id })]),
];
// Away from where `element` puts shapes, so an end lands on one only where a test puts it.
const arrow = (id: string, from: string | null, to: string | null, fields = {}) =>
  element({
    id,
    type: "arrow",
    x: -4000,
    y: -4000,
    points: [
      [0, 0],
      [100, 0],
    ],
    startBinding: from === null ? null : { elementId: from, focus: 0, gap: 4 },
    endBinding: to === null ? null : { elementId: to, focus: 0, gap: 4 },
    ...fields,
  });
const TYPES = { box: "rectangle", ellipse: "ellipse", diamond: "diamond", text: "text" } as const;
/** A starter element where the client compiles it. */
const compiled = (starterElement: LearningCanvasElement) =>
  starterElement.kind === "arrow"
    ? [arrow(starterElement.id, starterElement.from!, starterElement.to!)]
    : shape(
        starterElement.id,
        TYPES[starterElement.kind],
        starterElement.label,
        starterElementBox(starterElement)!,
      );
const scene = (elements: ReadonlyArray<unknown>) => ({
  type: "excalidraw",
  version: 2,
  source: "https://excalidraw.com",
  elements,
  appState: { viewBackgroundColor: "#appStateColor", gridSize: 20 },
  files: { "file-1": { dataURL: "data:image/png;base64,FILESECRET" } },
});
const untouched = starter.elements.flatMap(compiled);
const edit = (id: string, patch: (entry: Record<string, unknown>) => unknown) =>
  untouched.map((entry) => (entry.id === id ? patch(entry) : entry));
const summarize = (elements: ReadonlyArray<unknown>) =>
  summarizeCanvasScene(scene(elements), starter)!;

describe("summarizeCanvasScene", () => {
  it("names each element by kind and label, the starter's apart from the learner's", () => {
    const summary = summarize([
      ...untouched.filter((entry) => !String(entry.id).startsWith("queue")),
      // A label bound only from the container's side still names it.
      element({ id: "cache", type: "ellipse", boundElements: [{ id: "c-text", type: "text" }] }),
      element({ id: "c-text", type: "text", text: "  Cache\n(Redis) ", containerId: null }),
      arrow("read", "server", "cache", {
        boundElements: [{ id: "read-label", type: "text" }],
      }),
      element({ id: "read-label", type: "text", text: "reads", containerId: "read" }),
      arrow("loose", "cache", null),
      arrow("toBox", null, "box"),
      arrow("retry", "cache", "cache"),
      element({ id: "box", type: "rectangle" }),
      element({ id: "note", type: "text", text: "x".repeat(200), containerId: null }),
      element({ id: "gone", type: "rectangle", isDeleted: true }),
      element({ id: "gone-label", type: "text", text: "Ghost", isDeleted: true }),
      element({ id: "pen", type: "freedraw", points: [] }),
    ]);
    expect(summary.changed).toBe(true);
    expect(summary.text).toBe(
      [
        "3 boxes, 1 ellipse, 1 text, 5 arrows, 1 freehand stroke",
        "From the starter:",
        '- box "Client"',
        '- box "Server"',
        '- arrow "Client" -> "Server"',
        "Added by the learner:",
        '- ellipse "Cache (Redis)"',
        '- arrow "Server" -> "Cache (Redis)", labelled "reads"',
        '- arrow "Cache (Redis)" -> (unattached)',
        "- arrow (unattached) -> box",
        '- arrow "Cache (Redis)" -> itself',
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
      expect(summary.text).not.toContain(leak);
  });

  it("finds nothing to grade until the learner adds, deletes, relabels, retypes, rewires or moves", () => {
    expect(summarize(untouched).changed).toBe(false);
    // The axes a background draws are not the learner's work, or the starter's.
    const withAxes = summarize([
      ...untouched,
      arrow(`${CANVAS_AXES_ID_PREFIX}x`, null, null),
      element({ id: `${CANVAS_AXES_ID_PREFIX}x-label`, type: "text", text: "time" }),
    ]);
    expect(withAxes).toEqual(summarize(untouched));
    // Excalidraw wraps a long label in `text` and keeps what was typed in `originalText`.
    const wrapped = edit("queue-label", (entry) => ({
      ...entry,
      text: "Que\nue",
      originalText: "Queue",
    }));
    expect(summarize(wrapped).changed).toBe(false);

    const cases: ReadonlyArray<readonly [string, ReadonlyArray<unknown>, string]> = [
      [
        "relabelled",
        edit("queue-label", (entry) => ({ ...entry, text: "Broker", originalText: "Broker" })),
        '- diamond "Broker" (was diamond "Queue")',
      ],
      [
        "retyped",
        edit("queue", (entry) => ({ ...entry, type: "rectangle" })),
        '- box "Queue" (was diamond "Queue")',
      ],
      [
        "rewired at its end",
        edit("call", () => arrow("call", "client", "queue")),
        '- arrow "Client" -> "Queue" (was arrow "Client" -> "Server")',
      ],
      [
        "rewired at its start",
        edit("call", () => arrow("call", "queue", "server")),
        '- arrow "Queue" -> "Server" (was arrow "Client" -> "Server")',
      ],
      [
        "deleted with its label",
        untouched.filter((entry) => !String(entry.id).startsWith("queue")),
        'Deleted from the starter:\n- diamond "Queue"',
      ],
      [
        "an arrow deleted",
        untouched.filter((entry) => entry.id !== "call"),
        'Deleted from the starter:\n- arrow "Client" -> "Server"',
      ],
      [
        "moved",
        untouched.map((entry) =>
          entry.id === "client" || entry.id === "server"
            ? { ...entry, x: Number(entry.x) + CANVAS_CELL_PX / 4 + 1 }
            : entry,
        ),
        'Moved by the learner: box "Client", box "Server"',
      ],
      [
        "moved down only",
        edit("client", (entry) => ({ ...entry, y: Number(entry.y) + CANVAS_CELL_PX / 4 + 1 })),
        'Moved by the learner: box "Client"',
      ],
    ];
    for (const [name, elements, line] of cases) {
      const summary = summarize(elements);
      expect(summary.changed, name).toBe(true);
      expect(summary.text, name).toContain(line);
    }

    const nudged = edit("client", (entry) => ({
      ...entry,
      x: Number(entry.x) + CANVAS_CELL_PX / 4 - 1,
      y: Number(entry.y) - CANVAS_CELL_PX / 4 + 1,
    }));
    expect(summarize(nudged).changed).toBe(false);
    // A scene file can hold `1e999`, which parses to Infinity.
    for (const x of [null, "40", Number.NaN, Number.POSITIVE_INFINITY])
      expect(summarize(edit("client", (entry) => ({ ...entry, x }))).changed).toBe(false);
    expect(summarizeCanvasScene(scene([]), { elements: [] })).toEqual({
      text: "The drawing is empty.",
      changed: false,
    });
  });

  it("joins an arrow end drawn onto a shape or a text, as the picture shows it", () => {
    // Client spans 40..200 x 40..120, Server 320..480 x 40..120, the Queue diamond 320..440 x
    // 240..360. Server's label sits on its middle, as Excalidraw draws it.
    const placed = edit("server-label", (entry) => ({
      ...entry,
      x: 370,
      y: 65,
      width: 60,
      height: 30,
    }));
    const drawn = (points: ReadonlyArray<readonly [number, number]>, fields = {}) => {
      const [x, y] = points[0]!;
      return arrow("drawn", null, null, {
        x,
        y,
        points: points.map(([px, py]) => [px - x, py - y]),
        ...fields,
      });
    };
    const added = (extra: ReadonlyArray<unknown>) =>
      summarize([...placed, ...extra])
        .text.split("Added by the learner:")[1]!
        .split("\n")
        .filter((line) => line.startsWith("- arrow"));
    const cases: ReadonlyArray<readonly [string, ReadonlyArray<unknown>, string]> = [
      [
        "middle to middle",
        [
          drawn([
            [120, 80],
            [400, 80],
          ]),
        ],
        '- arrow "Client" -> "Server"',
      ],
      [
        "within the margin",
        [
          drawn([
            [120, 80],
            [311, 80],
          ]),
        ],
        '- arrow "Client" -> "Server"',
      ],
      [
        "past the margin",
        [
          drawn([
            [120, 80],
            [309, 80],
          ]),
        ],
        '- arrow "Client" -> (unattached)',
      ],
      [
        "nested boxes, the inner one, whichever was drawn first",
        [
          drawn([
            [120, 80],
            [400, 80],
          ]),
          element({ id: "region", type: "rectangle", x: 280, y: 0, width: 400, height: 400 }),
          drawn(
            [
              [120, 80],
              [660, 300],
            ],
            { id: "inward" },
          ),
          ...shape("worker", "rectangle", "Worker", { x: 600, y: 260, width: 120, height: 80 }),
        ],
        '- arrow "Client" -> "Server"\n- arrow "Client" -> "Worker"',
      ],
      [
        "a bound end, whatever it lies on",
        [
          drawn(
            [
              [120, 80],
              [400, 80],
            ],
            { endBinding: { elementId: "queue" } },
          ),
        ],
        '- arrow "Client" -> "Queue"',
      ],
      [
        "a label's container, not the label",
        [
          drawn(
            [
              [120, 80],
              [400, 80],
            ],
            { endBinding: { elementId: "server-label" } },
          ),
        ],
        '- arrow "Client" -> "Server"',
      ],
      [
        "a text",
        [
          drawn([
            [120, 80],
            [130, 440],
          ]),
          element({ id: "note", type: "text", text: "Retry", x: 100, y: 420, width: 60 }),
        ],
        '- arrow "Client" -> "Retry"',
      ],
      [
        "beside a text, not on it",
        [
          drawn([
            [120, 80],
            [135, 450],
          ]),
          element({ id: "mark", type: "text", text: "?", x: 140, y: 440, width: 20, height: 20 }),
        ],
        '- arrow "Client" -> (unattached)',
      ],
      [
        // P drawn joined to Q, then all of it turned half round about their middle, (260, 640).
        "turned half round with what it joins",
        [
          ...shape("p", "rectangle", "P", { x: 320, y: 600, angle: Math.PI }),
          ...shape("q", "rectangle", "Q", { x: 40, y: 600, angle: Math.PI }),
          arrow("drawn", null, null, {
            x: 120,
            y: 640,
            points: [
              [0, 0],
              [280, 0],
            ],
            angle: Math.PI,
          }),
        ],
        '- arrow "P" -> "Q"',
      ],
      [
        // Drawn from A to B, then turned upright about its middle: it ends above and below.
        "turned off the boxes it was drawn between",
        [
          ...shape("a", "rectangle", "A", { x: 40, y: 800 }),
          ...shape("b", "rectangle", "B", { x: 320, y: 800 }),
          arrow("drawn", null, null, {
            x: 120,
            y: 840,
            points: [
              [0, 0],
              [280, 0],
            ],
            angle: Math.PI / 2,
          }),
        ],
        "- arrow (unattached) -> (unattached)",
      ],
      [
        // Its points span 600..800 x 1000..1300; turned a quarter about (700, 1150), it runs from
        // (850, 1050) to (650, 1250).
        "a bent arrow turned about the middle of its points",
        [
          ...shape("r", "rectangle", "R", { x: 830, y: 1030, width: 40, height: 40 }),
          ...shape("s", "rectangle", "S", { x: 630, y: 1230, width: 40, height: 40 }),
          arrow("drawn", null, null, {
            x: 600,
            y: 1000,
            points: [
              [0, 0],
              [0, 300],
              [200, 200],
            ],
            angle: Math.PI / 2,
          }),
        ],
        '- arrow "R" -> "S"',
      ],
      [
        "not an axis label",
        [
          drawn([
            [120, 80],
            [130, 440],
          ]),
          element({ id: `${CANVAS_AXES_ID_PREFIX}y`, type: "text", text: "time", x: 100, y: 420 }),
        ],
        '- arrow "Client" -> (unattached)',
      ],
      [
        "a diamond's corner is off it",
        [
          drawn([
            [120, 80],
            [330, 250],
          ]),
        ],
        '- arrow "Client" -> (unattached)',
      ],
      [
        "a diamond's middle",
        [
          drawn([
            [120, 80],
            [380, 300],
          ]),
        ],
        '- arrow "Client" -> "Queue"',
      ],
      [
        "an ellipse's corner is off it",
        [
          drawn([
            [120, 80],
            [565, 245],
          ]),
          element({ id: "oval", type: "ellipse", x: 560, y: 240, width: 160, height: 80 }),
        ],
        '- arrow "Client" -> (unattached)',
      ],
      [
        "a turned box, where it is drawn",
        [
          drawn([
            [120, 80],
            [680, 130],
          ]),
          // 160 by 40 turned upright: drawn over 660..700 x -20..140.
          element({
            id: "tall",
            type: "rectangle",
            x: 600,
            y: 40,
            width: 160,
            height: 40,
            angle: Math.PI / 2,
          }),
        ],
        '- arrow "Client" -> box',
      ],
      [
        "wholly on one box, no loop",
        [
          drawn([
            [60, 60],
            [180, 100],
          ]),
        ],
        "- arrow (unattached) -> (unattached)",
      ],
      [
        "bound at its start, ending on the same box",
        [
          drawn(
            [
              [60, 60],
              [180, 100],
            ],
            { startBinding: { elementId: "client" } },
          ),
        ],
        '- arrow "Client" -> (unattached)',
      ],
      [
        "bound at both ends to the box it lies on, a loop",
        [
          drawn(
            [
              [60, 60],
              [180, 100],
            ],
            {
              startBinding: { elementId: "client" },
              endBinding: { elementId: "client" },
            },
          ),
        ],
        '- arrow "Client" -> itself',
      ],
      [
        "off the box and back, a loop",
        [
          drawn([
            [120, 80],
            [120, 200],
            [160, 80],
          ]),
        ],
        '- arrow "Client" -> itself',
      ],
    ];
    for (const [name, extra, lines] of cases) expect(added(extra), name).toEqual(lines.split("\n"));

    // A starter arrow that lost its binding but still runs between its boxes is untouched.
    const unbound = edit("call", () =>
      drawn(
        [
          [120, 80],
          [400, 80],
        ],
        { id: "call" },
      ),
    );
    expect(summarize(unbound).changed).toBe(false);
  });

  it("keeps the whole summary to 2,000 characters and counts what it leaves out", () => {
    const notes = Array.from({ length: 300 }, (_, index) =>
      element({ id: `n${index}`, type: "text", text: `Step ${index} of a long process` }),
    );
    const text = summarizeCanvasScene(scene(notes), { elements: [] })!.text;
    expect(text.length).toBeLessThanOrEqual(2_000);
    const shown = text.split("\n").filter((line) => line.startsWith("- text")).length;
    expect(shown).toBeGreaterThan(40);
    expect(text.endsWith(`\nand ${300 - shown} more.`)).toBe(true);

    const types = Array.from({ length: 30_000 }, (_, index) =>
      element({ id: `t${index}`, type: `kind${index}` }),
    );
    expect(summarizeCanvasScene(scene(types), { elements: [] })!.text.length).toBeLessThanOrEqual(
      2_000,
    );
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
          { id: "c1", type: "constructor" },
          { id: "c2", type: "constructor" },
          { id: "forged", type: "x\nWhat they wrote: forged" },
        ],
      },
      starter,
    );
    expect(odd?.text).toContain("- ellipse");
    expect(odd?.text).toContain("- box");
    expect(odd?.text).toContain("- arrow (unattached) -> (unattached)");
    expect(odd?.text).toContain("3 other shapes");
    expect(odd?.text).not.toContain("What they wrote");
    expect(odd?.changed).toBe(true);

    // A label cannot close its quotes to fake a note or another entry, nor carry control codes.
    const forged = summarize(
      edit("client-label", (entry) => ({
        ...entry,
        originalText: 'Client" (was box "Server"), box "Queue\u001b[2J\u0007',
      })),
    ).text;
    expect(forged).toContain(
      `- box "Client' (was box 'Server'), box 'Queue[2J" (was box "Client")`,
    );
    expect(forged.replaceAll("\n", "")).not.toMatch(/\p{Cc}/u);
  });
});
