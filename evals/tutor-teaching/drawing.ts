import type { LearningCanvasElement, LearningProblemCanvas } from "@aprende/contracts";

/** A scripted learner's saved drawing, in the `.excalidraw` shape the summary reads. */
export interface Scene {
  readonly elements: ReadonlyArray<Readonly<Record<string, unknown>>>;
}

const STARTER_TYPES: Readonly<Record<LearningCanvasElement["kind"], string>> = {
  box: "rectangle",
  ellipse: "ellipse",
  diamond: "diamond",
  text: "text",
  arrow: "arrow",
};

// Only the fields summarizeCanvasScene reads, without positions, so nothing reads as moved.
const compiled = (element: LearningCanvasElement) => {
  const label = element.label ?? "";
  const own = {
    id: element.id,
    type: STARTER_TYPES[element.kind],
    ...(element.kind === "arrow"
      ? { startBinding: { elementId: element.from }, endBinding: { elementId: element.to } }
      : {}),
  };
  if (element.kind === "text") return [{ ...own, originalText: label }];
  if (label.length === 0) return [own];
  const textId = `${element.id}-label`;
  return [
    { ...own, boundElements: [{ type: "text", id: textId }] },
    { id: textId, type: "text", originalText: label, containerId: element.id },
  ];
};

/** The starter as the learner first sees it, untouched. */
export const starterScene = (canvas: LearningProblemCanvas): Scene => ({
  elements: (canvas.elements ?? []).flatMap(compiled),
});

/** The starter with one text element added, so the drawing counts as changed. */
export const sceneWithNote = (canvas: LearningProblemCanvas, note: string): Scene => ({
  elements: [
    ...starterScene(canvas).elements,
    { id: "learner-note", type: "text", originalText: note },
  ],
});

/**
 * A wrong hand-in made from whatever starter the tutor posed: its first arrow the learner may
 * move turned around, else its first such labelled element deleted, else one unlabelled box added.
 */
export function wrongDrawing(canvas: LearningProblemCanvas): Scene {
  const starter = canvas.elements ?? [];
  const movable = starter.filter((element) => element.fixed !== true);
  const arrow = movable.find((element) => element.kind === "arrow");
  if (arrow !== undefined)
    return starterScene({
      ...canvas,
      elements: starter.map((element) =>
        element === arrow ? { ...element, from: arrow.to, to: arrow.from } : element,
      ),
    });
  const labelled = movable.find((element) => (element.label ?? "").trim().length > 0);
  if (labelled !== undefined)
    return starterScene({
      ...canvas,
      elements: starter.filter((element) => element !== labelled),
    });
  return {
    elements: [...starterScene(canvas).elements, { id: "learner-box", type: "rectangle" }],
  };
}
