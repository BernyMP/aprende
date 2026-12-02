import "~/index.css";

import { EnvironmentId, ThreadId, type LearningProblemCanvasView } from "@aprende/contracts";
import { summarizeCanvasScene } from "@aprende/shared/canvasScene";
import { routeArrow } from "@aprende/shared/canvasStarter";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import { fakeTimers, render, stubGlobal } from "../../../test/render";

const h = vi.hoisted(() => ({
  sketch: null as null | { contents: string },
  saves: [] as Array<string>,
  problem: null as unknown,
  saveListener: null as null | ((path: string, pending: boolean, failed?: true) => void),
}));
vi.mock(import("./useLearningThread"), () => ({
  useLearningThread: (() => ({ problems: [h.problem] })) as never,
}));
vi.mock(import("../files/fileSaveSessions"), () => ({
  useFileSaveSession: ((_target: unknown, listener: typeof h.saveListener) => {
    h.saveListener = listener;
  }) as never,
  changeFileSaveSession: (_target: unknown, contents: string) => void h.saves.push(contents),
  flushFileSaveFolder: (async () => true) as never,
}));
vi.mock(import("../files/projectFilesQueryState"), () => ({
  setProjectFileQueryData: () => {},
  getOptimisticProjectFileQueryData: () => null,
}));
vi.mock(import("./practiceCanvasSketch"), async (original) => ({
  ...(await original()),
  readSketch: async () => h.sketch,
}));

import { flushSketch, loadPracticeCanvasPanel, setSketchSubmitting } from "./practiceCanvasSketch";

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
  readonly elbowed?: boolean;
}
/** Excalidraw's App, which the panel reaches only through its public API. */
interface App {
  readonly state: {
    readonly zoom: { readonly value: number };
    readonly scrollX: number;
    readonly scrollY: number;
    readonly openDialog: unknown;
    readonly openSidebar: unknown;
    readonly activeTool: { readonly type: string };
    readonly editingTextElement: unknown;
    readonly multiElement: unknown;
    readonly contextMenu: unknown;
    readonly currentItemFontSize: number;
    readonly showHyperlinkPopup: unknown;
    readonly errorMessage: unknown;
    readonly cursorButton: string;
    readonly viewModeEnabled: boolean;
    readonly selectedElementsAreBeingDragged: boolean;
  };
  readonly scene: { readonly getNonDeletedElements: () => ReadonlyArray<SceneElement> };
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
) {
  h.sketch = sketch === null ? null : { contents: sketch };
  h.saves.length = 0;
  h.problem = { id: "p1", status, canvas: spec, attempt };
  await page.viewport(1280, 800);
  const container = document.createElement("div");
  container.style.cssText = "width:1000px;height:700px;position:fixed;top:0;left:0";
  await using stack = new AsyncDisposableStack();
  const screen = stack.use(
    await render(
      <PracticeCanvasPanel
        environmentId={environmentId}
        canvas={{
          id: "practice-canvas:p1",
          kind: "practice-canvas",
          threadId: ThreadId.make("t"),
          problemId: "p1",
        }}
        cwd="/notebook"
      />,
      { container },
    ),
  );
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
    click: (x: number, y: number) => userEvent.click(interactive, { position: at(x, y) }),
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
  arrow?.points?.map(([x, y]) => [Math.round(arrow.x + x), Math.round(arrow.y + y)]);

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
  await canvasPanel.screen.unmount();
  expect(h.saves.at(-1)).toContain("my answer? in words");
});

it("saves an arrow still being drawn point by point when the canvas closes", async () => {
  await using canvasPanel = await mount();
  canvasPanel.focus();
  await userEvent.keyboard("a");
  await canvasPanel.click(500, 400);
  await canvasPanel.click(600, 460);
  await canvasPanel.click(700, 400);
  await canvasPanel.hover(900, 200);
  await vi.waitFor(() => expect(canvasPanel.app.state.multiElement).not.toBeNull());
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
  // An arrow still being drawn is handed in as it is, and its end then follows the pointer.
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
  await canvasPanel.hover(300, 560);
  await canvasPanel.drag([480, 80], [480, 380]);
  expect(canvasPanel.find("b")).toMatchObject({ x: 400, y: 40 });
  await flushSketch(sketch);
  await canvasPanel.screen.unmount();
  expect(h.saves).toHaveLength(opened + 1);
  // Opened with no sketch while one is handed in, it shows the starter without saving it.
  await using _reopened = await mount("open", null);
  expect(h.saves).toEqual([]);
});

it("keeps Excalidraw's chrome, a dropped file and an oversize save away from the drawing", async () => {
  await using canvasPanel = await mount();
  const opened = h.saves.length;
  const { container } = canvasPanel.screen;
  // The file menu, the library and help are drawn, then hidden by the canvas's stylesheet.
  for (const chrome of [".main-menu-trigger", ".sidebar-trigger", ".help-icon"]) {
    const node = container.querySelector(chrome);
    expect(node, chrome).not.toBeNull();
    expect(getComputedStyle(node!).display, chrome).toBe("none");
  }
  expect(container.querySelector('[data-testid="toolbar-image"]')).toBeNull();
  const openFile = vi.fn(async () => []);
  using _picker = stubGlobal("showOpenFilePicker", openFile);
  using pick = vi.spyOn(HTMLInputElement.prototype, "click");
  canvasPanel.focus();
  await userEvent.keyboard(`{${mod}>}o{/${mod}}`);
  expect(openFile).not.toHaveBeenCalled();
  expect(pick).not.toHaveBeenCalled();
  await userEvent.keyboard("?k");
  expect(canvasPanel.app.state.openDialog).toBeNull();
  expect(canvasPanel.app.state.activeTool.type).toBe("selection");
  const menu = new MouseEvent("contextmenu", {
    bubbles: true,
    cancelable: true,
    button: 2,
    clientX: 500,
    clientY: 400,
  });
  container.querySelector("canvas.interactive")!.dispatchEvent(menu);
  expect(menu.defaultPrevented).toBe(true);
  expect(canvasPanel.app.state.contextMenu).toBeNull();

  const transfer = new DataTransfer();
  transfer.items.add(new File(["{}"], "other.excalidraw", { type: "application/json" }));
  const drop = new DragEvent("drop", { bubbles: true, cancelable: true, dataTransfer: transfer });
  container.querySelector("canvas.interactive")!.dispatchEvent(drop);
  expect(drop.defaultPrevented).toBe(true);

  // Over 1 MiB of text: refused, with the file as last saved kept.
  canvasPanel.focus();
  await userEvent.keyboard("t");
  await canvasPanel.click(600, 500);
  await vi.waitFor(() => expect(canvasPanel.app.state.editingTextElement).not.toBeNull());
  const textarea = document.querySelector<HTMLTextAreaElement>("textarea.excalidraw-wysiwyg")!;
  textarea.value = "x".repeat(1024 * 1024);
  textarea.dispatchEvent(new Event("input", { bubbles: true }));
  await userEvent.keyboard("{Escape}");
  await expect.element(page.getByText(/too large to save/)).toBeVisible();
  expect(h.saves).toHaveLength(opened);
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
    for (const keys of ["{Control>}k{/Control}", "{Meta>}k{/Meta}"]) {
      await userEvent.keyboard(keys);
      expect(canvasPanel.app.state.showHyperlinkPopup).toBe(false);
    }
  }
  const linked = JSON.parse(starter) as { elements: Array<{ id: string; link: string | null }> };
  linked.elements.find((entry) => entry.id === "b")!.link = "https://example.com/";
  await using canvasPanel = await mount("submitted", JSON.stringify(linked));
  using open = vi.spyOn(window, "open").mockReturnValue(null);
  // A view-only canvas opens an element's link on a click anywhere on it.
  await canvasPanel.click(480, 80);
  expect(open).not.toHaveBeenCalled();
});

it("keeps help, search and the link editor shut after a style control was clicked", async () => {
  await using canvasPanel = await mount();
  await canvasPanel.click(480, 80);
  for (const control of ['[data-testid="strokeWidth-bold"]', '[data-testid="opacity"]']) {
    const element = await vi.waitFor(() =>
      canvasPanel.screen.container.querySelector<HTMLInputElement>(control)!,
    );
    await userEvent.click(element.type === "radio" ? element.closest("label")! : element);
    expect(document.activeElement?.tagName).toBe("INPUT");
    for (const keys of ["?", "{Control>}k{/Control}", "{Meta>}k{/Meta}", "{Meta>}f{/Meta}"]) {
      await userEvent.keyboard(keys);
      expect(canvasPanel.app.state.openDialog).toBeNull();
      expect(canvasPanel.app.state.openSidebar).toBeNull();
      expect(canvasPanel.app.state.showHyperlinkPopup).toBe(false);
    }
  }
  // The app hears the command key's k, which opens its command palette.
  const heard = vi.fn((_event: KeyboardEvent) => {});
  window.addEventListener("keydown", heard);
  using _listening = { [Symbol.dispose]: () => window.removeEventListener("keydown", heard) };
  await userEvent.keyboard(`{${mod}>}k{/${mod}}`);
  expect(heard.mock.calls.filter(([event]) => event.key === "k")).toHaveLength(1);
  expect(canvasPanel.app.state.showHyperlinkPopup).toBe(false);
});

it("pastes text as plain text, and no picture, embed, link or file data", async () => {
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

  // Last, since Excalidraw's notice that pictures are off covers the canvas.
  paste("", new File([new Uint8Array([137, 80, 78, 71])], "shot.png", { type: "image/png" }));
  await vi.waitFor(() => expect(canvasPanel.app.state.errorMessage).toBeTruthy());
  expect(canvasPanel.app.scene.getNonDeletedElements()).toHaveLength(9);
  expect(canvasPanel.lastSaved().files).toEqual({});
});

it("says when a save failed until a later one lands", async () => {
  await using _canvasPanel = await mount();
  h.saveListener!(canvas.sketch, true, true);
  await expect.element(page.getByText(/could not be saved/)).toBeVisible();
  h.saveListener!(canvas.sketch, false);
  await expect.element(page.getByText(/could not be saved/)).not.toBeInTheDocument();
});
