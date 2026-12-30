import type { SVGProps } from "react";

/** The line starts tangled on the page, finds its way out and takes flight. */
export function Flight(props: SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 300 170" fill="none" aria-hidden {...props}>
      <g stroke="currentColor" strokeLinecap="round" strokeLinejoin="round">
        <circle cx="213" cy="71" r="55" className="fill-logo-spark" stroke="none" />
        <path
          d="M244 128h38m-23 7h13m-102-97h-35m20-6h-8M61 132h60m-26 6h-7"
          strokeWidth="1.6"
          opacity=".42"
        />
        <path
          d="M95 47v14m-7-7h14m33-39v8m-4-4h8m127 72v15m-7-7h14m-153 32v9m-4-5h8"
          strokeWidth="2"
        />
        <path
          d="M18 108C28 80 80 72 77 90c-4 20-58 15-48-2 9-15 63-30 59-11-4 18-71 40-65 14 3-15 48-32 45-20-7 20-39 38-36 24 1-8 20-13 31-4 11 9 18 25 44 24"
          strokeWidth="1.65"
        />
        <path d="M111 115c55-4 57-65 23-58s-8 66 57 12" strokeWidth="2.1" strokeDasharray="4 6" />
        <g stroke="var(--flight-ink)" strokeWidth="2.3">
          <path d="m171 65 109-49-45 83-25-23-20 6 3-19Z" fill="var(--flight-paper)" />
          <path d="m171 65 109-49-77 53-14 25-4-25Z" fill="var(--flight-blue)" />
          <path d="m189 94 14-25 11 10Z" fill="var(--flight-deep)" />
          <path d="m171 65 109-49-95 53Z" fill="var(--flight-fold)" />
          <path d="m203 69 77-53-45 83Z" fill="var(--flight-paper)" />
          <path d="m235 99 7-22 38-61-45 83Z" fill="var(--flight-fold)" stroke="none" />
          <path d="m280 16-45 83" />
          <path d="m43 118 18 4 13 28-32-6-32 6 14-28Z" fill="var(--flight-blue)" />
          <path
            d="M42 144q-8-9-26 0l8-25q11-6 18 1 7-7 18-1l8 25q-16-9-26 0Z"
            fill="var(--flight-paper)"
          />
          <path
            d="M42 120v24m-16-18q6-3 11 0m-13 6q8-3 13 0m10-6q6-3 11 0m-11 6q6-3 13 0"
            strokeWidth="1.4"
          />
        </g>
      </g>
    </svg>
  );
}

/** Little drawings, with enough silhouette to distinguish example goals without text labels. */
export function ExampleArt({ subject }: { readonly subject: "camera" | "discount" | "code" }) {
  return (
    <svg aria-hidden viewBox="0 0 68 60" className="size-14 shrink-0" fill="none">
      <g stroke="var(--flight-ink)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        {subject === "camera" ? (
          <g transform="rotate(-9 34 30)">
            <path
              d="M9 18h14l4-7h16l5 7h10q4 0 4 4v25q0 4-4 4H9q-4 0-4-4V22q0-4 4-4Z"
              fill="var(--flight-light)"
            />
            <path d="M5 27h57v15H5Z" fill="var(--logo-spark)" />
            <circle cx="35" cy="34" r="14" fill="var(--flight-paper)" />
            <circle cx="35" cy="34" r="10" fill="var(--flight-blue)" />
            <path d="M29 34a6 6 0 0 1 6-6m-22-5h4" stroke="var(--flight-paper)" strokeWidth="2.6" />
            <path d="M55 4v9m-4.5-4.5h9M11 13h5" />
          </g>
        ) : subject === "discount" ? (
          <g transform="rotate(-16 34 30)">
            <path d="M5 15h39l16 18-16 18H5Z" fill="var(--flight-leaf)" />
            <path d="M7 10h37l16 18-16 18H7Z" fill="var(--flight-mint)" />
            <circle cx="46" cy="28" r="3" fill="var(--flight-paper)" />
            <path d="m19 36 14-16m13 8c13-13 20-2 17 4-2 4-7 4-10 4" />
            <circle cx="20" cy="23" r="3.2" fill="var(--flight-paper)" />
            <circle cx="32" cy="33" r="3.2" fill="var(--flight-paper)" />
          </g>
        ) : (
          <g transform="rotate(6 34 30)">
            <rect x="10" y="13" width="49" height="40" rx="5" fill="var(--flight-blue)" />
            <rect x="6" y="9" width="50" height="40" rx="5" fill="var(--flight-fold)" />
            <path
              d="M6 18h50M12 13.5h.1m4 0h.1m4 0h.1M23 27l-7 6 7 6m15-12 7 6-7 6m-5-15-5 18"
              strokeWidth="2.7"
            />
            <path d="m55 39 3 5 5 2-5 2-3 6-2-6-6-2 6-2Z" fill="var(--logo-spark)" />
          </g>
        )}
      </g>
    </svg>
  );
}
