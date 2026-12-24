import type { SkillLine } from "@kira/board/Skills"
import { Option } from "effect"
import { AsyncResult } from "effect/reactivity"
import type { ComposerCommand } from "../ui/uicontext/components/Composer.ts"

/**
 * A bot's skills as the slash commands of its message box: picked, each puts in words that ask for it, to
 * finish and send. The bot reads the skill itself, as when the job comes up unasked.
 */
export const skillCommands = (
	skills: AsyncResult.AsyncResult<ReadonlyArray<SkillLine>, unknown>,
	has: ReadonlyArray<string>,
): ReadonlyArray<ComposerCommand> =>
	Option.getOrElse(AsyncResult.value(skills), () => [])
		.filter((skill) => skill.saved !== null && has.includes(skill.id))
		.map(({ name, when }) => ({ name, description: when, text: `Use the skill ${name}: ` }))
