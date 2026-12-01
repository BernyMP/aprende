import type { SVGProps } from "react";

// Drawn on the 1024 app-icon canvas, the same shapes as assets/*/icon.svg.
const MARK_PATH =
  "M306 718V357.5A360.5 360.5 0 0 1 666.5 718Z M663.7 284A76.3 76.3 0 1 1 663.7 436.6A76.3 76.3 0 1 1 663.7 284Z";

/** aprende's mark, "Frontier": a quarter disc of what you know and a dot just past its edge, in the current text colour. */
export function AppMark(props: SVGProps<SVGSVGElement>) {
  return (
    <svg {...props} viewBox="258.9 266 499.2 499.2" xmlns="http://www.w3.org/2000/svg">
      <path fill="currentColor" d={MARK_PATH} />
    </svg>
  );
}

/** The app icon, drawn flat so it sits with the UI around it. */
export function AppLogo(props: SVGProps<SVGSVGElement>) {
  return (
    <svg {...props} viewBox="100 100 824 824" xmlns="http://www.w3.org/2000/svg">
      <rect x="100" y="100" width="824" height="824" rx="196" className="fill-logo" />
      <path className="fill-logo-foreground" d={MARK_PATH} />
    </svg>
  );
}
