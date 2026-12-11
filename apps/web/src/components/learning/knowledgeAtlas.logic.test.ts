import type { LearningReview } from "@aprende/contracts";
import { describe, expect, it } from "vite-plus/test";

import {
  ATLAS_NODE_HEIGHT,
  ATLAS_NODE_WIDTH,
  atlasNodeHealth,
  dependentsOf,
  downstreamOf,
  layoutKnowledgeAtlas,
  premisesOf,
  upstreamOf,
} from "./knowledgeAtlas.logic";

const review = (overrides: Partial<LearningReview> = {}): LearningReview =>
  ({
    propositionId: "p1",
    dueAt: "2026-12-10T00:00:00.000Z",
    due: false,
    retrievability: 0.95,
    lastReviewedAt: "2026-12-01T00:00:00.000Z",
    snoozedUntil: null,
    ...overrides,
  }) as unknown as LearningReview;

const prop = (id: string) => ({ id });

const overlaps = (nodes: ReturnType<typeof layoutKnowledgeAtlas>["nodes"]) => {
  const hits: Array<string> = [];
  for (let i = 0; i < nodes.length; i += 1) {
    const a = nodes[i]!;
    for (let j = i + 1; j < nodes.length; j += 1) {
      const b = nodes[j]!;
      if (
        a.x < b.x + b.width &&
        a.x + a.width > b.x &&
        a.y < b.y + b.height &&
        a.y + a.height > b.y
      ) {
        hits.push(`${a.id}<->${b.id}`);
      }
    }
  }
  return hits;
};

describe("atlasNodeHealth", () => {
  const day = 24 * 60 * 60 * 1000;
  const start = Date.parse("2026-12-01T00:00:00.000Z");

  it("classifies due, untested, fading, and fresh states with FIRe and fragility metadata", () => {
    expect(atlasNodeHealth(undefined, start)).toEqual({
      health: "untested",
      fragileFoundation: false,
      implicitBoosts: 0,
      retrievability: null,
    });

    expect(
      atlasNodeHealth(
        review({ due: true, retrievability: 0.72, implicitBoosts: 3, fragilePremiseIds: ["p0"] }),
        start,
      ),
    ).toEqual({
      health: "due",
      fragileFoundation: true,
      implicitBoosts: 3,
      retrievability: 0.72,
    });

    expect(atlasNodeHealth(review({ lastReviewedAt: null }), start).health).toBe("untested");

    // 3 of 9 days elapsed (33%) with strong retrievability => fresh.
    expect(atlasNodeHealth(review({ retrievability: 0.94 }), start + 3 * day).health).toBe("fresh");

    // 7 of 9 days elapsed (> 2/3) => fading even if retrievability is >= 0.85.
    expect(atlasNodeHealth(review({ retrievability: 0.9 }), start + 7 * day).health).toBe("fading");

    // Low retrievability (< 0.85) => fading even early in the interval.
    expect(atlasNodeHealth(review({ retrievability: 0.8 }), start + 1 * day).health).toBe("fading");
  });
});

describe("graph traversal", () => {
  const chains = [
    { premises: ["a", "b"], conclusion: "c" },
    { premises: ["c"], conclusion: "d" },
    { premises: ["b", "d"], conclusion: "e" },
    // Self-loop and duplicate edge should be ignored.
    { premises: ["a", "c"], conclusion: "c" },
  ];

  it("computes direct premises/dependents and transitive cones", () => {
    expect(premisesOf("c", chains)).toEqual(["a", "b"]);
    expect(dependentsOf("b", chains)).toEqual(["c", "e"]);
    expect([...upstreamOf("e", chains)].toSorted()).toEqual(["a", "b", "c", "d"]);
    expect([...downstreamOf("a", chains)].toSorted()).toEqual(["c", "d", "e"]);
  });

  it("is cycle-safe and never includes the queried node itself", () => {
    const cyclic = [
      { premises: ["a"], conclusion: "b" },
      { premises: ["b"], conclusion: "c" },
      { premises: ["c"], conclusion: "a" },
    ];
    expect([...upstreamOf("a", cyclic)].toSorted()).toEqual(["b", "c"]);
    expect([...downstreamOf("a", cyclic)].toSorted()).toEqual(["b", "c"]);
  });
});

describe("layoutKnowledgeAtlas", () => {
  it("handles empty and standalone-only graphs cleanly", () => {
    expect(layoutKnowledgeAtlas([], [])).toEqual({
      nodes: [],
      edges: [],
      width: 0,
      height: 0,
      hasChains: false,
      shelfY: null,
    });

    const solo = layoutKnowledgeAtlas(["a", "b", "c", "d", "e"].map(prop), []);
    expect(solo.hasChains).toBe(false);
    expect(solo.shelfY).toBeNull();
    expect(solo.nodes).toHaveLength(5);
    expect(solo.nodes.every((node) => node.standalone)).toBe(true);
    expect(
      solo.nodes.every(
        (node) => node.width === ATLAS_NODE_WIDTH && node.height === ATLAS_NODE_HEIGHT,
      ),
    ).toBe(true);
    expect(overlaps(solo.nodes)).toEqual([]);
  });

  it("layers connected nodes by longest path, minimizes crossings, and places standalone ideas on a shelf", () => {
    const props = ["a", "b", "c", "d", "e", "solo-1", "solo-2"].map(prop);
    const chains = [
      { premises: ["a"], conclusion: "d" },
      { premises: ["b"], conclusion: "c" },
      { premises: ["a", "c"], conclusion: "e" },
      // Dangling chain to unknown node is ignored.
      { premises: ["missing"], conclusion: "a" },
    ];
    const layout = layoutKnowledgeAtlas(props, chains);
    const byId = new Map(layout.nodes.map((node) => [node.id, node]));

    expect(layout.hasChains).toBe(true);
    expect(layout.shelfY).not.toBeNull();
    expect(overlaps(layout.nodes)).toEqual([]);

    // Longest path: a,b at layer 0; c,d at layer 1; e at layer 2.
    expect(byId.get("a")!.layer).toBe(0);
    expect(byId.get("b")!.layer).toBe(0);
    expect(byId.get("c")!.layer).toBe(1);
    expect(byId.get("d")!.layer).toBe(1);
    expect(byId.get("e")!.layer).toBe(2);

    // Every downward edge goes strictly down and has a valid cubic Bézier path.
    expect(layout.edges).toHaveLength(4);
    for (const edge of layout.edges) {
      expect(byId.get(edge.from)!.y).toBeLessThan(byId.get(edge.to)!.y);
      expect(edge.path.startsWith("M ")).toBe(true);
      expect(edge.path).toContain(" C ");
    }

    // Barycenter sort aligns a above d and b above c so their edges do not cross.
    const aLeftOfB = byId.get("a")!.x < byId.get("b")!.x;
    const dLeftOfC = byId.get("d")!.x < byId.get("c")!.x;
    expect(aLeftOfB).toBe(dLeftOfC);

    // Standalone ideas sit below the shelf divider.
    expect(byId.get("solo-1")!.standalone).toBe(true);
    expect(byId.get("solo-1")!.y).toBeGreaterThan(layout.shelfY!);
    expect(byId.get("solo-2")!.y).toBeGreaterThan(layout.shelfY!);
  });

  it("handles cyclic derivation chains without infinite loops or overlap", () => {
    const layout = layoutKnowledgeAtlas(["a", "b", "c"].map(prop), [
      { premises: ["a"], conclusion: "b" },
      { premises: ["b"], conclusion: "c" },
      { premises: ["c"], conclusion: "a" },
    ]);
    expect(layout.nodes).toHaveLength(3);
    expect(layout.edges).toHaveLength(3);
    expect(overlaps(layout.nodes)).toEqual([]);
    expect(Number.isFinite(layout.width) && Number.isFinite(layout.height)).toBe(true);
  });
});
