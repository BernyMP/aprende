import type { EnvironmentId, LearningFieldGuide, ScopedThreadRef } from "@aprende/contracts";
import { RotateCcwIcon } from "lucide-react";
import { useState } from "react";

import { cn } from "~/lib/utils";
import ChatMarkdown from "../ChatMarkdown";
import { HtmlRenderFrame } from "../chat/HtmlRenderFrame";
import { Button } from "../ui/button";
import { Kicker, MissMark, SHEET_CLASS, Tick } from "./Folio";

const DEFAULT_LAB_HEIGHT = 360;

/** Opening message for a quick 60-second refresh sequence built from a Field Guide. */
export function buildFieldGuideRefreshMessage(guide: LearningFieldGuide): string {
  const lines = [
    `Run a 60-second refresh sequence for my Field Guide "${guide.title}".`,
    "Keep it brief: 3 to 4 quick recall, flaw-spotting, or ordering beats focused on the core invariants and traps below.",
    "",
    "Core mental model:",
    ...guide.invariants.map((item) => `- ${item}`),
  ];
  if (guide.traps.length > 0) {
    lines.push(
      "",
      "Traps repaired before:",
      ...guide.traps.map((trap) => `- Trap: ${trap.mistake} | Fix: ${trap.fix}`),
    );
  }
  return lines.join("\n");
}

export function FieldGuideCard(props: {
  readonly guide: LearningFieldGuide;
  readonly environmentId: EnvironmentId;
  readonly threadRef?: ScopedThreadRef | undefined;
  readonly markdownCwd?: string | undefined;
  readonly onRefresh?: (() => Promise<void>) | undefined;
}) {
  const { guide } = props;
  const [refreshing, setRefreshing] = useState(false);

  const handleRefresh = async () => {
    if (refreshing || props.onRefresh === undefined) return;
    setRefreshing(true);
    await props.onRefresh().catch(() => undefined);
    setRefreshing(false);
  };

  return (
    <article
      className={cn(SHEET_CLASS, "flex flex-col gap-5 px-5 py-5 text-sm sm:px-6 sm:py-6")}
      aria-label={`Field guide: ${guide.title}`}
    >
      <header className="flex flex-col gap-1.5">
        <Kicker>Field guide</Kicker>
        <h3 className="type-display text-balance text-display-sm text-foreground">{guide.title}</h3>
        <div className="text-muted-foreground">
          <ChatMarkdown text={guide.summary} cwd={props.markdownCwd} />
        </div>
      </header>

      {guide.invariants.length > 0 ? (
        <section className="flex flex-col gap-2.5" aria-label="Core mental model">
          <Kicker>Core mental model</Kicker>
          <ol className="flex flex-col gap-2">
            {guide.invariants.map((invariant, index) => (
              <li
                // oxlint-disable-next-line react/no-array-index-key -- published invariants never reorder
                key={index}
                className="flex items-start gap-3 rounded-2xl border border-border bg-muted/40 px-3.5 py-2.5"
              >
                <span
                  aria-hidden
                  className="mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-full border border-border bg-card font-semibold font-ui text-muted-foreground text-xs tabular-nums"
                >
                  {index + 1}
                </span>
                <div className="min-w-0 flex-1 pt-0.5">
                  <ChatMarkdown text={invariant} cwd={props.markdownCwd} />
                </div>
              </li>
            ))}
          </ol>
        </section>
      ) : null}

      {guide.traps.length > 0 ? (
        <section className="flex flex-col gap-2.5" aria-label="Traps repaired">
          <Kicker>Traps repaired</Kicker>
          <ul className="flex flex-col gap-2">
            {guide.traps.map((trap, index) => (
              <li
                // oxlint-disable-next-line react/no-array-index-key -- published traps never reorder
                key={index}
                className="flex flex-col gap-2 rounded-2xl border border-border bg-card px-3.5 py-3"
              >
                <div className="flex items-start gap-2.5">
                  <span
                    aria-hidden
                    className="mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full bg-wrong-pick-surface text-wrong-pick"
                  >
                    <MissMark className="size-3.5" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <span className="font-semibold font-ui text-wrong-pick text-xs uppercase">
                      Trap
                    </span>
                    <div className="text-muted-foreground">
                      <ChatMarkdown text={trap.mistake} cwd={props.markdownCwd} />
                    </div>
                  </div>
                </div>
                <div className="flex items-start gap-2.5 border-border border-t pt-2">
                  <span
                    aria-hidden
                    className="mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full bg-correct-surface text-correct"
                  >
                    <Tick className="size-3.5" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <span className="font-semibold font-ui text-correct text-xs uppercase">
                      Fix
                    </span>
                    <div className="text-foreground">
                      <ChatMarkdown text={trap.fix} cwd={props.markdownCwd} />
                    </div>
                  </div>
                </div>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {guide.labAttachmentId !== null ? (
        <section className="flex flex-col gap-2" aria-label="Interactive model">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <Kicker>Interactive model</Kicker>
            {guide.labTitle !== null ? (
              <span className="text-muted-foreground text-xs">{guide.labTitle}</span>
            ) : null}
          </div>
          <div className="overflow-hidden rounded-2xl border border-border bg-background">
            <HtmlRenderFrame
              environmentId={props.environmentId}
              htmlRender={{
                attachmentId: guide.labAttachmentId,
                title: guide.labTitle ?? guide.title,
                height: guide.labHeight ?? DEFAULT_LAB_HEIGHT,
              }}
              threadRef={props.threadRef}
            />
          </div>
        </section>
      ) : null}

      {props.onRefresh !== undefined ? (
        <footer className="flex items-center justify-end border-border border-t pt-3">
          <Button
            type="button"
            variant="press-outline"
            size="sm"
            disabled={refreshing}
            onClick={() => void handleRefresh()}
          >
            <RotateCcwIcon />
            {refreshing ? "Starting…" : "60s Refresh"}
          </Button>
        </footer>
      ) : null}
    </article>
  );
}
