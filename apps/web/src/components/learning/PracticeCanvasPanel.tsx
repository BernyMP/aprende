import "@excalidraw/excalidraw/index.css";
import "./practiceCanvas.css";

import { scopeThreadRef } from "@aprende/client-runtime/environment";
import type {
  EnvironmentId,
  LearningProblemCanvasView,
  LearningProblemView,
  LearningQuestionView,
  LearningThreadState,
} from "@aprende/contracts";
import {
  CaptureUpdateAction,
  Excalidraw,
  getSceneVersion,
  mutateElement,
} from "@excalidraw/excalidraw";
import type { ExcalidrawElement } from "@excalidraw/excalidraw/element/types";
import type {
  AppState,
  BinaryFiles,
  ExcalidrawImperativeAPI,
  ExcalidrawProps,
} from "@excalidraw/excalidraw/types";
import {
  type DragEvent,
  type KeyboardEvent,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";

import { useStableCallback } from "~/hooks/useStableCallback";
import { useRenderedAppearance } from "~/hooks/useTheme";
import { isMacPlatform } from "~/lib/utils";
import type { PracticeCanvasSurface } from "~/rightPanelStore";
import { changeFileSaveSession, useFileSaveSession } from "../files/fileSaveSessions";
import { setProjectFileQueryData } from "../files/projectFilesQueryState";
import {
  fixedReference,
  keepFixedElements,
  offTaskClosed,
  offTaskTool,
  snapshotScene,
  unlockElements,
  withoutPreviewPoint,
} from "./practiceCanvas.logic";
import {
  CANVAS_STYLE,
  compileStarter,
  drawnElements,
  parseScene,
  serializeScene,
} from "./practiceCanvasScene";
import {
  flushSketch,
  holdSketchWriter,
  noteSketchDrawn,
  questionSketchPath,
  readSketch,
  type SketchFile,
  sketchSubmitting,
  sketchTooLarge,
  useSketchSubmitting,
  writeSketch,
} from "./practiceCanvasSketch";
import { useLearningThread } from "./useLearningThread";

/** A blank canvas, as a recall question's sketch starts. */
const BLANK_CANVAS = { background: "blank", elements: [] } as const;

/**
 * A canvas problem's drawing, or a recall question's sketch, in the learner's sketch file. The
 * card holds its controls.
 */
export default function PracticeCanvasPanel(props: {
  readonly environmentId: EnvironmentId;
  readonly canvas: PracticeCanvasSurface;
  readonly cwd: string | undefined;
}) {
  const state = useLearningThread(scopeThreadRef(props.environmentId, props.canvas.threadId));
  if (state === null) return null;
  const target = canvasTarget(state, props.canvas);
  if (target === null)
    return (
      <Notice>
        {"questionId" in props.canvas
          ? "This question is no longer in the lesson."
          : "This problem is no longer in the lesson."}
      </Notice>
    );
  if (props.cwd === undefined) return <Notice>Open the notebook's folder to draw.</Notice>;
  return (
    <CanvasEditor
      key={`${props.cwd}\u0000${target.canvas.sketch}`}
      file={{
        environmentId: props.environmentId,
        cwd: props.cwd,
        relativePath: target.canvas.sketch,
      }}
      canvas={target.canvas}
      viewOnly={target.viewOnly}
      noun={target.noun}
    />
  );
}

/** What the canvas draws in, and why it is view only; null when its card is gone. */
function canvasTarget(
  state: Pick<LearningThreadState, "problems" | "questions">,
  canvas: PracticeCanvasSurface,
): {
  readonly canvas: LearningProblemCanvasView;
  readonly viewOnly: ViewOnly | null;
  /** What the learner calls it: a question's sketch, a problem's drawing. */
  readonly noun: string;
} | null {
  if ("questionId" in canvas) {
    const question = state.questions.find((entry) => entry.id === canvas.questionId);
    if (question === undefined) return null;
    return {
      canvas: { ...BLANK_CANVAS, sketch: questionSketchPath(question.id) },
      viewOnly: questionViewOnly(question),
      noun: "sketch",
    };
  }
  const problem = state.problems.find((entry) => entry.id === canvas.problemId);
  if (problem?.canvas == null) return null;
  return { canvas: problem.canvas, viewOnly: problemViewOnly(problem), noun: "drawing" };
}

interface ViewOnly {
  readonly text: string;
  /** Whether a drawing went in with it; a skip hands nothing in. */
  readonly handedIn: boolean;
}

/** Why the drawing can no longer change, or null while the problem is open. */
function problemViewOnly(problem: LearningProblemView): ViewOnly | null {
  if (problem.status === "open") return null;
  if (problem.status === "skipped")
    return { text: "View only: this problem was skipped.", handedIn: false };
  if (problem.attempt?.gaveUp === true)
    return { text: "View only: you gave up on this problem.", handedIn: true };
  return { text: "View only: this drawing was handed in.", handedIn: true };
}

/** Why the sketch can no longer change, or null while the question is open. */
function questionViewOnly(question: LearningQuestionView): ViewOnly | null {
  if (question.status === "open") return null;
  if (question.status === "skipped")
    return { text: "View only: this question was replaced.", handedIn: false };
  if (question.answer?.sketch !== undefined)
    return { text: "View only: this sketch was handed in with your answer.", handedIn: true };
  return { text: "View only: you answered without this sketch.", handedIn: false };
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
  noun: string,
): Promise<OpenedSketch | { readonly error: string }> {
  const [sketch, starter] = await Promise.all([
    readSketch(file, true, noun),
    compileStarter(canvas),
  ]);
  const reference = fixedReference(starter.elements, starter.fixedIds);
  if (sketch === null) {
    if (!readOnly && !sketchSubmitting(file))
      saveSketch(file, serializeScene(starter.elements, {}), starter.elements);
    return { elements: starter.elements, files: {}, reference };
  }
  if ("error" in sketch) return sketch;
  try {
    const scene = parseScene(sketch.contents);
    noteSketchDrawn(file, hasDrawing(scene.elements));
    return { elements: scene.elements, files: scene.files, reference };
  } catch {
    return {
      error: `${file.relativePath} is not a drawing this canvas can open. Fix or remove it, then open the canvas again.`,
    };
  }
}

const hasDrawing = (elements: ReadonlyArray<ExcalidrawElement>) =>
  drawnElements(elements).length > 0;

function saveSketch(
  file: SketchFile,
  contents: string,
  elements: ReadonlyArray<ExcalidrawElement>,
) {
  setProjectFileQueryData(file.environmentId, file.cwd, file.relativePath, contents);
  changeFileSaveSession(file, contents);
  noteSketchDrawn(file, hasDrawing(elements));
}

function CanvasEditor(props: {
  readonly file: SketchFile;
  readonly canvas: LearningProblemCanvasView;
  readonly viewOnly: ViewOnly | null;
  readonly noun: string;
}) {
  const { file } = props;
  const [opened, setOpened] = useState<OpenedSketch | { readonly error: string } | null>(null);
  const [saveFailed, setSaveFailed] = useState(false);
  const submitting = useSketchSubmitting(file);
  const onSaveChange = useStableCallback((_path: string, _pending: boolean, failed?: true) =>
    setSaveFailed(failed === true),
  );

  // oxlint-disable-next-line aprende/no-unreasoned-state-sync -- saves the drawing as it is when the canvas closes: a layout cleanup runs before Excalidraw unmounts and empties its scene, and before the save session below lets go
  useLayoutEffect(() => {
    const target = {
      environmentId: file.environmentId,
      cwd: file.cwd,
      relativePath: file.relativePath,
    };
    return () => void writeSketch(target);
  }, [file.environmentId, file.cwd, file.relativePath]);
  useFileSaveSession(file, onSaveChange);

  // oxlint-disable-next-line aprende/no-unreasoned-state-sync -- reads the learner's sketch file from the environment once when the canvas opens
  useEffect(() => {
    let current = true;
    // oxlint-disable-next-line react/exhaustive-effect-dependencies -- the canvas opens once per sketch file, with the spec and state it had then
    void openSketch(file, props.canvas, props.viewOnly !== null, props.noun).then((result) => {
      if (current) setOpened(result);
    });
    return () => {
      current = false;
    };
  }, [file.environmentId, file.cwd, file.relativePath]);

  // oxlint-disable-next-line aprende/no-unreasoned-state-sync -- saves and writes the drawing when the page is hidden or closed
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
      viewOnly={props.viewOnly}
      submitting={submitting}
      saveFailed={saveFailed}
      grid={props.canvas.background !== "blank"}
      noun={props.noun}
    />
  );
}

/**
 * Excalidraw reports every pointer move of a gesture; fixed elements are put back after it. With
 * the point editor open, only its own drag flag is cleared when the press ends.
 */
const gestureUnderWay = (appState: AppState) =>
  appState.newElement !== null ||
  appState.resizingElement !== null ||
  appState.multiElement !== null ||
  appState.editingTextElement !== null ||
  appState.selectedElementsAreBeingDragged ||
  appState.isResizing ||
  appState.isRotating ||
  (appState.editingLinearElement ?? appState.selectedLinearElement)?.isDragging === true;

/** How long a drawing waits to be saved while a gesture, or a text being typed, goes on. */
const GESTURE_SAVE_MS = 1000;

const nextNonce = () => Math.floor(Math.random() * 2 ** 31);

/** The text editor and the colour field; the style panel's radios and sliders keep focus too. */
const typingIn = (target: EventTarget | null) =>
  target instanceof HTMLTextAreaElement ||
  (target instanceof HTMLInputElement && target.type === "text");

/**
 * A dropped scene file, library item or picture would replace the drawing or add what it has no
 * place for. Excalidraw refuses a drop on its text editor itself.
 */
const blockDrop = (event: DragEvent) => {
  event.preventDefault();
  event.stopPropagation();
};

const PASTED_KINDS = new Set([
  "rectangle",
  "ellipse",
  "diamond",
  "arrow",
  "line",
  "freedraw",
  "text",
]);

/**
 * Shapes, arrows, lines, pen strokes and text; anything else, a link or file data refuses the whole
 * paste. A pasted image file never gets here: with the image tool off, Excalidraw refuses it first.
 */
const allowPaste: NonNullable<ExcalidrawProps["onPaste"]> = (data) =>
  Object.keys(data.files ?? {}).length === 0 &&
  (data.elements ?? []).every((element) => !element.link && PASTED_KINDS.has(element.type));

const mac = isMacPlatform(navigator.platform);
/**
 * The keys whose effect no state can undo: clearing the canvas asks first in a dialog Excalidraw
 * holds outside its state, and the browser saves the page on the command key's s and prints it on
 * its p, which Excalidraw answers with a notice about a palette the canvas does not have. The app
 * takes its own p first when it has a use for it.
 */
const blockUnguardedKeys = (event: KeyboardEvent) => {
  if (!(mac ? event.metaKey : event.ctrlKey)) return;
  const key = event.key.toLowerCase();
  if (key === "s") event.preventDefault();
  else if (
    (key === "p" && !event.shiftKey && !event.altKey) ||
    ((key === "backspace" || key === "delete") && !typingIn(event.target))
  ) {
    event.preventDefault();
    event.stopPropagation();
  }
};

interface KeptScene {
  /** The version of the scene last saved, or refused as too large. */
  version: number;
  /** A snapshot of the scene last saved. */
  previous: ReadonlyMap<string, ExcalidrawElement>;
}

function Drawing(props: {
  readonly file: SketchFile;
  readonly opened: OpenedSketch;
  readonly viewOnly: ViewOnly | null;
  readonly submitting: boolean;
  readonly saveFailed: boolean;
  readonly grid: boolean;
  readonly noun: string;
}) {
  const { file, opened } = props;
  const readOnly = props.viewOnly !== null;
  const theme = useRenderedAppearance();
  const api = useRef<ExcalidrawImperativeAPI | null>(null);
  const kept = useRef<KeptScene | null>(null);
  const gestureSave = useRef<ReturnType<typeof setTimeout> | null>(null);
  const fitted = useRef(false);
  /** Something off the task was just shut; it may have taken focus away with it. */
  const shut = useRef(false);
  const surface = useRef<HTMLDivElement>(null);
  const [tooLarge, setTooLarge] = useState(false);
  /** As `tooLarge`, as of now rather than the last render. */
  const unsaved = useRef(false);
  const [initialData] = useState(() => ({
    elements: opened.elements,
    files: opened.files,
    appState: {
      viewBackgroundColor: "#ffffff",
      gridSize: 20,
      gridStep: 2,
      currentItemRoughness: CANVAS_STYLE.roughness,
      currentItemFontFamily: CANVAS_STYLE.fontFamily,
      currentItemFontSize: CANVAS_STYLE.fontSize,
    },
    scrollToContent: true,
  }));

  const keptScene = () => {
    if (kept.current === null)
      kept.current = {
        version: getSceneVersion(opened.elements),
        previous: snapshotScene(opened.elements),
      };
    return kept.current;
  };

  const save = (elements: ReadonlyArray<ExcalidrawElement>, files: BinaryFiles) => {
    // Handing in saved the drawing last; the file stays what the picture is made from.
    if (sketchSubmitting(file)) return;
    const scene = keptScene();
    scene.version = getSceneVersion(elements);
    const contents = serializeScene(elements, files);
    const over = sketchTooLarge(contents);
    unsaved.current = over;
    setTooLarge(over);
    if (over) return;
    scene.previous = snapshotScene(elements);
    saveSketch(file, contents, elements);
  };

  const cancelGestureSave = () => {
    if (gestureSave.current === null) return;
    clearTimeout(gestureSave.current);
    gestureSave.current = null;
  };

  /**
   * Ends an arrow being drawn point by point as Enter would: bound to the boxes its ends are on.
   * React gives no key to a canvas it is taking away, so a close finishes nothing.
   */
  const finishArrow = useStableCallback(() => {
    if (readOnly || api.current?.getAppState().multiElement == null) return;
    surface.current
      ?.querySelector(".excalidraw")
      ?.dispatchEvent(new window.KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
  });

  /**
   * Saves the drawing as it is now, mid-gesture or not, with any fixed element put back. For a
   * hand-in or the page going it finishes an arrow under way; otherwise the learner may still be
   * drawing it, and it is saved without the point that follows the pointer.
   */
  const saveNow = useStableCallback((finish: boolean) => {
    cancelGestureSave();
    if (readOnly || api.current === null) return;
    const appState = api.current.getAppState();
    if (finish) finishArrow();
    // A finished arrow has no point following the pointer, so this leaves it as it is.
    const elements = withoutPreviewPoint(api.current.getSceneElementsIncludingDeleted(), {
      multiElement: appState.multiElement,
      touch: appState.lastPointerDownWith === "touch",
    });
    const scene = keptScene();
    if (getSceneVersion(elements) === scene.version) return;
    const fixed = keepFixedElements(elements, opened.reference, scene.previous, nextNonce);
    save(fixed ?? elements, api.current.getFiles());
    // The canvas still shows what the save put back; no later change may match the saved version.
    if (fixed !== null) scene.version = Number.NaN;
  });

  // oxlint-disable-next-line aprende/no-unreasoned-state-sync -- lets a submit or the page closing save the drawing as it is; let go in a layout cleanup, before Excalidraw unmounts and empties its scene
  useLayoutEffect(() => {
    const release = holdSketchWriter(
      { environmentId: file.environmentId, cwd: file.cwd, relativePath: file.relativePath },
      () => {
        saveNow(true);
        return !unsaved.current;
      },
    );
    const node = surface.current;
    return () => {
      release();
      // Excalidraw's text editor throws if the canvas goes first; finishing the text ends it.
      node?.querySelector<HTMLTextAreaElement>("textarea.excalidraw-wysiwyg")?.blur();
    };
  }, [file.environmentId, file.cwd, file.relativePath, saveNow]);

  // oxlint-disable-next-line aprende/no-unreasoned-state-sync -- finishes an arrow under way when the learner presses outside the canvas, as on its close button: the close itself comes too late to finish it
  useEffect(() => {
    const finishOutside = (event: PointerEvent) => {
      if (event.target instanceof Node && surface.current?.contains(event.target)) return;
      finishArrow();
    };
    window.addEventListener("pointerdown", finishOutside, true);
    return () => window.removeEventListener("pointerdown", finishOutside, true);
  }, [finishArrow]);

  const onChange = useStableCallback(
    (elements: ReadonlyArray<ExcalidrawElement>, appState: AppState, files: BinaryFiles) => {
      const instance = api.current;
      if (instance === null) return;
      // A menu that took focus leaves none behind; the drawing gets it back, so keys still reach it.
      if (shut.current && document.activeElement === document.body)
        surface.current?.querySelector<HTMLElement>(".excalidraw")?.focus();
      // Whatever opened it, a key, a press or a menu: shut on the change that showed it.
      const closed = offTaskClosed(appState);
      shut.current = closed !== null;
      if (closed !== null)
        instance.updateScene({ appState: closed, captureUpdate: CaptureUpdateAction.NEVER });
      const tool = offTaskTool(appState.activeTool);
      if (tool !== null) instance.setActiveTool(tool);
      // The panel is narrower than the starter's grid; show all of it once the scene is in.
      if (!fitted.current) {
        fitted.current = true;
        instance.scrollToContent(undefined, {
          fitToViewport: true,
          viewportZoomFactor: 0.85,
          maxZoom: 1,
          animate: false,
        });
      }
      if (readOnly) return;
      // A locked element, pasted or locked by key, could be neither picked nor moved again.
      const unlocked = unlockElements(elements, nextNonce);
      if (unlocked !== null) {
        instance.updateScene({ elements: unlocked, captureUpdate: CaptureUpdateAction.NEVER });
        return;
      }
      const scene = keptScene();
      // Selection, scrolling and zooming leave the version as it was.
      if (getSceneVersion(elements) === scene.version) return;
      // A gesture holds back putting fixed elements back, never the save.
      if (gestureUnderWay(appState)) {
        if (gestureSave.current === null)
          gestureSave.current = setTimeout(() => saveNow(false), GESTURE_SAVE_MS);
        return;
      }
      cancelGestureSave();
      // Put back what the learner moved of a fixed element; the change that makes saves the scene.
      const fixed = keepFixedElements(elements, opened.reference, scene.previous, nextNonce);
      if (fixed !== null) {
        instance.updateScene({ elements: fixed, captureUpdate: CaptureUpdateAction.NEVER });
        // Excalidraw routes an elbow arrow when its points change, not when a scene is set.
        const before = new Map(elements.map((element) => [element.id, element]));
        for (const element of fixed)
          if ("elbowed" in element && element.elbowed && before.get(element.id) !== element)
            mutateElement(element, { points: element.points });
        return;
      }
      save(elements, files);
    },
  );

  const notice =
    props.viewOnly !== null
      ? {
          text:
            tooLarge && props.viewOnly.handedIn
              ? `${props.viewOnly.text} What was too large to save was not handed in.`
              : props.viewOnly.text,
          alert: false,
        }
      : props.submitting
        ? {
            text: tooLarge
              ? `Sending your last saved ${props.noun}; what was too large to save is not sent.`
              : `Sending your ${props.noun}…`,
            alert: false,
          }
        : tooLarge
          ? {
              text: `This ${props.noun} is too large to save. Undo or erase some of it; the last saved ${props.noun} is kept.`,
              alert: true,
            }
          : props.saveFailed
            ? {
                text: `Your ${props.noun} could not be saved. It is tried again when you change it or close the canvas.`,
                alert: true,
              }
            : null;

  return (
    <div className="flex h-full min-h-0 flex-col">
      {notice === null ? null : (
        <p
          role={notice.alert ? "alert" : "status"}
          className={
            notice.alert
              ? "border-b px-3 py-1.5 text-destructive text-xs"
              : "border-b px-3 py-1.5 text-muted-foreground text-xs"
          }
        >
          {notice.text}
        </p>
      )}
      <div
        ref={surface}
        role="application"
        aria-label="Drawing canvas"
        aria-roledescription="canvas"
        data-practice-canvas={readOnly || props.submitting ? "view" : "edit"}
        className="relative min-h-0 flex-1"
        onDropCapture={blockDrop}
        onKeyDownCapture={blockUnguardedKeys}
      >
        <Excalidraw
          excalidrawAPI={(instance) => {
            api.current = instance;
          }}
          initialData={initialData}
          onChange={onChange}
          onPaste={allowPaste}
          theme={theme}
          viewModeEnabled={readOnly || props.submitting}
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
