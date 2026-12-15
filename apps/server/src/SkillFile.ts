import type { SkillWords } from "@kira/board/Skills"

/** The file that makes an artifact a skill. */
export const SKILL_FILE = "SKILL.md"

/**
 * A skill as the agent service reads one: its name and when to use it between two lines of dashes,
 * then its instructions. Both are written as JSON strings, which YAML reads as they are, so a colon
 * or a quote in a person's words is never taken for more of the heading.
 */
export const skillFile = (skill: SkillWords): string =>
	`---\nname: ${JSON.stringify(skill.name)}\ndescription: ${JSON.stringify(skill.when.trim())}\n---\n${skill.text.trim()}\n`
