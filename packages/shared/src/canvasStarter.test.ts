import type { LearningCanvasElement, LearningProblemCanvas } from "@aprende/contracts";
import { describe, expect, it } from "vite-plus/test";

import { CANVAS_AXES_ID_PREFIX, CANVAS_CELL_PX, starterElementBox } from "./canvasScene.ts";
import { canvasStarter, type StarterText } from "./canvasStarter.ts";

const elements = [
  { id: "a", kind: "box", label: "A", x: 1, y: 1, fixed: true },
  { id: "b", kind: "ellipse", label: "B", x: 10, y: 1, w: 4 },
  { id: "c", kind: "diamond", x: 1, y: 8 },
  { id: "note", kind: "text", label: "Note", x: 10, y: 8 },
  { id: "ab", kind: "arrow", from: "a", to: "b", label: "calls" },
  { id: "loop", kind: "arrow", from: "c", to: "c" },
] satisfies ReadonlyArray<LearningCanvasElement>;

const compile = (canvas: Partial<LearningProblemCanvas>) =>
  canvasStarter({ background: "blank", ...canvas });
const byId = (canvas: Partial<LearningProblemCanvas>) =>
  new Map(compile(canvas).elements.map((element) => [element.id, element]));

describe("canvasStarter", () => {
  it("places every shape and text on its starter box, under its own id", () => {
    const compiled = byId({ elements });
    for (const element of elements) {
      const box = starterElementBox(element);
      if (box === null) continue;
      const placed = compiled.get(element.id)!;
      expect(placed, element.id).toMatchObject({ x: box.x, y: box.y });
      if (placed.type !== "text" && placed.type !== "arrow")
        expect(placed, element.id).toMatchObject({ width: box.width, height: box.height });
    }
    // Every text and label at Excalidraw's "large" size, the size the panel gives the learner's.
    expect(compiled.get("a")).toMatchObject({
      type: "rectangle",
      label: { text: "A", fontSize: 28 },
    });
    expect(compiled.get("b")).toMatchObject({ type: "ellipse" });
    expect(compiled.get("c")).toMatchObject({ type: "diamond" });
    expect(compiled.get("c")).not.toHaveProperty("label");
    expect(compiled.get("note")).toMatchObject({ type: "text", text: "Note", fontSize: 28 });
    expect(compiled.get("ab")).toMatchObject({ label: { text: "calls", fontSize: 28 } });
  });

  it("joins an arrow from the edge of one element to the edge of the other", () => {
    const arrow = byId({ elements }).get("ab")!;
    expect(arrow).toMatchObject({ start: { id: "a" }, end: { id: "b" }, label: { text: "calls" } });
    if (arrow.type !== "arrow") throw new Error("not an arrow");
    const a = starterElementBox(elements[0]!)!;
    const b = starterElementBox(elements[1]!)!;
    const end = arrow.points.at(-1)!;
    // Level boxes: it leaves a's right side and stops short of b's left side.
    expect(arrow.x).toBeGreaterThan(a.x + a.width);
    expect(arrow.x).toBeLessThan(a.x + a.width + CANVAS_CELL_PX / 4);
    expect(arrow.x + end[0]).toBeLessThan(b.x);
    expect(arrow.x + end[0]).toBeGreaterThan(b.x - CANVAS_CELL_PX / 4);
    expect(arrow.y).toBeCloseTo(a.y + a.height / 2);
    expect(end[1]).toBeCloseTo(0);
  });

  it("loops an arrow from an element back to itself outside its box", () => {
    const loop = byId({ elements }).get("loop")!;
    expect(loop).toMatchObject({ start: { id: "c" }, end: { id: "c" } });
    if (loop.type !== "arrow") throw new Error("not an arrow");
    const box = starterElementBox(elements[2]!)!;
    const points = loop.points.map(([x, y]) => [loop.x + x, loop.y + y] as const);
    expect(points.length).toBeGreaterThan(2);
    expect(points[0]![1]).toBeLessThan(box.y);
    expect(points.at(-1)![0]).toBeGreaterThan(box.x + box.width);
  });

  it("marks fixed elements, and draws axes as fixed elements on the grid", () => {
    expect([...compile({ elements }).fixedIds]).toEqual(["a"]);
    const grid = 24 * CANVAS_CELL_PX;

    const firstQuadrant = compile({
      background: "axes",
      axes: { xLabel: "time", yLabel: "speed" },
    });
    const axes = new Map(firstQuadrant.elements.map((element) => [element.id, element]));
    expect([...axes.keys()].every((id) => id.startsWith(CANVAS_AXES_ID_PREFIX))).toBe(true);
    expect([...firstQuadrant.fixedIds].toSorted()).toEqual([...axes.keys()].toSorted());
    expect(axes.get(`${CANVAS_AXES_ID_PREFIX}x`)).toMatchObject({
      type: "arrow",
      x: 0,
      y: grid,
      points: [
        [0, 0],
        [grid, 0],
      ],
    });
    expect(axes.get(`${CANVAS_AXES_ID_PREFIX}y`)).toMatchObject({ type: "arrow", x: 0, y: grid });
    const texts = firstQuadrant.elements.flatMap((element) =>
      element.type === "text" ? [element.text] : [],
    );
    expect(texts).toEqual(["time", "speed"]);
    // The panel fits the whole grid, so a label past the arrowhead would shrink everything further.
    const xLabel = axes.get(`${CANVAS_AXES_ID_PREFIX}x-label`) as StarterText;
    expect(xLabel.x + xLabel.text.length * xLabel.fontSize * 0.6).toBeLessThanOrEqual(grid);
    expect(xLabel.fontSize).toBe(28);

    // A range through zero puts the axes where zero is, and names each end.
    const crossing = compile({
      background: "axes",
      axes: { xMin: -2, xMax: 6, yMin: -10, yMax: 30 },
      elements,
    });
    const placed = new Map(crossing.elements.map((element) => [element.id, element]));
    expect(placed.get(`${CANVAS_AXES_ID_PREFIX}x`)).toMatchObject({ x: 0, y: grid * 0.75 });
    expect(placed.get(`${CANVAS_AXES_ID_PREFIX}y`)).toMatchObject({ x: grid * 0.25, y: grid });
    expect(
      crossing.elements.flatMap((element) => (element.type === "text" ? [element.text] : [])),
    ).toEqual(expect.arrayContaining(["-2", "6", "-10", "30", "Note"]));
    expect(crossing.fixedIds.has("a")).toBe(true);
    // Axes only on an axes background.
    expect(compile({ background: "grid", elements }).elements).toHaveLength(elements.length);
  });
});
