import { MicIcon, MicOffIcon } from "lucide-react";
import { useEffect } from "react";

import { Button } from "../ui/button";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";
import { useVoiceInput } from "./useVoiceInput";

export interface VoiceThinkButtonProps {
  readonly onTranscript: (finalText: string) => void;
  readonly disabled?: boolean | undefined;
  readonly lang?: string | undefined;
  readonly size?: "icon-xs" | "xs" | undefined;
}

export function VoiceThinkButton(props: VoiceThinkButtonProps) {
  const voice = useVoiceInput({
    onTranscript: props.onTranscript,
    lang: props.lang,
  });
  const disabled = props.disabled === true;
  const { listening, stop } = voice;

  // oxlint-disable-next-line aprende/no-unreasoned-state-sync -- stops active browser speech recognition when the control becomes disabled
  useEffect(() => {
    if (disabled && listening) stop();
  }, [disabled, listening, stop]);

  if (!voice.supported) return null;

  const label = voice.listening ? "Stop voice input" : "Speak your thinking";
  const tooltip = voice.listening ? "Stop voice input" : (voice.error ?? "Speak your thinking");
  const size = props.size ?? "icon-xs";

  return (
    <div className="inline-flex min-w-0 items-center gap-1.5">
      {voice.listening && voice.interimTranscript.length > 0 ? (
        <span
          role="status"
          aria-live="polite"
          className="inline-flex max-w-44 items-center gap-1.5 rounded-full border border-border bg-muted/70 px-2.5 py-0.5 text-muted-foreground text-xs"
        >
          <span aria-hidden className="size-1.5 shrink-0 rounded-full bg-destructive" />
          <span className="truncate">{voice.interimTranscript}</span>
        </span>
      ) : null}
      <Tooltip>
        <TooltipTrigger
          render={
            <Button
              type="button"
              size={size}
              variant={voice.listening ? "destructive" : "ghost-muted"}
              disabled={disabled}
              aria-pressed={voice.listening}
              aria-label={label}
              onClick={voice.toggle}
            />
          }
        >
          {voice.listening ? <MicOffIcon aria-hidden /> : <MicIcon aria-hidden />}
          {size === "xs" ? (voice.listening ? "Stop" : "Speak") : null}
        </TooltipTrigger>
        <TooltipPopup>{tooltip}</TooltipPopup>
      </Tooltip>
    </div>
  );
}
