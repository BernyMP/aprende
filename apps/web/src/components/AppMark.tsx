import type { SVGProps } from "react";

const BEAMS = "M1 28 13.5 4H21L8.5 28ZM19.9 10.5 29 28H21.5L16.15 17.7Z";

interface AppMarkProps extends SVGProps<SVGSVGElement> {
  readonly mono?: boolean;
}

function SymbolPaths({ mono }: { readonly mono: boolean }) {
  return (
    <>
      <path fill="currentColor" d={BEAMS} />
      <circle cx="15" cy="24.5" r="3.35" className={mono ? "fill-current" : "fill-logo-spark"} />
    </>
  );
}

export function AppMark({ mono = false, ...props }: AppMarkProps) {
  return (
    <svg {...props} viewBox="0 1 30 30" xmlns="http://www.w3.org/2000/svg">
      <SymbolPaths mono={mono} />
    </svg>
  );
}

export function AppLogo(props: SVGProps<SVGSVGElement>) {
  return (
    <svg {...props} viewBox="100 100 824 824" xmlns="http://www.w3.org/2000/svg">
      <rect x="100" y="100" width="824" height="824" rx="186" className="fill-logo" />
      <g transform="translate(212 192) scale(20)" className="text-logo-foreground">
        <SymbolPaths mono={false} />
      </g>
    </svg>
  );
}
