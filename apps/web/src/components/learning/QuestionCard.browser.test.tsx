import "~/index.css";

import { EnvironmentId, ThreadId, type LearningQuestionView } from "@aprende/contracts";
import { expect, it, vi } from "vite-plus/test";
import { userEvent } from "vite-plus/test/browser";

import { render } from "../../../test/render";

const state = vi.hoisted(() => ({
  command: undefined as undefined | ((call: { readonly input: unknown }) => Promise<unknown>),
  /** Every permission the card reads is refused. */
  denied: false,
  readSketch: undefined as undefined | ((file: unknown, unsaved: boolean) => Promise<unknown>),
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
  loadPracticeCanvasScene: async () =>
    ({ sketchPng: async () => new Blob(["png"], { type: "image/png" }) }) as never,
}));

import { useRightPanelStore } from "~/rightPanelStore";
import {
  holdSketchWriter,
  noteSketchDrawn,
  setSketchSubmitting,
  sketchSubmitting,
} from "./practiceCanvasSketch";
import { QuestionCard } from "./QuestionCard";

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
  return { command };
}

const environmentId = EnvironmentId.make("environment");
const threadRef = { environmentId, threadId: ThreadId.make("thread-1") };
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

it("offers a sketch beside a recall answer the tutor grades, and opens it only when asked", async () => {
  setup();
  await using screen = await render(card({ ...question, id: "q-offer" }));
  await expect.element(screen.getByRole("textbox", { name: "Your answer" })).toBeVisible();
  await expect.element(screen.getByRole("button", { name: "Answer" })).toBeDisabled();
  expect(useRightPanelStore.getState().byThreadKey).toEqual({});

  await userEvent.click(screen.getByRole("button", { name: "Sketch" }));
  expect(Object.values(useRightPanelStore.getState().byThreadKey)[0]?.surfaces).toEqual([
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
    { ...question, id: "q-choice", format: "choice", options: ["Before", "After"] },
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
  await userEvent.click(words.getByRole("button", { name: "Answer" }));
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
      "Your drawing is too large to hand in. Undo or erase some of it, then submit again.",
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
