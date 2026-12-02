import type { LearningProblemCanvas } from "@aprende/contracts";
import { summarizeCanvasScene } from "@aprende/shared/canvasScene";
import { expect, it } from "vite-plus/test";

import { fixedReference, keepFixedElements } from "./practiceCanvas.logic";
import { compileStarter, parseScene, serializeScene } from "./practiceCanvasScene";

const canvas = {
  background: "axes",
  axes: { xLabel: "time", yLabel: "speed", xMin: -2, xMax: 6, yMin: 0, yMax: 30 },
  elements: [
    { id: "box", kind: "box", label: "Client", x: 1, y: 1, fixed: true },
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
  const { elements, fixedIds } = await compileStarter(canvas);
  // Text is measured in the canvas font, so none of it is cut short when drawn.
  const note = elements.find((element) => element.id === "note")!;
  const nunito = [...document.fonts].filter((face) => face.family.replaceAll('"', "") === "Nunito");
  expect(nunito.some((face) => face.status === "loaded")).toBe(true);
  const context = document.createElement("canvas").getContext("2d")!;
  context.font = "20px Nunito";
  expect(note.width).toBeCloseTo(context.measureText("Requests arrive here").width, 0);
  const saved = serializeScene(elements, {}, {});
  const reopened = parseScene(saved);

  for (const scene of [JSON.parse(saved), JSON.parse(serializeScene(reopened.elements, {}, {}))]) {
    const summary = summarizeCanvasScene(scene, canvas)!;
    expect(summary.changed, summary.text).toBe(false);
    expect(summary.text).toContain('arrow "Client" -> "Server", labelled "request"');
    expect(summary.text).toContain('arrow "Ready?" -> itself');
    expect(summary.text).toContain('arrow "Requests arrive here" -> box');
    expect(summary.text).not.toContain("time");
  }

  // Reopening the saved sketch leaves every fixed element where the rule wants it.
  const reference = fixedReference((await compileStarter(canvas)).elements, fixedIds);
  expect([...reference.keys()]).toEqual(expect.arrayContaining(["box", "label:box", "check"]));
  expect(keepFixedElements(reopened.elements, reference, new Map(), () => 1)).toBeNull();
});
