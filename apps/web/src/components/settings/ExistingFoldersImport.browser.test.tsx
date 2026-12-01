import { RegistryContext } from "@effect/atom-react";
import {
  AuthOrchestrationOperateScope,
  AuthOrchestrationReadScope,
  EnvironmentId,
  ProjectId,
  type AgentSessionProjectCandidate,
  type AuthEnvironmentScope,
  type AuthSessionState,
} from "@aprende/contracts";
import { AsyncResult, Atom } from "effect/reactivity";
import { expect, it, vi } from "vite-plus/test";
import { userEvent } from "vite-plus/test/browser";

import "~/index.css";
import { act, render } from "../../../test/render";

type SessionResult = AsyncResult.AsyncResult<AuthSessionState, Error>;
type Project = { id: ProjectId; environmentId: EnvironmentId; workspaceRoot: string };
type CreateProjectInput = {
  environmentId: EnvironmentId;
  input: { projectId: ProjectId; workspaceRoot: string };
};
const state = vi.hoisted(() => ({
  session: null as unknown,
  projects: [] as Project[],
  candidates: [] as AgentSessionProjectCandidate[],
  createProject: vi.fn(),
  importThreads: vi.fn(),
  refreshScan: vi.fn(),
}));

vi.mock(import("@aprende/client-runtime/state/session"), async (original) => {
  const actual = await original();
  return {
    ...actual,
    createEnvironmentSessionAtoms: ((runtime: never) => ({
      ...actual.createEnvironmentSessionAtoms(runtime),
      sessionStateAtom: () => state.session,
    })) as never,
  };
});
vi.mock(import("../../state/environments"), async (original) => ({
  ...(await original()),
  useEnvironments: (() => ({ environments: [] })) as never,
}));
vi.mock(import("../../state/entities"), async (original) => ({
  ...(await original()),
  readProjects: (() => state.projects) as never,
}));
vi.mock(import("../../state/projects"), async (original) => ({
  ...(await original()),
  projectEnvironment: { create: "createProject" } as never,
}));
vi.mock(import("../../state/agentSessions"), async (original) => ({
  ...(await original()),
  agentSessionImport: "importThreads" as never,
}));
vi.mock(import("../../onboarding/useProjectScans"), async (original) => ({
  ...(await original()),
  useProjectScans: (ids: readonly EnvironmentId[]) =>
    ids.map((environmentId) => ({
      environmentId,
      data: { candidates: state.candidates, truncated: false } as never,
      isPending: false,
      error: null,
      refresh: state.refreshScan,
    })),
}));
vi.mock(import("../../state/use-atom-command"), async (original) => ({
  ...(await original()),
  useAtomCommand: ((command: "createProject" | "importThreads") => state[command]) as never,
}));

import { appAtomRegistry } from "../../rpc/atomRegistry";
import { ExistingFoldersImport } from "./ExistingFoldersImport";

const primaryId = EnvironmentId.make("primary");
const permissionMessage = "This connection cannot import folders or their conversations.";

function session(scopes: ReadonlyArray<AuthEnvironmentScope>): AuthSessionState {
  return {
    authenticated: true,
    scopes: [AuthOrchestrationReadScope, ...scopes],
    auth: {
      policy: "remote-reachable",
      bootstrapMethods: ["one-time-token"],
      sessionMethods: ["bearer-access-token"],
      sessionCookieName: "t3_session",
    },
  };
}

function setGrant(allowed: boolean) {
  appAtomRegistry.set(
    state.session as Atom.Writable<SessionResult>,
    AsyncResult.success(session(allowed ? [AuthOrchestrationOperateScope] : [])),
  );
}

// Default selection only picks recently active folders, so pin "now".
const NOW = Date.parse("2026-01-01T00:00:00.000Z");

function candidate(path: string): AgentSessionProjectCandidate {
  return {
    path,
    title: path.split("/").at(-1)!,
    sources: ["codex"],
    threadCount: 10,
    lastActiveAt: new Date(NOW - 60_000).toISOString(),
    alreadyImported: false,
  };
}

function recordProject({ environmentId, input }: CreateProjectInput) {
  state.projects = [
    ...state.projects,
    { id: input.projectId, environmentId, workspaceRoot: input.workspaceRoot },
  ];
  return AsyncResult.success(undefined);
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((complete) => {
    resolve = complete;
  });
  return { promise, resolve };
}

// The mocked modules read `state`, so every test starts by replacing all of it.
// Returns the clock spy so each test can `using` it; the spy would otherwise outlive the test.
function setup() {
  const now = vi.spyOn(Date, "now").mockReturnValue(NOW);
  state.session = Atom.make<SessionResult>(
    AsyncResult.success(session([AuthOrchestrationOperateScope])),
  ).pipe(Atom.keepAlive);
  state.projects = [];
  state.candidates = [candidate("/projects/first"), candidate("/projects/second")];
  state.createProject
    .mockReset()
    .mockImplementation(async (input: CreateProjectInput) => recordProject(input));
  state.importThreads
    .mockReset()
    .mockResolvedValue(AsyncResult.success({ importedCount: 1, skippedCount: 0 }));
  state.refreshScan.mockReset();
  return now;
}

async function mountOpen() {
  await using stack = new AsyncDisposableStack();
  const screen = stack.use(
    await render(
      <RegistryContext.Provider value={appAtomRegistry}>
        <ExistingFoldersImport environmentIds={[primaryId]} />
      </RegistryContext.Provider>,
    ),
  );
  await userEvent.click(screen.getByRole("button", { name: "Look for folders" }));
  stack.move();
  return screen;
}

it("rechecks access after creating a notebook and retries its history without creating it again", async () => {
  using _now = setup();
  const creation = deferred<void>();
  state.createProject.mockImplementationOnce(async (input: CreateProjectInput) => {
    await creation.promise;
    return recordProject(input);
  });
  await using screen = await mountOpen();
  await userEvent.click(screen.getByRole("button", { name: "Import 2 folders" }));
  expect(state.createProject).toHaveBeenCalledOnce();
  await act(async () => {
    setGrant(false);
    creation.resolve();
    await creation.promise;
  });
  expect(state.importThreads).not.toHaveBeenCalled();
  await expect.element(screen.getByText(permissionMessage)).toBeVisible();

  await act(async () => setGrant(true));
  await userEvent.click(screen.getByRole("button", { name: "Import 2 folders" }));
  await vi.waitFor(() => expect(state.importThreads).toHaveBeenCalledTimes(2));
  expect(state.createProject).toHaveBeenCalledTimes(2);
});
