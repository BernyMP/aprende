// @effect-diagnostics nodeBuiltinImport:off globalConsole:off - a dependency-free CI check; runs with Node built-ins only.
// Fails when agent-facing docs point at things that no longer exist: a relative link or
// anchor, a backticked repo path, an `aprende/<rule>` lint rule, or a `vp run <script>`.
//
//   node scripts/check-agent-docs.ts          check the repo this script lives in
//   node scripts/check-agent-docs.ts <root>   check another checkout
import * as NodeChildProcess from "node:child_process";
import * as NodeFS from "node:fs";
import * as NodePath from "node:path";

// Agent instructions and the internal docs they send agents to. docs/user is product copy.
const DOC_ROOTS = [
  "AGENTS.md",
  "CONTRIBUTING.md",
  ".agents",
  ".claude/agents",
  "docs/README.md",
  "docs/internals",
  "docs/operations",
  "docs/orchestration-v2",
  "evals/README.md",
];

// Backticked text starting with one of these is read as a path from the repo root.
const REPO_DIRS = [
  ".agents/",
  ".claude/",
  ".github/",
  "apps/",
  "docs/",
  "evals/",
  "native/",
  "oxlint-plugin-aprende/",
  "packages/",
  "scripts/",
];

export interface Problem {
  readonly file: string;
  readonly line: number;
  readonly message: string;
}

const listMarkdown = (root: string, entry: string): Array<string> => {
  const absolute = NodePath.join(root, entry);
  if (!NodeFS.existsSync(absolute)) return [];
  if (NodeFS.statSync(absolute).isFile()) return entry.endsWith(".md") ? [entry] : [];
  return NodeFS.readdirSync(absolute, { recursive: true, encoding: "utf8" })
    .filter((name) => name.endsWith(".md"))
    .map((name) => NodePath.posix.join(entry, name.split(NodePath.sep).join("/")))
    .sort();
};

// GitHub's heading anchors: lowercase, punctuation dropped, spaces to hyphens.
export const slugify = (heading: string): string =>
  heading
    .trim()
    .toLowerCase()
    .replace(/[`*_]/g, "")
    .replace(/[^\p{L}\p{N}\s-]/gu, "")
    .replace(/\s/g, "-");

const anchorsOf = (text: string): Set<string> => {
  const anchors = new Set<string>();
  const seen = new Map<string, number>();
  let fenced = false;
  for (const line of text.split("\n")) {
    if (/^\s*(```|~~~)/.test(line)) fenced = !fenced;
    const match = !fenced && /^#{1,6}\s+(.+?)\s*#*\s*$/.exec(line);
    if (!match) continue;
    const slug = slugify(match[1]!);
    const count = seen.get(slug) ?? 0;
    seen.set(slug, count + 1);
    anchors.add(count === 0 ? slug : `${slug}-${count}`);
  }
  return anchors;
};

const workspaceScripts = (root: string): Set<string> => {
  const scripts = new Set<string>();
  const manifests = ["package.json"];
  for (const dir of ["apps", "packages", "scripts", "evals", "oxlint-plugin-aprende"]) {
    const absolute = NodePath.join(root, dir);
    if (!NodeFS.existsSync(absolute)) continue;
    if (NodeFS.existsSync(NodePath.join(absolute, "package.json"))) {
      manifests.push(NodePath.join(dir, "package.json"));
    }
    for (const child of NodeFS.readdirSync(absolute)) {
      const manifest = NodePath.join(dir, child, "package.json");
      if (NodeFS.existsSync(NodePath.join(root, manifest))) manifests.push(manifest);
    }
  }
  for (const manifest of manifests) {
    const parsed: unknown = JSON.parse(NodeFS.readFileSync(NodePath.join(root, manifest), "utf8"));
    const declared =
      typeof parsed === "object" && parsed !== null && "scripts" in parsed ? parsed.scripts : {};
    for (const name of Object.keys(declared ?? {})) scripts.add(name);
  }
  return scripts;
};

// `vp run -r --filter web typecheck` runs "typecheck"; flags and their values are skipped.
export const scriptOf = (command: string): string | undefined => {
  const words = /^(?:vp run|vpr)\s+(.*)$/.exec(command)?.[1]?.split(/\s+/) ?? [];
  for (let index = 0; index < words.length; index++) {
    const word = words[index]!;
    if (/^--(?:filter|concurrency-limit)$/.test(word)) index++;
    else if (!word.startsWith("-")) return word.startsWith("<") ? undefined : word;
  }
  return undefined;
};

// Build output and other gitignored paths are real even when this checkout has none.
const gitIgnored = (root: string, paths: ReadonlyArray<string>): Set<string> => {
  if (paths.length === 0) return new Set();
  const result = NodeChildProcess.spawnSync("git", ["check-ignore", "--no-index", "--stdin"], {
    cwd: root,
    // A directory-only pattern such as `release/` matches only with the trailing slash.
    input: paths.flatMap((path) => [path, `${path}/`]).join("\n"),
    encoding: "utf8",
  });
  return new Set(
    result.stdout
      .split("\n")
      .filter(Boolean)
      .map((path) => path.replace(/\/$/, "")),
  );
};

// Keeps the part of a path before its first wildcard or placeholder, so `apps/web/**` checks `apps/web`.
const concretePrefix = (path: string): string => {
  const cut = path.search(/[*?{<[]/);
  const prefix = cut === -1 ? path : path.slice(0, cut);
  return cut === -1 ? prefix : prefix.slice(0, prefix.lastIndexOf("/") + 1);
};

export const checkAgentDocs = (root: string): Array<Problem> => {
  const problems: Array<Problem> = [];
  const missingPaths: Array<{ readonly path: string; readonly problem: Problem }> = [];
  const lintRules = new Set(
    NodeFS.readdirSync(NodePath.join(root, "oxlint-plugin-aprende", "rules"))
      .filter((name) => name.endsWith(".ts") && !name.endsWith(".test.ts"))
      .map((name) => name.slice(0, -".ts".length)),
  );
  const scripts = workspaceScripts(root);
  const anchorCache = new Map<string, Set<string>>();
  const anchorsFor = (file: string) => {
    let anchors = anchorCache.get(file);
    if (!anchors) {
      anchors = anchorsOf(NodeFS.readFileSync(NodePath.join(root, file), "utf8"));
      anchorCache.set(file, anchors);
    }
    return anchors;
  };
  const exists = (path: string) => NodeFS.existsSync(NodePath.join(root, path));

  for (const file of DOC_ROOTS.flatMap((entry) => listMarkdown(root, entry))) {
    const lines = NodeFS.readFileSync(NodePath.join(root, file), "utf8").split("\n");
    let fenced = false;
    lines.forEach((text, index) => {
      const report = (message: string) => problems.push({ file, line: index + 1, message });
      if (/^\s*(```|~~~)/.test(text)) fenced = !fenced;
      if (fenced) return;

      for (const [, target] of text.matchAll(/\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g)) {
        if (/^[a-z][a-z0-9+.-]*:/i.test(target!)) continue;
        const [pathPart, anchor] = target!.split("#", 2) as [string, string | undefined];
        const linked =
          pathPart === ""
            ? file
            : NodePath.posix.normalize(NodePath.posix.join(NodePath.posix.dirname(file), pathPart));
        if (!exists(linked)) {
          report(`link to ${target} points at ${linked}, which does not exist. Fix or drop it.`);
        } else if (anchor && linked.endsWith(".md") && !anchorsFor(linked).has(anchor)) {
          report(`link to ${target}: ${linked} has no heading #${anchor}. Fix or drop it.`);
        }
      }

      for (const [, code] of text.matchAll(/`([^`]+)`/g)) {
        const token = code!.trim();
        const rule = /^aprende\/([a-z0-9-]+)$/.exec(token);
        if (rule && !lintRules.has(rule[1]!)) {
          report(
            `lint rule ${token} does not exist in oxlint-plugin-aprende/rules. Name a real rule or drop it.`,
          );
        }
        const script = scriptOf(token);
        if (script !== undefined && !scripts.has(script)) {
          report(
            `\`${token}\` runs script "${script}", which no workspace package.json declares. Fix the name or drop it.`,
          );
        }
        if (/\s/.test(token) || !REPO_DIRS.some((dir) => token.startsWith(dir))) continue;
        const path = concretePrefix(token.replace(/[:#].*$/, "")).replace(/\/$/, "");
        if (path !== "" && !exists(path)) {
          missingPaths.push({
            path,
            problem: {
              file,
              line: index + 1,
              message: `\`${token}\` names ${path}, which does not exist. Fix the path or drop it.`,
            },
          });
        }
      }
    });
  }
  const ignored = gitIgnored(
    root,
    missingPaths.map(({ path }) => path),
  );
  for (const { path, problem } of missingPaths) {
    if (!ignored.has(path)) problems.push(problem);
  }
  return problems.sort((a, b) => a.file.localeCompare(b.file) || a.line - b.line);
};

if (import.meta.main) {
  const root = NodePath.resolve(process.argv[2] ?? NodePath.join(import.meta.dirname, ".."));
  const problems = checkAgentDocs(root);
  for (const { file, line, message } of problems) console.error(`${file}:${line}: ${message}`);
  if (problems.length > 0) {
    console.error(`\ncheck-agent-docs: ${problems.length} stale reference(s) in agent docs.`);
    process.exit(1);
  }
  console.log("check-agent-docs: every link, path, lint rule and script in agent docs resolves.");
}
