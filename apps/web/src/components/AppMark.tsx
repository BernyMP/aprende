import type { SVGProps } from "react";

// Drawn on the 1024 app-icon canvas, the same shapes as assets/*/icon.svg.
const ARCH_PATH = "M716 752V464A192 192 0 0 0 332 464H452A72 72 0 0 1 596 464V752Z";
const DISC = { cx: 440, cy: 620, r: 132 };

interface AppMarkProps extends SVGProps<SVGSVGElement> {
  /** One ink for both pieces, where the mark stands in for a glyph and marigold would mislead. */
  readonly mono?: boolean;
}

/** aprende's mark: a lowercase a from an arch and a disc, which also reads as a study lamp. The arch takes the text colour; the disc stays marigold. */
export function AppMark({ mono = false, ...props }: AppMarkProps) {
  return (
    <svg {...props} viewBox="272 272 480 480" xmlns="http://www.w3.org/2000/svg">
      <path fill="currentColor" d={ARCH_PATH} />
      <circle {...DISC} {...(mono ? { fill: "currentColor" } : { className: "fill-logo-spark" })} />
    </svg>
  );
}

/** The app icon, drawn flat so it sits with the UI around it. */
export function AppLogo(props: SVGProps<SVGSVGElement>) {
  return (
    <svg {...props} viewBox="100 100 824 824" xmlns="http://www.w3.org/2000/svg">
      <rect x="100" y="100" width="824" height="824" rx="186" className="fill-logo" />
      <path className="fill-logo-foreground" d={ARCH_PATH} />
      <circle {...DISC} className="fill-logo-spark" />
    </svg>
  );
}
