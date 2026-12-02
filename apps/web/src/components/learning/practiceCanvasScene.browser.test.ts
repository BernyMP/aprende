import type { LearningProblemCanvas } from "@aprende/contracts";
import { summarizeCanvasScene } from "@aprende/shared/canvasScene";
import { expect, it } from "vite-plus/test";

import { fixedReference, keepFixedElements } from "./practiceCanvas.logic";
import { loadPracticeCanvasScene } from "./practiceCanvasSketch";

const canvas = {
  background: "axes",
  axes: { xLabel: "time", yLabel: "speed", xMin: -2, xMax: 6, yMin: 0, yMax: 30 },
  elements: [
    { id: "box", kind: "box", label: "Client", x: 1, y: 1, fixed: true },
    // Wraps at the default size, so the box grows to hold it.
    { id: "long", kind: "box", label: "Cache in front of the database", x: 16, y: 1, fixed: true },
    { id: "oval", kind: "ellipse", label: "Server", x: 10, y: 1, w: 4, h: 3 },
    { id: "gate", kind: "diamond", label: "Ready?", x: 1, y: 8 },
    { id: "plain", kind: "box", x: 10, y: 8 },
    { id: "note", kind: "text", label: "Requests arrive here", x: 1, y: 14 },
    { id: "call", kind: "arrow", from: "box", to: "oval", label: "request" },
    { id: "retry", kind: "arrow", from: "gate", to: "gate" },
    { id: "check", kind: "arrow", from: "oval", to: "gate", fixed: true },
    { id: "read", kind: "arrow", from: "note", to: "plain" },
  ],
} satisfies LearningProblemCanvas;

it("compiles a starter that the server reads as untouched, before and after it is saved", async () => {
  // Room to record every request; the test runner's modules fill the default 250.
  performance.setResourceTimingBufferSize(10_000);
  const { compileStarter, parseScene, serializeScene, sketchPng } = await loadPracticeCanvasScene();
  const { elements, fixedIds } = await compileStarter(canvas);
  // Text is measured in the canvas font, so none of it is cut short when drawn.
  const note = elements.find((element) => element.id === "note")!;
  const nunito = [...document.fonts].filter((face) => face.family.replaceAll('"', "") === "Nunito");
  expect(nunito.some((face) => face.status === "loaded")).toBe(true);
  const context = document.createElement("canvas").getContext("2d")!;
  context.font = "28px Nunito";
  expect(note.width).toBeCloseTo(context.measureText("Requests arrive here").width, 0);
  const saved = serializeScene(elements, {});
  // No element keeps a link into a saved sketch, however it got one.
  const linked = elements.map((element) => ({ ...element, link: "https://example.com/" }));
  expect(JSON.parse(serializeScene(linked, {})).elements).toEqual(JSON.parse(saved).elements);
  // File data no element uses stays out of it.
  const picture = {
    id: "f",
    mimeType: "image/png",
    dataURL: "data:image/png;base64,AA==",
    created: 0,
  };
  expect(JSON.parse(serializeScene(elements, { f: picture } as never)).files).toEqual({});
  // An arrow being drawn keeps no committed point in the file, as a finished one has none.
  const drawing = elements.map((element) =>
    element.type === "arrow" ? { ...element, lastCommittedPoint: [5, 5] } : element,
  );
  expect(JSON.parse(serializeScene(drawing as never, {})).elements).toEqual(
    JSON.parse(saved).elements,
  );
  // The picture the tutor gets is on white, whatever the app's theme.
  const png = await sketchPng(saved);
  const bitmap = await createImageBitmap(png!);
  const pixels = new OffscreenCanvas(bitmap.width, bitmap.height).getContext("2d")!;
  pixels.drawImage(bitmap, 0, 0);
  expect([...pixels.getImageData(0, 0, 1, 1).data]).toEqual([255, 255, 255, 255]);
  // One line: indenting a long freehand stroke doubles its size.
  expect(saved).not.toContain("\n");
  const reopened = parseScene(saved);
  // Compiled in the shape a saved sketch reopens in, so the fixed-element check compares like
  // with like.
  expect(reopened.elements).toEqual(elements);
  // JSON without a list of elements is no drawing, rather than an empty one.
  for (const unreadable of ["{}", "[]", "null", '"text"', '{"elements":{}}'])
    expect(() => parseScene(unreadable), unreadable).toThrow();

  for (const scene of [JSON.parse(saved), JSON.parse(serializeScene(reopened.elements, {}))]) {
    const summary = summarizeCanvasScene(scene, canvas)!;
    expect(summary.changed, summary.text).toBe(false);
    expect(summary.text).toContain('arrow "Client" -> "Server", labelled "request"');
    expect(summary.text).toContain('arrow "Ready?" -> itself');
    expect(summary.text).toContain('arrow "Requests arrive here" -> box');
    expect(summary.text).not.toContain("time");
  }

  for (const background of ["blank", "grid"] as const) {
    const plain = { ...canvas, background, axes: undefined };
    const summary = summarizeCanvasScene(
      JSON.parse(serializeScene((await compileStarter(plain)).elements, {})),
      plain,
    )!;
    expect(summary.changed, `${background}: ${summary.text}`).toBe(false);
  }

  // Reopening the saved sketch leaves every fixed element where the rule wants it.
  const reference = fixedReference((await compileStarter(canvas)).elements, fixedIds);
  expect([...reference.keys()]).toEqual(expect.arrayContaining(["box", "label:box", "check"]));
  expect(keepFixedElements(reopened.elements, reference, new Map(), () => 1)).toBeNull();
  expect(reference.get("long")!.height).toBeGreaterThan(80);

  // Liberation Sans is not shipped, and a stack that names it (the font probes do) stops at the
  // app's 404 instead of Excalidraw's CDN.
  const liberation = () =>
    performance
      .getEntriesByType("resource")
      .filter((entry) => entry.name.includes("/Liberation/"))
      .map((entry) => (entry as PerformanceResourceTiming).responseStatus);
  expect(liberation()).toEqual([]);
  await document.fonts.load('16px "Liberation Sans"', "a").catch(() => []);
  expect(liberation()).toEqual([404]);

  // Fonts come from the app's own folder; nothing leaves the origin.
  const away = performance
    .getEntriesByType("resource")
    .filter((entry) => !entry.name.startsWith(window.location.origin));
  expect(away.map((entry) => entry.name)).toEqual([]);
});

const scene = (...elements: Array<object>) => JSON.stringify({ type: "excalidraw", elements });
const box = { id: "b", type: "rectangle", x: 0, y: 0, width: 120, height: 60 };

it.each([
  ["no file", null, false],
  ["a blank canvas", scene(), false],
  ["only erased strokes", scene({ ...box, isDeleted: true }), false],
  ["a box", scene(box), true],
  // Excalidraw drops it on opening, so its picture would be blank.
  ["a box too small to see", scene({ ...box, width: 0, height: 0 }), false],
  // The canvas says it cannot open it; the card does not drop it without a word.
  ["a file it cannot read", "{ not json", true],
])(
  "knows whether a sketch holds a drawing, as its picture does: %s",
  async (_name, contents, drawn) => {
    const { drawnElements, sketchHasDrawing, sketchPng } = await loadPracticeCanvasScene();
    expect(sketchHasDrawing(contents)).toBe(drawn);
    if (contents === null || !contents.startsWith('{"')) return;
    expect((await sketchPng(contents)) !== null).toBe(drawn);
    // The open canvas asks of its elements as they are, before Excalidraw drops any.
    expect(drawnElements(JSON.parse(contents).elements).length > 0).toBe(drawn);
  },
);
