import { Schema } from "effect"
import type { Board } from "./Board.ts"
import { appNameOf } from "./Connections.ts"
import type { HostedBot } from "./HostedBotTypes.ts"

// Why a bot that mostly goes ahead asks today, for its person: what it was handed, or holds, that
// may be someone else's words, and when that is over. The rule itself is Bots.ts and the door's.

const DAY = 86_400_000

export const AsksMore = Schema.Union([
	/** words from outside reached it: `what` ends the sentence "It read words from outside", and the day is UTC's */
	Schema.TaggedStruct("Read", { what: Schema.String, until: Schema.Int }),
	/** apps of its own may carry them, for as long as it has these */
	Schema.TaggedStruct("Holds", { apps: Schema.Array(Schema.String) }),
])
export type AsksMore = typeof AsksMore.Type

const OUTSIDE = "words from outside, "
const SESSION = /^coding session (\S+)$/u

type Read = Pick<Board, "bots" | "code" | "connections">

/** What marked the bot's day, as the end of "It read words from outside": "in KIR-12", "sent by CI". */
const whatOf = (board: Read, why: string): string => {
	if (why.startsWith(OUTSIDE)) {
		return why.slice(OUTSIDE.length)
	}
	const session = board.code.get(SESSION.exec(why)?.[1] ?? "")
	return `in ${session === undefined ? why : `the coding session “${session.title}”`}`
}

/** Why a bot asks before more than its person set, at a moment; undefined while it doesn't. */
export const asksMore = (
	board: Read,
	bot: string,
	/** one whose calls a second model reads also counts the workspace's apps it takes */
	reviewed: boolean,
	at: number,
): AsksMore | undefined => {
	const held = reviewed ? board.connections.listForBot(bot) : board.connections.list(bot)
	const apps = held.flatMap((app) =>
		app.state === "working" && app.bringsOutside && app.tools.some(({ policy }) => policy !== "off")
			? [appNameOf(app)]
			: [],
	)
	if (apps.length > 0) {
		return { _tag: "Holds", apps }
	}
	const why = board.bots.marked(bot, at)
	return why === undefined
		? undefined
		: { _tag: "Read", what: whatOf(board, why), until: (Math.floor(at / DAY) + 1) * DAY }
}

/** The same for a bot as its person's page reads it: one set to ask before it acts always does. */
export const asksMoreNow = (
	board: Read,
	{ id, mode }: Pick<HostedBot, "id" | "mode">,
	at: number,
): AsksMore | undefined =>
	mode === "free" || mode === "reviewed" ? asksMore(board, id, mode === "reviewed", at) : undefined

/** Why a card asks, where the bot would have gone ahead on another day: a line on it. */
export const asksMoreWords = (more: AsksMore): string =>
	more._tag === "Read"
		? `It read words from outside today, ${more.what}. It asks before this until midnight UTC.`
		: `It has apps that may carry words from outside: ${more.apps.join(", ")}. It asks before this while it has them.`
