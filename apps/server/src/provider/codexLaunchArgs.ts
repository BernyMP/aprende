import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";
import { ChildProcess, ChildProcessSpawner } from "effect/process";
import { resolveSpawnCommand } from "@aprende/shared/shell";
import { tokenizeCliArgs } from "@aprende/shared/cliArgs";

const APRENDE_CODEX_LAUNCH_ARGS_ENV = "APRENDE_CODEX_LAUNCH_ARGS";

export const resolveCodexLaunchArgs = (
  launchArgs?: string,
  environment: NodeJS.ProcessEnv = process.env,
) => environment[APRENDE_CODEX_LAUNCH_ARGS_ENV]?.trim() || launchArgs?.trim() || "";

const codexLaunchArgv = (launchArgs?: string): ReadonlyArray<string> => tokenizeCliArgs(launchArgs);

const CODEX_MCP_LIST_TIMEOUT_MS = 10_000;
// Plugins/apps add MCP servers; use trailing config overrides because --disable loses to user -c flags.
const CODEX_NO_PLUGIN_ARGS = [
  "--config",
  "features.plugins=false",
  "--config",
  "features.apps=false",
] as const;
const CodexMcpServers = Schema.fromJsonString(
  Schema.Array(Schema.Struct({ name: Schema.String, enabled: Schema.Boolean })),
);
const decodeCodexMcpServers = Schema.decodeEffect(CodexMcpServers);

// mcp_servers={} merges instead of replacing; disable named entries and quote dotted names.
export const codexExternalToolsOffArgs = (names: ReadonlyArray<string>) => [
  ...CODEX_NO_PLUGIN_ARGS,
  ...(names.length === 0
    ? []
    : [
        "--config",
        `mcp_servers={${names.map((name) => `${JSON.stringify(name)}={enabled=false}`).join(",")}}`,
      ]),
];

export const listEnabledCodexMcpServers = Effect.fn("Codex.listEnabledMcpServers")(
  function* (input: {
    readonly binary: string;
    readonly cwd: string | null;
    readonly env: NodeJS.ProcessEnv;
    readonly launchArgs: ReadonlyArray<string>;
  }) {
    const commandSpawner = yield* ChildProcessSpawner.ChildProcessSpawner;
    // `codex mcp` rejects --strict-config.
    const args = input.launchArgs.filter((arg) => arg !== "--strict-config");
    const spawnCommand = yield* resolveSpawnCommand(
      input.binary,
      [...args, ...CODEX_NO_PLUGIN_ARGS, "mcp", "list", "--json"],
      { env: input.env },
    );
    const child = yield* commandSpawner.spawn(
      ChildProcess.make(spawnCommand.command, spawnCommand.args, {
        env: input.env,
        ...(input.cwd === null ? {} : { cwd: input.cwd }),
        shell: spawnCommand.shell,
        forceKillAfter: "1 second",
      }),
    );
    const [stdout, , exitCode] = yield* Effect.all(
      [
        child.stdout.pipe(Stream.decodeText(), Stream.mkString),
        child.stderr.pipe(Stream.runDrain),
        child.exitCode,
      ],
      { concurrency: "unbounded" },
    );
    if (exitCode !== 0) {
      yield* Effect.logWarning("codex mcp list failed; configured MCP servers may remain enabled", {
        reason: "exit",
        exitCode,
      });
      return [];
    }
    const servers = yield* decodeCodexMcpServers(stdout).pipe(
      Effect.tapError(() =>
        Effect.logWarning("codex mcp list failed; configured MCP servers may remain enabled", {
          reason: "decode",
        }),
      ),
    );
    return servers.filter((server) => server.enabled).map((server) => server.name);
  },
  Effect.scoped,
  Effect.timeoutOption(CODEX_MCP_LIST_TIMEOUT_MS),
  Effect.flatMap(
    Option.match({
      onNone: () =>
        Effect.logWarning("codex mcp list failed; configured MCP servers may remain enabled", {
          reason: "timeout",
        }).pipe(Effect.as<ReadonlyArray<string>>([])),
      onSome: (names) => Effect.succeed(names),
    }),
  ),
  Effect.orElseSucceed((): ReadonlyArray<string> => []),
);

export const codexAppServerArgs = (
  launchArgs?: string,
  tutor?: { readonly enabledMcpServers: ReadonlyArray<string> },
) => [
  "app-server",
  ...codexLaunchArgv(launchArgs),
  ...(tutor === undefined
    ? []
    : [
        "--config",
        "project_doc_max_bytes=0",
        ...codexExternalToolsOffArgs(tutor.enabledMcpServers.filter((name) => name !== "aprende")),
      ]),
];

export const codexExecLaunchArgs = (launchArgs?: string) => {
  const args = codexLaunchArgv(launchArgs);
  const execArgs: Array<string> = [];

  for (let index = 0; index < args.length; index++) {
    const arg = args[index];
    if (arg === undefined) continue;

    if (arg === "--strict-config" || arg.startsWith("--config=") || arg.startsWith("-c=")) {
      execArgs.push(arg);
    } else if (arg === "--config" || arg === "-c" || arg === "--enable" || arg === "--disable") {
      const value = args[index + 1];
      if (value !== undefined && !value.startsWith("-")) {
        execArgs.push(arg, value);
        index++;
      }
    } else if (arg.startsWith("--enable=") || arg.startsWith("--disable=")) {
      execArgs.push(arg);
    }
  }

  return execArgs;
};
