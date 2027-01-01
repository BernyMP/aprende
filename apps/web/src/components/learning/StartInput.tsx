import {
  ArrowRightIcon,
  ArrowUpRightIcon,
  FilePlus2Icon,
  PaperclipIcon,
  PlusIcon,
  XIcon,
} from "lucide-react";
import { type ReactNode, useEffect, useId, useRef, useState } from "react";

import { cn } from "~/lib/utils";
import { resolveDroppedFolderPath } from "../chat/folderDrop";
import { Button } from "../ui/button";
import { Tooltip, TooltipTrigger, TooltipPopup } from "../ui/tooltip";
import { Input } from "../ui/input";
import { ExampleArt } from "./Flight";
import { START_SOMETHING_NEW_EVENT } from "./useNewNotebook";

const examples = [
  { subject: "discount", goal: "Spot a misleading discount" },
  { subject: "camera", goal: "Freeze motion in a photo" },
  { subject: "code", goal: "Find a bug in a loop" },
] as const;

const fileName = (path: string) => path.split(/[\\/]/).filter(Boolean).at(-1) ?? path;

/** One place to express an intent. Sources and examples can be edited before a tutor starts. */
export function StartInput(props: {
  readonly value: string;
  readonly sources: readonly string[];
  readonly onSourcesChange: (items: readonly string[]) => void;
  readonly onValueChange: (value: string) => void;
  readonly onStart: (goal: { words: string; sources: ReadonlyArray<string> }) => void;
  readonly onEmptyEnter?: () => void;
  readonly hero: boolean;
  readonly autoFocus?: boolean;
  readonly acceptsFiles: boolean;
  readonly labelledBy?: string;
  readonly help?: ReactNode;
}) {
  const { value, hero } = props;
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const hintId = useId();
  const { sources, onSourcesChange } = props;
  const [source, setSource] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const getPathForFile = props.acceptsFiles ? window.desktopBridge?.getPathForFile : undefined;

  // oxlint-disable-next-line aprende/no-unreasoned-state-sync -- focus requests also come from the command palette and desktop menu
  useEffect(() => {
    const focus = () => inputRef.current?.focus();
    window.addEventListener(START_SOMETHING_NEW_EVENT, focus);
    return () => window.removeEventListener(START_SOMETHING_NEW_EVENT, focus);
  }, []);

  const add = (items: readonly string[]) => {
    onSourcesChange([...new Set([...sources, ...items])]);
    setSource(null);
    inputRef.current?.focus();
  };
  const addFiles = (files: FileList) => {
    const paths = [...files].flatMap((file) => {
      const path = resolveDroppedFolderPath(file, getPathForFile);
      return path === null ? [] : [path];
    });
    if (paths.length) add(paths);
  };
  const submit = () => {
    const extra = source?.trim();
    const material = extra ? [...new Set([...sources, extra])] : sources;
    const words =
      value.trim() || (material[0] ? "Teach me to use what’s in " + fileName(material[0]) : "");
    if (words === "") props.onEmptyEnter?.();
    else props.onStart({ words, sources: material });
  };
  const empty = !value.trim() && !sources.length && !source?.trim();
  return (
    <div className="flex min-w-0 flex-col gap-7">
      <form
        className={cn(
          "flex min-w-0 flex-col overflow-hidden rounded-xl border border-border-strong bg-card shadow-sheet transition-[box-shadow,border-color] focus-within:border-primary/75 focus-within:ring-2 focus-within:ring-inset focus-within:ring-primary/10",
          hero ? "gap-3 p-3 sm:p-4" : "gap-2 p-3",
          dragging && "border-primary ring-4 ring-primary/20",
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
          if (getPathForFile === undefined || !event.dataTransfer.files.length) return;
          event.preventDefault();
          addFiles(event.dataTransfer.files);
        }}
      >
        <div className={cn("flex min-w-0 gap-2", hero ? "flex-col" : "items-center")}>
          <textarea
            ref={inputRef}
            rows={hero ? 2 : 1}
            autoFocus={props.autoFocus}
            aria-labelledby={props.labelledBy}
            aria-label={
              props.labelledBy === undefined ? "What do you want to be able to do?" : undefined
            }
            aria-describedby={hintId}
            className={cn(
              "field-sizing-content max-h-44 min-w-0 flex-1 resize-none bg-transparent px-2 py-1 leading-relaxed text-foreground outline-none placeholder:text-muted-foreground/85",
              hero ? "min-h-16 text-base sm:text-lg" : "min-h-9 text-base",
            )}
            placeholder={
              hero ? "A topic, a question, or something you’d like to try…" : "Learn something new…"
            }
            value={value}
            onChange={(event) => props.onValueChange(event.currentTarget.value)}
            onKeyDown={(event) => {
              if (event.key !== "Enter" || event.shiftKey || event.repeat) return;
              if (event.nativeEvent.isComposing || event.keyCode === 229) return;
              event.preventDefault();
              submit();
            }}
          />
          {!hero && source === null && sources.length === 0 && (
            <Button
              variant="ghost-muted"
              size="icon-lg"
              aria-label="Add a source"
              onClick={() => setSource("")}
            >
              <PaperclipIcon />
            </Button>
          )}
          {!hero && (
            <Button
              type="submit"
              size="icon-lg"
              variant={empty ? "secondary" : "press"}
              aria-label="Start learning"
              disabled={empty}
            >
              <ArrowRightIcon />
            </Button>
          )}
        </div>
        {sources.length > 0 && (
          <ul aria-label="Your material" className="flex min-w-0 flex-wrap gap-2 px-1">
            {sources.map((path) => (
              <li
                key={path}
                className="flex max-w-full min-w-0 items-center gap-1.5 rounded-lg border bg-background py-1 pr-1 pl-2 text-sm"
              >
                <PaperclipIcon aria-hidden className="size-3.5 shrink-0" />
                <Tooltip>
                  <TooltipTrigger render={<span className="truncate" />}>
                    {fileName(path)}
                  </TooltipTrigger>
                  <TooltipPopup>{path}</TooltipPopup>
                </Tooltip>
                <Button
                  size="icon-xs"
                  variant="ghost-muted"
                  aria-label={`Remove ${fileName(path)}`}
                  onClick={() => onSourcesChange(sources.filter((entry) => entry !== path))}
                >
                  <XIcon />
                </Button>
              </li>
            ))}
          </ul>
        )}
        {source !== null && (
          <div className="flex min-w-0 items-center gap-1.5">
            <Input
              autoFocus
              aria-label="Link or file path"
              placeholder="Link or file path"
              className="min-w-0 flex-1"
              value={source}
              onChange={(event) => setSource(event.currentTarget.value)}
              onKeyDown={(event) => {
                if (event.nativeEvent.isComposing || event.keyCode === 229) return;
                if (event.key === "Enter" || event.key === "Escape") {
                  event.preventDefault();
                  if (event.key === "Escape") add([]);
                  else if (source.trim()) add([source.trim()]);
                }
              }}
            />
            <Button
              variant="secondary"
              disabled={!source.trim()}
              onClick={() => add([source.trim()])}
            >
              Add
            </Button>
            <Button
              variant="ghost-muted"
              size="icon-sm"
              aria-label="Cancel source"
              onClick={() => add([])}
            >
              <XIcon />
            </Button>
          </div>
        )}
        <div
          className={cn(
            "flex flex-wrap items-center gap-2",
            !hero && source === null && sources.length === 0 && "hidden",
          )}
        >
          <div className="flex min-w-0 flex-1 items-center gap-1">
            <Button
              size="sm"
              variant="ghost-muted"
              aria-label="Add a source"
              aria-expanded={source !== null}
              onClick={() => setSource(source === null ? "" : null)}
            >
              {getPathForFile ? <PlusIcon /> : <PaperclipIcon />}
              <span className={getPathForFile ? "max-sm:hidden" : undefined}>
                {getPathForFile ? "Add link" : "Add source"}
              </span>
            </Button>
            {getPathForFile && (
              <>
                <input
                  hidden
                  ref={fileRef}
                  type="file"
                  multiple
                  onChange={(event) => {
                    if (event.currentTarget.files) addFiles(event.currentTarget.files);
                    event.currentTarget.value = "";
                  }}
                />
                <Button
                  size="sm"
                  variant="ghost-muted"
                  aria-label="Choose files"
                  onClick={() => fileRef.current?.click()}
                >
                  <FilePlus2Icon />
                  Files
                </Button>
              </>
            )}
          </div>
          {hero && (
            <Button type="submit" size="xl" disabled={empty}>
              Start learning <ArrowRightIcon aria-hidden />
            </Button>
          )}
        </div>
        <span id={hintId} className="sr-only">
          Press Enter to start. Shift and Enter adds a line.
          {getPathForFile && " You can drop your own files here."}
        </span>
      </form>
      {props.help}
      {hero && (
        <section aria-label="Examples" className="flex flex-col gap-3.5">
          <h2 className="font-mono text-kicker uppercase text-muted-foreground">Try an example</h2>
          <ul className="grid gap-3 sm:grid-cols-3">
            {examples.map(({ subject, goal }) => (
              <li key={subject} className="min-w-0">
                <button
                  type="button"
                  className="group/example flex h-full w-full cursor-pointer items-center gap-3 rounded-lg border border-border bg-card px-3 py-3 text-left text-sm font-medium leading-snug text-foreground transition-colors outline-none hover:border-primary/50 hover:bg-accent/40 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring sm:gap-2.5 sm:py-3.5"
                  onClick={() => {
                    props.onValueChange(goal);
                    inputRef.current?.focus();
                  }}
                >
                  <ExampleArt subject={subject} />
                  <span className="min-w-0 flex-1 text-balance">{goal}</span>
                  <ArrowUpRightIcon
                    aria-hidden
                    className="size-4 shrink-0 text-muted-foreground/70 transition-colors group-hover/example:text-primary sm:self-start"
                  />
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
