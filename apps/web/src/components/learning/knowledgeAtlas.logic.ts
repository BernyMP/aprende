import type { LearningChain, LearningProposition, LearningReview } from "@aprende/contracts";

export type AtlasNodeHealth = "due" | "fading" | "untested" | "fresh";

export interface AtlasNodeHealthInfo {
  readonly health: AtlasNodeHealth;
  readonly fragileFoundation: boolean;
  readonly implicitBoosts: number;
  readonly retrievability: number | null;
}

export interface AtlasNode {
  readonly id: string;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly layer: number;
  readonly standalone: boolean;
}

export interface AtlasEdge {
  readonly id: string;
  readonly from: string;
  readonly to: string;
  readonly path: string;
}

export interface AtlasLayout {
  readonly nodes: ReadonlyArray<AtlasNode>;
  readonly edges: ReadonlyArray<AtlasEdge>;
  readonly width: number;
  readonly height: number;
  readonly hasChains: boolean;
  readonly shelfY: number | null;
}

export const ATLAS_NODE_WIDTH = 224;
export const ATLAS_NODE_HEIGHT = 84;

const GAP_X = 44;
const GAP_Y = 76;
const PADDING = 48;
const SHELF_GAP_Y = 88;
const SHELF_ROW_GAP_Y = 28;
const FADING_ELAPSED_SHARE = 2 / 3;
const FADING_RETRIEVABILITY = 0.85;

/**
 * Classifies an idea's memory state to match the FSRS review schedule, alongside its FIRe
 * implicit reinforcement count and whether any upstream premise is currently fragile.
 */
export function atlasNodeHealth(
  review: LearningReview | undefined,
  nowMs: number = Date.now(),
): AtlasNodeHealthInfo {
  const fragileFoundation = (review?.fragilePremiseIds?.length ?? 0) > 0;
  const implicitBoosts = review?.implicitBoosts ?? 0;
  if (review === undefined) {
    return { health: "untested", fragileFoundation, implicitBoosts, retrievability: null };
  }
  const retrievability = Math.max(0, Math.min(1, review.retrievability));
  if (review.due) {
    return { health: "due", fragileFoundation, implicitBoosts, retrievability };
  }
  if (review.lastReviewedAt === null) {
    return { health: "untested", fragileFoundation, implicitBoosts, retrievability };
  }
  const fromMs = Date.parse(review.lastReviewedAt);
  const dueMs = Date.parse(review.dueAt);
  const spanMs = dueMs - fromMs;
  const elapsed = Number.isFinite(spanMs) && spanMs > 0 ? (nowMs - fromMs) / spanMs : 1;
  const health: AtlasNodeHealth =
    elapsed >= FADING_ELAPSED_SHARE || retrievability < FADING_RETRIEVABILITY ? "fading" : "fresh";
  return { health, fragileFoundation, implicitBoosts, retrievability };
}

type ChainLike = Pick<LearningChain, "premises" | "conclusion">;

/** Direct premise ids that `id` follows from, deduplicated and self-loop-free. */
export function premisesOf(id: string, chains: ReadonlyArray<ChainLike>): ReadonlyArray<string> {
  const seen = new Set<string>();
  const result: Array<string> = [];
  for (const chain of chains) {
    if (chain.conclusion !== id) continue;
    for (const premise of chain.premises) {
      if (premise === id || seen.has(premise)) continue;
      seen.add(premise);
      result.push(premise);
    }
  }
  return result;
}

/** Direct conclusion ids that build on `id`, deduplicated and self-loop-free. */
export function dependentsOf(id: string, chains: ReadonlyArray<ChainLike>): ReadonlyArray<string> {
  const seen = new Set<string>();
  const result: Array<string> = [];
  for (const chain of chains) {
    if (chain.conclusion === id || seen.has(chain.conclusion)) continue;
    if (!chain.premises.includes(id)) continue;
    seen.add(chain.conclusion);
    result.push(chain.conclusion);
  }
  return result;
}

/** All transitive upstream ancestor ids of `id` (cycle-safe, excluding `id`). */
export function upstreamOf(id: string, chains: ReadonlyArray<ChainLike>): ReadonlySet<string> {
  const parents = new Map<string, Array<string>>();
  for (const chain of chains) {
    const list = parents.get(chain.conclusion) ?? [];
    for (const premise of chain.premises) {
      if (premise !== chain.conclusion && !list.includes(premise)) list.push(premise);
    }
    parents.set(chain.conclusion, list);
  }
  const visited = new Set<string>();
  const queue = [...(parents.get(id) ?? [])];
  while (queue.length > 0) {
    const current = queue.shift()!;
    if (current === id || visited.has(current)) continue;
    visited.add(current);
    for (const next of parents.get(current) ?? []) {
      if (next !== id && !visited.has(next)) queue.push(next);
    }
  }
  return visited;
}

/** All transitive downstream descendant ids of `id` (cycle-safe, excluding `id`). */
export function downstreamOf(id: string, chains: ReadonlyArray<ChainLike>): ReadonlySet<string> {
  const children = new Map<string, Array<string>>();
  for (const chain of chains) {
    for (const premise of chain.premises) {
      if (premise === chain.conclusion) continue;
      const list = children.get(premise) ?? [];
      if (!list.includes(chain.conclusion)) list.push(chain.conclusion);
      children.set(premise, list);
    }
  }
  const visited = new Set<string>();
  const queue = [...(children.get(id) ?? [])];
  while (queue.length > 0) {
    const current = queue.shift()!;
    if (current === id || visited.has(current)) continue;
    visited.add(current);
    for (const next of children.get(current) ?? []) {
      if (next !== id && !visited.has(next)) queue.push(next);
    }
  }
  return visited;
}

interface DirectedEdge {
  readonly id: string;
  readonly from: string;
  readonly to: string;
}

/** Removes cycle back-edges via deterministic DFS so longest-path layering always terminates. */
function acyclicEdges(
  nodeIds: ReadonlyArray<string>,
  edges: ReadonlyArray<DirectedEdge>,
): ReadonlyArray<DirectedEdge> {
  const outgoing = new Map<string, Array<DirectedEdge>>();
  const inDegree = new Map<string, number>(nodeIds.map((id) => [id, 0]));
  for (const edge of edges) {
    const list = outgoing.get(edge.from);
    if (list === undefined) outgoing.set(edge.from, [edge]);
    else list.push(edge);
    inDegree.set(edge.to, (inDegree.get(edge.to) ?? 0) + 1);
  }

  // Visit roots first so natural premise-to-conclusion order wins if a cycle exists.
  const roots = nodeIds.filter((id) => (inDegree.get(id) ?? 0) === 0);
  const startOrder = [...roots, ...nodeIds.filter((id) => (inDegree.get(id) ?? 0) > 0)];

  const state = new Map<string, "visiting" | "done">();
  const backEdgeIds = new Set<string>();

  const visit = (id: string) => {
    state.set(id, "visiting");
    for (const edge of outgoing.get(id) ?? []) {
      const targetState = state.get(edge.to);
      if (targetState === "visiting") {
        backEdgeIds.add(edge.id);
      } else if (targetState === undefined) {
        visit(edge.to);
      }
    }
    state.set(id, "done");
  };

  for (const id of startOrder) {
    if (state.get(id) === undefined) visit(id);
  }

  return edges.filter((edge) => !backEdgeIds.has(edge.id));
}

function edgeBezierPath(source: AtlasNode, target: AtlasNode): string {
  if (source.y < target.y) {
    const sx = source.x + source.width / 2;
    const sy = source.y + source.height;
    const tx = target.x + target.width / 2;
    const ty = target.y;
    const dy = Math.max(32, (ty - sy) * 0.5);
    return `M ${sx} ${sy} C ${sx} ${sy + dy}, ${tx} ${ty - dy}, ${tx} ${ty}`;
  }
  const sx = source.x + source.width / 2;
  const sy = source.y;
  const tx = target.x + target.width / 2;
  const ty = target.y + target.height;
  const bow = Math.max(88, Math.abs(source.y - target.y) * 0.35);
  return `M ${sx} ${sy} C ${sx + bow} ${sy - 44}, ${tx + bow} ${ty + 44}, ${tx} ${ty}`;
}

/**
 * Pure, deterministic layered layout for the knowledge atlas:
 * connected propositions sit in longest-path topological layers sorted by a 2-pass barycenter
 * sweep, while standalone propositions rest in a calm multi-column shelf underneath.
 */
export function layoutKnowledgeAtlas(
  propositions: ReadonlyArray<Pick<LearningProposition, "id">>,
  chains: ReadonlyArray<ChainLike>,
): AtlasLayout {
  if (propositions.length === 0) {
    return { nodes: [], edges: [], width: 0, height: 0, hasChains: false, shelfY: null };
  }

  const known = new Set(propositions.map((proposition) => proposition.id));
  const edgeKeys = new Set<string>();
  const rawEdges: Array<DirectedEdge> = [];
  for (const chain of chains) {
    if (!known.has(chain.conclusion)) continue;
    for (const premise of chain.premises) {
      if (premise === chain.conclusion || !known.has(premise)) continue;
      const id = `${premise}->${chain.conclusion}`;
      if (edgeKeys.has(id)) continue;
      edgeKeys.add(id);
      rawEdges.push({ id, from: premise, to: chain.conclusion });
    }
  }

  const connectedSet = new Set<string>();
  for (const edge of rawEdges) {
    connectedSet.add(edge.from);
    connectedSet.add(edge.to);
  }

  const connectedIds = propositions
    .map((proposition) => proposition.id)
    .filter((id) => connectedSet.has(id));
  const standaloneIds = propositions
    .map((proposition) => proposition.id)
    .filter((id) => !connectedSet.has(id));

  const layers: Array<Array<string>> = [];
  const layerOf = new Map<string, number>();

  if (connectedIds.length > 0) {
    const dagEdges = acyclicEdges(connectedIds, rawEdges);
    const dagParents = new Map<string, Array<string>>();
    const dagChildren = new Map<string, Array<string>>();
    for (const edge of dagEdges) {
      const pList = dagParents.get(edge.to) ?? [];
      pList.push(edge.from);
      dagParents.set(edge.to, pList);
      const cList = dagChildren.get(edge.from) ?? [];
      cList.push(edge.to);
      dagChildren.set(edge.from, cList);
    }

    const computeLayer = (id: string): number => {
      const cached = layerOf.get(id);
      if (cached !== undefined) return cached;
      const parents = dagParents.get(id) ?? [];
      const value =
        parents.length === 0 ? 0 : Math.max(...parents.map((parent) => computeLayer(parent))) + 1;
      layerOf.set(id, value);
      return value;
    };
    for (const id of connectedIds) {
      const depth = computeLayer(id);
      (layers[depth] ??= []).push(id);
    }

    // 2-pass barycenter sort (top-down then bottom-up, twice) to reduce edge crossings.
    const positionOf = () => {
      const pos = new Map<string, number>();
      for (const row of layers) {
        const count = row.length;
        row.forEach((id, index) => pos.set(id, (index + 0.5) / count));
      }
      return pos;
    };
    const sortRow = (row: Array<string>, neighbors: ReadonlyMap<string, ReadonlyArray<string>>) => {
      const pos = positionOf();
      const ranked = row.map((id, index) => {
        const linked = (neighbors.get(id) ?? []).flatMap((neighbor) => {
          const p = pos.get(neighbor);
          return p === undefined ? [] : [p];
        });
        const score =
          linked.length === 0
            ? (index + 0.5) / row.length
            : linked.reduce((sum, value) => sum + value, 0) / linked.length;
        return { id, index, score };
      });
      ranked.sort((left, right) => left.score - right.score || left.index - right.index);
      return ranked.map((entry) => entry.id);
    };

    for (let pass = 0; pass < 2; pass += 1) {
      for (let depth = 1; depth < layers.length; depth += 1) {
        layers[depth] = sortRow(layers[depth]!, dagParents);
      }
      for (let depth = layers.length - 2; depth >= 0; depth -= 1) {
        layers[depth] = sortRow(layers[depth]!, dagChildren);
      }
    }
  }

  const rowWidth = (count: number) =>
    count <= 0 ? 0 : count * ATLAS_NODE_WIDTH + (count - 1) * GAP_X;

  const maxConnectedCols = layers.reduce((max, row) => Math.max(max, row.length), 0);
  const connectedWidth = rowWidth(maxConnectedCols);

  const shelfCols =
    standaloneIds.length === 0
      ? 0
      : connectedIds.length === 0
        ? Math.min(standaloneIds.length, 4)
        : Math.min(
            standaloneIds.length,
            Math.max(3, Math.floor((connectedWidth + GAP_X) / (ATLAS_NODE_WIDTH + GAP_X))),
          );
  const shelfWidth = rowWidth(shelfCols);
  const contentWidth = Math.max(connectedWidth, shelfWidth, ATLAS_NODE_WIDTH);

  const placedNodes: Array<AtlasNode> = [];
  const placedById = new Map<string, AtlasNode>();

  layers.forEach((row, depth) => {
    const startX = PADDING + (contentWidth - rowWidth(row.length)) / 2;
    const y = PADDING + depth * (ATLAS_NODE_HEIGHT + GAP_Y);
    row.forEach((id, index) => {
      const node: AtlasNode = {
        id,
        x: startX + index * (ATLAS_NODE_WIDTH + GAP_X),
        y,
        width: ATLAS_NODE_WIDTH,
        height: ATLAS_NODE_HEIGHT,
        layer: depth,
        standalone: false,
      };
      placedNodes.push(node);
      placedById.set(id, node);
    });
  });

  const connectedBottom =
    layers.length === 0
      ? PADDING
      : PADDING + (layers.length - 1) * (ATLAS_NODE_HEIGHT + GAP_Y) + ATLAS_NODE_HEIGHT;

  const shelfY =
    connectedIds.length > 0 && standaloneIds.length > 0 ? connectedBottom + SHELF_GAP_Y / 2 : null;
  const shelfStartY = connectedIds.length > 0 ? connectedBottom + SHELF_GAP_Y : PADDING;

  if (standaloneIds.length > 0 && shelfCols > 0) {
    const shelfStartX = PADDING + (contentWidth - shelfWidth) / 2;
    standaloneIds.forEach((id, index) => {
      const col = index % shelfCols;
      const row = Math.floor(index / shelfCols);
      const node: AtlasNode = {
        id,
        x: shelfStartX + col * (ATLAS_NODE_WIDTH + GAP_X),
        y: shelfStartY + row * (ATLAS_NODE_HEIGHT + SHELF_ROW_GAP_Y),
        width: ATLAS_NODE_WIDTH,
        height: ATLAS_NODE_HEIGHT,
        layer: layers.length + row,
        standalone: true,
      };
      placedNodes.push(node);
      placedById.set(id, node);
    });
  }

  const edges: Array<AtlasEdge> = rawEdges.flatMap((edge) => {
    const source = placedById.get(edge.from);
    const target = placedById.get(edge.to);
    if (source === undefined || target === undefined) return [];
    return [
      {
        id: edge.id,
        from: edge.from,
        to: edge.to,
        path: edgeBezierPath(source, target),
      },
    ];
  });

  const maxBottom = placedNodes.reduce((max, node) => Math.max(max, node.y + node.height), PADDING);

  return {
    nodes: placedNodes,
    edges,
    width: contentWidth + PADDING * 2,
    height: maxBottom + PADDING,
    hasChains: edges.length > 0,
    shelfY,
  };
}
