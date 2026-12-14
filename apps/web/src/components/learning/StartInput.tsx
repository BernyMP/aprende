import { ArrowRightIcon, PaperclipIcon, UploadIcon, XIcon } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";

import { cn } from "~/lib/utils";

import { resolveDroppedFolderPath } from "../chat/folderDrop";
import { Button } from "../ui/button";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";
import { EXAMPLE_GOALS } from "./goalStart.logic";
import { START_SOMETHING_NEW_EVENT } from "./useNewNotebook";

const fileName = (path: string) => path.split(/[\\/]/).at(-1) ?? path;

/**
 * The one input: what the learner wants to learn, in their words. Enter starts it. Example chips
 * fill the input and never submit; dropped files join as the learner's own material.
 */
export function StartInput(props: {
  readonly value: string;
  readonly onValueChange: (value: string) => void;
  readonly onStart: (goal: { words: string; sources: ReadonlyArray<string> }) => void;
  /** Enter on an empty input, for a screen whose main action is something else. */
  readonly onEmptyEnter?: () => void;
  readonly hero?: boolean;
  readonly autoFocus?: boolean;
  /** Dropped files are read by path, so only where this app shares the tutor's disk. */
  readonly acceptsFiles: boolean;
  readonly labelledBy?: string;
}) {
  const { value, hero = false } = props;
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const hintId = useId();
  const [sources, setSources] = useState<ReadonlyArray<string>>([]);
  const [dragging, setDragging] = useState(false);
  const getPathForFile = props.acceptsFiles ? window.desktopBridge?.getPathForFile : undefined;

  // oxlint-disable-next-line aprende/no-unreasoned-state-sync -- focuses the input when another surface (search, a shortcut) asks to start something new
  useEffect(() => {
    const focus = () => inputRef.current?.focus();
    window.addEventListener(START_SOMETHING_NEW_EVENT, focus);
    return () => window.removeEventListener(START_SOMETHING_NEW_EVENT, focus);
  }, []);

  const submit = () => {
    if (value.trim() === "") props.onEmptyEnter?.();
    else props.onStart({ words: value, sources });
  };

  return (
    <div className="flex w-full flex-col gap-3">
      <form
        className={cn(
          "flex w-full items-end gap-2 border bg-card text-card-foreground shadow-sheet transition-[border-color,box-shadow] duration-150 focus-within:border-ring focus-within:ring-2 focus-within:ring-ring/24 focus-within:ring-inset",
          hero ? "rounded-3xl p-3 pl-5" : "rounded-2xl p-2 pl-4",
          dragging && "border-info ring-2 ring-info/24 ring-inset",
        )}
        onSubmit={(event) => {
          event.preventDefault();
          submit();
        }}
        onDragOver={(event) => {
          if (getPathForFile === undefined || !event.dataTransfer.types.includes("Files")) return;
          event.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(event) => {
          setDragging(false);
          if (getPathForFile === undefined) return;
          event.preventDefault();
          const paths = [...event.dataTransfer.files].flatMap((file) => {
            const path = resolveDroppedFolderPath(file, getPathForFile);
            return path === null ? [] : [path];
          });
          setSources((current) => [...new Set([...current, ...paths])]);
          inputRef.current?.focus();
        }}
      >
        <div className="flex min-w-0 flex-1 flex-col gap-2">
          <textarea
            ref={inputRef}
            rows={1}
            autoFocus={props.autoFocus}
            aria-labelledby={props.labelledBy}
            aria-label={
              props.labelledBy === undefined ? "What do you want to understand?" : undefined
            }
            aria-describedby={hintId}
            className={cn(
              "field-sizing-content max-h-40 w-full resize-none bg-transparent text-foreground outline-none placeholder:text-muted-foreground/70",
              hero ? "py-2 text-xl leading-snug" : "py-1.5 text-base",
            )}
            placeholder={
              hero
                ? "How do neural networks actually learn"
                : "Something new? Say what you want to understand"
            }
            value={value}
            onChange={(event) => props.onValueChange(event.currentTarget.value)}
            onKeyDown={(event) => {
              if (event.key !== "Enter" || event.shiftKey) return;
              // Enter that commits an IME composition is not a submit.
              if (event.nativeEvent.isComposing || event.keyCode === 229) return;
              event.preventDefault();
              submit();
            }}
          />
          {sources.length === 0 ? null : (
            <ul aria-label="Your material" className="flex flex-wrap gap-1.5 pb-1">
              {sources.map((source) => (
                <li
                  key={source}
                  className="flex min-w-0 items-center gap-1 rounded-full border bg-background py-0.5 pr-0.5 pl-2.5 text-muted-foreground text-xs"
                >
                  <PaperclipIcon aria-hidden className="size-3 shrink-0" />
                  <Tooltip>
                    <TooltipTrigger render={<span className="truncate" />}>
                      {fileName(source)}
                    </TooltipTrigger>
                    <TooltipPopup>{source}</TooltipPopup>
                  </Tooltip>
                  <Button
                    type="button"
                    size="icon-micro"
                    variant="ghost-muted"
                    aria-label={`Remove ${fileName(source)}`}
                    onClick={() =>
                      setSources((current) => current.filter((entry) => entry !== source))
                    }
                  >
                    <XIcon />
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </div>
        {hero ? (
          <Button type="submit" size="hero" variant="press" disabled={value.trim() === ""}>
            Start
            <span aria-hidden>↵</span>
          </Button>
        ) : (
          <Button
            type="submit"
            size="icon"
            variant="press"
            aria-label="Start"
            disabled={value.trim() === ""}
          >
            <ArrowRightIcon />
          </Button>
        )}
      </form>
      {hero ? (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-muted-foreground text-sm">Or try</span>
            <ul aria-label="Examples" className="contents">
              {EXAMPLE_GOALS.map((example) => (
                <li key={example}>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      props.onValueChange(example);
                      inputRef.current?.focus();
                    }}
                  >
                    {example}
                  </Button>
                </li>
              ))}
            </ul>
          </div>
          <p id={hintId} className="flex items-center gap-2 text-muted-foreground text-sm">
            <UploadIcon aria-hidden className="size-4 shrink-0" />
            <span>
              <strong className="font-semibold text-foreground">Have material?</strong>{" "}
              {getPathForFile === undefined
                ? "Paste a link or a file path and learn from that."
                : "Drop in a PDF, your notes or a repo and learn from that."}
            </span>
          </p>
        </>
      ) : (
        <span id={hintId} className="sr-only">
          Press Enter to start.
        </span>
      )}
    </div>
  );
}
