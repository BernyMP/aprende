import { createMemoryHistory } from "@tanstack/react-router";
import {
  scopeProjectRef,
  scopeThreadRef,
  scopedThreadKey,
} from "@aprende/client-runtime/environment";
import {
  RunId,
  ThreadId,
  learningSessionStartMessage,
  type LearningQuestionView,
} from "@aprende/contracts";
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
import { useRightPanelStore } from "~/rightPanelStore";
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
      await expect.element(composer).toHaveAttribute("aria-placeholder", "Ask your tutor…");
      return;
    }
    await expect.element(page.getByRole("radio", { name: /A must come before B/ })).toHaveFocus();
    await expect.element(composer).toHaveAttribute("aria-placeholder", "Ask your tutor…");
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

it("uses the compact tutor field before an existing goal has received its next exercise", async () => {
  await using _viewport = await desktopViewport();
  const fixture = lessonThread("open", "return-application");
  const thread = {
    ...fixture,
    learning: { ...fixture.learning!, questions: [] },
    items: [
      userItem(
        fixture.id,
        fixture.runs[0]!.id,
        `${fixture.id}-user`,
        0,
        learningSessionStartMessage("Give me a new situation."),
      ),
    ],
  };
  using _environment = installFakeEnvironment([thread]);
  __setClientSettingsForTests({
    ...DEFAULT_CLIENT_SETTINGS,
    onboardingCompletedAt: "2026-01-01T00:00:00.000Z",
  });
  const router = getRouter(
    createMemoryHistory({ initialEntries: [`/${ENVIRONMENT_ID}/${thread.id}`] }),
  );
  await router.load();
  // AppRoot already mounts its own RouterProvider.
  await using _app = await render(<AppRoot router={router} />, { router: false });
  await expect
    .element(page.getByTestId("composer-editor"))
    .toHaveAttribute("aria-placeholder", "Ask your tutor…");
});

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
  // A card that arrives while nothing is being typed has the keys its hint names.
  { learner: "pressed a key that types nothing", focus: "the card" },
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

it("a plan arriving while a learner works stays available without moving the exercise", async () => {
  await using _viewport = await desktopViewport();
  const thread = lessonThread("open", "no-plan");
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
  const map = page.getByRole("navigation", { name: "Your path" });
  await expect.element(map).not.toBeInTheDocument();

  const work = page.getByRole("radiogroup");
  const before = work.element().getBoundingClientRect();
  await pushLearning({ ...thread.learning!, plan: PLAN, currentNodeId: "edges" });
  const path = page.getByRole("button", { name: "Your path" });
  await expect.element(path).toBeVisible();
  expect(work.element().getBoundingClientRect().left).toBe(before.left);
  await expect.element(map).not.toBeInTheDocument();
  await userEvent.click(path);
  await expect.element(map.getByRole("listitem").filter({ hasText: "Edges" })).toBeVisible();
  const key = scopedThreadKey(scopeThreadRef(ENVIRONMENT_ID, thread.id));
  expect(useRightPanelStore.getState().byThreadKey[key]).toBeUndefined();
});

it("a lesson shows one path with one place, and wraps up at once with no turn spent", async () => {
  await using _viewport = await desktopViewport();
  const lesson = lessonThread("open", "path");
  const topic = (id: string, status: "todo" | "learned" = "todo") => ({ id, title: id, status });
  const topics = [topic("Nodes", "learned"), topic("Edges"), topic("Cycles"), topic("Trees")];
  const thread = {
    ...lesson,
    learning: {
      ...lesson.learning!,
      topic: topics[1]!,
      // The tutor often names a step after a topic; it must not show as a second row.
      plan: {
        ...PLAN,
        nodes: [
          { id: "nodes", title: "Nodes" },
          { id: "direction", title: "Direction" },
        ],
      },
      currentNodeId: "direction",
    },
  };
  using _environment = installFakeEnvironment([thread], {
    outline: { projectId: PROJECT_ID, topics, updatedAt: null },
    lessons: [{ threadId: thread.id, topicId: "Edges" }],
    proposal: null,
    goal: { goalText: "Read a graph", goalKind: null, examDate: null },
    topicReviews: [],
  } as never);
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
  const answer = page.getByRole("radio", { name: /A must come before B/ });
  await expect.element(answer).toHaveFocus();

  // The topic count belongs inside the path, away from the exercise.
  await userEvent.click(page.getByRole("button", { name: "Your path" }));
  const map = page.getByRole("navigation", { name: "Your path" });
  await expect.element(map.getByText("Topic 2 of 4")).toBeVisible();
  await vi.waitFor(() => expect(page.getByText("Topic 2 of 4").elements()).toHaveLength(1));
  expect(map.getByRole("listitem").filter({ hasText: "Nodes" }).elements()).toHaveLength(1);
  await expect
    .element(map.getByRole("list", { name: "Steps" }).getByRole("listitem"))
    .toMatchTextContent("DirectionYou are here");

  await userEvent.keyboard("{Escape}");
  await userEvent.click(page.getByRole("button", { name: "Pause" }));
  const wrapUp = page.getByRole("region", { name: "Wrap-up" });
  await expect.element(wrapUp).toMatchTextContent("What does an edge mean?");
  await expect.element(wrapUp.getByRole("heading", { name: "Direction" })).toBeVisible();
  await expect.element(wrapUp.getByRole("link", { name: "Back home" })).toHaveFocus();
  await expect.element(answer).not.toBeInTheDocument();
  // Nothing was said for the learner, so no tutor turn was spent.
  expect(document.body.textContent).not.toContain("wrap up here");

  await userEvent.click(wrapUp.getByRole("button", { name: "Keep going" }));
  await expect.element(answer).toHaveFocus();
});
