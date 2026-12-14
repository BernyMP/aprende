import type { ServerProviderSkill } from "@aprende/contracts";
import { SKILL_MENTION_PATTERN } from "@aprende/shared/composerInlineTokens";

export type ClaudeSkillTarget = Pick<ServerProviderSkill, "path">;

// Tutor sessions don't load the CLI's skill catalog. Point Read at only the skills the learner chose.
export function planClaudeSkillDispatch(
  prompt: string,
  skills: ReadonlyMap<string, ClaudeSkillTarget>,
): string | undefined {
  const annotated = new Set<string>();
  const text = prompt.replace(SKILL_MENTION_PATTERN, (mention, _prefix, name: string) => {
    const skill = skills.get(name);
    if (!skill || annotated.has(name)) return mention;
    annotated.add(name);
    return `${mention} [The user invoked this skill. Follow the instructions at: ${skill.path}]`;
  });
  return annotated.size > 0 ? text : undefined;
}
