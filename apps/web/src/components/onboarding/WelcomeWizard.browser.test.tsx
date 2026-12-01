import { RegistryContext } from "@effect/atom-react";
import { EnvironmentId } from "@aprende/contracts";
import { AsyncResult, Atom } from "effect/reactivity";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import "~/index.css";
import { render } from "../../../test/render";

const state = vi.hoisted(() => ({
  environments: [] as string[],
  providers: null as unknown,
  completeOnboarding: vi.fn(),
  newNotebook: vi.fn(),
  refreshProviders: vi.fn(),
  connectPairing: vi.fn(),
  onDone: vi.fn(),
}));

vi.mock(import("../../onboarding/firstRun"), async (original) => ({
  ...(await original()),
  completeOnboarding: state.completeOnboarding,
}));
vi.mock(import("../learning/useNewNotebook"), () => ({
  useNewNotebook: () => state.newNotebook,
}));
vi.mock(import("../../state/environments"), async (original) => {
  const environment = (environmentId: string) => ({
    environmentId,
    label: environmentId,
    connection: { phase: "connected" },
    entry: { enabled: true, target: { _tag: "DirectConnectionTarget" } },
  });
  return {
    ...(await original()),
    usePrimaryEnvironmentId: (() => EnvironmentId.make("primary")) as never,
    useEnvironments: (() => ({ environments: state.environments.map(environment) })) as never,
  };
});
vi.mock(import("../../state/server"), async (original) => {
  const actual = await original();
  return {
    ...actual,
    serverEnvironment: {
      ...actual.serverEnvironment,
      providersValueAtom: (() => state.providers) as never,
      configValueAtom: (() => Atom.make(null)) as never,
      refreshProviders: "refreshProviders" as never,
    },
  };
});
vi.mock(import("../../connection/onboarding"), async (original) => ({
  ...(await original()),
  connectPairing: "connectPairing" as never,
}));
vi.mock(import("../../state/use-atom-command"), async (original) => ({
  ...(await original()),
  useAtomCommand: ((command: "refreshProviders" | "connectPairing") => state[command]) as never,
}));

import { appAtomRegistry } from "../../rpc/atomRegistry";
import { WelcomeWizard } from "./WelcomeWizard";

const readyClaude = {
  driver: "claudeAgent",
  instanceId: "claudeAgent",
  enabled: true,
  installed: true,
  status: "ready",
  auth: { status: "authenticated" },
};

// The mocked modules read `state`, so every test starts by replacing all of it.
function setup({ environments = ["primary"] }: { environments?: string[] } = {}) {
  state.environments = environments;
  state.providers = Atom.make([readyClaude]).pipe(Atom.keepAlive);
  state.completeOnboarding.mockReset().mockResolvedValue(undefined);
  state.newNotebook.mockReset().mockResolvedValue(undefined);
  state.refreshProviders.mockReset().mockResolvedValue(AsyncResult.success(undefined));
  state.connectPairing.mockReset().mockResolvedValue(AsyncResult.success("remote"));
  state.onDone.mockReset();
}

const mount = (localAvailable: boolean) =>
  render(
    <RegistryContext.Provider value={appAtomRegistry}>
      <WelcomeWizard localAvailable={localAvailable} onDone={state.onDone} />
    </RegistryContext.Provider>,
  );

it("opens on the tutor apps when aprende runs here, with no pairing step", async () => {
  setup();
  await using screen = await mount(true);
  await expect.element(screen.getByRole("heading", { name: "Your tutor" })).toBeVisible();
  await expect.element(screen.getByText("Ready")).toBeVisible();
  expect(document.getElementById("onboarding-pairing-url")).toBeNull();
  expect(screen.getByRole("button", { name: /^Connect, step/ }).query()).toBeNull();
});

it("pairs first when this browser has no aprende of its own, then shows that computer's tutor", async () => {
  setup({ environments: [] });
  await using screen = await mount(false);
  await expect
    .element(screen.getByRole("heading", { name: "Connect to your computer" }))
    .toBeVisible();
  await userEvent.fill(screen.getByLabelText("Pairing link"), "https://computer:5230/pair#token=x");
  await userEvent.click(screen.getByRole("button", { name: "Pair" }));
  await expect.element(screen.getByRole("heading", { name: "Your tutor" })).toBeVisible();
  // Notebooks are created only where aprende runs, so a paired browser's setup ends here.
  expect(screen.getByRole("button", { name: /^What to learn, step/ }).query()).toBeNull();
  await userEvent.click(screen.getByRole("button", { name: "Finish" }));
  await vi.waitFor(() => expect(state.onDone).toHaveBeenCalledOnce());
  expect(state.completeOnboarding).toHaveBeenCalledOnce();
  expect(state.newNotebook).not.toHaveBeenCalled();
});

it.each([
  [
    "looking around first",
    () => userEvent.click(page.getByRole("button", { name: "I'll look around first." })),
  ],
  ["Escape", () => userEvent.keyboard("{Escape}")],
])("%s finishes setup without creating a notebook", async (_, leave) => {
  setup();
  await using screen = await mount(true);
  await userEvent.click(screen.getByRole("button", { name: "Continue" }));
  await expect.element(screen.getByRole("heading", { name: /What do you want/ })).toBeVisible();
  await leave();
  await vi.waitFor(() => expect(state.onDone).toHaveBeenCalledOnce());
  expect(state.completeOnboarding).toHaveBeenCalledOnce();
  expect(state.newNotebook).not.toHaveBeenCalled();
});

it("starts the first notebook from the learner's own words", async () => {
  setup();
  await using screen = await mount(true);
  await userEvent.click(screen.getByRole("button", { name: "Continue" }));
  const start = screen.getByRole("button", { name: "Start" });
  await expect.element(start).toBeDisabled();
  await userEvent.fill(screen.getByRole("textbox"), "Organic chemistry for my course");
  await userEvent.click(start);
  await vi.waitFor(() =>
    expect(state.newNotebook).toHaveBeenCalledWith("Organic chemistry for my course"),
  );
  expect(state.completeOnboarding).toHaveBeenCalledOnce();
  expect(state.onDone).not.toHaveBeenCalled();
});

it("holds Start until a tutor is ready, keeping what the learner typed", async () => {
  setup();
  appAtomRegistry.set(state.providers as never, [
    { ...readyClaude, installed: false, status: "error", auth: { status: "unknown" } },
  ]);
  await using screen = await mount(true);
  await userEvent.click(screen.getByRole("button", { name: "Continue" }));
  await userEvent.fill(screen.getByRole("textbox"), "Statistics");
  await expect.element(screen.getByRole("button", { name: "Start" })).toBeDisabled();
  await expect.element(screen.getByText(/No tutor is ready yet/)).toBeVisible();
  await expect
    .element(screen.getByRole("button", { name: "I'll look around first." }))
    .toBeEnabled();

  await userEvent.click(screen.getByRole("button", { name: /^Your tutor, step/ }));
  appAtomRegistry.set(state.providers as never, [readyClaude]);
  await userEvent.click(screen.getByRole("button", { name: "Continue" }));
  await expect.element(screen.getByRole("textbox")).toHaveValue("Statistics");
  await userEvent.click(screen.getByRole("button", { name: "Start" }));
  await vi.waitFor(() => expect(state.newNotebook).toHaveBeenCalledWith("Statistics"));
});

it("stays on the topic when setup cannot be saved, so the learner can try again", async () => {
  setup();
  state.completeOnboarding.mockRejectedValueOnce(new Error("offline"));
  await using screen = await mount(true);
  await userEvent.click(screen.getByRole("button", { name: "Continue" }));
  await userEvent.fill(screen.getByRole("textbox"), "Statistics");
  await userEvent.click(screen.getByRole("button", { name: "Start" }));
  await expect.element(screen.getByRole("button", { name: "Start" })).toBeEnabled();
  expect(state.newNotebook).not.toHaveBeenCalled();

  await userEvent.click(screen.getByRole("button", { name: "Start" }));
  await vi.waitFor(() => expect(state.newNotebook).toHaveBeenCalledWith("Statistics"));
});
