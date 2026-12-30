import type { ContextMenuItem } from "@aprende/contracts";

export type ThreadActionMenuId = "find" | "rename" | "archive" | "delete";
export function threadActionRequiresOperate(action: ThreadActionMenuId) {
  return action !== "find";
}

export function buildThreadActionMenuItems(state: {
  canFind: boolean;
  canOperate: boolean;
  isRunning: boolean;
}): ReadonlyArray<ContextMenuItem<ThreadActionMenuId>> {
  const items: ContextMenuItem<ThreadActionMenuId>[] = [];
  if (state.canFind) items.push({ id: "find", label: "Find in session", icon: "text-search" });
  items.push(
    { id: "rename", label: "Rename session", icon: "pencil" },
    {
      id: "archive",
      label: "Archive session",
      icon: "archive",
      disabled: state.isRunning,
      separatorBefore: true,
    },
    { id: "delete", label: "Delete", icon: "trash", destructive: true },
  );
  return state.canOperate
    ? items
    : items.map((item) =>
        threadActionRequiresOperate(item.id) ? { ...item, disabled: true } : item,
      );
}
