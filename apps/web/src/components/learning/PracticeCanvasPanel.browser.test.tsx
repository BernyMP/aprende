import "~/index.css";

import { EnvironmentId, ThreadId, type LearningProblemCanvasView } from "@aprende/contracts";
import { summarizeCanvasScene } from "@aprende/shared/canvasScene";
import { routeArrow } from "@aprende/shared/canvasStarter";
import { DEFAULT_RESOLVED_KEYBINDINGS } from "@aprende/shared/keybindings";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import { fakeTimers, render, stubGlobal } from "../../../test/render";
import { isCanvasEditing } from "../../lib/editableFocus";
import { registerCommands } from "../../shortcuts/dispatcher";

const h = vi.hoisted(() => ({
  sketch: null as null | { contents: string },
  saves: [] as Array<string>,
  problem: null as unknown,
  question: null as unknown,
  saveListener: null as null | ((path: string, pending: boolean, failed?: true) => void),
}));
vi.mock(import("./useLearningThread"), () => ({
  useLearningThread: (() => ({ problems: [h.problem], questions: [h.question] })) as never,
}));
vi.mock(import("../files/fileSaveSessions"), () => ({
  useFileSaveSession: ((_target: unknown, listener: typeof h.saveListener) => {
    h.saveListener = listener;
  }) as never,
  changeFileSaveSession: (_target: unknown, contents: string) => void h.saves.push(contents),
  flushFileSave: (async () => true) as never,
}));
vi.mock(import("../files/projectFilesQueryState"), () => ({
  setProjectFileQueryData: () => {},
  getOptimisticProjectFileQueryData: () => null,
}));
vi.mock(import("./practiceCanvasSketch"), async (original) => ({
  ...(await original()),
  readSketch: async () => h.sketch,
}));

import {
  flushSketch,
  loadPracticeCanvasPanel,
  setSketchSubmitting,
  sketchDrawn,
  writeSketch,
} from "./practiceCanvasSketch";

// As the app loads it, so Excalidraw finds its fonts in the app's folder.
const { default: PracticeCanvasPanel } = await loadPracticeCanvasPanel();

const canvas: LearningProblemCanvasView = {
  background: "grid",
  sketch: "practice/draw/sketch.excalidraw",
  elements: [
    { id: "a", kind: "box", label: "Client", x: 1, y: 1, fixed: true },
    { id: "b", kind: "box", label: "Server", x: 10, y: 1 },
    { id: "ab", kind: "arrow", from: "a", to: "b" },
    // Wider than the panel, so the canvas zooms out to fit it.
    { id: "note", kind: "text", label: "A note far off", x: 22, y: 15 },
  ],
};
const environmentId = EnvironmentId.make("environment");
const sketch = { environmentId, cwd: "/notebook", relativePath: canvas.sketch };

interface SceneElement {
  readonly id: string;
  readonly version?: number;
  readonly type: string;
  readonly isDeleted: boolean;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly link?: string | null;
  readonly fontSize?: number;
  readonly text?: string;
  readonly originalText?: string;
  readonly points?: ReadonlyArray<readonly [number, number]>;
  readonly startBinding?: { readonly elementId: string } | null;
  readonly endBinding?: { readonly elementId: string } | null;
  readonly boundElements?: ReadonlyArray<{ readonly id: string; readonly type: string }> | null;
  readonly elbowed?: boolean;
  readonly locked?: boolean;
}
interface AppState {
  readonly zoom: { readonly value: number };
  readonly scrollX: number;
  readonly scrollY: number;
  readonly openDialog: { readonly name: string } | null;
  readonly openSidebar: { readonly name: string } | null;
  readonly openMenu: string | null;
  readonly stats: { readonly open: boolean };
  readonly pasteDialog: { readonly shown: boolean };
  readonly activeTool: { readonly type: string; readonly locked: boolean };
  readonly editingTextElement: unknown;
  readonly multiElement: unknown;
  readonly contextMenu: unknown;
  readonly currentItemFontSize: number;
  readonly showHyperlinkPopup: false | string;
  readonly errorMessage: unknown;
  readonly toast: unknown;
  readonly cursorButton: string;
  readonly viewModeEnabled: boolean;
  readonly selectedElementsAreBeingDragged: boolean;
  readonly editingLinearElement: unknown;
  readonly selectedLinearElement: unknown;
}
/** Excalidraw's App, which the panel reaches only through its public API. */
interface App {
  readonly state: AppState;
  readonly scene: { readonly getNonDeletedElements: () => ReadonlyArray<SceneElement> };
  readonly onChangeEmitter: {
    readonly on: (
      listener: (elements: ReadonlyArray<SceneElement>, state: AppState) => void,
    ) => () => void;
  };
  readonly updateScene: (
    scene: { readonly appState: object } | { readonly elements: ReadonlyArray<SceneElement> },
  ) => void;
  readonly setActiveTool: (tool: { readonly type: string }) => void;
}
function appOf(node: Element): App {
  const key = Object.keys(node).find((name) => name.startsWith("__reactFiber$"))!;
  let fiber = (node as never as Record<string, { stateNode?: Partial<App>; return?: unknown }>)[
    key
  ];
  while (fiber) {
    if (fiber.stateNode?.scene && fiber.stateNode.state?.zoom) return fiber.stateNode as App;
    fiber = fiber.return as typeof fiber;
  }
  throw new Error("Excalidraw did not mount");
}

/** Opens the canvas on `sketch`, or on the starter, which it saves, when there is none. */
async function mount(
  status = "open",
  sketch: string | null = null,
  attempt: object | null = null,
  spec = canvas,
  width = 1000,
) {
  h.sketch = sketch === null ? null : { contents: sketch };
  h.saves.length = 0;
  h.problem = { id: "p1", status, canvas: spec, attempt };
  await page.viewport(1280, 800);
  const container = document.createElement("div");
  container.style.cssText = `width:${width}px;height:700px;position:fixed;top:0;left:0`;
  await using stack = new AsyncDisposableStack();
  const panel = () => (
    <PracticeCanvasPanel
      environmentId={environmentId}
      canvas={{
        id: "practice-canvas:p1",
        kind: "practice-canvas",
        threadId: ThreadId.make("t"),
        problemId: "p1",
      }}
      cwd="/notebook"
    />
  );
  const screen = stack.use(await render(panel(), { container }));
  await vi.waitFor(() => expect(container.querySelector("canvas.interactive")).not.toBeNull());
  const interactive = container.querySelector<HTMLCanvasElement>("canvas.interactive")!;
  const app = appOf(interactive);
  // Wait for the one-time fit, so scene points map to the same place on screen from now on.
  await vi.waitFor(() => expect(app.state.zoom.value).toBeLessThan(1));
  const at = (x: number, y: number) => ({
    x: (x + app.state.scrollX) * app.state.zoom.value,
    y: (y + app.state.scrollY) * app.state.zoom.value,
  });
  const find = (id: string) => app.scene.getNonDeletedElements().find((entry) => entry.id === id);
  const lastSaved = () =>
    JSON.parse(h.saves.at(-1)!) as { elements: Array<SceneElement>; files: object };
  // Synthetic pointers have no capture to take.
  interactive.setPointerCapture = () => {};
  interactive.releasePointerCapture = () => {};
  const environment = stack.move();
  return {
    screen,
    app,
    find,
    lastSaved,
    /** Draws the panel again, as when the problem it reads changes. */
    rerender: () => screen.rerender(panel()),
    click: (x: number, y: number) => userEvent.click(interactive, { position: at(x, y) }),
    dblClick: (x: number, y: number) => userEvent.dblClick(interactive, { position: at(x, y) }),
    hover: (x: number, y: number) => userEvent.hover(interactive, { position: at(x, y) }),
    /** One step of a mouse gesture, without the waits a real one takes. */
    pointer: (type: "pointerdown" | "pointermove" | "pointerup", x: number, y: number) =>
      interactive.dispatchEvent(
        new PointerEvent(type, {
          bubbles: true,
          cancelable: true,
          pointerId: 1,
          pointerType: "mouse",
          isPrimary: true,
          button: type === "pointermove" ? -1 : 0,
          buttons: type === "pointerup" ? 0 : 1,
          clientX: at(x, y).x,
          clientY: at(x, y).y,
        }),
      ),
    /** A finger on the canvas, which Excalidraw tells from a mouse by its pointer type. */
    touch: (type: "pointerdown" | "pointerup", x: number, y: number) =>
      interactive.dispatchEvent(
        new PointerEvent(type, {
          bubbles: true,
          cancelable: true,
          pointerId: 2,
          pointerType: "touch",
          isPrimary: true,
          button: 0,
          buttons: type === "pointerup" ? 0 : 1,
          clientX: at(x, y).x,
          clientY: at(x, y).y,
        }),
      ),
    drag: (from: readonly [number, number], to: readonly [number, number]) =>
      userEvent.dragAndDrop(interactive, interactive, {
        sourcePosition: at(...from),
        targetPosition: at(...to),
      }),
    focus: () => container.querySelector<HTMLElement>(".excalidraw")!.focus(),
    [Symbol.asyncDispose]: () => environment.disposeAsync(),
  };
}

const mod = navigator.platform.includes("Mac") ? "Meta" : "Control";

const arrowEnds = (arrow: SceneElement | undefined) =>
  arrow?.points?.map(
    ([x, y]) => [Math.round(arrow.x + x), Math.round(arrow.y + y)] as [number, number],
  );

it("saves text still being typed when the page hides and when the canvas closes", async () => {
  await using canvasPanel = await mount();
  // The learner's text starts at the starter's size.
  expect(canvasPanel.app.state.currentItemFontSize).toBe(28);
  canvasPanel.focus();
  await userEvent.keyboard("t");
  await canvasPanel.click(600, 500);
  await vi.waitFor(() => expect(canvasPanel.app.state.editingTextElement).not.toBeNull());
  // Typing keeps the characters the canvas otherwise keeps from Excalidraw.
  await userEvent.keyboard("my answer?");
  // But not the command key's: save would open the browser's own dialog.
  const save = new KeyboardEvent("keydown", {
    key: "s",
    code: "KeyS",
    metaKey: true,
    ctrlKey: true,
    bubbles: true,
    cancelable: true,
  });
  document.activeElement!.dispatchEvent(save);
  expect(save.defaultPrevented).toBe(true);
  // While typing, the command key's Backspace deletes words.
  const word = new KeyboardEvent("keydown", {
    key: "Backspace",
    code: "Backspace",
    metaKey: isMac,
    ctrlKey: !isMac,
    bubbles: true,
    cancelable: true,
  });
  document.activeElement!.dispatchEvent(word);
  expect(word.defaultPrevented).toBe(false);
  {
    Object.defineProperty(document, "visibilityState", { value: "hidden", configurable: true });
    using _shown = {
      [Symbol.dispose]: () => void Reflect.deleteProperty(document, "visibilityState"),
    };
    document.dispatchEvent(new Event("visibilitychange"));
  }
  expect(h.saves.at(-1)).toContain("my answer?");

  await userEvent.keyboard(" in");
  window.dispatchEvent(new Event("pagehide"));
  expect(h.saves.at(-1)).toContain("my answer? in");

  await userEvent.keyboard(" words");
  // Excalidraw's text editor throws if it outlives the canvas; the canvas ends it first.
  const thrown: Array<unknown> = [];
  const heard = (event: ErrorEvent) => void thrown.push(event.error);
  window.addEventListener("error", heard);
  using _heard = { [Symbol.dispose]: () => window.removeEventListener("error", heard) };
  await canvasPanel.screen.unmount();
  expect(thrown).toEqual([]);
  expect(h.saves.at(-1)).toContain("my answer? in words");
});

it("saves an arrow still being drawn point by point a second on, and when the canvas closes", async () => {
  await using canvasPanel = await mount();
  canvasPanel.focus();
  await userEvent.keyboard("a");
  using _timers = fakeTimers();
  for (const [x, y] of [
    [500, 400],
    [600, 460],
    [700, 400],
  ] as const) {
    canvasPanel.pointer("pointermove", x, y);
    vi.advanceTimersToNextFrame();
    canvasPanel.pointer("pointerdown", x, y);
    await vi.waitFor(() => expect(canvasPanel.app.state.cursorButton).toBe("down"));
    canvasPanel.pointer("pointerup", x, y);
    await vi.waitFor(() => {
      expect(canvasPanel.app.state.cursorButton).toBe("up");
      expect(canvasPanel.app.state.multiElement).not.toBeNull();
    });
  }
  canvasPanel.pointer("pointermove", 900, 200);
  vi.advanceTimersToNextFrame();
  await vi.waitFor(() => expect(canvasPanel.app.state.multiElement).not.toBeNull());
  const drawing = h.saves.length;
  vi.advanceTimersByTime(1000);
  expect(h.saves).toHaveLength(drawing + 1);
  // Saved without the point that follows the pointer, and still being drawn.
  const saved = canvasPanel
    .lastSaved()
    .elements.find((entry) => entry.type === "arrow" && entry.id !== "ab");
  expect(arrowEnds(saved)).toEqual([
    [500, 400],
    [600, 460],
    [700, 400],
  ]);
  // Its end still follows the pointer.
  canvasPanel.pointer("pointermove", 880, 220);
  vi.advanceTimersToNextFrame();
  await vi.waitFor(() =>
    expect(arrowEnds(canvasPanel.find(saved!.id))?.at(-1)).toEqual([880, 220]),
  );
  await canvasPanel.screen.unmount();
  const arrows = canvasPanel.lastSaved().elements.filter((entry) => entry.type === "arrow");
  expect(arrows).toHaveLength(2);
  // Without the point that follows the pointer, as finishing the arrow would leave it.
  expect(arrowEnds(arrows.find((entry) => entry.id !== "ab"))).toEqual([
    [500, 400],
    [600, 460],
    [700, 400],
  ]);
});

it("hands in an arrow left unfinished between two boxes as joining them", async () => {
  // Right of the style panel that choosing the arrow opens.
  const apart: LearningProblemCanvasView = {
    ...canvas,
    elements: [
      { id: "a", kind: "box", label: "Client", x: 12, y: 6, fixed: true },
      { id: "b", kind: "box", label: "Server", x: 20, y: 6 },
      { id: "start", kind: "text", label: "Requests start here", x: 0, y: 0 },
      canvas.elements!.at(-1)!,
    ],
  };
  for (const leave of ["hand in", "close from outside", "hide the page"] as const) {
    await using canvasPanel = await mount("open", null, null, apart);
    canvasPanel.focus();
    await userEvent.keyboard("a");
    // Point by point from the client box's edge to the server box's, the pointer then off both.
    await canvasPanel.click(632, 280);
    await canvasPanel.click(808, 280);
    await canvasPanel.hover(700, 500);
    await vi.waitFor(() => expect(canvasPanel.app.state.multiElement).not.toBeNull());
    if (leave === "hand in") {
      setSketchSubmitting(sketch, true);
      setSketchSubmitting(sketch, false);
    } else if (leave === "close from outside") {
      // A press on the panel's close button, or anywhere off the canvas.
      document.body.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
      await canvasPanel.screen.unmount();
    } else window.dispatchEvent(new Event("pagehide"));
    const { elements } = canvasPanel.lastSaved();
    const drawn = elements.find((entry) => entry.type === "arrow")!;
    expect(drawn, leave).toMatchObject({
      startBinding: { elementId: "a" },
      endBinding: { elementId: "b" },
    });
    // Both sides of the binding, as a finished arrow has them.
    for (const box of ["a", "b"])
      expect(
        elements.find((entry) => entry.id === box)?.boundElements,
        `${leave}: ${box}`,
      ).toContainEqual({
        id: drawn.id,
        type: "arrow",
      });
    const summary = summarizeCanvasScene({ elements }, apart)!.text;
    expect(summary, leave).toContain('arrow "Client" -> "Server"');
  }

  // From the middle of one box to the middle of the other, where Excalidraw binds neither end.
  await using middles = await mount("open", null, null, apart);
  middles.focus();
  await userEvent.keyboard("a");
  await middles.drag([560, 280], [880, 280]);
  await vi.waitFor(() =>
    expect(middles.lastSaved().elements.find((entry) => entry.type === "arrow")).toMatchObject({
      startBinding: null,
      endBinding: null,
    }),
  );
  const summary = summarizeCanvasScene(middles.lastSaved(), apart)!.text;
  expect(summary).toContain('Added by the learner:\n- arrow "Client" -> "Server"');
});

it("puts back a dragged fixed box and the starter arrow it dragged along", async () => {
  await using canvasPanel = await mount();
  const starterArrow = arrowEnds(canvasPanel.find("ab"));
  // A save of the learner's own first, so the snapshot the canvas compares with is a later one.
  canvasPanel.focus();
  await userEvent.keyboard("r");
  await canvasPanel.drag([500, 400], [620, 480]);
  await vi.waitFor(() => expect(canvasPanel.lastSaved().elements).toHaveLength(7));
  // And deleted, so its style panel is gone.
  await userEvent.keyboard("{Delete}");
  await vi.waitFor(() => expect(canvasPanel.lastSaved().elements).toHaveLength(6));

  // To the right, clear of the style panel that selecting the box opens.
  await canvasPanel.drag([120, 80], [560, 380]);
  await vi.waitFor(() => expect(canvasPanel.find("a")).toMatchObject({ x: 40, y: 40 }));
  expect(arrowEnds(canvasPanel.find("ab"))).toEqual(starterArrow);
  const saved = canvasPanel.lastSaved().elements.find((entry) => entry.id === "ab");
  expect(arrowEnds(saved)).toEqual(starterArrow);

  // Putting it back is no step to undo: undoing the drag, then the delete, brings the box back.
  canvasPanel.focus();
  await userEvent.keyboard(`{${mod}>}z{/${mod}}`);
  await userEvent.keyboard(`{${mod}>}z{/${mod}}`);
  await vi.waitFor(() => expect(canvasPanel.app.scene.getNonDeletedElements()).toHaveLength(7));
  expect(canvasPanel.find("a")).toMatchObject({ x: 40, y: 40 });
});

it("keeps each fixed arrow on its route between its boxes, whatever moved it", async () => {
  const joined: LearningProblemCanvasView = {
    ...canvas,
    elements: [
      { id: "a", kind: "box", label: "Client", x: 1, y: 1, fixed: true },
      { id: "b", kind: "box", label: "Server", x: 10, y: 1 },
      { id: "ab", kind: "arrow", from: "a", to: "b", label: "sends", fixed: true },
      { id: "loop", kind: "arrow", from: "a", to: "a", fixed: true },
      canvas.elements!.at(-1)!,
    ],
  };
  await using canvasPanel = await mount("open", null, null, joined);
  const expectOnRoute = (elements: ReadonlyArray<SceneElement>, when: string) => {
    const at = (id: string) => elements.find((entry) => entry.id === id)!;
    const end = (element: SceneElement) => ({ ...element, kind: "box" as const });
    expect(at("a"), when).toMatchObject({ x: 40, y: 40 });
    for (const [id, to] of [
      ["ab", "b"],
      ["loop", null],
    ] as const) {
      const { x, y, points } = routeArrow(end(at("a")), to === null ? null : end(at(to)));
      const route = points.map(([px, py]) => [Math.round(x + px), Math.round(y + py)]);
      expect(arrowEnds(at(id)), `${when}: ${id}`).toEqual(route);
    }
    const arrow = at("ab");
    const label = at("label:ab");
    const [endX, endY] = arrow.points!.at(-1)!;
    expect(label.x + label.width / 2, when).toBeCloseTo(arrow.x + endX / 2, 0);
    expect(label.y + label.height / 2, when).toBeCloseTo(arrow.y + endY / 2, 0);
    const summary = summarizeCanvasScene({ elements }, joined)!.text;
    expect(summary, when).toContain('arrow "Client" -> "Server", labelled "sends"');
    expect(summary, when).toContain('arrow "Client" -> itself');
    expect(summary, when).not.toContain("(was");
  };
  const settled = (when: string) =>
    vi.waitFor(() => {
      expectOnRoute(canvasPanel.app.scene.getNonDeletedElements(), when);
      expectOnRoute(canvasPanel.lastSaved().elements, when);
    });
  const deselect = async () => {
    canvasPanel.focus();
    await userEvent.keyboard("{Escape}");
  };
  await settled("opened");
  await canvasPanel.drag([120, 80], [560, 380]);
  await settled("its fixed box dragged");
  await deselect();
  await canvasPanel.drag([480, 80], [480, 380]);
  await settled("the other box dragged");
  await deselect();
  await canvasPanel.drag([250, 80], [250, 560]);
  await settled("the arrow dragged");
  await deselect();
  // Its end dragged in the point editor, which stays open after the press ends.
  const [start, finish] = [
    arrowEnds(canvasPanel.find("ab"))![0]!,
    arrowEnds(canvasPanel.find("ab"))!.at(-1)!,
  ];
  const middle = [(start[0] + finish[0]) / 2, (start[1] + finish[1]) / 2] as const;
  await userEvent.keyboard(`{${mod}>}`);
  await canvasPanel.dblClick(...middle);
  await userEvent.keyboard(`{/${mod}}`);
  await vi.waitFor(() => expect(canvasPanel.app.state.editingLinearElement).not.toBeNull());
  await canvasPanel.drag(finish, [finish[0] + 120, finish[1] + 160]);
  await settled("its end dragged in the point editor");
  await deselect();
  await deselect();
  // Its end dragged on the selected arrow: it follows the pointer until the press ends.
  await canvasPanel.click(...middle);
  await vi.waitFor(() => expect(canvasPanel.app.state.selectedLinearElement).not.toBeNull());
  const [endX, endY] = arrowEnds(canvasPanel.find("ab"))!.at(-1)!;
  canvasPanel.pointer("pointermove", endX, endY);
  canvasPanel.pointer("pointerdown", endX, endY);
  for (const step of [40, 80]) {
    canvasPanel.pointer("pointermove", endX + step, endY + step);
    // To the nearest grid point.
    await vi.waitFor(() => {
      const [x, y] = arrowEnds(canvasPanel.find("ab"))!.at(-1)!;
      expect(Math.hypot(x - endX - step, y - endY - step)).toBeLessThan(15);
    });
  }
  canvasPanel.pointer("pointerup", endX + 80, endY + 80);
  await settled("its end dragged on the selected arrow");
  await deselect();
  await userEvent.keyboard(`{${mod}>}a{/${mod}}`);
  await canvasPanel.drag([480, 380], [700, 200]);
  await settled("everything dragged");
  await deselect();
  await userEvent.keyboard(`{${mod}>}z{/${mod}}`);
  await settled("undone");
});

it("lets Excalidraw route a learner's elbow arrow again once a fixed box is put back", async () => {
  // Right of the style panel that a chosen tool or a selection opens.
  const right: LearningProblemCanvasView = {
    ...canvas,
    elements: [
      { id: "a", kind: "box", label: "Client", x: 12, y: 6, fixed: true },
      { id: "b", kind: "box", label: "Server", x: 20, y: 6 },
      { id: "start", kind: "text", label: "Requests start here", x: 0, y: 0 },
      canvas.elements!.at(-1)!,
    ],
  };
  await using canvasPanel = await mount("open", null, null, right);
  canvasPanel.focus();
  // The arrow key's second press switches to elbow arrows.
  await userEvent.keyboard("aa");
  await canvasPanel.drag([600, 312], [880, 312]);
  await userEvent.keyboard("{Escape}v");
  await userEvent.keyboard(`{${mod}>}a{/${mod}}`);
  // Diagonally, so that the end the box takes along leaves no segment square.
  await canvasPanel.drag([880, 260], [1040, 380]);
  await vi.waitFor(() => expect(canvasPanel.find("a")).toMatchObject({ x: 480, y: 240 }));
  const square = (arrow: SceneElement | undefined) => {
    const points = arrowEnds(arrow)!;
    return points.slice(1).every(([x, y], index) => {
      const [px, py] = points[index]!;
      return x === px || y === py;
    });
  };
  const elbow = (elements: ReadonlyArray<SceneElement>) =>
    elements.find((entry) => entry.type === "arrow");
  await vi.waitFor(() => {
    for (const elements of [
      canvasPanel.app.scene.getNonDeletedElements(),
      canvasPanel.lastSaved().elements,
    ]) {
      expect(elbow(elements)).toMatchObject({ elbowed: true, startBinding: { elementId: "a" } });
      expect(square(elbow(elements)), JSON.stringify(arrowEnds(elbow(elements)))).toBe(true);
    }
  });
});

it("saves a long drag of a fixed box with the box put back, and puts it back when it ends", async () => {
  await using canvasPanel = await mount();
  canvasPanel.pointer("pointerdown", 120, 80);
  await vi.waitFor(() => expect(canvasPanel.app.state.cursorButton).toBe("down"));
  using _timers = fakeTimers();
  const move = (x: number) => {
    canvasPanel.pointer("pointermove", x, 80);
    vi.advanceTimersToNextFrame();
    expect(canvasPanel.find("a")!.x).toBe(x - 80);
  };
  for (const x of [140, 160, 180, 200]) move(x);
  // The canvas hears of the drag once React renders it, and starts its save timer then.
  await vi.waitFor(() => expect(canvasPanel.app.state.selectedElementsAreBeingDragged).toBe(true));
  const opened = h.saves.length;
  vi.advanceTimersByTime(1000);
  expect(h.saves).toHaveLength(opened + 1);
  expect(canvasPanel.lastSaved().elements.find((entry) => entry.id === "a")).toMatchObject({
    x: 40,
  });
  // Each step moves the box, its label and its arrow on by one version: the scene now adds up to
  // what the save put back.
  move(220);
  canvasPanel.pointer("pointerup", 220, 80);
  await vi.waitFor(() => expect(canvasPanel.find("a")).toMatchObject({ x: 40, y: 40 }));

  // Closed mid-drag, the canvas saves the drawing with the box put back, and nothing once it is
  // gone.
  canvasPanel.pointer("pointerdown", 120, 80);
  await vi.waitFor(() => expect(canvasPanel.app.state.cursorButton).toBe("down"));
  canvasPanel.pointer("pointermove", 160, 120);
  vi.advanceTimersToNextFrame();
  await vi.waitFor(() => expect(canvasPanel.app.state.selectedElementsAreBeingDragged).toBe(true));
  await canvasPanel.screen.unmount();
  const closed = [...h.saves];
  expect(canvasPanel.lastSaved().elements.find((entry) => entry.id === "a")).toMatchObject({
    x: 40,
    y: 40,
  });
  vi.advanceTimersByTime(1000);
  expect(h.saves).toEqual(closed);
});

it("hands in an untouched drawing after a fixed box was deleted and came back", async () => {
  await using canvasPanel = await mount();
  await canvasPanel.click(120, 80);
  canvasPanel.focus();
  await userEvent.keyboard("{Delete}");
  await vi.waitFor(() =>
    expect(
      canvasPanel.lastSaved().elements.find((entry) => entry.id === "ab")?.startBinding,
    ).toEqual(expect.objectContaining({ elementId: "a" })),
  );
  const summary = summarizeCanvasScene(canvasPanel.lastSaved(), canvas)!;
  expect(summary.changed, summary.text).toBe(false);
});

it("saves nothing while the drawing is handed in or being handed in", async () => {
  let starter: string;
  {
    await using _canvasPanel = await mount();
    starter = h.saves[0]!;
  }
  // Handed in with the fixed box out of place: it stays as handed in.
  const handedIn = starter.replace(
    /"id":"a","type":"rectangle","x":40/,
    '"id":"a","type":"rectangle","x":240',
  );
  expect(handedIn).not.toBe(starter);
  {
    await using canvasPanel = await mount("submitted", handedIn);
    await expect.element(page.getByText("View only: this drawing was handed in.")).toBeVisible();
    await canvasPanel.drag([480, 80], [480, 380]);
    expect(canvasPanel.find("a")).toMatchObject({ x: 240 });
    expect(h.saves).toEqual([]);
  }
  for (const [status, attempt, notice] of [
    ["skipped", null, "View only: this problem was skipped."],
    ["concluded", { gaveUp: true }, "View only: you gave up on this problem."],
  ] as const) {
    await using _canvasPanel = await mount(status, handedIn, attempt);
    await expect.element(page.getByText(notice)).toBeVisible();
  }
  await using canvasPanel = await mount();
  // An arrow still being drawn is finished as it is handed in, and nothing after it is saved.
  canvasPanel.focus();
  await userEvent.keyboard("a");
  await canvasPanel.click(500, 400);
  await canvasPanel.click(600, 450);
  await canvasPanel.hover(700, 300);
  const opened = h.saves.length;
  setSketchSubmitting(sketch, true);
  using _done = { [Symbol.dispose]: () => setSketchSubmitting(sketch, false) };
  await expect.element(page.getByText("Sending your drawing…")).toBeVisible();
  expect(canvasPanel.app.state.viewModeEnabled).toBe(true);
  expect(h.saves).toHaveLength(opened + 1);
  // Its editing keys go back to the app, as on any view-only canvas.
  const drawing = canvasPanel.screen.container.querySelector(".excalidraw")!;
  expect(isCanvasEditing(drawing)).toBe(false);
  // A change that reaches the scene anyway, however it came, saves nothing either.
  canvasPanel.app.updateScene({
    elements: canvasPanel.app.scene
      .getNonDeletedElements()
      .map((entry) =>
        entry.id === "b" ? { ...entry, y: 240, version: (entry.version ?? 1) + 1 } : entry,
      ),
  });
  await vi.waitFor(() => expect(canvasPanel.find("b")).toMatchObject({ y: 240 }));
  expect(h.saves).toHaveLength(opened + 1);
  await canvasPanel.hover(300, 560);
  await canvasPanel.drag([480, 280], [480, 580]);
  expect(canvasPanel.find("b")).toMatchObject({ x: 400, y: 240 });
  await flushSketch(sketch);
  await canvasPanel.screen.unmount();
  expect(h.saves).toHaveLength(opened + 1);
  // Opened with no sketch while one is handed in, it shows the starter without saving it.
  await using _reopened = await mount("open", null);
  expect(h.saves).toEqual([]);
});

it("keeps Excalidraw's chrome and an oversize save away from the drawing", async () => {
  // The file menu, the library, help, the spare tools and the tool lock are drawn, then hidden by
  // the canvas's stylesheet.
  const hidden = (container: Element, selector: string) => {
    const node = container.querySelector(selector);
    expect(node, selector).not.toBeNull();
    expect(getComputedStyle(node!).display, selector).toBe("none");
  };
  {
    // Below 730 px wide, the width the side panel gets, Excalidraw's phone layout puts its spare
    // tools in their own menu.
    await using phone = await mount("open", null, null, canvas, 600);
    for (const chrome of [
      ".mobile-misc-tools-container",
      ".main-menu-trigger",
      'label:has(> [data-testid="toolbar-lock"])',
      'label:has(> [data-testid="toolbar-hand"])',
      'label:has(> [data-testid="toolbar-line"])',
    ])
      hidden(phone.screen.container, chrome);
  }
  await using canvasPanel = await mount();
  const opened = h.saves.length;
  expect(writeSketch(sketch)).toBe(true);
  const { container } = canvasPanel.screen;
  for (const chrome of [
    ".main-menu-trigger",
    ".sidebar-trigger",
    ".help-icon",
    ".App-toolbar__extra-tools-trigger",
    ".App-toolbar__divider",
    'label:has(> [data-testid="toolbar-lock"])',
    'label:has(> [data-testid="toolbar-hand"])',
    'label:has(> [data-testid="toolbar-line"])',
  ])
    hidden(container, chrome);
  // Excalidraw's dialogs mount on the page's body, outside the canvas.
  for (const dialog of [
    "HelpDialog",
    "command-palette-dialog",
    "ImageExportModal",
    "ExportDialog",
    "ttd-dialog",
    "PasteChartDialog",
    "ElementLinkDialog",
  ]) {
    const modal = document.createElement("div");
    modal.className = "excalidraw-modal-container";
    modal.innerHTML = `<div class="${dialog}"></div>`;
    document.body.append(modal);
    using _gone = { [Symbol.dispose]: () => modal.remove() };
    hidden(document.body, ".excalidraw-modal-container");
  }
  expect(container.querySelector('[data-testid="toolbar-image"]')).toBeNull();
  canvasPanel.focus();
  // A chosen tool's hint names keys for tools the canvas hides.
  await userEvent.keyboard("a");
  await vi.waitFor(() => hidden(container, ".HintViewer"));
  await userEvent.keyboard("v");
  const openFile = vi.fn(async () => []);
  using _picker = stubGlobal("showOpenFilePicker", openFile);
  using pick = vi.spyOn(HTMLInputElement.prototype, "click");
  await userEvent.keyboard(`{${mod}>}o{/${mod}}`);
  expect(openFile).not.toHaveBeenCalled();
  expect(pick).not.toHaveBeenCalled();

  // Over 1 MiB of text: refused, with the file as last saved kept.
  await userEvent.keyboard("t");
  await canvasPanel.click(600, 500);
  await vi.waitFor(() => expect(canvasPanel.app.state.editingTextElement).not.toBeNull());
  const textarea = document.querySelector<HTMLTextAreaElement>("textarea.excalidraw-wysiwyg")!;
  textarea.value = "x".repeat(1024 * 1024);
  textarea.dispatchEvent(new Event("input", { bubbles: true }));
  await userEvent.keyboard("{Escape}");
  await expect
    .element(
      page.getByText(
        "This drawing is too large to save. Undo or erase some of it; the last saved drawing is kept.",
      ),
    )
    .toBeVisible();
  expect(h.saves).toHaveLength(opened);
  // The canvas tells a hand-in it holds work it could not save; giving up sends the file, and
  // says what was left out.
  expect(writeSketch(sketch)).toBe(false);
  // Undone, the drawing fits again and can be handed in; redone, it does not.
  canvasPanel.focus();
  await userEvent.keyboard(`{${mod}>}z{/${mod}}`);
  await expect.element(page.getByText(/too large to save/)).not.toBeInTheDocument();
  expect(writeSketch(sketch)).toBe(true);
  await userEvent.keyboard(`{${mod}>}{Shift>}z{/Shift}{/${mod}}`);
  await expect.element(page.getByText(/too large to save/)).toBeVisible();
  expect(writeSketch(sketch)).toBe(false);
  setSketchSubmitting(sketch, true);
  using _sent = { [Symbol.dispose]: () => setSketchSubmitting(sketch, false) };
  await expect
    .element(
      page.getByText("Sending your last saved drawing; what was too large to save is not sent."),
    )
    .toBeVisible();
  h.problem = { ...(h.problem as object), status: "concluded", attempt: { gaveUp: true } };
  await canvasPanel.rerender();
  await expect
    .element(
      page.getByText(
        "View only: you gave up on this problem. What was too large to save was not handed in.",
      ),
    )
    .toBeVisible();
  // A skip hands nothing in.
  h.problem = { ...(h.problem as object), status: "skipped", attempt: null };
  await canvasPanel.rerender();
  await expect
    .element(page.getByText("View only: this problem was skipped.", { exact: true }))
    .toBeVisible();
});

/** The containers of what the canvas shuts; dialogs mount on the page's body. */
const OFF_TASK_CONTAINERS = [
  ".excalidraw-modal-container",
  ".context-menu",
  ".sidebar",
  ".excalidraw-hyperlinkContainer",
  ".exc-stats",
  ".confirm-dialog",
];

/**
 * What each change showed off the task, as Excalidraw reported it before the canvas shut it, and
 * what of it was ever on screen.
 */
function offTaskSeen(app: App) {
  const seen: Array<string> = [];
  const shown: Array<string> = [];
  const stop = app.onChangeEmitter.on((elements, state) => {
    for (const selector of OFF_TASK_CONTAINERS)
      for (const node of document.querySelectorAll(selector))
        if (node.childElementCount > 0 && node.checkVisibility()) shown.push(selector);
    if (elements.some((element) => element.locked)) seen.push("locked element");
    if (state.openDialog !== null) seen.push(`dialog ${state.openDialog.name}`);
    if (state.openSidebar !== null) seen.push(`sidebar ${state.openSidebar.name}`);
    if (state.showHyperlinkPopup !== false) seen.push("link");
    if (state.contextMenu !== null) seen.push("context menu");
    if (state.openMenu === "canvas") seen.push("canvas menu");
    if (state.stats.open) seen.push("stats");
    if (state.pasteDialog.shown) seen.push("chart");
    if (state.activeTool.type !== "selection") seen.push(`tool ${state.activeTool.type}`);
    if (state.activeTool.locked) seen.push("tool lock");
  });
  return {
    seen,
    shown,
    take: () => seen.splice(0),
    [Symbol.dispose]: stop,
  };
}

/** Asserts that nothing off the task is open, and that keys still go to the drawing. */
async function expectShut(canvasPanel: Awaited<ReturnType<typeof mount>>, when: string) {
  await vi.waitFor(() => {
    const state = canvasPanel.app.state;
    expect(
      {
        openDialog: state.openDialog,
        openSidebar: state.openSidebar,
        link: state.showHyperlinkPopup,
        contextMenu: state.contextMenu,
        canvasMenu: state.openMenu === "canvas",
        stats: state.stats.open,
        chart: state.pasteDialog.shown,
        tool: state.activeTool.type,
        toolLocked: state.activeTool.locked,
      },
      when,
    ).toEqual({
      openDialog: null,
      openSidebar: null,
      link: false,
      contextMenu: null,
      canvasMenu: false,
      stats: false,
      chart: false,
      tool: "selection",
      toolLocked: false,
    });
    for (const selector of OFF_TASK_CONTAINERS)
      expect(document.querySelector(`${selector} *`), `${when}: ${selector}`).toBeNull();
  });
  expect(document.activeElement?.closest("[data-practice-canvas]"), when).not.toBeNull();
}

const isMac = navigator.platform.includes("Mac");
/** A key pressed where focus is, with the command key as this platform has it. */
function press(key: string, code: string, held: ReadonlyArray<"mod" | "shift" | "alt"> = []) {
  const event = new KeyboardEvent("keydown", {
    key,
    code,
    metaKey: isMac && held.includes("mod"),
    ctrlKey: !isMac && held.includes("mod"),
    shiftKey: held.includes("shift"),
    altKey: held.includes("alt"),
    bubbles: true,
    cancelable: true,
  });
  document.activeElement!.dispatchEvent(event);
  return event;
}

/** Every way found so far into something off the task: Excalidraw's keys for it. */
const OFF_TASK_KEYS = [
  ["help", "?", "Slash", ["shift"], "dialog help"],
  ["help, command key held", "?", "Slash", ["mod", "shift"], "dialog help"],
  ["help, alt held", "?", "Slash", ["alt", "shift"], "dialog help"],
  ["image export", "E", "KeyE", ["mod", "shift"], "dialog imageExport"],
  ["search", "f", "KeyF", ["mod"], "sidebar default"],
  ["stats", "/", "Slash", ["alt"], "stats"],
  ["link editor", "k", "KeyK", ["mod"], "link"],
  ["laser", "k", "KeyK", [], "tool laser"],
  ["frame", "f", "KeyF", [], "tool frame"],
  ["hand", "h", "KeyH", [], "tool hand"],
  ["line", "l", "KeyL", [], "tool line"],
  ["line by number", "6", "Digit6", [], "tool line"],
] as const;

it.each([1000, 600])(
  "shuts whatever Excalidraw opens off the task, however it opened, %i px wide",
  async (width) => {
    await using canvasPanel = await mount("open", null, null, canvas, width);
    using offTask = offTaskSeen(canvasPanel.app);
    // The link editor needs a selected element.
    await canvasPanel.click(480, 80);
    canvasPanel.focus();
    for (const [name, key, code, held, shows] of OFF_TASK_KEYS) {
      offTask.take();
      press(key, code, held);
      await vi.waitFor(() => expect(offTask.seen, name).toContain(shows));
      await expectShut(canvasPanel, name);
      canvasPanel.focus();
    }
    // A tool locked on with q, which keeps drawing the same shape until let go.
    offTask.take();
    press("r", "KeyR");
    press("q", "KeyQ");
    await vi.waitFor(() => expect(offTask.seen).toContain("tool lock"));
    await vi.waitFor(() => expect(canvasPanel.app.state.activeTool.locked).toBe(false));
    press("v", "KeyV");
    await expectShut(canvasPanel, "tool lock");

    // Locking an element, by key or however else, leaves it free to pick.
    await canvasPanel.click(480, 80);
    canvasPanel.focus();
    offTask.take();
    press("L", "KeyL", ["mod", "shift"]);
    await vi.waitFor(() => expect(offTask.seen).toContain("locked element"));
    await vi.waitFor(() => {
      expect(canvasPanel.find("b")?.locked).toBe(false);
      expect(canvasPanel.lastSaved().elements.find((entry) => entry.id === "b")?.locked).toBe(
        false,
      );
    });

    // Clearing the canvas asks first, in a dialog Excalidraw holds outside its state.
    for (const key of ["Backspace", "Delete"]) {
      expect(press(key, key, ["mod"]).defaultPrevented, key).toBe(true);
      await expectShut(canvasPanel, `clear with ${key}`);
    }
    // Printing, with no use for the key in the app: no print dialog, and no notice from Excalidraw
    // about a palette the canvas does not have.
    expect(press("p", "KeyP", ["mod"]).defaultPrevented).toBe(true);
    press("r", "KeyR");
    await vi.waitFor(() => expect(canvasPanel.app.state.activeTool.type).toBe("rectangle"));
    expect(canvasPanel.app.state.toast).toBeNull();
    press("v", "KeyV");
    await vi.waitFor(() => expect(canvasPanel.app.state.activeTool.type).toBe("selection"));

    // The context menu, by the right button and by a long press of a finger.
    offTask.take();
    const interactive = canvasPanel.screen.container.querySelector("canvas.interactive")!;
    interactive.dispatchEvent(
      new MouseEvent("contextmenu", {
        bubbles: true,
        cancelable: true,
        button: 2,
        clientX: 500,
        clientY: 400,
      }),
    );
    await vi.waitFor(() => expect(offTask.seen).toContain("context menu"));
    await expectShut(canvasPanel, "right button");
    offTask.take();
    {
      using _timers = fakeTimers();
      canvasPanel.touch("pointerdown", 480, 80);
      vi.advanceTimersByTime(500);
    }
    await vi.waitFor(() => expect(offTask.seen).toContain("context menu"));
    canvasPanel.touch("pointerup", 480, 80);
    await expectShut(canvasPanel, "long press");

    // And straight through Excalidraw's state, as any route not found yet would.
    offTask.take();
    canvasPanel.app.updateScene({
      appState: {
        openDialog: { name: "help" },
        openSidebar: { name: "default" },
        showHyperlinkPopup: "editor",
        contextMenu: { items: [], top: 0, left: 0 },
        openMenu: "canvas",
        stats: { open: true, panels: 3 },
      },
    });
    canvasPanel.app.setActiveTool({ type: "laser" });
    await vi.waitFor(() =>
      expect(offTask.seen).toEqual(
        expect.arrayContaining([
          "dialog help",
          "sidebar default",
          "link",
          "context menu",
          "canvas menu",
          "stats",
        ]),
      ),
    );
    await expectShut(canvasPanel, "state set");
    // The drawing still takes its own keys.
    press("r", "KeyR");
    await vi.waitFor(() => expect(canvasPanel.app.state.activeTool.type).toBe("rectangle"));
    // And none of it was ever on screen, not even for the change that opened it.
    expect(offTask.shown).toEqual([]);
  },
);

it("shuts what Excalidraw opens off the task on a view-only canvas too", async () => {
  let starter: string;
  {
    await using _canvasPanel = await mount();
    starter = h.saves[0]!;
  }
  // As wide as the side panel: the phone layout, whose bottom bar a view-only canvas keeps.
  await using canvasPanel = await mount("submitted", starter, null, canvas, 600);
  using offTask = offTaskSeen(canvasPanel.app);
  // Its zoom and undo bar.
  const bar = canvasPanel.screen.container.querySelector(".App-bottom-bar");
  expect(bar).not.toBeNull();
  expect(getComputedStyle(bar!).display).toBe("none");
  canvasPanel.focus();
  for (const [name, key, code, held, shows] of [
    ["help", "?", "Slash", ["shift"], "dialog help"],
    ["help, command key held", "?", "Slash", ["mod", "shift"], "dialog help"],
    ["search", "f", "KeyF", ["mod"], "sidebar default"],
    ["stats", "/", "Slash", ["alt"], "stats"],
  ] as const) {
    offTask.take();
    press(key, code, held);
    await vi.waitFor(() => expect(offTask.seen, name).toContain(shows));
    await expectShut(canvasPanel, name);
    canvasPanel.focus();
  }
  offTask.take();
  canvasPanel.app.updateScene({ appState: { openDialog: { name: "help" } } });
  await vi.waitFor(() => expect(offTask.seen).toContain("dialog help"));
  await expectShut(canvasPanel, "state set");
  expect(offTask.shown).toEqual([]);
  expect(h.saves).toEqual([]);
});

it("hands the app its own keys from the canvas, ahead of Excalidraw", async () => {
  const heard: Array<string> = [];
  // Taking the key, without stopping it: the dispatcher keeps it from the canvas.
  const hear = (command: string) => () => void heard.push(command);
  // An older scope that hears every key no other takes: the app runs it once per key.
  using _passing = {
    [Symbol.dispose]: registerCommands(
      {},
      {
        onKeyDown: (event) => {
          heard.push(`passed ${event.key}`);
          return false;
        },
      },
    ),
  };
  using _app = {
    [Symbol.dispose]: registerCommands(
      Object.fromEntries(
        (
          [
            "commandPalette.toggle",
            "filePicker.toggle",
            "knowledge.open",
            "chat.find",
            "diff.toggle",
            "composer.stash",
          ] as const
        ).map((command) => [command, hear(command)]),
      ),
      { keybindings: () => DEFAULT_RESOLVED_KEYBINDINGS },
    ),
  };
  {
    await using canvasPanel = await mount();
    using offTask = offTaskSeen(canvasPanel.app);
    // With an element selected, where the command key's k is Excalidraw's link editor.
    await canvasPanel.click(480, 80);
    canvasPanel.focus();
    for (const [key, code, held, command] of [
      ["k", "KeyK", ["mod"], "commandPalette.toggle"],
      ["p", "KeyP", ["mod"], "filePicker.toggle"],
      ["k", "KeyK", ["mod", "alt"], "knowledge.open"],
      ["f", "KeyF", ["mod"], "chat.find"],
    ] as const) {
      heard.length = 0;
      press(key, code, held);
      expect(heard, command).toEqual([command]);
    }
    // Excalidraw's own command palette listens only when its host draws it, which the canvas does
    // not.
    press("/", "Slash", ["mod"]);
    press("P", "KeyP", ["mod", "shift"]);
    // Excalidraw heard none of them: no link editor, search, palette or notice about the palette.
    // A tool chosen after renders once whatever the keys before it changed has.
    press("r", "KeyR");
    await vi.waitFor(() => expect(canvasPanel.app.state.activeTool.type).toBe("rectangle"));
    press("v", "KeyV");
    expect(offTask.seen.filter((shown) => !shown.startsWith("tool"))).toEqual([]);
    expect(canvasPanel.app.state.toast).toBeNull();
    // Its own editing keys stay its own while the drawing can change.
    await canvasPanel.click(480, 80);
    canvasPanel.focus();
    heard.length = 0;
    press("d", "KeyD", ["mod"]);
    press("s", "KeyS", ["mod"]);
    // And a key neither of them uses still reaches the app's scopes once.
    press("j", "KeyJ");
    expect(heard).toEqual(["passed d", "passed s", "passed j"]);
    // The box and its label, duplicated.
    await vi.waitFor(() => expect(canvasPanel.app.scene.getNonDeletedElements()).toHaveLength(8));
  }
  let starter: string;
  {
    await using _canvasPanel = await mount();
    starter = h.saves[0]!;
  }
  // A view-only canvas edits nothing, so the app has them back.
  await using canvasPanel = await mount("submitted", starter);
  canvasPanel.focus();
  heard.length = 0;
  press("d", "KeyD", ["mod"]);
  press("s", "KeyS", ["mod"]);
  expect(heard).toEqual(["diff.toggle", "composer.stash"]);
});

it("lets nothing dropped onto the canvas land", async () => {
  await using canvasPanel = await mount();
  const interactive = canvasPanel.screen.container.querySelector("canvas.interactive")!;
  const rectangle = {
    id: "dropped",
    type: "rectangle",
    x: 600,
    y: 500,
    width: 80,
    height: 80,
  };
  const library = new DataTransfer();
  library.setData(
    "application/vnd.excalidrawlib+json",
    JSON.stringify({
      type: "excalidrawlib",
      version: 2,
      libraryItems: [{ id: "item", status: "unpublished", elements: [rectangle], created: 0 }],
    }),
  );
  const scene = new DataTransfer();
  scene.items.add(
    new File(
      [
        JSON.stringify({
          type: "excalidraw",
          version: 2,
          elements: [rectangle],
          appState: {},
          files: {},
        }),
      ],
      "other.excalidraw",
      { type: "application/json" },
    ),
  );
  const text = new DataTransfer();
  text.setData("text/plain", "dropped words");
  for (const [name, data] of [
    ["library item", library],
    ["scene file", scene],
    ["text", text],
  ] as const) {
    const drop = new DragEvent("drop", {
      bubbles: true,
      cancelable: true,
      dataTransfer: data,
      clientX: 600,
      clientY: 500,
    });
    interactive.dispatchEvent(drop);
    expect(drop.defaultPrevented, name).toBe(true);
  }
  // Nor onto the text editor: the drawing would be replaced by the file.
  canvasPanel.focus();
  await userEvent.keyboard("t");
  await canvasPanel.click(600, 500);
  await vi.waitFor(() => expect(canvasPanel.app.state.editingTextElement).not.toBeNull());
  document
    .querySelector("textarea.excalidraw-wysiwyg")!
    .dispatchEvent(new DragEvent("drop", { bubbles: true, cancelable: true, dataTransfer: scene }));
  await userEvent.keyboard("{Escape}");
  // Something drawn after, so a drop still being read has had its time to land.
  const starter = canvasPanel.lastSaved().elements.map((element) => element.id);
  expect(starter).toEqual(expect.arrayContaining(["a", "b", "ab"]));
  canvasPanel.focus();
  await userEvent.keyboard("r");
  await userEvent.dragAndDrop(interactive, interactive, {
    sourcePosition: { x: 400, y: 400 },
    targetPosition: { x: 480, y: 460 },
  });
  const drawn = () =>
    canvasPanel.lastSaved().elements.filter((element) => !starter.includes(element.id));
  await vi.waitFor(() => expect(drawn().map((element) => element.type)).toContain("rectangle"));
  expect(drawn().map((element) => element.type)).toEqual(["rectangle"]);
  expect(canvasPanel.app.scene.getNonDeletedElements()).toHaveLength(starter.length + 1);
});

it("adds no link by key or style panel, and opens none a saved sketch carries", async () => {
  let starter: string;
  {
    await using canvasPanel = await mount();
    starter = h.saves[0]!;
    await canvasPanel.click(480, 80);
    const button = await vi.waitFor(() =>
      canvasPanel.screen.container.querySelector('button[aria-label="Add link"]'),
    );
    expect(button).not.toBeVisible();
  }
  const linked = JSON.parse(starter) as { elements: Array<{ id: string; link: string | null }> };
  linked.elements.find((entry) => entry.id === "b")!.link = "https://example.com/";
  await using canvasPanel = await mount("submitted", JSON.stringify(linked));
  using open = vi.spyOn(window, "open").mockReturnValue(null);
  // A view-only canvas opens an element's link on a click anywhere on it.
  await canvasPanel.click(480, 80);
  expect(open).not.toHaveBeenCalled();
});

it("shuts help, search and the link editor opened from a style control", async () => {
  await using canvasPanel = await mount();
  using offTask = offTaskSeen(canvasPanel.app);
  await canvasPanel.click(480, 80);
  for (const control of ['[data-testid="strokeWidth-bold"]', '[data-testid="opacity"]']) {
    const element = await vi.waitFor(() =>
      canvasPanel.screen.container.querySelector<HTMLInputElement>(control)!,
    );
    await userEvent.click(element.type === "radio" ? element.closest("label")! : element);
    expect(document.activeElement?.tagName).toBe("INPUT");
    for (const [key, code, held] of [
      ["?", "Slash", ["shift"]],
      ["k", "KeyK", ["mod"]],
      ["f", "KeyF", ["mod"]],
    ] as const) {
      press(key, code, held);
      await expectShut(canvasPanel, `${control}: ${key}`);
      await userEvent.click(element.type === "radio" ? element.closest("label")! : element);
    }
  }
  expect(offTask.seen).toEqual(expect.arrayContaining(["dialog help", "link"]));
});

it("pastes shapes and text, and no frame, picture, embed, link, lock or file data", async () => {
  await using canvasPanel = await mount();
  await canvasPanel.click(600, 500);
  canvasPanel.focus();
  const paste = (type: string, value: string | File) => {
    const data = new DataTransfer();
    if (typeof value === "string") data.setData(type, value);
    else data.items.add(value);
    document.activeElement!.dispatchEvent(
      new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }),
    );
  };
  const box = { x: 0, y: 0, width: 40, height: 40 };
  const elements = (...entries: Array<object>) =>
    JSON.stringify({ type: "excalidraw/clipboard", elements: entries, files: {} });
  paste("text/plain", elements({ ...box, id: "linked", type: "rectangle", link: "https://a.b/" }));
  paste("text/plain", elements({ ...box, id: "image", type: "image", fileId: "f" }));
  for (const type of ["frame", "magicframe", "embeddable", "iframe"])
    paste("text/plain", elements({ ...box, id: type, type }));
  // One element the canvas has no place for refuses the whole paste.
  paste(
    "text/plain",
    elements({ ...box, id: "kept", type: "rectangle" }, { ...box, id: "around", type: "frame" }),
  );
  paste(
    "text/plain",
    JSON.stringify({
      type: "excalidraw/clipboard",
      elements: [{ ...box, id: "picture", type: "rectangle" }],
      files: { f: { id: "f", mimeType: "image/png", dataURL: "data:image/png;base64,AA==" } },
    }),
  );
  const url = "https://www.youtube.com/watch?v=aqz-KE-bpKQ";
  paste("text/plain", url);
  paste("text/plain", "graph TD\nA-->B");
  await vi.waitFor(() => expect(canvasPanel.lastSaved().elements).toHaveLength(9));
  const pasted = canvasPanel.lastSaved().elements.slice(6);
  expect(
    pasted.map(({ type, originalText, link, fontSize }) => ({
      type,
      originalText,
      link,
      fontSize,
    })),
  ).toEqual(
    [url, "graph TD", "A-->B"].map((originalText) => ({
      type: "text",
      originalText,
      link: null,
      fontSize: 28,
    })),
  );

  // A locked shape arrives free to pick.
  paste("text/plain", elements({ ...box, id: "locked", type: "rectangle", locked: true }));
  await vi.waitFor(() => {
    expect(canvasPanel.lastSaved().elements).toHaveLength(10);
    expect(canvasPanel.lastSaved().elements.at(-1)).toMatchObject({
      type: "rectangle",
      locked: false,
    });
  });
  expect(canvasPanel.app.scene.getNonDeletedElements().at(-1)).toMatchObject({ locked: false });

  // Each kind the canvas draws, together in one paste.
  const line = {
    points: [
      [0, 0],
      [40, 40],
    ],
  };
  paste(
    "text/plain",
    elements(
      { ...box, id: "p-ellipse", type: "ellipse" },
      { ...box, id: "p-diamond", type: "diamond" },
      { ...box, ...line, id: "p-arrow", type: "arrow" },
      { ...box, ...line, id: "p-line", type: "line" },
      { ...box, ...line, id: "p-pen", type: "freedraw", pressures: [] },
    ),
  );
  await vi.waitFor(() => expect(canvasPanel.lastSaved().elements).toHaveLength(15));
  expect(
    canvasPanel
      .lastSaved()
      .elements.slice(10)
      .map((element) => element.type),
  ).toEqual(["ellipse", "diamond", "arrow", "line", "freedraw"]);

  // Last, since Excalidraw's notice that pictures are off covers the canvas.
  paste("", new File([new Uint8Array([137, 80, 78, 71])], "shot.png", { type: "image/png" }));
  await vi.waitFor(() => expect(canvasPanel.app.state.errorMessage).toBeTruthy());
  expect(canvasPanel.app.scene.getNonDeletedElements()).toHaveLength(15);
  expect(canvasPanel.lastSaved().files).toEqual({});
});

it("says when a save failed until a later one lands", async () => {
  await using _canvasPanel = await mount();
  h.saveListener!(canvas.sketch, true, true);
  await expect.element(page.getByText(/could not be saved/)).toBeVisible();
  h.saveListener!(canvas.sketch, false);
  await expect.element(page.getByText(/could not be saved/)).not.toBeInTheDocument();
});

it("opens a question's sketch blank and gridless, and keeps it as it was once the question is done", async () => {
  const sketchFile = {
    environmentId,
    cwd: "/notebook",
    relativePath: "practice/sketches/q1.excalidraw",
  };
  const container = document.createElement("div");
  container.style.cssText = "width:800px;height:600px;position:fixed;top:0;left:0";
  const panel = (questionId = "q1") => (
    <PracticeCanvasPanel
      environmentId={environmentId}
      canvas={{
        id: `practice-canvas:${questionId}`,
        kind: "practice-canvas",
        threadId: ThreadId.make("t"),
        questionId,
        label: "Where does the cache go?",
      }}
      cwd="/notebook"
    />
  );
  const open = async (question: object, sketch: string | null) => {
    h.sketch = sketch === null ? null : { contents: sketch };
    h.saves.length = 0;
    h.question = { id: "q1", ...question };
    await using stack = new AsyncDisposableStack();
    stack.use(await render(panel(), { container }));
    await vi.waitFor(() => expect(container.querySelector("canvas.interactive")).not.toBeNull());
    const app = appOf(container.querySelector("canvas.interactive")!);
    const environment = stack.move();
    return { app, [Symbol.asyncDispose]: () => environment.disposeAsync() };
  };

  let drawn: string;
  {
    await using opened = await open({ status: "open", answer: null }, null);
    // A blank file goes in, and holds no drawing.
    expect(JSON.parse(h.saves[0]!).elements).toEqual([]);
    expect(sketchDrawn(sketchFile)).toBe(false);
    expect((opened.app as unknown as { props: { gridModeEnabled: boolean } }).props).toMatchObject({
      gridModeEnabled: false,
    });
    // A box too small to see is no drawing: its picture would show nothing.
    const { convertToExcalidrawElements } = await import("@excalidraw/excalidraw");
    const [made] = convertToExcalidrawElements([{ type: "rectangle", x: 50, y: 50 }]);
    opened.app.updateScene({ elements: [{ ...made!, width: 0, height: 0 }] });
    await vi.waitFor(() => expect(JSON.parse(h.saves.at(-1)!).elements).toHaveLength(1));
    expect(sketchDrawn(sketchFile)).toBe(false);
    opened.app.updateScene({ elements: [] });
    await vi.waitFor(() => expect(JSON.parse(h.saves.at(-1)!).elements).toEqual([]));
    container.querySelector<HTMLElement>(".excalidraw")!.focus();
    await userEvent.keyboard("r");
    const interactive = container.querySelector<HTMLCanvasElement>("canvas.interactive")!;
    // Synthetic pointers have no capture to take.
    interactive.setPointerCapture = () => {};
    interactive.releasePointerCapture = () => {};
    const point = (type: "pointerdown" | "pointermove" | "pointerup", x: number, y: number) =>
      interactive.dispatchEvent(
        new PointerEvent(type, {
          bubbles: true,
          cancelable: true,
          pointerId: 1,
          pointerType: "mouse",
          isPrimary: true,
          button: type === "pointermove" ? -1 : 0,
          buttons: type === "pointerup" ? 0 : 1,
          clientX: x,
          clientY: y,
        }),
      );
    point("pointerdown", 200, 200);
    await vi.waitFor(() => expect(opened.app.state.cursorButton).toBe("down"));
    {
      // Excalidraw takes the pointer's moves once a frame.
      using _timers = fakeTimers();
      for (const [x, y] of [
        [300, 260],
        [400, 320],
      ] as const) {
        point("pointermove", x, y);
        vi.advanceTimersToNextFrame();
      }
    }
    point("pointerup", 400, 320);
    await vi.waitFor(() => expect(sketchDrawn(sketchFile)).toBe(true));
    drawn = h.saves.at(-1)!;
    const [box] = JSON.parse(drawn).elements as Array<SceneElement>;
    expect(box).toMatchObject({ type: "rectangle" });
    expect(box!.width).toBeGreaterThan(50);
    expect(box!.height).toBeGreaterThan(50);
    setSketchSubmitting(sketchFile, true);
    using _sent = { [Symbol.dispose]: () => setSketchSubmitting(sketchFile, false) };
    await expect.element(page.getByText("Sending your sketch…")).toBeVisible();
  }
  for (const [question, notice] of [
    [
      { status: "answered", answer: { sketch: { id: "thread-1-sketch" } } },
      "View only: this sketch was handed in with your answer.",
    ],
    [
      { status: "answered", answer: { text: "Mine." } },
      "View only: you answered without this sketch.",
    ],
    [{ status: "skipped", answer: null }, "View only: this question was replaced."],
  ] as const) {
    await using opened = await open(question, drawn);
    await expect.element(page.getByText(notice)).toBeVisible();
    expect(opened.app.state.viewModeEnabled, notice).toBe(true);
    expect(h.saves, notice).toEqual([]);
  }
  h.question = { id: "q-other", status: "open", answer: null };
  await using _gone = await render(panel(), { container });
  await expect.element(page.getByText("This question is no longer in the session.")).toBeVisible();
});
