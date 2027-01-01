import "~/index.css";

import { EnvironmentId, ThreadId, type LearningSequenceView } from "@aprende/contracts";
import * as Cause from "effect/Cause";
import { AsyncResult } from "effect/reactivity";
import { expect, it, onTestFinished, vi } from "vite-plus/test";
import { userEvent } from "vite-plus/test/browser";

import { __setClientSettingsForTests, getClientSettings } from "~/hooks/useSettings";

import { render } from "../../../test/render";
import type { ChatComposerHandle } from "../chat/ChatComposer";
import { useChatShortcuts } from "../chat/useChatShortcuts";

const state = vi.hoisted(() => ({
  command: undefined as undefined | ((call: { readonly input: unknown }) => Promise<unknown>),
}));

vi.mock(import("~/state/use-atom-command"), () => ({
  useAtomCommand: (() => (call: { readonly input: unknown }) => state.command!(call)) as never,
}));

import { SequenceStage } from "./SequenceStage";

function setup() {
  const command = vi.fn(async (_call: { readonly input: unknown }) => ({ _tag: "Success" }));
  state.command = command;
  return { command };
}

const environmentId = EnvironmentId.make("environment");
const threadRef = { environmentId, threadId: ThreadId.make("thread-seq-1") };

const allKindsSequence: LearningSequenceView = {
  id: "seq-all",
  threadId: threadRef.threadId,
  title: "Event loop ordering",
  planNodeId: "node-1",
  targets: [{ name: "Microtask queue", propositionId: null }],
  status: "open",
  createdAt: "2026-12-01T00:00:00.000Z",
  results: null,
  pausedAtBeat: null,
  completedAt: null,
  beats: [
    {
      kind: "choice",
      prompt: "Which queue drains first after the call stack clears?",
      options: ["Macrotasks", "Microtasks", "Animation frames"],
      correct: 1,
      explanation: "Microtasks always drain completely before the next macrotask.",
    },
    {
      kind: "order",
      prompt: "Order the execution phases from first to last.",
      items: ["Timer callback", "Synchronous code", "Promise.then"],
      correctOrder: [1, 2, 0],
      explanation: "Synchronous code runs first, then microtasks, then timers.",
    },
    {
      kind: "spot_flaw",
      prompt: "Which step in this trace is flawed?",
      steps: [
        "Run console.log('start') synchronously.",
        "Run setTimeout(cb, 0) before Promise.resolve().then().",
        "Render the next paint after microtasks settle.",
      ],
      flawedStep: 1,
      explanation: "Promise microtasks run ahead of setTimeout callbacks.",
    },
    {
      kind: "faded_blank",
      prompt: "Complete the trace.",
      given: ["1. Log 'A' synchronously.", "2. Queue microtask 'B'."],
      blankPrompt: "Which queue runs 'B'?",
      accepted: ["microtask queue", "microtasks"],
      modelAnswer: "Microtask queue",
      explanation: "Promise callbacks enqueue onto the microtask queue.",
    },
    {
      kind: "predict",
      prompt: "What happens if a microtask schedules another microtask?",
      accepted: [],
      modelAnswer: "The new microtask also runs before the next macrotask.",
      explanation: "The microtask checkpoint drains until the queue is empty.",
    },
  ],
};

function SequenceWithChat({ typed }: { typed: string[] }) {
  useChatShortcuts({
    enabled: true,
    keybindings: [],
    getShortcutContext: () => ({
      previewFocus: false,
      previewOpen: false,
      isWeb: true,
      isDesktop: false,
      modelPickerOpen: false,
    }),
    threadFindActive: false,
    composerRef: {
      current: {
        insertTextAtEnd: (key: string) => {
          typed.push(key);
          return true;
        },
      } as Partial<ChatComposerHandle> as ChatComposerHandle,
    },
    closeThreadFind: () => {},
    commands: {},
  });
  return (
    <SequenceStage
      sequence={{
        ...allKindsSequence,
        id: "order-chat",
        beats: allKindsSequence.beats.slice(1, 3),
      }}
      threadRef={threadRef}
      markdownCwd={undefined}
    />
  );
}

it("keeps the next answer key out of chat after the ordering controls go away", async () => {
  setup();
  const typed: string[] = [];
  await using screen = await render(<SequenceWithChat typed={typed} />);
  await userEvent.click(screen.getByRole("button", { name: /Synchronous code/ }));
  await userEvent.keyboard("ca");
  await expect.element(screen.getByRole("list", { name: "Correct order" })).toBeVisible();
  await userEvent.keyboard("{Enter}");
  await expect.element(screen.getByRole("radio").first()).toHaveFocus();
  await userEvent.click(screen.getByText("Which step in this trace is flawed?"));
  await userEvent.keyboard("2");
  expect(typed).toEqual([]);
  await expect.element(screen.getByText("2 in a row")).toBeVisible();
  await userEvent.keyboard("2x");
  expect(typed).toEqual(["2", "x"]);
});

it("fills a blank, classifies and finds a flaw entirely locally before one final report", async () => {
  const { command } = setup();
  const sequence: LearningSequenceView = {
    ...allKindsSequence,
    id: "three-taps",
    beats: [
      {
        kind: "cloze",
        prompt: "A quarter of 24 is ___.",
        options: ["6", "8"],
        correct: 0,
        explanation: "Divide 24 by four.",
      },
      {
        kind: "choice",
        prompt: "Is 25% the same as a half?",
        options: ["Yes", "No"],
        correct: 1,
        explanation: "Half is 50%.",
      },
      {
        kind: "spot_flaw",
        prompt: "Which step fails?",
        steps: ["A quarter is 1/4.", "Divide by 2."],
        flawedStep: 1,
        explanation: "A quarter uses four shares.",
      },
    ],
  };
  await using screen = await render(
    <SequenceStage sequence={sequence} threadRef={threadRef} markdownCwd={undefined} />,
  );
  await expect.element(screen.getByRole("textbox")).not.toBeInTheDocument();
  await expect.element(screen.getByText("Blank", { exact: true })).toBeInTheDocument();
  await userEvent.keyboard("a");
  await expect.element(screen.getByText("Divide 24 by four.")).toBeVisible();
  await expect.element(screen.getByText("Blank", { exact: true })).not.toBeInTheDocument();
  await userEvent.keyboard("{Enter}");
  await userEvent.click(screen.getByRole("radio", { name: /No/ }));
  await expect.element(screen.getByText("2 in a row")).toBeVisible();
  await userEvent.keyboard("{Enter}");
  await userEvent.keyboard("2");
  await expect.element(screen.getByText("3 in a row")).toBeVisible();
  expect(command).not.toHaveBeenCalled();
  await userEvent.click(screen.getByRole("button", { name: "Finish" }));
  expect(command).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({
      input: expect.objectContaining({
        results: ["6", "No", "Step 2"].map((response, beatIndex) =>
          expect.objectContaining({ beatIndex, passed: true, attempts: 1, response }),
        ),
      }),
    }),
  );
});

it.each(["A $5 pass costs ___ cents.", "A £5 pass costs ___ pence.", "$4 + ___ = 504$"])(
  "keeps an accessible tappable blank in %s",
  async (prompt) => {
    setup();
    const sequence: LearningSequenceView = {
      ...allKindsSequence,
      id: `fill-${prompt}`,
      beats: [
        {
          kind: "cloze",
          prompt,
          options: ["4", "500"],
          correct: 1,
          explanation: "Convert the units.",
        },
        ...allKindsSequence.beats.slice(1),
      ],
    };
    await using screen = await render(
      <SequenceStage sequence={sequence} threadRef={threadRef} markdownCwd={undefined} />,
    );
    expect(screen.getByText("Blank", { exact: true }).query()).not.toBeNull();
    expect(screen.container.textContent).not.toContain("phantom");
    await userEvent.click(screen.getByRole("radio", { name: /500/ }));
    await expect.element(screen.getByText("Blank", { exact: true })).not.toBeInTheDocument();
    expect(screen.container.textContent).not.toContain("boxed");
  },
);

it.each(["25%", "$$25\\%$$"])(
  "typesets a revealed percentage in a formula for %s",
  async (answer) => {
    setup();
    const settings = getClientSettings();
    __setClientSettingsForTests({ ...settings, mathRenderingEnabled: true });
    onTestFinished(() => __setClientSettingsForTests(settings));
    const sequence: LearningSequenceView = {
      ...allKindsSequence,
      id: `fill-percent-${answer}`,
      beats: [
        {
          kind: "cloze",
          prompt: "$1/4 = ___$",
          options: [answer, "50%"],
          correct: 0,
          explanation: "A quarter is 25 out of 100.",
        },
        ...allKindsSequence.beats.slice(1),
      ],
    };
    await using screen = await render(
      <SequenceStage sequence={sequence} threadRef={threadRef} markdownCwd={undefined} />,
    );
    await expect.element(screen.getByText("Blank", { exact: true })).toBeInTheDocument();
    await userEvent.keyboard("a");
    await vi.waitFor(() => {
      expect(
        screen.container.querySelector(".text-prompt .katex annotation")?.textContent,
      ).toContain("\\boxed{25\\%}");
    });
  },
);

it("shows the correct order and the learner’s misplaced items, including after a skip", async () => {
  const { command } = setup();
  const order = allKindsSequence.beats[1]!;
  const sequence = { ...allKindsSequence, id: "order-miss", beats: [order, order] };
  await using screen = await render(
    <SequenceStage sequence={sequence} threadRef={threadRef} markdownCwd={undefined} />,
  );
  await userEvent.keyboard("213");
  await expect.element(screen.getByText("You chose 3")).toBeVisible();
  const correct = screen.getByRole("list", { name: "Correct order" });
  const steps = correct.getByRole("listitem");
  await expect.element(steps.nth(0).getByText("Synchronous code")).toBeVisible();
  await expect.element(steps.nth(1).getByText("Promise.then")).toBeVisible();
  await expect.element(steps.nth(2).getByText("Timer callback")).toBeVisible();
  await userEvent.keyboard("{Enter}");
  await userEvent.keyboard("a");
  await userEvent.click(screen.getByRole("button", { name: /don't know/i }));
  await expect.element(correct).toBeVisible();
  await expect.element(screen.getByText("You chose 1")).not.toBeInTheDocument();
  expect(command).not.toHaveBeenCalled();
});

it("runs all five beat types at 0ms locally and submits the full trace", async () => {
  const { command } = setup();
  await using screen = await render(
    <SequenceStage sequence={allKindsSequence} threadRef={threadRef} markdownCwd={undefined} />,
  );

  // Beat 1: choice via keyboard shortcut "2" (index 1 = Microtasks)
  await expect.element(screen.getByText("Question 1 of 5")).toBeVisible();
  // The question took focus as it arrived, so its keys work.
  await expect.element(screen.getByRole("radio").first()).toHaveFocus();
  // A side question started in the composer never picks, since a pick here is final.
  const composer = document.createElement("div");
  composer.dataset.testid = "composer-editor";
  composer.contentEditable = "true";
  composer.style.minHeight = "2rem";
  document.body.append(composer);
  using _composer = { [Symbol.dispose]: () => composer.remove() };
  await userEvent.click(composer);
  await userEvent.keyboard("2x");
  expect(composer.textContent).toBe("2x");
  expect(screen.container.textContent).not.toContain("Microtasks always drain completely");
  composer.textContent = "";
  screen.getByRole("radio").first().element().focus();
  await userEvent.keyboard("2");
  await expect
    .element(screen.getByText("Microtasks always drain completely before the next macrotask."))
    .toBeVisible();
  await userEvent.click(screen.getByRole("button", { name: "Next question" }));

  // Beat 2: order (initial: [0: Timer, 1: Sync, 2: Promise], target: [1, 2, 0])
  await expect.element(screen.getByText("Question 2 of 5")).toBeVisible();
  const timer = screen.getByRole("button", { name: /Timer callback/ });
  await userEvent.click(timer);
  await expect.element(timer).toHaveAttribute("aria-pressed", "true");
  await userEvent.click(timer);
  await expect.element(timer).toHaveAttribute("aria-pressed", "false");
  await userEvent.click(screen.getByRole("button", { name: /Synchronous code/ }));
  await userEvent.keyboard("c");
  expect(command).not.toHaveBeenCalled();
  await userEvent.keyboard("1");
  await expect.element(screen.getByRole("list", { name: "Correct order" })).toBeVisible();
  await expect
    .element(screen.getByText("Synchronous code runs first, then microtasks, then timers."))
    .toBeVisible();
  await userEvent.click(screen.getByRole("button", { name: "Next question" }));

  // Beat 3: spot_flaw (flawedStep = 1)
  await expect.element(screen.getByText("Question 3 of 5")).toBeVisible();
  await userEvent.click(screen.getByRole("radio").nth(1));
  await expect
    .element(screen.getByText("Promise microtasks run ahead of setTimeout callbacks."))
    .toBeVisible();
  await userEvent.click(screen.getByRole("button", { name: "Next question" }));

  // Beat 4: faded_blank with normalized local accepted match
  await expect.element(screen.getByText("Question 4 of 5")).toBeVisible();
  await userEvent.type(
    screen.getByRole("textbox", { name: "Your answer" }),
    "  Microtask   Queue ",
  );
  await userEvent.click(screen.getByRole("button", { name: "Check" }));
  await expect
    .element(screen.getByText("Promise callbacks enqueue onto the microtask queue."))
    .toBeVisible();
  await userEvent.click(screen.getByRole("button", { name: "Next question" }));

  // Beat 5: predict with empty accepted -> reveal + self-check
  await expect.element(screen.getByText("Question 5 of 5")).toBeVisible();
  await userEvent.type(
    screen.getByRole("textbox", { name: "Your prediction" }),
    "It runs before the next timer.",
  );
  await userEvent.click(screen.getByRole("button", { name: "Check" }));
  await expect
    .element(screen.getByText("The new microtask also runs before the next macrotask."))
    .toBeVisible();
  await userEvent.click(screen.getByRole("button", { name: "Got it" }));

  await userEvent.click(screen.getByRole("button", { name: "Finish" }));
  await vi.waitFor(() => expect(command).toHaveBeenCalledOnce());

  expect(command).toHaveBeenCalledWith({
    environmentId,
    input: {
      threadId: threadRef.threadId,
      sequenceId: "seq-all",
      pausedAtBeat: null,
      results: [
        expect.objectContaining({ beatIndex: 0, passed: true, attempts: 1 }),
        expect.objectContaining({
          beatIndex: 1,
          passed: true,
          attempts: 1,
          response: "Synchronous code -> Promise.then -> Timer callback",
        }),
        expect.objectContaining({ beatIndex: 2, passed: true, attempts: 1 }),
        expect.objectContaining({ beatIndex: 3, passed: true, attempts: 1 }),
        expect.objectContaining({ beatIndex: 4, passed: true, attempts: 1 }),
      ],
    },
  });
});

it("offers repair after two consecutive misses and lets the learner repair or keep going", async () => {
  const { command } = setup();
  const threeChoices: LearningSequenceView = {
    ...allKindsSequence,
    id: "seq-misses",
    beats: [
      {
        kind: "choice",
        prompt: "Beat one",
        options: ["Wrong", "Right"],
        correct: 1,
        explanation: "Because B.",
      },
      {
        kind: "choice",
        prompt: "Beat two",
        options: ["Wrong", "Right"],
        correct: 1,
        explanation: "Because B again.",
      },
      {
        kind: "choice",
        prompt: "Beat three",
        options: ["Wrong", "Right"],
        correct: 1,
        explanation: "Because B third.",
      },
    ],
  };

  await using repairScreen = await render(
    <SequenceStage sequence={threeChoices} threadRef={threadRef} markdownCwd={undefined} />,
  );

  await userEvent.click(repairScreen.getByRole("radio").nth(0));
  await userEvent.click(repairScreen.getByRole("button", { name: "Next question" }));
  await userEvent.click(repairScreen.getByRole("radio").nth(0));

  await expect
    .element(repairScreen.getByText("Want a closer look at this distinction?"))
    .toBeVisible();
  await userEvent.click(repairScreen.getByRole("button", { name: "Get a quick contrast" }));

  await vi.waitFor(() => expect(command).toHaveBeenCalledOnce());
  expect(command).toHaveBeenCalledWith({
    environmentId,
    input: {
      threadId: threadRef.threadId,
      sequenceId: "seq-misses",
      pausedAtBeat: 1,
      results: [
        expect.objectContaining({ beatIndex: 0, passed: false }),
        expect.objectContaining({ beatIndex: 1, passed: false }),
      ],
    },
  });

  await repairScreen.unmount();
  // Choosing "Keep going" advances directly to beat 3 instead of pausing.
  command.mockClear();
  await using keepGoingScreen = await render(
    <SequenceStage sequence={threeChoices} threadRef={threadRef} markdownCwd={undefined} />,
  );
  await userEvent.click(keepGoingScreen.getByRole("radio").nth(0));
  await userEvent.click(keepGoingScreen.getByRole("button", { name: "Next question" }));
  await userEvent.click(keepGoingScreen.getByRole("radio").nth(0));
  await userEvent.click(keepGoingScreen.getByRole("button", { name: "Keep going" }));
  await expect.element(keepGoingScreen.getByText("Question 3 of 3")).toBeVisible();
  expect(command).not.toHaveBeenCalled();
});

it("pauses with an optional question without letting digits trigger choice shortcuts", async () => {
  const { command } = setup();
  await using screen = await render(
    <SequenceStage sequence={allKindsSequence} threadRef={threadRef} markdownCwd={undefined} />,
  );

  await userEvent.click(screen.getByRole("button", { name: "Pause & ask tutor" }));
  const input = screen.getByRole("textbox", { name: "Question for the tutor" });
  await userEvent.type(input, "Why does step 1 wait?");
  await userEvent.click(screen.getByRole("button", { name: "Send to tutor" }));

  await vi.waitFor(() => expect(command).toHaveBeenCalledOnce());
  expect(command).toHaveBeenCalledWith({
    environmentId,
    input: {
      threadId: threadRef.threadId,
      sequenceId: "seq-all",
      pausedAtBeat: 0,
      note: "Why does step 1 wait?",
      results: [],
    },
  });
});

it("sends a beat the learner did not know as skipped, after showing how it goes", async () => {
  const { command } = setup();
  await using screen = await render(
    <SequenceStage sequence={allKindsSequence} threadRef={threadRef} markdownCwd={undefined} />,
  );

  await userEvent.click(screen.getByRole("button", { name: "I don't know yet" }));
  await expect
    .element(screen.getByText("Microtasks always drain completely before the next macrotask."))
    .toBeVisible();
  await expect.element(screen.getByText("Not quite.")).not.toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "Next question" }));
  await userEvent.click(screen.getByRole("button", { name: "Pause & ask tutor" }));
  await userEvent.click(screen.getByRole("button", { name: "Send to tutor" }));

  await vi.waitFor(() => expect(command).toHaveBeenCalledOnce());
  expect(command.mock.calls[0]?.[0].input).toMatchObject({
    pausedAtBeat: 1,
    results: [{ beatIndex: 0, passed: false, skipped: true, attempts: 0 }],
  });
});

it("renders compact completed and paused summaries with a collapsible beat review", async () => {
  setup();
  const completed: LearningSequenceView = {
    ...allKindsSequence,
    id: "seq-done",
    status: "completed",
    beats: allKindsSequence.beats.slice(0, 2),
    results: [
      { beatIndex: 0, passed: true, attempts: 1, durationMs: 800, response: "Microtasks" },
      { beatIndex: 1, passed: false, attempts: 1, durationMs: 1200 },
    ],
    completedAt: "2026-12-01T00:05:00.000Z",
  };

  await using doneScreen = await render(
    <SequenceStage sequence={completed} threadRef={threadRef} markdownCwd={undefined} />,
  );
  await expect.element(doneScreen.getByText("1 of 2 right")).toBeVisible();
  await userEvent.click(doneScreen.getByRole("button", { name: "Review questions (2)" }));
  await expect
    .element(doneScreen.getByText("Microtasks always drain completely before the next macrotask."))
    .toBeVisible();

  await expect
    .element(doneScreen.getByText("Synchronous code → Promise.then → Timer callback"))
    .toBeVisible();

  const paused: LearningSequenceView = {
    ...completed,
    id: "seq-paused",
    status: "paused",
    pausedAtBeat: 1,
    results: [{ beatIndex: 0, passed: false, attempts: 1, durationMs: 900 }],
  };
  await using pausedScreen = await render(
    <SequenceStage sequence={paused} threadRef={threadRef} markdownCwd={undefined} />,
  );
  await expect.element(pausedScreen.getByText("Paused at question 2 of 2")).toBeVisible();
  await userEvent.click(pausedScreen.getByRole("button", { name: "Review questions (1)" }));
  await expect.element(pausedScreen.getByText("Microtasks", { exact: true })).toBeVisible();
  await expect
    .element(pausedScreen.getByText("Order the execution phases from first to last."))
    .not.toBeInTheDocument();
});

it("says when the answers did not reach the tutor, keeps them, and sends the same again on Retry", async () => {
  const { command } = setup();
  // What a dropped connection or a restarting server looks like from here: the command fails.
  command.mockResolvedValueOnce(AsyncResult.failure(Cause.fail(new Error("Bad Gateway"))) as never);
  const hook: LearningSequenceView = {
    ...allKindsSequence,
    id: "seq-retry",
    beats: [{ ...allKindsSequence.beats[0]!, target: "Microtasks drain first" }],
  };
  await using screen = await render(
    <SequenceStage sequence={hook} threadRef={threadRef} markdownCwd={undefined} />,
  );

  // Targets can be graph ids and do not belong on the practice surface.
  await expect.element(screen.getByText("Question 1 of 1")).toBeVisible();
  expect(screen.container.textContent).not.toContain("Microtasks drain first");
  await userEvent.click(screen.getByRole("radio", { name: /Microtasks/ }));
  await expect
    .element(screen.getByText("Microtasks always drain completely before the next macrotask."))
    .toBeVisible();

  await userEvent.click(screen.getByRole("button", { name: "Finish" }));
  const failure = screen.getByRole("alert");
  await expect.element(failure).toMatchTextContent("Your answers are still here");
  await expect.element(screen.getByRole("radio", { name: /Microtasks/ })).toBeChecked();

  await userEvent.click(failure.getByRole("button", { name: "Retry" }));
  await vi.waitFor(() => expect(command).toHaveBeenCalledTimes(2));
  expect(command.mock.calls[1]).toEqual(command.mock.calls[0]);
  await expect.element(failure).not.toBeInTheDocument();
});
