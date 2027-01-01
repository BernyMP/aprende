import type { CSSProperties, ReactNode } from "react";

import { cn } from "~/lib/utils";

export function Kicker(props: {
  readonly children: ReactNode;
  readonly className?: string;
  readonly id?: string;
  readonly as?: "p" | "h2" | "span";
}) {
  const Tag = props.as ?? "p";
  return (
    <Tag
      id={props.id}
      className={cn(
        "font-mono font-medium text-kicker tabular-nums text-muted-foreground uppercase",
        props.className,
      )}
    >
      {props.children}
    </Tag>
  );
}

export const SHEET_CLASS = "rounded-xl border bg-card text-card-foreground shadow-sheet";

export const enterDelay = (index: number): CSSProperties => ({
  animationDelay: `${Math.min(index, 4) * 20}ms`,
});

/** A tick that draws itself once when `draw` is set. */
export function Tick(props: { readonly className?: string; readonly draw?: boolean }) {
  return (
    <svg aria-hidden viewBox="0 0 16 16" className={cn("size-4 shrink-0", props.className)}>
      <path
        d="M3.5 8.5l3 3 6-7"
        fill="none"
        stroke="currentColor"
        strokeWidth={2.4}
        strokeLinecap="round"
        strokeLinejoin="round"
        pathLength={1}
        strokeDasharray={1}
        className={props.draw ? "animate-draw" : undefined}
      />
    </svg>
  );
}

export function MissMark(props: { readonly className?: string }) {
  return (
    <svg aria-hidden viewBox="0 0 16 16" className={cn("size-4 shrink-0", props.className)}>
      <circle cx="8" cy="8" r="5.6" fill="none" stroke="currentColor" strokeWidth={2} />
      <path d="M5.6 8h4.8" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" />
    </svg>
  );
}
