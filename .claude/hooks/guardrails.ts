// @effect-diagnostics nodeBuiltinImport:off - a Claude Code hook; runs with Node built-ins only.
// PreToolUse hook: denies the common forms of what AGENTS.md forbids outright (pkill/killall by
// name, pgrep fed to kill, edits under .repos), with the reason and the fix. The prose rule stays.
// Anything it cannot parse is allowed, so a broken hook never blocks work.
import * as NodeFS from "node:fs";
import * as NodePath from "node:path";

const KILL_BY_PATTERN =
  "Killing by pattern can hit your own agent process or another worktree's dev server. " +
  "Kill only a PID you captured at spawn, or your port's owner from `ss -H -ltnp` after " +
  "checking its /proc/<pid>/cwd is your worktree. `pkill -P <pid>` for a PID you own is fine.";

const VENDORED =
  ".repos/ is vendored, read-only reference code. Change it only with `vpr sync:repos` " +
  "when bumping the matching dependency.";

// `pkill -TERM -P 1234` signals the children of a PID you hold; any name or -f pattern does not.
const pkillByParentOnly = (args: ReadonlyArray<string>): boolean => {
  let parent = false;
  for (let index = 0; index < args.length; index++) {
    const arg = args[index]!;
    if (arg === "-P" && /^(?:\d+(?:,\d+)*|"?\$\{?\w+\}?"?)$/.test(args[index + 1] ?? "")) {
      parent = true;
      index++;
    } else if (arg === "--signal") index++;
    else if (!/^-(?:[A-Z]+\d*|\d+)$/.test(arg)) return false;
  }
  return parent;
};

// Text the shell never runs as a command: heredoc bodies and quoted strings. A double-quoted
// string keeps only its command substitutions, which do run, or stays when it is one variable.
const runnable = (command: string): string =>
  command
    .replace(/<<-?\s*(['"]?)(\w+)\1[^\n]*\n[\s\S]*?\n\s*\2(?=\n|$)/g, "")
    .replace(/'[^']*'/g, "''")
    .replace(/"(?:[^"\\]|\\.)*"/g, (text) =>
      /^"\$\{?\w+\}?"$/.test(text) ? text : (text.match(/\$\([^)]*\)|`[^`]*`/g) ?? []).join(" "),
    );

export const bashProblem = (fullCommand: string): string | undefined => {
  const command = runnable(fullCommand);
  for (const segment of command.split(/&&|\|\||[;|\n]/)) {
    const words = segment.trim().split(/\s+/);
    while (/^(?:sudo|env|nohup|\w+=.*)$/.test(words[0] ?? "")) words.shift();
    const [program, ...args] = words;
    const name = NodePath.basename(program ?? "");
    if (name === "killall") return KILL_BY_PATTERN;
    if (name === "pkill" && !pkillByParentOnly(args)) return KILL_BY_PATTERN;
  }
  if (/\b(?:pgrep|pidof)\b[^;&]*\|\s*xargs\s+(?:-\S+\s+)*(?:sudo\s+)?kill\b/.test(command)) {
    return KILL_BY_PATTERN;
  }
  if (/\bkill\b[^;&|]*(?:\$\(|`)\s*(?:pgrep|pidof)\b/.test(command)) return KILL_BY_PATTERN;
  return undefined;
};

export const editProblem = (filePath: string, projectDir: string): string | undefined => {
  // Any .repos segment, so a sibling worktree's copy is covered too.
  const absolute = NodePath.resolve(projectDir, filePath);
  return absolute.split(NodePath.sep).includes(".repos") ? VENDORED : undefined;
};

const problemFor = (input: unknown): string | undefined => {
  if (typeof input !== "object" || input === null) return undefined;
  const { tool_name: tool, tool_input: toolInput, cwd } = input as Record<string, unknown>;
  if (typeof toolInput !== "object" || toolInput === null) return undefined;
  const { command, file_path: filePath } = toolInput as Record<string, unknown>;
  if (tool === "Bash" && typeof command === "string") return bashProblem(command);
  const projectDir = process.env.CLAUDE_PROJECT_DIR ?? (typeof cwd === "string" ? cwd : undefined);
  if (typeof filePath === "string" && projectDir !== undefined) {
    return editProblem(filePath, projectDir);
  }
  return undefined;
};

if (import.meta.main) {
  try {
    const reason = problemFor(JSON.parse(NodeFS.readFileSync(0, "utf8")));
    if (reason !== undefined) {
      process.stdout.write(
        JSON.stringify({
          hookSpecificOutput: {
            hookEventName: "PreToolUse",
            permissionDecision: "deny",
            permissionDecisionReason: reason,
          },
        }),
      );
    }
  } catch {
    // Unparseable input: allow, as the header says.
  }
}
