import type { ChatImageAttachment, EnvironmentId } from "@aprende/contracts";
import { executeAtomQuery } from "@aprende/client-runtime/state/runtime";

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
import { flushFileSaveFolder } from "../files/fileSaveSessions";
import { getOptimisticProjectFileQueryData } from "../files/projectFilesQueryState";

/** A canvas problem's sketch file: `relativePath` under the session folder `cwd`. */
export interface SketchFile {
  readonly environmentId: EnvironmentId;
  readonly cwd: string;
  readonly relativePath: string;
}

export type SketchRead = { readonly contents: string } | { readonly error: string } | null;

const TOO_LARGE = "Your drawing is over 1 MB, too large to open or send. Undo what made it grow.";

/**
 * The sketch as saved, or null when there is none yet. `unsaved` includes edits still waiting to
 * be written, which is what the canvas reopens with; a submit reads only what the server reads.
 */
export async function readSketch(file: SketchFile, unsaved: boolean): Promise<SketchRead> {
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
  return result.value.truncated ? { error: TOO_LARGE } : { contents: result.value.contents };
}

/** Writes the sketch's pending edits now; false when some stay unsaved. */
export function flushSketch(file: SketchFile): Promise<boolean> {
  const slash = file.relativePath.lastIndexOf("/");
  return flushFileSaveFolder({
    environmentId: file.environmentId,
    cwd: file.cwd,
    folder: file.relativePath.slice(0, slash),
    files: [file.relativePath.slice(slash + 1)],
  });
}

/** Uploads a picture of the drawing; `release` forgets the upload once the submit is done. */
export async function uploadDrawing(
  environmentId: EnvironmentId,
  png: Blob,
): Promise<
  | { readonly attachment: ChatImageAttachment; readonly release: () => void }
  | { readonly error: string }
> {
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
  return { error: "The picture of your drawing did not upload. Submit it again." };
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
