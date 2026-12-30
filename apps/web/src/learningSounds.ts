import { getClientSettings } from "./hooks/useSettings";

let audioContext: AudioContext | undefined;
let lastPlayedAt = 0;

const MIN_RETRIGGER_MS = 35;
const MAX_STREAK_SEMITONES = 5;

function getAudioContext(): AudioContext | null {
  const host = globalThis as typeof globalThis & {
    readonly AudioContext?: typeof AudioContext;
    readonly webkitAudioContext?: typeof AudioContext;
  };
  const Ctor = host.AudioContext ?? host.webkitAudioContext;
  if (typeof Ctor !== "function") return null;
  if (!audioContext || audioContext.state === "closed") {
    try {
      audioContext = new Ctor();
    } catch {
      return null;
    }
  }
  if (audioContext.state === "suspended") {
    void audioContext.resume().catch(() => undefined);
  }
  return audioContext;
}

function shouldPlay(force?: boolean): boolean {
  if (force) return true;
  return getClientSettings().learningSoundsEnabled;
}

function canTrigger(now: number): boolean {
  if (now - lastPlayedAt < MIN_RETRIGGER_MS) return false;
  lastPlayedAt = now;
  return true;
}

interface ToneSpec {
  readonly frequency: number;
  readonly delay: number;
  readonly duration: number;
  readonly peakGain: number;
  readonly type: OscillatorType;
  readonly harmonicGain?: number;
  readonly filterHz: number;
}

function scheduleTones(context: AudioContext, tones: ReadonlyArray<ToneSpec>): void {
  const base = context.currentTime + 0.004;
  const filter = context.createBiquadFilter();
  filter.type = "lowpass";
  filter.frequency.setValueAtTime(tones[0]?.filterHz ?? 3600, base);
  filter.connect(context.destination);

  for (const tone of tones) {
    const start = base + tone.delay;
    const stop = start + tone.duration;
    const gain = context.createGain();
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.linearRampToValueAtTime(tone.peakGain, start + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.0001, stop);
    gain.connect(filter);

    const osc = context.createOscillator();
    osc.type = tone.type;
    osc.frequency.setValueAtTime(tone.frequency, start);
    osc.connect(gain);
    osc.start(start);
    osc.stop(stop + 0.015);

    if (tone.harmonicGain && tone.harmonicGain > 0) {
      const overtoneGain = context.createGain();
      overtoneGain.gain.setValueAtTime(0.0001, start);
      overtoneGain.gain.linearRampToValueAtTime(tone.peakGain * tone.harmonicGain, start + 0.006);
      overtoneGain.gain.exponentialRampToValueAtTime(0.0001, start + tone.duration * 0.65);
      overtoneGain.connect(filter);

      const overtone = context.createOscillator();
      overtone.type = "triangle";
      overtone.frequency.setValueAtTime(tone.frequency * 2, start);
      overtone.connect(overtoneGain);
      overtone.start(start);
      overtone.stop(start + tone.duration * 0.65 + 0.015);
    }
  }
}

/** Call inside a click or keydown gesture so browsers unlock the audio graph immediately. */
export function unlockLearningAudio(): void {
  if (!getClientSettings().learningSoundsEnabled) return;
  getAudioContext();
}

/** Rising warm two-note chime whose pitch climbs slightly with each consecutive right answer. */
export function playCorrectSound(streak = 1, options?: { readonly force?: boolean }): void {
  if (!shouldPlay(options?.force)) return;
  const now = performance.now();
  if (!options?.force && !canTrigger(now)) return;
  const context = getAudioContext();
  if (!context) return;

  const semitones = Math.min(Math.max(0, Math.floor(streak) - 1), MAX_STREAK_SEMITONES);
  const scale = 2 ** (semitones / 12);
  // F5 -> A5 rising major third, climbing musically with streak.
  scheduleTones(context, [
    {
      frequency: 698.46 * scale,
      delay: 0,
      duration: 0.14,
      peakGain: 0.14,
      type: "sine",
      harmonicGain: 0.24,
      filterHz: 3800,
    },
    {
      frequency: 880 * scale,
      delay: 0.068,
      duration: 0.22,
      peakGain: 0.16,
      type: "sine",
      harmonicGain: 0.26,
      filterHz: 3800,
    },
  ]);
}

/** Bright four-note major arpeggio for finishing a sequence, quick review, or solved problem. */
export function playCelebrationSound(options?: { readonly force?: boolean }): void {
  if (!shouldPlay(options?.force)) return;
  const now = performance.now();
  if (!options?.force && !canTrigger(now)) return;
  const context = getAudioContext();
  if (!context) return;

  // C5 -> E5 -> G5 -> C6 warm triumphant arpeggio.
  scheduleTones(context, [
    {
      frequency: 523.25,
      delay: 0,
      duration: 0.13,
      peakGain: 0.13,
      type: "sine",
      harmonicGain: 0.22,
      filterHz: 4200,
    },
    {
      frequency: 659.25,
      delay: 0.06,
      duration: 0.14,
      peakGain: 0.14,
      type: "sine",
      harmonicGain: 0.22,
      filterHz: 4200,
    },
    {
      frequency: 783.99,
      delay: 0.12,
      duration: 0.16,
      peakGain: 0.15,
      type: "sine",
      harmonicGain: 0.24,
      filterHz: 4200,
    },
    {
      frequency: 1046.5,
      delay: 0.185,
      duration: 0.3,
      peakGain: 0.17,
      type: "sine",
      harmonicGain: 0.28,
      filterHz: 4200,
    },
  ]);
}

/** Distinct, warm descending wooden double-thud for a missed answer. */
export function playMistakeSound(options?: { readonly force?: boolean }): void {
  if (!shouldPlay(options?.force)) return;
  const now = performance.now();
  if (!options?.force && !canTrigger(now)) return;
  const context = getAudioContext();
  if (!context) return;

  // D4 -> Bb3 filtered descending major third — unmistakable miss without harsh buzzing.
  scheduleTones(context, [
    {
      frequency: 293.66,
      delay: 0,
      duration: 0.11,
      peakGain: 0.14,
      type: "triangle",
      filterHz: 950,
    },
    {
      frequency: 233.08,
      delay: 0.088,
      duration: 0.16,
      peakGain: 0.15,
      type: "triangle",
      filterHz: 950,
    },
  ]);
}

export function __resetLearningSoundsForTests(): void {
  audioContext = undefined;
  lastPlayedAt = 0;
}
