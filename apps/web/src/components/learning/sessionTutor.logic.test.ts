import { DEFAULT_SERVER_SETTINGS, ProjectId, type ServerProvider } from "@aprende/contracts";
import { expect, it } from "vite-plus/test";

import { sessionTutorSelection } from "./sessionTutor.logic";

const tutor = (driver: string, overrides: object = {}) =>
  ({
    driver,
    instanceId: driver,
    enabled: true,
    installed: true,
    status: "ready",
    auth: { status: "authenticated" },
    models: [{ slug: `${driver}-model`, name: driver, isCustom: false, isDefault: true }],
    ...overrides,
  }) as unknown as ServerProvider;

const missing = { installed: false, status: "error", auth: { status: "unknown" } };
const codexChosen = { instanceId: "codex", model: "codex-model" } as never;

it.each([
  [
    "the configured tutor is not installed and another can run",
    [tutor("claudeAgent"), tutor("codex", missing)],
    { instanceId: "claudeAgent", model: "claudeAgent-model" },
  ],
  ["the configured tutor can run", [tutor("claudeAgent"), tutor("codex")], codexChosen],
  [
    "the configured tutor only carries a warning",
    [tutor("claudeAgent"), tutor("codex", { status: "warning" })],
    codexChosen,
  ],
  [
    "the configured tutor is signed out and no other can run",
    [tutor("claudeAgent", missing), tutor("codex", { auth: { status: "unauthenticated" } })],
    null,
  ],
] as const)("picks the tutor for a new session when %s", (_name, providers, expected) => {
  expect(
    sessionTutorSelection({
      providers,
      settings: DEFAULT_SERVER_SETTINGS,
      projectId: ProjectId.make("goal"),
      configured: codexChosen,
    }),
  ).toEqual(expected);
});
