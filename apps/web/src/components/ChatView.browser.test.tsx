import { createMemoryHistory } from "@tanstack/react-router";
import { scopeProjectRef, scopeThreadRef } from "@aprende/client-runtime/environment";
import { RunId, ThreadId, type LearningQuestionView } from "@aprende/contracts";
import { DEFAULT_CLIENT_SETTINGS } from "@aprende/contracts/settings";
import type * as Context from "effect/Context";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import { AppRoot } from "~/AppRoot";
// The route loads ChatView lazily, and its first transform (React Compiler over ~4k lines)
// takes 6-11s; importing it here keeps that out of the test's timeout.
import "~/components/ChatView";
import "~/index.css";
import { DraftId, useComposerDraftStore } from "~/composerDraftStore";
import { __setClientSettingsForTests } from "~/hooks/useSettings";
import { selectActiveRightPanelSurface, useRightPanelStore } from "~/rightPanelStore";
import { getRouter } from "~/router";
import {
  ENVIRONMENT_ID,
  PROJECT_ID,
  installFakeEnvironment,
  learningCardItem,
  pushLearning,
  run,
  threadWithHistory,
  userItem,
  type FakeDriver,
  type FakeThread,
} from "../../test/fakeEnvironment";
import { render } from "../../test/render";

// The socket is the only fake layer; see test/appScenarios.renders.tsx.
vi.mock("../../../../packages/client-runtime/src/connection/driver.ts", async (importOriginal) => {
  const [actual, { fakeDriver }, Layer] = await Promise.all([
    importOriginal<{ readonly ConnectionDriver: Context.Key<unknown, FakeDriver> }>(),
    import("../../test/fakeEnvironment"),
    import("effect/Layer"),
  ]);
  return { ...actual, layer: Layer.succeed(actual.ConnectionDriver, fakeDriver) };
});

vi.mock(import("~/rpc/requestLatencyState"), async (original) => ({
  ...(await original()),
  trackRpcRequestSent: () => {},
}));

it("a new draft does not load its reserved thread before the server lists it", async () => {
  using _environment = installFakeEnvironment([]);
  using fetchSpy = vi.spyOn(globalThis, "fetch");
  __setClientSettingsForTests({
    ...DEFAULT_CLIENT_SETTINGS,
    onboardingCompletedAt: "2026-01-01T00:00:00.000Z",
  });
  const draftId = DraftId.make("draft-27443");
  const threadId = ThreadId.make("thread-27443");
  useComposerDraftStore
    .getState()
    .setProjectDraftThreadId(scopeProjectRef(ENVIRONMENT_ID, PROJECT_ID), draftId, { threadId });

  const router = getRouter(createMemoryHistory({ initialEntries: [`/draft/${draftId}`] }));
  await router.load();
  await using _app = await render(<AppRoot router={router} />, {
    // AppRoot brings its own router.
    router: false,
  });
  await expect.element(page.getByTestId("composer-editor")).toBeVisible();
  // The shell snapshot has arrived once the sidebar lists the project, so the connection is up.
  await expect.element(page.getByText("render", { exact: true }).first()).toBeVisible();

  const threadRequests = fetchSpy.mock.calls
    .map(([input]) => String(input instanceof Request ? input.url : input))
    .filter((url) => url.includes(`/api/orchestration/threads/${threadId}/`));
  // A 404 here marks the thread deleted, and the view never loads it once the send creates it.
  expect(threadRequests).toEqual([]);
});

/** A lesson whose tutor asked a question, open or already answered, after `history` turns. */
function lessonThread(status: "open" | "answered", name: string = status, history = 0): FakeThread {
  const before = threadWithHistory(`lesson-${name}`, history);
  const id = before.id;
  const runId = RunId.make(`lesson-${name}-run`);
  const question: LearningQuestionView = {
    id: "q-1",
    threadId: id,
    purpose: "measure",
    format: "choice",
    prompt: "What does an edge mean?",
    options: ["A must come before B", "They are unrelated"],
    allowMultiple: false,
    planNodeId: null,
    status,
    createdAt: "2026-03-17T19:12:28.000Z",
    answer:
      status === "open"
        ? null
        : {
            selectedOptions: [0],
            dontKnow: false,
            correct: true,
            answeredAt: "2026-03-17T19:12:28.000Z",
          },
    reveal: null,
  };
  return {
    id,
    title: "Graphs",
    runs: [...before.runs, run(id, runId, history + 1, `${id}-user`)],
    items: [
      ...before.items,
      userItem(id, runId, `${id}-user`, history * 2, "Teach me graphs."),
      learningCardItem(id, runId, `${id}-card`, history * 2 + 1, {
        tool: "ask_question",
        questionId: "q-1",
      }),
    ],
    learning: {
      threadId: id,
      phase: "measure",
      questions: [question],
      problems: [],
      assessment: null,
      plan: null,
      currentNodeId: null,
      topic: null,
      proposals: [],
      ideas: [],
    },
  };
}

it.each(["open", "answered"] as const)(
  "opening a lesson with an %s question focuses where the learner answers",
  async (status) => {
    await using _viewport = await desktopViewport();
    const thread = lessonThread(status);
    using _environment = installFakeEnvironment([thread]);
    __setClientSettingsForTests({
      ...DEFAULT_CLIENT_SETTINGS,
      onboardingCompletedAt: "2026-01-01T00:00:00.000Z",
    });
    const router = getRouter(
      createMemoryHistory({ initialEntries: [`/${ENVIRONMENT_ID}/${thread.id}`] }),
    );
    await router.load();
    await using _app = await render(<AppRoot router={router} />, {
      // AppRoot brings its own router.
      router: false,
    });
    const composer = page.getByTestId("composer-editor");
    await expect.element(page.getByText("What does an edge mean?")).toBeVisible();
    if (status === "answered") {
      await expect.element(composer).toHaveFocus();
      await expect
        .element(composer)
        .toHaveAttribute("aria-placeholder", "What do you want to understand?");
      return;
    }
    await expect.element(page.getByRole("radio", { name: /A must come before B/ })).toHaveFocus();
    await expect
      .element(composer)
      .toHaveAttribute("aria-placeholder", "Stuck? Ask about this question…");
    // Stepped back, not shut: the learner can still ask something.
    await userEvent.click(composer);
    await userEvent.keyboard("Why?");
    await expect.element(composer).toHaveTextContent("Why?");
  },
);

/** Desktop width: the right panel sits beside the conversation and window focus is managed. */
async function desktopViewport(): Promise<AsyncDisposable> {
  const { innerWidth, innerHeight } = window;
  await page.viewport(1400, 900);
  return { [Symbol.asyncDispose]: () => page.viewport(innerWidth, innerHeight) };
}

it("returning to the window focuses the waiting card, or the composer when it holds a draft", async () => {
  await using _viewport = await desktopViewport();
  const thread = lessonThread("open", "return");
  using _environment = installFakeEnvironment([thread]);
  __setClientSettingsForTests({
    ...DEFAULT_CLIENT_SETTINGS,
    onboardingCompletedAt: "2026-01-01T00:00:00.000Z",
  });
  const router = getRouter(
    createMemoryHistory({ initialEntries: [`/${ENVIRONMENT_ID}/${thread.id}`] }),
  );
  await router.load();
  await using _app = await render(<AppRoot router={router} />, {
    // AppRoot brings its own router.
    router: false,
  });
  const composer = page.getByTestId("composer-editor");
  const answer = page.getByRole("radio", { name: /A must come before B/ });
  const leaveAndReturn = () => {
    (document.activeElement as HTMLElement).blur();
    window.dispatchEvent(new Event("focus"));
  };
  await expect.element(answer).toHaveFocus();
  leaveAndReturn();
  await expect.element(answer).toHaveFocus();

  await userEvent.click(composer);
  await userEvent.keyboard("Why?");
  leaveAndReturn();
  await expect.element(composer).toHaveFocus();
});

it.each([
  { learner: "has done nothing", focus: "the card" },
  { learner: "pressed a key that types nothing", focus: "the composer" },
  { learner: "left a draft earlier", focus: "the composer" },
] as const)(
  "a card that scrolls into view after a lesson opens gives first focus to $focus when the learner $learner",
  async ({ learner, focus }) => {
    await using _viewport = await desktopViewport();
    const fixture = lessonThread("open", `late-${learner.replaceAll(" ", "-")}`, 12);
    const learning = fixture.learning!;
    // The record arrives after the timeline has opened at its end, as it does over a real socket.
    const thread = { ...fixture, learning: { ...learning, questions: [] } };
    using _environment = installFakeEnvironment([thread]);
    if (learner === "left a draft earlier")
      useComposerDraftStore.getState().setPrompt(scopeThreadRef(ENVIRONMENT_ID, thread.id), "Why?");
    __setClientSettingsForTests({
      ...DEFAULT_CLIENT_SETTINGS,
      onboardingCompletedAt: "2026-01-01T00:00:00.000Z",
    });
    const router = getRouter(
      createMemoryHistory({ initialEntries: [`/${ENVIRONMENT_ID}/${thread.id}`] }),
    );
    await router.load();
    // The app's root and styles, so the timeline scrolls inside the viewport as it does there.
    const container = Object.assign(document.createElement("div"), { id: "root" });
    await using _app = await render(<AppRoot router={router} />, {
      container,
      // AppRoot brings its own router.
      router: false,
    });
    const composer = page.getByTestId("composer-editor");
    const answer = page.getByRole("radio", { name: /A must come before B/ });
    await expect.element(page.getByText("Teach me graphs.")).toBeVisible();
    await expect.element(composer).toHaveFocus();
    if (learner === "pressed a key that types nothing") await userEvent.keyboard("{Shift}");

    await pushLearning(learning);
    if (focus === "the card") {
      await expect.element(answer).toHaveFocus();
      return;
    }
    // Once the card is where it could claim focus, one more scroll gives it the chance.
    await expect
      .poll(() => {
        const rect = answer.element().getBoundingClientRect();
        const form = document.querySelector("[data-chat-composer-form]")!;
        return rect.top >= 0 && rect.bottom <= form.getBoundingClientRect().top;
      })
      .toBe(true);
    document.dispatchEvent(new Event("scroll"));
    await expect.element(composer).toHaveFocus();
  },
);

const PLAN = {
  nodes: [{ id: "edges", title: "Edges" }],
  edges: [],
  version: 1,
  updatedAt: "2026-03-17T19:12:28.000Z",
};

it.each([
  { opensWith: "no plan", panel: "opens the Lesson panel", opened: "lesson" },
  { opensWith: "a plan", panel: "leaves the panel shut", opened: undefined },
])("a plan arriving in a lesson opened with $opensWith $panel", async ({ opensWith, opened }) => {
  await using _viewport = await desktopViewport();
  const fixture = lessonThread("open", opensWith.replace(" ", "-"));
  const thread =
    opensWith === "a plan"
      ? { ...fixture, learning: { ...fixture.learning!, plan: PLAN } }
      : fixture;
  using _environment = installFakeEnvironment([thread]);
  __setClientSettingsForTests({
    ...DEFAULT_CLIENT_SETTINGS,
    onboardingCompletedAt: "2026-01-01T00:00:00.000Z",
  });
  const router = getRouter(
    createMemoryHistory({ initialEntries: [`/${ENVIRONMENT_ID}/${thread.id}`] }),
  );
  await router.load();
  await using _app = await render(<AppRoot router={router} />, {
    // AppRoot brings its own router.
    router: false,
  });
  // The card comes from the learning record, so the record has loaded.
  await expect.element(page.getByText("What does an edge mean?")).toBeVisible();

  const learning = thread.learning!;
  await pushLearning({
    ...learning,
    plan: { ...PLAN, version: 2 },
    questions: learning.questions.map((question) => ({ ...question, prompt: "And a path?" })),
  });
  await expect.element(page.getByText("And a path?")).toBeVisible();
  await expect
    .poll(
      () =>
        selectActiveRightPanelSurface(
          useRightPanelStore.getState().byThreadKey,
          scopeThreadRef(ENVIRONMENT_ID, thread.id),
        )?.id,
    )
    .toBe(opened);
});
