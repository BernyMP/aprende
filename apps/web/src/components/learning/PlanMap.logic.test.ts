import { describe, expect, it } from "vite-plus/test";

import { layoutPlan, PLAN_START_ID, planProgress, planProgressText } from "./PlanMap.logic";

const plan = (edges: ReadonlyArray<readonly [string, string]>) => ({
  nodes: [...new Set(edges.flat())].map((id) => ({ id, title: id })),
  edges: edges.map(([from, to]) => ({ from, to })),
});

const lanePlan = plan([
  ["annotations", "objects"],
  ["annotations", "generics"],
  ["objects", "unions"],
  ["unions", "narrowing"],
  ["generics", "narrowing"],
  ["narrowing", "real"],
  ["generics", "real"],
]);

const crossings = (layout: ReturnType<typeof layoutPlan>) =>
  layout.edges.flatMap((edge) =>
    edge.points.flatMap((point) =>
      layout.nodes
        .filter(
          (node) =>
            node.id !== edge.from &&
            node.id !== edge.to &&
            point.x > node.x &&
            point.x < node.x + node.width &&
            point.y >= node.y &&
            point.y <= node.y + node.height,
        )
        .map((node) => `${edge.from}->${edge.to} over ${node.id}`),
    ),
  );

describe("layoutPlan", () => {
  it("routes an edge that skips layers beside the nodes it passes", () => {
    const layout = layoutPlan(lanePlan);
    const byId = new Map(layout.nodes.map((node) => [node.id, node]));
    expect(crossings(layout)).toEqual([]);
    // Two skipped layers, so two lanes, each entered and left.
    expect(
      layout.edges.find((edge) => edge.from === "generics" && edge.to === "real")?.points,
    ).toHaveLength(6);
    expect(layout.edges.every((edge) => byId.get(edge.from)!.y < byId.get(edge.to)!.y)).toBe(true);
    expect(layout.nodes.filter((node) => node.goal).map((node) => node.id)).toEqual(["real"]);
    expect(
      layout.edges.filter((edge) => edge.from === PLAN_START_ID).map((edge) => edge.to),
    ).toEqual(["annotations"]);
    expect([layout.width, layout.compact]).toEqual([404, false]);
  });

  it("narrows steps to fit a panel, and keeps the thread column's map as it was", () => {
    const wide = plan([
      ["a", "b"],
      ["a", "c"],
      ["a", "d"],
      ["b", "e"],
      ["c", "e"],
      ["d", "e"],
    ]);
    expect([layoutPlan(wide).width, layoutPlan(wide).compact]).toEqual([616, false]);
    for (const layout of [layoutPlan(wide, 320), layoutPlan(lanePlan, 320)]) {
      expect(layout.width).toBeLessThanOrEqual(320);
      expect(layout.nodes.every((node) => node.x >= 0 && node.x + node.width <= 320)).toBe(true);
      expect(crossings(layout)).toEqual([]);
    }
    expect(layoutPlan(wide, 320).compact).toBe(true);
  });
});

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
