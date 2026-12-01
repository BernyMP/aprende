import type { ManagedPolicySummary, RuntimeMode } from "@aprende/contracts";
import { describe, expect, it } from "vite-plus/test";

import { newLessonRuntimeMode } from "./runtimeModeConfig";

const policy = (summary: Partial<ManagedPolicySummary>): ManagedPolicySummary => ({
  organization: "Example Corp",
  lockedSettings: [],
  ...summary,
});

describe("newLessonRuntimeMode", () => {
  it.each<[string, RuntimeMode, ManagedPolicySummary | undefined, RuntimeMode]>([
    [
      "ignores a default saved by an earlier version",
      "approval-required",
      undefined,
      "full-access",
    ],
    [
      "keeps a default the policy sets without locking it",
      "approval-required",
      policy({ limits: { maxRuntimeMode: "auto-accept-edits" } }),
      "approval-required",
    ],
    [
      "keeps a default the policy locks",
      "approval-required",
      policy({ lockedSettings: ["defaultRuntimeMode"] }),
      "approval-required",
    ],
  ])("%s", (_name, configured, managedPolicy, expected) => {
    expect(newLessonRuntimeMode(configured, managedPolicy)).toBe(expected);
  });
});
