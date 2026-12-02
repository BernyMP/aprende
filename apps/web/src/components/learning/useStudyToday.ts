import { type EnvironmentId, LearningStudyToday } from "@aprende/contracts";
import * as Schema from "effect/Schema";
import { useEffect } from "react";

import { readLocalStorageValue, writeLocalStorageValue } from "~/hooks/useLocalStorage";
import { useLiveRefresh } from "~/hooks/useLiveRefresh";
import { useEnvironmentQuery } from "~/state/query";
import { serverEnvironment } from "~/state/server";

const LastKnown = Schema.NullOr(LearningStudyToday);

/**
 * What is due today in the environment. Until the read returns, the last answer this browser saw
 * stands in, so Home does not shift when it arrives; it is read again when shown after a while.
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
  const storageKey = `aprende:study-today:${environmentId}`;
  const answer = query.data;
  // oxlint-disable-next-line aprende/no-unreasoned-state-sync -- saves the latest answer to browser storage for the next first paint
  useEffect(() => {
    if (answer !== null) writeLocalStorageValue(storageKey, answer, null, LastKnown);
  }, [storageKey, answer]);
  if (environmentId === null || query.error !== null) return null;
  return answer ?? readLocalStorageValue(storageKey, null, LastKnown);
}
