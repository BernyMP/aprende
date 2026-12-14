import { type ReactNode } from "react";
import { cn, isMacPlatform } from "~/lib/utils";
import ChatMarkdown from "../ChatMarkdown";
import { Kicker } from "./Folio";

export function TaskPrompt(props: {
  readonly label: string;
  readonly active: boolean;
  readonly title?: string | undefined;
  readonly detail?: ReactNode;
  readonly prompt: string;
  readonly cwd: string | undefined;
}) {
  return (
    <header className="flex min-w-0 flex-col gap-3">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <Kicker as="span" className={cn("flex items-center gap-2", props.active && "text-info")}>
          {props.active && (
            <span aria-hidden className="size-2 rounded-full border-2 border-current" />
          )}
          {props.label}
        </Kicker>
        {props.detail}
      </div>
      {props.title && (
        <h3 className="type-display text-balance text-display-md wrap-anywhere">{props.title}</h3>
      )}
      <ChatMarkdown
        text={props.prompt}
        cwd={props.cwd}
        className={cn(props.active && "text-foreground text-pretty text-prompt")}
      />
    </header>
  );
}

export function SubmitKeys() {
  return (
    <kbd
      aria-hidden
      className="ms-auto hidden gap-1.5 font-sans text-muted-foreground text-xs sm:inline-flex [@media(pointer:coarse)]:hidden"
    >
      {isMacPlatform(navigator.platform) ? "⌘" : "Ctrl"} + Enter
    </kbd>
  );
}

/**
 * The pick keys of a card, said only while they work: keys go where focus is. `group/answer` is
 * on the card's answer form; anywhere else, a letter typed starts a question to the tutor.
 */
export function PickKeysHint(props: { readonly children: ReactNode }) {
  return (
    <span className="max-sm:hidden [@media(pointer:coarse)]:hidden">
      <span className="hidden group-focus-within/answer:inline">{props.children}</span>
      <span className="group-focus-within/answer:hidden">
        Typing goes to your question below. Click an option to use its key.
      </span>
    </span>
  );
}
