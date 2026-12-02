import type { ChatImageAttachment } from "@aprende/contracts";
import { routeArrow } from "@aprende/shared/canvasStarter";

/** The fields of an Excalidraw element that a canvas problem reads; the rest passes through. */
export interface CanvasElement {
  readonly id: string;
  readonly type: string;
  readonly version: number;
  readonly versionNonce: number;
  readonly isDeleted: boolean;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly angle: number;
  readonly boundElements: ReadonlyArray<{ readonly id: string; readonly type: string }> | null;
  readonly containerId?: string | null;
  readonly text?: string;
  readonly originalText?: string;
  readonly fontSize?: number;
  readonly points?: ReadonlyArray<readonly [number, number]>;
  readonly lastCommittedPoint?: readonly [number, number] | null;
  readonly startBinding?: { readonly elementId: string } | null;
  readonly endBinding?: { readonly elementId: string } | null;
  readonly elbowed?: boolean;
}

/**
 * The scene with a line or arrow still being drawn point by point as finishing it would leave it:
 * without the point that follows the pointer, and gone when no segment is left. Excalidraw keeps
 * that point on touch, where it is the last tap.
 */
export function withoutPreviewPoint<E extends CanvasElement>(
  elements: ReadonlyArray<E>,
  drawing: { readonly multiElement: { readonly id: string } | null; readonly touch: boolean },
): ReadonlyArray<E> {
  const id = drawing.multiElement?.id;
  const line = elements.find((element) => element.id === id);
  if (drawing.touch || line?.points === undefined) return elements;
  if (line.points.at(-1) === line.lastCommittedPoint) return elements;
  const kept = line.points.slice(0, -1);
  if (kept.length < 2) return elements.filter((element) => element !== line);
  const xs = kept.map(([x]) => x);
  const ys = kept.map(([, y]) => y);
  const finished = {
    ...line,
    points: kept,
    width: Math.max(...xs) - Math.min(...xs),
    height: Math.max(...ys) - Math.min(...ys),
  };
  return elements.map((element) => (element === line ? finished : element));
}

/** The starter's fixed elements and their labels, as the starter compiled them. */
export function fixedReference<E extends CanvasElement>(
  starter: ReadonlyArray<E>,
  fixedIds: ReadonlySet<string>,
): ReadonlyMap<string, E> {
  return new Map(
    starter
      .filter(
        (element) =>
          fixedIds.has(element.id) ||
          (element.containerId != null && fixedIds.has(element.containerId)),
      )
      .map((element) => [element.id, element]),
  );
}

const TOLERANCE_PX = 0.5;
const near = (a: number, b: number) => Math.abs(a - b) <= TOLERANCE_PX;
const textIds = (element: CanvasElement) =>
  (element.boundElements ?? []).flatMap((bound) => (bound.type === "text" ? [bound.id] : []));
/** Whether two elements' points lie in the same places; a line's own origin may differ. */
const samePoints = (a: CanvasElement, b: CanvasElement) =>
  (a.points ?? []).length === (b.points ?? []).length &&
  (a.points ?? []).every(([x, y], index) => {
    const [bx, by] = b.points![index]!;
    return near(a.x + x, b.x + bx) && near(a.y + y, b.y + by);
  });

/** Whether `now` is no longer the fixed element the starter drew. */
function drifted(now: CanvasElement, starter: CanvasElement): boolean {
  if (now.isDeleted !== starter.isDeleted || now.type !== starter.type) return true;
  if (now.type === "text") {
    // A label follows its container, and any text is re-measured when its font loads.
    const placed =
      starter.containerId != null
        ? now.containerId === starter.containerId
        : now.containerId == null && near(now.x, starter.x) && near(now.y, starter.y);
    return (
      !placed ||
      !near(now.angle, starter.angle) ||
      (now.originalText ?? now.text) !== (starter.originalText ?? starter.text) ||
      now.fontSize !== starter.fontSize
    );
  }
  const textsNow = textIds(now);
  const textsThen = textIds(starter);
  // A line's box follows its points.
  const boxMoved =
    starter.points === undefined &&
    (!near(now.x, starter.x) ||
      !near(now.y, starter.y) ||
      !near(now.width, starter.width) ||
      !near(now.height, starter.height));
  // A fixed arrow keeps what it joins; where it runs is checked once its boxes are back.
  const joins = starter.startBinding != null || starter.endBinding != null;
  return (
    boxMoved ||
    !near(now.angle, starter.angle) ||
    (!joins && !samePoints(now, starter)) ||
    (now.elbowed ?? false) !== (starter.elbowed ?? false) ||
    (now.startBinding?.elementId ?? null) !== (starter.startBinding?.elementId ?? null) ||
    (now.endBinding?.elementId ?? null) !== (starter.endBinding?.elementId ?? null) ||
    textsNow.length !== textsThen.length ||
    textsNow.some((id) => !textsThen.includes(id))
  );
}

const bindsTo = (element: CanvasElement, ids: ReadonlySet<string>) =>
  ids.has(element.startBinding?.elementId ?? "") || ids.has(element.endBinding?.elementId ?? "");
const sameBindings = (a: CanvasElement, b: CanvasElement) =>
  (a.startBinding?.elementId ?? null) === (b.startBinding?.elementId ?? null) &&
  (a.endBinding?.elementId ?? null) === (b.endBinding?.elementId ?? null);
/** Whether `holder` should list `element` among its bound elements. */
const holds = (holder: CanvasElement, element: CanvasElement) =>
  !element.isDeleted &&
  (element.type === "text"
    ? element.containerId === holder.id
    : bindsTo(element, new Set([holder.id])));

const SHAPE_KINDS: Readonly<Record<string, "box" | "ellipse" | "diamond">> = {
  ellipse: "ellipse",
  diamond: "diamond",
};
const centre = (element: CanvasElement) =>
  [element.x + element.width / 2, element.y + element.height / 2] as const;

/** A line through `absolute` points, as Excalidraw keeps one: from its first, with its extent. */
function linePoints(absolute: ReadonlyArray<readonly [number, number]>) {
  const [[x, y]] = absolute as [readonly [number, number]];
  const points = absolute.map(([px, py]) => [px - x, py - y] as const);
  const xs = points.map(([px]) => px);
  const ys = points.map(([, py]) => py);
  return {
    x,
    y,
    points,
    width: Math.max(...xs) - Math.min(...xs),
    height: Math.max(...ys) - Math.min(...ys),
  };
}

/** `arrow` where the starter draws it between its ends as they are now; null when one is gone. */
function routedArrow<E extends CanvasElement>(
  arrow: E,
  at: (id: string) => CanvasElement | undefined,
): E | null {
  const from = arrow.startBinding == null ? undefined : at(arrow.startBinding.elementId);
  const to = arrow.endBinding == null ? undefined : at(arrow.endBinding.elementId);
  if (from === undefined || to === undefined || from.isDeleted || to.isDeleted) return null;
  const end = (element: CanvasElement) => ({
    ...element,
    kind: SHAPE_KINDS[element.type] ?? "box",
  });
  const { x, y, points } = routeArrow(end(from), from.id === to.id ? null : end(to));
  return { ...arrow, ...linePoints(points.map(([px, py]) => [x + px, y + py] as const)) };
}

/**
 * `arrow` laid out as in `before`, with each end moved as far as the box it is on moved since;
 * routed as the starter draws arrows when there is no `before`. `at` finds an element now.
 */
function placeArrow<E extends CanvasElement>(
  arrow: E,
  before: CanvasElement | undefined,
  at: (id: string) => CanvasElement | undefined,
  previous: ReadonlyMap<string, CanvasElement>,
): E {
  if (before?.points === undefined || before.points.length < 2)
    return routedArrow(arrow, at) ?? arrow;
  const shift = (binding: { readonly elementId: string } | null | undefined) => {
    const now = binding == null ? undefined : at(binding.elementId);
    const then = binding == null ? undefined : previous.get(binding.elementId);
    if (now === undefined || then === undefined || now.isDeleted) return [0, 0] as const;
    const [nx, ny] = centre(now);
    const [tx, ty] = centre(then);
    return [nx - tx, ny - ty] as const;
  };
  const absolute = before.points.map(([px, py]) => [before.x + px, before.y + py] as const);
  const moveEnd = (index: number, [dx, dy]: readonly [number, number]) => {
    const [px, py] = absolute[index]!;
    absolute[index] = [px + dx, py + dy];
  };
  moveEnd(0, shift(arrow.startBinding));
  moveEnd(absolute.length - 1, shift(arrow.endBinding));
  return { ...arrow, ...linePoints(absolute) };
}

/** `label` where Excalidraw puts an arrow's: on its middle point, or its middle segment's middle. */
function centredLabel<E extends CanvasElement>(arrow: CanvasElement, label: E): E {
  const points = arrow.points ?? [];
  const middle = (points.length - 1) / 2;
  const [ax, ay] = points[Math.floor(middle)] ?? [0, 0];
  const [bx, by] = points[Math.ceil(middle)] ?? [0, 0];
  return {
    ...label,
    x: arrow.x + (ax + bx) / 2 - label.width / 2,
    y: arrow.y + (ay + by) / 2 - label.height / 2,
  };
}

/**
 * The starter with each arrow routed between the elements it joins, label centred, as the canvas
 * keeps fixed arrows. Excalidraw's conversion nudges an arrow's ends and leaves it where its boxes
 * were before they grew to hold their labels.
 */
export function routeStarterArrows<E extends CanvasElement>(elements: ReadonlyArray<E>) {
  const byId = new Map(elements.map((element) => [element.id, element]));
  for (const element of elements) {
    const route = element.type === "arrow" ? routedArrow(element, (id) => byId.get(id)) : null;
    if (route === null) continue;
    byId.set(element.id, route);
    for (const labelId of textIds(route)) {
      const label = byId.get(labelId);
      if (label !== undefined) byId.set(labelId, centredLabel(route, label));
    }
  }
  return elements.map((element) => byId.get(element.id)!);
}

/**
 * A copy of the scene to compare later scenes with. Excalidraw edits its element objects, an
 * arrow's points among them, in place.
 */
export function snapshotScene<E extends CanvasElement>(elements: ReadonlyArray<E>) {
  return new Map(
    elements.map((element) => [
      element.id,
      element.points === undefined
        ? { ...element }
        : { ...element, points: element.points.map(([x, y]) => [x, y] as const) },
    ]),
  );
}

/**
 * The scene with fixed elements back as the starter drew them, or null when it already is. A
 * fixed arrow keeps its ends and label, and runs where the starter would draw it between where its
 * boxes are now. An arrow a restore dragged or let go of gets its ends back and runs as in
 * `previous`, the scene last kept, with each end moved as far as its box moved since.
 */
export function keepFixedElements<E extends CanvasElement>(
  current: ReadonlyArray<E>,
  reference: ReadonlyMap<string, E>,
  previous: ReadonlyMap<string, E>,
  nextNonce: () => number,
): ReadonlyArray<E> | null {
  const byId = new Map(current.map((element) => [element.id, element]));
  const bump = (element: E, after: CanvasElement | undefined): E => ({
    ...element,
    version: Math.max(element.version, after?.version ?? 0) + 1,
    versionNonce: nextNonce(),
  });
  const restored = new Map<string, E>();
  // A label typed into a fixed element that the starter left without one.
  for (const element of current)
    if (
      !element.isDeleted &&
      element.containerId != null &&
      reference.has(element.containerId) &&
      !reference.has(element.id)
    )
      restored.set(element.id, bump({ ...element, isDeleted: true }, element));
  for (const [id, starter] of reference) {
    const now = byId.get(id);
    if (now !== undefined && !drifted(now, starter)) continue;
    const arrows = (now?.boundElements ?? []).filter((bound) => bound.type !== "text");
    const labels = (starter.boundElements ?? []).filter((bound) => bound.type === "text");
    restored.set(
      id,
      bump(
        {
          ...starter,
          boundElements: labels.length + arrows.length === 0 ? null : [...labels, ...arrows],
        },
        now,
      ),
    );
    // Excalidraw moves a label with its container but never re-centres it when the container returns.
    for (const { id: labelId } of labels) {
      const label = reference.get(labelId);
      if (label !== undefined && !restored.has(labelId))
        restored.set(labelId, bump(label, byId.get(labelId)));
    }
    // An Alt drag moves the original and leaves its copy under it: the copy goes where it ended.
    if (now === undefined || now.isDeleted || starter.points !== undefined) continue;
    for (const copy of current) {
      if (reference.has(copy.id) || copy.isDeleted || copy.type !== starter.type) continue;
      if (!(near(copy.x, starter.x) && near(copy.y, starter.y))) continue;
      if (!(near(copy.width, starter.width) && near(copy.height, starter.height))) continue;
      for (const element of [copy, ...textIds(copy).flatMap((textId) => byId.get(textId) ?? [])])
        restored.set(
          element.id,
          bump(
            { ...element, x: element.x + now.x - starter.x, y: element.y + now.y - starter.y },
            element,
          ),
        );
    }
  }
  // An arrow on a fixed element that moving or deleting it moved or let go of keeps its ends;
  // where it runs follows where they are now.
  const moved = new Set(restored.keys());
  const at = (id: string) => restored.get(id) ?? byId.get(id);
  for (const element of current) {
    const before = previous.get(element.id);
    if (
      restored.has(element.id) ||
      reference.has(element.id) ||
      before === undefined ||
      !(bindsTo(element, moved) || bindsTo(before, moved)) ||
      (samePoints(element, before) && sameBindings(element, before))
    )
      continue;
    // Only to what is still there: a box deleted in the same gesture stays let go of.
    const end = <B extends { readonly elementId: string }>(then: B | null | undefined) =>
      then != null && at(then.elementId)?.isDeleted === false ? then : null;
    const rebound = {
      ...element,
      startBinding: end(before.startBinding) ?? element.startBinding ?? null,
      endBinding: end(before.endBinding) ?? element.endBinding ?? null,
    };
    restored.set(element.id, bump(placeArrow(rebound, before, at, previous), element));
  }
  // Whatever moved it: its box, itself, a drag of everything or an undo.
  for (const [id, starter] of reference) {
    if (starter.startBinding == null && starter.endBinding == null) continue;
    const now = at(id);
    const route = now === undefined || now.isDeleted ? null : routedArrow(now, at);
    if (now === undefined || route === null || samePoints(route, now)) continue;
    restored.set(id, restored.has(id) ? route : bump(route, now));
  }
  // Excalidraw places an arrow's label when it draws the arrow, and never again.
  for (const id of new Set([...restored.keys(), ...reference.keys()])) {
    const line = at(id);
    if (line?.points === undefined || line.isDeleted) continue;
    for (const labelId of textIds(line)) {
      const text = at(labelId);
      if (text === undefined || text.isDeleted || text.containerId !== id) continue;
      const placed = centredLabel(line, text);
      if (near(placed.x, text.x) && near(placed.y, text.y)) continue;
      restored.set(labelId, restored.has(labelId) ? placed : bump(placed, text));
    }
  }
  if (restored.size === 0) return null;
  const kept = current.map((element) => restored.get(element.id) ?? element);
  for (const [id, element] of restored) if (!byId.has(id)) kept.push(element);
  // Both ends of each binding that the restore made or broke agree.
  return kept.map((holder) => {
    if (holder.isDeleted) return holder;
    const listedBefore = holder.boundElements ?? [];
    let bound = listedBefore;
    for (const [id, element] of restored) {
      const should = holds(holder, element);
      const was = byId.get(id);
      const listed = bound.some((entry) => entry.id === id);
      if (id === holder.id || (was !== undefined && holds(holder, was) === should)) continue;
      if (listed === should) continue;
      bound = listed
        ? bound.filter((entry) => entry.id !== id)
        : [...bound, { id, type: element.type === "text" ? "text" : "arrow" }];
    }
    if (bound === listedBefore) return holder;
    const agreed = { ...holder, boundElements: bound.length === 0 ? null : bound };
    return restored.has(holder.id) ? agreed : bump(agreed, holder);
  });
}

/** The part of Excalidraw's state that opens something on screen besides the drawing. */
export interface CanvasChrome {
  readonly openDialog: object | null;
  readonly openSidebar: object | null;
  readonly showHyperlinkPopup: false | string;
  readonly contextMenu: object | null;
  readonly openMenu: string | null;
  readonly stats: { readonly open: boolean; readonly panels: number };
  readonly pasteDialog: { readonly shown: boolean };
  readonly activeTool: { readonly type: string; readonly locked: boolean };
}

/** The tools the toolbar keeps. */
const CANVAS_TOOLS = [
  "selection",
  "rectangle",
  "diamond",
  "ellipse",
  "arrow",
  "freedraw",
  "text",
  "eraser",
] as const;
const isCanvasTool = (type: string): type is (typeof CANVAS_TOOLS)[number] =>
  (CANVAS_TOOLS as ReadonlyArray<string>).includes(type);

/**
 * The state that shuts whatever the canvas shows that drawing an answer has no use for: Excalidraw's
 * dialogs (help, export, search, the command palette), its library, link editor, context menu, file
 * menu, stats and chart dialog. Null when nothing is open. However it opened: a key, a press, a menu.
 */
export function offTaskClosed<S extends CanvasChrome>(state: S) {
  const open =
    state.openDialog !== null ||
    state.openSidebar !== null ||
    state.showHyperlinkPopup !== false ||
    state.contextMenu !== null ||
    state.openMenu === "canvas" ||
    state.stats.open ||
    state.pasteDialog.shown;
  if (!open) return null;
  // "shape" is the style panel of the phone layout.
  const openMenu: S["openMenu"] | null = state.openMenu === "canvas" ? null : state.openMenu;
  return {
    openDialog: null,
    openSidebar: null,
    showHyperlinkPopup: false as const,
    contextMenu: null,
    openMenu,
    stats: { ...state.stats, open: false },
    pasteDialog: { shown: false as const, data: null },
  };
}

/** The tool to switch to when the one chosen is not in the toolbar, or is locked on; else null. */
export function offTaskTool(tool: CanvasChrome["activeTool"]) {
  if (!isCanvasTool(tool.type)) return { type: "selection" as const, locked: false };
  return tool.locked ? { type: tool.type, locked: false } : null;
}

/** The scene with no element locked, or null when none is: a locked one cannot be picked again. */
export function unlockElements<E extends CanvasElement & { readonly locked: boolean }>(
  elements: ReadonlyArray<E>,
  nonce: () => number,
): Array<E> | null {
  if (!elements.some((element) => element.locked && !element.isDeleted)) return null;
  return elements.map((element) =>
    element.locked && !element.isDeleted
      ? { ...element, locked: false, version: element.version + 1, versionNonce: nonce() }
      : element,
  );
}

const EXPORT_MAX_PX = 2000;
const EXPORT_SCALE = 2;

/** The picture's size: twice the drawing, with its longer side at most 2000 px. */
export function canvasExportSize(width: number, height: number) {
  const scale = Math.min(EXPORT_SCALE, EXPORT_MAX_PX / Math.max(width, height));
  return { width: Math.round(width * scale), height: Math.round(height * scale), scale };
}

export interface CanvasSubmitSteps {
  /** Saves pending edits to the sketch file; false when some stay unsaved. */
  readonly flush: () => Promise<boolean>;
  /** The sketch file as saved; null when there is none yet. */
  readonly readSketch: () => Promise<
    { readonly contents: string } | { readonly error: string } | null
  >;
  /** The picture of the sketch; null when nothing is drawn. */
  readonly exportPng: (contents: string) => Promise<Blob | null>;
  /** Uploads the picture; `release` forgets the upload once the submit is done with it. */
  readonly upload: (
    png: Blob,
  ) => Promise<{ readonly attachment: ChatImageAttachment; readonly release: () => void } | null>;
  /** Hands the work in; the server's refusal, or null. */
  readonly submit: (canvasImage: ChatImageAttachment | undefined) => Promise<string | null>;
}

/** How a hand-in's messages name the work, and how to try again. */
export interface HandInWording {
  readonly noun: string;
  /** Ends "…, then <again>." */
  readonly again: string;
  /** A sentence of its own. */
  readonly retry: string;
}

export const DRAWING_WORDING: HandInWording = {
  noun: "drawing",
  again: "submit again",
  retry: "Submit it again.",
};

export const SKETCH_WORDING: HandInWording = {
  noun: "sketch",
  again: "answer again",
  retry: "Answer again.",
};

/**
 * Hands in a sketch: the saved file, pictured afresh. Returns what to tell the learner when it
 * stops, or null once submitted.
 */
export async function submitCanvas(
  steps: CanvasSubmitSteps,
  options: {
    /** Hands in without a picture when one cannot be made, as giving up does. */
    readonly anyway: boolean;
    /** What to say when nothing is drawn; null hands in without a picture. */
    readonly blank: string | null;
    readonly wording: HandInWording;
  },
): Promise<string | null> {
  const { noun, again, retry } = options.wording;
  const withoutPicture = (problem: string | null) =>
    options.anyway || problem === null ? steps.submit(undefined) : problem;
  if (!(await steps.flush()))
    return withoutPicture(`Your ${noun} is not saved yet. Wait a moment, then ${again}.`);
  const sketch = await steps.readSketch();
  if (sketch === null) return withoutPicture(options.blank);
  if ("error" in sketch) return withoutPicture(sketch.error);
  const png = await steps.exportPng(sketch.contents).catch(() => undefined);
  if (png === null) return withoutPicture(options.blank);
  if (png === undefined)
    return withoutPicture(`Could not make a picture of your ${noun}. ${retry}`);
  const uploaded = await steps.upload(png);
  if (uploaded === null)
    return withoutPicture(`The picture of your ${noun} did not upload. ${retry}`);
  const refused = await steps.submit(uploaded.attachment);
  uploaded.release();
  return refused;
}
