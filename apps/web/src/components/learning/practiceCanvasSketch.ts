import type { ChatImageAttachment, EnvironmentId } from "@aprende/contracts";
import { executeAtomQuery } from "@aprende/client-runtime/state/runtime";
import { create } from "zustand";

import type { ComposerImageAttachment } from "~/composerDraftStore";
import {
  awaitAttachmentUploads,
  getUploadedAttachments,
  releaseAttachmentUpload,
  startAttachmentUpload,
} from "~/lib/attachmentUploadQueue";
import { randomUUID } from "~/lib/utils";
import { appAtomRegistry } from "~/rpc/atomRegistry";
import { projectEnvironment } from "~/state/projects";
import { formatEnvironmentQueryError } from "~/state/query";
import { flushFileSave } from "../files/fileSaveSessions";
import { getOptimisticProjectFileQueryData } from "../files/projectFilesQueryState";

/** Where a recall question's sketch is saved, under the session folder. */
export const questionSketchPath = (questionId: string) =>
  `practice/sketches/${questionId}.excalidraw`;

/** What a canvas tab draws in: a canvas problem's sketch, or a recall question's. */
export const practiceCanvasTarget = {
  problem: (problemId: string, sketch: string) => ({
    problemId,
    folder: sketch.slice(0, sketch.lastIndexOf("/")),
  }),
  /** Labelled by the question, past a leading "Sketch" the tab's pencil already says. */
  question: (questionId: string, prompt: string) => ({
    questionId,
    label: sketchLabel(prompt),
  }),
};

/** A question as a tab label: only markdown decoration goes, since `_`, `$` or `(` can carry meaning. */
function sketchLabel(prompt: string): string {
  const plain = prompt
    .replace(/^[ \t]*[#>]+[ \t]*/gm, "")
    .replace(/`/g, "")
    .replace(/(\*{1,3})(?=\S)(.+?)(?<=\S)\1/g, "$2")
    .replace(/(\*{1,3})\s+\1/g, "")
    .replace(/\s+/g, " ")
    .trim();
  const rest = plain.replace(/^sketch(?::|\s)\s*/i, "");
  if (rest === "") return "Sketch";
  // A lowercase word starts the label; `useEffect`, `f(x)` or a variable `x` stays as written.
  const label =
    rest === plain
      ? rest
      : rest.replace(
          /^[a-z]{2,}(?=[\s.,:;!?]|$)/,
          (word) => word[0]!.toUpperCase() + word.slice(1),
        );
  const points = Array.from(label);
  if (points.length <= LABEL_MAX) return label;
  const cut = points.slice(0, LABEL_MAX - 1).join("");
  return `${cut.trimEnd()}…`;
}

/** The label is kept with the tab and closed views, and read whole in its tooltip. */
const LABEL_MAX = 100;

/** A canvas problem's sketch file: `relativePath` under the session folder `cwd`. */
export interface SketchFile {
  readonly environmentId: EnvironmentId;
  readonly cwd: string;
  readonly relativePath: string;
}

export type SketchRead = { readonly contents: string } | { readonly error: string } | null;

/** The server reads a project file only up to this size. */
const SKETCH_MAX_BYTES = 1024 * 1024;

/** Whether a sketch is too large for the server to read back. */
export function sketchTooLarge(contents: string): boolean {
  // A UTF-16 code unit is at most three bytes of UTF-8.
  if (contents.length * 3 <= SKETCH_MAX_BYTES) return false;
  return new TextEncoder().encode(contents).byteLength > SKETCH_MAX_BYTES;
}

export const sketchKey = (file: SketchFile) =>
  `${file.environmentId}\u0000${file.cwd}\u0000${file.relativePath}`;

/**
 * An open canvas's way to save its drawing as it is right now; false when the drawing on screen is
 * too large to save, so the file holds an older one.
 */
const sketchWriters = new Map<string, () => boolean>();

/** Lets `flushSketch` save the open canvas's drawing before it writes; returns the release. */
export function holdSketchWriter(file: SketchFile, write: () => boolean): () => void {
  const key = sketchKey(file);
  sketchWriters.set(key, write);
  return () => {
    if (sketchWriters.get(key) === write) sketchWriters.delete(key);
  };
}

/**
 * Saves the open canvas's drawing as it is right now, if a canvas has it open; false when what it
 * shows is too large to save.
 */
export function writeSketch(file: SketchFile): boolean {
  return sketchWriters.get(sketchKey(file))?.() ?? true;
}

const useDrawnStore = create<{ readonly drawn: ReadonlyMap<string, boolean> }>(() => ({
  drawn: new Map(),
}));

/** Records whether a sketch holds anything drawn, as last saved or read. */
export function noteSketchDrawn(file: SketchFile, drawn: boolean): void {
  const key = sketchKey(file);
  if (useDrawnStore.getState().drawn.get(key) === drawn) return;
  useDrawnStore.setState(({ drawn: before }) => ({ drawn: new Map(before).set(key, drawn) }));
}

/** Whether a sketch holds anything drawn; undefined until it was read or saved. */
export const useSketchDrawn = (file: SketchFile | null) =>
  useDrawnStore(({ drawn }) => (file === null ? undefined : drawn.get(sketchKey(file))));

/** As `useSketchDrawn`, as of now rather than the last render. */
export const sketchDrawn = (file: SketchFile) =>
  useDrawnStore.getState().drawn.get(sketchKey(file));

const useSubmittingStore = create<{ readonly sketches: ReadonlySet<string> }>(() => ({
  sketches: new Set(),
}));

/**
 * Marks a sketch as being handed in: its open canvas saves the drawing one last time, then stays
 * view only and saves nothing until the result is known.
 */
export function setSketchSubmitting(file: SketchFile, value: boolean): void {
  const key = sketchKey(file);
  if (value) writeSketch(file);
  useSubmittingStore.setState(({ sketches }) => {
    const next = new Set(sketches);
    if (value) next.add(key);
    else next.delete(key);
    return { sketches: next };
  });
}

export const useSketchSubmitting = (file: SketchFile) =>
  useSubmittingStore(({ sketches }) => sketches.has(sketchKey(file)));

/** Whether a sketch is being handed in, as of now rather than the last render. */
export const sketchSubmitting = (file: SketchFile) =>
  useSubmittingStore.getState().sketches.has(sketchKey(file));

/**
 * The sketch as saved, or null when there is none yet. `unsaved` includes edits still waiting to
 * be written, which is what the canvas reopens with; a submit reads only what the server reads.
 * `noun` is what the learner calls it: a question's sketch, a problem's drawing.
 */
export async function readSketch(
  file: SketchFile,
  unsaved: boolean,
  noun: string,
): Promise<SketchRead> {
  const pending = unsaved
    ? getOptimisticProjectFileQueryData(file.environmentId, file.cwd, file.relativePath)
    : null;
  if (pending !== null) return { contents: pending.contents };
  const result = await executeAtomQuery(
    appAtomRegistry,
    projectEnvironment.readFile({
      environmentId: file.environmentId,
      input: { cwd: file.cwd, relativePath: file.relativePath, allowMissing: true },
    }),
    { refresh: true, reportFailure: false },
  );
  if (result._tag !== "Success") return { error: formatEnvironmentQueryError(result.cause) };
  if (result.value.exists === false) return null;
  return result.value.truncated
    ? { error: `Your ${noun} is over 1 MB, too large to open or send. Undo what made it grow.` }
    : { contents: result.value.contents };
}

/**
 * Saves the open canvas's drawing, unless it is being handed in, and writes it now; false when
 * some of it stays unsaved.
 */
export function flushSketch(file: SketchFile): Promise<boolean> {
  writeSketch(file);
  return flushFileSave(file);
}

/**
 * Uploads a picture of the drawing; `release` forgets the upload once the submit is done. Null
 * when it did not upload.
 */
export async function uploadDrawing(
  environmentId: EnvironmentId,
  png: Blob,
): Promise<{ readonly attachment: ChatImageAttachment; readonly release: () => void } | null> {
  const file = new File([png], "drawing.png", { type: "image/png" });
  const image: ComposerImageAttachment = {
    type: "image",
    id: randomUUID(),
    name: file.name,
    mimeType: file.type,
    sizeBytes: file.size,
    previewUrl: "",
    file,
  };
  startAttachmentUpload({ environmentId, image });
  await awaitAttachmentUploads([image.id]);
  const attachment = getUploadedAttachments({ environmentId, images: [image] })?.[0];
  const release = () => releaseAttachmentUpload(image.id);
  if (attachment !== undefined)
    return {
      attachment: {
        type: "image",
        id: attachment.id,
        name: attachment.name,
        mimeType: attachment.mimeType,
        sizeBytes: attachment.sizeBytes,
      },
      release,
    };
  release();
  return null;
}

const EXCALIDRAW_ASSET_PATH = "/excalidraw/";

/** Excalidraw reads its font folder from the window when it loads; see vite/excalidrawFonts.ts. */
const withExcalidrawAssets =
  <A>(load: () => Promise<A>) =>
  () => {
    Object.assign(window, {
      EXCALIDRAW_ASSET_PATH: new URL(EXCALIDRAW_ASSET_PATH, window.location.href).href,
    });
    return load();
  };

export const loadPracticeCanvasPanel = withExcalidrawAssets(() => import("./PracticeCanvasPanel"));
export const loadPracticeCanvasScene = withExcalidrawAssets(() => import("./practiceCanvasScene"));
