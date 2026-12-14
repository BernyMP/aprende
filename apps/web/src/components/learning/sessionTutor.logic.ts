import type { ModelSelection, ProjectId, ServerProvider, ServerSettings } from "@aprende/contracts";

import { getOnboardingProviderState } from "~/onboarding/providerReadiness.logic";
import {
  getDefaultProviderInstanceModel,
  providerInstanceEntriesFor,
  resolveProjectDefaultProviderModelSelection,
} from "~/providerInstances";

/**
 * The tutor a new session starts on: the configured one, unless it plainly cannot run (not
 * installed, signed out or turned off). Then one that can run takes the session, so it does not
 * open on a tutor that never answers. Null when none can.
 */
export function sessionTutorSelection(input: {
  readonly providers: ReadonlyArray<ServerProvider>;
  readonly settings: ServerSettings;
  readonly projectId: ProjectId;
  readonly configured: ModelSelection | null | undefined;
}): ModelSelection | null {
  const { providers, settings, projectId } = input;
  const canRun = (instanceId: string) => {
    const provider = providers.find((entry) => entry.instanceId === instanceId);
    if (provider === undefined) return false;
    const state = getOnboardingProviderState(provider);
    return state !== "install" && state !== "signIn" && state !== "disabled";
  };
  const preferred =
    input.configured ?? resolveProjectDefaultProviderModelSelection(providers, settings, projectId);
  if (preferred !== null && canRun(preferred.instanceId)) return preferred;
  for (const entry of providerInstanceEntriesFor(providers, settings, projectId)) {
    if (!entry.enabled || !canRun(entry.instanceId)) continue;
    const model = getDefaultProviderInstanceModel(providers, entry.instanceId);
    if (model !== undefined) return { instanceId: entry.instanceId, model };
  }
  return null;
}
