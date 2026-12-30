import type {
  EnvironmentId,
  LearningFamiliarity,
  LearningPurpose,
  ThreadId,
} from "@aprende/contracts";
import { create } from "zustand";

/** A session the learner just started from the home input, until its first card arrives. */
export interface OpeningSession {
  readonly environmentId: EnvironmentId;
  readonly threadId: ThreadId;
  readonly title: string;
  /** What the learner typed, word for word. */
  readonly words: string;
  readonly familiarity: LearningFamiliarity | null;
  readonly purpose: LearningPurpose | null;
}

export type OpeningTaps = Pick<OpeningSession, "familiarity" | "purpose">;

interface OpeningSessionState {
  /** One at a time: a learner starts one goal, then answers its first card. */
  readonly opening: OpeningSession | null;
  readonly begin: (session: Omit<OpeningSession, keyof OpeningTaps>) => void;
  readonly tap: (threadId: ThreadId, taps: Partial<OpeningTaps>) => OpeningTaps | null;
  readonly end: (threadId: ThreadId) => void;
}

export const useOpeningSessionStore = create<OpeningSessionState>()((set, get) => ({
  opening: null,
  begin: (session) => set({ opening: { ...session, familiarity: null, purpose: null } }),
  tap: (threadId, taps) => {
    const { opening } = get();
    if (opening?.threadId !== threadId) return null;
    const next = { ...opening, ...taps };
    set({ opening: next });
    return { familiarity: next.familiarity, purpose: next.purpose };
  },
  end: (threadId) => {
    if (get().opening?.threadId === threadId) set({ opening: null });
  },
}));
