import { cn } from "~/lib/utils";

export type StepTileLevel = "new" | "met" | "growing" | "solid" | "now" | "repair";

const LEVEL_CLASS: Record<StepTileLevel, string> = {
  new: "bg-border/70",
  met: "bg-logo/20",
  growing: "bg-logo/45",
  solid: "bg-logo/80",
  now: "bg-warning/35 ring-2 ring-warning ring-offset-1 ring-offset-background",
  repair: "bg-wrong-pick/55",
};

/** One tile per step on the mastery scale: the colour deepens as the step settles. */
export function StepTile(props: { readonly level: StepTileLevel; readonly className?: string }) {
  return (
    <span
      aria-hidden
      className={cn(
        "inline-block size-4 shrink-0 rounded-sm transition-colors duration-300",
        LEVEL_CLASS[props.level],
        props.className,
      )}
    />
  );
}
