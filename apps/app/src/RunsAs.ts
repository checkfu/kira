import type { Bot } from "@kira/board/Bots"
import { runsAutomations } from "@kira/board/HostedBots"
import type { HostedBot } from "@kira/board/HostedBots"
import { fullDay } from "./Dates.ts"

// What an automation may run as, as its person picks one: each named for what it is, and only
// those that can run one now. The rule is the board's own (`runsAutomations`), the one the door
// picks by when a draft leaves its bot out, so the list never offers what a save would refuse.

/** One thing an automation may run as. */
export interface RunsAsChoice {
	readonly id: string
	/** a bot made here by its own name; a connected app by its app's name and when it was connected */
	readonly name: string
	readonly kind: "bot" | "app"
	/** whether it can run an automation now */
	readonly runs: boolean
}

/**
 * Every bot of a person's, named, their own bots first: a bot made here reads "🦊 Rex", a
 * connected app "Claude Code · connected Dec 3, 2026", so two of one person's never read alike.
 */
export const runsAsChoices = (
	bots: ReadonlyArray<Bot>,
	hosted: ReadonlyArray<HostedBot>,
): ReadonlyArray<RunsAsChoice> => {
	const named = bots.map((bot): RunsAsChoice => {
		const made = hosted.find((each) => each.id === bot.id)
		return made === undefined
			? {
					id: bot.id,
					name: `${bot.client} · connected ${fullDay(bot.connectedAt)}`,
					kind: "app",
					runs: runsAutomations(bot, undefined),
				}
			: {
					id: bot.id,
					name: `${made.emoji} ${made.name}`,
					kind: "bot",
					// one still being made, or that failed, has nothing on the host to run as
					runs: runsAutomations(bot, made),
				}
	})
	// two that still read alike (one app connected twice in a day) are told apart by their ids' ends
	const all = named.map((each) =>
		named.filter((other) => other.name === each.name).length > 1
			? { ...each, name: `${each.name} · …${each.id.slice(-4)}` }
			: each,
	)
	return [
		...all.filter((each) => each.kind === "bot"),
		...all.filter((each) => each.kind === "app"),
	]
}

/** The one a new draft starts as: the first that can run one; none when none can. */
export const firstRunsAs = (choices: ReadonlyArray<RunsAsChoice>): string =>
	choices.find((each) => each.runs)?.id ?? ""
