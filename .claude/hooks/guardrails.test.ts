import { expect, it } from "vite-plus/test";

import { bashProblem, editProblem } from "./guardrails.ts";

it("denies killing by name or pattern and allows killing a PID you hold", () => {
  const denied = [
    "pkill -f vite",
    "pkill node",
    "sudo killall node",
    "/usr/bin/pkill -TERM -f 'dev-runner'",
    "pgrep -f aprende | xargs kill",
    "pgrep -f aprende | xargs -r kill -9",
    "kill $(pgrep -f vite)",
    "kill -9 `pidof node`",
    "cd apps/web && pkill -f vite",
    'kill "$(pgrep -f vite)"',
  ];
  const allowed = [
    "kill 12345",
    "kill -TERM $DEV_PID",
    "pkill -TERM -P 12345",
    'pkill -TERM -P "$DEV_PID"',
    "pkill -P ${DEV_PID}",
    "pgrep -f vite",
    "ss -H -ltnp",
    "vp run dev",
    'git commit -m "docs: say why\n\nkillall used to be fine"',
    "rg 'pgrep -f x | xargs kill' docs",
    "cat <<'EOF' > notes.txt\npkill -f vite\nEOF",
  ];
  expect(denied.filter((command) => bashProblem(command) === undefined)).toEqual([]);
  expect(allowed.filter((command) => bashProblem(command) !== undefined)).toEqual([]);
});

it("denies edits under .repos only", () => {
  expect(editProblem("/repo/.repos/effect/LLMS.md", "/repo")).toContain("vpr sync:repos");
  expect(editProblem(".repos/effect/LLMS.md", "/repo")).toContain("vpr sync:repos");
  expect(editProblem("/repo-topic/.repos/effect/LLMS.md", "/repo")).toContain("vpr sync:repos");
  expect(editProblem("/repo/apps/server/src/x.ts", "/repo")).toBeUndefined();
  expect(editProblem("/repo/docs/.repos-notes.md", "/repo")).toBeUndefined();
});
