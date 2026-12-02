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
 * A wrong hand-in made from whatever starter the tutor posed. It turns round the first arrow the
 * learner may move that joins two elements; with none, it adds `label` under the labelled element
 * with the most arrows out, which in a binary tree with a full node has no room for it.
 */
export function wrongDrawing(canvas: LearningProblemCanvas, label: string): Scene {
  const starter = canvas.elements ?? [];
  const arrow = starter.find(
    (element) => element.kind === "arrow" && element.fixed !== true && element.from !== element.to,
  );
  if (arrow !== undefined)
    return starterScene({
      ...canvas,
      elements: starter.map((element) =>
        element === arrow ? { ...element, from: arrow.to, to: arrow.from } : element,
      ),
    });
  const outCount = (id: string) =>
    starter.filter((element) => element.kind === "arrow" && element.from === id).length;
  const parent = starter
    .filter((element) => element.kind !== "arrow" && (element.label ?? "").trim().length > 0)
    .reduce<LearningCanvasElement | undefined>(
      (best, element) =>
        best === undefined || outCount(element.id) > outCount(best.id) ? element : best,
      undefined,
    );
  const node: LearningCanvasElement = { id: "learner-node", kind: "ellipse", label, x: 0, y: 0 };
  return starterScene({
    ...canvas,
    elements: [
      ...starter,
      node,
      ...(parent === undefined
        ? []
        : [{ id: "learner-edge", kind: "arrow" as const, from: parent.id, to: node.id }]),
    ],
  });
}
