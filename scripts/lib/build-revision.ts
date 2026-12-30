// @effect-diagnostics-next-line nodeBuiltinImport:off -- Vite config runs before an Effect runtime is available.
import * as NodeChildProcess from "node:child_process";

/** Match the source at the start of a build. Source archives without Git stay unlabelled. */
export function buildRevision(cwd: string): string | undefined {
  const result = NodeChildProcess.spawnSync(
    "git",
    ["describe", "--always", "--abbrev=40", "--exclude", "*", "--dirty"],
    { cwd, encoding: "utf8" },
  );
  const revision = result.stdout?.trim();
  return result.status === 0 && /^[a-f0-9]{40}(-dirty)?$/.test(revision) ? revision : undefined;
}
