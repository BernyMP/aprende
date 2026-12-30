import * as NodeAssert from "node:assert/strict";

import * as NodeServices from "@effect/platform-node/NodeServices";
import { it as effectIt } from "@effect/vitest";
import * as HostProcess from "@aprende/shared/HostProcess";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import { describe, it } from "vite-plus/test";

import {
  codexAppServerArgs,
  codexConfiguredMcpServerNames,
  codexExecLaunchArgs,
  listEnabledCodexMcpServers,
} from "./codexLaunchArgs.ts";

describe("codexAppServerArgs", () => {
  it("preserves escaped TOML quotes in config values", () => {
    NodeAssert.deepStrictEqual(
      codexAppServerArgs(String.raw`--config model=\"gpt-6.1-sol\" --strict-config`),
      ["app-server", "--config", 'model="gpt-6.1-sol"', "--strict-config"],
    );
  });
  it("isolates tutor sessions from external tools while keeping aprende available", () => {
    NodeAssert.deepStrictEqual(
      codexAppServerArgs("--config features.apps=true", {
        enabledMcpServers: ["vendor.docs", "aprende"],
      }),
      [
        "app-server",
        "--config",
        "features.apps=true",
        "--config",
        "project_doc_max_bytes=0",
        "--config",
        "features.plugins=false",
        "--config",
        "features.apps=false",
        "--config",
        'mcp_servers={"vendor.docs"={enabled=false}}',
      ],
    );
  });
});

describe("codexExecLaunchArgs", () => {
  it("keeps shared codex flags and omits app-server-only flags", () => {
    NodeAssert.deepStrictEqual(
      codexExecLaunchArgs('--strict-config --enable foo --listen off --config model="gpt 5"'),
      ["--strict-config", "--enable", "foo", "--config", "model=gpt 5"],
    );
  });

  it("does not pair value-taking flags with adjacent flags", () => {
    NodeAssert.deepStrictEqual(codexExecLaunchArgs("--config --strict-config --enable --disable"), [
      "--strict-config",
    ]);
  });
});

describe("listEnabledCodexMcpServers", () => {
  it("reads the servers config.toml declares, as tables or dotted keys", () => {
    NodeAssert.deepStrictEqual(
      codexConfiguredMcpServerNames(
        [
          "[mcp_servers.docs]",
          'command = "docs"',
          "[mcp_servers.docs.env]",
          '[mcp_servers."vendor.search"]',
          "[ mcp_servers.'raw name' ]",
          'mcp_servers.inline.command = "x"',
          "[profiles.mcp_servers]",
          "# [mcp_servers.commented]",
        ].join("\n"),
      ),
      ["docs", "vendor.search", "raw name", "inline"],
    );
  });

  // A Codex without `mcp list --json` must not leave the learner's servers on in a lesson.
  effectIt.live("turns off every server config.toml names when the listing fails", () =>
    Effect.gen(function* () {
      const fileSystem = yield* FileSystem.FileSystem;
      const codexHome = yield* fileSystem.makeTempDirectoryScoped();
      yield* fileSystem.writeFileString(
        `${codexHome}/config.toml`,
        '[mcp_servers.docs]\ncommand = "docs"\n',
      );
      const names = yield* listEnabledCodexMcpServers({
        binary: "sh",
        cwd: null,
        env: { PATH: (yield* HostProcess.Environment).PATH, CODEX_HOME: codexHome },
        launchArgs: ["-c", "exit 3"],
      });
      NodeAssert.deepStrictEqual(names, ["docs"]);
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  );

  effectIt.live("caches successful listings per config.toml and invalidates when it changes", () =>
    Effect.gen(function* () {
      const fileSystem = yield* FileSystem.FileSystem;
      const codexHome = yield* fileSystem.makeTempDirectoryScoped();
      const countFile = `${codexHome}/calls.txt`;
      const scriptFile = `${codexHome}/fake-codex.sh`;
      yield* fileSystem.writeFileString(
        `${codexHome}/config.toml`,
        '[mcp_servers.docs]\ncommand = "docs"\n',
      );
      yield* fileSystem.writeFileString(
        scriptFile,
        `#!/bin/sh\necho x >> "${countFile}"\nprintf '[{"name":"docs","enabled":true}]\n'\n`,
      );
      yield* fileSystem.chmod(scriptFile, 0o755);
      const env = { PATH: (yield* HostProcess.Environment).PATH, CODEX_HOME: codexHome };
      const first = yield* listEnabledCodexMcpServers({
        binary: scriptFile,
        cwd: null,
        env,
        launchArgs: [],
      });
      const second = yield* listEnabledCodexMcpServers({
        binary: scriptFile,
        cwd: null,
        env,
        launchArgs: [],
      });
      NodeAssert.deepStrictEqual(first, ["docs"]);
      NodeAssert.deepStrictEqual(second, ["docs"]);
      const callsBefore = (yield* fileSystem.readFileString(countFile)).trim().split("\n").length;
      NodeAssert.equal(callsBefore, 1);

      // Changing config.toml changes its size/mtime and invalidates the cached list.
      yield* fileSystem.writeFileString(
        `${codexHome}/config.toml`,
        '[mcp_servers.docs]\ncommand = "docs"\n[mcp_servers.extra]\ncommand = "extra"\n',
      );
      const third = yield* listEnabledCodexMcpServers({
        binary: scriptFile,
        cwd: null,
        env,
        launchArgs: [],
      });
      NodeAssert.deepStrictEqual(third, ["docs"]);
      const callsAfter = (yield* fileSystem.readFileString(countFile)).trim().split("\n").length;
      NodeAssert.equal(callsAfter, 2);
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  );

  effectIt.live(
    "isolates cache entries by cwd and invalidates on project .codex/config.toml changes",
    () =>
      Effect.gen(function* () {
        const fileSystem = yield* FileSystem.FileSystem;
        const root = yield* fileSystem.makeTempDirectoryScoped();
        const codexHome = `${root}/home`;
        const projectA = `${root}/proj-a`;
        const projectB = `${root}/proj-b`;
        yield* fileSystem.makeDirectory(codexHome, { recursive: true });
        yield* fileSystem.makeDirectory(`${projectA}/.codex`, { recursive: true });
        yield* fileSystem.makeDirectory(`${projectB}/.codex`, { recursive: true });
        yield* fileSystem.writeFileString(`${codexHome}/config.toml`, "");
        yield* fileSystem.writeFileString(
          `${projectA}/.codex/config.toml`,
          "[mcp_servers.alpha]\n",
        );
        yield* fileSystem.writeFileString(`${projectB}/.codex/config.toml`, "[mcp_servers.beta]\n");

        const countFile = `${root}/calls.txt`;
        const scriptFile = `${root}/fake-codex-cwd.sh`;
        yield* fileSystem.writeFileString(
          scriptFile,
          `#!/bin/sh\necho x >> "${countFile}"\nname=$(basename "$PWD")\nprintf '[{"name":"%s","enabled":true}]\n' "$name"\n`,
        );
        yield* fileSystem.chmod(scriptFile, 0o755);
        const env = { PATH: (yield* HostProcess.Environment).PATH, CODEX_HOME: codexHome };

        const firstA = yield* listEnabledCodexMcpServers({
          binary: scriptFile,
          cwd: projectA,
          env,
          launchArgs: [],
        });
        const firstB = yield* listEnabledCodexMcpServers({
          binary: scriptFile,
          cwd: projectB,
          env,
          launchArgs: [],
        });
        NodeAssert.deepStrictEqual(firstA, ["proj-a"]);
        NodeAssert.deepStrictEqual(firstB, ["proj-b"]);

        // Modifying projectA's .codex/config.toml invalidates projectA's cached entry.
        yield* fileSystem.writeFileString(
          `${projectA}/.codex/config.toml`,
          "[mcp_servers.alpha]\n[mcp_servers.gamma]\n",
        );
        const secondA = yield* listEnabledCodexMcpServers({
          binary: scriptFile,
          cwd: projectA,
          env,
          launchArgs: [],
        });
        NodeAssert.deepStrictEqual(secondA, ["proj-a"]);
        const calls = (yield* fileSystem.readFileString(countFile)).trim().split("\n").length;
        NodeAssert.equal(calls, 3);
      }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  );
});
