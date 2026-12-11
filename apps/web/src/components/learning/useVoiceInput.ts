import { useEffect, useRef, useState } from "react";

import { useStableCallback } from "~/hooks/useStableCallback";

export interface SpeechRecognitionAlternativeLike {
  readonly transcript: string;
}

export interface SpeechRecognitionResultLike {
  readonly isFinal: boolean;
  readonly length: number;
  readonly [index: number]: SpeechRecognitionAlternativeLike | undefined;
}

export interface SpeechRecognitionResultListLike {
  readonly length: number;
  readonly [index: number]: SpeechRecognitionResultLike | undefined;
}

export interface SpeechRecognitionResultEventLike {
  readonly resultIndex?: number | undefined;
  readonly results: SpeechRecognitionResultListLike;
}

export interface SpeechRecognitionErrorEventLike {
  readonly error: string;
}

export interface SpeechRecognitionLike {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onstart: (() => void) | null;
  onend: (() => void) | null;
  onresult: ((event: SpeechRecognitionResultEventLike) => void) | null;
  onerror: ((event: SpeechRecognitionErrorEventLike) => void) | null;
  start: () => void;
  stop: () => void;
  abort?: () => void;
}

export type SpeechRecognitionConstructorLike = new () => SpeechRecognitionLike;

interface SpeechRecognitionWindow {
  readonly SpeechRecognition?: SpeechRecognitionConstructorLike | undefined;
  readonly webkitSpeechRecognition?: SpeechRecognitionConstructorLike | undefined;
}

export function resolveSpeechRecognitionConstructor(
  scope: SpeechRecognitionWindow | undefined = typeof window === "undefined"
    ? undefined
    : (window as unknown as SpeechRecognitionWindow),
): SpeechRecognitionConstructorLike | null {
  return scope?.SpeechRecognition ?? scope?.webkitSpeechRecognition ?? null;
}

export function extractSpeechTranscripts(event: SpeechRecognitionResultEventLike): {
  readonly finalText: string;
  readonly interimText: string;
} {
  const finalParts: string[] = [];
  const interimParts: string[] = [];
  const startIndex = Math.max(0, event.resultIndex ?? 0);
  for (let index = startIndex; index < event.results.length; index += 1) {
    const result = event.results[index];
    if (result === undefined) continue;
    const transcript = result[0]?.transcript?.trim() ?? "";
    if (transcript.length === 0) continue;
    if (result.isFinal) finalParts.push(transcript);
    else interimParts.push(transcript);
  }
  return {
    finalText: finalParts.join(" "),
    interimText: interimParts.join(" "),
  };
}

export function joinVoiceTranscript(existing: string, spoken: string): string {
  const trimmed = spoken.trim();
  if (trimmed.length === 0) return existing;
  if (existing.length === 0) return trimmed;
  return /\s$/.test(existing) ? `${existing}${trimmed}` : `${existing} ${trimmed}`;
}

export function formatVoiceError(errorCode: string): string | null {
  switch (errorCode) {
    case "aborted":
    case "no-speech":
      return null;
    case "not-allowed":
    case "service-not-allowed":
      return "Microphone access was blocked.";
    case "audio-capture":
      return "No microphone was found.";
    case "network":
      return "Voice recognition needs a connection.";
    default:
      return "Voice input stopped.";
  }
}

export interface VoiceRecognitionController {
  readonly start: () => void;
  readonly stop: () => void;
  readonly toggle: () => void;
  readonly dispose: () => void;
}

export interface VoiceRecognitionControllerOptions {
  readonly constructor: SpeechRecognitionConstructorLike | null;
  readonly lang?: string | undefined;
  readonly onListeningChange: (listening: boolean) => void;
  readonly onInterimChange: (interimTranscript: string) => void;
  readonly onErrorChange: (error: string | null) => void;
  readonly onTranscript: (finalText: string) => void;
}

function tryStartRecognition(recognition: SpeechRecognitionLike): boolean {
  try {
    recognition.start();
    return true;
  } catch {
    return false;
  }
}

function tryStopRecognition(recognition: SpeechRecognitionLike): void {
  try {
    recognition.stop();
  } catch {
    // Ignore stop calls after the browser already ended the session.
  }
}

function tryAbortRecognition(recognition: SpeechRecognitionLike): void {
  try {
    if (typeof recognition.abort === "function") recognition.abort();
    else recognition.stop();
  } catch {
    // Ignore abort calls after the browser already ended the session.
  }
}

function detachRecognition(recognition: SpeechRecognitionLike): void {
  recognition.onstart = null;
  recognition.onend = null;
  recognition.onresult = null;
  recognition.onerror = null;
}

export function createVoiceRecognitionController(
  options: VoiceRecognitionControllerOptions,
): VoiceRecognitionController {
  let activeRecognition: SpeechRecognitionLike | null = null;
  let isListening = false;
  let isStopping = false;
  let disposed = false;

  const start = () => {
    if (disposed || options.constructor === null) return;
    if (activeRecognition !== null) {
      if (!isStopping) return;
      detachRecognition(activeRecognition);
      tryAbortRecognition(activeRecognition);
      activeRecognition = null;
      isStopping = false;
    }

    const recognition = new options.constructor();
    recognition.continuous = true;
    recognition.interimResults = true;
    if (options.lang) recognition.lang = options.lang;

    recognition.onstart = () => {
      if (disposed || activeRecognition !== recognition) return;
      isListening = true;
      isStopping = false;
      options.onErrorChange(null);
      options.onListeningChange(true);
    };

    recognition.onresult = (event) => {
      if (disposed || activeRecognition !== recognition) return;
      const { finalText, interimText } = extractSpeechTranscripts(event);
      options.onInterimChange(isStopping ? "" : interimText);
      if (finalText.length > 0) options.onTranscript(finalText);
    };

    recognition.onerror = (event) => {
      if (disposed || activeRecognition !== recognition) return;
      options.onErrorChange(formatVoiceError(event.error));
    };

    recognition.onend = () => {
      if (activeRecognition !== recognition) return;
      detachRecognition(recognition);
      activeRecognition = null;
      isListening = false;
      isStopping = false;
      if (disposed) return;
      options.onInterimChange("");
      options.onListeningChange(false);
    };

    activeRecognition = recognition;
    isListening = true;
    isStopping = false;
    options.onErrorChange(null);
    options.onInterimChange("");
    options.onListeningChange(true);

    if (!tryStartRecognition(recognition)) {
      detachRecognition(recognition);
      activeRecognition = null;
      isListening = false;
      options.onListeningChange(false);
      options.onErrorChange("Voice input could not start.");
    }
  };

  const stop = () => {
    if (disposed || activeRecognition === null || isStopping) return;
    isListening = false;
    isStopping = true;
    options.onInterimChange("");
    options.onListeningChange(false);
    tryStopRecognition(activeRecognition);
  };

  const toggle = () => {
    if (isListening) stop();
    else start();
  };

  const dispose = () => {
    disposed = true;
    if (activeRecognition === null) return;
    const current = activeRecognition;
    activeRecognition = null;
    isListening = false;
    isStopping = false;
    detachRecognition(current);
    tryAbortRecognition(current);
  };

  return { start, stop, toggle, dispose };
}

export interface UseVoiceInputOptions {
  readonly onTranscript: (finalText: string) => void;
  readonly lang?: string | undefined;
}

export interface UseVoiceInputResult {
  readonly supported: boolean;
  readonly listening: boolean;
  readonly interimTranscript: string;
  readonly error: string | null;
  readonly toggle: () => void;
  readonly start: () => void;
  readonly stop: () => void;
}

export function useVoiceInput(options: UseVoiceInputOptions): UseVoiceInputResult {
  const [listening, setListening] = useState(false);
  const [interimTranscript, setInterimTranscript] = useState("");
  const [error, setError] = useState<string | null>(null);
  const onTranscriptStable = useStableCallback(options.onTranscript);
  const controllerRef = useRef<VoiceRecognitionController | null>(null);
  const supported = resolveSpeechRecognitionConstructor() !== null;

  // oxlint-disable-next-line aprende/no-unreasoned-state-sync -- owns the browser SpeechRecognition lifecycle and aborts active listening on unmount
  useEffect(() => {
    const constructor = resolveSpeechRecognitionConstructor();
    const controller = createVoiceRecognitionController({
      constructor,
      lang: options.lang,
      onListeningChange: setListening,
      onInterimChange: setInterimTranscript,
      onErrorChange: setError,
      onTranscript: onTranscriptStable,
    });
    controllerRef.current = controller;
    return () => {
      controller.dispose();
      if (controllerRef.current === controller) controllerRef.current = null;
    };
  }, [onTranscriptStable, options.lang]);

  return {
    supported,
    listening,
    interimTranscript,
    error,
    toggle: () => controllerRef.current?.toggle(),
    start: () => controllerRef.current?.start(),
    stop: () => controllerRef.current?.stop(),
  };
}
