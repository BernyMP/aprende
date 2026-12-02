import type { EnvironmentId, LearningStudyToday } from "@aprende/contracts";

import { useLiveRefresh } from "~/hooks/useLiveRefresh";
import { useEnvironmentQuery } from "~/state/query";
import { serverEnvironment } from "~/state/server";

/** What is due today in the environment, read again when its view is shown after a while. */
export function useStudyToday(environmentId: EnvironmentId | null): LearningStudyToday | null {
  const query = useEnvironmentQuery(
    environmentId === null
      ? null
      : serverEnvironment.learningStudyToday({ environmentId, input: {} }),
  );
  useLiveRefresh(environmentId === null ? null : query.refresh, {
    key: `study-today:${environmentId}`,
  });
  return query.data;
}
