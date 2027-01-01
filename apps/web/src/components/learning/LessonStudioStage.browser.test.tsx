import "~/index.css";

import {
  EnvironmentId,
  ThreadId,
  MessageId,
  RunId,
  learningAnswerMessageHeader,
  learningSequenceMessageHeader,
  learningSessionStartMessage,
  learningSolutionMessageHeader,
  type LearningPlan,
  type LearningProblemView,
  type LearningQuestionView,
  type LearningSequenceView,
  type LearningThreadState,
  type ScopedThreadRef,
} from "@aprende/contracts";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import { act, render, stubGlobal } from "../../../test/render";
import { buildPracticeMessage } from "./knowledge.logic";

const mockState = vi.hoisted(() => ({
  threads: new Map<string, LearningThreadState | null>(),
  error: null as string | null,
}));

vi.mock(import("./useLearningThread"), () => ({
  useInLesson: () => false,
  useLearningThreadQuery: (threadRef: ScopedThreadRef | null | undefined) => {
    const data = threadRef
      ? (mockState.threads.get(`${threadRef.environmentId}:${threadRef.threadId}`) ?? null)
      : null;
    // learningThreadLive stays pending even when it already carries the current lesson.
    return { data, error: mockState.error, isPending: !mockState.error, refresh: vi.fn() };
  },
  useLearningThread: (threadRef: ScopedThreadRef | null | undefined) =>
    threadRef
      ? (mockState.threads.get(`${threadRef.environmentId}:${threadRef.threadId}`) ?? null)
      : null,
}));

vi.mock(import("~/state/use-atom-command"), () => ({
  useAtomCommand: (() => async () => ({ _tag: "Success" })) as never,
}));

import { scopedThreadKey } from "@aprende/client-runtime/environment";
import { createRef, type ComponentProps } from "react";
import type { TimelineEntry } from "../../session-logic";
import { ThreadTimeline } from "../chat/ThreadTimeline";
import { waitingCard } from "./lesson.logic";
import type {
  SpeechRecognitionErrorEventLike,
  SpeechRecognitionLike,
  SpeechRecognitionResultEventLike,
} from "./useVoiceInput";
import { VoiceThinkButton } from "./VoiceThinkButton";
import { offerFirstFocus, withdrawFirstFocus } from "./waitingCardFocus";

const environmentId = EnvironmentId.make("env-1");
const threadRefA: ScopedThreadRef = { environmentId, threadId: ThreadId.make("thread-a") };
const threadRefB: ScopedThreadRef = { environmentId, threadId: ThreadId.make("thread-b") };
const at = "2026-12-11T10:00:00.000Z";

function setup(
  entries: ReadonlyArray<readonly [ScopedThreadRef, LearningThreadState | null]> = [],
) {
  mockState.threads.clear();
  mockState.error = null;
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

const runId = RunId.make("lesson");
const card: TimelineEntry = {
  kind: "learning",
  id: "tool",
  runId,
  createdAt: at,
  latest: true,
  tool: "ask_question",
  recordId: openQuestion.id,
};

function message(
  text: string,
  run = runId,
  role: "assistant" | "user" = "assistant",
): TimelineEntry {
  return {
    kind: "message",
    id: text || "empty-reply",
    createdAt: at,
    message: {
      id: MessageId.make(text || "empty-reply"),
      role,
      text,
      createdAt: at,
      updatedAt: at,
      streaming: false,
      runId: run,
    },
  };
}

function workspace(
  threadRef: ScopedThreadRef,
  entries: ReadonlyArray<TimelineEntry>,
  patch: Partial<ComponentProps<typeof ThreadTimeline>> = {},
) {
  const key = scopedThreadKey(threadRef);
  return (
    <div className="flex h-96 max-w-[40rem] flex-col">
      <ThreadTimeline
        lessonThreadRef={threadRef}
        lessonProject={null}
        wrapUp={null}
        threadDetailRef={null}
        entriesInput={{ optimisticMessages: [] }}
        draftEntries={entries}
        activeThreadKey={key}
        syncing={false}
        detailLoading={false}
        isWorking={false}
        listRef={createRef()}
        latestRun={null}
        turnDiffSummaries={[]}
        runs={[]}
        routeThreadKey={key}
        onOpenThread={vi.fn()}
        supportsConversationRollback={false}
        onRevertToTurnCount={vi.fn()}
        isRevertingCheckpoint={false}
        onImageExpand={vi.fn()}
        activeThreadEnvironmentId={environmentId}
        markdownCwd={undefined}
        resolvedTheme="light"
        timestampFormat="locale"
        workspaceRoot={undefined}
        anchorMessageId={null}
        onAnchorReady={vi.fn()}
        onAnchorSizeChanged={vi.fn()}
        contentInsetEndAdjustment={100}
        emptyPlaceholderInset={0}
        liveFollowEnabled
        onIsAtEndChange={vi.fn()}
        {...patch}
      />
    </div>
  );
}

it("waits for the producing run, then starts the framed question at the top with one answer form", async () => {
  const { innerWidth, innerHeight } = window;
  await page.viewport(390, 844);
  await using _viewport = { [Symbol.asyncDispose]: () => page.viewport(innerWidth, innerHeight) };
  const tall = {
    ...openQuestion,
    prompt: "Start here.\n\n" + "Read this paragraph.\n\n".repeat(30),
  };
  setup();
  const entries = [
    message("Earlier lesson", RunId.make("old")),
    message("Before the tool"),
    card,
    message("After the tool"),
  ];
  await using screen = await render(workspace(threadRefA, entries));
  expect(screen.container.textContent).not.toContain("After the tool");
  await screen.getByRole("button", { name: "View history" }).click();
  await expect.element(screen.getByText("After the tool")).toBeVisible();
  mockState.error = "Could not load practice";
  await screen.rerender(workspace(threadRefA, entries));
  await expect.element(screen.getByRole("button", { name: "Try again" })).toBeVisible();
  await expect.element(screen.getByText("After the tool")).toBeVisible();
  setup([[threadRefA, makeThreadState(threadRefA.threadId, { questions: [tall] })]]);
  await screen.rerender(workspace(threadRefA, entries, { runningRunId: runId, isWorking: true }));
  expect(screen.container.querySelector("[data-waiting-card]")).toBeNull();
  await screen.rerender(workspace(threadRefA, entries));
  await expect
    .element(screen.getByRole("button", { name: "Current step" }))
    .toHaveAttribute("aria-pressed", "true");
  const step = screen.container.querySelector<HTMLElement>('[data-lesson-studio-panel="active"]')!;
  expect(step.textContent).toMatch(/Before the tool.*After the tool.*Start here/s);
  expect(step.textContent).not.toContain("Earlier lesson");
  expect(step.scrollHeight).toBeGreaterThan(step.clientHeight);
  expect(step.scrollTop).toBe(0);
  expect(screen.container.querySelectorAll("[data-waiting-card]")).toHaveLength(1);
  const jump = screen.getByRole("button", { name: "Jump to your work" });
  await expect.element(jump.getByText("Your work")).toBeVisible();
  expect(jump.element().getBoundingClientRect().top).toBe(
    screen.getByRole("button", { name: "History" }).element().getBoundingClientRect().top,
  );
  await jump.click();
  expect(step.scrollTop).toBeGreaterThan(0);
  await screen.getByRole("button", { name: "Current step" }).click();
  expect(step.scrollTop).toBe(0);
  await userEvent.click(screen.getByRole("radio").first());
  await userEvent.click(screen.getByRole("button", { name: "History" }));
  const back = screen.getByRole("button", { name: "Return to current step" });
  await expect.element(back).toBeVisible();
  expect(screen.container.querySelectorAll("[data-waiting-card]")).toHaveLength(1);
  await userEvent.click(back);
  await expect.element(screen.getByRole("radio").first()).toHaveAttribute("aria-checked", "true");
  const next = { ...tall, id: "next" };
  setup([[threadRefA, makeThreadState(threadRefA.threadId, { questions: [next] })]]);
  await screen.rerender(workspace(threadRefA, [{ ...card, recordId: next.id }]));
  expect(
    screen.container.querySelector<HTMLElement>('[data-lesson-studio-panel="active"]')?.scrollTop,
  ).toBe(0);
  await expect.element(screen.getByRole("radio").first()).toHaveAttribute("aria-checked", "false");
});

it("keeps History and the next tap within the phone viewport as feedback arrives", async () => {
  const { innerWidth, innerHeight } = window;
  await page.viewport(375, 700);
  await using _viewport = { [Symbol.asyncDispose]: () => page.viewport(innerWidth, innerHeight) };
  const run = {
    ...openSequence,
    id: "bus-times",
    title: "Read a bus departure in PM time",
    beats: [15, 16, 17].map((hour) => ({
      kind: "choice" as const,
      prompt: `The bus leaves at ${hour}:00. What time is that?`,
      options: [`${hour - 12}:00 PM`, `${hour - 10}:00 PM`],
      correct: 0,
      explanation: `${hour} minus 12 is ${hour - 12}. The bus leaves at ${hour - 12}:00 PM.`,
    })),
  };
  setup([[threadRefA, makeThreadState(threadRefA.threadId, { sequences: [run] })]]);
  const entries = [
    message("Subtract 12 from hours 13 through 23.\nKeep the minutes.\nThe noon hour stays 12."),
    { ...card, tool: "run_sequence", recordId: run.id } as const,
  ];
  await using screen = await render(workspace(threadRefA, entries));
  await document.fonts.ready;
  const panel = screen.container.querySelector<HTMLElement>("[data-lesson-studio-panel]")!;
  const history = screen.getByRole("button", { name: "History" }).element();
  await expect.element(screen.getByRole("button", { name: "Jump to your work" })).toBeVisible();
  expect(history.getBoundingClientRect().right).toBeLessThanOrEqual(window.innerWidth);
  await userEvent.click(screen.getByRole("radio").first());
  const next = screen.getByRole("button", { name: "Next question" });
  await expect.element(next).toBeVisible();
  expect(next.element().getBoundingClientRect().bottom).toBeLessThanOrEqual(
    panel.getBoundingClientRect().bottom,
  );
  await userEvent.click(next);
  const prompt = screen.getByText("The bus leaves at 16:00. What time is that?");
  await expect.element(prompt).toBeVisible();
  expect(prompt.element().getBoundingClientRect().top).toBeGreaterThanOrEqual(
    panel.getBoundingClientRect().top,
  );
});

it("keeps Answer and I don't know above the composer without hiding the selected choice", async () => {
  const { innerWidth, innerHeight } = window;
  await page.viewport(390, 844);
  await using _viewport = { [Symbol.asyncDispose]: () => page.viewport(innerWidth, innerHeight) };
  const question = {
    ...openQuestion,
    id: "long-choices",
    allowMultiple: true,
    prompt: "How would you test the change?",
    options: [
      "Compare people who subscribed to the newsletter and those who did not.",
      "Compare weekly signups before and after the change.",
      "Ask the people who rewrote the page which version they prefer.",
      "Show the two versions at random, then compare signup rates.",
    ],
  };
  setup([[threadRefA, makeThreadState(threadRefA.threadId, { questions: [question] })]]);
  await using screen = await render(
    <div style={{ width: 357 }}>{workspace(threadRefA, [{ ...card, recordId: question.id }])}</div>,
  );
  await document.fonts.ready;
  const panel = screen.container.querySelector<HTMLElement>("[data-lesson-studio-panel]")!;
  const skip = screen.getByRole("button", { name: "I don't know yet" }).element();
  const answer = screen.getByRole("button", { name: "Answer", exact: true }).element();
  const canPress = (element: Element) => {
    const bounds = element.getBoundingClientRect();
    const center = document.elementFromPoint(
      bounds.left + bounds.width / 2,
      bounds.top + bounds.height / 2,
    );
    return element.contains(center);
  };
  expect(panel.scrollHeight).toBeGreaterThan(panel.clientHeight);
  expect(panel.scrollTop).toBe(0);
  expect(panel.getBoundingClientRect().bottom).toBeLessThanOrEqual(
    skip.getBoundingClientRect().top,
  );
  expect((answer as HTMLButtonElement).form).toBe(
    screen.container.querySelector("[data-waiting-card]"),
  );
  expect(canPress(skip)).toBe(true);
  const last = screen.getByRole("checkbox").last();
  last.element().scrollIntoView({ block: "end" });
  const before = last.element().getBoundingClientRect().height;
  await userEvent.click(last);
  await expect.element(last).toHaveAttribute("aria-checked", "true");
  await vi.waitFor(() => {
    expect(last.element().getBoundingClientRect().height).toBe(before);
    expect(last.element().getBoundingClientRect().bottom).toBeLessThanOrEqual(
      panel.getBoundingClientRect().bottom,
    );
    expect(canPress(answer)).toBe(true);
    expect(canPress(skip)).toBe(true);
  });
  await userEvent.keyboard("1");
  const first = screen.getByRole("checkbox").first();
  await expect.element(first).toHaveFocus();
  await vi.waitFor(() => expect(canPress(first.element())).toBe(true));
  const onSubmit = vi.fn((event: SubmitEvent) => {
    event.preventDefault();
    event.stopPropagation();
  });
  (answer as HTMLButtonElement).form!.addEventListener("submit", onSubmit, { once: true });
  await userEvent.click(screen.getByRole("button", { name: "Answer", exact: true }));
  expect(onSubmit).toHaveBeenCalledOnce();
  expect(onSubmit.mock.calls[0]?.[0].submitter).toBe(answer);
});

it("opens a session on its waiting card: Current step, the card brought up and focused, its idea unnamed until answered", async () => {
  const state = makeThreadState(threadRefA.threadId, {
    questions: [openQuestion],
    plan: samplePlan,
    currentNodeId: "n2",
  });
  setup([[threadRefA, state]]);
  // What a session offers as it opens; the learner's first key or click ends the offer.
  offerFirstFocus(threadRefA.threadId);
  using _offer = { [Symbol.dispose]: withdrawFirstFocus };
  const entries = [
    message("Read this paragraph.\n\n".repeat(40)),
    card,
    // A record after the card, such as a changed plan, used to open the session on History.
    { ...card, id: "plan", tool: "set_plan", recordId: null } as const,
  ];
  await using screen = await render(workspace(threadRefA, entries));

  await expect
    .element(screen.getByRole("button", { name: "Current step" }))
    .toHaveAttribute("aria-pressed", "true");
  await expect.element(screen.getByRole("radio").first()).toHaveFocus();
  const step = screen.container.querySelector<HTMLElement>('[data-lesson-studio-panel="active"]')!;
  const firstPick = screen.getByRole("radio").first().element().getBoundingClientRect();
  expect(firstPick.top).toBeGreaterThanOrEqual(step.getBoundingClientRect().top);
  expect(firstPick.bottom).toBeLessThanOrEqual(step.getBoundingClientRect().bottom);
  expect(step.textContent?.match(/Read this paragraph/g)).toHaveLength(3);
  // A prediction's step title is its answer in a line.
  expect(step.textContent).toContain("Step 2");
  expect(step.textContent).not.toContain("Linear combinations");

  const answered = {
    ...openQuestion,
    status: "answered" as const,
    answer: { selectedOptions: [0], dontKnow: false, correct: true, answeredAt: at },
    reveal: { correctOptions: [0], modelAnswer: null, explanation: null },
  };
  setup([[threadRefA, { ...state, questions: [answered] }]]);
  await screen.rerender(workspace(threadRefA, entries));
  await expect.element(screen.getByText("Step 2 · Linear combinations")).toBeVisible();
});

it("keeps an answer draft through history, help and interruptions until the answer is recorded", async () => {
  const recall = {
    ...openQuestion,
    purpose: "check" as const,
    format: "recall" as const,
    options: [],
  };
  const state = makeThreadState(threadRefA.threadId, {
    questions: [answeredCheck, recall],
    plan: samplePlan,
    currentNodeId: "n2",
  });
  setup([
    [threadRefA, state],
    [
      threadRefB,
      makeThreadState(threadRefB.threadId, {
        questions: [
          {
            ...answeredCheck,
            threadId: threadRefB.threadId,
            planNodeId: recall.planNodeId,
            format: "recall",
            options: [],
          },
          { ...recall, threadId: threadRefB.threadId },
        ],
      }),
    ],
  ]);
  const entries = [message("One combination can reach it."), card];
  await using screen = await render(workspace(threadRefA, entries));
  const explanation = screen.getByText("One combination can reach it.");
  await expect.element(explanation).toBeVisible();
  const answer = screen.getByRole("textbox", { name: "Your answer" });
  await userEvent.type(answer, "My draft");
  await screen.rerender(workspace(threadRefB, entries));
  await expect.element(answer).toHaveValue("");
  await expect.element(explanation).not.toBeInTheDocument();
  await userEvent.type(answer, "Another draft");
  await screen.getByRole("button", { name: "Show feedback" }).click();
  await expect.element(explanation).toBeVisible();
  await expect.element(answer).toHaveValue("Another draft");
  await screen.rerender(workspace(threadRefA, entries));
  await expect.element(answer).toHaveValue("My draft");
  await userEvent.click(screen.getByRole("button", { name: "History" }));
  await expect
    .element(screen.getByRole("button", { name: "Return to current step" }))
    .toBeVisible();
  const current = screen.getByRole("button", { name: "Current step" });
  await userEvent.click(current);
  await expect.element(answer).toHaveValue("My draft");
  const field = answer.element();
  await screen.getByRole("button", { name: "Hide explanation" }).click();
  await expect.element(explanation).not.toBeInTheDocument();
  expect(answer.element()).toBe(field);
  await expect.element(answer).toHaveValue("My draft");
  const helpRun = RunId.make("help");
  const help = [
    ...entries,
    message("Can you clarify?", helpRun, "user"),
    message("Think of a line.", helpRun),
  ];
  await screen.rerender(
    workspace(threadRefA, help, {
      isWorking: true,
      runningRunId: helpRun,
      footer: <span>One queued</span>,
    }),
  );
  await expect.element(current).toHaveAttribute("aria-pressed", "true");
  await expect.element(answer).toHaveValue("My draft");
  await expect.element(screen.getByText("One queued")).toBeVisible();
  await expect.element(screen.getByText("Think of a line.")).toBeVisible();
  await screen.rerender(workspace(threadRefA, help));
  await userEvent.click(current);
  await expect.element(screen.getByText("Think of a line.")).toBeVisible();
  await expect.element(answer).toHaveValue("My draft");
  const answerField = answer.element();
  const cited = {
    key: "citation-1",
    citation: {
      ...threadRefA,
      version: 1,
      messageId: MessageId.make("Think of a line."),
      text: "line",
      start: 11,
      end: 15,
      prefix: "Think of a ",
      suffix: ".",
    },
  } as const;
  await screen.rerender(workspace(threadRefA, help, { citationRequest: cited }));
  await expect.element(answerField).not.toBeVisible();
  const followup = [...help, message("A second question", RunId.make("clarify"), "user")];
  await screen.rerender(workspace(threadRefA, followup, { citationRequest: cited }));
  await expect.element(answerField).toBeVisible();
  await screen.rerender(
    workspace(threadRefA, help, { citationRequest: { ...cited, key: "citation-2" } }),
  );
  await expect.element(answerField).not.toBeVisible();
  await userEvent.click(current);
  await expect.element(answer).toHaveValue("My draft");
  for (const patch of [
    { awaitingUser: "input" },
    { awaitingUser: "approval" },
    { findOpen: true },
  ] as const) {
    await screen.rerender(workspace(threadRefA, help, patch));
    await expect.element(answerField).not.toBeVisible();
    await screen.rerender(workspace(threadRefA, help));
    await userEvent.click(current);
    await expect.element(answer).toHaveValue("My draft");
  }
  const recent = help.slice(1);
  await screen.rerender(
    workspace(threadRefA, recent, {
      isWorking: true,
      runningRunId: helpRun,
      historyControls: {
        hasMoreHistory: true,
        loading: false,
        onLoadEarlier: vi.fn(),
        error: null,
      },
    }),
  );
  await screen.rerender(workspace(threadRefA, help));
  await expect.element(answer).toHaveValue("My draft");
  const graded = [
    ...help,
    message(learningAnswerMessageHeader(recall.id), RunId.make("grade"), "user"),
    message("Feedback", RunId.make("grade")),
  ];
  await screen.rerender(
    workspace(threadRefA, graded, { isWorking: true, runningRunId: RunId.make("grade") }),
  );
  // While the learning record catches up, the old form holds its place but cannot submit again.
  expect(answerField.checkVisibility()).toBe(true);
  expect(answerField.closest("[inert][aria-busy=true]")).not.toBeNull();
  await expect.element(screen.getByText("Recording your answer…")).toBeVisible();
  expect(screen.container.textContent).not.toContain(learningAnswerMessageHeader(recall.id));
  setup([[threadRefA, { ...state, questions: [{ ...answeredCheck, id: recall.id }] }]]);
  await screen.rerender(workspace(threadRefA, graded));
  await expect.element(screen.getByText("Feedback")).toBeVisible();
  await expect.element(screen.getByText(answeredCheck.prompt)).toBeVisible();
  await expect.element(current).toHaveAttribute("aria-pressed", "true");
  await expect.element(answerField).not.toBeInTheDocument();
  await screen.rerender(
    workspace(threadRefA, [...graded, message("Let's move on", RunId.make("later"), "user")]),
  );
  await expect.element(current).not.toBeInTheDocument();
  setup([[threadRefB, makeThreadState(threadRefB.threadId)]]);
  await screen.rerender(workspace(threadRefB, [message("No lesson yet")]));
  await expect.element(screen.getByText("No lesson yet")).toBeVisible();
  expect(screen.container.querySelector("[data-lesson-studio-stage]")).toBeNull();
});

it("keeps the submitted work and its verdict together even when the answer precedes its tutor turn", async () => {
  const step = { ...card, tool: "pose_problem", recordId: openProblem.id } as const;
  const entries = [
    message("A separate turn", RunId.make("old")),
    message("Look at the ratio."),
    step,
  ];
  const setProblem = (problem: LearningProblemView) =>
    setup([[threadRefB, makeThreadState(threadRefB.threadId, { problems: [problem] })]]);
  const newCase = { ...openProblem, targets: [] };
  setProblem(newCase);
  await using screen = await render(workspace(threadRefB, entries));
  const region = screen.getByRole("region", { name: "Current step" });
  const cardNode = screen.container.querySelector("[data-problem]");
  await expect.element(region.getByText("Look at the ratio.")).toBeVisible();
  expect(screen.container.querySelector("[data-problem]")).toBe(cardNode);
  const submitted = {
    ...newCase,
    status: "submitted",
    attempt: { text: "Two copies", gaveUp: false, submittedAt: at },
  } as const;
  setProblem(submitted);
  await screen.rerender(workspace(threadRefB, entries));
  await expect.element(region.getByText("Two copies")).toBeVisible();
  const grade = RunId.make("grade");
  const grading = [
    ...entries,
    message(learningSolutionMessageHeader(openProblem.id), grade, "user"),
  ];
  await screen.rerender(workspace(threadRefB, grading, { isWorking: true, runningRunId: grade }));
  expect(screen.container.querySelector("[data-problem]")).toBe(cardNode);
  const later = screen.getByRole("link", { name: "Check later" });
  await expect.element(later).toHaveAttribute("href", "/");
  setProblem({
    ...submitted,
    status: "concluded",
    conclusion: {
      outcome: "solved",
      verdict: "The factor is right.",
      retest: false,
      concludedAt: at,
    },
  });
  await screen.rerender(workspace(threadRefB, grading, { isWorking: true, runningRunId: grade }));
  await expect.element(later).not.toBeInTheDocument();
  const applied = region.getByRole("region", { name: "Applied independently" });
  const resultNode = applied.element();
  const home = applied.getByRole("link", { name: "Back home" });
  const homeTop = home.element().getBoundingClientRect().top;
  await expect.element(applied.getByText("The factor is right.")).toBeVisible();
  await expect.element(applied.getByRole("button", { name: "Copy takeaway" })).toBeDisabled();
  await screen.rerender(
    workspace(threadRefB, [...grading, message("Try another vector.", grade)], {
      onSendAppMessage: vi.fn(),
    }),
  );
  await expect.element(region.getByText("The factor is right.")).toBeVisible();
  await expect.element(region.getByText("Try another vector.")).toBeVisible();
  expect(applied.element()).toBe(resultNode);
  expect(home.element().getBoundingClientRect().top).toBe(homeTop);
  await expect.element(applied.getByRole("button", { name: "Copy takeaway" })).toBeEnabled();
  await expect.element(applied.getByRole("button", { name: "Try another" })).toBeVisible();
  await userEvent.click(applied.getByText("See your solution"));
  await expect.element(applied.getByText("Two copies")).toBeVisible();
  const solution = applied.element().querySelector("details")!;
  expect(solution.textContent!.indexOf("Two copies")).toBeLessThan(
    solution.textContent!.indexOf(openProblem.statement),
  );
  expect(screen.container.textContent).not.toContain(learningSolutionMessageHeader(openProblem.id));
  await screen.getByRole("button", { name: "History" }).click();
  await expect.element(screen.getByText("The factor is right.")).toBeVisible();
  expect(screen.container.querySelectorAll("[data-problem]")).toHaveLength(1);
});

it("closes a clean linked run with an optional retry and its saved review, without a follow-up task", async () => {
  const beats = ["line", "ray", "plane"].map((shape) => ({
    kind: "choice" as const,
    prompt: `Does a line span a ${shape}?`,
    options: ["Yes", "No"],
    correct: shape === "line" ? 0 : 1,
    explanation: `Check every point on the ${shape}.`,
  }));
  const sequence: LearningSequenceView = {
    ...openSequence,
    beats,
    status: "completed",
    completedAt: at,
    results: beats.map((beat, beatIndex) => ({
      beatIndex,
      passed: true,
      response: beat.options[beat.correct]!,
      attempts: 1,
      durationMs: 120,
    })),
  };
  setup([
    [
      threadRefA,
      makeThreadState(threadRefA.threadId, {
        sequences: [sequence],
        plan: samplePlan,
        currentNodeId: "n2",
      }),
    ],
  ]);
  const grade = RunId.make("sequence-grade");
  const entries = [
    { ...card, tool: "run_sequence", recordId: sequence.id } as const,
    message(learningSequenceMessageHeader(sequence.id), grade, "user"),
    message("Check which directions are reachable.", grade),
    message("", grade),
  ];
  const send = vi.fn().mockResolvedValue(undefined);
  await using screen = await render(workspace(threadRefA, entries, { onSendAppMessage: send }));
  const applied = screen.getByRole("region", { name: "Applied independently" });
  await expect.element(applied.getByText("Step verified")).toBeVisible();
  await expect.element(applied.getByRole("heading", { name: "Linear combinations" })).toBeVisible();
  await expect.element(applied.getByText("3 of 3 right")).toBeVisible();
  await expect.element(applied.getByText("Check which directions are reachable.")).toBeVisible();
  await expect
    .element(applied.getByRole("link", { name: "Back home" }))
    .toHaveAttribute("href", "/");
  await expect.element(screen.getByText("Try using it")).not.toBeInTheDocument();
  await userEvent.click(applied.getByRole("button", { name: "Review questions (3)" }));
  await expect.element(applied.getByText("Does a line span a plane?")).toBeVisible();
  expect(send).not.toHaveBeenCalled();
  await userEvent.click(applied.getByRole("button", { name: "Try another" }));
  expect(send).toHaveBeenCalledOnce();
});

it("gives sequence shortcuts only to the visible step and keeps its place across views", async () => {
  const twoBeats: LearningSequenceView = {
    ...openSequence,
    beats: [
      ...openSequence.beats,
      {
        kind: "choice",
        prompt: "Can two parallel vectors span a plane?",
        options: ["Yes", "No"],
        correct: 1,
        explanation: "Parallel vectors stay on one line.",
      },
    ],
  };
  const state = makeThreadState(threadRefA.threadId, { sequences: [twoBeats] });
  setup([
    [threadRefA, state],
    [threadRefB, makeThreadState(threadRefB.threadId, { problems: [openProblem] })],
  ]);
  expect(waitingCard(state)).toBe("question");
  const sequence = [{ ...card, tool: "run_sequence", recordId: openSequence.id }] as const;
  await using screen = await render(workspace(threadRefA, sequence));
  const history = screen.getByRole("button", { name: "History" });
  await userEvent.click(history);
  await userEvent.keyboard("1");
  await userEvent.click(screen.getByRole("button", { name: "Current step" }));
  expect(screen.container.querySelectorAll("[aria-label^='Practice:']")).toHaveLength(1);
  // A dialog over the step keeps its keys.
  const dialog = document.createElement("div");
  dialog.setAttribute("role", "dialog");
  dialog.tabIndex = -1;
  document.body.append(dialog);
  dialog.focus();
  await userEvent.keyboard("1");
  dialog.remove();
  expect(screen.container.textContent).not.toContain("One vector only spans a line.");
  await userEvent.keyboard("2");
  await expect.element(screen.getByText("One vector only spans a line.")).toBeVisible();
  await userEvent.keyboard("{Enter}");
  await expect.element(screen.getByText("Can two parallel vectors span a plane?")).toBeVisible();
  // The next question takes focus as the first did, so its keys keep working.
  await expect.element(screen.getByRole("radio").first()).toHaveFocus();
  await userEvent.click(history);
  await screen.rerender(
    workspace(threadRefB, [{ ...card, tool: "pose_problem", recordId: openProblem.id }]),
  );
  await expect.element(screen.getByText(openProblem.statement)).toBeVisible();
  await screen.rerender(workspace(threadRefA, sequence));
  await expect
    .element(screen.getByRole("button", { name: "Return to current step" }))
    .toBeVisible();
  await userEvent.click(screen.getByRole("button", { name: "Current step" }));
  await expect.element(screen.getByText("Can two parallel vectors span a plane?")).toBeVisible();
  await expect.element(screen.getByText(/Question 2 of 2/)).toBeVisible();
});

it("keeps one opening while the tutor streams, then shows one exercise", async () => {
  setup([[threadRefA, makeThreadState(threadRefA.threadId)]]);
  const start = message(learningSessionStartMessage("I want to understand vectors"), runId, "user");
  const lead = message("A direction matters more than the length.");
  await using screen = await render(
    workspace(threadRefA, [start, lead], {
      isWorking: true,
      runningRunId: runId,
    }),
  );
  await expect.element(screen.getByText("A direction matters more than the length.")).toBeVisible();
  await expect.element(screen.getByText("Preparing practice…")).toBeVisible();
  expect(screen.container.textContent).not.toContain("[Session start]");
  setup([[threadRefA, makeThreadState(threadRefA.threadId, { questions: [openQuestion] })]]);
  await screen.rerender(workspace(threadRefA, [start, lead, card]));
  await expect.element(screen.getByRole("radiogroup")).toBeVisible();
  expect(screen.container.textContent).not.toContain("Preparing practice");
  expect(screen.container.querySelector('[aria-current="step"]')?.textContent).toBe("Practice");
});

it("limits a split reply to three lines and keeps the full transcript accessible", async () => {
  setup([[threadRefA, makeThreadState(threadRefA.threadId, { questions: [openQuestion] })]]);
  const start = message(learningSessionStartMessage("Vectors"), runId, "user");
  const first = message("A vector has direction.\nIts length can change.");
  const last = {
    ...message("Scale by the same factor.\nExtra explanation.", runId),
    id: "second-intro",
  };
  await using screen = await render(
    workspace(threadRefA, [start, first, last, message("Extra explanation. And more."), card]),
  );
  expect(screen.container.textContent).toContain("Scale by the same factor.");
  expect(screen.container.textContent).not.toContain("Extra explanation.");
  await userEvent.click(screen.getByRole("button", { name: "Full reply in History" }));
  await expect
    .element(screen.getByRole("button", { name: "Return to current step" }))
    .toBeVisible();
});

it("offers the original opening again only after sign-in, with an explicit click", async () => {
  setup([[threadRefA, makeThreadState(threadRefA.threadId, { awaitingFirstExercise: true })]]);
  const original = learningSessionStartMessage("I want to understand data");
  const entries = [message(original, runId, "user")];
  const send = vi.fn().mockResolvedValue(undefined);
  const failed = {
    latestRun: { runId, status: "failed" as const, startedAt: at, completedAt: at },
    onSendAppMessage: send,
  };
  await using screen = await render(workspace(threadRefA, entries, failed));
  const retry = screen.getByRole("button", { name: "Retry lesson" });
  await expect.element(retry).not.toBeInTheDocument();
  await screen.rerender(workspace(threadRefA, entries, { ...failed, retryAfterSignIn: true }));
  await expect.element(retry).toBeVisible();
  expect(screen.container.textContent).not.toContain("[Session start]");
  expect(send).not.toHaveBeenCalled();
  await userEvent.click(retry);
  expect(send).toHaveBeenCalledExactlyOnceWith(original);
  await screen.rerender(
    workspace(threadRefA, [...entries, message("I think the rate falls", runId, "user")], {
      ...failed,
      retryAfterSignIn: true,
    }),
  );
  await expect.element(retry).not.toBeInTheDocument();
  expect(send).toHaveBeenCalledTimes(1);
});

it("rescues a review that ended without an exercise, keeping one copy of its introduction", async () => {
  setup([[threadRefA, makeThreadState(threadRefA.threadId, { awaitingFirstExercise: true })]]);
  const request = message(learningSessionStartMessage("Review the listed idea."), runId, "user");
  const lead = message("Let’s compare two discounts.");
  const send = vi.fn().mockRejectedValueOnce(new Error("offline")).mockResolvedValue(undefined);
  await using screen = await render(
    workspace(threadRefA, [request, lead, { ...lead, id: "repeated" }], { onSendAppMessage: send }),
  );
  await expect.element(screen.getByText("Let’s compare two discounts.")).toBeVisible();
  expect(screen.container.textContent).not.toContain("[Session start]");
  expect(send).not.toHaveBeenCalled();
  await userEvent.click(screen.getByRole("button", { name: "History" }));
  await userEvent.click(screen.getByRole("button", { name: "Back to lesson" }));
  const tryIt = screen.getByRole("button", { name: "Start practice" });
  await userEvent.click(tryIt);
  await expect.element(screen.getByRole("alert")).toBeVisible();
  await userEvent.click(tryIt);
  expect(send).toHaveBeenCalledTimes(2);
  expect(send).toHaveBeenLastCalledWith(
    "Teach the rule briefly and give me three quick taps to practice it.",
  );
});
it("keeps the handoff from review about a fresh application, without showing tutor instructions", async () => {
  setup([[threadRefA, makeThreadState(threadRefA.threadId)]]);
  const text = buildPracticeMessage(
    [{ id: "idea-42", name: "Quarters", statement: "Divide by four" }],
    "apply",
  );
  const start = message(learningSessionStartMessage(text), runId, "user");
  await using screen = await render(
    workspace(threadRefA, [start], { isWorking: true, runningRunId: runId }),
  );
  await expect.element(screen.getByText("Preparing a new situation…")).toBeVisible();
  expect(screen.container.textContent).not.toMatch(/first try|idea-42|pose_problem/);
});

it("shows the rule while a missed review is preparing practice", async () => {
  const text = buildPracticeMessage(
    [{ id: "idea-42", name: "Quarters", statement: "Divide by four" }],
    "repair",
  );
  const start = message(learningSessionStartMessage(text), runId, "user");
  const example = message("25% is one quarter. $\\$80 \\div 4 = \\$20$ saved.");
  setup([[threadRefA, makeThreadState(threadRefA.threadId, { awaitingFirstExercise: true })]]);
  const working = { isWorking: true, runningRunId: runId };
  await using screen = await render(workspace(threadRefA, [start], working));
  await expect.element(screen.getByText("Preparing a quick explanation…")).toBeVisible();
  await screen.rerender(workspace(threadRefA, [start, example], working));
  await expect.element(screen.getByText("Preparing practice…")).toBeVisible();
  await expect.element(screen.getByText("25% is one quarter. $80 ÷ 4 = $20 saved.")).toBeVisible();
  expect(screen.container.textContent).not.toMatch(/\\div|ask_question|idea-42/);
  setup([
    [
      threadRefA,
      makeThreadState(threadRefA.threadId, {
        questions: [{ ...openQuestion, planNodeId: null }],
      }),
    ],
  ]);
  await screen.rerender(workspace(threadRefA, [start, example, card]));
  await expect.element(screen.getByRole("radio").first()).toBeVisible();
  expect(screen.container.textContent).not.toContain("Preparing practice");
  expect(screen.container.textContent?.match(/25% is one quarter/g)).toHaveLength(1);
});

it("leaves the worked example one click away when the next question already holds its own frame", async () => {
  const solved = { ...answeredCheck, purpose: "measure" as const, id: "initial" };
  const next = { ...openQuestion, purpose: "predict" as const, id: "predict" };
  const grade = RunId.make("next-case");
  setup([[threadRefA, makeThreadState(threadRefA.threadId, { questions: [solved, next] })]]);
  await using screen = await render(
    workspace(threadRefA, [
      { ...card, recordId: solved.id },
      message(learningAnswerMessageHeader(solved.id), grade, "user"),
      message("Four quarters make a whole.", grade),
      { ...card, id: "predict", recordId: next.id, runId: grade },
    ]),
  );
  const walkthrough = screen.getByText("Four quarters make a whole.");
  await expect.element(walkthrough).not.toBeVisible();
  await expect.element(screen.getByRole("radio").first()).toBeVisible();
  await userEvent.click(screen.getByText("Review your answer"));
  await expect.element(walkthrough).toBeVisible();
  expect(screen.container.querySelectorAll("[data-waiting-card]")).toHaveLength(1);
});

it("keeps a guided try in reach when a phone lesson stops at an explanation after I don't know", async () => {
  const { innerWidth, innerHeight } = window;
  await page.viewport(390, 844);
  await using _viewport = { [Symbol.asyncDispose]: () => page.viewport(innerWidth, innerHeight) };
  const unsure = {
    ...answeredCheck,
    purpose: "measure" as const,
    answer: { ...answeredCheck.answer!, selectedOptions: [], dontKnow: true, correct: false },
    reveal: { ...answeredCheck.reveal!, explanation: "Both coordinates must be zero." },
  };
  setup([[threadRefA, makeThreadState(threadRefA.threadId, { questions: [unsure] })]]);
  const grade = RunId.make("help");
  const entries = [
    { ...card, recordId: unsure.id },
    message(learningAnswerMessageHeader(unsure.id), grade, "user"),
    message("Start by finding the origin. ".repeat(30), grade),
  ];
  const send = vi.fn().mockResolvedValue(undefined);
  await using screen = await render(workspace(threadRefA, entries, { onSendAppMessage: send }));
  const panel = screen.container.querySelector<HTMLElement>("[data-lesson-studio-panel]")!;
  const help = screen.getByRole("button", { name: "Try with help" });
  await expect.element(help).toBeVisible();
  expect(panel.scrollHeight).toBeGreaterThan(panel.clientHeight);
  expect(panel.scrollTop).toBe(0);
  const box = help.element().getBoundingClientRect();
  expect(panel.getBoundingClientRect().bottom).toBeLessThanOrEqual(box.top);
  expect(
    help
      .element()
      .contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2)),
  ).toBe(true);
  expect(send).not.toHaveBeenCalled();
  await userEvent.click(help);
  expect(send).toHaveBeenCalledOnce();
  expect(send).toHaveBeenCalledWith(expect.stringContaining("quick taps"));
  const next = RunId.make("show-example");
  await screen.rerender(
    workspace(threadRefA, [...entries, message(send.mock.calls[0]![0], next, "user")], {
      isWorking: true,
      runningRunId: next,
      onSendAppMessage: send,
    }),
  );
  await expect.element(screen.getByText("Preparing a quick explanation…")).toBeVisible();
  await expect.element(help).not.toBeInTheDocument();
  // Even another text-only turn can be longer than the available phone screen.
  await screen.rerender(
    workspace(
      threadRefA,
      [
        ...entries,
        message(send.mock.calls[0]![0], next, "user"),
        message("Step through the comparison. ".repeat(55), next),
      ],
      { onSendAppMessage: send },
    ),
  );
  const practice = screen.getByRole("button", { name: "Try using it" });
  await expect.element(practice).toBeVisible();
  const rect = practice.element().getBoundingClientRect();
  expect(
    practice
      .element()
      .contains(document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2)),
  ).toBe(true);
  expect(send).toHaveBeenCalledOnce();
});

it("restores the correction after a restart and keeps it available when a new situation arrives", async () => {
  const { innerWidth, innerHeight } = window;
  await page.viewport(1280, 800);
  await using _viewport = { [Symbol.asyncDispose]: () => page.viewport(innerWidth, innerHeight) };
  const answered = {
    ...answeredCheck,
    purpose: "measure" as const,
    answer: { ...answeredCheck.answer!, selectedOptions: [1], correct: false },
    reveal: { ...answeredCheck.reveal!, explanation: "Both coordinates must be zero." },
  };
  const state = makeThreadState(threadRefA.threadId, { questions: [answered] });
  setup([[threadRefA, state]]);
  const grade = RunId.make("grade");
  const entries = [
    { ...card, recordId: answered.id },
    message(learningAnswerMessageHeader(answered.id), grade, "user"),
    { ...card, id: "plan", tool: "set_plan", runId: grade, recordId: null } as const,
    message("The origin has no displacement.", grade),
  ];
  const send = vi.fn().mockRejectedValueOnce(new Error("offline")).mockResolvedValue(undefined);
  await using screen = await render(workspace(threadRefA, entries, { onSendAppMessage: send }));
  const active = screen.getByRole("region", { name: "Current step" });
  await expect.element(active.getByText("Both coordinates must be zero.")).toBeVisible();
  await expect.element(active.getByText("The origin has no displacement.")).toBeVisible();
  await expect.element(active.getByText("(1, 0)")).toBeVisible();
  const practice = active.getByRole("button", { name: "Try using it" });
  await userEvent.click(practice);
  await expect.element(active.getByRole("alert")).toMatchTextContent("Try again");
  await userEvent.click(practice);
  expect(send).toHaveBeenCalledTimes(2);
  const next = RunId.make("practice");
  await screen.rerender(
    workspace(threadRefA, [...entries, message(send.mock.calls[1]![0], next, "user")], {
      isWorking: true,
      runningRunId: next,
      onSendAppMessage: send,
    }),
  );
  await expect.element(screen.getByText("Preparing a new situation…")).toBeVisible();
  expect(screen.container.textContent).not.toContain(learningAnswerMessageHeader(answered.id));
  setup([
    [threadRefA, { ...state, problems: [{ ...openProblem, threadId: threadRefA.threadId }] }],
  ]);
  await screen.rerender(
    workspace(threadRefA, [
      ...entries,
      { ...card, id: "apply", tool: "pose_problem", recordId: openProblem.id, runId: grade },
    ]),
  );
  await expect.element(active.getByText(openProblem.statement)).toBeVisible();
  expect(screen.container.querySelector('[aria-current="step"]')?.textContent).toBe("Practice");
  await userEvent.click(active.getByText("Review your answer"));
  await expect.element(active.getByText("Both coordinates must be zero.")).toBeVisible();
  expect(screen.container.querySelectorAll("[data-waiting-card]")).toHaveLength(1);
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
