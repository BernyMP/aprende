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

it("checks each domain agent's owned paths, brief length and rule lines", () => {
  const root = NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), "check-agent-docs-"));
  const write = (file: string, content: string) => {
    NodeFS.mkdirSync(NodePath.dirname(NodePath.join(root, file)), { recursive: true });
    NodeFS.writeFileSync(NodePath.join(root, file), content);
  };
  try {
    NodeChildProcess.spawnSync("git", ["init", "-q"], { cwd: root });
    write("package.json", "{}");
    write("oxlint-plugin-aprende/rules/real-rule.ts", "");
    write("apps/server/src/learning/a.ts", "");
    write(".agents/domains/good/owns.txt", "# comment\napps/server/src/learning/**\n");
    write(".agents/domains/good/brief.md", "one\ntwo\nthree\n");
    write(
      ".agents/domains/good/rules.md",
      "# Rules\n\nIntro.\n\n2026-01-01: A. Receipt: https://x/1\n2026-01-01: B. Receipt: https://x/2\n",
    );
    write(
      ".agents/domains/bad/owns.txt",
      "apps/server/src/learning/**\napps/gone/**\napps/server/src/{learning,x}/**\napps/server/src/l*.ts\n",
    );
    write(".agents/domains/bad/brief.md", "# Brief\n\none\ntwo\nthree\nfour\n");
    write(
      ".agents/domains/bad/rules.md",
      [
        "# Rules",
        "",
        "Intro.",
        "",
        "2026-02-01: A. Receipt: https://x/1",
        "2026-01-01: B. Receipt: https://x/2",
        "- 2026-03-01: C, no receipt.",
      ].join("\n"),
    );
    write(".agents/domains/empty/owns.txt", "# nothing\n");
    write(".agents/domains/empty/brief.md", "");
    write(".agents/domains/empty/rules.md", "# Rules\n");
    write(".agents/domains/partial/owns.txt", "apps/server/src/learning/**\n");

    expect(
      checkAgentDocs(root).map(({ file, line, message }) => `${file}:${line}: ${message}`),
    ).toEqual([
      ".agents/domains/bad/brief.md:6: brief.md has 4 lines; the domain-brief hook injects only the first 3. Merge or cut lines.",
      ".agents/domains/bad/owns.txt:2: glob apps/gone/** matches no file, so the domain-brief hook never fires for it. Fix the glob (only *, ** and ? are wildcards) or drop it.",
      ".agents/domains/bad/owns.txt:3: glob apps/server/src/{learning,x}/** matches no file, so the domain-brief hook never fires for it. Fix the glob (only *, ** and ? are wildcards) or drop it.",
      ".agents/domains/bad/owns.txt:4: glob apps/server/src/l*.ts matches no file, so the domain-brief hook never fires for it. Fix the glob (only *, ** and ? are wildcards) or drop it.",
      ".agents/domains/bad/rules.md:6: 2026-01-01 comes after 2026-02-01; rules are oldest first. Move the line.",
      ".agents/domains/bad/rules.md:7: a rule is one line: `YYYY-MM-DD: <rule>. Receipt: <https PR or issue URL>`. The header is the heading and one paragraph.",
      ".agents/domains/empty/brief.md:1: brief.md is empty, so the domain-brief hook adds nothing. Write the brief.",
      ".agents/domains/empty/owns.txt:1: owns.txt lists no paths, so the domain-brief hook never fires. Add a glob.",
      '.agents/domains/partial/brief.md:1: domain agent "partial" has no brief.md. Add it or remove the domain folder.',
      '.agents/domains/partial/rules.md:1: domain agent "partial" has no rules.md. Add it or remove the domain folder.',
    ]);
  } finally {
    NodeFS.rmSync(root, { recursive: true, force: true });
  }
});

it("finds no stale reference in this repository's agent docs", () => {
  expect(checkAgentDocs(NodePath.join(import.meta.dirname, ".."))).toEqual([]);
});
