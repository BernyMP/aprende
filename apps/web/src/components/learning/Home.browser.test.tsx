import { RegistryContext } from "@effect/atom-react";
import type { EnvironmentThreadShell } from "@aprende/client-runtime/state/models";
import type { EnvironmentProject } from "@aprende/client-runtime/state/shell";
import { AsyncResult, Atom } from "effect/reactivity";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import "~/index.css";
import { render } from "../../../test/render";

const state = vi.hoisted(() => ({
  providers: null as unknown,
  config: null as unknown,
  notebooks: {} as Record<string, unknown>,
  lesson: null as unknown,
  lessonByThread: {} as Record<string, unknown>,
  lessonLoading: false,
  study: null as unknown,
  createNew: vi.fn(),
  setOpeningContext: vi.fn(),
  refreshProviders: vi.fn(),
  undoMapChange: vi.fn(),
  startSession: vi.fn(),
  startLesson: vi.fn(),
  waitForProject: vi.fn(),
  projects: [] as ReadonlyArray<unknown>,
}));

vi.mock(import("../../state/environments"), async (original) => ({
  ...(await original()),
  usePrimaryEnvironmentId: (() => "environment") as never,
  useEnvironments: (() => ({
    environments: [{ environmentId: "environment", serverConfig: { newProjectsRoot: "/goals" } }],
  })) as never,
}));
vi.mock(import("../../state/server"), async (original) => {
  const actual = await original();
  return {
    ...actual,
    serverEnvironment: {
      ...actual.serverEnvironment,
      providersValueAtom: (() => state.providers) as never,
      configValueAtom: (() => state.config) as never,
      refreshProviders: "refreshProviders" as never,
      setOpeningContext: "setOpeningContext" as never,
      undoMapChange: "undoMapChange" as never,
    },
  };
});
vi.mock(import("../../state/projects"), async (original) => {
  const actual = await original();
  return {
    ...actual,
    projectEnvironment: { ...actual.projectEnvironment, createNew: "createNew" as never },
  };
});
vi.mock(import("../../state/use-atom-command"), async (original) => ({
  ...(await original()),
  useAtomCommand: ((
    command: "createNew" | "setOpeningContext" | "refreshProviders" | "undoMapChange",
  ) => state[command]) as never,
}));
vi.mock(import("../../state/session"), async (original) => ({
  ...(await original()),
  useEnvironmentScope: (() => true) as never,
}));
vi.mock(import("../../state/entities"), async (original) => ({
  ...(await original()),
  waitForProject: state.waitForProject as never,
  readProjects: (() => state.projects) as never,
  readThreadShells: (() => []) as never,
}));
vi.mock(import("./useStartSession"), () => ({ useStartSession: () => state.startSession }));
vi.mock(import("./useStartLesson"), () => ({ useStartLesson: () => state.startLesson }));
vi.mock(import("./useNotebook"), async (original) => ({
  ...(await original()),
  useNotebook: ((_environmentId: string, projectId: string) =>
    state.notebooks[projectId] ?? null) as never,
}));
vi.mock(import("./useLearningThread"), () => ({
  useLearningThreadQuery: ((ref: { threadId: string } | null) => ({
    data: (ref && state.lessonByThread[ref.threadId]) ?? state.lesson,
    isPending: state.lessonLoading,
  })) as never,
}));
vi.mock(import("./useStudyToday"), () => ({ useStudyToday: (() => state.study) as never }));
vi.mock(import("./HomeChrome"), () => ({
  HomeHeaderActions: (() => null) as never,
  HomeStatusBar: (() => null) as never,
  HomeQuickQuestions: (() => null) as never,
  TutorStateLabel: (() => null) as never,
}));
vi.mock(import("./InstantSprintDialog"), () => ({
  InstantSprintDialog: (() => null) as never,
}));

import { appAtomRegistry } from "../../rpc/atomRegistry";
import { Home } from "./Home";

const tutor = (driver: string, installed: boolean) => ({
  driver,
  instanceId: driver,
  enabled: true,
  installed,
  status: installed ? "ready" : "error",
  auth: { status: installed ? "authenticated" : "unknown" },
  models: [],
});
const READY = [tutor("claudeAgent", true), tutor("codex", false)];
const NOT_INSTALLED = [tutor("claudeAgent", false), tutor("codex", false)];

const goal = (id: string, title: string) =>
  ({
    id,
    environmentId: "environment",
    title,
    archivedAt: null,
    isScratch: false,
  }) as unknown as EnvironmentProject;

const session = (id: string, projectId: string, usedAt: string, overrides: object = {}) =>
  ({
    id,
    environmentId: "environment",
    projectId,
    title: id,
    archivedAt: null,
    deletedAt: null,
    lineage: { relationshipToParent: null, sideChat: false },
    createdAt: "2026-12-01T00:00:00.000Z",
    latestUserMessageAt: usedAt,
    runtime: null,
    ...overrides,
  }) as unknown as EnvironmentThreadShell;

const topic = (id: string, title: string, status = "todo") => ({ id, title, status });

// The mocked modules read `state`, so every test starts by replacing all of it.
function setup({ providers = READY }: { providers?: ReadonlyArray<unknown> } = {}) {
  state.providers = Atom.make(providers).pipe(Atom.keepAlive);
  state.config = Atom.make({
    environment: { platform: { os: "darwin" } },
    settings: { providerInstances: {} },
  }).pipe(Atom.keepAlive);
  state.notebooks = {};
  state.lesson = null;
  state.lessonByThread = {};
  state.lessonLoading = false;
  state.study = null;
  state.createNew.mockReset();
  state.setOpeningContext.mockReset().mockResolvedValue(AsyncResult.success(undefined));
  state.refreshProviders.mockReset().mockResolvedValue(AsyncResult.success(undefined));
  state.undoMapChange.mockReset().mockResolvedValue(AsyncResult.success(undefined));
  localStorage.removeItem("aprende:kept-map-changes");
  state.startSession.mockReset().mockResolvedValue(true);
  state.startLesson.mockReset().mockResolvedValue(true);
  state.waitForProject.mockReset();
  state.projects = [];
}

interface HomeProps {
  goals?: ReadonlyArray<EnvironmentProject>;
  sessions?: ReadonlyArray<EnvironmentThreadShell>;
  bootstrapped?: boolean;
}

const home = (props: HomeProps) => (
  <RegistryContext.Provider value={appAtomRegistry}>
    <Home
      goals={props.goals ?? []}
      sessionsByGoal={sessionsByGoal(props.sessions ?? [])}
      questions={[]}
      bootstrapped={props.bootstrapped ?? true}
    />
  </RegistryContext.Provider>
);

const mount = (props: HomeProps) => render(home(props));

function sessionsByGoal(sessions: ReadonlyArray<EnvironmentThreadShell>) {
  const byGoal = new Map<string, Array<EnvironmentThreadShell>>();
  for (const entry of sessions) {
    const key = `${entry.environmentId}:${entry.projectId}`;
    byGoal.set(key, [...(byGoal.get(key) ?? []), entry]);
  }
  return byGoal;
}

const startInput = () => page.getByRole("textbox", { name: "What do you want to be able to do?" });

it("opens a fresh install on the input, with tutor setup beside it instead of in front", async () => {
  setup({ providers: NOT_INSTALLED });
  await using screen = await mount({});

  await expect.element(startInput()).toHaveFocus();
  expect(page.getByRole("dialog").query()).toBeNull();
  const setupPanel = screen.getByRole("region", { name: "Set up your tutor" });
  const connect = setupPanel.getByRole("button", { name: "Connect a tutor" });
  await expect.element(connect).toHaveAttribute("aria-expanded", "false");
  await expect.element(setupPanel).not.toMatchTextContent("curl");
  await expect
    .element(screen.getByRole("button", { name: "Copy command" }))
    .not.toBeInTheDocument();

  // The input works while the tutor is missing; Enter keeps the words and makes nothing.
  await userEvent.keyboard("SQL joins{Enter}");
  await expect.element(connect).toHaveAttribute("aria-expanded", "true");
  await expect.element(connect).toHaveFocus();
  await expect.element(setupPanel).toMatchTextContent("Run this in Terminal");
  await userEvent.click(setupPanel.getByRole("button", { name: "Codex", exact: true }));
  await expect.element(setupPanel).toMatchTextContent("chatgpt.com/codex/install.sh");
  await userEvent.click(setupPanel.getByRole("button", { name: "Claude Code", exact: true }));
  await expect.element(setupPanel).toMatchTextContent("claude.ai/install.sh");
  await userEvent.click(connect);
  await expect.element(setupPanel).not.toMatchTextContent("curl");
  await expect.element(startInput()).toHaveValue("SQL joins");
  expect(state.createNew).not.toHaveBeenCalled();

  // An account check that timed out is a warning, not a missing tutor: the session would run.
  state.createNew.mockReturnValue(new Promise(() => {}));
  appAtomRegistry.set(state.providers as Atom.Writable<unknown>, [
    {
      ...tutor("claudeAgent", true),
      status: "warning",
      auth: { status: "unknown" },
      message: "Could not check your account in time.",
    },
    tutor("codex", false),
  ]);
  await expect
    .element(screen.getByText("Claude Code may not answer. Could not check your account in time."))
    .toBeVisible();
  await expect.element(screen.getByRole("button", { name: "Check again" })).toBeVisible();
  await userEvent.click(startInput());
  await userEvent.keyboard("{Enter}");
  await vi.waitFor(() => expect(state.createNew).toHaveBeenCalledOnce());
});

it("leads with sign-in for an installed tutor and leaves sending up to the learner", async () => {
  setup({
    providers: [
      tutor("claudeAgent", false),
      { ...tutor("codex", true), auth: { status: "unauthenticated" } },
    ],
  });
  // Even when the preferred app is absent, the installed one is a shorter path.
  state.config = Atom.make({
    environment: { platform: { os: "darwin" } },
    settings: { providerInstances: {}, defaultModelSelection: { instanceId: "claudeAgent" } },
  }).pipe(Atom.keepAlive);
  await using screen = await mount({});
  const connect = screen.getByRole("button", { name: "Connect a tutor" });
  await userEvent.fill(startInput(), "I want to understand data");
  await userEvent.click(connect);
  const panel = screen.getByRole("region", { name: "Set up your tutor" });
  await expect
    .element(panel.getByRole("button", { name: "Codex", exact: true }))
    .toHaveAttribute("aria-pressed", "true");
  await expect.element(panel).toMatchTextContent("codex login");
  await expect.element(panel).not.toMatchTextContent("curl");
  appAtomRegistry.set(state.providers as Atom.Writable<unknown>, [tutor("codex", true)]);
  await expect.element(screen.getByText("Codex connected")).toBeVisible();
  await expect.element(panel).not.toBeInTheDocument();
  await expect.element(startInput()).toHaveFocus();
  await expect.element(startInput()).toHaveValue("I want to understand data");
  expect(state.createNew).not.toHaveBeenCalled();
});

it("keeps example positions steady as a connection becomes ready", async () => {
  setup();
  state.providers = Atom.make(null as unknown).pipe(Atom.keepAlive);
  await using screen = await mount({});
  const sample = screen.getByRole("button", { name: "Find a bug in a loop" });
  await expect.element(screen.getByText("Looking for your tutor…")).toBeVisible();
  await document.fonts.ready;
  const before = sample.element().getBoundingClientRect();
  appAtomRegistry.set(state.providers as Atom.Writable<unknown>, [tutor("codex", true)]);
  await expect.element(screen.getByText("Codex connected")).toBeVisible();
  const after = sample.element().getBoundingClientRect();
  expect(after.y).toBeCloseTo(before.y, 0);
  expect(after.x).toBeCloseTo(before.x, 0);
});

it("starts a goal from one line and Enter, showing its session before the server answers", async () => {
  setup();
  let resolveCreated: (result: unknown) => void = () => {};
  state.createNew.mockReturnValue(
    new Promise((resolve) => {
      resolveCreated = resolve;
    }),
  );
  const project = goal("goal-new", "How transformers pay attention");
  state.waitForProject.mockResolvedValue(project);
  await using screen = await mount({});

  // Enter on nothing, or on spaces, starts nothing: no goal and no tutor turn.
  await userEvent.keyboard("{Enter}   {Enter}");
  expect(state.createNew).not.toHaveBeenCalled();

  // An example fills the input and leaves starting to the learner.
  await userEvent.click(screen.getByRole("button", { name: "Freeze motion in a photo" }));
  await expect.element(startInput()).toHaveValue("Freeze motion in a photo");
  expect(state.createNew).not.toHaveBeenCalled();

  await userEvent.fill(startInput(), "I want to learn how transformers pay attention");
  await userEvent.keyboard("{Enter}");
  await expect
    .element(screen.getByRole("heading", { name: "How transformers pay attention" }))
    .toBeVisible();
  expect(state.createNew).toHaveBeenCalledExactlyOnceWith({
    environmentId: "environment",
    input: { name: "How transformers pay attention" },
  });
  expect(state.startSession).not.toHaveBeenCalled();

  // The taps for the wait go to the server under the session's id, made before the session.
  await userEvent.click(screen.getByText("Adjust the difficulty"));
  await userEvent.click(screen.getByRole("button", { name: "Some basics" }));
  const tapped = state.setOpeningContext.mock.calls[0]![0] as {
    input: { threadId: string; familiarity: string; purpose: null };
  };
  expect(tapped.input).toMatchObject({ familiarity: "basics", purpose: null });

  resolveCreated(AsyncResult.success({ projectId: "goal-new", workspaceRoot: "/goals/new" }));
  await vi.waitFor(() => expect(state.startSession).toHaveBeenCalledOnce());
  expect(state.startSession).toHaveBeenCalledWith(
    project,
    expect.objectContaining({
      threadId: tapped.input.threadId,
      title: "How transformers pay attention",
      text: "I want to learn how transformers pay attention",
    }),
  );

  // A start that failed left its goal with no session: the same words pick it up, not a new one.
  state.projects = [project];
  await userEvent.fill(startInput(), "I want to learn how transformers pay attention");
  await userEvent.keyboard("{Enter}");
  await vi.waitFor(() => expect(state.startSession).toHaveBeenCalledTimes(2));
  expect(state.startSession).toHaveBeenLastCalledWith(project, expect.anything());
  expect(state.createNew).toHaveBeenCalledOnce();
});

it("puts the next thing on the goal studied last under Continue and Enter", async () => {
  setup();
  const music = goal("goal-music", "Reading sheet music");
  const transformers = goal("goal-transformers", "Transformers");
  state.notebooks = {
    "goal-music": {
      outline: { topics: [topic("m1", "Pitch", "learned"), topic("m2", "Rhythm")] },
      lessons: [{ threadId: "music-1", topicId: "m1" }],
      topicReviews: [],
      proposal: null,
    },
    // A folder the app registered by itself, whose one session never got a tutor.
    "goal-server": { outline: { topics: [] }, lessons: [], topicReviews: [], proposal: null },
    "goal-transformers": {
      outline: { topics: [topic("t1", "Tokens"), topic("t2", "Why position matters")] },
      lessons: [
        { threadId: "transformers-1", topicId: "t1" },
        { threadId: "transformers-2", topicId: "t2" },
      ],
      topicReviews: [],
      proposal: null,
    },
  };
  // A long backlog on the goal in front: Today offers a few ideas, never the count.
  const idea = (name: string) => ({ id: name, name, statement: "" });
  state.study = {
    notebooks: [
      {
        projectId: "goal-music",
        due: 37,
        batch: ["Clefs", "Rests", "Ledger lines", "Ties"].map(idea),
      },
    ],
    loose: { due: 0 },
    studiedDays: 0,
  };
  const goals = [transformers, music, goal("goal-server", "server")];
  const sessions = [
    session("transformers-1", "goal-transformers", "2026-12-09T09:00:00.000Z"),
    session("transformers-2", "goal-transformers", "2026-12-10T09:00:00.000Z"),
    session("music-1", "goal-music", "2026-12-12T09:00:00.000Z"),
    session("server-1", "goal-server", "2026-12-13T09:00:00.000Z", {
      runtime: { status: "failed", lastErrorClass: null },
    }),
  ];
  await using screen = await mount({ goals, sessions });

  const card = screen.getByRole("article", { name: "Rhythm" });
  await expect.element(card).toMatchTextContent("Next up");
  await expect.element(card).toMatchTextContent("Reading sheet music · Topic 2 of 2");
  const due = screen.getByRole("region", { name: "A few ideas are ready for a quick check" });
  await expect.element(due).toMatchTextContent("Ledger lines");
  await expect.element(due.getByRole("button", { name: "Review" })).toBeVisible();
  expect(card.element().textContent).not.toContain("Ready to review");
  expect(due.getByText("Ties").query()).toBeNull();
  expect(screen.container.textContent).not.toContain("37");
  // The folder was touched last, and still Today neither leads with it nor lists it.
  expect(screen.getByText("server").query()).toBeNull();
  // Launch focuses the input, so Enter on nothing typed is Continue.
  await expect.element(startInput()).toHaveFocus();
  await userEvent.keyboard("{Enter}");
  expect(state.startLesson).toHaveBeenCalledExactlyOnceWith(
    music,
    expect.objectContaining({ id: "m2" }),
  );

  // The other goal returns to the topic touched last, not the first unfinished one in its map.
  await expect.element(screen.getByText("Where you left off: Why position matters")).toBeVisible();
  await expect
    .element(screen.getByRole("link", { name: "Continue Transformers" }))
    .toHaveAttribute("href", "/environment/transformers-2");

  state.lesson = {
    questions: [{ id: "q", status: "open", prompt: "Which bar has an extra beat?" }],
    problems: [],
  };
  // With Rhythm begun, Continue returns to its session, and Enter still takes the learner there.
  (state.notebooks["goal-music"] as { lessons: Array<unknown> }).lessons.push({
    threadId: "music-2",
    topicId: "m2",
  });
  await screen.rerender(
    home({
      goals,
      sessions: [...sessions, session("music-2", "goal-music", "2026-12-12T10:00:00.000Z")],
    }),
  );
  await expect.element(card).toMatchTextContent("Pick up where you left off");
  await expect.element(card).toMatchTextContent("Which bar has an extra beat?");
  await expect.element(startInput()).toHaveFocus();
  await userEvent.keyboard("{Enter}");
  await vi.waitFor(() =>
    expect(screen.router?.state.location.pathname).toBe("/environment/music-2"),
  );
});

it("continues on Enter after a cold launch, whether or not anything holds focus", async () => {
  setup();
  state.notebooks = {
    "goal-music": {
      outline: { topics: [topic("m1", "Pitch")] },
      lessons: [{ threadId: "music-1", topicId: "m1" }],
      topicReviews: [],
      proposal: null,
    },
  };
  const launch = {
    goals: [goal("goal-music", "Reading sheet music")],
    sessions: [session("music-1", "goal-music", "2026-12-12T09:00:00.000Z")],
  };
  await using screen = await mount({ ...launch, bootstrapped: false });
  const loseFocus = () => (document.activeElement as HTMLElement).blur();

  // The splash can leave focus on the page; once the sessions have loaded the input has it.
  loseFocus();
  await screen.rerender(home({ ...launch, bootstrapped: true }));
  await expect.element(startInput()).toHaveFocus();

  // Even with focus on nothing, Enter is Continue.
  loseFocus();
  await userEvent.keyboard("{Enter}");
  await vi.waitFor(() =>
    expect(screen.router?.state.location.pathname).toBe("/environment/music-1"),
  );
});

it("offers Undo where the tutor changed a path, and never on a goal's first path", async () => {
  setup();
  const change = {
    projectId: "goal-music",
    threadId: "music-1",
    reason: "Added Rests before Rhythm.",
    first: false,
    changedAt: "2026-12-12T09:00:00.000Z",
  };
  const notebook = (mapChange: object) => ({
    outline: { topics: [topic("t1", "First"), topic("t2", "Second")] },
    lessons: [],
    topicReviews: [],
    proposal: null,
    mapChange,
  });
  state.notebooks = {
    "goal-music": notebook(change),
    "goal-transformers": notebook({
      ...change,
      projectId: "goal-transformers",
      reason: "Laid out two topics.",
      first: true,
    }),
  };
  await using screen = await mount({
    goals: [goal("goal-music", "Reading sheet music"), goal("goal-transformers", "Transformers")],
    sessions: [
      session("music-1", "goal-music", "2026-12-12T09:00:00.000Z"),
      session("transformers-1", "goal-transformers", "2026-12-10T09:00:00.000Z"),
    ],
  });

  const notice = screen.getByRole("status", { name: "Path updated" });
  await expect.element(notice).toMatchTextContent("Added Rests before Rhythm.");
  expect(screen.getByText("Laid out two topics.").query()).toBeNull();
  await notice.getByRole("button", { name: "Undo" }).click();
  expect(state.undoMapChange).toHaveBeenCalledExactlyOnceWith({
    environmentId: "environment",
    input: { projectId: "goal-music", changedAt: change.changedAt },
  });
  await notice.getByRole("button", { name: "Keep it" }).click();
  await expect.element(notice).not.toBeInTheDocument();
});

it("holds Continue back with the fix in view when no tutor can run", async () => {
  setup({ providers: NOT_INSTALLED });
  state.notebooks = {
    "goal-music": {
      outline: { topics: [topic("m1", "Pitch")] },
      lessons: [{ threadId: "music-1", topicId: "m1" }],
      topicReviews: [],
      proposal: null,
    },
    "goal-chess": {
      outline: { topics: [topic("c1", "Openings", "learned"), topic("c2", "Endgames")] },
      lessons: [{ threadId: "chess-1", topicId: "c1" }],
      topicReviews: [],
      proposal: null,
    },
  };
  await using screen = await mount({
    goals: [goal("goal-music", "Reading sheet music"), goal("goal-chess", "Chess")],
    sessions: [
      session("music-1", "goal-music", "2026-12-12T09:00:00.000Z"),
      session("chess-1", "goal-chess", "2026-12-10T09:00:00.000Z"),
    ],
  });

  await expect.element(screen.getByRole("region", { name: "Set up your tutor" })).toBeVisible();
  // Starting the next topic would open a session no tutor can answer in.
  await userEvent.click(screen.getByRole("button", { name: "Continue Chess" }));
  const help = screen.getByRole("button", { name: "Connect a tutor" });
  await expect.element(help).toHaveAttribute("aria-expanded", "true");
  await expect.element(help).toHaveFocus();
  expect(state.startLesson).not.toHaveBeenCalled();
  // A session that already exists can still be opened and read.
  await expect
    .element(screen.getByRole("article").getByRole("link", { name: "Continue" }))
    .toHaveAttribute("href", "/environment/music-1");
});

it("lets a learner attach a source, remove it and start with only what they kept", async () => {
  setup();
  const project = goal("s", "Sketch a circuit");
  state.waitForProject.mockResolvedValue(project);
  state.createNew.mockResolvedValue(AsyncResult.success({ projectId: "s" }));
  await using screen = await mount({});
  await userEvent.fill(startInput(), "Sketch a circuit");
  await userEvent.click(screen.getByRole("button", { name: "Add a source" }));
  const source = screen.getByRole("textbox", { name: "Link or file path" });
  await userEvent.fill(source, "https://example.com/a");
  await userEvent.keyboard("{Enter}");
  await userEvent.click(screen.getByRole("button", { name: "Remove a" }));
  expect(state.createNew).not.toHaveBeenCalled();
  await userEvent.click(screen.getByRole("button", { name: "Add a source" }));
  await userEvent.fill(source, "https://example.com/b");
  await userEvent.keyboard("{Enter}");
  await userEvent.click(screen.getByRole("button", { name: "Start learning" }));
  await vi.waitFor(() =>
    expect(state.startSession).toHaveBeenCalledWith(
      project,
      expect.objectContaining({
        text: "Sketch a circuit\n\nTeach me from my own material:\n- https://example.com/b",
      }),
    ),
  );
});

it.each([false, true])(
  "keeps a saved submission on Home until read (other open exercise %s)",
  async (otherOpen) => {
    setup();
    const subject = goal("writing", "Clear writing");
    const here = topic("a", "Ask for a decision", "learned");
    const at = "2026-12-15T08:00:00.000Z";
    const resultAt = "2026-12-15T08:01:00.000Z";
    const view = (lastVisitedAt: string) => ({
      goals: [subject],
      sessions: [
        session("letter", "writing", at, { lastVisitedAt }),
        ...(otherOpen ? [session("older", "writing", "2026-12-10T08:00:00.000Z")] : []),
      ],
    });
    state.notebooks = {
      writing: {
        outline: { topics: [here, topic("b", "Lead with the main point")] },
        lessons: [
          { threadId: "letter", topicId: "a" },
          ...(otherOpen ? [{ threadId: "older", topicId: "b" }] : []),
        ],
        topicReviews: [],
        proposal: null,
      },
    };
    if (otherOpen) {
      state.lessonByThread.older = {
        questions: [{ id: "opening", status: "open", prompt: "What should I say first?" }],
        problems: [],
      };
    }
    const work = {
      id: "request",
      status: "submitted",
      mode: "compose",
      statement: "Write to Maya.",
      targets: [{ name: "Ask for a decision" }],
      attempt: { text: "Please reply by noon.", gaveUp: false, submittedAt: at },
      hintsUsed: 0,
      match: null,
      conclusion: null,
    };
    state.lesson = { topic: here, questions: [], problems: [work] };
    await using screen = await mount(view(at));
    const link = (name: string) => screen.getByRole("link", { name, exact: true });
    await expect.element(link("View submission")).toHaveAttribute("href", "/environment/letter");
    await expect.element(screen.getByText("Please reply by noon.")).toBeVisible();
    state.lesson = {
      topic: here,
      questions: [],
      problems: [
        {
          ...work,
          status: "concluded",
          conclusion: {
            outcome: "solved",
            verdict: "The **deadline** is clear.",
            concludedAt: resultAt,
          },
        },
      ],
    };
    await screen.rerender(home(view(at)));
    await expect.element(link("Read feedback")).toHaveAttribute("href", "/environment/letter");
    await expect.element(screen.getByText("The deadline is clear.")).toBeVisible();
    await expect.element(screen.getByText("Lead with the main point")).not.toBeInTheDocument();
    await screen.rerender(home(view(resultAt)));
    await expect.element(link("Read feedback")).not.toBeInTheDocument();
    await expect.element(screen.getByText("Lead with the main point")).toBeVisible();
    await expect.element(screen.getByText(/Last practice/)).toBeVisible();
    if (otherOpen) {
      await expect.element(link("Continue")).toHaveAttribute("href", "/environment/older");
      await expect.element(screen.getByText("What should I say first?")).toBeVisible();
    }
    expect(state.startLesson).not.toHaveBeenCalled();
  },
);

it.each([
  ["partial", 0, "Try again"],
  ["missed", 0, "Try again"],
  ["solved", 1, "Try on your own"],
] as const)(
  "shows feedback left during grading before the linked retry (%s)",
  async (outcome, hintsUsed, action) => {
    setup();
    const at = "2026-12-15T08:00:00.000Z";
    const concludedAt = "2026-12-15T08:00:05.000Z";
    const subject = goal("feedback", "Giving feedback");
    const here = topic("a", "Ask for a specific change");
    const view = (lastVisitedAt: string) => ({
      goals: [subject],
      sessions: [session("lesson", "feedback", at, { lastVisitedAt })],
    });
    state.notebooks = {
      feedback: {
        outline: { topics: [here] },
        lessons: [{ threadId: "lesson", topicId: "a" }],
        topicReviews: [],
        proposal: null,
      },
    };
    const verdict = hintsUsed
      ? "You named **when** to stop."
      : "Keep it up leaves them guessing **what** to repeat.";
    const answer = hintsUsed ? "Wait at each turn." : "You're great. Keep it up!";
    const first = {
      id: "bike",
      status: "concluded",
      mode: "compose",
      statement: "Your friend led the ride. What helped?",
      targets: [{ name: here.title }],
      attempt: { text: answer, gaveUp: false, submittedAt: at },
      hintsUsed,
      match: null,
      conclusion: { outcome, verdict, retest: true, concludedAt },
    };
    const retry = {
      id: "toast",
      mode: "compose",
      status: "open",
      retestOf: first.id,
      statement: "What helped you finish the toast?",
      hintsUsed: 0,
      match: null,
      conclusion: null,
    };
    const lesson = { topic: here, questions: [], problems: [first] };
    state.lesson = lesson;
    await using screen = await mount(view(at));
    const link = (name: string) => screen.getByRole("link", { name, exact: true });
    const feedback = screen.getByText(verdict.replaceAll("**", ""));
    // The verdict can arrive seconds before the tutor supplies a fresh try.
    await expect.element(link("Read feedback")).toHaveAttribute("href", "/environment/lesson");
    await expect.element(feedback).toBeVisible();
    state.lesson = { ...lesson, problems: [first, retry] };
    await screen.rerender(home(view(at)));
    await expect.element(link(action)).toHaveAttribute("href", "/environment/lesson");
    await expect.element(feedback).toBeVisible();
    await expect.element(screen.getByText(retry.statement)).not.toBeInTheDocument();
    await expect.element(screen.getByText(/Last practice/)).not.toBeInTheDocument();
    await userEvent.click(screen.getByText("Review your answer"));
    await expect.element(screen.getByText(answer)).toBeVisible();
    await expect.element(screen.getByText(first.statement)).toBeVisible();

    await screen.rerender(home(view(concludedAt)));
    await expect.element(feedback).not.toBeInTheDocument();
    await expect.element(screen.getByText(retry.statement)).toBeVisible();
    await expect.element(link("Continue")).toHaveAttribute("href", "/environment/lesson");
    expect(state.startLesson).not.toHaveBeenCalled();
  },
);

it("names a saved goal once and checks the tutor that actually paused it", async () => {
  setup({
    providers: [
      tutor("claudeAgent", true),
      { ...tutor("codex", true), auth: { status: "unauthenticated" } },
    ],
  });
  const data = goal("data", "Data");
  const interrupted = session("attempt", "data", "2026-12-13T09:00:00.000Z", {
    title: "Data",
    visibleItemCount: 2,
    runtime: {
      status: "failed",
      providerInstanceId: "codex",
      lastErrorClass: "provider_error",
      lastError: "unexpected status 401 Unauthorized: missing bearer",
    },
  });
  state.notebooks = {
    data: { outline: { topics: [] }, lessons: [], topicReviews: [], proposal: null },
  };
  state.lesson = { awaitingFirstExercise: true, questions: [], problems: [] };
  await using screen = await mount({ goals: [data], sessions: [interrupted] });
  const card = screen.getByRole("article", { name: "Data" });
  await expect.element(card).toMatchTextContent("Continue to sign in to your tutor.");
  expect(card.element().textContent?.match(/Data/g)).toHaveLength(1);
  expect(card.element().textContent).not.toContain("401");
  appAtomRegistry.set(state.providers as Atom.Writable<unknown>, [tutor("codex", true)]);
  await expect
    .element(card)
    .toMatchTextContent("Your tutor is back. Continue to retry your lesson.");
  await expect
    .element(card.getByRole("link", { name: "Continue", exact: true }))
    .toHaveAttribute("href", "/environment/attempt");
  expect(state.startLesson).not.toHaveBeenCalled();
});

it("reopens the briefed practice session if the tutor stopped before the first exercise", async () => {
  setup();
  const subject = goal("math", "Percentages");
  state.notebooks = {
    math: {
      outline: { topics: [topic("a", "Compare amounts", "learned"), topic("b", "Growth")] },
      lessons: [{ threadId: "last", topicId: "a" }],
      topicReviews: [],
      proposal: null,
    },
  };
  const sessions = [
    session("practice", "math", "2026-12-13T09:00:00.000Z", { title: "Practice quarters" }),
    session("last", "math", "2026-12-09T09:00:00.000Z"),
  ];
  state.lesson = { awaitingFirstExercise: true, questions: [], problems: [] };
  await using screen = await mount({ goals: [subject], sessions });
  await expect.element(screen.getByRole("heading", { name: "Practice quarters" })).toBeVisible();
  await expect
    .element(screen.getByRole("link", { name: "Continue", exact: true }))
    .toHaveAttribute("href", "/environment/practice");
  expect(state.startLesson).not.toHaveBeenCalled();
});
it("resumes a first question after a long break and a new attempt on a completed topic", async () => {
  setup();
  const subject = goal("math", "Percentages");
  const sessions = [session("quarter", "math", "2025-01-01T00:00:00.000Z")];
  const notebook = {
    outline: { topics: [] as Array<unknown> },
    lessons: [] as Array<unknown>,
    topicReviews: [],
    proposal: null,
  };
  state.notebooks = { math: notebook };
  state.lessonLoading = true;
  await using screen = await mount({ goals: [subject], sessions });
  await expect.element(screen.getByText("Opening your work…")).toBeVisible();
  const input = startInput().element();
  await userEvent.fill(startInput(), "Make a better budget");
  await expect
    .element(screen.getByRole("link", { name: "Continue", exact: true }))
    .not.toBeInTheDocument();
  state.lessonLoading = false;
  state.lesson = {
    questions: [{ id: "q", status: "open", prompt: "Which sale saves more?" }],
    problems: [],
  };
  await screen.rerender(home({ goals: [subject], sessions }));
  await expect.element(screen.getByText("Which sale saves more?")).toBeVisible();
  expect(startInput().element()).toBe(input);
  await expect.element(startInput()).toHaveValue("Make a better budget");
  notebook.outline.topics.push(topic("a", "Find a quarter", "learned"), topic("b", "Growth"));
  notebook.lessons.push({ threadId: "quarter", topicId: "a" });
  state.lesson = {
    topic: notebook.outline.topics[0],
    questions: [],
    problems: [
      {
        id: "new",
        status: "open",
        mode: "compose",
        statement: "How many seats should you reserve?",
      },
    ],
  };
  await screen.rerender(home({ goals: [subject], sessions }));
  await expect.element(screen.getByText("How many seats should you reserve?")).toBeVisible();
  await expect
    .element(screen.getByRole("link", { name: "Continue", exact: true }))
    .toHaveAttribute("href", "/environment/quarter");
  expect(state.startLesson).not.toHaveBeenCalled();
});
