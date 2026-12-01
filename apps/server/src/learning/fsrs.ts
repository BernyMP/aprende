// FSRS-6 from py-fsrs v6.3.4 (cb8b14e5157d14e7f8e448be2e5cbb933197ff6c), MIT License,
// Copyright (c) 2022 Open Spaced Repetition: https://github.com/open-spaced-repetition/py-fsrs/blob/v6.3.4/fsrs/scheduler.py
// Only Again and Good, without learning steps, same-day stability or fuzz: aprende schedules in days.

const FSRS6_WEIGHTS = [
  0.212, 1.2931, 2.3065, 8.2956, 6.4133, 0.8334, 3.0194, 0.001, 1.8722, 0.1666, 0.796, 1.4835,
  0.0614, 0.2629, 1.6483, 0.6014, 1.8729, 0.5425, 0.0912, 0.0658, 0.1542,
] as const;

const w = FSRS6_WEIGHTS;
const DECAY = -w[20];
const FACTOR = 0.9 ** (1 / DECAY) - 1;
const STABILITY_MIN = 0.001;
const MIN_DIFFICULTY = 1;
const MAX_DIFFICULTY = 10;

export type Grade = "again" | "good";

const rating = (grade: Grade) => (grade === "again" ? 1 : 3);
const EASY = 4;

export interface MemoryState {
  /** Days for retrievability to fall to 90%. */
  readonly stability: number;
  /** 1 to 10. */
  readonly difficulty: number;
}

const clampDifficulty = (difficulty: number) =>
  Math.min(Math.max(difficulty, MIN_DIFFICULTY), MAX_DIFFICULTY);

/** The chance of recalling it `elapsedDays` after the last review. */
export const retrievability = (elapsedDays: number, stability: number) =>
  (1 + (FACTOR * Math.max(0, elapsedDays)) / stability) ** DECAY;

/** Days until retrievability falls to `desiredRetention`, unrounded. */
export const intervalDays = (stability: number, desiredRetention: number) =>
  (stability / FACTOR) * (desiredRetention ** (1 / DECAY) - 1);

/** The stability whose interval at `desiredRetention` is `days`: the inverse of `intervalDays`. */
export const stabilityForInterval = (days: number, desiredRetention: number) =>
  (days * FACTOR) / (desiredRetention ** (1 / DECAY) - 1);

const rawInitialDifficulty = (r: number) => w[4] - Math.E ** (w[5] * (r - 1)) + 1;

/** The state after the first graded review. */
export const initialState = (grade: Grade): MemoryState => ({
  stability: Math.max(w[rating(grade) - 1]!, STABILITY_MIN),
  difficulty: clampDifficulty(rawInitialDifficulty(rating(grade))),
});

const nextDifficulty = (difficulty: number, grade: Grade) => {
  const delta = -(w[6] * (rating(grade) - 3));
  const damped = difficulty + ((10 - difficulty) * delta) / 9;
  return clampDifficulty(w[7] * rawInitialDifficulty(EASY) + (1 - w[7]) * damped);
};

const forgetStability = (state: MemoryState, r: number) =>
  Math.min(
    w[11] *
      state.difficulty ** -w[12] *
      ((state.stability + 1) ** w[13] - 1) *
      Math.E ** ((1 - r) * w[14]),
    state.stability / Math.E ** (w[17] * w[18]),
  );

const recallStability = (state: MemoryState, r: number) =>
  state.stability *
  (1 +
    Math.E ** w[8] *
      (11 - state.difficulty) *
      state.stability ** -w[9] *
      (Math.E ** ((1 - r) * w[10]) - 1));

/** The state after a graded review `elapsedDays` after the last one. */
export const nextState = (state: MemoryState, elapsedDays: number, grade: Grade): MemoryState => {
  const r = retrievability(elapsedDays, state.stability);
  return {
    stability: Math.max(
      grade === "again" ? forgetStability(state, r) : recallStability(state, r),
      STABILITY_MIN,
    ),
    difficulty: nextDifficulty(state.difficulty, grade),
  };
};
