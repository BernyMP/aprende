import { expect, it } from "vite-plus/test";

import { subjectOf, titleProblem } from "./check-commit-title.ts";

it("accepts conventional and git-generated titles and rejects the rest", () => {
  const accepted = [
    "fix(web): new threads no longer spike CPU",
    "eval(tutor-teaching): grade the tutor's turn after a match result",
    "feat!: rename to aprende",
    "fix(web,server): both sides agree",
    "chore: start aprende from T3 Code",
    "Merge pull request #60 from BernyMP/aprende-2-0/m4-1-session-modes",
    "Merge remote-tracking branch 'origin/main' into topic",
    'Revert "fix(web): new threads no longer spike CPU"',
    "fixup! fix(web): new threads no longer spike CPU",
  ];
  const rejected = [
    "Fix the composer",
    "fix: ",
    "fix(Web): capital scope",
    "fixed(web): unknown type",
    "fix(web):no space",
    "WIP",
  ];
  expect(accepted.filter((title) => titleProblem(title) !== undefined)).toEqual([]);
  expect(rejected.filter((title) => titleProblem(title) === undefined)).toEqual([]);
  expect(titleProblem("Fix the composer")).toContain("fix(web): new threads no longer spike CPU");
});

it("reads the subject git keeps from a commit message file", () => {
  expect(subjectOf("# Please enter the commit message\n\nfeat(web): add it\n\nbody\n")).toBe(
    "feat(web): add it",
  );
});
