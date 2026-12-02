import { LEARNING_MAX_CANVAS_LABEL_CHARS, type LearningCanvasElement } from "@aprende/contracts";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";

/** What the tutor reads of a learner's drawing, and whether it differs from the starter. */
export interface CanvasSceneSummary {
  readonly text: string;
  readonly changed: boolean;
}

const MAX_SUMMARY_CHARS = 2_000;

// Only what names an element and how it connects; the rest of a scene is never read.
const SceneFile = Schema.Struct({ elements: Schema.Array(Schema.Unknown) });
const SceneElement = Schema.Struct({ id: Schema.String, type: Schema.String });
const decodeScene = Schema.decodeUnknownOption(SceneFile);
const decodeElement = Schema.decodeUnknownOption(SceneElement);

interface Element {
  readonly id: string;
  readonly type: string;
  readonly text: string;
  readonly containerId: string | null;
  readonly boundTextIds: ReadonlyArray<string>;
  readonly from: string | null;
  readonly to: string | null;
  readonly x: number | null;
  readonly y: number | null;
}

const field = (value: unknown, key: string): unknown =>
  typeof value === "object" && value !== null ? (value as Record<string, unknown>)[key] : undefined;
const stringField = (value: unknown, key: string) => {
  const found = field(value, key);
  return typeof found === "string" ? found : null;
};
const numberField = (value: unknown, key: string) => {
  const found = field(value, key);
  return typeof found === "number" && Number.isFinite(found) ? found : null;
};

/**
 * A label as the summary prints it: one line, no control codes, at most the label cap, and no
 * double quote, so it cannot close its own quotes and fake a note or another entry.
 */
const oneLine = (text: string) => {
  const characters = Array.from(
    text
      .replace(/\s+/g, " ")
      .replace(/\p{Cc}/gu, "")
      .replaceAll('"', "'")
      .trim(),
  );
  const kept = characters.slice(0, LEARNING_MAX_CANVAS_LABEL_CHARS).join("");
  return characters.length > LEARNING_MAX_CANVAS_LABEL_CHARS ? `${kept}…` : kept;
};

function readElement(raw: unknown): Element | null {
  const core = decodeElement(raw);
  if (Option.isNone(core) || field(raw, "isDeleted") === true) return null;
  const bound = field(raw, "boundElements");
  return {
    ...core.value,
    // `text` is wrapped to the shape's width; `originalText` is what was typed.
    // Normalised once here: a label is read again for every arrow that points at it.
    text: oneLine(stringField(raw, "originalText") ?? stringField(raw, "text") ?? ""),
    containerId: stringField(raw, "containerId"),
    boundTextIds: Array.isArray(bound)
      ? bound.flatMap((entry) =>
          field(entry, "type") === "text" && typeof field(entry, "id") === "string"
            ? [field(entry, "id") as string]
            : [],
        )
      : [],
    from: stringField(field(raw, "startBinding"), "elementId"),
    to: stringField(field(raw, "endBinding"), "elementId"),
    x: numberField(raw, "x"),
    y: numberField(raw, "y"),
  };
}

/** Pixels per starter grid cell. */
export const CANVAS_CELL_PX = 40;
/**
 * Ids of the elements an axes background draws. Starter ids cannot hold a colon, so none can
 * collide; the summary leaves these out, as they are neither the starter's nor the learner's.
 */
export const CANVAS_AXES_ID_PREFIX = "axes:";
const DEFAULT_CELLS: Readonly<
  Record<Exclude<LearningCanvasElement["kind"], "arrow">, { w: number; h: number }>
> = {
  box: { w: 4, h: 2 },
  ellipse: { w: 3, h: 2 },
  diamond: { w: 3, h: 3 },
  text: { w: 4, h: 1 },
};

/**
 * Where a starter element sits in scene pixels, or null for an arrow. The client compiles the
 * starter with this same mapping, so an untouched element is where the summary expects it.
 */
export function starterElementBox(element: LearningCanvasElement): {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
} | null {
  if (element.kind === "arrow" || element.x === undefined || element.y === undefined) return null;
  const cells = DEFAULT_CELLS[element.kind];
  return {
    x: element.x * CANVAS_CELL_PX,
    y: element.y * CANVAS_CELL_PX,
    width: (element.w ?? cells.w) * CANVAS_CELL_PX,
    height: (element.h ?? cells.h) * CANVAS_CELL_PX,
  };
}

const KINDS: Readonly<Record<string, string>> = {
  rectangle: "box",
  ellipse: "ellipse",
  diamond: "diamond",
  text: "text",
  arrow: "arrow",
  line: "line",
  freedraw: "freehand stroke",
  image: "image",
  frame: "frame",
  magicframe: "frame",
};
const OTHER_KIND = "other shape";
const STARTER_TYPES: Readonly<Record<LearningCanvasElement["kind"], string>> = {
  box: "rectangle",
  ellipse: "ellipse",
  diamond: "diamond",
  text: "text",
  arrow: "arrow",
};
// A scene names its own types; only known ones are named back, so none can inject text.
const kindOf = (type: string) => (Object.hasOwn(KINDS, type) ? KINDS[type]! : OTHER_KIND);
const KIND_ORDER = [...new Set(Object.values(KINDS)), OTHER_KIND];
const plural = (count: number, kind: string) =>
  `${count} ${kind}${count === 1 ? "" : kind.endsWith("x") ? "es" : "s"}`;
const MOVE_TOLERANCE_PX = CANVAS_CELL_PX / 4;

// Labels are already one line; quoting them again would cut a long one a second time.
const quoted = (label: string) => `"${label}"`;
const named = (kind: string, label: string) =>
  label.length > 0 ? `${kind} ${quoted(label)}` : kind;
const joined = (kind: string, from: string, to: string, label: string) => {
  const line = `${kind} ${from} -> ${to}`;
  return label.length > 0 ? `${line}, labelled ${quoted(label)}` : line;
};

interface Section {
  readonly heading: string;
  readonly entries: ReadonlyArray<string>;
  /** Entries on the heading's line, separated by commas, instead of one per line. */
  readonly inline?: boolean;
}

/** The lines in order, cut where the next would pass the cap, counting the entries left out. */
function render(first: string, sections: ReadonlyArray<Section>): string {
  const total = sections.reduce((sum, section) => sum + section.entries.length, 0);
  let text = first;
  let used = 0;
  for (const { heading, entries, inline } of sections)
    for (const [index, entry] of entries.entries()) {
      const piece = inline
        ? index === 0
          ? `\n${heading} ${entry}`
          : `, ${entry}`
        : `${index === 0 ? `\n${heading}` : ""}\n- ${entry}`;
      if (text.length + piece.length > MAX_SUMMARY_CHARS - `\nand ${total - used} more.`.length)
        return `${text}\nand ${total - used} more.`;
      text += piece;
      used += 1;
    }
  return text;
}

/**
 * A short plain-text account of a learner's `.excalidraw` scene for the tutor: what each element
 * is and says, how arrows connect, and what the learner added to, changed in, moved in or deleted
 * from the `starter`. Coordinates and styling are left out; the image carries layout. Null when it
 * is not a scene.
 */
export function summarizeCanvasScene(
  scene: unknown,
  starter: { readonly elements?: ReadonlyArray<LearningCanvasElement> | undefined },
): CanvasSceneSummary | null {
  const file = decodeScene(scene);
  if (Option.isNone(file)) return null;
  const live = new Map<string, Element>();
  for (const raw of file.value.elements) {
    const element = readElement(raw);
    if (element !== null && element.type !== "selection") live.set(element.id, element);
  }
  const isContainer = (id: string | null, text: Element) =>
    id !== null && id !== text.id && live.has(id) && live.get(id)!.type !== "text";
  const labels = new Map<string, string>();
  const boundTexts = new Set<string>();
  for (const element of live.values())
    for (const textId of element.boundTextIds) {
      const text = live.get(textId);
      if (text?.type === "text" && isContainer(element.id, text) && !labels.has(element.id)) {
        labels.set(element.id, text.text);
        boundTexts.add(textId);
      }
    }
  for (const element of live.values())
    if (element.type === "text" && isContainer(element.containerId, element)) {
      labels.set(element.containerId!, element.text);
      boundTexts.add(element.id);
    }
  const labelOf = (element: Element) =>
    element.type === "text" ? element.text : (labels.get(element.id) ?? "");
  const shown = [...live.values()].filter(
    (element) => !boundTexts.has(element.id) && !element.id.startsWith(CANVAS_AXES_ID_PREFIX),
  );

  const refer = (id: string | null) => {
    const target = id === null ? undefined : live.get(id);
    if (target === undefined || boundTexts.has(target.id)) return "(unattached)";
    const label = labelOf(target);
    return label.length > 0 ? quoted(label) : kindOf(target.type);
  };
  const describe = (element: Element) => {
    const kind = kindOf(element.type);
    const label = labelOf(element);
    const joins =
      element.type === "arrow" ||
      (element.type === "line" && (element.from !== null || element.to !== null));
    if (!joins) return named(kind, label);
    const loop = element.from !== null && element.from === element.to && live.has(element.from);
    return joined(kind, refer(element.from), loop ? "itself" : refer(element.to), label);
  };

  const starterElements = starter.elements ?? [];
  const starterById = new Map(starterElements.map((element) => [element.id, element]));
  const starterRef = (id: string | undefined) => {
    const target = id === undefined ? undefined : starterById.get(id);
    if (target === undefined) return "(unattached)";
    const label = oneLine(target.label ?? "");
    return label.length > 0 ? quoted(label) : target.kind;
  };
  const describeStarter = (element: LearningCanvasElement) => {
    const label = oneLine(element.label ?? "");
    if (element.kind !== "arrow") return named(element.kind, label);
    const loop = element.from === element.to;
    return joined(
      "arrow",
      starterRef(element.from),
      loop ? "itself" : starterRef(element.to),
      label,
    );
  };
  const wasMoved = (element: Element, original: LearningCanvasElement) => {
    const box = starterElementBox(original);
    if (box === null || element.x === null || element.y === null) return false;
    return (
      Math.abs(element.x - box.x) > MOVE_TOLERANCE_PX ||
      Math.abs(element.y - box.y) > MOVE_TOLERANCE_PX
    );
  };

  const fromStarter: Array<string> = [];
  const moved: Array<string> = [];
  const added: Array<string> = [];
  let altered = false;
  for (const element of shown) {
    const original = starterById.get(element.id);
    if (original === undefined) {
      added.push(describe(element));
      continue;
    }
    const changedHere =
      labelOf(element) !== oneLine(original.label ?? "") ||
      element.type !== STARTER_TYPES[original.kind] ||
      (original.kind === "arrow" &&
        (element.from !== (original.from ?? null) || element.to !== (original.to ?? null)));
    altered ||= changedHere;
    fromStarter.push(
      changedHere ? `${describe(element)} (was ${describeStarter(original)})` : describe(element),
    );
    if (wasMoved(element, original)) moved.push(describe(element));
  }
  const deleted = starterElements
    .filter((element) => !shown.some((entry) => entry.id === element.id))
    .map(describeStarter);
  const changed = altered || added.length > 0 || moved.length > 0 || deleted.length > 0;

  if (shown.length === 0 && deleted.length === 0) return { text: "The drawing is empty.", changed };
  const counts = new Map<string, number>();
  for (const element of shown) {
    const kind = kindOf(element.type);
    counts.set(kind, (counts.get(kind) ?? 0) + 1);
  }
  const first =
    shown.length === 0
      ? "Nothing is left on the canvas."
      : KIND_ORDER.filter((kind) => counts.has(kind))
          .map((kind) => plural(counts.get(kind)!, kind))
          .join(", ");
  const text = render(first, [
    { heading: "From the starter:", entries: fromStarter },
    { heading: "Moved by the learner:", entries: moved, inline: true },
    { heading: "Added by the learner:", entries: added },
    { heading: "Deleted from the starter:", entries: deleted },
  ]);
  return { text, changed };
}
