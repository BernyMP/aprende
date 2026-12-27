// Pure helpers for running the tutor on `codex exec`, kept apart from run.ts so tests can import them.
import type { TurnEvent } from "./grade.ts";

/** A tool result's text: its JSON object, or `{ text }` when it is not one. */
export const parseToolResultText = (raw: string): Record<string, unknown> => {
  const text = raw.trim();
  try {
    const parsed: unknown = JSON.parse(text);
    if (typeof parsed === "object" && parsed !== null && !Array.isArray(parsed))
      return parsed as Record<string, unknown>;
  } catch {}
  return { text };
};

export interface CodexExecOutput {
  readonly threadId?: string;
  readonly events: ReadonlyArray<TurnEvent>;
  readonly error?: string;
}

interface CodexItem {
  readonly type?: string;
  readonly text?: unknown;
  readonly server?: unknown;
  readonly tool?: unknown;
  readonly arguments?: unknown;
  readonly status?: unknown;
  readonly result?: {
    readonly content?: ReadonlyArray<{ readonly text?: unknown }>;
    readonly isError?: unknown;
  } | null;
  readonly error?: { readonly message?: unknown } | null;
}

interface CodexEvent {
  readonly type?: string;
  readonly thread_id?: unknown;
  readonly item?: CodexItem;
  readonly message?: unknown;
  readonly error?: { readonly message?: unknown };
}

const callEvent = (item: CodexItem): TurnEvent => {
  const content = Array.isArray(item.result?.content) ? item.result.content : [];
  const raw = content.map((part) => (typeof part.text === "string" ? part.text : "")).join("");
  const errorMessage = typeof item.error?.message === "string" ? item.error.message : undefined;
  const result =
    raw.trim().length === 0 && errorMessage !== undefined
      ? { message: errorMessage }
      : parseToolResultText(raw);
  return {
    kind: "call",
    name: String(item.tool),
    input: (typeof item.arguments === "object" && item.arguments !== null
      ? item.arguments
      : {}) as Record<string, unknown>,
    result,
    isError: item.status === "failed" || item.error != null || item.result?.isError === true,
  };
};

/** One tutor turn from `codex exec --json`, its events in the order Codex emitted them. */
export const parseCodexExecJsonl = (stdout: string): CodexExecOutput => {
  const events: Array<TurnEvent> = [];
  let threadId: string | undefined;
  let failure: string | undefined;
  let streamError: string | undefined;
  let completed = false;
  for (const line of stdout.split("\n")) {
    if (!line.trimStart().startsWith("{")) continue;
    let event: CodexEvent;
    try {
      event = JSON.parse(line) as CodexEvent;
    } catch {
      continue;
    }
    switch (event.type) {
      case "thread.started":
        if (typeof event.thread_id === "string") threadId = event.thread_id;
        break;
      case "item.completed": {
        const item = event.item;
        if (item?.type === "agent_message" && typeof item.text === "string" && item.text.trim())
          events.push({ kind: "text", text: item.text });
        // Codex's own apps feature can add other MCP servers; only the stub's calls are the tutor's.
        if (
          item?.type === "mcp_tool_call" &&
          item.server === "aprende" &&
          typeof item.tool === "string"
        )
          events.push(callEvent(item));
        break;
      }
      case "turn.completed":
        completed = true;
        break;
      case "turn.failed":
        failure = String(event.error?.message ?? "turn failed");
        break;
      case "error":
        streamError = String(event.message ?? "error");
        break;
    }
  }
  // A stream error Codex retried past still ends in turn.completed, so only an unfinished turn fails.
  const error = failure ?? (completed ? undefined : (streamError ?? "turn did not complete"));
  return {
    ...(threadId === undefined ? {} : { threadId }),
    events,
    ...(error === undefined ? {} : { error }),
  };
};

export interface CodexExecInput {
  readonly cwd: string;
  readonly model: string;
  readonly instructions: string;
  readonly stub: {
    readonly command: string;
    readonly args: ReadonlyArray<string>;
    readonly configFile: string;
    readonly logFile: string;
  };
  readonly message: string;
  /** Set on every turn after the first, which resumes this Codex thread. */
  readonly threadId?: string;
}

/** Supported by both the pinned desktop CLI and older system installations. */
export const CODEX_EFFORT_ARGS = ["-c", 'model_reasoning_effort="high"'] as const;

/** `codex exec` arguments for one tutor turn; every turn repeats the same config overrides. */
export const buildCodexExecArgs = (input: CodexExecInput): ReadonlyArray<string> => {
  // -c values are TOML; a JSON string or array of strings is also valid TOML.
  const config = (key: string, value: unknown) => ["-c", `${key}=${JSON.stringify(value)}`];
  const configArgs = [
    ...config("developer_instructions", input.instructions),
    ...CODEX_EFFORT_ARGS,
    ...config("approval_policy", "never"),
    ...config("sandbox_mode", "read-only"),
    ...config("tools.update_plan.enabled", false),
    ...config("web_search", "disabled"),
    ...config("mcp_servers.aprende.command", input.stub.command),
    ...config("mcp_servers.aprende.args", input.stub.args),
    ...config("mcp_servers.aprende.env.STUB_CONFIG", input.stub.configFile),
    ...config("mcp_servers.aprende.env.STUB_LOG", input.stub.logFile),
  ];
  const shared = ["--json", "--ignore-user-config", "--ignore-rules", "--skip-git-repo-check"];
  const modelArgs = ["-m", input.model];
  return input.threadId === undefined
    ? [
        "exec",
        ...shared,
        "--sandbox",
        "read-only",
        "-C",
        input.cwd,
        ...modelArgs,
        ...configArgs,
        input.message,
      ]
    : ["exec", "resume", ...shared, ...modelArgs, ...configArgs, input.threadId, input.message];
};
