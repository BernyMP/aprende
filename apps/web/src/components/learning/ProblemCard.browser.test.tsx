import "~/index.css";

import { EnvironmentId, ThreadId, type LearningProblemView } from "@aprende/contracts";
import { expect, it, vi } from "vite-plus/test";
import { userEvent } from "vite-plus/test/browser";

import { fakeTimers, render } from "../../../test/render";
import { shouldTypeToFocusComposer } from "../chat/composerFocusRedirect";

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
  useAssetUrlRefresh: () => async () => "about:blank",
}));
vi.mock(import("~/assets/longLivedAssetUrls"), () => ({
  useLongLivedAssetUrl: () => ({
    _tag: "Success",
    url: "about:blank",
    expiresAt: Date.now() + 60 * 60_000,
  }),
}));
// The card loads the drawing's code only to picture it on submit. Whether a sketch is being
// handed in stays real: the canvas reads it.
vi.mock(import("./practiceCanvasSketch"), async (original) => ({
  ...(await original()),
  flushSketch: async () => true,
  readSketch: ((file: unknown, unsaved: boolean) => state.readSketch!(file, unsaved)) as never,
  uploadDrawing: async () => null,
  loadPracticeCanvasScene: async () => ({}) as never,
}));

import { holdSketchWriter, setSketchSubmitting, sketchSubmitting } from "./practiceCanvasSketch";
import { ProblemCard } from "./ProblemCard";
import { offerFirstFocus, withdrawFirstFocus } from "./waitingCardFocus";

function setup() {
  const command = vi.fn(async (_call: { readonly input: unknown }) => ({ _tag: "Success" }));
  state.command = command;
  state.denied = false;
  state.readSketch = async () => null;
  return { command };
}

const problem: LearningProblemView = {
  id: "prob-sort",
  threadId: ThreadId.make("thread-1"),
  mode: "recall",
  statement: "Sort each item into management of or in the cloud.",
  parts: [],
  targets: [{ name: "Management of vs in the cloud", propositionId: "p-mgmt" }],
  retestOf: null,
  planNodeId: null,
  status: "open",
  hints: [],
  hintCount: 1,
  hintsUsed: 0,
  createdAt: "2026-12-01T00:00:00.000Z",
  attempt: null,
  conclusion: null,
  modelSolution: null,
  workspace: null,
  match: {
    options: ["In the cloud", "Of the cloud"],
    items: [
      { prompt: "Azure PowerShell", answer: null, correct: null },
      { prompt: "An alert at 80% storage", answer: null, correct: null },
    ],
  },
  canvas: null,
};

// The card shows the answer grid when it is wide enough, and one item at a time when not.
// Each test has its own problem id: unsent picks outlive a render in the drafts store.
const renderCard = (id: string, width: number) => {
  const container = document.createElement("div");
  container.style.width = `${width}px`;
  return render(
    <ProblemCard
      problem={{ ...problem, id }}
      threadRef={{ environmentId: EnvironmentId.make("environment"), threadId: problem.threadId }}
      markdownCwd={undefined}
      onNextProblem={undefined}
    />,
    { container },
  );
};

it("keeps the work, submit button and confirmation in reach when a hint grows a phone-sized card", async () => {
  setup();
  const container = document.createElement("div");
  container.style.cssText = "width: 344px; overflow-y: auto;";
  const card = (shown: boolean) => (
    <ProblemCard
      problem={{
        ...problem,
        id: "hint-viewport",
        mode: "compose",
        match: null,
        hintCount: 2,
        statement:
          "You have room for 36 liters. Can a quarter of that hold a meal and snacks if the meal needs seven liters and the snacks need two? Explain your decision.",
        hintsUsed: shown ? 1 : 0,
        hints: shown ? ["How many liters would use exactly a quarter of the bag?"] : [],
      }}
      threadRef={{ environmentId: EnvironmentId.make("environment"), threadId: problem.threadId }}
      markdownCwd={undefined}
      onNextProblem={undefined}
    />
  );
  await using screen = await render(card(false), { container });
  const hint = screen.getByRole("button", { name: "Get a hint" });
  const field = screen.getByRole("textbox", { name: "Your work" });
  const submit = screen.getByRole("button", { name: "Submit" });
  const bottom = () => container.getBoundingClientRect().bottom;
  container.style.height =
    Math.ceil(
      hint.element().getBoundingClientRect().bottom - container.getBoundingClientRect().top + 6,
    ) + "px";
  await userEvent.fill(field, "A quarter of 36 is 9 liters.");
  await userEvent.click(hint);
  await screen.rerender(card(true));
  await expect.element(screen.getByText("Hint 1")).toBeVisible();
  await expect.element(field).toHaveValue("A quarter of 36 is 9 liters.");
  expect(submit.element().getBoundingClientRect().bottom).toBeLessThanOrEqual(bottom());
  expect(field.element().getBoundingClientRect().top).toBeGreaterThanOrEqual(
    container.getBoundingClientRect().top,
  );
  await userEvent.click(screen.getByRole("button", { name: "Show me how" }));
  const keep = screen.getByRole("button", { name: "Keep working" });
  await expect.element(keep).toBeVisible();
  expect(keep.element().getBoundingClientRect().bottom).toBeLessThanOrEqual(bottom());
});

/**
 * Whether the chat would type a key pressed now into its composer. Its listener runs on the
 * window in the capture phase, before any handler in the card, so focus must be on a control.
 */
function keyReachesChat() {
  let reaches = false;
  const listen = (event: KeyboardEvent) => {
    reaches = shouldTypeToFocusComposer(event);
  };
  window.addEventListener("keydown", listen, true);
  (document.activeElement ?? document.body).dispatchEvent(
    new KeyboardEvent("keydown", { key: "x", repeat: true, bubbles: true, cancelable: true }),
  );
  window.removeEventListener("keydown", listen, true);
  return reaches;
}

const submitted = (problemId: string, picks: ReadonlyArray<number | null>) =>
  expect.objectContaining({
    input: { threadId: problem.threadId, problemId, gaveUp: false, picks },
  });

it("submits the grid only once every item has a pick or I don't know", async () => {
  const { command } = setup();
  await using screen = await renderCard("grid-submit", 720);
  const submit = screen.getByRole("button", { name: "Submit" });
  const first = screen.getByRole("radiogroup", { name: "Azure PowerShell" });
  const second = screen.getByRole("radiogroup", { name: "An alert at 80% storage" });

  await first.getByRole("radio", { name: "In the cloud" }).click();
  await expect.element(submit).toBeDisabled();
  await expect.element(screen.getByText("Answer 1 more to submit")).toBeVisible();
  // Two picks in one tick both land.
  for (const pick of [
    first.getByRole("radio", { name: "Of the cloud" }),
    second.getByRole("radio", { name: "I don't know" }),
  ])
    (pick.element() as HTMLElement).click();
  await expect
    .element(first.getByRole("radio", { name: "Of the cloud" }))
    .toHaveAttribute("aria-checked", "true");
  await expect.element(submit).toBeEnabled();
  await first.getByRole("radio", { name: "In the cloud" }).click();
  await userEvent.click(submit);

  expect(command).toHaveBeenCalledWith(submitted("grid-submit", [0, null]));
});

it("picks in the grid from the keyboard", async () => {
  const { command } = setup();
  await using screen = await renderCard("grid-keys", 720);
  const first = screen.getByRole("radiogroup", { name: "Azure PowerShell" });
  const second = screen.getByRole("radiogroup", { name: "An alert at 80% storage" });

  await userEvent.click(first.getByRole("radio", { name: "In the cloud" }));
  // Arrows move across the lanes without picking, with a visible focus ring; Space picks.
  await userEvent.keyboard("{ArrowRight}");
  const of = first.getByRole("radio", { name: "Of the cloud" });
  await expect.element(of).toHaveFocus();
  expect(getComputedStyle(of.element()).boxShadow).not.toBe("none");
  await expect
    .element(first.getByRole("radio", { name: "In the cloud" }))
    .toHaveAttribute("aria-checked", "true");
  await userEvent.keyboard(" ");
  await expect.element(of).toHaveAttribute("aria-checked", "true");
  // Tab goes to the next row, where a number key picks a lane and focus follows the pick.
  await userEvent.keyboard("{Tab}");
  await expect.element(second.getByRole("radio", { name: "In the cloud" })).toHaveFocus();
  await userEvent.keyboard("2");
  await expect
    .element(second.getByRole("radio", { name: "Of the cloud" }))
    .toHaveAttribute("aria-checked", "true");
  await expect.element(second.getByRole("radio", { name: "Of the cloud" })).toHaveFocus();
  await userEvent.click(screen.getByRole("button", { name: "Submit" }));

  expect(command).toHaveBeenCalledWith(submitted("grid-keys", [1, 1]));
});

it("asks one item at a time on a narrow card, then reviews the picks", async () => {
  const { command } = setup();
  await using screen = await renderCard("steps", 360);
  const submit = screen.getByRole("button", { name: "Submit" });
  const first = screen.getByRole("radiogroup", { name: "Azure PowerShell" });
  const second = screen.getByRole("radiogroup", { name: "An alert at 80% storage" });
  await expect.element(first).toBeVisible();
  await expect.element(submit).toBeDisabled();

  // A held key repeats: the repeats neither pick nor press, or one press would answer every item.
  const held = (key: string) =>
    first
      .getByRole("radio", { name: "In the cloud" })
      .element()
      .dispatchEvent(
        new KeyboardEvent("keydown", { key, repeat: true, bubbles: true, cancelable: true }),
      );
  (first.getByRole("radio", { name: "In the cloud" }).element() as HTMLElement).focus();
  expect(held("2")).toBe(false);
  expect(held("Enter")).toBe(false);
  await expect
    .element(first.getByRole("radio", { name: "Of the cloud" }))
    .toHaveAttribute("aria-checked", "false");

  // A pick moves on with focus on the next item's choices, where a number key picks: on a
  // plain element, the chat's type-to-focus would take the digit.
  await first.getByRole("radio", { name: "Of the cloud" }).click();
  await expect.element(second.getByRole("radio", { name: "In the cloud" })).toHaveFocus();
  expect(keyReachesChat()).toBe(false);
  await userEvent.keyboard("2");
  // The last pick opens the review with focus on that item's Change, in the group the review's
  // heading names: on the heading itself, the held key's repeats would reach the chat.
  const review = screen.getByRole("group", { name: "Check your picks" });
  await expect.element(review.getByRole("button", { name: "Change item 2" })).toHaveFocus();
  expect(keyReachesChat()).toBe(false);

  // Changing a pick from the review goes back to the review; arrows reach I don't know.
  await screen.getByRole("button", { name: "Change item 2" }).click();
  await expect.element(second.getByRole("radio", { name: "Of the cloud" })).toHaveFocus();
  await userEvent.keyboard("{ArrowDown}");
  await expect.element(second.getByRole("radio", { name: "I don't know" })).toHaveFocus();
  await userEvent.keyboard(" ");
  await expect.element(review.getByRole("button", { name: "Change item 2" })).toHaveFocus();
  await expect.element(screen.getByRole("button", { name: "Item 2, I don't know" })).toBeVisible();

  // Two picks in one tick both land: the first moves on to the second item at once.
  await screen.getByRole("button", { name: "Item 1, Of the cloud" }).click();
  (first.getByRole("radio", { name: "In the cloud" }).element() as HTMLElement).click();
  await expect.element(review.getByRole("button", { name: "Change item 1" })).toHaveFocus();
  await userEvent.click(submit);

  expect(command).toHaveBeenCalledWith(submitted("steps", [0, null]));
});

it("keeps focus on the same item when the card crosses the grid's width", async () => {
  setup();
  await using screen = await renderCard("resize", 720);
  const first = screen.getByRole("radiogroup", { name: "Azure PowerShell" });
  const second = screen.getByRole("radiogroup", { name: "An alert at 80% storage" });
  await first.getByRole("radio", { name: "Of the cloud" }).click();
  await userEvent.keyboard("{Tab}");

  // One at a time opens on the first open item, not on the first item.
  screen.container.style.width = "360px";
  await expect.element(screen.getByText("Item 2 of 2")).toBeVisible();
  await expect.element(second.getByRole("radio", { name: "In the cloud" })).toHaveFocus();

  screen.container.style.width = "720px";
  await expect.element(second.getByRole("radio", { name: "In the cloud" })).toHaveFocus();
  await expect.element(screen.getByText("Answer 1 more to submit")).toBeVisible();
});

it.each([
  ["keeps focus in the card", false],
  ["leaves focus the learner moved elsewhere", true],
])("%s when a submit from the keyboard grades the match", async (_name, moveAway) => {
  setup();
  const id = `submit-focus-${moveAway}`;
  const container = document.createElement("div");
  container.style.width = "720px";
  const card = (view: LearningProblemView) => (
    <ProblemCard
      problem={view}
      threadRef={{ environmentId: EnvironmentId.make("environment"), threadId: problem.threadId }}
      markdownCwd={undefined}
      onNextProblem={undefined}
    />
  );
  await using screen = await render(card({ ...problem, id }), { container });
  await screen.getByRole("radio", { name: "In the cloud" }).first().click();
  await screen.getByRole("radio", { name: "I don't know" }).last().click();
  (screen.getByRole("button", { name: "Submit" }).element() as HTMLElement).focus();
  await userEvent.keyboard("{Enter}");
  const outside = document.body.appendChild(document.createElement("input"));
  using _outside = { [Symbol.dispose]: () => outside.remove() };
  if (moveAway) outside.focus();

  // The app grades a match at once; the open card, and the focused Submit with it, goes away.
  await screen.rerender(
    card({
      ...problem,
      id,
      status: "concluded",
      attempt: { gaveUp: false, picks: [0, null] } as never,
      conclusion: { outcome: "partial", verdict: "1 of 2 right.", retest: false } as never,
      match: {
        options: problem.match!.options,
        items: [
          { ...problem.match!.items[0]!, answer: 0, correct: true },
          { ...problem.match!.items[1]!, answer: 1, correct: false },
        ],
      },
    }),
  );
  await expect.element(screen.getByText("1 of 2 right.")).toBeVisible();
  if (moveAway) expect(document.activeElement).toBe(outside);
  else
    await expect
      .element(screen.getByRole("group", { name: "Partly there 1 of 2 right." }))
      .toHaveFocus();
});

const canvasProblem: LearningProblemView = {
  ...problem,
  statement: "Draw the request's path from the browser to the database.",
  match: null,
  canvas: {
    background: "grid",
    elements: [{ id: "browser", kind: "box", label: "Browser", x: 2, y: 2, fixed: true }],
    sketch: ".aprende/canvas/prob-draw.excalidraw",
  },
};

const canvasCard = (view: LearningProblemView) => (
  <ProblemCard
    problem={view}
    threadRef={{ environmentId: EnvironmentId.make("environment"), threadId: problem.threadId }}
    markdownCwd="/notebook"
    onNextProblem={undefined}
  />
);

it("keeps Submit above the composer when a written answer grows to another paragraph", async () => {
  const { command } = setup();
  const panel = document.createElement("div");
  panel.dataset.lessonStudioPanel = "active";
  panel.style.cssText = "width: 530px; overflow-y: auto; scroll-padding-bottom: 16px;";
  await using screen = await render(
    canvasCard({ ...problem, id: "long-answer", mode: "compose", match: null }),
    { container: panel },
  );
  const field = screen.getByRole("textbox", { name: "Your work" });
  const submit = screen.getByRole("button", { name: "Submit" });
  const box = () => panel.getBoundingClientRect();
  panel.style.height =
    Math.ceil(submit.element().getBoundingClientRect().bottom - box().top + 2) + "px";
  const message =
    "Maya, please approve the headline by 2 pm Thursday.\nOr send the exact replacement.\n\nThe original lets her read it\nwithout sending a decision.";
  await userEvent.fill(field, message);
  await expect
    .poll(() => submit.element().getBoundingClientRect().bottom)
    .toBeLessThanOrEqual(box().bottom);
  expect(field.element().getBoundingClientRect().top).toBeGreaterThanOrEqual(box().top);
  expect(field.element()).toHaveFocus();
  await userEvent.click(submit);
  expect(command).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({ input: expect.objectContaining({ text: message }) }),
  );
});

it("leaves room for the active paragraph if the lesson is too short to show Submit as well", async () => {
  setup();
  const panel = document.createElement("div");
  panel.dataset.lessonStudioPanel = "active";
  panel.style.cssText = "width: 340px; height: 150px; overflow-y: auto;";
  await using screen = await render(
    canvasCard({ ...problem, id: "short-viewport", mode: "compose", match: null }),
    { container: panel },
  );
  const field = screen.getByRole("textbox", { name: "Your work" });
  using _timers = fakeTimers();
  field.element().scrollIntoView({ block: "start" });
  await userEvent.fill(field, "First line\nOne\nTwo\nThree\nFour\nLast line");
  vi.advanceTimersToNextFrame();
  expect(field.element().getBoundingClientRect().top).toBeGreaterThanOrEqual(
    panel.getBoundingClientRect().top - 1,
  );
  expect(field.element()).toHaveFocus();
});

it("keeps the draft until the learner confirms they want a worked solution", async () => {
  const { command } = setup();
  await using screen = await render(
    canvasCard({ ...problem, id: "draft-example", mode: "compose", match: null }),
  );
  const work = screen.getByRole("textbox", { name: "Your work" });
  await userEvent.fill(work, "I can start by finding a quarter.");
  await userEvent.click(screen.getByRole("button", { name: "Show me how" }));
  expect(command).not.toHaveBeenCalled();
  await userEvent.click(screen.getByRole("button", { name: "Keep working" }));
  await expect.element(work).toHaveValue("I can start by finding a quarter.");
  await userEvent.click(screen.getByRole("button", { name: "Show me how" }));
  await userEvent.click(screen.getByRole("button", { name: "See solution" }));
  expect(command).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({
      input: expect.objectContaining({ gaveUp: true, text: "I can start by finding a quarter." }),
    }),
  );
});

it("answers a canvas problem from the canvas, with first focus on Open canvas", async () => {
  setup();
  offerFirstFocus(problem.threadId);
  using _offer = { [Symbol.dispose]: withdrawFirstFocus };
  await using screen = await render(canvasCard({ ...canvasProblem, id: "draw-open" }));

  await expect.element(screen.getByRole("button", { name: "Open canvas" })).toHaveFocus();
  await expect.element(screen.getByRole("button", { name: "Submit" })).toBeEnabled();
  await expect.element(screen.getByRole("button", { name: "Show me how" })).toBeVisible();
  expect(screen.container.querySelector("textarea")).toBeNull();

  // Submit reads the sketch as saved, not edits still waiting to be written, with the canvas
  // view only until the result is known.
  let answer = (_sketch: null) => {};
  const read = new Promise<null>((resolve) => (answer = resolve));
  const readSketch = vi.fn((_file: unknown, _unsaved: boolean) => read);
  state.readSketch = readSketch;
  const sketch = {
    environmentId: EnvironmentId.make("environment"),
    cwd: "/notebook",
    relativePath: canvasProblem.canvas!.sketch,
  };
  await userEvent.click(screen.getByRole("button", { name: "Submit" }));
  await vi.waitFor(() => expect(readSketch).toHaveBeenCalledWith(sketch, false));
  expect(sketchSubmitting(sketch)).toBe(true);
  // With nothing drawn yet, Submit says so in the card, hands nothing in and lets the canvas edit.
  answer(null);
  await expect
    .element(screen.getByRole("alert"))
    .toHaveTextContent("Open the canvas and draw your answer first.");
  expect(sketchSubmitting(sketch)).toBe(false);
  expect(state.command).not.toHaveBeenCalled();
});

it("refuses to hand in a drawing too large to save, and gives up with the one last saved", async () => {
  const { command } = setup();
  await using screen = await render(canvasCard({ ...canvasProblem, id: "draw-large" }));
  const sketch = {
    environmentId: EnvironmentId.make("environment"),
    cwd: "/notebook",
    relativePath: canvasProblem.canvas!.sketch,
  };
  // The open canvas shows a drawing over the size it can save.
  const marked: Array<boolean> = [];
  using _canvas = {
    [Symbol.dispose]: holdSketchWriter(sketch, () => {
      marked.push(sketchSubmitting(sketch));
      return false;
    }),
  };

  await userEvent.click(screen.getByRole("button", { name: "Submit" }));
  await expect
    .element(screen.getByRole("alert"))
    .toHaveTextContent(
      "Your drawing is too large to hand in. Undo or erase some of it, then submit again.",
    );
  // Never view only, and nothing handed in.
  expect(marked).toEqual([false]);
  expect(sketchSubmitting(sketch)).toBe(false);
  expect(command).not.toHaveBeenCalled();

  // Giving up hands in what the file holds. Once it is in, the canvas stays view only: the
  // problem's new state can arrive after the reply.
  await userEvent.click(screen.getByRole("button", { name: "Show me how" }));
  await vi.waitFor(() =>
    expect(command).toHaveBeenCalledWith({
      environmentId: "environment",
      input: { threadId: problem.threadId, problemId: "draw-large", gaveUp: true },
    }),
  );
  using _settled = { [Symbol.dispose]: () => setSketchSubmitting(sketch, false) };
  await expect.element(screen.getByRole("button", { name: "Show me how" })).toBeEnabled();
  expect(sketchSubmitting(sketch)).toBe(true);
});

it("keeps the canvas closed without write access, and gives up without a folder", async () => {
  setup();
  state.denied = true;
  await using screen = await render(
    <ProblemCard
      problem={{ ...canvasProblem, id: "draw-denied" }}
      threadRef={{ environmentId: EnvironmentId.make("environment"), threadId: problem.threadId }}
      markdownCwd={undefined}
      onNextProblem={undefined}
    />,
  );
  await expect.element(screen.getByRole("button", { name: "Open canvas" })).toBeDisabled();
  await userEvent.click(screen.getByRole("button", { name: "Show me how" }));
  await vi.waitFor(() =>
    expect(state.command).toHaveBeenCalledWith(
      expect.objectContaining({ input: expect.objectContaining({ gaveUp: true }) }),
    ),
  );
});

it("shows a handed-in drawing as a picture, not a canvas", async () => {
  setup();
  await using screen = await render(
    canvasCard({
      ...canvasProblem,
      id: "draw-done",
      status: "concluded",
      attempt: {
        gaveUp: false,
        submittedAt: "2026-12-01T00:01:00.000Z",
        drawing: {
          type: "image",
          id: "drawing-1",
          name: "drawing.png",
          mimeType: "image/png",
          sizeBytes: 8,
        },
      },
      conclusion: { outcome: "solved", verdict: "The path is right.", retest: false } as never,
    }),
  );

  await expect.element(screen.getByRole("img", { name: "Your drawing" })).toBeVisible();
  expect(screen.container.querySelector("canvas")).toBeNull();
  await expect.element(screen.getByRole("button", { name: "Open canvas" })).not.toBeInTheDocument();
});

const fadedProblem: LearningProblemView = {
  ...problem,
  statement: "Complete the derivation of the derivative of $x^2$.",
  match: null,
  faded: {
    steps: [
      {
        kind: "given",
        label: "Setup",
        content: "Start from the difference quotient $\\frac{(x+h)^2 - x^2}{h}$.",
        reason: "Definition of the derivative.",
      },
      {
        kind: "blank",
        label: "Expand",
        prompt: "Expand $(x+h)^2 - x^2$ in the numerator.",
        expected: null,
      },
      {
        kind: "blank",
        label: "Take the limit",
        prompt: "Simplify and take $h \\to 0$.",
        expected: null,
      },
    ],
  },
};

it("fills a faded step with tokens and requires every blank before grading", async () => {
  const { command } = setup();
  const id = "tap-blanks";
  const steps = [
    { kind: "given", content: "A quarter is one of four shares." },
    { kind: "blank", prompt: "A quarter of 12?", options: ["4", "3"], expected: null },
    { kind: "blank", prompt: "A quarter of 20?", options: ["5", "2"], expected: null },
  ] as const;
  await using screen = await render(canvasCard({ ...fadedProblem, id, faded: { steps } }));
  await expect.element(screen.getByRole("textbox")).not.toBeInTheDocument();
  const submit = screen.getByRole("button", { name: "Submit" });
  const first = screen.getByRole("radio", { name: /4/ });
  first.element().focus();
  await userEvent.keyboard("b");
  await expect.element(submit).toBeDisabled();
  const five = screen.getByRole("radio", { name: /5/ });
  await expect.element(five).toHaveFocus();
  await userEvent.keyboard("1");
  await expect.element(five).toHaveAttribute("aria-checked", "true");
  await expect.element(submit).toHaveFocus();
  expect(command).not.toHaveBeenCalled();
  await userEvent.keyboard("{Enter}");
  expect(command).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({
      input: {
        problemId: id,
        threadId: problem.threadId,
        gaveUp: false,
        fadedAnswers: ["3", "5"],
      },
    }),
  );
});

it("works through a faded worked example and reveals expected steps when concluded", async () => {
  const { command } = setup();
  const id = "faded-deriv";
  await using screen = await render(canvasCard({ ...fadedProblem, id }));

  await expect.element(screen.getByText("Definition of the derivative.")).toBeVisible();
  const submit = screen.getByRole("button", { name: "Submit" });
  await expect.element(submit).toBeDisabled();

  const inputs = screen.getByPlaceholder("Fill in this step");
  await userEvent.type(inputs.first(), "2xh + h^2");
  await expect.element(submit).toBeEnabled();
  await userEvent.click(submit);

  expect(command).toHaveBeenCalledWith(
    expect.objectContaining({
      input: {
        threadId: problem.threadId,
        problemId: id,
        gaveUp: false,
        fadedAnswers: ["2xh + h^2", ""],
      },
    }),
  );

  await screen.rerender(
    canvasCard({
      ...fadedProblem,
      id,
      status: "concluded",
      attempt: {
        gaveUp: false,
        submittedAt: "2026-12-01T00:01:00.000Z",
        fadedAnswers: ["2xh + h^2", ""],
      },
      conclusion: {
        outcome: "partial",
        verdict: "First step is right.",
        retest: false,
        concludedAt: "2026-12-01T00:02:00.000Z",
      },
      faded: {
        steps: [
          fadedProblem.faded!.steps[0]!,
          {
            kind: "blank",
            label: "Expand",
            prompt: "Expand $(x+h)^2 - x^2$ in the numerator.",
            expected: "$2xh + h^2$",
          },
          {
            kind: "blank",
            label: "Take the limit",
            prompt: "Simplify and take $h \\to 0$.",
            expected: "$2x$",
          },
        ],
      },
    }),
  );

  await expect.element(screen.getByText("2xh + h^2")).toBeVisible();
  await expect.element(screen.getByText("Left blank")).toBeVisible();
  await expect.element(screen.getByText("Expected step").first()).toBeVisible();
});

const critiqueProblem: LearningProblemView = {
  ...problem,
  mode: "discriminate",
  statement: "Find the flaw in this proof that 1 = 2.",
  match: null,
  critique: {
    allowMultiple: false,
    flawedSteps: null,
    pickedCorrect: null,
    steps: [
      { label: "Assume", content: "Let a = b." },
      { label: "Multiply", content: "Multiply both sides by a to get a^2 = ab." },
      { label: "Cancel", content: "Divide both sides by (a - b) to get a + b = b." },
    ],
  },
};

it("picks a critique step by number without submitting on a modified key", async () => {
  const { command } = setup();
  const id = "critique-keys";
  await using screen = await render(canvasCard({ ...critiqueProblem, id }));
  screen.getByRole("radio").first().element().focus();
  await userEvent.keyboard("{Control>}2{/Control}");
  expect(command).not.toHaveBeenCalled();
  await userEvent.keyboard("3");
  expect(command).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({
      input: { threadId: problem.threadId, problemId: id, gaveUp: false, critiqueSteps: [2] },
    }),
  );
});

it("submits a single flawed step on tap without an explanation", async () => {
  const { command } = setup();
  const id = "critique-proof";
  await using screen = await render(canvasCard({ ...critiqueProblem, id }));
  await expect.element(screen.getByRole("textbox")).not.toBeInTheDocument();
  await expect.element(screen.getByRole("button", { name: "Submit" })).not.toBeInTheDocument();
  await userEvent.click(screen.getByRole("radio", { name: /Divide both sides by/ }));
  expect(command).toHaveBeenCalledWith(
    expect.objectContaining({
      input: {
        threadId: problem.threadId,
        problemId: id,
        gaveUp: false,
        critiqueSteps: [2],
      },
    }),
  );

  await screen.rerender(
    canvasCard({
      ...critiqueProblem,
      id,
      status: "submitted",
      attempt: {
        gaveUp: false,
        submittedAt: "2026-12-01T00:01:00.000Z",
        critiqueSteps: [2],
        critiqueCorrect: true,
        text: "Since a = b, a - b is zero so division is invalid.",
      },
      critique: {
        ...critiqueProblem.critique!,
        flawedSteps: [2],
        pickedCorrect: true,
      },
    }),
  );

  await expect.element(screen.getByText("You spotted the flawed step.")).toBeVisible();
  await expect.element(screen.getByText("Spotted flaw")).toBeVisible();
  await expect
    .element(screen.getByText("Since a = b, a - b is zero so division is invalid."))
    .toBeVisible();

  await screen.rerender(
    canvasCard({
      ...critiqueProblem,
      id,
      status: "concluded",
      attempt: {
        gaveUp: false,
        submittedAt: "2026-12-01T00:01:00.000Z",
        critiqueSteps: [0],
        critiqueCorrect: false,
        text: "Step 1 looks suspicious.",
      },
      conclusion: {
        outcome: "missed",
        verdict: "The division by zero happens in step 3.",
        retest: true,
        concludedAt: "2026-12-01T00:02:00.000Z",
      },
      critique: {
        ...critiqueProblem.critique!,
        flawedSteps: [2],
        pickedCorrect: false,
      },
    }),
  );

  await expect.element(screen.getByText("The flaw was in step 3.")).toBeVisible();
  await expect.element(screen.getByText("Flawed step")).toBeVisible();
  await expect.element(screen.getByText("Your pick")).toBeVisible();
});

it("lets the learner revise multiple flagged steps before submitting", async () => {
  const { command } = setup();
  const id = "multi-flaw";
  await using screen = await render(
    canvasCard({
      ...critiqueProblem,
      id,
      critique: { ...critiqueProblem.critique!, allowMultiple: true },
    }),
  );
  const submit = screen.getByRole("button", { name: "Submit" });
  await expect.element(submit).toBeDisabled();
  await userEvent.click(screen.getByRole("checkbox").last());
  await userEvent.click(screen.getByRole("checkbox").first());
  expect(command).not.toHaveBeenCalled();
  await userEvent.click(submit);
  expect(command).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({
      input: {
        problemId: id,
        threadId: problem.threadId,
        gaveUp: false,
        critiqueSteps: [0, 2],
      },
    }),
  );
});

const labProblem: LearningProblemView = {
  ...problem,
  mode: "compose",
  statement: "Tune the line parameters until it passes through both target points.",
  match: null,
  lab: {
    title: "Line fitter",
    attachmentId: "att-lab-1",
    height: 240,
    goal: "Reach slope 2 and intercept -1.",
  },
};

it("receives lab state messages from the iframe, renders checks, and submits lab state", async () => {
  const { command } = setup();
  const id = "lab-line";
  await using screen = await render(canvasCard({ ...labProblem, id }));

  await expect.element(screen.getByText("Reach slope 2 and intercept -1.")).toBeVisible();
  const submit = screen.getByRole("button", { name: "Submit" });
  await expect.element(submit).toBeDisabled();

  const frame = screen.container.querySelector("iframe");
  expect(frame).not.toBeNull();
  await vi.waitFor(() => expect(frame!.contentWindow).not.toBeNull());

  const reported = {
    summary: "Slope m = 2.0, intercept b = -1.0",
    valuesJson: '{"m":2,"b":-1}',
    checks: [
      { label: "Passes through (0, -1)", passed: true },
      { label: "Matches target slope", passed: true },
    ],
    autoSolved: true,
  };
  const report = () =>
    window.dispatchEvent(
      new MessageEvent("message", {
        source: frame!.contentWindow,
        data: {
          jsonrpc: "2.0",
          method: "aprende/notifications/lab-state",
          params: reported,
        },
      }),
    );
  report();

  await expect.element(screen.getByText(reported.summary)).toBeVisible();
  await expect.element(screen.getByText("Passes through (0, -1)")).toBeVisible();
  await expect.element(submit).toBeEnabled();

  await expect.element(screen.getByRole("textbox")).not.toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "Reset lab" }));
  await expect.element(submit).toBeDisabled();
  report();
  await expect.element(submit).toBeEnabled();
  await userEvent.click(submit);

  expect(command).toHaveBeenCalledWith(
    expect.objectContaining({
      input: {
        threadId: problem.threadId,
        problemId: id,
        gaveUp: false,
        lab: reported,
      },
    }),
  );

  await screen.rerender(
    canvasCard({
      ...labProblem,
      id,
      status: "submitted",
      attempt: {
        gaveUp: false,
        submittedAt: "2026-12-01T00:01:00.000Z",
        lab: reported,
      },
    }),
  );

  await expect.element(screen.getByText("Submitted lab state")).toBeVisible();
  await expect.element(screen.getByText(reported.summary)).toBeVisible();
  await expect.element(screen.getByRole("button", { name: "Reset lab" })).not.toBeInTheDocument();
});
