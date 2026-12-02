// An eval script, not server code: it runs the learner's own `claude` CLI.
// @effect-diagnostics nodeBuiltinImport:off
import * as NodeChildProcess from "node:child_process";

/** Asks the judge model one question through the learner's own claude CLI, with no tools or settings. */
export const judge = (cwd: string, model: string, prompt: string) =>
  new Promise<{ text: string; costUsd: number }>((resolve, reject) => {
    const child = NodeChildProcess.spawn(
      "claude",
      [
        "-p",
        prompt,
        "--model",
        model,
        "--system-prompt",
        "You grade transcripts of a tutor for an evaluation. Be strict and literal.",
        "--setting-sources",
        "",
        "--tools",
        "",
        "--strict-mcp-config",
        "--no-session-persistence",
        "--output-format",
        "json",
      ],
      { cwd, stdio: ["ignore", "pipe", "pipe"] },
    );
    let stdout = "";
    child.stdout.on("data", (chunk: Buffer) => (stdout += chunk.toString("utf8")));
    child.on("error", reject);
    child.on("close", () => {
      try {
        const parsed = JSON.parse(stdout) as { result?: string; total_cost_usd?: number };
        resolve({ text: parsed.result ?? "", costUsd: parsed.total_cost_usd ?? 0 });
      } catch {
        reject(new Error(`judge output: ${stdout.slice(0, 300)}`));
      }
    });
  });
