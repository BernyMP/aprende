import type { EnvironmentId, ScopedThreadRef } from "@aprende/contracts";
import {
  HTML_RENDER_COLUMN_WIDTH,
  htmlRenderFileName,
  htmlRenderFrameHeight,
  type HtmlRenderLabState,
  type HtmlRenderReference,
} from "@aprende/shared/htmlRender";
import { Maximize2Icon, RotateCcwIcon } from "lucide-react";
import { useEffect, useState } from "react";

import { useAssetUrlRefresh } from "~/assets/assetUrls";
import { useLongLivedAssetUrl } from "~/assets/longLivedAssetUrls";
import { cn } from "~/lib/utils";

import { HtmlRenderDocument } from "../files/BrowserDocumentFrame";
import { Tick } from "../learning/Folio";
import { Button } from "../ui/button";
import { toastManager } from "../ui/toast";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";
import { HtmlRenderDialog } from "./HtmlRenderDialog";
import { observeResize } from "~/lib/observeResize";

const MIN_URL_LIFE_MS = 5 * 60_000;

export function HtmlRenderFrame(props: {
  readonly environmentId: EnvironmentId;
  readonly htmlRender: HtmlRenderReference;
  readonly threadRef: ScopedThreadRef | undefined;
  readonly onFullscreenChange?: (fullscreen: boolean) => void;
  readonly onLabState?: ((state: HtmlRenderLabState) => void) | undefined;
  readonly labLocked?: boolean | undefined;
  readonly labResetNonce?: number | undefined;
  readonly hideLabStrip?: boolean | undefined;
}) {
  const { attachmentId, title } = props.htmlRender;
  const [width, setWidth] = useState(HTML_RENDER_COLUMN_WIDTH);
  const observeBox = (box: HTMLDivElement) => {
    setWidth(box.clientWidth);
    return observeResize(box, ([entry]) => {
      if (entry) setWidth(entry.contentRect.width);
    });
  };
  // Client fonts can exceed the server-measured height and cause nested scrolling.
  const [contentHeight, setContentHeight] = useState<number>();
  const height = htmlRenderFrameHeight(props.htmlRender, width, contentHeight);
  const fileName = htmlRenderFileName(title);
  const resource = {
    _tag: "attachment" as const,
    attachmentId,
    fileName,
    mimeType: "text/html",
    disposition: "inline" as const,
  };
  // The frame keeps the first URL it loads, so later mints do not reload the page.
  const [loaded, setLoaded] = useState<{ src: string; expiresAt: number } | null>(null);
  const assetUrl = useLongLivedAssetUrl(loaded === null ? props.environmentId : null, resource);
  if (loaded === null && assetUrl._tag === "Success") {
    setLoaded({ src: assetUrl.url, expiresAt: assetUrl.expiresAt });
  }
  const src = loaded?.src ?? null;
  const failed = loaded === null && assetUrl._tag === "Failure";
  const refresh = useAssetUrlRefresh(props.environmentId, resource);
  const [expandedSrc, setExpandedSrc] = useState<string | null>(null);
  const [labState, setLabState] = useState<HtmlRenderLabState | null>(null);
  const [internalResetNonce, setInternalResetNonce] = useState(0);
  const { onFullscreenChange, onLabState } = props;
  const effectiveResetNonce = (props.labResetNonce ?? 0) + internalResetNonce;
  const handleLabState = (next: HtmlRenderLabState) => {
    setLabState(next);
    onLabState?.(next);
  };
  const showStrip = labState !== null && !props.hideLabStrip;
  // Tied to the viewer's lifetime: unmounting while expanded must still release
  // the timeline's follow pin, which a close handler alone never reaches.
  const expanded = expandedSrc !== null;
  // oxlint-disable-next-line aprende/no-unreasoned-state-sync -- holds the parent's fullscreen pin while expanded and releases it on collapse or unmount
  useEffect(() => {
    if (!expanded) return;
    onFullscreenChange?.(true);
    return () => onFullscreenChange?.(false);
  }, [expanded, onFullscreenChange]);

  return (
    <div className="flex flex-col gap-1.5">
      <div ref={observeBox} className="group/html-render relative" style={{ height }}>
        {src !== null ? (
          <>
            <HtmlRenderDocument
              src={src}
              title={title}
              threadRef={props.threadRef}
              className="block size-full"
              onContentHeight={setContentHeight}
              onFullscreenChange={onFullscreenChange}
              onLabState={handleLabState}
              labResetNonce={effectiveResetNonce}
              labLocked={props.labLocked}
            />
            <div className="absolute end-2 top-2 flex gap-1 opacity-0 transition-opacity duration-150 focus-within:opacity-100 group-hover/html-render:opacity-100 pointer-coarse:opacity-100">
              <Tooltip>
                <TooltipTrigger
                  render={
                    <Button
                      aria-label="Open full screen"
                      size="icon-xs"
                      variant="glass"
                      onClick={async () => {
                        const url =
                          loaded !== null && loaded.expiresAt - Date.now() > MIN_URL_LIFE_MS
                            ? src
                            : await refresh().catch(() => null);
                        if (url !== null) setExpandedSrc(url);
                        else
                          toastManager.add({
                            type: "error",
                            title: "Page unavailable",
                            description: "Reconnect to the environment and try again.",
                          });
                      }}
                    />
                  }
                >
                  <Maximize2Icon className="size-3.5" />
                </TooltipTrigger>
                <TooltipPopup side="left">Open full screen</TooltipPopup>
              </Tooltip>
            </div>
            {expandedSrc !== null ? (
              <HtmlRenderDialog
                src={expandedSrc}
                title={title}
                threadRef={props.threadRef}
                onClose={() => setExpandedSrc(null)}
              />
            ) : null}
          </>
        ) : failed ? (
          <p className="flex size-full items-center justify-center text-muted-foreground text-xs">
            Unable to load {title}
          </p>
        ) : null}
      </div>
      {showStrip ? (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-muted/40 px-3 py-2 text-xs">
          <div className="flex min-w-0 flex-1 flex-col gap-1.5">
            <p className="text-foreground">{labState.summary}</p>
            {labState.checks !== undefined && labState.checks.length > 0 ? (
              <div className="flex flex-wrap gap-1.5">
                {labState.checks.map((check, index) => (
                  <span
                    // oxlint-disable-next-line react/no-array-index-key -- lab checks have no stable id
                    key={index}
                    className={cn(
                      "inline-flex items-center gap-1 rounded-full border px-2 py-0.5 font-medium text-xs",
                      check.passed
                        ? "border-correct/50 bg-correct-surface text-correct"
                        : "border-border bg-card text-muted-foreground",
                    )}
                  >
                    {check.passed ? (
                      <Tick className="size-3" />
                    ) : (
                      <span
                        aria-hidden
                        className="size-2 shrink-0 rounded-full border border-muted-foreground/50"
                      />
                    )}
                    <span>{check.label}</span>
                  </span>
                ))}
              </div>
            ) : null}
          </div>
          {!props.labLocked ? (
            <Button
              type="button"
              size="xs"
              variant="ghost"
              onClick={() => setInternalResetNonce((value) => value + 1)}
            >
              <RotateCcwIcon />
              Reset
            </Button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
