import type { AnyRouter } from "@tanstack/react-router";
import { isCommandPaletteOpen } from "../commandPaletteBus";
import { isAppModalPage } from "../components/sidebar/mainAppLocation";
import { requestWorkspaceFocus } from "../lib/workspaceFocus";
import { useThreadSelectionStore } from "../threadSelectionStore";
import { type CommandHandler, registerCommands } from "./dispatcher";

export async function focusStart(router: AnyRouter) {
  await router.navigate({ to: "/" });
  requestWorkspaceFocus({
    area: "home",
    selector: 'textarea, input[type="text"], input:not([type]), [contenteditable="true"]',
  });
}

export function installChatRouteCommands(router: AnyRouter) {
  const start: CommandHandler = (event) => {
    event.preventDefault();
    event.stopPropagation();
    if (!event.repeat) void focusStart(router);
  };
  return registerCommands(
    { "chat.new": start, "chat.newLocal": start, "chat.newWithoutProject": start },
    {
      when: () =>
        router.state.matches.some((match) => match.routeId === "/_chat") &&
        !router.state.matches.some((match) => isAppModalPage(match.pathname)) &&
        !isCommandPaletteOpen(),
      onKeyDown: (event) => {
        if (event.key !== "Escape") return false;
        const selection = useThreadSelectionStore.getState();
        if (selection.selectedThreadKeys.size === 0) return false;
        event.preventDefault();
        selection.clearSelection();
      },
    },
  );
}
