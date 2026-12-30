import { describe, expect, it } from "vite-plus/test";

import { planClaudeSkillDispatch, type ClaudeSkillTarget } from "./ClaudeSkillDispatch.ts";

const skillPath = (name: string) => `/home/me/.claude/skills/${name}/SKILL.md`;

const skillMap = (names: Iterable<string>) =>
  new Map<string, ClaudeSkillTarget>([...names].map((name) => [name, { path: skillPath(name) }]));

const SKILLS = skillMap(["2spec", "implement", "review", "re-release-version"]);

describe("planClaudeSkillDispatch", () => {
  // regression: #9128 skills picked from the composer did not run
  it("leaves a prompt without a known skill untouched", () => {
    expect(planClaudeSkillDispatch("fix the build", SKILLS)).toBeUndefined();
    expect(planClaudeSkillDispatch("echo $HOME then $unknown", SKILLS)).toBeUndefined();
  });

  it("references only requested skills and preserves the rest of a multiline message", () => {
    const text = planClaudeSkillDispatch(
      "ok, now $implement all the tickets\nthen $review",
      SKILLS,
    );
    expect(text).toContain("ok, now $implement");
    expect(text).toContain("all the tickets\nthen $review");
    expect(text).toContain(skillPath("implement"));
    expect(text).toContain(skillPath("review"));
    expect(text).not.toContain(skillPath("2spec"));
  });

  it("recognizes currency-prefixed mentions while preserving source boundaries", () => {
    for (const symbol of ["€", "£", "¥", "₹", "₩", "₿", "𑿝"]) {
      const text = planClaudeSkillDispatch(
        `${symbol}review the diff, then ${symbol}implement the fixes`,
        SKILLS,
      );
      expect(text).toContain(skillPath("review"));
      expect(text).toContain(skillPath("implement"));
      expect(planClaudeSkillDispatch(`${symbol}2spec for this`, SKILLS)).toContain(
        skillPath("2spec"),
      );
      expect(planClaudeSkillDispatch(`5${symbol}review ${symbol}unknown`, SKILLS)).toBeUndefined();
    }
  });

  it("ignores currency amounts and compact monetary expressions", () => {
    const skillsWithCurrency = skillMap([...SKILLS.keys(), "20", "20k", "100M", "1e6"]);
    for (const symbol of ["$", "€", "£", "¥", "₹", "₩", "₿", "𑿝"]) {
      expect(
        planClaudeSkillDispatch(
          `pay ${symbol}20 ${symbol}20k ${symbol}100M ${symbol}1e6 tomorrow`,
          skillsWithCurrency,
        ),
      ).toBeUndefined();
    }
  });

  it("references each selected skill once even on repeated mentions", () => {
    const text = planClaudeSkillDispatch("$review then $review then $implement", SKILLS);
    expect(text?.split(skillPath("review"))).toHaveLength(2);
    expect(text?.split(skillPath("implement"))).toHaveLength(2);
  });
});
