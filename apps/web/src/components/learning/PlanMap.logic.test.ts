import { describe, expect, it } from "vite-plus/test";

import { planProgress } from "./PlanMap.logic";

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
});
