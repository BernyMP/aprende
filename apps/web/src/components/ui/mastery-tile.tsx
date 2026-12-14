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

// A quarter disc grows from the bottom-left corner as the colour deepens, so the scale
// still reads in greyscale. The hard stop just short of 100% keeps the arc's edge crisp.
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
        met: "bg-[radial-gradient(55%_55%_at_0_100%,var(--color-mastery-1)_97%,transparent_100%)]",
        growing:
          "bg-[radial-gradient(80%_80%_at_0_100%,var(--color-mastery-2)_98%,transparent_100%)]",
        solid:
          "bg-[radial-gradient(100%_100%_at_0_100%,var(--color-mastery-3)_98.5%,transparent_100%)]",
        mastered: "bg-mastery-4",
        now: "bg-mastery-now",
        repair:
          "bg-[radial-gradient(80%_80%_at_0_100%,var(--color-mastery-repair)_98%,transparent_100%)]",
      },
      size: {
        sm: "size-4 rounded-[0.25rem]",
        md: "size-4.5 rounded-[0.3125rem]",
        // Fills its column, for a legend or a single idea shown large.
        fill: "aspect-square w-full rounded-[22.5%]",
      },
      // inverse: on the añil card the scale is white on indigo, and only Now keeps its colour.
      tone: { default: null, inverse: null },
      // Marks the learner's place in a strip of tiles.
      ring: {
        true: "ring-[1.5px] ring-mastery-now ring-offset-2 ring-offset-card",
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
