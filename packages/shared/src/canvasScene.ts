import type { LearningCanvasElement } from "@aprende/contracts";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";

/** What the tutor reads of a learner's drawing, and whether it differs from the starter. */
export interface CanvasSceneSummary {
  readonly text: string;
  readonly changed: boolean;
}

const MAX_SUMMARY_CHARS = 2_000;
const MAX_LABEL_CHARS = 80;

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
}

const field = (value: unknown, key: string): unknown =>
  typeof value === "object" && value !== null ? (value as Record<string, unknown>)[key] : undefined;
const stringField = (value: unknown, key: string) => {
  const found = field(value, key);
  return typeof found === "string" ? found : null;
};

function readElement(raw: unknown): Element | null {
  const core = decodeElement(raw);
  if (Option.isNone(core) || field(raw, "isDeleted") === true) return null;
  const bound = field(raw, "boundElements");
  return {
    ...core.value,
    text: stringField(raw, "text") ?? "",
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
const STARTER_TYPES: Readonly<Record<LearningCanvasElement["kind"], string>> = {
  box: "rectangle",
  ellipse: "ellipse",
  diamond: "diamond",
  text: "text",
  arrow: "arrow",
};
const kindOf = (type: string) => KINDS[type] ?? type;
const KIND_ORDER = [...new Set(Object.values(KINDS))];
const kindRank = (kind: string) =>
  KIND_ORDER.includes(kind) ? KIND_ORDER.indexOf(kind) : KIND_ORDER.length;
const plural = (count: number, kind: string) =>
  `${count} ${kind}${count === 1 ? "" : kind.endsWith("x") ? "es" : "s"}`;

const oneLine = (text: string) => {
  const characters = Array.from(text.replace(/\s+/g, " ").trim());
  const kept = characters.slice(0, MAX_LABEL_CHARS).join("");
  return characters.length > MAX_LABEL_CHARS ? `${kept}…` : kept;
};
const quoted = (text: string) => `"${oneLine(text)}"`;

/**
 * A short plain-text account of a learner's `.excalidraw` scene for the tutor: what each element
 * is and says, how arrows connect, and what the learner added to or deleted from the `starter`.
 * Positions and styling are left out; the image carries layout. Null when it is not a scene.
 */
export function summarizeCanvasScene(
  scene: unknown,
  starter: { readonly elements: ReadonlyArray<LearningCanvasElement> },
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
  for (const element of live.values()) {
    for (const textId of element.boundTextIds) {
      const text = live.get(textId);
      if (text?.type === "text" && isContainer(element.id, text) && !labels.has(element.id)) {
        labels.set(element.id, text.text);
        boundTexts.add(textId);
      }
    }
  }
  for (const element of live.values())
    if (element.type === "text" && isContainer(element.containerId, element)) {
      labels.set(element.containerId!, element.text);
      boundTexts.add(element.id);
    }
  const labelOf = (element: Element) =>
    oneLine(element.type === "text" ? element.text : (labels.get(element.id) ?? ""));
  const shown = [...live.values()].filter((element) => !boundTexts.has(element.id));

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
    if (!joins) return label.length > 0 ? `${kind} ${quoted(label)}` : kind;
    const joined = `${kind} ${refer(element.from)} -> ${refer(element.to)}`;
    return label.length > 0 ? `${joined}, labelled ${quoted(label)}` : joined;
  };

  const starterById = new Map(starter.elements.map((element) => [element.id, element]));
  const fromStarter: Array<string> = [];
  const added: Array<string> = [];
  let changed = false;
  for (const element of shown) {
    const original = starterById.get(element.id);
    if (original === undefined) {
      added.push(describe(element));
      changed = true;
      continue;
    }
    const was = oneLine(original.label ?? "");
    const relabeled = labelOf(element) !== was;
    if (
      relabeled ||
      element.type !== STARTER_TYPES[original.kind] ||
      (original.kind === "arrow" &&
        (element.from !== (original.from ?? null) || element.to !== (original.to ?? null)))
    )
      changed = true;
    fromStarter.push(
      relabeled
        ? `${describe(element)} (was ${was.length > 0 ? quoted(was) : "unlabelled"})`
        : describe(element),
    );
  }
  const deleted = starter.elements.flatMap((element) => {
    if (shown.some((entry) => entry.id === element.id)) return [];
    changed = true;
    const label = oneLine(element.label ?? "");
    return [label.length > 0 ? `${element.kind} ${quoted(label)}` : element.kind];
  });

  if (shown.length === 0 && deleted.length === 0) return { text: "The drawing is empty.", changed };
  const counts = new Map<string, number>();
  for (const element of shown) {
    const kind = kindOf(element.type);
    counts.set(kind, (counts.get(kind) ?? 0) + 1);
  }
  const lines =
    shown.length === 0
      ? ["Nothing is left on the canvas."]
      : [
          [...counts]
            .toSorted(([left], [right]) => kindRank(left) - kindRank(right))
            .map(([kind, count]) => plural(count, kind))
            .join(", "),
        ];
  const sections = [
    ["From the starter:", fromStarter],
    ["Added by the learner:", added],
    ["Deleted from the starter:", deleted],
  ] as const;
  const items = sections.reduce((total, [, entries]) => total + entries.length, 0);
  let used = 0;
  let length = lines[0]!.length;
  for (const [heading, entries] of sections) {
    if (entries.length === 0) continue;
    for (const [index, entry] of entries.entries()) {
      const next = index === 0 ? [heading, `- ${entry}`] : [`- ${entry}`];
      const room = MAX_SUMMARY_CHARS - `\nand ${items - used} more.`.length;
      const cost = next.reduce((total, line) => total + line.length + 1, 0);
      if (length + cost > room) {
        lines.push(`and ${items - used} more.`);
        return { text: lines.join("\n"), changed };
      }
      lines.push(...next);
      length += cost;
      used += 1;
    }
  }
  return { text: lines.join("\n"), changed };
}
