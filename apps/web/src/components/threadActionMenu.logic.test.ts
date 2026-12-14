import { describe, expect, it } from "vite-plus/test";
import { buildThreadActionMenuItems } from "./threadActionMenu.logic";

describe("buildThreadActionMenuItems", () => {
  it("keeps find available when the session is read-only", () => {
    const items = buildThreadActionMenuItems({
      canFind: true,
      canOperate: false,
      isRunning: false,
    });
    expect(items.filter((item) => !item.disabled).map((item) => item.id)).toEqual(["find"]);
  });
  it("disables archive while the tutor is running", () => {
    const items = buildThreadActionMenuItems({ canFind: false, canOperate: true, isRunning: true });
    expect(items.find((item) => item.id === "archive")?.disabled).toBe(true);
  });
});
