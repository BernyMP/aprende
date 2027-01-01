import type { LearningPlanNodeMastery } from "@aprende/contracts";
import { cva, type VariantProps } from "class-variance-authority";

import { cn } from "~/lib/utils";

export type MasteryLevel = "new" | "met" | "growing" | "solid" | "mastered" | "now" | "repair";

const MASTERY_LABELS: Record<MasteryLevel, string> = {
  new: "New",
  met: "Met",
  growing: "Growing",
  solid: "Solid",
  mastered: "Mastered",
  now: "Now",
  repair: "Needs repair",
};

/** The tile for a plan step. The step the learner is on reads as Now whatever it holds. */
export function masteryLevelForPlanNode(
  mastery: LearningPlanNodeMastery,
  current = false,
): MasteryLevel {
  if (current) return "now";
  switch (mastery) {
    case "ahead":
      return "new";
    case "started":
      return "met";
    case "answered":
      return "growing";
    case "verified":
      return "solid";
    case "shaky":
      return "repair";
  }
}

// Fill height keeps the levels distinct in grayscale.
const masteryTileVariants = cva(
  "inline-block shrink-0 bg-mastery-0 transition-[background-color] duration-200 motion-reduce:transition-none",
  {
    defaultVariants: { size: "sm", ring: false, tone: "default" },
    compoundVariants: [
      { tone: "inverse", level: "new", className: "bg-white/16" },
      { tone: "inverse", level: "met", className: "bg-white/40 bg-none" },
      { tone: "inverse", level: "growing", className: "bg-white/60 bg-none" },
      { tone: "inverse", level: ["solid", "mastered"], className: "bg-white bg-none" },
      { tone: "inverse", ring: true, className: "ring-offset-logo" },
    ],
    variants: {
      level: {
        new: null,
        met: "bg-[linear-gradient(to_top,var(--color-mastery-1)_30%,transparent_30%)]",
        growing: "bg-[linear-gradient(to_top,var(--color-mastery-2)_55%,transparent_55%)]",
        solid: "bg-[linear-gradient(to_top,var(--color-mastery-3)_80%,transparent_80%)]",
        mastered: "bg-mastery-4",
        now: "bg-mastery-now",
        repair:
          "bg-[linear-gradient(135deg,transparent_40%,var(--color-mastery-repair)_40%_60%,transparent_60%)]",
      },
      size: {
        sm: "size-4 rounded-[3px]",
        md: "size-4.5 rounded-[3px]",
        // Fills its column, for a legend or a single idea shown large.
        fill: "aspect-square w-full rounded-[15%]",
      },
      tone: { default: null, inverse: null },
      // Marks the learner's place in a strip of tiles.
      ring: {
        true: "ring-1 ring-mastery-now ring-offset-2 ring-offset-card",
        false: null,
      },
    },
  },
);

interface MasteryTileProps extends Omit<VariantProps<typeof masteryTileVariants>, "level"> {
  readonly level: MasteryLevel;
  /** Names the idea, so the tile reads as "Closures in loops: Solid". */
  readonly idea?: string;
  readonly className?: string;
}

/** One idea's mastery as a tile: New, Met, Growing, Solid, Mastered, Now or Needs repair. */
export function MasteryTile({ level, size, ring, tone, idea, className }: MasteryTileProps) {
  const label = MASTERY_LABELS[level];
  return (
    <span
      role="img"
      aria-label={idea === undefined ? label : `${idea}: ${label}`}
      data-level={level}
      data-slot="mastery-tile"
      className={cn(masteryTileVariants({ level, size, ring, tone }), className)}
    />
  );
}
