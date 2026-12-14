import * as NodeAssert from "node:assert/strict";

import { describe, it } from "vite-plus/test";

import { codexAppServerArgs, codexExecLaunchArgs } from "./codexLaunchArgs.ts";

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
