import type { RuntimeMode } from "@aprende/contracts";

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
