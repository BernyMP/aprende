import "@excalidraw/excalidraw/index.css";
import "./practiceCanvas.css";

import { scopeThreadRef } from "@aprende/client-runtime/environment";
import type { EnvironmentId, LearningProblemCanvasView } from "@aprende/contracts";
import { CaptureUpdateAction, Excalidraw, getSceneVersion } from "@excalidraw/excalidraw";
import type { ExcalidrawElement } from "@excalidraw/excalidraw/element/types";
import type { AppState, BinaryFiles, ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import { type DragEvent, useEffect, useRef, useState } from "react";

import { useStableCallback } from "~/hooks/useStableCallback";
import { useRenderedAppearance } from "~/hooks/useTheme";
import type { PracticeCanvasSurface } from "~/rightPanelStore";
import { changeFileSaveSession, useFileSaveSession } from "../files/fileSaveSessions";
import { setProjectFileQueryData } from "../files/projectFilesQueryState";
import { fixedReference, keepFixedElements, sceneSaveGate } from "./practiceCanvas.logic";
import { CANVAS_STYLE, compileStarter, parseScene, serializeScene } from "./practiceCanvasScene";
import { flushSketch, readSketch, type SketchFile } from "./practiceCanvasSketch";
import { useLearningThread } from "./useLearningThread";

/** A canvas problem's drawing, in the learner's sketch file. The card holds its controls. */
export default function PracticeCanvasPanel(props: {
  readonly environmentId: EnvironmentId;
  readonly canvas: PracticeCanvasSurface;
  readonly cwd: string | undefined;
}) {
  const state = useLearningThread(scopeThreadRef(props.environmentId, props.canvas.threadId));
  if (state === null) return null;
  const problem = state.problems.find((entry) => entry.id === props.canvas.problemId);
  if (problem?.canvas == null) return <Notice>This problem is no longer in the lesson.</Notice>;
  if (props.cwd === undefined) return <Notice>Open the notebook's folder to draw.</Notice>;
  return (
    <CanvasEditor
      key={`${props.cwd}\u0000${problem.canvas.sketch}`}
      file={{
        environmentId: props.environmentId,
        cwd: props.cwd,
        relativePath: problem.canvas.sketch,
      }}
      canvas={problem.canvas}
      readOnly={problem.status !== "open"}
    />
  );
}

function Notice(props: { readonly children: string }) {
  return <p className="px-3 py-2 text-muted-foreground text-sm">{props.children}</p>;
}

interface OpenedSketch {
  readonly elements: ReadonlyArray<ExcalidrawElement>;
  readonly files: BinaryFiles;
  readonly reference: ReadonlyMap<string, ExcalidrawElement>;
}

/** The sketch file as the canvas opens it: the learner's drawing, or the starter when new. */
async function openSketch(
  file: SketchFile,
  canvas: LearningProblemCanvasView,
  readOnly: boolean,
): Promise<OpenedSketch | { readonly error: string }> {
  const [sketch, starter] = await Promise.all([readSketch(file, true), compileStarter(canvas)]);
  const reference = fixedReference(starter.elements, starter.fixedIds);
  if (sketch === null) {
    if (!readOnly) saveSketch(file, serializeScene(starter.elements, {}, {}));
    return { elements: starter.elements, files: {}, reference };
  }
  if ("error" in sketch) return sketch;
  try {
    const scene = parseScene(sketch.contents);
    return { elements: scene.elements, files: scene.files, reference };
  } catch {
    return {
      error: `${file.relativePath} is not a drawing this canvas can open. Fix or remove it, then open the canvas again.`,
    };
  }
}

function saveSketch(file: SketchFile, contents: string) {
  setProjectFileQueryData(file.environmentId, file.cwd, file.relativePath, contents);
  changeFileSaveSession(file, contents);
}

const ignorePending = () => {};

function CanvasEditor(props: {
  readonly file: SketchFile;
  readonly canvas: LearningProblemCanvasView;
  readonly readOnly: boolean;
}) {
  const { file } = props;
  const [opened, setOpened] = useState<OpenedSketch | { readonly error: string } | null>(null);
  useFileSaveSession(file, ignorePending);

  // oxlint-disable-next-line aprende/no-unreasoned-state-sync -- reads the learner's sketch file from the environment once when the canvas opens
  useEffect(() => {
    let current = true;
    // oxlint-disable-next-line react/exhaustive-effect-dependencies -- the canvas opens once per sketch file, with the spec and state it had then
    void openSketch(file, props.canvas, props.readOnly).then((result) => {
      if (current) setOpened(result);
    });
    return () => {
      current = false;
    };
  }, [file.environmentId, file.cwd, file.relativePath]);

  // oxlint-disable-next-line aprende/no-unreasoned-state-sync -- writes pending drawing edits when the page is hidden or closed
  useEffect(() => {
    const target = {
      environmentId: file.environmentId,
      cwd: file.cwd,
      relativePath: file.relativePath,
    };
    const flush = () => void flushSketch(target);
    const flushWhenHidden = () => {
      if (document.visibilityState === "hidden") flush();
    };
    document.addEventListener("visibilitychange", flushWhenHidden);
    window.addEventListener("pagehide", flush);
    return () => {
      document.removeEventListener("visibilitychange", flushWhenHidden);
      window.removeEventListener("pagehide", flush);
    };
  }, [file.environmentId, file.cwd, file.relativePath]);

  if (opened === null) return null;
  if ("error" in opened)
    return (
      <p role="alert" className="px-3 py-2 text-destructive text-sm">
        {opened.error}
      </p>
    );
  return (
    <Drawing
      file={file}
      opened={opened}
      readOnly={props.readOnly}
      grid={props.canvas.background !== "blank"}
    />
  );
}

/** Excalidraw reports every pointer move of a gesture; the scene is checked and saved after it. */
const gestureUnderWay = (appState: AppState) =>
  appState.newElement !== null ||
  appState.resizingElement !== null ||
  appState.multiElement !== null ||
  appState.editingTextElement !== null ||
  appState.selectedElementsAreBeingDragged ||
  appState.isResizing ||
  appState.isRotating ||
  appState.selectedLinearElement?.isDragging === true;

const nextNonce = () => Math.floor(Math.random() * 2 ** 31);

/** Dropping a scene file or a PNG with one inside would replace the drawing. */
const blockFileDrop = (event: DragEvent) => {
  if (!event.dataTransfer.types.includes("Files")) return;
  event.preventDefault();
  event.stopPropagation();
};

function Drawing(props: {
  readonly file: SketchFile;
  readonly opened: OpenedSketch;
  readonly readOnly: boolean;
  readonly grid: boolean;
}) {
  const { file, opened, readOnly } = props;
  const theme = useRenderedAppearance();
  const api = useRef<ExcalidrawImperativeAPI | null>(null);
  const saved = useRef<{
    readonly gate: (version: number, gesture: boolean) => boolean;
    previous: ReadonlyMap<string, ExcalidrawElement>;
    restored: boolean;
  } | null>(null);
  const fitted = useRef(false);
  const [initialData] = useState(() => ({
    elements: opened.elements,
    files: opened.files,
    appState: {
      viewBackgroundColor: "#ffffff",
      gridSize: 20,
      gridStep: 2,
      currentItemRoughness: CANVAS_STYLE.roughness,
      currentItemFontFamily: CANVAS_STYLE.fontFamily,
    },
    scrollToContent: true,
  }));

  const onChange = useStableCallback(
    (elements: ReadonlyArray<ExcalidrawElement>, appState: AppState, files: BinaryFiles) => {
      // The panel is narrower than the starter's grid; show all of it once the scene is in.
      if (!fitted.current && api.current !== null) {
        fitted.current = true;
        api.current.scrollToContent(undefined, {
          fitToViewport: true,
          viewportZoomFactor: 0.85,
          maxZoom: 1,
          animate: false,
        });
      }
      if (readOnly) return;
      if (saved.current === null)
        saved.current = {
          gate: sceneSaveGate(getSceneVersion(opened.elements)),
          previous: new Map(opened.elements.map((element) => [element.id, element])),
          restored: false,
        };
      const state = saved.current;
      if (!state.gate(getSceneVersion(elements), gestureUnderWay(appState))) return;
      // Put back what the learner moved of a fixed element; the change that makes saves the scene.
      const kept = state.restored
        ? null
        : keepFixedElements(elements, opened.reference, state.previous, nextNonce);
      if (kept !== null && api.current !== null) {
        state.restored = true;
        api.current.updateScene({ elements: kept, captureUpdate: CaptureUpdateAction.NEVER });
        return;
      }
      state.restored = false;
      state.previous = new Map(elements.map((element) => [element.id, element]));
      saveSketch(file, serializeScene(elements, appState, files));
    },
  );

  return (
    <div className="flex h-full min-h-0 flex-col">
      {readOnly ? (
        <p className="border-b px-3 py-1.5 text-muted-foreground text-xs">
          View only: this drawing was handed in.
        </p>
      ) : null}
      <div
        role="application"
        aria-label="Drawing canvas"
        aria-roledescription="canvas"
        data-practice-canvas
        className="relative min-h-0 flex-1"
        onDragOverCapture={blockFileDrop}
        onDropCapture={blockFileDrop}
      >
        <Excalidraw
          excalidrawAPI={(instance) => {
            api.current = instance;
          }}
          initialData={initialData}
          onChange={onChange}
          onPaste={(_data, event) => (event?.clipboardData?.files.length ?? 0) === 0}
          theme={theme}
          viewModeEnabled={readOnly}
          zenModeEnabled={false}
          gridModeEnabled={props.grid}
          objectsSnapModeEnabled={false}
          aiEnabled={false}
          validateEmbeddable={false}
          UIOptions={{
            canvasActions: {
              export: false,
              loadScene: false,
              saveToActiveFile: false,
              saveAsImage: false,
              clearCanvas: false,
              changeViewBackgroundColor: false,
              toggleTheme: null,
            },
            tools: { image: false },
          }}
        />
      </div>
    </div>
  );
}
