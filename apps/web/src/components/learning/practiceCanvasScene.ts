import type { LearningProblemCanvas } from "@aprende/contracts";
import { canvasStarter } from "@aprende/shared/canvasStarter";
import {
  convertToExcalidrawElements,
  exportToBlob,
  exportToCanvas,
  FONT_FAMILY,
  isInvisiblySmallElement,
  restore,
  restoreElements,
} from "@excalidraw/excalidraw";
import type { ExcalidrawElement } from "@excalidraw/excalidraw/element/types";
import type { BinaryFiles } from "@excalidraw/excalidraw/types";

import { canvasExportSize, routeStarterArrows } from "./practiceCanvas.logic";

/**
 * How everything drawn on a practice canvas starts out: clean lines and a plain font, at the size
 * the starter's text has (Excalidraw's "large").
 */
export const CANVAS_STYLE = { roughness: 0, fontFamily: FONT_FAMILY.Nunito, fontSize: 28 } as const;

/** A label's id follows its element's, so a recompiled starter matches a saved one. */
const labelId = (containerId: string) => `label:${containerId}`;

/**
 * The starter drawing as Excalidraw elements, and the ids of its fixed elements. Every element
 * keeps its starter id and lands on the box the server's summary expects it on.
 */
export async function compileStarter(canvas: LearningProblemCanvas) {
  // Text is measured in whatever font is loaded, and a loaded font never re-measures it.
  // Exporting is Excalidraw's only public way to load the fonts a scene uses.
  await exportToCanvas({
    elements: convertStarter(canvas).elements,
    files: null,
    getDimensions: () => ({ width: 1, height: 1, scale: 1 }),
  });
  return convertStarter(canvas);
}

function convertStarter(canvas: LearningProblemCanvas) {
  const { elements, fixedIds } = canvasStarter(canvas);
  const styled = elements.map((element) => ({
    ...element,
    ...(element.type === "arrow" ? { points: element.points.map(([x, y]) => [x, y]) } : {}),
    roughness: CANVAS_STYLE.roughness,
    fontFamily: CANVAS_STYLE.fontFamily,
    ...("label" in element && element.label !== undefined
      ? { label: { ...element.label, fontFamily: CANVAS_STYLE.fontFamily } }
      : {}),
  }));
  const converted = convertToExcalidrawElements(
    styled as Parameters<typeof convertToExcalidrawElements>[0],
    { regenerateIds: false },
  );
  const renamed = new Map(
    converted.flatMap((element) =>
      element.type === "text" && element.containerId !== null
        ? [[element.id, labelId(element.containerId)] as const]
        : [],
    ),
  );
  // Converting moves a text that an arrow starts or ends at next to that arrow; put it back.
  const texts = new Map(
    elements.flatMap((element) => (element.type === "text" ? [[element.id, element]] : [])),
  );
  const compiled = converted.map((element): ExcalidrawElement => {
    const id = renamed.get(element.id) ?? element.id;
    const boundElements =
      element.boundElements?.map((bound) => ({
        ...bound,
        id: renamed.get(bound.id) ?? bound.id,
      })) ?? null;
    const text = texts.get(element.id);
    return { ...element, id, boundElements, ...(text ? { x: text.x, y: text.y } : {}) };
  });
  // In the shape a saved sketch reopens in, so the two compare field for field.
  return { elements: restoreElements(routeStarterArrows(compiled), null), fixedIds };
}

export interface CanvasScene {
  readonly elements: ReadonlyArray<ExcalidrawElement>;
  readonly files: BinaryFiles;
}

/** A saved sketch as Excalidraw restores it; throws when it is not a scene. */
export function parseScene(contents: string): CanvasScene {
  const scene: unknown = JSON.parse(contents);
  // Excalidraw restores anything without elements as an empty drawing, which would replace it.
  if (typeof scene !== "object" || scene === null || !Array.isArray(Reflect.get(scene, "elements")))
    throw new Error("Not an Excalidraw scene");
  const restored = restore(scene as Parameters<typeof restore>[0], null, null);
  // Links are not wanted on the canvas: one in a saved sketch would open another page on a click.
  return {
    elements: restored.elements.map((element) =>
      element.link === null ? element : { ...element, link: null },
    ),
    files: restored.files,
  };
}

/**
 * The drawing as a sketch file: what Excalidraw's own export writes, on one line, since indenting
 * a long freehand stroke doubles its size. The canvas keeps its own view settings.
 */
export function serializeScene(elements: ReadonlyArray<ExcalidrawElement>, files: BinaryFiles) {
  const drawn = elements.filter((element) => !element.isDeleted);
  return JSON.stringify({
    type: "excalidraw",
    version: 2,
    source: window.location.origin,
    // No element keeps a link, however one got onto the canvas.
    elements: drawn.map((element) =>
      "lastCommittedPoint" in element
        ? { ...element, link: null, lastCommittedPoint: null }
        : { ...element, link: null },
    ),
    appState: {},
    files: Object.fromEntries(
      drawn.flatMap((element) =>
        "fileId" in element && element.fileId !== null && files[element.fileId] !== undefined
          ? [[element.fileId, files[element.fileId]]]
          : [],
      ),
    ),
  });
}

/** What of a drawing its picture shows: Excalidraw drops invisibly small elements on opening. */
export const drawnElements = (elements: ReadonlyArray<ExcalidrawElement>) =>
  elements.filter((element) => !element.isDeleted && !isInvisiblySmallElement(element));

/** Whether a saved sketch's picture shows anything. One that cannot be read counts: it is not dropped. */
export function sketchHasDrawing(contents: string | null): boolean {
  if (contents === null) return false;
  try {
    return drawnElements(parseScene(contents).elements).length > 0;
  } catch {
    return true;
  }
}

/**
 * The saved sketch as the tutor sees it: light, on white, at twice its size up to 2000 px. Null
 * when nothing is drawn.
 */
export async function sketchPng(contents: string): Promise<Blob | null> {
  const scene = parseScene(contents);
  const elements = drawnElements(scene.elements);
  if (elements.length === 0) return null;
  return exportToBlob({
    elements,
    files: scene.files,
    mimeType: "image/png",
    appState: { exportBackground: true, viewBackgroundColor: "#ffffff", exportWithDarkMode: false },
    getDimensions: canvasExportSize,
  });
}
