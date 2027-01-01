import "~/index.css";

import { scopedThreadKey } from "@aprende/client-runtime/environment";
import { EnvironmentId, ThreadId, type LearningQuestionView } from "@aprende/contracts";
import { RegistryContext } from "@effect/atom-react";
import { AtomRegistry } from "effect/reactivity";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import { render } from "../../../test/render";

const state = vi.hoisted(() => ({
  command: undefined as undefined | ((call: { readonly input: unknown }) => Promise<unknown>),
  /** Every permission the card reads is refused. */
  denied: false,
  readSketch: undefined as undefined | ((file: unknown, unsaved: boolean) => Promise<unknown>),
  /** The canvas's scene code, loaded on demand. */
  loadScene: undefined as undefined | (() => Promise<unknown>),
}));
vi.mock(import("@effect/atom-react"), async (original) => {
  const real = await original();
  return {
    ...real,
    useAtomValue: ((atom: never) => (state.denied ? false : real.useAtomValue(atom))) as never,
  };
});
vi.mock(import("~/state/use-atom-command"), () => ({
  useAtomCommand: (() => (call: { readonly input: unknown }) => state.command!(call)) as never,
}));
vi.mock(import("~/assets/assetUrls"), async (original) => ({
  ...(await original()),
  useAssetUrls: ((_environmentId: unknown, resources: ReadonlyArray<unknown>) =>
    resources.map(() => "data:image/png;base64,iVBORw0KGgo=")) as never,
}));
// The card pictures the sketch only to hand it in. Whether it is drawn or being handed in stays
// real: the canvas reads and writes both.
vi.mock(import("./practiceCanvasSketch"), async (original) => ({
  ...(await original()),
  flushSketch: async () => true,
  readSketch: ((file: unknown, unsaved: boolean) => state.readSketch!(file, unsaved)) as never,
  uploadDrawing: async () => ({ attachment: picture, release: () => {} }),
  loadPracticeCanvasScene: (() => state.loadScene!()) as never,
}));

import { useRightPanelStore } from "~/rightPanelStore";
import {
  holdSketchWriter,
  noteSketchDrawn,
  setSketchSubmitting,
  sketchDrawn,
  sketchSubmitting,
} from "./practiceCanvasSketch";
import { QuestionCard } from "./QuestionCard";
import { checkSketchDrawn } from "./sketchHandIn";

const picture = {
  type: "image",
  id: "pending-sketch",
  name: "drawing.png",
  mimeType: "image/png",
  sizeBytes: 3,
} as const;
const drawnScene = JSON.stringify({ elements: [{ id: "a", type: "freedraw" }] });

function setup() {
  const command = vi.fn(async (_call: { readonly input: unknown }) => ({ _tag: "Success" }));
  state.command = command;
  state.denied = false;
  state.readSketch = async () => null;
  state.loadScene = async () => ({
    sketchHasDrawing: (contents: string) => JSON.parse(contents).elements.length > 0,
    sketchPng: async () => new Blob(["png"], { type: "image/png" }),
  });
  return { command };
}

const environmentId = EnvironmentId.make("environment");
const threadRef = { environmentId, threadId: ThreadId.make("thread-1") };
const threadKey = scopedThreadKey(threadRef);
const ownSketchPanel = () => ({
  [Symbol.dispose]() {
    useRightPanelStore.getState().closeAllSurfaces(threadRef);
  },
});
const question: LearningQuestionView = {
  id: "q-cache",
  threadId: threadRef.threadId,
  purpose: "check",
  format: "recall",
  prompt: "Where does the cache go?",
  options: [],
  allowMultiple: false,
  planNodeId: null,
  status: "open",
  createdAt: "2026-12-01T00:00:00.000Z",
  answer: null,
  reveal: null,
};
// Each test has its own question id: whether a sketch is drawn outlives a render.
const sketchOf = (id: string) => ({
  environmentId,
  cwd: "/notebook",
  relativePath: `practice/sketches/${id}.excalidraw`,
});
const card = (view: LearningQuestionView) => (
  <QuestionCard question={view} threadRef={threadRef} markdownCwd="/notebook" />
);

it("submits a single contrast with one tap and no text or confirmation", async () => {
  const { command } = setup();
  const check = {
    ...question,
    id: "q-one-tap",
    format: "choice" as const,
    options: ["Before", "After"],
  };
  await using screen = await render(card(check));
  await expect.element(screen.getByRole("button", { name: "Answer" })).not.toBeInTheDocument();
  await expect.element(screen.getByRole("textbox")).not.toBeInTheDocument();
  await userEvent.click(screen.getByRole("radio", { name: /After/ }));
  expect(command).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({
      input: {
        threadId: threadRef.threadId,
        questionId: check.id,
        selectedOptions: [1],
        dontKnow: false,
      },
    }),
  );
});

it("offers a sketch beside a recall answer the tutor grades, and opens it only when asked", async () => {
  setup();
  using _panel = ownSketchPanel();
  await using screen = await render(card({ ...question, id: "q-offer" }));
  await expect.element(screen.getByRole("textbox", { name: "Your answer" })).toBeVisible();
  await expect.element(screen.getByRole("button", { name: "Answer" })).toBeDisabled();
  expect(useRightPanelStore.getState().byThreadKey[threadKey]).toBeUndefined();

  await userEvent.click(screen.getByRole("button", { name: "Sketch" }));
  expect(useRightPanelStore.getState().byThreadKey[threadKey]?.surfaces).toEqual([
    {
      id: "practice-canvas:q-offer",
      kind: "practice-canvas",
      threadId: threadRef.threadId,
      questionId: "q-offer",
      label: "Where does the cache go?",
    },
  ]);

  for (const other of [
    { ...question, id: "q-goal", purpose: "goal" },
    {
      ...question,
      id: "q-choice",
      format: "choice",
      allowMultiple: true,
      options: ["Before", "After"],
    },
  ] as const) {
    await using shown = await render(card(other));
    await expect.element(shown.getByRole("button", { name: "Answer" })).toBeVisible();
    await expect.element(shown.getByRole("button", { name: "Sketch" })).not.toBeInTheDocument();
  }
});

it("answers with a sketch alone, with words, or with words alone when nothing is drawn", async () => {
  const { command } = setup();
  // A sketch drawn before the page loaded counts: the card reads its file once.
  const read = vi.fn(async () => ({ contents: drawnScene }));
  state.readSketch = read;
  await using screen = await render(card({ ...question, id: "q-alone" }));
  await expect.element(screen.getByText("Your sketch goes with your answer.")).toBeVisible();
  expect(read).toHaveBeenCalledOnce();
  await userEvent.click(screen.getByRole("button", { name: "Answer" }));
  await vi.waitFor(() =>
    expect(command).toHaveBeenCalledWith({
      environmentId,
      input: {
        threadId: threadRef.threadId,
        questionId: "q-alone",
        selectedOptions: [],
        dontKnow: false,
        sketch: picture,
      },
    }),
  );
  // The canvas stays view only once the answer is in.
  expect(sketchSubmitting(sketchOf("q-alone"))).toBe(true);
  setSketchSubmitting(sketchOf("q-alone"), false);

  state.readSketch = async () => ({ contents: drawnScene });
  await using both = await render(card({ ...question, id: "q-both" }));
  await userEvent.type(both.getByRole("textbox"), "Before the database.");
  await userEvent.click(both.getByRole("button", { name: "Answer" }));
  await vi.waitFor(() =>
    expect(command).toHaveBeenLastCalledWith(
      expect.objectContaining({
        input: expect.objectContaining({ text: "Before the database.", sketch: picture }),
      }),
    ),
  );
  setSketchSubmitting(sketchOf("q-both"), false);

  // Erased to nothing, the sketch is not sent and its file is not read again.
  await using words = await render(card({ ...question, id: "q-words" }));
  noteSketchDrawn(sketchOf("q-words"), true);
  await expect.element(words.getByText("Your sketch goes with your answer.")).toBeVisible();
  noteSketchDrawn(sketchOf("q-words"), false);
  await expect
    .element(words.getByText("Your sketch goes with your answer."))
    .not.toBeInTheDocument();
  await expect.element(words.getByRole("button", { name: "Answer" })).toBeDisabled();
  const reads = vi.fn(async () => null);
  state.readSketch = reads;
  await userEvent.type(words.getByRole("textbox"), "Before the database.");
  await userEvent.keyboard("{Control>}{Enter}{/Control}");
  await vi.waitFor(() =>
    expect(command).toHaveBeenLastCalledWith({
      environmentId,
      input: {
        threadId: threadRef.threadId,
        questionId: "q-words",
        selectedOptions: [],
        dontKnow: false,
        text: "Before the database.",
      },
    }),
  );
  expect(reads).not.toHaveBeenCalled();
  expect(sketchSubmitting(sketchOf("q-words"))).toBe(false);

  // Answered before the first read is back, the card waits for it rather than drop the sketch.
  let readBack!: (read: unknown) => void;
  state.readSketch = (_file, unsaved) =>
    unsaved
      ? new Promise((resolve) => {
          readBack = resolve;
        })
      : Promise.resolve({ contents: drawnScene });
  await using fast = await render(card({ ...question, id: "q-fast" }));
  await userEvent.type(fast.getByRole("textbox"), "Before the database.");
  await userEvent.click(fast.getByRole("button", { name: "Answer" }));
  readBack({ contents: drawnScene });
  await vi.waitFor(() =>
    expect(command).toHaveBeenLastCalledWith(
      expect.objectContaining({
        input: expect.objectContaining({ questionId: "q-fast", sketch: picture }),
      }),
    ),
  );
  setSketchSubmitting(sketchOf("q-fast"), false);

  // A read that comes back after the canvas saved a stroke does not undo what the canvas said.
  state.readSketch = (_file, unsaved) =>
    unsaved
      ? new Promise((resolve) => {
          readBack = resolve;
        })
      : Promise.resolve({ contents: drawnScene });
  await using late = await render(card({ ...question, id: "q-late" }));
  noteSketchDrawn(sketchOf("q-late"), true);
  readBack(null);
  await userEvent.click(late.getByRole("button", { name: "Answer" }));
  await vi.waitFor(() =>
    expect(command).toHaveBeenLastCalledWith(
      expect.objectContaining({
        input: expect.objectContaining({ questionId: "q-late", sketch: picture }),
      }),
    ),
  );
  expect(sketchDrawn(sketchOf("q-late"))).toBe(true);
  setSketchSubmitting(sketchOf("q-late"), false);

  // A read that failed is tried again at Answer, and a drawing it then finds goes.
  let readable = false;
  state.readSketch = async (_file, unsaved) =>
    unsaved && !readable ? { error: "Could not read it." } : { contents: drawnScene };
  await using again = await render(card({ ...question, id: "q-again" }));
  expect(await checkSketchDrawn(sketchOf("q-again"))).toBeNull();
  readable = true;
  await userEvent.type(again.getByRole("textbox"), "Before the database.");
  await userEvent.click(again.getByRole("button", { name: "Answer" }));
  await vi.waitFor(() =>
    expect(command).toHaveBeenLastCalledWith(
      expect.objectContaining({
        input: expect.objectContaining({ questionId: "q-again", sketch: picture }),
      }),
    ),
  );
  setSketchSubmitting(sketchOf("q-again"), false);

  // Clicked twice while the first read is out, it answers once.
  command.mockClear();
  state.readSketch = () =>
    new Promise((resolve) => {
      readBack = resolve;
    });
  await using twice = await render(card({ ...question, id: "q-twice" }));
  await userEvent.type(twice.getByRole("textbox"), "Before the database.");
  await userEvent.click(twice.getByRole("button", { name: "Answer" }));
  await userEvent.click(twice.getByRole("button", { name: "Answer" }), { force: true });
  readBack(null);
  await vi.waitFor(() => expect(command).toHaveBeenCalled());
  expect(command).toHaveBeenCalledOnce();

  // A stroke the open canvas has not saved yet counts: the card saves it before it looks.
  state.readSketch = async (_file, unsaved) => (unsaved ? null : { contents: drawnScene });
  await using unsaved = await render(card({ ...question, id: "q-unsaved" }));
  const canvasFile = sketchOf("q-unsaved");
  await vi.waitFor(() => expect(sketchDrawn(canvasFile)).toBe(false));
  using _canvas = {
    [Symbol.dispose]: holdSketchWriter(canvasFile, () => {
      noteSketchDrawn(canvasFile, true);
      return true;
    }),
  };
  await userEvent.type(unsaved.getByRole("textbox"), "Before the database.");
  await userEvent.click(unsaved.getByRole("button", { name: "Answer" }));
  await vi.waitFor(() =>
    expect(command).toHaveBeenLastCalledWith(
      expect.objectContaining({
        input: expect.objectContaining({ questionId: "q-unsaved", sketch: picture }),
      }),
    ),
  );
  setSketchSubmitting(canvasFile, false);

  // "I don't know yet" goes alone, whatever is drawn.
  await using dunno = await render(card({ ...question, id: "q-dunno" }));
  noteSketchDrawn(sketchOf("q-dunno"), true);
  await userEvent.click(dunno.getByRole("button", { name: "I don't know yet" }));
  await vi.waitFor(() =>
    expect(command).toHaveBeenLastCalledWith({
      environmentId,
      input: {
        threadId: threadRef.threadId,
        questionId: "q-dunno",
        selectedOptions: [],
        dontKnow: true,
      },
    }),
  );
});

it("answers in words when the sketch cannot be read, unless its canvas is open", async () => {
  const { command } = setup();
  state.readSketch = async () => ({ error: "Could not read it." });
  await using screen = await render(card({ ...question, id: "q-unread" }));
  await userEvent.type(screen.getByRole("textbox"), "Before the database.");
  await userEvent.click(screen.getByRole("button", { name: "Answer" }));
  await vi.waitFor(() =>
    expect(command).toHaveBeenCalledWith({
      environmentId,
      input: {
        threadId: threadRef.threadId,
        questionId: "q-unread",
        selectedOptions: [],
        dontKnow: false,
        text: "Before the database.",
      },
    }),
  );
  await expect.element(screen.getByRole("alert")).not.toBeInTheDocument();

  // The canvas's code failing to load counts as a sketch that could not be read.
  command.mockClear();
  state.readSketch = async () => ({ contents: drawnScene });
  state.loadScene = () => Promise.reject(new Error("chunk failed"));
  await using unloaded = await render(card({ ...question, id: "q-unloaded" }));
  await userEvent.type(unloaded.getByRole("textbox"), "Before the database.");
  await userEvent.click(unloaded.getByRole("button", { name: "Answer" }));
  await vi.waitFor(() =>
    expect(command).toHaveBeenCalledWith(
      expect.objectContaining({
        input: expect.objectContaining({ questionId: "q-unloaded", text: "Before the database." }),
      }),
    ),
  );
  expect(command).toHaveBeenCalledWith(
    expect.objectContaining({ input: expect.not.objectContaining({ sketch: picture }) }),
  );
  state.readSketch = async () => ({ error: "Could not read it." });

  // With its canvas open a sketch may be there, and it does not go missing without a word.
  command.mockClear();
  using _panel = ownSketchPanel();
  await using open = await render(card({ ...question, id: "q-unread-open" }));
  await userEvent.click(open.getByRole("button", { name: "Sketch" }));
  await userEvent.type(open.getByRole("textbox"), "Before the database.");
  await userEvent.click(open.getByRole("button", { name: "Answer" }));
  await expect.element(open.getByRole("alert")).toHaveTextContent("Could not read it.");
  expect(command).not.toHaveBeenCalled();
});

it("leaves the sketch editable and the card answerable when the answer does not go", async () => {
  const { command } = setup();
  command.mockResolvedValueOnce({ _tag: "Failure", cause: null } as never);
  await using screen = await render(card({ ...question, id: "q-refused" }));
  const sketch = sketchOf("q-refused");
  noteSketchDrawn(sketch, true);
  await userEvent.click(screen.getByRole("button", { name: "Answer" }));
  await expect.element(screen.getByRole("alert")).toBeVisible();
  expect(sketchSubmitting(sketch)).toBe(false);
  await expect.element(screen.getByRole("button", { name: "Answer" })).toBeEnabled();

  // A sketch too large to save is never handed in, nor the older one its file holds.
  const marked: Array<boolean> = [];
  using _canvas = {
    [Symbol.dispose]: holdSketchWriter(sketch, () => {
      marked.push(sketchSubmitting(sketch));
      return false;
    }),
  };
  command.mockClear();
  await userEvent.click(screen.getByRole("button", { name: "Answer" }));
  await expect
    .element(screen.getByRole("alert"))
    .toHaveTextContent(
      "Your sketch is too large to hand in. Undo or erase some of it, then answer again.",
    );
  expect(marked.every((submitting) => !submitting)).toBe(true);
  expect(command).not.toHaveBeenCalled();
});

it("keeps the sketch closed without write access, answering in words", async () => {
  const { command } = setup();
  state.denied = true;
  const read = vi.fn(async () => ({ contents: drawnScene }));
  state.readSketch = read;
  await using screen = await render(card({ ...question, id: "q-denied" }));
  await expect.element(screen.getByRole("button", { name: "Sketch" })).toBeDisabled();
  await userEvent.type(screen.getByRole("textbox"), "Before the database.");
  await userEvent.click(screen.getByRole("button", { name: "Answer" }));
  await vi.waitFor(() =>
    expect(command).toHaveBeenCalledWith(
      expect.objectContaining({ input: expect.not.objectContaining({ sketch: picture }) }),
    ),
  );
  expect(read).not.toHaveBeenCalled();
});

it("restores an unsent answer on reopen until the tutor replaces the question", async () => {
  setup();
  const view = { ...question, id: "q-replaced" };
  await using screen = await render(card(view));
  const answer = screen.getByRole("textbox", { name: "Your answer" });
  await userEvent.type(answer, "Between the two");

  using registries = new DisposableStack();
  const reopen = () => {
    const registry = registries.adopt(AtomRegistry.make(), (value) => value.dispose());
    return screen.rerender(<RegistryContext value={registry}>{card(view)}</RegistryContext>);
  };
  await reopen();
  await expect.element(answer).toHaveValue("Between the two");
  await screen.rerender(card({ ...view, status: "skipped" }));
  await reopen();
  await expect.element(answer).toHaveValue("");
});

it("shows an answered sketch as a picture, beside the words", async () => {
  setup();
  await using screen = await render(
    card({
      ...question,
      id: "q-answered",
      status: "answered",
      answer: {
        selectedOptions: [],
        text: "Before the database.",
        sketch: { ...picture, id: "thread-1-sketch" },
        dontKnow: false,
        correct: null,
        answeredAt: "2026-12-01T00:01:00.000Z",
      },
    }),
  );
  await expect.element(screen.getByRole("img", { name: "Your sketch" })).toBeVisible();
  await expect.element(screen.getByText("Before the database.")).toBeVisible();
  await expect.element(screen.getByRole("button", { name: "Sketch" })).not.toBeInTheDocument();
});

it("takes the keys as it arrives, leaves them to a question being typed, and answers with Enter", async () => {
  const { command } = setup();
  const choice: LearningQuestionView = {
    ...question,
    id: "q-keys",
    purpose: "predict",
    format: "choice",
    prompt: "Which line logs first?",
    options: ["The first", "The second", "The third"],
  };
  const composer = document.createElement("div");
  composer.dataset.testid = "composer-editor";
  composer.contentEditable = "true";
  composer.style.minHeight = "2rem";
  document.body.append(composer);
  using _composer = { [Symbol.dispose]: () => composer.remove() };
  // The keys hint is for screens wide enough to have a keyboard.
  const { innerWidth, innerHeight } = window;
  await page.viewport(1024, 768);
  await using _viewport = { [Symbol.asyncDispose]: () => page.viewport(innerWidth, innerHeight) };
  await using screen = await render(card(choice));
  const options = screen.getByRole("radio");
  const keysHint = screen.getByText("A–C to choose · Enter to answer");
  // Nothing is being typed as the card arrives, so it has the keyboard and says so.
  await expect.element(options.nth(0)).toHaveFocus();
  await expect.element(keysHint).toBeVisible();
  await userEvent.keyboard("3");
  await expect.element(options.nth(2)).toHaveAttribute("aria-checked", "true");
  await expect.element(options.nth(2)).toHaveFocus();
  // A side question started in the composer keeps every key: it may start with a letter or a number.
  await userEvent.click(composer);
  await userEvent.keyboard("2x");
  expect(composer.textContent).toBe("2x");
  await expect.element(options.nth(1)).toHaveAttribute("aria-checked", "false");
  await expect.element(keysHint).not.toBeVisible();
  // The next card arrives mid-question: focus and keys stay with the question.
  await screen.rerender(card({ ...choice, id: "q-keys-next" }));
  await userEvent.keyboard("a");
  expect(composer.textContent).toBe("2xa");
  await expect.element(options.nth(0)).toHaveAttribute("aria-checked", "false");
  composer.textContent = "";
  await userEvent.click(options.nth(0));
  await userEvent.keyboard("c");
  await expect.element(options.nth(2)).toHaveAttribute("aria-checked", "true");
  await expect.element(options.nth(2)).toHaveFocus();
  await userEvent.keyboard("2");
  await expect.element(options.nth(1)).toHaveAttribute("aria-checked", "true");
  // Enter on an unpicked option picks it rather than answering with the other pick.
  options.nth(0).element().focus();
  await userEvent.keyboard("{Enter}");
  await expect.element(options.nth(0)).toHaveAttribute("aria-checked", "true");
  expect(command).not.toHaveBeenCalled();
  await userEvent.keyboard("2");
  await userEvent.keyboard("{Enter}");
  await vi.waitFor(() =>
    expect(command).toHaveBeenCalledWith(
      expect.objectContaining({
        input: expect.objectContaining({ questionId: "q-keys-next", selectedOptions: [1] }),
      }),
    ),
  );
  await expect.element(screen.getByRole("region", { name: "What would happen?" })).toHaveFocus();
});
