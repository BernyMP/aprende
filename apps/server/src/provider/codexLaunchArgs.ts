import * as Clock from "effect/Clock";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";
import { ChildProcess, ChildProcessSpawner } from "effect/process";
import { resolveSpawnCommand } from "@aprende/shared/shell";
import { tokenizeCliArgs } from "@aprende/shared/cliArgs";
import * as HostProcess from "@aprende/shared/HostProcess";
import { expandHomePath } from "@aprende/provider-core/server/pathExpansion";

const APRENDE_CODEX_LAUNCH_ARGS_ENV = "APRENDE_CODEX_LAUNCH_ARGS";

export const resolveCodexLaunchArgs = (
  launchArgs?: string,
  environment: NodeJS.ProcessEnv = process.env,
) => environment[APRENDE_CODEX_LAUNCH_ARGS_ENV]?.trim() || launchArgs?.trim() || "";

const codexLaunchArgv = (launchArgs?: string): ReadonlyArray<string> => tokenizeCliArgs(launchArgs);

const CODEX_MCP_LIST_TIMEOUT_MS = 10_000;
const CODEX_MCP_LIST_CACHE_TTL_MS = 60_000;
const codexMcpListCache = new Map<
  string,
  {
    readonly expiresAt: number;
    readonly configStamp: string;
    readonly names: ReadonlyArray<string>;
  }
>();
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

// A server's key in config.toml: bare, "basic" or 'literal'.
const CONFIG_MCP_SERVER =
  /^[ \t]*(?:\[[ \t]*)?mcp_servers[ \t]*\.[ \t]*("(?:[^"\\\n]|\\.)*"|'[^'\n]*'|[A-Za-z0-9_-]+)/gm;

/** The MCP servers a Codex config.toml declares, as tables or dotted keys. */
export function codexConfiguredMcpServerNames(configToml: string): ReadonlyArray<string> {
  const names = new Set<string>();
  for (const [, key] of configToml.matchAll(CONFIG_MCP_SERVER)) {
    if (key === undefined) continue;
    if (key.startsWith("'")) names.add(key.slice(1, -1));
    else if (key.startsWith('"')) {
      try {
        names.add(JSON.parse(key) as string);
      } catch {
        names.add(key.slice(1, -1));
      }
    } else names.add(key);
  }
  return [...names];
}

/** When `codex mcp list` fails, every server config.toml names is turned off, enabled or not. */
const configuredMcpServers = Effect.fn("Codex.configuredMcpServers")(function* (
  env: NodeJS.ProcessEnv,
) {
  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const home = yield* HostProcess.HomeDirectory;
  const codexHome = env.CODEX_HOME?.trim()
    ? path.resolve(expandHomePath(env.CODEX_HOME.trim(), home))
    : path.join(home, ".codex");
  const names = yield* fileSystem.readFileString(path.join(codexHome, "config.toml")).pipe(
    Effect.map(codexConfiguredMcpServerNames),
    Effect.orElseSucceed((): ReadonlyArray<string> => []),
  );
  yield* Effect.logWarning("codex mcp list failed; turning off the MCP servers config.toml names", {
    count: names.length,
  });
  return names;
});

const statStamp = Effect.fn("Codex.statStamp")(function* (filePath: string) {
  const fileSystem = yield* FileSystem.FileSystem;
  const stat = yield* fileSystem.stat(filePath).pipe(Effect.option);
  return Option.match(stat, {
    onNone: () => "missing",
    onSome: (info) =>
      `${Option.match(info.mtime, { onNone: () => "0", onSome: (mtime) => String(mtime.getTime()) })}:${String(info.size)}`,
  });
});

const projectConfigPaths = (path: Path.Path, cwd: string | null): ReadonlyArray<string> => {
  if (cwd === null) return [];
  const paths: Array<string> = [];
  let dir = path.resolve(cwd);
  for (;;) {
    paths.push(path.join(dir, ".codex", "config.toml"));
    const parent = path.dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  return paths;
};

export const listEnabledCodexMcpServers = Effect.fn("Codex.listEnabledMcpServers")(
  function* (input: {
    readonly binary: string;
    readonly cwd: string | null;
    readonly env: NodeJS.ProcessEnv;
    readonly launchArgs: ReadonlyArray<string>;
  }) {
    const path = yield* Path.Path;
    const home = yield* HostProcess.HomeDirectory;
    const codexHome = input.env.CODEX_HOME?.trim()
      ? path.resolve(expandHomePath(input.env.CODEX_HOME.trim(), home))
      : path.join(home, ".codex");
    const stampPaths = [
      path.join(codexHome, "config.toml"),
      ...projectConfigPaths(path, input.cwd),
    ];
    const configStamp = (yield* Effect.forEach(stampPaths, statStamp, {
      concurrency: "unbounded",
    })).join("|");
    const resolvedCwd = input.cwd === null ? "" : path.resolve(input.cwd);
    const cacheKey = [input.binary, codexHome, resolvedCwd, ...input.launchArgs].join("\0");
    const now = yield* Clock.currentTimeMillis;
    const cached = codexMcpListCache.get(cacheKey);
    if (cached !== undefined && cached.expiresAt > now && cached.configStamp === configStamp) {
      return Option.some(cached.names);
    }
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
    if (exitCode !== 0) return Option.none();
    const servers = yield* decodeCodexMcpServers(stdout).pipe(Effect.option);
    return Option.map(servers, (list) => {
      const names = list.filter((server) => server.enabled).map((server) => server.name);
      codexMcpListCache.set(cacheKey, {
        expiresAt: now + CODEX_MCP_LIST_CACHE_TTL_MS,
        configStamp,
        names,
      });
      return names;
    });
  },
  Effect.scoped,
  Effect.timeoutOption(CODEX_MCP_LIST_TIMEOUT_MS),
  (listing, input) =>
    listing.pipe(
      Effect.map((listed): Option.Option<ReadonlyArray<string>> => Option.flatten(listed)),
      Effect.orElseSucceed(() => Option.none<ReadonlyArray<string>>()),
      Effect.flatMap(
        Option.match({
          onSome: (names) => Effect.succeed(names),
          onNone: () => configuredMcpServers(input.env),
        }),
      ),
    ),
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
