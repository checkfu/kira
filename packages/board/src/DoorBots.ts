import type { BotInFull } from "./DoorSchemasReads.ts"
import type { HostedBot } from "./HostedBots.ts"
import { refusal } from "./Refused.ts"
import { digestOf } from "./TextDigest.ts"

// What the door says of another bot of the same person's, to a bot that asks to make or change one.

/** The id of the bot a call makes: the same key again is the bot there is. */
export const botMadeId = (key: string): string =>
	`agent_${digestOf(key).slice(0, 16)}${digestOf(`bot:${key}`).slice(0, 16)}`

export const botInFull = (bot: HostedBot): BotInFull => ({
	id: bot.id,
	name: bot.name,
	look: bot.emoji,
	model: bot.model,
	effort: bot.effort,
	paused: bot.paused,
	instructions: bot.instructions,
	base: digestOf(bot.instructions),
})

/**
 * Refuses new instructions for a bot that are not written over the ones it has: whoever wrote them
 * never read those, or they changed since, while this waited for a yes too.
 */
export const baseHolds = (
	bot: HostedBot,
	instructions: string | undefined,
	base: string | undefined,
): void => {
	if (instructions === undefined || base === digestOf(bot.instructions)) {
		return
	}
	if (base === undefined) {
		throw refusal(
			"BadInput",
			`Read what ${bot.name} should do first (get with bot), and send its base with the whole new instructions.`,
		)
	}
	throw refusal("Changed", `What ${bot.name} should do has changed since you read it.`)
}
