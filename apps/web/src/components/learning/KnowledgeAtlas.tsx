import type {
  EnvironmentId,
  LearningChain,
  LearningKnowledgeSession,
  LearningProposition,
  LearningReview,
} from "@aprende/contracts";
import { Link } from "@tanstack/react-router";
import {
  AlertTriangleIcon,
  ArrowDownRightIcon,
  ArrowUpLeftIcon,
  CompassIcon,
  Maximize2Icon,
  MinusIcon,
  PlusIcon,
  SparklesIcon,
  XIcon,
} from "lucide-react";
import { useId, useRef, useState } from "react";

import { observeResize } from "~/lib/observeResize";
import { cn } from "~/lib/utils";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { Textarea } from "../ui/textarea";
import { Kicker } from "./Folio";
import {
  atlasNodeHealth,
  dependentsOf,
  downstreamOf,
  layoutKnowledgeAtlas,
  premisesOf,
  upstreamOf,
  type AtlasLayout,
  type AtlasNode,
  type AtlasNodeHealth,
} from "./knowledgeAtlas.logic";

const MIN_SCALE = 0.35;
const MAX_SCALE = 1.75;
const ZOOM_STEP = 0.15;
const SNOOZE_DAYS = 7;

const shortDate = (iso: string) =>
  new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric" });

const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));

interface ViewportTransform {
  readonly x: number;
  readonly y: number;
  readonly scale: number;
}

interface CanvasSize {
  readonly width: number;
  readonly height: number;
}

const HEALTH_LABEL: Record<AtlasNodeHealth, string> = {
  fresh: "Fresh",
  fading: "Fading",
  due: "Due",
  untested: "Untested",
};

const HEALTH_BAR_CLASS: Record<AtlasNodeHealth, string> = {
  fresh: "bg-correct",
  fading: "bg-warning",
  due: "bg-wrong-pick",
  untested: "bg-muted-foreground/40",
};

const HEALTH_BADGE_VARIANT: Record<AtlasNodeHealth, "success" | "warning" | "error" | "secondary"> =
  {
    fresh: "success",
    fading: "warning",
    due: "error",
    untested: "secondary",
  };

function fittedTransform(size: CanvasSize | null, layout: AtlasLayout): ViewportTransform {
  if (size === null || size.width <= 0 || size.height <= 0 || layout.width <= 0) {
    return { x: 0, y: 0, scale: 1 };
  }
  const pad = 24;
  const availableW = Math.max(120, size.width - pad * 2);
  const availableH = Math.max(120, size.height - pad * 2);
  const scale = clamp(Math.min(availableW / layout.width, availableH / layout.height, 1), 0.45, 1);
  return {
    scale,
    x: (size.width - layout.width * scale) / 2,
    y: Math.max(pad, (size.height - layout.height * scale) / 2),
  };
}

export interface KnowledgeAtlasProps {
  readonly environmentId: EnvironmentId;
  readonly propositions: ReadonlyArray<LearningProposition>;
  readonly allPropositionsById: ReadonlyMap<string, LearningProposition>;
  readonly chains: ReadonlyArray<LearningChain>;
  readonly reviewsById: ReadonlyMap<string, LearningReview>;
  readonly sessionsById: ReadonlyMap<string, LearningKnowledgeSession>;
  readonly includedByPropositionId: ReadonlyMap<
    string,
    ReadonlyArray<{ readonly id: string; readonly name: string }>
  >;
  readonly onPractice: (propositions: ReadonlyArray<LearningProposition>) => void;
  readonly practicing: boolean;
  readonly canPractice: boolean;
  readonly onSnooze: (propositionId: string, days: number | null) => void;
  readonly busy: boolean;
  readonly onEdit:
    | ((proposition: LearningProposition, name: string, statement: string) => Promise<boolean>)
    | null;
  readonly onDelete: ((proposition: LearningProposition) => void) | null;
  readonly onUnmerge: ((id: string, keptId: string) => void) | null;
}

export function KnowledgeAtlas(props: KnowledgeAtlasProps) {
  const {
    environmentId,
    propositions,
    allPropositionsById,
    chains,
    reviewsById,
    sessionsById,
    includedByPropositionId,
  } = props;

  const markerBaseId = useId();
  const [canvasSize, setCanvasSize] = useState<CanvasSize | null>(null);
  const [transform, setTransform] = useState<ViewportTransform | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const [frontierOnly, setFrontierOnly] = useState(false);

  const dragRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    originX: number;
    originY: number;
    moved: boolean;
  } | null>(null);

  const layout = layoutKnowledgeAtlas(propositions, chains);
  const nodesById = new Map(layout.nodes.map((node) => [node.id, node]));
  const visibleById = new Map(propositions.map((proposition) => [proposition.id, proposition]));
  const frontierIds = new Set(
    propositions
      .filter((proposition) => reviewsById.get(proposition.id)?.isFrontier === true)
      .map((proposition) => proposition.id),
  );
  const frontierHighlight = frontierOnly && frontierIds.size > 0;

  const activeSelectedId = selectedId !== null && visibleById.has(selectedId) ? selectedId : null;
  const activeHoveredId = hoveredId !== null && visibleById.has(hoveredId) ? hoveredId : null;
  const focusId = activeSelectedId ?? activeHoveredId;

  const upstream = focusId === null ? new Set<string>() : upstreamOf(focusId, chains);
  const downstream = focusId === null ? new Set<string>() : downstreamOf(focusId, chains);

  const effective = transform ?? fittedTransform(canvasSize, layout);

  const bindCanvas = (element: HTMLDivElement | null) => {
    if (element === null) return;
    const stopResize = observeResize(element, () => {
      setCanvasSize({ width: element.clientWidth, height: element.clientHeight });
    });
    const preventPinchZoom = (event: WheelEvent) => {
      if (event.ctrlKey || event.metaKey) event.preventDefault();
    };
    element.addEventListener("wheel", preventPinchZoom, { passive: false });
    return () => {
      stopResize();
      element.removeEventListener("wheel", preventPinchZoom);
    };
  };

  const zoomAt = (nextScale: number, anchorX: number, anchorY: number) => {
    const clamped = clamp(nextScale, MIN_SCALE, MAX_SCALE);
    const ratio = clamped / effective.scale;
    setTransform({
      scale: clamped,
      x: anchorX - (anchorX - effective.x) * ratio,
      y: anchorY - (anchorY - effective.y) * ratio,
    });
  };

  const zoomCentered = (delta: number) => {
    const cx = (canvasSize?.width ?? 640) / 2;
    const cy = (canvasSize?.height ?? 420) / 2;
    zoomAt(effective.scale + delta, cx, cy);
  };

  const focusNode = (id: string) => {
    if (!visibleById.has(id)) return;
    setSelectedId(id);
    setEditingId(null);
    const node = nodesById.get(id);
    if (node === undefined || canvasSize === null) return;
    const scale = clamp(Math.max(effective.scale, 0.9), MIN_SCALE, MAX_SCALE);
    setTransform({
      scale,
      x: canvasSize.width / 2 - (node.x + node.width / 2) * scale,
      y: canvasSize.height / 2 - (node.y + node.height / 2) * scale,
    });
  };

  const handlePointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    const target = event.target as HTMLElement | null;
    if (target?.closest("[data-atlas-node], [data-atlas-control]") !== null) return;
    dragRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      originX: effective.x,
      originY: effective.y,
      moved: false,
    };
    event.currentTarget.setPointerCapture(event.pointerId);
    setDragging(true);
  };

  const handlePointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (drag === null || drag.pointerId !== event.pointerId) return;
    const dx = event.clientX - drag.startX;
    const dy = event.clientY - drag.startY;
    if (Math.hypot(dx, dy) > 4) drag.moved = true;
    setTransform({
      scale: effective.scale,
      x: drag.originX + dx,
      y: drag.originY + dy,
    });
  };

  const handlePointerEnd = (event: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (drag === null || drag.pointerId !== event.pointerId) return;
    if (!drag.moved) {
      setSelectedId(null);
      setEditingId(null);
    }
    dragRef.current = null;
    setDragging(false);
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  };

  const handleWheel = (event: React.WheelEvent<HTMLDivElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    if (event.ctrlKey || event.metaKey) {
      const factor = event.deltaY < 0 ? 1.08 : 0.92;
      zoomAt(effective.scale * factor, event.clientX - rect.left, event.clientY - rect.top);
      return;
    }
    setTransform({
      scale: effective.scale,
      x: effective.x - event.deltaX,
      y: effective.y - event.deltaY,
    });
  };

  const selectedProp =
    activeSelectedId === null ? null : (visibleById.get(activeSelectedId) ?? null);

  return (
    <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
      <div
        ref={bindCanvas}
        aria-label="Knowledge atlas canvas"
        className={cn(
          "relative min-h-[24rem] flex-1 overflow-hidden bg-muted/25 select-none",
          dragging ? "cursor-grabbing" : "cursor-grab",
        )}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerEnd}
        onPointerCancel={handlePointerEnd}
        onWheel={handleWheel}
      >
        {/* Top-left legend */}
        <div
          data-atlas-control
          className="absolute top-3 left-3 z-10 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl border border-border bg-card/90 px-3 py-1.5 text-muted-foreground text-xs shadow-xs backdrop-blur-xs"
        >
          {(["fresh", "fading", "due", "untested"] as const).map((status) => (
            <span key={status} className="inline-flex items-center gap-1.5">
              <span aria-hidden className={cn("size-2 rounded-full", HEALTH_BAR_CLASS[status])} />
              <span>{HEALTH_LABEL[status]}</span>
            </span>
          ))}
          <span className="inline-flex items-center gap-1">
            <AlertTriangleIcon aria-hidden className="size-3 text-warning" />
            <span>Shaky foundation</span>
          </span>
          {frontierIds.size > 0 ? (
            <Button
              size="xs"
              variant={frontierHighlight ? "default" : "outline"}
              aria-pressed={frontierHighlight}
              onClick={() => setFrontierOnly((current) => !current)}
            >
              <CompassIcon aria-hidden />
              Frontier ({frontierIds.size})
            </Button>
          ) : null}
        </div>

        {/* Bottom-right zoom controls */}
        <div
          data-atlas-control
          className="absolute right-3 bottom-3 z-10 flex items-center gap-1 rounded-xl border border-border bg-card/90 p-1 shadow-xs backdrop-blur-xs"
        >
          <Button
            size="icon-xs"
            variant="ghost"
            aria-label="Zoom out"
            onClick={() => zoomCentered(-ZOOM_STEP)}
          >
            <MinusIcon aria-hidden />
          </Button>
          <span className="min-w-10 text-center font-ui text-muted-foreground text-xs tabular-nums">
            {Math.round(effective.scale * 100)}%
          </span>
          <Button
            size="icon-xs"
            variant="ghost"
            aria-label="Zoom in"
            onClick={() => zoomCentered(ZOOM_STEP)}
          >
            <PlusIcon aria-hidden />
          </Button>
          <Button
            size="xs"
            variant="ghost"
            aria-label="Fit view"
            onClick={() => setTransform(null)}
          >
            <Maximize2Icon aria-hidden />
            Fit
          </Button>
        </div>

        {/* Transformed spatial scene */}
        <div
          style={{
            width: layout.width,
            height: layout.height,
            transform: `translate(${effective.x}px, ${effective.y}px) scale(${effective.scale})`,
            transformOrigin: "0 0",
          }}
          className="relative"
        >
          {layout.shelfY === null ? null : (
            <div
              style={{ top: layout.shelfY - 12 }}
              className="pointer-events-none absolute inset-x-12 flex items-center gap-3"
            >
              <div className="h-px flex-1 border-t border-dashed border-border" />
              <Kicker as="span">Standalone ideas</Kicker>
              <div className="h-px flex-1 border-t border-dashed border-border" />
            </div>
          )}

          <svg
            aria-hidden
            className="pointer-events-none absolute inset-0 overflow-visible"
            width={layout.width}
            height={layout.height}
          >
            <defs>
              <marker
                id={`${markerBaseId}-default`}
                viewBox="0 0 10 10"
                refX="8"
                refY="5"
                markerWidth="6"
                markerHeight="6"
                orient="auto-start-reverse"
              >
                <path d="M 1 2 L 8 5 L 1 8 z" className="fill-muted-foreground/45" />
              </marker>
              <marker
                id={`${markerBaseId}-info`}
                viewBox="0 0 10 10"
                refX="8"
                refY="5"
                markerWidth="6"
                markerHeight="6"
                orient="auto-start-reverse"
              >
                <path d="M 1 2 L 8 5 L 1 8 z" className="fill-info" />
              </marker>
              <marker
                id={`${markerBaseId}-correct`}
                viewBox="0 0 10 10"
                refX="8"
                refY="5"
                markerWidth="6"
                markerHeight="6"
                orient="auto-start-reverse"
              >
                <path d="M 1 2 L 8 5 L 1 8 z" className="fill-correct" />
              </marker>
              <marker
                id={`${markerBaseId}-dim`}
                viewBox="0 0 10 10"
                refX="8"
                refY="5"
                markerWidth="6"
                markerHeight="6"
                orient="auto-start-reverse"
              >
                <path d="M 1 2 L 8 5 L 1 8 z" className="fill-border" />
              </marker>
            </defs>

            {layout.edges.map((edge) => {
              const isUpstreamEdge =
                focusId !== null &&
                upstream.has(edge.from) &&
                (edge.to === focusId || upstream.has(edge.to));
              const isDownstreamEdge =
                focusId !== null &&
                downstream.has(edge.to) &&
                (edge.from === focusId || downstream.has(edge.from));
              const edgeTone = isUpstreamEdge
                ? "info"
                : isDownstreamEdge
                  ? "correct"
                  : focusId !== null || frontierHighlight
                    ? "dim"
                    : "default";

              return (
                <path
                  key={edge.id}
                  data-atlas-edge={edge.id}
                  d={edge.path}
                  fill="none"
                  strokeLinecap="round"
                  strokeWidth={edgeTone === "info" || edgeTone === "correct" ? 2.2 : 1.5}
                  markerEnd={`url(#${markerBaseId}-${edgeTone})`}
                  className={cn(
                    "transition-[opacity,stroke] duration-150",
                    edgeTone === "info" && "stroke-info opacity-100",
                    edgeTone === "correct" && "stroke-correct opacity-100",
                    edgeTone === "dim" && "stroke-border opacity-30",
                    edgeTone === "default" && "stroke-muted-foreground/45 opacity-85",
                  )}
                />
              );
            })}
          </svg>

          {layout.nodes.map((node) => {
            const proposition = visibleById.get(node.id);
            if (proposition === undefined) return null;
            const review = reviewsById.get(node.id);
            const info = atlasNodeHealth(review);
            const isFrontier = review?.isFrontier === true;
            const coversCount = isFrontier ? (review?.coversCount ?? 0) : 0;
            const isSelected = node.id === activeSelectedId;
            const isUpstreamNode = focusId !== null && upstream.has(node.id);
            const isDownstreamNode = focusId !== null && downstream.has(node.id);
            const receded =
              focusId !== null
                ? !isSelected &&
                  node.id !== focusId &&
                  !isUpstreamNode &&
                  !isDownstreamNode &&
                  !(frontierHighlight && isFrontier)
                : frontierHighlight && !isFrontier;

            return (
              <AtlasNodeCard
                key={node.id}
                node={node}
                proposition={proposition}
                health={info.health}
                fragileFoundation={info.fragileFoundation}
                implicitBoosts={info.implicitBoosts}
                retrievability={info.retrievability}
                isFrontier={isFrontier}
                coversCount={coversCount}
                selected={isSelected}
                cone={isUpstreamNode ? "upstream" : isDownstreamNode ? "downstream" : null}
                receded={receded}
                onSelect={() => {
                  setSelectedId(node.id);
                  setEditingId(null);
                }}
                onHover={(active) => setHoveredId(active ? node.id : null)}
              />
            );
          })}
        </div>
      </div>

      {selectedProp === null ? null : (
        <AtlasInspector
          environmentId={environmentId}
          proposition={selectedProp}
          chains={chains}
          visibleById={visibleById}
          allPropositionsById={allPropositionsById}
          review={reviewsById.get(selectedProp.id)}
          sessionsById={sessionsById}
          included={includedByPropositionId.get(selectedProp.id) ?? []}
          editing={editingId === selectedProp.id}
          onStartEdit={() => setEditingId(selectedProp.id)}
          onCancelEdit={() => setEditingId(null)}
          onClose={() => {
            setSelectedId(null);
            setEditingId(null);
          }}
          onFocusNode={focusNode}
          onPractice={props.onPractice}
          practicing={props.practicing}
          canPractice={props.canPractice}
          onSnooze={props.onSnooze}
          busy={props.busy}
          onEdit={props.onEdit}
          onDelete={props.onDelete}
          onUnmerge={props.onUnmerge}
        />
      )}
    </div>
  );
}

function AtlasNodeCard(props: {
  readonly node: AtlasNode;
  readonly proposition: LearningProposition;
  readonly health: AtlasNodeHealth;
  readonly fragileFoundation: boolean;
  readonly implicitBoosts: number;
  readonly retrievability: number | null;
  readonly isFrontier: boolean;
  readonly coversCount: number;
  readonly selected: boolean;
  readonly cone: "upstream" | "downstream" | null;
  readonly receded: boolean;
  readonly onSelect: () => void;
  readonly onHover: (active: boolean) => void;
}) {
  const {
    node,
    proposition,
    health,
    fragileFoundation,
    implicitBoosts,
    retrievability,
    isFrontier,
    coversCount,
  } = props;
  const gaugeWidth =
    retrievability === null || health === "untested"
      ? null
      : `${Math.max(8, Math.round(retrievability * 100))}%`;

  return (
    <button
      type="button"
      data-atlas-node={node.id}
      data-atlas-frontier={isFrontier ? "true" : undefined}
      data-atlas-receded={props.receded ? "true" : undefined}
      aria-pressed={props.selected}
      style={{
        left: node.x,
        top: node.y,
        width: node.width,
        height: node.height,
      }}
      onClick={props.onSelect}
      onMouseEnter={() => props.onHover(true)}
      onMouseLeave={() => props.onHover(false)}
      onFocus={() => props.onHover(true)}
      onBlur={() => props.onHover(false)}
      className={cn(
        "absolute flex cursor-pointer items-stretch gap-2.5 overflow-hidden rounded-2xl border bg-card px-3 py-2.5 text-left shadow-xs outline-none transition-[opacity,border-color,box-shadow] duration-150",
        "focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
        props.selected
          ? "border-info ring-2 ring-inset ring-info/30 shadow-sheet"
          : isFrontier
            ? "border-primary/60 ring-1 ring-inset ring-primary/25 shadow-xs"
            : props.cone === "upstream"
              ? "border-info/60 shadow-xs"
              : props.cone === "downstream"
                ? "border-correct/60 shadow-xs"
                : "border-border hover:border-foreground/30 hover:shadow-sheet",
        props.receded && "opacity-35",
      )}
    >
      <span aria-hidden className={cn("w-1 shrink-0 rounded-full", HEALTH_BAR_CLASS[health])} />
      <span className="flex min-w-0 flex-1 flex-col justify-between gap-1">
        <span className="line-clamp-2 font-medium text-foreground text-xs leading-snug">
          {proposition.name}
        </span>
        <span className="flex flex-col gap-1">
          <span className="flex items-center justify-between gap-1.5 text-2xs text-muted-foreground">
            <span className="inline-flex items-center gap-1 truncate">
              <span>{HEALTH_LABEL[health]}</span>
              {fragileFoundation ? (
                <AlertTriangleIcon
                  aria-label="Shaky foundation"
                  className="size-3 shrink-0 text-warning"
                />
              ) : null}
            </span>
            {isFrontier ? (
              <span className="inline-flex shrink-0 items-center gap-0.5 rounded-full bg-primary/10 px-1.5 py-0.5 font-medium text-primary">
                <CompassIcon aria-hidden className="size-2.5" />
                {coversCount > 0 ? `Frontier +${coversCount}` : "Frontier"}
              </span>
            ) : implicitBoosts > 0 ? (
              <span className="inline-flex shrink-0 items-center gap-0.5 font-medium text-correct">
                <SparklesIcon aria-hidden className="size-2.5" />+{implicitBoosts} via chain
              </span>
            ) : null}
          </span>
          {gaugeWidth === null ? null : (
            <span aria-hidden className="h-0.5 w-full overflow-hidden rounded-full bg-muted">
              <span
                style={{ width: gaugeWidth }}
                className={cn("block h-full rounded-full", HEALTH_BAR_CLASS[health])}
              />
            </span>
          )}
        </span>
      </span>
    </button>
  );
}

function AtlasInspector(props: {
  readonly environmentId: EnvironmentId;
  readonly proposition: LearningProposition;
  readonly chains: ReadonlyArray<LearningChain>;
  readonly visibleById: ReadonlyMap<string, LearningProposition>;
  readonly allPropositionsById: ReadonlyMap<string, LearningProposition>;
  readonly review: LearningReview | undefined;
  readonly sessionsById: ReadonlyMap<string, LearningKnowledgeSession>;
  readonly included: ReadonlyArray<{ readonly id: string; readonly name: string }>;
  readonly editing: boolean;
  readonly onStartEdit: () => void;
  readonly onCancelEdit: () => void;
  readonly onClose: () => void;
  readonly onFocusNode: (id: string) => void;
  readonly onPractice: (propositions: ReadonlyArray<LearningProposition>) => void;
  readonly practicing: boolean;
  readonly canPractice: boolean;
  readonly onSnooze: (propositionId: string, days: number | null) => void;
  readonly busy: boolean;
  readonly onEdit:
    | ((proposition: LearningProposition, name: string, statement: string) => Promise<boolean>)
    | null;
  readonly onDelete: ((proposition: LearningProposition) => void) | null;
  readonly onUnmerge: ((id: string, keptId: string) => void) | null;
}) {
  const { proposition, chains, review, allPropositionsById, visibleById } = props;
  const info = atlasNodeHealth(review);
  const directPremiseIds = premisesOf(proposition.id, chains);
  const directDependentIds = dependentsOf(proposition.id, chains);
  const fragileIds = review?.fragilePremiseIds ?? [];

  const lookup = (id: string) => visibleById.get(id) ?? allPropositionsById.get(id);

  // Build foundation practice list: fragile premises first, then other direct premises, then this idea.
  const foundationIds = [...new Set([...fragileIds, ...directPremiseIds])];
  const foundationProps = foundationIds.flatMap((id) => {
    const found = lookup(id);
    return found === undefined ? [] : [found];
  });

  const taughtIn = proposition.sourceThreadIds.flatMap((threadId) => {
    const session = props.sessionsById.get(threadId);
    return session === undefined ? [] : [session];
  });

  const snoozed = review !== undefined && review.snoozedUntil !== null && !review.due;
  const isFrontier = review?.isFrontier === true;
  const coversCount = isFrontier ? (review?.coversCount ?? 0) : 0;

  return (
    <aside
      aria-label="Idea inspector"
      className="scrollbar-gutter-both flex max-h-[50vh] shrink-0 flex-col gap-4 overflow-y-auto border-t border-border bg-card p-5 lg:max-h-none lg:w-96 lg:border-t-0 lg:border-l"
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Kicker as="span">Idea</Kicker>
          <Badge size="sm" variant={HEALTH_BADGE_VARIANT[info.health]}>
            {HEALTH_LABEL[info.health]}
          </Badge>
          {isFrontier ? (
            <Badge size="sm" variant="accent">
              Frontier
            </Badge>
          ) : null}
        </div>
        <Button
          size="icon-xs"
          variant="ghost-muted"
          aria-label="Close inspector"
          onClick={props.onClose}
        >
          <XIcon aria-hidden />
        </Button>
      </div>

      {props.editing && props.onEdit !== null ? (
        <InspectorEditForm
          key={proposition.id}
          name={proposition.name}
          statement={proposition.statement}
          busy={props.busy}
          onCancel={props.onCancelEdit}
          onSave={async (name, statement) => {
            if (props.onEdit === null) return;
            if (await props.onEdit(proposition, name, statement)) props.onCancelEdit();
          }}
        />
      ) : (
        <div className="flex flex-col gap-1.5">
          <h2 className="font-display font-medium text-foreground text-lg leading-snug break-words">
            {proposition.name}
          </h2>
          <p className="text-foreground/90 text-sm leading-relaxed break-words">
            {proposition.statement}
          </p>
        </div>
      )}

      {review === undefined ? null : (
        <div className="flex flex-col gap-2 text-xs">
          <p className="text-muted-foreground">
            <span className={review.due ? "font-medium text-foreground" : undefined}>
              {review.due
                ? "Due for review"
                : snoozed
                  ? `Snoozed until ${shortDate(review.dueAt)}`
                  : `Next review ${shortDate(review.dueAt)}`}
            </span>
          </p>
          {isFrontier && coversCount > 0 ? (
            <p className="inline-flex items-start gap-1.5 rounded-xl border border-primary/30 bg-primary/8 px-3 py-2 text-foreground">
              <CompassIcon aria-hidden className="mt-0.5 size-3.5 shrink-0 text-primary" />
              <span>
                Frontier capability: solving this cleanly refreshes {coversCount}{" "}
                {coversCount === 1 ? "due foundation" : "due foundations"} via FIRe.
              </span>
            </p>
          ) : null}
          {info.implicitBoosts > 0 ? (
            <p className="inline-flex items-start gap-1.5 rounded-xl border border-correct/30 bg-correct-surface px-3 py-2 text-foreground">
              <SparklesIcon aria-hidden className="mt-0.5 size-3.5 shrink-0 text-correct" />
              <span>
                Reinforced {info.implicitBoosts} {info.implicitBoosts === 1 ? "time" : "times"}{" "}
                implicitly via derived ideas.
              </span>
            </p>
          ) : null}
        </div>
      )}

      {fragileIds.length > 0 ? (
        <div className="flex flex-col gap-2 rounded-2xl border border-warning/35 bg-warning-surface p-3 text-xs">
          <p className="inline-flex items-center gap-1.5 font-medium text-foreground">
            <AlertTriangleIcon aria-hidden className="size-3.5 shrink-0 text-warning" />
            Shaky foundation
          </p>
          <p className="text-muted-foreground">
            An upstream premise is due or fading. Refreshing it steadies this idea too.
          </p>
          <div className="flex flex-wrap gap-1.5">
            {fragileIds.map((id) => {
              const premise = lookup(id);
              const inAtlas = visibleById.has(id);
              return (
                <button
                  key={id}
                  type="button"
                  disabled={!inAtlas}
                  onClick={() => props.onFocusNode(id)}
                  className={cn(
                    "inline-flex items-center gap-1 rounded-lg border border-warning/40 bg-card px-2 py-1 text-left font-medium text-foreground text-xs transition-colors",
                    inAtlas
                      ? "cursor-pointer hover:border-warning hover:bg-accent/50"
                      : "cursor-default opacity-70",
                  )}
                >
                  {premise?.name ?? id}
                </button>
              );
            })}
          </div>
        </div>
      ) : null}

      {directPremiseIds.length > 0 ? (
        <section className="flex flex-col gap-1.5" aria-label="Follows from">
          <Kicker>Follows from</Kicker>
          <div className="flex flex-wrap gap-1.5">
            {directPremiseIds.map((id) => {
              const premise = lookup(id);
              const inAtlas = visibleById.has(id);
              return (
                <button
                  key={id}
                  type="button"
                  disabled={!inAtlas}
                  onClick={() => props.onFocusNode(id)}
                  className={cn(
                    "inline-flex items-center gap-1 rounded-xl border border-border bg-muted/40 px-2.5 py-1 text-left text-foreground text-xs transition-colors",
                    inAtlas
                      ? "cursor-pointer hover:border-info/60 hover:bg-accent"
                      : "cursor-default opacity-60",
                  )}
                >
                  <ArrowUpLeftIcon aria-hidden className="size-3 shrink-0 text-info" />
                  <span>{premise?.name ?? id}</span>
                </button>
              );
            })}
          </div>
        </section>
      ) : null}

      {directDependentIds.length > 0 ? (
        <section className="flex flex-col gap-1.5" aria-label="Supports">
          <Kicker>Supports</Kicker>
          <div className="flex flex-wrap gap-1.5">
            {directDependentIds.map((id) => {
              const dependent = lookup(id);
              const inAtlas = visibleById.has(id);
              return (
                <button
                  key={id}
                  type="button"
                  disabled={!inAtlas}
                  onClick={() => props.onFocusNode(id)}
                  className={cn(
                    "inline-flex items-center gap-1 rounded-xl border border-border bg-muted/40 px-2.5 py-1 text-left text-foreground text-xs transition-colors",
                    inAtlas
                      ? "cursor-pointer hover:border-correct/60 hover:bg-accent"
                      : "cursor-default opacity-60",
                  )}
                >
                  <ArrowDownRightIcon aria-hidden className="size-3 shrink-0 text-correct" />
                  <span>{dependent?.name ?? id}</span>
                </button>
              );
            })}
          </div>
        </section>
      ) : null}

      {props.included.length > 0 ? (
        <section className="flex flex-col gap-1" aria-label="Includes">
          <Kicker>Includes</Kicker>
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-muted-foreground text-xs">
            {props.included.map((idea) => (
              <span key={idea.id} className="inline-flex items-center gap-1">
                <span>{idea.name}</span>
                {props.onUnmerge === null ? null : (
                  <Button
                    size="xs"
                    variant="ghost-muted"
                    aria-label={`Unmerge ${idea.name}`}
                    disabled={props.busy}
                    onClick={() => props.onUnmerge?.(idea.id, proposition.id)}
                  >
                    Unmerge
                  </Button>
                )}
              </span>
            ))}
          </div>
        </section>
      ) : null}

      {taughtIn.length > 0 ? (
        <section className="flex flex-col gap-1" aria-label="Taught in">
          <Kicker>Taught in</Kicker>
          <ul className="flex flex-col gap-1 text-xs">
            {taughtIn.map((session) => (
              <li key={session.threadId}>
                <Link
                  className="text-muted-foreground underline underline-offset-2 hover:text-foreground"
                  to="/$environmentId/$threadId"
                  params={{ environmentId: props.environmentId, threadId: session.threadId }}
                >
                  {session.title}
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <div className="mt-auto flex flex-col gap-2 border-t border-border pt-4">
        <div className="flex flex-wrap gap-2">
          <Button
            size="sm"
            variant="press"
            disabled={props.practicing || !props.canPractice}
            onClick={() => props.onPractice([proposition])}
          >
            {props.practicing ? "Starting…" : "Practice this"}
          </Button>
          {foundationProps.length > 0 ? (
            <Button
              size="sm"
              variant="press-outline"
              disabled={props.practicing || !props.canPractice}
              onClick={() => props.onPractice([...foundationProps, proposition])}
            >
              Practice with foundations
            </Button>
          ) : null}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {review?.due ? (
            <Button
              size="xs"
              variant="outline"
              onClick={() => props.onSnooze(proposition.id, SNOOZE_DAYS)}
            >
              Snooze a week
            </Button>
          ) : snoozed ? (
            <Button
              size="xs"
              variant="outline"
              onClick={() => props.onSnooze(proposition.id, null)}
            >
              Unsnooze
            </Button>
          ) : null}
          {props.onEdit !== null && !props.editing ? (
            <Button size="xs" variant="outline" disabled={props.busy} onClick={props.onStartEdit}>
              Edit
            </Button>
          ) : null}
          {props.onDelete !== null ? (
            <Button
              size="xs"
              variant="ghost-destructive"
              disabled={props.busy}
              onClick={() => props.onDelete?.(proposition)}
            >
              Delete
            </Button>
          ) : null}
        </div>
      </div>
    </aside>
  );
}

function InspectorEditForm(props: {
  readonly name: string;
  readonly statement: string;
  readonly busy: boolean;
  readonly onCancel: () => void;
  readonly onSave: (name: string, statement: string) => void;
}) {
  const [name, setName] = useState(props.name);
  const [statement, setStatement] = useState(props.statement);
  const trimmedName = name.trim();
  const trimmedStatement = statement.trim();
  const complete = trimmedName !== "" && trimmedStatement !== "";
  return (
    <form
      className="flex flex-col gap-2"
      onSubmit={(event) => {
        event.preventDefault();
        if (!complete || props.busy) return;
        if (trimmedName === props.name && trimmedStatement === props.statement) props.onCancel();
        else props.onSave(trimmedName, trimmedStatement);
      }}
      onKeyDown={(event) => {
        if (event.key !== "Escape" || event.nativeEvent.isComposing) return;
        event.preventDefault();
        props.onCancel();
      }}
    >
      <Input
        autoFocus
        aria-label="Idea name"
        size="sm"
        value={name}
        onChange={(event) => setName(event.target.value)}
      />
      <Textarea
        aria-label="What the idea says"
        size="sm"
        value={statement}
        onChange={(event) => setStatement(event.target.value)}
      />
      <div className="flex gap-2">
        <Button size="sm" type="submit" disabled={!complete || props.busy}>
          {props.busy ? "Saving…" : "Save"}
        </Button>
        <Button size="sm" type="button" variant="ghost" onClick={props.onCancel}>
          Cancel
        </Button>
      </div>
    </form>
  );
}
