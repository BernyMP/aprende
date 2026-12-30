import { describe, expect, it, vi } from "vite-plus/test";

import {
  createVoiceRecognitionController,
  extractSpeechTranscripts,
  formatVoiceError,
  joinVoiceTranscript,
  resolveSpeechRecognitionConstructor,
  type SpeechRecognitionErrorEventLike,
  type SpeechRecognitionLike,
  type SpeechRecognitionResultEventLike,
} from "./useVoiceInput";

function makeResultEvent(
  items: ReadonlyArray<{ readonly isFinal: boolean; readonly transcript: string }>,
  resultIndex = 0,
): SpeechRecognitionResultEventLike {
  const results = Object.assign(
    items.map((item) => ({
      isFinal: item.isFinal,
      length: 1,
      0: { transcript: item.transcript },
    })),
    { length: items.length },
  );
  return { resultIndex, results };
}

class FakeSpeechRecognition implements SpeechRecognitionLike {
  static instances: FakeSpeechRecognition[] = [];
  static throwOnStart = false;

  continuous = false;
  interimResults = false;
  lang = "";
  onstart: (() => void) | null = null;
  onend: (() => void) | null = null;
  onresult: ((event: SpeechRecognitionResultEventLike) => void) | null = null;
  onerror: ((event: SpeechRecognitionErrorEventLike) => void) | null = null;

  startCalls = 0;
  stopCalls = 0;
  abortCalls = 0;

  constructor() {
    FakeSpeechRecognition.instances.push(this);
  }

  start() {
    this.startCalls += 1;
    if (FakeSpeechRecognition.throwOnStart) {
      throw new Error("start failed");
    }
    this.onstart?.();
  }

  stop() {
    this.stopCalls += 1;
  }

  abort() {
    this.abortCalls += 1;
  }
}

describe("resolveSpeechRecognitionConstructor", () => {
  it("prefers standard SpeechRecognition and falls back to webkitSpeechRecognition", () => {
    class Standard extends FakeSpeechRecognition {}
    class Webkit extends FakeSpeechRecognition {}
    expect(
      resolveSpeechRecognitionConstructor({
        SpeechRecognition: Standard,
        webkitSpeechRecognition: Webkit,
      }),
    ).toBe(Standard);
    expect(resolveSpeechRecognitionConstructor({ webkitSpeechRecognition: Webkit })).toBe(Webkit);
    expect(resolveSpeechRecognitionConstructor({})).toBeNull();
    expect(resolveSpeechRecognitionConstructor(undefined)).toBeNull();
  });
});

describe("joinVoiceTranscript", () => {
  it.each([
    ["", "hello world", "hello world"],
    ["", "   ", ""],
    ["First idea", "second idea", "First idea second idea"],
    ["First idea ", "second idea", "First idea second idea"],
    ["First idea\n", "second idea", "First idea\nsecond idea"],
    ["First idea", "  ", "First idea"],
  ] as const)("joins %j + %j -> %j", (existing, spoken, expected) => {
    expect(joinVoiceTranscript(existing, spoken)).toBe(expected);
  });
});

describe("extractSpeechTranscripts", () => {
  it("separates final and interim phrases starting at resultIndex", () => {
    const event = makeResultEvent(
      [
        { isFinal: true, transcript: "old phrase" },
        { isFinal: true, transcript: "  first part  " },
        { isFinal: false, transcript: "still speaking" },
      ],
      1,
    );
    expect(extractSpeechTranscripts(event)).toEqual({
      finalText: "first part",
      interimText: "still speaking",
    });
  });
});

describe("formatVoiceError", () => {
  it.each([
    ["aborted", null],
    ["no-speech", null],
    ["not-allowed", "Microphone access was blocked."],
    ["service-not-allowed", "Microphone access was blocked."],
    ["audio-capture", "No microphone was found."],
    ["network", "Voice recognition needs a connection."],
    ["unknown", "Voice input stopped."],
  ] as const)("maps %s", (code, expected) => {
    expect(formatVoiceError(code)).toBe(expected);
  });
});

describe("createVoiceRecognitionController", () => {
  it("streams interim captions, delivers finalized phrases, and toggles cleanly", () => {
    FakeSpeechRecognition.instances = [];
    FakeSpeechRecognition.throwOnStart = false;
    const onListeningChange = vi.fn();
    const onInterimChange = vi.fn();
    const onErrorChange = vi.fn();
    const onTranscript = vi.fn();

    const controller = createVoiceRecognitionController({
      constructor: FakeSpeechRecognition,
      lang: "en-US",
      onListeningChange,
      onInterimChange,
      onErrorChange,
      onTranscript,
    });

    controller.toggle();
    const recognition = FakeSpeechRecognition.instances.at(-1)!;
    expect(recognition.continuous).toBe(true);
    expect(recognition.interimResults).toBe(true);
    expect(recognition.lang).toBe("en-US");
    expect(recognition.startCalls).toBe(1);
    expect(onListeningChange).toHaveBeenLastCalledWith(true);

    recognition.onresult?.(makeResultEvent([{ isFinal: false, transcript: "I think that" }]));
    expect(onInterimChange).toHaveBeenLastCalledWith("I think that");
    expect(onTranscript).not.toHaveBeenCalled();

    recognition.onresult?.(
      makeResultEvent([{ isFinal: true, transcript: "I think that energy stays constant" }]),
    );
    expect(onInterimChange).toHaveBeenLastCalledWith("");
    expect(onTranscript).toHaveBeenCalledWith("I think that energy stays constant");

    controller.toggle();
    expect(recognition.stopCalls).toBe(1);
    expect(onListeningChange).toHaveBeenLastCalledWith(false);
    expect(onInterimChange).toHaveBeenLastCalledWith("");

    recognition.onend?.();
    controller.dispose();
  });

  it("aborts recognition on dispose and ignores subsequent events", () => {
    FakeSpeechRecognition.instances = [];
    FakeSpeechRecognition.throwOnStart = false;
    const onTranscript = vi.fn();
    const onListeningChange = vi.fn();

    const controller = createVoiceRecognitionController({
      constructor: FakeSpeechRecognition,
      onListeningChange,
      onInterimChange: vi.fn(),
      onErrorChange: vi.fn(),
      onTranscript,
    });

    controller.start();
    const recognition = FakeSpeechRecognition.instances.at(-1)!;
    controller.dispose();

    expect(recognition.abortCalls).toBe(1);
    expect(recognition.onresult).toBeNull();
    expect(recognition.onend).toBeNull();
    expect(onTranscript).not.toHaveBeenCalled();
  });

  it("reports startup errors cleanly and no-ops when unsupported", () => {
    FakeSpeechRecognition.instances = [];
    FakeSpeechRecognition.throwOnStart = true;
    const onListeningChange = vi.fn();
    const onErrorChange = vi.fn();

    const failing = createVoiceRecognitionController({
      constructor: FakeSpeechRecognition,
      onListeningChange,
      onInterimChange: vi.fn(),
      onErrorChange,
      onTranscript: vi.fn(),
    });

    failing.start();
    expect(onListeningChange).toHaveBeenLastCalledWith(false);
    expect(onErrorChange).toHaveBeenLastCalledWith("Voice input could not start.");
    FakeSpeechRecognition.throwOnStart = false;

    const unsupported = createVoiceRecognitionController({
      constructor: null,
      onListeningChange: vi.fn(),
      onInterimChange: vi.fn(),
      onErrorChange: vi.fn(),
      onTranscript: vi.fn(),
    });
    expect(() => unsupported.toggle()).not.toThrow();
    expect(() => unsupported.dispose()).not.toThrow();
  });
});
