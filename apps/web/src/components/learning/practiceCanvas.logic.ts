import type { ChatImageAttachment } from "@aprende/contracts";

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
  readonly startBinding?: { readonly elementId: string } | null;
  readonly endBinding?: { readonly elementId: string } | null;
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
    const placed = now.containerId != null || (near(now.x, starter.x) && near(now.y, starter.y));
    return (
      !placed ||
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
  return (
    boxMoved ||
    !near(now.angle, starter.angle) ||
    !samePoints(now, starter) ||
    (now.startBinding?.elementId ?? null) !== (starter.startBinding?.elementId ?? null) ||
    (now.endBinding?.elementId ?? null) !== (starter.endBinding?.elementId ?? null) ||
    textsNow.length !== textsThen.length ||
    textsNow.some((id) => !textsThen.includes(id))
  );
}

const bindsTo = (element: CanvasElement, ids: ReadonlySet<string>) =>
  ids.has(element.startBinding?.elementId ?? "") || ids.has(element.endBinding?.elementId ?? "");

/**
 * The scene with every fixed element back as the starter drew it, or null when none moved,
 * resized, turned, was relabelled or deleted. Arrows the learner bound to one stay bound; an arrow
 * dragged along with a fixed element goes back to where it was in `previous`, the scene last kept.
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
  }
  if (restored.size === 0) return null;
  const moved = new Set(restored.keys());
  for (const element of current) {
    const before = previous.get(element.id);
    if (
      restored.has(element.id) ||
      reference.has(element.id) ||
      before === undefined ||
      !bindsTo(element, moved) ||
      samePoints(element, before)
    )
      continue;
    restored.set(element.id, bump(before, element));
  }
  const kept = current.map((element) => restored.get(element.id) ?? element);
  for (const [id, element] of restored) if (!byId.has(id)) kept.push(element);
  return kept;
}

/**
 * Whether a scene at `version` is new work to save. Excalidraw reports selection, scrolling and
 * every pointer move of a drag as changes; only a settled scene with a new version is saved.
 */
export function sceneSaveGate(savedVersion: number) {
  let saved = savedVersion;
  return (version: number, gestureUnderWay: boolean) => {
    if (gestureUnderWay || version === saved) return false;
    saved = version;
    return true;
  };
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
  readonly exportPng: (contents: string) => Promise<Blob>;
  /** Uploads the picture; `release` forgets the upload once the submit is done with it. */
  readonly upload: (
    png: Blob,
  ) => Promise<
    | { readonly attachment: ChatImageAttachment; readonly release: () => void }
    | { readonly error: string }
  >;
  /** Hands the work in; the server's refusal, or null. */
  readonly submit: (canvasImage: ChatImageAttachment | undefined) => Promise<string | null>;
}

/**
 * Hands in a canvas problem: the saved sketch, pictured afresh. Returns what to tell the learner
 * when it stops, or null once submitted. Giving up never stops for want of a picture.
 */
export async function submitCanvas(
  gaveUp: boolean,
  steps: CanvasSubmitSteps,
): Promise<string | null> {
  const withoutPicture = (problem: string) => (gaveUp ? steps.submit(undefined) : problem);
  if (!(await steps.flush()))
    return withoutPicture("Your drawing is not saved yet. Wait a moment, then submit again.");
  const sketch = await steps.readSketch();
  if (sketch === null) return withoutPicture("Open the canvas and draw your answer first.");
  if ("error" in sketch) return withoutPicture(sketch.error);
  const png = await steps.exportPng(sketch.contents).catch(() => null);
  if (png === null)
    return withoutPicture("Could not make a picture of your drawing. Submit it again.");
  const uploaded = await steps.upload(png);
  if ("error" in uploaded) return withoutPicture(uploaded.error);
  const refused = await steps.submit(uploaded.attachment);
  uploaded.release();
  return refused;
}
