import { type EnvironmentId, LearningStudyToday } from "@aprende/contracts";
import * as Schema from "effect/Schema";
import { useEffect } from "react";

import { readLocalStorageValue, writeLocalStorageValue } from "~/hooks/useLocalStorage";
import { useLiveRefresh } from "~/hooks/useLiveRefresh";
import { useEnvironmentQuery } from "~/state/query";
import { serverEnvironment } from "~/state/server";

import { studyTodayCounts } from "./knowledge.logic";
import { studyTodayStorageKey } from "./studyTodayCache";

const LastKnown = Schema.NullOr(LearningStudyToday);

/**
 * What is due today in the environment. Until the read returns, the last counts this browser saw
 * stand in, so Home does not shift when it arrives; it is read again when shown after a while.
 * The stand-in carries no ideas: a review starts only from a fresh answer.
 */
export function useStudyToday(environmentId: EnvironmentId | null): LearningStudyToday | null {
  const query = useEnvironmentQuery(
    environmentId === null
      ? null
      : serverEnvironment.learningStudyToday({ environmentId, input: {} }),
  );
  // A view mounted after its query was dropped is already reading; refreshing would read twice.
  useLiveRefresh(
    environmentId === null
      ? null
      : () => {
          if (!query.isPending) query.refresh();
        },
    { key: `study-today:${environmentId}` },
  );
  const storageKey = studyTodayStorageKey(environmentId);
  const answer = query.data;
  // oxlint-disable-next-line aprende/no-unreasoned-state-sync -- saves the latest answer to browser storage for the next first paint
  useEffect(() => {
    if (answer !== null)
      writeLocalStorageValue(storageKey, studyTodayCounts(answer), null, LastKnown);
  }, [storageKey, answer]);
  if (environmentId === null) return null;
  // The stand-in holds through a failed read too: it can start nothing, and dropping it would
  // shift Home once when a connection attempt fails and again when it settles.
  return answer ?? readLocalStorageValue(storageKey, null, LastKnown);
}
