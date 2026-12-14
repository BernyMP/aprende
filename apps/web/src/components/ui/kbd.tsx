import type * as React from "react";

import { cn } from "~/lib/utils";

/** A keycap: sunken, with a heavier bottom edge. Inside the marigold button it takes that button's ink. */
function Kbd({ className, ...props }: React.ComponentProps<"kbd">) {
  return (
    <kbd
      className={cn(
        "pointer-events-none inline-flex h-5 min-w-5 select-none items-center justify-center gap-1 rounded-[0.375rem] border border-border-strong border-b-2 bg-secondary px-1 font-semibold text-2xs text-secondary-label leading-none in-data-lamp:border-spark-foreground/22 in-data-lamp:bg-spark-foreground/12 in-data-lamp:text-spark-foreground [&_svg:not([class*='size-'])]:size-3",
        className,
      )}
      data-slot="kbd"
      {...props}
    />
  );
}

function KbdGroup({ className, ...props }: React.ComponentProps<"kbd">) {
  return (
    <kbd
      className={cn("inline-flex items-center gap-1", className)}
      data-slot="kbd-group"
      {...props}
    />
  );
}

export { Kbd, KbdGroup };
