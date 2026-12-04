// @effect-diagnostics nodeBuiltinImport:off - builds a disposable on-disk repo for the checker.
import * as NodeChildProcess from "node:child_process";
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import { expect, it } from "vite-plus/test";

import { checkAgentDocs } from "./check-agent-docs.ts";

it("reports each kind of stale reference and passes the ones that resolve", () => {
  const root = NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), "check-agent-docs-"));
  const write = (file: string, content: string) => {
    NodeFS.mkdirSync(NodePath.dirname(NodePath.join(root, file)), { recursive: true });
    NodeFS.writeFileSync(NodePath.join(root, file), content);
  };
  try {
    NodeChildProcess.spawnSync("git", ["init", "-q"], { cwd: root });
    write(".gitignore", "apps/web/dist\n");
    write("package.json", JSON.stringify({ scripts: { typecheck: "x", "check:changed": "x" } }));
    write("oxlint-plugin-aprende/rules/real-rule.ts", "");
    write("apps/server/src/real.ts", "");
    write("docs/internals/testing.md", "# Testing\n\n## What to test\n");
    write(
      "AGENTS.md",
      [
        "[ok](docs/internals/testing.md#what-to-test) `apps/server/src/real.ts` `apps/server/**`",
        "`aprende/real-rule` `vp run -r typecheck` `vp run check:changed` `apps/web/dist` `apps/<name>/`",
        "```",
        "`apps/inside-a-fence` [fenced](nowhere.md)",
        "```",
        "[gone](docs/internals/gone.md)",
        "[anchor](docs/internals/testing.md#waiting-for-work)",
        "`apps/server/src/gone.ts` `aprende/gone-rule` `vp run gone-script`",
      ].join("\n"),
    );

    expect(checkAgentDocs(root).map(({ line, message }) => `${line}: ${message}`)).toEqual([
      "6: link to docs/internals/gone.md points at docs/internals/gone.md, which does not exist. Fix or drop it.",
      "7: link to docs/internals/testing.md#waiting-for-work: docs/internals/testing.md has no heading #waiting-for-work. Fix or drop it.",
      "8: lint rule aprende/gone-rule does not exist in oxlint-plugin-aprende/rules. Name a real rule or drop it.",
      '8: `vp run gone-script` runs script "gone-script", which no workspace package.json declares. Fix the name or drop it.',
      "8: `apps/server/src/gone.ts` names apps/server/src/gone.ts, which does not exist. Fix the path or drop it.",
    ]);
  } finally {
    NodeFS.rmSync(root, { recursive: true, force: true });
  }
});

it("finds no stale reference in this repository's agent docs", () => {
  expect(checkAgentDocs(NodePath.join(import.meta.dirname, ".."))).toEqual([]);
});
