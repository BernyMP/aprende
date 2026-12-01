import {
  clampManagedRuntimeMode,
  DEFAULT_RUNTIME_MODE,
  isManagedSettingPath,
  type ManagedPolicySummary,
  type RuntimeMode,
} from "@aprende/contracts";

export const runtimeModeConfig: Record<RuntimeMode, { label: string }> = {
  "approval-required": { label: "Supervised" },
  "auto-accept-edits": { label: "Auto-accept edits" },
  auto: { label: "Auto" },
  "full-access": { label: "Full access" },
};

const runtimeModeOptions = Object.keys(runtimeModeConfig) as RuntimeMode[];

/** The modes a provider supports (all when it reports none) and the mode a thread really runs in. */
export function resolveCompatibleRuntimeMode(
  runtimeMode: RuntimeMode,
  supportedRuntimeModes: ReadonlyArray<RuntimeMode> | undefined,
) {
  const modes =
    supportedRuntimeModes && supportedRuntimeModes.length > 0
      ? runtimeModeOptions.filter((mode) => supportedRuntimeModes.includes(mode))
      : runtimeModeOptions;
  return { modes, mode: modes.includes(runtimeMode) ? runtimeMode : (modes[0] ?? runtimeMode) };
}

/**
 * The mode a new lesson starts in. Learners cannot see or reset the default, so one saved by an
 * earlier version is ignored; a default the policy sets, or its ceiling, still applies.
 */
export function newLessonRuntimeMode(
  configured: RuntimeMode,
  managedPolicy: ManagedPolicySummary | undefined,
): RuntimeMode {
  if (isManagedSettingPath(managedPolicy, "defaultRuntimeMode")) return configured;
  return clampManagedRuntimeMode(managedPolicy, DEFAULT_RUNTIME_MODE) ?? configured;
}
