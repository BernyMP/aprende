import { DEFAULT_CLIENT_SETTINGS, EnvironmentId, ProjectId } from "@aprende/contracts";
import type { AnyRouter } from "@tanstack/react-router";
import { describe, expect, it, vi } from "vite-plus/test";

import * as commandPalette from "../commandPaletteBus";
import * as settings from "../hooks/useSettings";
import * as threadActions from "../lib/chatThreadActions";
import * as entities from "../state/entities";
import type { Project } from "../types";
import { installChatRouteCommands } from "./chatRouteCommands";
import * as dispatcher from "./dispatcher";

function project(id: string): Project {
  return {
    id: ProjectId.make(id),
    environmentId: EnvironmentId.make("local"),
    title: id,
    workspaceRoot: `/projects/${id}`,
    repositoryIdentity: null,
    defaultModelSelection: null,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    scripts: [],
  };
}

describe("new thread commands", () => {
  it.each([
    { mode: "normal", count: 2, command: "chat.new", developerMode: true, result: "picker" },
    { mode: "boring", count: 2, command: "chat.new", developerMode: true, result: "picker" },
    { mode: "boring", count: 1, command: "chat.new", developerMode: true, result: "start" },
    { mode: "boring", count: 1, command: "chat.new", developerMode: false, result: "start" },
    { mode: "legacy", count: 2, command: "chat.new", developerMode: true, result: "start" },
    { mode: "boring", count: 2, command: "chat.newLocal", developerMode: true, result: "start" },
    { mode: "boring", count: 2, command: "chat.newLocal", developerMode: false, result: "none" },
  ] as const)(
    "$mode sidebar, $count projects, $command, developerMode=$developerMode: $result",
    (scenario) => {
      using _settings = vi.spyOn(settings, "getClientSettings").mockReturnValue({
        ...DEFAULT_CLIENT_SETTINGS,
        boringSidebarEnabled: scenario.mode === "boring",
        legacySidebarEnabled: scenario.mode === "legacy",
        developerMode: scenario.developerMode,
      });
      using _projects = vi
        .spyOn(entities, "readProjects")
        .mockReturnValue([project("active"), project("idle")].slice(0, scenario.count));
      using openPicker = vi
        .spyOn(commandPalette, "openCommandPalette")
        .mockImplementation(() => {});
      using startLocal = vi
        .spyOn(threadActions, "startNewThreadFromContext")
        .mockResolvedValue(true);
      using register = vi.spyOn(dispatcher, "registerCommands").mockReturnValue(() => {});
      const router = { state: { matches: [] } } as unknown as AnyRouter;
      using stack = new DisposableStack();
      stack.defer(installChatRouteCommands(router));
      const commands = register.mock.calls[0]![0];
      const event = {
        preventDefault: vi.fn(),
        stopPropagation: vi.fn(),
      } as unknown as KeyboardEvent;

      commands[scenario.command]!(event);

      expect(openPicker).toHaveBeenCalledTimes(scenario.result === "picker" ? 1 : 0);
      expect(startLocal).toHaveBeenCalledTimes(scenario.result === "start" ? 1 : 0);
    },
  );
});
