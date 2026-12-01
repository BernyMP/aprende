export const COLLAPSED_SIDEBAR_TITLEBAR_INSET_CLASS =
  "[[data-sidebar-state=collapsed]_&]:pl-[var(--workspace-titlebar-content-left)] max-md:[[data-sidebar-state=expanded]_&]:pl-[var(--workspace-titlebar-content-left)]";

/** Controls on the chrome gray: the accent surface matches the gray, so hovers take a sidebar row shade. */
export const WORKSPACE_CHROME_CONTROLS_CLASS = "[--accent:var(--sidebar-row-active)]";

/** A view's top strip: chrome gray, like the sidebar, above the reading surface. */
export const WORKSPACE_CHROME_STRIP_CLASS = `bg-(--app-chrome-background) ${WORKSPACE_CHROME_CONTROLS_CLASS}`;
