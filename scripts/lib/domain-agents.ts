// How a domain agent's files in .agents/domains/<name>/ are read. Shared by the hook that injects a
// brief (.claude/hooks/domain-brief.ts) and the check that keeps the files valid
// (scripts/check-agent-docs.ts), so both read them the same way. Node built-ins only.

// The hook injects this many lines of brief.md.
export const MAX_BRIEF_LINES = 3;

// Non-blank lines that are not `#` comments, each with its 1-based line number.
export const contentLines = (
  text: string,
): Array<{ readonly line: number; readonly text: string }> =>
  text
    .split("\n")
    .map((raw, index) => ({ line: index + 1, text: raw.trim() }))
    .filter(({ text: line }) => line !== "" && !line.startsWith("#"));

// owns.txt globs: `**/` spans directories, `*` and `?` stay within one. No braces or classes.
export const globToRegExp = (glob: string): RegExp => {
  let source = "";
  for (let index = 0; index < glob.length; index++) {
    const char = glob[index]!;
    if (char === "*" && glob[index + 1] === "*") {
      const slash = glob[index + 2] === "/";
      source += slash ? "(?:.*/)?" : ".*";
      index += slash ? 2 : 1;
    } else if (char === "*") source += "[^/]*";
    else if (char === "?") source += "[^/]";
    else source += char.replace(/[.+^${}()|[\]\\]/g, "\\$&");
  }
  return new RegExp(`^${source}$`);
};
