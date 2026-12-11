import type { LearningPlan, LearningPlanNodeMastery } from "@aprende/contracts";
import {
  CheckIcon,
  CircleAlertIcon,
  CircleCheckIcon,
  CircleDotIcon,
  FlagIcon,
  type LucideIcon,
} from "lucide-react";

import { cn } from "~/lib/utils";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";
import {
  edgePath,
  layoutPlan,
  planProgress,
  planProgressText,
  type PlacedNode,
} from "./PlanMap.logic";

const STEP_CLASS: Record<LearningPlanNodeMastery, string> = {
  verified: "border-correct/45 bg-correct-surface text-foreground",
  answered: "border-border bg-muted/50 text-foreground",
  shaky: "border-wrong-pick/45 bg-wrong-pick-surface text-foreground",
  started: "border-border bg-card text-card-foreground",
  ahead: "border-border bg-card text-card-foreground",
};

const STEP_ICON: Record<LearningPlanNodeMastery, LucideIcon | null> = {
  verified: CheckIcon,
  answered: CheckIcon,
  shaky: CircleAlertIcon,
  started: CircleDotIcon,
  ahead: null,
};

const ICON_CLASS: Record<LearningPlanNodeMastery, string> = {
  verified: "text-correct",
  answered: "text-muted-foreground",
  shaky: "text-wrong-pick",
  started: "text-muted-foreground",
  ahead: "text-muted-foreground",
};

const STEP_LABEL: Record<LearningPlanNodeMastery, string> = {
  verified: "Verified",
  answered: "Answered",
  shaky: "Needs repair",
  started: "Started",
  ahead: "Ahead",
};

function Step(props: {
  readonly node: PlacedNode;
  readonly mastery: LearningPlanNodeMastery;
  readonly current: boolean;
  readonly selected: boolean;
  readonly onSelect: ((nodeId: string) => void) | undefined;
  readonly compact: boolean;
}) {
  const { node, mastery, current, selected, onSelect, compact } = props;
  const box = { left: node.x, top: node.y, width: node.width, height: node.height };
  if (node.start) {
    return (
      <li
        style={box}
        className="absolute flex items-center justify-center gap-1.5 rounded-full border border-correct/45 bg-correct-surface font-medium text-foreground text-xs"
      >
        <CircleCheckIcon aria-hidden className="size-3.5 text-correct" />
        Your starting point
      </li>
    );
  }
  // A current step that holds or needs repair keeps that look; only an untested one takes the accent.
  const untested = mastery === "ahead" || mastery === "started";
  const Icon = node.goal ? FlagIcon : (STEP_ICON[mastery] ?? (current ? CircleDotIcon : null));
  const statusLabel = current
    ? mastery === "ahead"
      ? "You are here"
      : `You are here, ${STEP_LABEL[mastery].toLowerCase()}`
    : STEP_LABEL[mastery];
  const cardClasses = cn(
    "flex items-center justify-center rounded-2xl border leading-snug",
    compact ? "gap-1.5 px-2 text-xs" : "gap-2 px-3 text-sm",
    STEP_CLASS[mastery],
    current && "font-medium shadow-lip",
    current && untested && "border-info bg-card text-foreground",
    node.goal && mastery === "ahead" && !current && "border-dashed border-foreground/30",
    selected && "border-info ring-2 ring-inset ring-info/35 shadow-sheet",
  );
  const content = (
    <>
      <span className="sr-only">
        {statusLabel}
        {node.goal ? ", your goal" : ""}:
      </span>
      {Icon === null ? null : (
        <Icon
          aria-hidden
          className={cn(
            "size-3.5 shrink-0",
            current && untested ? "text-info" : ICON_CLASS[mastery],
          )}
        />
      )}
      <span
        className={cn(
          "min-w-0 text-balance text-center",
          compact ? "line-clamp-3" : "line-clamp-2",
        )}
      >
        {node.title}
      </span>
    </>
  );
  const hasSummary = node.summary !== undefined && node.summary.trim().length > 0;

  if (onSelect !== undefined) {
    const button = (
      <button
        type="button"
        aria-pressed={selected}
        onClick={() => onSelect(node.id)}
        className={cn(
          cardClasses,
          "size-full cursor-pointer outline-none transition-[border-color,box-shadow] duration-150 hover:border-foreground/35 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
        )}
      >
        {content}
      </button>
    );
    return (
      <li style={box} className="absolute">
        {hasSummary ? (
          <Tooltip>
            <TooltipTrigger render={button} />
            <TooltipPopup side="right">{node.summary}</TooltipPopup>
          </Tooltip>
        ) : (
          button
        )}
      </li>
    );
  }

  const step = (
    <li style={box} className={cn("absolute", cardClasses)}>
      {content}
    </li>
  );
  return hasSummary ? (
    <Tooltip>
      <TooltipTrigger render={step} />
      <TooltipPopup side="right">{node.summary}</TooltipPopup>
    </Tooltip>
  ) : (
    step
  );
}

/** Where the learner is on the path, in one line. */
export function PlanStatus(props: {
  readonly plan: Pick<LearningPlan, "nodes">;
  readonly currentNodeId: string | null;
  readonly mastery: ReadonlyMap<string, LearningPlanNodeMastery>;
}) {
  const progress = planProgress(props.plan.nodes, props.mastery);
  const current = props.plan.nodes.find((node) => node.id === props.currentNodeId);
  const untouched = progress.checked === 0 && progress.shaky === 0;
  return (
    <p className="text-pretty">
      {current === undefined ? (
        untouched ? (
          `${progress.steps} ${progress.steps === 1 ? "step" : "steps"} from your starting point to your goal.`
        ) : (
          `${planProgressText(progress)}.`
        )
      ) : (
        <>
          You are here: <span className="font-medium">{current.title}</span>
          <span className="text-muted-foreground">
            {" · "}
            {planProgressText(progress)}
          </span>
        </>
      )}
    </p>
  );
}

const STRIP_CLASS: Record<LearningPlanNodeMastery, string> = {
  verified: "bg-correct",
  answered: "bg-correct/60",
  shaky: "bg-wrong-pick",
  started: "bg-muted-foreground/40",
  ahead: "bg-border",
};

/** The path as one segmented bar, a segment per step. PlanStatus says the same in words. */
export function PlanStrip(props: {
  readonly plan: Pick<LearningPlan, "nodes">;
  readonly currentNodeId: string | null;
  readonly mastery: ReadonlyMap<string, LearningPlanNodeMastery>;
}) {
  return (
    <div aria-hidden className="flex gap-1">
      {props.plan.nodes.map((node) => {
        const mastery = props.mastery.get(node.id) ?? "ahead";
        const current = node.id === props.currentNodeId;
        return (
          <span
            key={node.id}
            className={cn(
              "h-1.5 min-w-2 flex-1 rounded-full transition-colors duration-300",
              current && (mastery === "ahead" || mastery === "started")
                ? "bg-info"
                : STRIP_CLASS[mastery],
            )}
          />
        );
      })}
    </div>
  );
}

export function PlanMap(props: {
  readonly plan: Pick<LearningPlan, "nodes" | "edges">;
  readonly currentNodeId: string | null;
  readonly mastery: ReadonlyMap<string, LearningPlanNodeMastery>;
  /** The width to fit; the thread column's when absent. */
  readonly fitWidth?: number;
  readonly selectedNodeId?: string | null;
  readonly onSelectNode?: (nodeId: string) => void;
}) {
  const layout = layoutPlan(props.plan, props.fitWidth);
  const masteryOf = (id: string) => props.mastery.get(id) ?? "ahead";
  const walked = (node: PlacedNode | undefined) =>
    node !== undefined && (node.start || masteryOf(node.id) === "verified");
  const byId = new Map(layout.nodes.map((node) => [node.id, node]));
  return (
    <div className="overflow-x-auto py-1">
      <div className="relative mx-auto" style={{ width: layout.width, height: layout.height }}>
        <svg
          aria-hidden
          className="absolute inset-0 overflow-visible"
          width={layout.width}
          height={layout.height}
        >
          {layout.edges.map((edge) => (
            <path
              key={`${edge.from}->${edge.to}`}
              d={edgePath(edge.points)}
              fill="none"
              strokeLinecap="round"
              strokeWidth={1.5}
              className={
                walked(byId.get(edge.from)) ? "stroke-correct/60" : "stroke-muted-foreground/35"
              }
            />
          ))}
        </svg>
        <ul aria-label="Steps on your path">
          {layout.nodes.map((node) => (
            <Step
              key={node.id}
              node={node}
              mastery={masteryOf(node.id)}
              current={node.id === props.currentNodeId}
              selected={props.selectedNodeId === node.id}
              onSelect={props.onSelectNode}
              compact={layout.compact}
            />
          ))}
        </ul>
      </div>
    </div>
  );
}
