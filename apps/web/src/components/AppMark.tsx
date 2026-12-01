import type { SVGProps } from "react";

// Drawn on the 1024 app-icon canvas, the same outline as assets/*/icon.svg.
const MARK_PATH =
  "M254.5 769.5H453.6V618.4H604.7V419.3H508.6V522.3H357.5V673.4H254.5Z M680.2 220.2A75.5 75.5 0 1 1 680.2 371.2A75.5 75.5 0 1 1 680.2 220.2Z";

/** aprende's mark, "Next Step": a climbed staircase and one dot just ahead, in the current text colour. */
export function AppMark(props: SVGProps<SVGSVGElement>) {
  return (
    <svg {...props} viewBox="205 208 577 577" xmlns="http://www.w3.org/2000/svg">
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
