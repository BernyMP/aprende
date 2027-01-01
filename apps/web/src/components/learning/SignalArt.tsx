import { useId, type SVGProps } from "react";

// Two families of curves share a crossing, with one route picked out.
const paths = Array.from({ length: 17 }, (_, i) => {
  const offset = i * 3;
  return `M8 ${126 - offset} C82 ${138 - offset * 2} 94 ${6 + offset} 150 86 S229 ${173 - offset * 2} 294 ${28 + offset}`;
});

export function SignalArt(props: SVGProps<SVGSVGElement>) {
  const grid = useId();
  const fade = useId();
  return (
    <svg aria-hidden viewBox="0 0 302 172" fill="none" {...props}>
      <defs>
        <pattern id={grid} width="16" height="16" x="6" y="6" patternUnits="userSpaceOnUse">
          <circle cx="0.9" cy="0.9" r="0.85" fill="currentColor" opacity=".26" />
        </pattern>
        <linearGradient id={fade} className="text-primary">
          <stop stopColor="currentColor" stopOpacity="0" />
          <stop offset=".25" stopColor="currentColor" />
          <stop offset=".75" stopColor="currentColor" />
          <stop offset="1" stopColor="currentColor" stopOpacity="0" />
        </linearGradient>
      </defs>
      <rect x="6" y="6" width="290" height="161" fill={`url(#${grid})`} />
      <g stroke={`url(#${fade})`}>
        {paths.map((d) => (
          <path key={d} d={d} strokeOpacity=".46" />
        ))}
        <path d="M8 126 C82 138 94 6 150 86 S229 173 294 28" strokeWidth="2" />
      </g>
      <path d="M150 22V150M70 86H230" stroke="currentColor" opacity=".24" strokeDasharray="2 5" />
      <circle cx="150" cy="86" r="17" className="stroke-primary/40" />
      <circle cx="150" cy="86" r="6" className="fill-primary stroke-background" strokeWidth="2" />
      <path d="M18 22H26M22 18V26M274 150H282M278 146V154" stroke="currentColor" opacity=".65" />
    </svg>
  );
}
