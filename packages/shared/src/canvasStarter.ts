import {
  LEARNING_CANVAS_GRID_CELLS,
  type LearningCanvasAxes,
  type LearningCanvasElement,
  type LearningProblemCanvas,
} from "@aprende/contracts";

import { CANVAS_AXES_ID_PREFIX, CANVAS_CELL_PX, starterElementBox } from "./canvasScene.ts";

type Point = readonly [number, number];
interface Box {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export interface StarterShape extends Box {
  readonly type: "rectangle" | "ellipse" | "diamond";
  readonly id: string;
  readonly label?: StarterLabel;
}
export interface StarterLabel {
  readonly text: string;
  readonly fontSize: number;
}
export interface StarterText {
  readonly type: "text";
  readonly id: string;
  readonly x: number;
  readonly y: number;
  readonly text: string;
  readonly fontSize: number;
}
export interface StarterArrow {
  readonly type: "arrow";
  readonly id: string;
  readonly x: number;
  readonly y: number;
  /** Relative to `x`, `y`; the first is always the origin. */
  readonly points: ReadonlyArray<Point>;
  readonly start?: { readonly id: string };
  readonly end?: { readonly id: string };
  readonly label?: StarterLabel;
}
/** A starter element as Excalidraw's `convertToExcalidrawElements` takes it, before styling. */
export type StarterSkeletonElement = StarterShape | StarterText | StarterArrow;

export interface CanvasStarter {
  readonly elements: ReadonlyArray<StarterSkeletonElement>;
  /** Elements the learner cannot move, resize, relabel or delete. */
  readonly fixedIds: ReadonlySet<string>;
}

const SHAPE_TYPES = { box: "rectangle", ellipse: "ellipse", diamond: "diamond" } as const;
const GRID_PX = LEARNING_CANVAS_GRID_CELLS * CANVAS_CELL_PX;
/** The space an arrow leaves between its ends and the elements it joins. */
const ARROW_GAP_PX = 6;
const LOOP_REACH_PX = CANVAS_CELL_PX / 2;
/**
 * Every starter text, label and axis label: Excalidraw's "large" size, which the panel also gives
 * the learner's own text. The panel fits the whole grid, about half size, so smaller text is hard
 * to read.
 */
const TEXT_PX = 28;
/** Roughly the width of one character of an axis label, to set a label against an axis. */
const AXIS_CHAR_PX = TEXT_PX * 0.6;

const centre = (box: Box): Point => [box.x + box.width / 2, box.y + box.height / 2];

/** Where a ray from `box`'s centre along `direction` leaves its shape, plus the arrow gap. */
function edgePoint(box: Box, kind: LearningCanvasElement["kind"], direction: Point): Point {
  const [dx, dy] = direction;
  const a = box.width / 2;
  const b = box.height / 2;
  const reach =
    kind === "ellipse"
      ? 1 / Math.hypot(dx / a, dy / b)
      : kind === "diamond"
        ? 1 / (Math.abs(dx) / a + Math.abs(dy) / b)
        : Math.min(dx === 0 ? Infinity : a / Math.abs(dx), dy === 0 ? Infinity : b / Math.abs(dy));
  const length = Math.hypot(dx, dy);
  const [cx, cy] = centre(box);
  return [
    cx + dx * reach + (dx / length) * ARROW_GAP_PX,
    cy + dy * reach + (dy / length) * ARROW_GAP_PX,
  ];
}

/** A box an arrow joins, and the shape whose edge the arrow stops at. */
export interface ArrowEnd extends Box {
  readonly kind: LearningCanvasElement["kind"];
}

/**
 * Where the starter draws an arrow from one box to another, or round `from` and back when `to` is
 * null: its start, and its points relative to that start.
 */
export function routeArrow(from: ArrowEnd, to: ArrowEnd | null) {
  const { start, rest } = arrowPoints(from, to);
  const points: ReadonlyArray<Point> = [
    [0, 0],
    ...rest.map(([x, y]): Point => [x - start[0], y - start[1]]),
  ];
  return { x: start[0], y: start[1], points };
}

function arrowPoints(from: ArrowEnd, to: ArrowEnd | null) {
  if (to === null) {
    // Up from the top's right quarter, round, and back in at the right side's top quarter.
    const start: Point = [from.x + from.width * 0.75, from.y - ARROW_GAP_PX];
    const end: Point = [from.x + from.width + ARROW_GAP_PX, from.y + from.height / 4];
    const out = from.x + from.width + LOOP_REACH_PX;
    const top = from.y - LOOP_REACH_PX;
    return { start, rest: [[start[0], top], [out, top], [out, end[1]], end] as const };
  }
  const [fx, fy] = centre(from);
  const [tx, ty] = centre(to);
  const direction: Point = fx === tx && fy === ty ? [1, 0] : [tx - fx, ty - fy];
  const start = edgePoint(from, from.kind, direction);
  const end = edgePoint(to, to.kind, [-direction[0], -direction[1]]);
  return { start, rest: [end] as const };
}

function starterElement(
  element: LearningCanvasElement,
  byId: ReadonlyMap<string, LearningCanvasElement>,
): StarterSkeletonElement | null {
  const label = element.label?.trim() ? { label: { text: element.label, fontSize: TEXT_PX } } : {};
  if (element.kind === "arrow") {
    const from = element.from === undefined ? undefined : byId.get(element.from);
    const to = element.to === undefined ? undefined : byId.get(element.to);
    if (from === undefined || to === undefined) return null;
    const end = (element: LearningCanvasElement) => ({
      ...starterElementBox(element)!,
      kind: element.kind,
    });
    const { x, y, points } = routeArrow(end(from), from.id === to.id ? null : end(to));
    return {
      type: "arrow",
      id: element.id,
      x,
      y,
      points,
      start: { id: from.id },
      end: { id: to.id },
      ...label,
    };
  }
  const box = starterElementBox(element);
  if (box === null) return null;
  if (element.kind === "text")
    return {
      type: "text",
      id: element.id,
      x: box.x,
      y: box.y,
      text: element.label ?? "",
      fontSize: TEXT_PX,
    };
  return { type: SHAPE_TYPES[element.kind], id: element.id, ...box, ...label };
}

const axisId = (name: string) => `${CANVAS_AXES_ID_PREFIX}${name}`;
const axisText = (name: string, x: number, y: number, text: string): StarterText => ({
  type: "text",
  id: axisId(name),
  x,
  y,
  text,
  fontSize: TEXT_PX,
});

/** Where zero sits along an axis drawn over the whole grid, from `low` at `lowPx` to `high`. */
type Range = readonly [number, number];
function zeroAt(range: Range | null, lowPx: number, highPx: number) {
  if (range === null) return lowPx;
  const [low, high] = range;
  const at = lowPx + ((0 - low) / (high - low)) * (highPx - lowPx);
  return Math.min(Math.max(at, Math.min(lowPx, highPx)), Math.max(lowPx, highPx));
}

/**
 * An x axis left to right and a y axis bottom to top, each across the whole grid. With a range,
 * they cross at zero (or at the edge when zero is outside it) and its ends are written beside
 * them; without one they meet at the bottom left. The y label sits past its arrowhead; the x label
 * under the end of its axis, so the drawing is no wider than the grid.
 */
function axesElements(axes: LearningCanvasAxes): ReadonlyArray<StarterSkeletonElement> {
  const xRange: Range | null =
    axes.xMin !== undefined && axes.xMax !== undefined ? [axes.xMin, axes.xMax] : null;
  const yRange: Range | null =
    axes.yMin !== undefined && axes.yMax !== undefined ? [axes.yMin, axes.yMax] : null;
  const originX = zeroAt(xRange, 0, GRID_PX);
  const originY = zeroAt(yRange, GRID_PX, 0);
  const width = (text: string) => text.length * AXIS_CHAR_PX;
  const below = originY + TEXT_PX / 2;
  const elements: Array<StarterSkeletonElement> = [
    {
      type: "arrow",
      id: axisId("x"),
      x: 0,
      y: originY,
      points: [
        [0, 0],
        [GRID_PX, 0],
      ],
    },
    {
      type: "arrow",
      id: axisId("y"),
      x: originX,
      y: GRID_PX,
      points: [
        [0, 0],
        [0, -GRID_PX],
      ],
    },
  ];
  if (axes.xLabel?.trim()) {
    const underEnds = xRange === null ? below : below + TEXT_PX * 1.5;
    elements.push(axisText("x-label", GRID_PX - width(axes.xLabel), underEnds, axes.xLabel));
  }
  if (axes.yLabel?.trim()) elements.push(axisText("y-label", originX, -TEXT_PX * 3, axes.yLabel));
  if (xRange !== null) {
    const [low, high] = [String(xRange[0]), String(xRange[1])];
    elements.push(axisText("x-min", 0, below, low));
    elements.push(axisText("x-max", GRID_PX - width(high), below, high));
  }
  if (yRange !== null) {
    const [low, high] = [String(yRange[0]), String(yRange[1])];
    const left = (text: string) => originX - TEXT_PX / 2 - width(text);
    elements.push(axisText("y-min", left(low), GRID_PX - TEXT_PX * 1.5, low));
    elements.push(axisText("y-max", left(high), 0, high));
  }
  return elements;
}

/**
 * A canvas problem's starter drawing as Excalidraw skeleton elements, each under its starter id
 * and on the box `starterElementBox` gives it, so an untouched drawing summarises as unchanged.
 * Arrows run edge to edge between the elements they join; an axes background adds fixed axes.
 */
export function canvasStarter(
  canvas: Pick<LearningProblemCanvas, "background" | "axes" | "elements">,
): CanvasStarter {
  const starter = canvas.elements ?? [];
  const byId = new Map(starter.map((element) => [element.id, element]));
  const drawn = starter.flatMap((element) => {
    const compiled = starterElement(element, byId);
    return compiled === null ? [] : [compiled];
  });
  const axes = canvas.background === "axes" ? axesElements(canvas.axes ?? {}) : [];
  return {
    elements: [...axes, ...drawn],
    fixedIds: new Set([
      ...axes.map((element) => element.id),
      ...starter.filter((element) => element.fixed === true).map((element) => element.id),
    ]),
  };
}
