import type { EnvironmentId } from "@aprende/contracts";

import { removeLocalStorageItem } from "~/hooks/useLocalStorage";

export const studyTodayStorageKey = (environmentId: EnvironmentId | null) =>
  `aprende:study-today:${environmentId}`;

export const clearStudyTodayCache = (environmentId: EnvironmentId) =>
  removeLocalStorageItem(studyTodayStorageKey(environmentId));
