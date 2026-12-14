import { describe, expect, it } from "vite-plus/test";

import { planProgress, planProgressText } from "./PlanMap.logic";

describe("planProgress", () => {
  const nodes = ["a", "b", "c", "d", "e", "f"].map((id) => ({ id }));

  it("counts only verified and answered steps as checked", () => {
    const mastery = new Map([
      ["a", "verified"],
      ["b", "answered"],
      ["c", "shaky"],
      ["d", "started"],
      ["e", "ahead"],
      ["gone", "verified"],
    ] as const);
    expect(planProgress(nodes, mastery)).toEqual({ steps: 6, checked: 2, shaky: 1 });
  });

  it.each([
    [{ steps: 1, checked: 0, shaky: 0 }, "0 of 1 step checked"],
    [{ steps: 5, checked: 2, shaky: 0 }, "2 of 5 steps checked"],
    [{ steps: 5, checked: 2, shaky: 1 }, "2 of 5 steps checked, 1 needs repair"],
    [{ steps: 5, checked: 0, shaky: 2 }, "0 of 5 steps checked, 2 need repair"],
  ] as const)("%j reads %j", (progress, text) => {
    expect(planProgressText(progress)).toBe(text);
  });
});
