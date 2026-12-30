import { DEFAULT_CLIENT_SETTINGS } from "@aprende/contracts/settings";
import { describe, expect, it, vi } from "vite-plus/test";

import {
  __resetClientSettingsPersistenceForTests,
  __setClientSettingsForTests,
} from "./hooks/useSettings";
import {
  __resetLearningSoundsForTests,
  playCelebrationSound,
  playCorrectSound,
  playMistakeSound,
  unlockLearningAudio,
} from "./learningSounds";

interface RecordedOscillator {
  type: OscillatorType;
  frequencies: number[];
  starts: number[];
  stops: number[];
}

function installFakeAudioContext() {
  const oscillators: RecordedOscillator[] = [];
  const resume = vi.fn(() => Promise.resolve());
  const state: AudioContextState = "running";

  class FakeAudioContext {
    currentTime = 1;
    state = state;
    destination = {};
    resume = resume;

    createBiquadFilter() {
      return {
        type: "lowpass",
        frequency: { setValueAtTime: vi.fn() },
        connect: vi.fn(),
      };
    }

    createGain() {
      return {
        gain: {
          setValueAtTime: vi.fn(),
          linearRampToValueAtTime: vi.fn(),
          exponentialRampToValueAtTime: vi.fn(),
        },
        connect: vi.fn(),
      };
    }

    createOscillator() {
      const record: RecordedOscillator = {
        type: "sine",
        frequencies: [],
        starts: [],
        stops: [],
      };
      oscillators.push(record);
      return {
        get type() {
          return record.type;
        },
        set type(next: OscillatorType) {
          record.type = next;
        },
        frequency: {
          setValueAtTime: (freq: number) => {
            record.frequencies.push(freq);
          },
        },
        connect: vi.fn(),
        start: (when: number) => {
          record.starts.push(when);
        },
        stop: (when: number) => {
          record.stops.push(when);
        },
      };
    }
  }

  const original = globalThis.AudioContext;
  Object.defineProperty(globalThis, "AudioContext", {
    configurable: true,
    writable: true,
    value: FakeAudioContext,
  });

  return {
    oscillators,
    resume,
    [Symbol.dispose]() {
      Object.defineProperty(globalThis, "AudioContext", {
        configurable: true,
        writable: true,
        value: original,
      });
    },
  };
}

describe("learningSounds", () => {
  it("plays rising chime for correct answers and climbs pitch with streak", () => {
    __resetClientSettingsPersistenceForTests();
    __resetLearningSoundsForTests();
    __setClientSettingsForTests({ ...DEFAULT_CLIENT_SETTINGS, learningSoundsEnabled: true });
    using audio = installFakeAudioContext();

    playCorrectSound(1, { force: true });
    const baseFundamentals = audio.oscillators
      .filter((osc) => osc.type === "sine")
      .map((osc) => osc.frequencies[0]!);
    expect(baseFundamentals).toHaveLength(2);
    expect(baseFundamentals[1]!).toBeGreaterThan(baseFundamentals[0]!);

    audio.oscillators.length = 0;
    playCorrectSound(4, { force: true });
    const streakFundamentals = audio.oscillators
      .filter((osc) => osc.type === "sine")
      .map((osc) => osc.frequencies[0]!);
    expect(streakFundamentals).toHaveLength(2);
    expect(streakFundamentals[0]!).toBeGreaterThan(baseFundamentals[0]!);
  });

  it("plays a descending double-thud on mistakes and a 4-note arpeggio on celebration", () => {
    __resetClientSettingsPersistenceForTests();
    __resetLearningSoundsForTests();
    __setClientSettingsForTests({ ...DEFAULT_CLIENT_SETTINGS, learningSoundsEnabled: true });
    using audio = installFakeAudioContext();

    playMistakeSound({ force: true });
    const mistakeFreqs = audio.oscillators.map((osc) => osc.frequencies[0]!);
    expect(mistakeFreqs).toHaveLength(2);
    expect(mistakeFreqs[1]!).toBeLessThan(mistakeFreqs[0]!);

    audio.oscillators.length = 0;
    playCelebrationSound({ force: true });
    const celebrationFundamentals = audio.oscillators
      .filter((osc) => osc.type === "sine")
      .map((osc) => osc.frequencies[0]!);
    expect(celebrationFundamentals).toHaveLength(4);
    expect(celebrationFundamentals[3]!).toBeGreaterThan(celebrationFundamentals[0]!);
  });

  it("stays silent when learningSoundsEnabled is false unless forced", () => {
    __resetClientSettingsPersistenceForTests();
    __resetLearningSoundsForTests();
    __setClientSettingsForTests({ ...DEFAULT_CLIENT_SETTINGS, learningSoundsEnabled: false });
    using audio = installFakeAudioContext();

    unlockLearningAudio();
    playCorrectSound(2);
    playMistakeSound();
    playCelebrationSound();
    expect(audio.oscillators).toHaveLength(0);

    playCorrectSound(1, { force: true });
    expect(audio.oscillators.length).toBeGreaterThan(0);
  });
});
