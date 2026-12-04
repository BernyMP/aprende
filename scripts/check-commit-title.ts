// @effect-diagnostics nodeBuiltinImport:off globalConsole:off - runs from a git hook and CI with Node built-ins only.
// Commit and pull request titles follow Conventional Commits: `fix(web): new threads no longer spike CPU`.
//
//   node scripts/check-commit-title.ts --file .git/COMMIT_EDITMSG   the commit-msg hook
//   node scripts/check-commit-title.ts --title "<title>"           CI, for the pull request title
import * as NodeFS from "node:fs";

export const TITLE_TYPES = [
  "build",
  "chore",
  "ci",
  "docs",
  "eval",
  "feat",
  "fix",
  "perf",
  "refactor",
  "revert",
  "style",
  "test",
];

const CONVENTIONAL = new RegExp(
  `^(?:${TITLE_TYPES.join("|")})(?:\\([a-z0-9-]+(?:,[a-z0-9-]+)*\\))?!?: \\S`,
);
// Git writes these itself, and fixup commits are squashed away before they land.
const GIT_GENERATED = /^(?:Merge |Revert "|fixup! |squash! |amend! )/;

// Returns why the title is wrong, or undefined when it is fine.
export const titleProblem = (title: string): string | undefined => {
  if (CONVENTIONAL.test(title) || GIT_GENERATED.test(title)) return undefined;
  return (
    `"${title}" is not a conventional title. Write \`<type>(<scope>): <plain summary>\`, ` +
    `for example \`fix(web): new threads no longer spike CPU\`, with <type> one of ` +
    `${TITLE_TYPES.join(", ")}.`
  );
};

// The subject is the first line git keeps: comment lines are stripped from the message.
export const subjectOf = (message: string): string =>
  message
    .split("\n")
    .find((line) => line.trim() !== "" && !line.startsWith("#"))
    ?.trim() ?? "";

if (import.meta.main) {
  const [flag, value] = process.argv.slice(2);
  if ((flag !== "--file" && flag !== "--title") || value === undefined) {
    console.error("usage: check-commit-title.ts --file <commit message file> | --title <title>");
    process.exit(2);
  }
  const title = flag === "--file" ? subjectOf(NodeFS.readFileSync(value, "utf8")) : value.trim();
  // An empty message aborts the commit in git itself.
  const problem = title === "" ? undefined : titleProblem(title);
  if (problem !== undefined) {
    console.error(problem);
    process.exit(1);
  }
}
