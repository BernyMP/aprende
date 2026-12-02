import type { ChatImageAttachment } from "@aprende/contracts";

import { submitCanvas } from "./practiceCanvas.logic";
import {
  flushSketch,
  loadPracticeCanvasScene,
  readSketch,
  setSketchSubmitting,
  type SketchFile,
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
    /** Hands the work in; the server's refusal, or null. */
    readonly submit: (image: ChatImageAttachment | undefined) => Promise<string | null>;
  },
): Promise<string | null> {
  // The file holds an older drawing than the canvas shows; only `anyway` hands that one in.
  if (!writeSketch(file) && !options.anyway)
    return "Your drawing is too large to hand in. Undo or erase some of it, then submit again.";
  setSketchSubmitting(file, true);
  const problem = await submitCanvas(
    {
      flush: () => flushSketch(file),
      readSketch: () => readSketch(file, false),
      exportPng: async (contents) => (await loadPracticeCanvasScene()).sketchPng(contents),
      upload: (png) => uploadDrawing(file.environmentId, png),
      submit: options.submit,
    },
    options,
  ).catch(() => "Your drawing was not sent. Submit it again.");
  if (problem !== null) setSketchSubmitting(file, false);
  return problem;
}
