import "~/index.css";

import {
  EnvironmentId,
  ThreadId,
  type LearningFieldGuide,
  type LearningPlan,
  type LearningProblemView,
  type LearningQuestionView,
  type LearningSequenceView,
  type LearningThreadState,
  type ScopedThreadRef,
} from "@aprende/contracts";
import { expect, it, vi } from "vite-plus/test";
import { userEvent } from "vite-plus/test/browser";

import { act, render, stubGlobal } from "../../../test/render";

const mockState = vi.hoisted(() => ({
  threads: new Map<string, LearningThreadState | null>(),
}));

vi.mock(import("./useLearningThread"), () => ({
  useLearningThread: (threadRef: ScopedThreadRef | null | undefined) =>
    threadRef
      ? (mockState.threads.get(`${threadRef.environmentId}:${threadRef.threadId}`) ?? null)
      : null,
}));

vi.mock(import("~/state/use-atom-command"), () => ({
  useAtomCommand: (() => async () => ({ _tag: "Success" })) as never,
}));

import { LessonStudioStage } from "./LessonStudioStage";
import type {
  SpeechRecognitionErrorEventLike,
  SpeechRecognitionLike,
  SpeechRecognitionResultEventLike,
} from "./useVoiceInput";
import { VoiceThinkButton } from "./VoiceThinkButton";

const environmentId = EnvironmentId.make("env-1");
const threadRefA: ScopedThreadRef = { environmentId, threadId: ThreadId.make("thread-a") };
const threadRefB: ScopedThreadRef = { environmentId, threadId: ThreadId.make("thread-b") };
const at = "2026-12-11T10:00:00.000Z";

function setup(
  entries: ReadonlyArray<readonly [ScopedThreadRef, LearningThreadState | null]> = [],
) {
  mockState.threads.clear();
  for (const [ref, state] of entries) {
    mockState.threads.set(`${ref.environmentId}:${ref.threadId}`, state);
  }
}

const samplePlan: LearningPlan = {
  nodes: [
    { id: "n1", title: "Vectors" },
    { id: "n2", title: "Linear combinations" },
  ],
  edges: [{ from: "n1", to: "n2" }],
  version: 1,
  updatedAt: at,
};

const answeredCheck: LearningQuestionView = {
  id: "q-done",
  threadId: threadRefA.threadId,
  purpose: "check",
  format: "choice",
  prompt: "Which vector is zero?",
  options: ["(0, 0)", "(1, 0)"],
  allowMultiple: false,
  planNodeId: "n1",
  status: "answered",
  createdAt: at,
  answer: {
    selectedOptions: [0],
    dontKnow: false,
    correct: true,
    answeredAt: at,
  },
  reveal: {
    correctOptions: [0],
    modelAnswer: null,
    explanation: null,
  },
};

const openQuestion: LearningQuestionView = {
  id: "q-open",
  threadId: threadRefA.threadId,
  purpose: "predict",
  format: "choice",
  prompt: "What happens when you scale both vectors by two?",
  options: ["The span stays the same", "The span doubles in dimension"],
  allowMultiple: false,
  planNodeId: "n2",
  status: "open",
  createdAt: at,
  answer: null,
  reveal: null,
};

const openProblem: LearningProblemView = {
  id: "p-open",
  threadId: threadRefB.threadId,
  mode: "compose",
  statement: "Show whether (2, 4) lies in the span of (1, 2).",
  parts: [],
  targets: [{ name: "Span", propositionId: null }],
  retestOf: null,
  planNodeId: "n2",
  status: "open",
  hints: [],
  hintCount: 1,
  hintsUsed: 0,
  createdAt: at,
  attempt: null,
  conclusion: null,
  modelSolution: null,
  workspace: null,
  match: null,
  canvas: null,
};

const openSequence: LearningSequenceView = {
  id: "seq-1",
  threadId: threadRefA.threadId,
  title: "Span intuition warmup",
  planNodeId: "n2",
  targets: [{ name: "Span", propositionId: null }],
  beats: [
    {
      kind: "choice",
      prompt: "Can one nonzero vector span a plane?",
      options: ["Yes", "No"],
      correct: 1,
      explanation: "One vector only spans a line.",
    },
  ],
  status: "open",
  createdAt: at,
  results: null,
  pausedAtBeat: null,
  completedAt: null,
};

const fieldGuide: LearningFieldGuide = {
  id: "guide-1",
  threadId: threadRefA.threadId,
  projectId: null,
  topicId: null,
  title: "Span and linear combinations",
  summary: "Every linear combination scales and adds basis directions.",
  invariants: ["Scaling a single nonzero vector stays on its line."],
  traps: [
    {
      mistake: "Assuming two vectors always span a plane.",
      fix: "Check whether one vector is a scalar multiple of the other.",
    },
  ],
  labAttachmentId: null,
  labTitle: null,
  labHeight: null,
  updatedAt: at,
};

function makeThreadState(
  threadId: ThreadId,
  patch: Partial<LearningThreadState> = {},
): LearningThreadState {
  return {
    threadId,
    phase: "teach",
    questions: [],
    problems: [],
    assessment: null,
    plan: null,
    currentNodeId: null,
    topic: null,
    proposals: [],
    ideas: [],
    ...patch,
  };
}

it("renders nothing when the thread has no stageable learning state", async () => {
  setup([
    [threadRefA, makeThreadState(threadRefA.threadId)],
    [threadRefB, null],
  ]);
  await using screen = await render(
    <LessonStudioStage threadRef={threadRefA} markdownCwd={undefined} />,
  );
  expect(screen.container.querySelector("[data-lesson-studio-stage]")).toBeNull();

  await screen.rerender(<LessonStudioStage threadRef={threadRefB} markdownCwd={undefined} />);
  expect(screen.container.querySelector("[data-lesson-studio-stage]")).toBeNull();
});

it("defaults to feed mode and pins active card, path with progress, and field guide on click", async () => {
  setup([
    [
      threadRefA,
      makeThreadState(threadRefA.threadId, {
        questions: [answeredCheck, openQuestion],
        plan: samplePlan,
        currentNodeId: "n2",
        fieldGuide,
      }),
    ],
  ]);
  await using screen = await render(
    <LessonStudioStage threadRef={threadRefA} markdownCwd={undefined} />,
  );

  const focusButton = screen.getByRole("button", { name: "Focus stage" });
  const feedButton = screen.getByRole("button", { name: "Feed" });
  const pathButton = screen.getByRole("button", { name: "Path · 1/2" });
  const guideButton = screen.getByRole("button", { name: "Field guide" });

  await expect.element(feedButton).toHaveAttribute("aria-pressed", "true");
  await expect.element(focusButton).toHaveAttribute("aria-pressed", "false");
  await expect.element(pathButton).toBeVisible();
  await expect.element(guideButton).toBeVisible();
  expect(screen.container.querySelector("[data-lesson-studio-panel]")).toBeNull();

  await userEvent.click(focusButton);
  await expect.element(focusButton).toHaveAttribute("aria-pressed", "true");
  await expect.element(screen.getByText(openQuestion.prompt)).toBeVisible();

  await userEvent.click(pathButton);
  await expect.element(pathButton).toHaveAttribute("aria-pressed", "true");
  await expect.element(screen.getByText("Vectors")).toBeVisible();
  await expect.element(screen.getByText("Your starting point")).toBeVisible();

  await userEvent.click(guideButton);
  await expect.element(guideButton).toHaveAttribute("aria-pressed", "true");
  await expect.element(screen.getByText(fieldGuide.title)).toBeVisible();
  await expect.element(screen.getByText(fieldGuide.invariants[0]!)).toBeVisible();

  await userEvent.click(screen.getByRole("button", { name: "Back to feed" }));
  await expect.element(feedButton).toHaveAttribute("aria-pressed", "true");
  expect(screen.container.querySelector("[data-lesson-studio-panel]")).toBeNull();
});

it("supports custom sequence and field guide slots and persists selection per thread", async () => {
  setup([
    [
      threadRefA,
      makeThreadState(threadRefA.threadId, {
        sequences: [openSequence],
        fieldGuide,
      }),
    ],
    [
      threadRefB,
      makeThreadState(threadRefB.threadId, {
        problems: [openProblem],
      }),
    ],
  ]);

  const renderSequence = (sequence: LearningSequenceView) => (
    <div data-testid="custom-sequence">Custom sequence: {sequence.title}</div>
  );
  const renderFieldGuide = (guide: LearningFieldGuide) => (
    <div data-testid="custom-guide">Custom guide: {guide.title}</div>
  );

  await using screen = await render(
    <LessonStudioStage
      threadRef={threadRefA}
      markdownCwd={undefined}
      renderSequence={renderSequence}
      renderFieldGuide={renderFieldGuide}
    />,
  );

  await userEvent.click(screen.getByRole("button", { name: "Active card" }));
  await expect
    .element(screen.getByTestId("custom-sequence"))
    .toHaveTextContent(`Custom sequence: ${openSequence.title}`);

  await userEvent.click(screen.getByRole("button", { name: "Field guide" }));
  await expect
    .element(screen.getByTestId("custom-guide"))
    .toHaveTextContent(`Custom guide: ${fieldGuide.title}`);

  // Switching to thread B starts in feed mode and shows thread B's open problem when focused.
  await screen.rerender(
    <LessonStudioStage
      threadRef={threadRefB}
      markdownCwd={undefined}
      renderSequence={renderSequence}
      renderFieldGuide={renderFieldGuide}
    />,
  );
  await expect
    .element(screen.getByRole("button", { name: "Feed" }))
    .toHaveAttribute("aria-pressed", "true");
  await userEvent.click(screen.getByRole("button", { name: "Focus stage" }));
  await expect.element(screen.getByText(openProblem.statement)).toBeVisible();

  // Returning to thread A restores its pinned field guide.
  await screen.rerender(
    <LessonStudioStage
      threadRef={threadRefA}
      markdownCwd={undefined}
      renderSequence={renderSequence}
      renderFieldGuide={renderFieldGuide}
    />,
  );
  await expect
    .element(screen.getByTestId("custom-guide"))
    .toHaveTextContent(`Custom guide: ${fieldGuide.title}`);
});

it("VoiceThinkButton hides when unsupported, streams interim caption, and aborts on unmount", async () => {
  setup();
  {
    using _noStd = stubGlobal("SpeechRecognition", undefined);
    using _noWebkit = stubGlobal("webkitSpeechRecognition", undefined);
    await using screen = await render(<VoiceThinkButton onTranscript={vi.fn()} />);
    expect(screen.container.querySelector("button")).toBeNull();
  }

  const recognitions: Array<MockBrowserRecognition> = [];
  class MockBrowserRecognition implements SpeechRecognitionLike {
    continuous = false;
    interimResults = false;
    lang = "";
    onstart: (() => void) | null = null;
    onend: (() => void) | null = null;
    onresult: ((event: SpeechRecognitionResultEventLike) => void) | null = null;
    onerror: ((event: SpeechRecognitionErrorEventLike) => void) | null = null;
    aborted = false;

    constructor() {
      recognitions.push(this);
    }

    start() {
      this.onstart?.();
    }

    stop() {
      this.onend?.();
    }

    abort() {
      this.aborted = true;
    }
  }

  const onTranscript = vi.fn();
  using _speech = stubGlobal("SpeechRecognition", MockBrowserRecognition);
  await using screen = await render(<VoiceThinkButton onTranscript={onTranscript} />);

  const micButton = screen.getByRole("button", { name: "Speak your thinking" });
  await expect.element(micButton).toHaveAttribute("aria-pressed", "false");

  await userEvent.click(micButton);
  const stopButton = screen.getByRole("button", { name: "Stop voice input" });
  await expect.element(stopButton).toHaveAttribute("aria-pressed", "true");

  await act(() => {
    recognitions.at(-1)?.onresult?.({
      resultIndex: 0,
      results: Object.assign([{ isFinal: false, length: 1, 0: { transcript: "maybe the span" } }], {
        length: 1,
      }),
    });
  });
  await expect.element(screen.getByRole("status")).toHaveTextContent("maybe the span");

  await act(() => {
    recognitions.at(-1)?.onresult?.({
      resultIndex: 0,
      results: Object.assign(
        [{ isFinal: true, length: 1, 0: { transcript: "maybe the span is a line" } }],
        { length: 1 },
      ),
    });
  });
  expect(onTranscript).toHaveBeenCalledWith("maybe the span is a line");

  const captured = recognitions.at(-1);
  await screen.unmount();
  expect(captured?.aborted).toBe(true);
});
