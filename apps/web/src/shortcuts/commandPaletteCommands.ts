import type { AnyRouter } from "@tanstack/react-router";

import {
  dispatchCommandPalette,
  isCommandPaletteMounted,
  useCommandPaletteStore,
} from "../commandPaletteStore";
import { toastManager } from "../components/ui/toast";
import { getThemeSnapshot, setAppearanceMode } from "../hooks/useTheme";
import { scopeProjectRef } from "@aprende/client-runtime/environment";

import { readProject, readThreadShell } from "../state/entities";
import { resolveThreadRouteTarget } from "../threadRoutes";
import { type CommandScopeOptions, registerCommands } from "./dispatcher";

function consume(event: KeyboardEvent): void {
  event.preventDefault();
  event.stopPropagation();
}

/**
 * Palette and theme shortcuts. They read the route, panels and theme
 * when the key is pressed, and are live only while the palette is mounted.
 */
export function installCommandPaletteCommands(
  router: AnyRouter,
  options: Pick<CommandScopeOptions, "keybindings"> = {},
): () => void {
  return registerCommands(
    {
      "appearance.cycle": (event) => {
        consume(event);
        if (event.repeat) return;
        const { appearanceMode } = getThemeSnapshot();
        const nextMode =
          appearanceMode === "system" ? "light" : appearanceMode === "light" ? "dark" : "system";
        if (!setAppearanceMode(nextMode)) {
          toastManager.add({ type: "error", title: "Could not save the color scheme" });
          return;
        }
        toastManager.add({
          id: "appearance-cycle",
          title: `Appearance: ${nextMode}`,
          timeout: 1500,
        });
      },
      "knowledge.open": (event) => {
        consume(event);
        dispatchCommandPalette(false);
        void router.navigate({ to: "/knowledge" });
      },
      "knowledge.review": (event) => {
        consume(event);
        dispatchCommandPalette(false);
        void router.navigate({ to: "/knowledge", search: { view: "due" } });
      },
      "notebooks.open": (event) => {
        consume(event);
        dispatchCommandPalette(false);
        void router.navigate({ to: "/" });
      },
      "notebook.open": (event) => {
        const params = router.state.matches.at(-1)?.params ?? {};
        const target = resolveThreadRouteTarget(params);
        const thread = target?.kind === "server" ? readThreadShell(target.threadRef) : null;
        if (thread === null) return false;
        if (readProject(scopeProjectRef(thread.environmentId, thread.projectId))?.isScratch)
          return false;
        consume(event);
        dispatchCommandPalette(false);
        void router.navigate({
          to: "/notebook/$environmentId/$projectId",
          params: { environmentId: thread.environmentId, projectId: thread.projectId },
        });
      },
      "commandPalette.toggle": (event) => {
        consume(event);
        if (!event.repeat) dispatchCommandPalette(!useCommandPaletteStore.getState().open);
      },
    },
    {
      ...options,
      when: isCommandPaletteMounted,
    },
  );
}
