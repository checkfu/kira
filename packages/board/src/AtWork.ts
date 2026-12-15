import { Schema } from "effect"

/**
 * A bot at work on a design, as the pages that have it open are told: which bot, the layers it
 * just changed, and whether it said it is done. Told once and kept nowhere: never a row, a line
 * of history or a part of a backup. The layers are named by id and nothing is said of their words.
 */
export const BotAtWork = Schema.Struct({
	/** the design */
	here: Schema.String,
	bot: Schema.String,
	name: Schema.String,
	/** the mark its face is drawn from; empty when its id alone fixes it */
	mark: Schema.String,
	layers: Schema.Array(Schema.String),
	done: Schema.Boolean,
})
export type BotAtWork = typeof BotAtWork.Type

/** The most layers one telling names: the outermost come first. */
export const LAYERS_TOLD = 100

/** How long after its last change a bot still counts as at work, when it never says it is done. */
export const QUIET_AFTER_MS = 30_000

/** What bots did to designs since it was last asked, each bot once a design; asking empties it. */
export const makeAtWork = (
	said: (bot: string) => { readonly name: string; readonly mark: string },
) => {
	const waiting = new Map<string, BotAtWork>()
	return {
		did: (design: string, bot: string, layers: ReadonlyArray<string>, done: boolean): void => {
			const key = `${design} ${bot}`
			const before = waiting.get(key)?.layers ?? []
			waiting.set(key, {
				here: design,
				bot,
				...said(bot),
				layers: [...new Set([...before, ...layers])].slice(0, LAYERS_TOLD),
				done,
			})
		},
		take: (): ReadonlyArray<BotAtWork> => {
			const all = [...waiting.values()]
			waiting.clear()
			return all
		},
	}
}
