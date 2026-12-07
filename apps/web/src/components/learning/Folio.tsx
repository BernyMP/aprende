import type { ServerProvider } from "@aprende/contracts";
import { useAtomValue } from "@effect/atom-react";
import { Link } from "@tanstack/react-router";
import { Atom } from "effect/reactivity";
import type { CSSProperties, ReactNode } from "react";

import { cn } from "~/lib/utils";
import {
  getOnboardingProviderState,
  selectOnboardingProvidersByDriver,
} from "~/onboarding/providerReadiness.logic";
import { usePrimaryEnvironmentId } from "~/state/environments";
import { serverEnvironment } from "~/state/server";

/** The small uppercase line over a Folio heading or section. */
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
        "font-semibold font-ui text-kicker text-muted-foreground uppercase",
        props.className,
      )}
    >
      {props.children}
    </Tag>
  );
}

/** A reading surface: paper on the canvas, lifted by a soft shadow. */
export const SHEET_CLASS = "rounded-3xl border bg-card text-card-foreground shadow-sheet";

/** Staggers a Folio entrance; the n-th item starts 40ms after the one before. */
export const enterDelay = (index: number): CSSProperties => ({ animationDelay: `${index * 40}ms` });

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

/** The mark for a miss: a soft dash in a ring, never a red cross. */
export function MissMark(props: { readonly className?: string }) {
  return (
    <svg aria-hidden viewBox="0 0 16 16" className={cn("size-4 shrink-0", props.className)}>
      <circle cx="8" cy="8" r="5.6" fill="none" stroke="currentColor" strokeWidth={2} />
      <path d="M5.6 8h4.8" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" />
    </svg>
  );
}

/** Done of total as a ring, with the count in the middle. */
export function CountRing(props: {
  readonly done: number;
  readonly total: number;
  readonly label: string;
}) {
  const share = props.total === 0 ? 0 : Math.min(1, props.done / props.total);
  return (
    <span
      role="img"
      aria-label={props.label}
      className="relative inline-flex size-12 shrink-0 items-center justify-center"
    >
      <svg aria-hidden viewBox="0 0 48 48" className="absolute inset-0 -rotate-90">
        <circle cx="24" cy="24" r="20" fill="none" strokeWidth={4} className="stroke-border" />
        {share === 0 ? null : (
          <circle
            cx="24"
            cy="24"
            r="20"
            fill="none"
            strokeWidth={4}
            strokeLinecap="round"
            pathLength={100}
            strokeDasharray={`${share * 100} 100`}
            className="stroke-correct"
          />
        )}
      </svg>
      <span className="font-semibold font-ui text-foreground text-sm tabular-nums">
        {props.done}
      </span>
    </span>
  );
}

const PLATES = [
  // Arches under a sun.
  <>
    <circle cx="150" cy="58" r="30" className="fill-emphasis/25" />
    <rect x="22" y="96" width="196" height="40" rx="8" className="fill-muted" />
    <path
      d="M40 136V100a19 19 0 0 1 38 0v36zM101 136V100a19 19 0 0 1 38 0v36zM162 136V100a19 19 0 0 1 38 0v36z"
      className="fill-info/25"
    />
  </>,
  // Rising bars over a horizon.
  <>
    <circle cx="120" cy="80" r="56" className="fill-muted" />
    <rect x="52" y="102" width="24" height="32" rx="5" className="fill-info/25" />
    <rect x="86" y="82" width="24" height="52" rx="5" className="fill-info/25" />
    <rect x="120" y="60" width="24" height="74" rx="5" className="fill-emphasis/30" />
    <rect x="154" y="40" width="24" height="94" rx="5" className="fill-info/25" />
  </>,
  // A stack of pages.
  <>
    <circle cx="120" cy="80" r="58" className="fill-muted" />
    <rect x="70" y="40" width="100" height="78" rx="12" className="fill-info/20" />
    <rect x="62" y="52" width="100" height="78" rx="12" className="fill-card" />
    <rect x="76" y="68" width="56" height="10" rx="5" className="fill-emphasis/30" />
    <rect x="76" y="86" width="72" height="10" rx="5" className="fill-info/25" />
    <rect x="76" y="104" width="40" height="10" rx="5" className="fill-info/25" />
  </>,
  // Three linked circles.
  <>
    <circle cx="120" cy="80" r="58" className="fill-muted" />
    <circle cx="92" cy="98" r="26" className="fill-info/25" />
    <circle cx="148" cy="98" r="26" className="fill-info/25" />
    <circle cx="120" cy="56" r="26" className="fill-emphasis/25" />
  </>,
];

/** Decorative art for a notebook: one of a few abstract plates, the same for a notebook every time. */
export function NotebookPlate(props: { readonly seed: string; readonly className?: string }) {
  let hash = 0;
  for (const character of props.seed) hash = (hash * 31 + character.charCodeAt(0)) | 0;
  return (
    <svg
      aria-hidden
      viewBox="0 0 240 160"
      className={cn("shrink-0 rounded-2xl bg-background", props.className)}
    >
      {PLATES[Math.abs(hash) % PLATES.length]}
      <path
        d="M24 136h192"
        className="stroke-foreground/40"
        strokeWidth={2.2}
        strokeLinecap="round"
      />
    </svg>
  );
}

const TUTOR_NAMES = { claudeAgent: "Claude Code", codex: "Codex" } as const;
const NO_PROVIDERS = Atom.make<ReadonlyArray<ServerProvider> | null>(null);

type TutorStatus =
  | { readonly state: "checking" }
  | { readonly state: "ready"; readonly name: string }
  | { readonly state: "missing" };

function useTutorStatus(): TutorStatus {
  const environmentId = usePrimaryEnvironmentId();
  const providers = useAtomValue(
    environmentId === null ? NO_PROVIDERS : serverEnvironment.providersValueAtom(environmentId),
  );
  if (providers === null) return { state: "checking" };
  const byDriver = selectOnboardingProvidersByDriver(providers);
  const drivers = Object.keys(TUTOR_NAMES) as Array<keyof typeof TUTOR_NAMES>;
  const states = drivers.map((driver) => getOnboardingProviderState(byDriver.get(driver)));
  const ready = drivers.find((_, index) => states[index] === "ready");
  if (ready !== undefined) return { state: "ready", name: TUTOR_NAMES[ready] };
  return states.includes("checking") ? { state: "checking" } : { state: "missing" };
}

/** Which tutor this machine teaches with, read from the providers the server detected. */
export function TutorStatusLine(props: { readonly className?: string }) {
  const status = useTutorStatus();
  return (
    <span
      role="status"
      className={cn(
        "inline-flex min-w-0 items-center gap-2 text-muted-foreground text-xs",
        props.className,
      )}
    >
      <span
        aria-hidden
        className={cn(
          "size-1.5 shrink-0 rounded-full",
          status.state === "ready"
            ? "bg-correct"
            : status.state === "missing"
              ? "bg-warning"
              : "bg-muted-foreground/50",
        )}
      />
      {status.state === "ready" ? (
        <span className="truncate">Tutor: {status.name}, signed in with your account</span>
      ) : status.state === "missing" ? (
        <span className="truncate">
          No tutor yet.{" "}
          <Link to="/settings/tutor" className="text-foreground underline underline-offset-2">
            Set one up
          </Link>
        </span>
      ) : (
        <span className="truncate">Looking for Claude Code or Codex…</span>
      )}
    </span>
  );
}
