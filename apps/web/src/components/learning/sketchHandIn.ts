import type { ChatImageAttachment } from "@aprende/contracts";

import { type HandInWording, SKETCH_WORDING, submitCanvas } from "./practiceCanvas.logic";
import {
  flushSketch,
  loadPracticeCanvasScene,
  noteSketchDrawn,
  readSketch,
  setSketchSubmitting,
  sketchDrawn,
  type SketchFile,
  sketchKey,
  uploadDrawing,
  writeSketch,
} from "./practiceCanvasSketch";

/**
 * Hands in a sketch with a picture made from its saved file. Its canvas is view only from the
 * start until the result is known, and after a success, since the reply can arrive before the new
 * state does. Returns what to tell the learner when it stops, or null once handed in.
 */
export async function handInSketch(
  file: SketchFile,
  options: {
    /** Hands in without a picture when one cannot be made, as giving up does. */
    readonly anyway: boolean;
    /** What to say when nothing is drawn; null hands in without a picture. */
    readonly blank: string | null;
    readonly wording: HandInWording;
    /** Hands the work in; the server's refusal, or null. */
    readonly submit: (image: ChatImageAttachment | undefined) => Promise<string | null>;
  },
): Promise<string | null> {
  const { noun, again, retry } = options.wording;
  // The file holds an older drawing than the canvas shows; only `anyway` hands that one in.
  if (!writeSketch(file) && !options.anyway)
    return `Your ${noun} is too large to hand in. Undo or erase some of it, then ${again}.`;
  setSketchSubmitting(file, true);
  const problem = await submitCanvas(
    {
      flush: () => flushSketch(file),
      readSketch: () => readSketch(file, false, noun),
      exportPng: async (contents) => (await loadPracticeCanvasScene()).sketchPng(contents),
      upload: (png) => uploadDrawing(file.environmentId, png),
      submit: options.submit,
    },
    options,
  ).catch(() => `Your ${noun} was not sent. ${retry}`);
  if (problem !== null) setSketchSubmitting(file, false);
  return problem;
}

const checks = new Map<string, Promise<boolean | null>>();

/**
 * Whether a sketch holds a drawing, reading its file when no canvas has said yet: one read at a
 * time, shared by whoever asks. Null when the file, or the code that reads it, could not be
 * loaded; it never rejects.
 */
export function checkSketchDrawn(file: SketchFile): Promise<boolean | null> {
  const known = sketchDrawn(file);
  if (known !== undefined) return Promise.resolve(known);
  const key = sketchKey(file);
  const running = checks.get(key);
  if (running !== undefined) return running;
  const check = readSketch(file, true, SKETCH_WORDING.noun)
    .then(async (read) => {
      if (read !== null && "error" in read) return null;
      const drawn =
        read !== null && (await loadPracticeCanvasScene()).sketchHasDrawing(read.contents);
      // A canvas that saved meanwhile knows better than this read.
      if (sketchDrawn(file) === undefined) noteSketchDrawn(file, drawn);
      return sketchDrawn(file) ?? drawn;
    })
    .catch(() => null)
    .finally(() => checks.delete(key));
  checks.set(key, check);
  return check;
}
