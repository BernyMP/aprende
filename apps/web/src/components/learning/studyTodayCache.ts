import type { EnvironmentId } from "@aprende/contracts";

import { removeLocalStorageItem } from "~/hooks/useLocalStorage";

export const studyTodayStorageKey = (environmentId: EnvironmentId | null) =>
  `aprende:study-today:${environmentId}`;

/** Storage that cannot be reached never held the key, and must not stop an environment's removal. */
export const clearStudyTodayCache = (environmentId: EnvironmentId) => {
  try {
    removeLocalStorageItem(studyTodayStorageKey(environmentId));
  } catch {
    return;
  }
};
