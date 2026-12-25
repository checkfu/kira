import { Schema } from "effect"
import type { Bots } from "./Bots.ts"
import { MAY_ACT_NOW } from "./Bots.ts"
import { isServerOf } from "./Connections.ts"
import type { Connections } from "./Connections.ts"
import { modeAnswer } from "./Outward.ts"
import { any, rows } from "./Sql.ts"
import type { Sql } from "./Sql.ts"

// The calls a second model looks at before a bot's person is asked, where they chose that for the bot
// (its mode is "reviewed"). The agent service holds the call; here is which held calls may be looked at
// at all, that each is looked at once, and what came of it. A review only ever answers a call that
// waits: allowed, it runs; anything else leaves it waiting for the person.
//
// Only a call to an app the person connected is looked at, in their own conversation, while nothing
// from outside may have reached the bot: neither read today, nor through an app it holds. A command on
// its computer (which may carry a secret), a question, and what kira's own door holds never are.

/** How long a review may take: past this it is taken as never finished, and the call is the person's. */
export const REVIEW_WITHIN = 90_000
/** The longest reason kept. */
export const REVIEW_WHY_MOST = 300

/** `asking`: with the reviewer; `allowed`: run without the person; `referred`: left to them. */
export const ReviewState = Schema.Literals(["asking", "allowed", "referred"])
export type ReviewState = typeof ReviewState.Type

/** A call the agent service holds a conversation on. */
export interface HeldCall {
	readonly id: string
	readonly tool: string
	/** the agent's name for the app's server; none for a tool that is no app's */
	readonly server?: string | undefined
}

/** A held call the reviewer is to look at, with what it is told of the bot. */
export interface ToReview {
	readonly call: string
	readonly tool: string
	/** the app's server */
	readonly address: string
	readonly instructions: string
	readonly model: string | null
}

/** A conversation that waits for its person, of a bot whose calls are reviewed. */
interface WaitingChat {
	readonly chat: string
	readonly run: string
	readonly movedAt: number
}

const Subject = Schema.Struct({
	bot: Schema.String,
	instructions: Schema.String,
	model: Schema.NullOr(Schema.String),
})

/** A conversation of a bot in this mode with its own person, the bot free to act: `s`, `h` and `b`. Never one on its person's own machine, where only they say yes. */
const REVIEWED = `code_sessions s JOIN hosted_bots h ON h.bot = s.bot JOIN bots b ON b.id = s.bot
	WHERE h.mode = 'reviewed' AND s.owner = b.owner AND s.checkfu IS NOT NULL AND s.machine IS NULL AND ${MAY_ACT_NOW("b")}`

export const makeBotReviews = (
	sql: Sql,
	board: {
		readonly bots: Pick<Bots, "marked">
		readonly connections: Pick<Connections, "listForBot">
		/** whether the bot is stopped at its monthly limit */
		readonly stopped: (bot: string, now: number) => boolean
		readonly beat: () => void
	},
) => {
	/** The held calls of a conversation a review may answer at this moment. */
	const reviewable = (
		chat: string,
		held: ReadonlyArray<HeldCall>,
		at: number,
	): ReadonlyArray<ToReview> => {
		const [of] = rows(
			sql,
			Subject,
			`SELECT s.bot, h.instructions, h.model FROM ${REVIEWED} AND s.id = ?`,
			chat,
		)
		if (of === undefined || board.stopped(of.bot, at)) {
			return []
		}
		const apps = board.connections.listForBot(of.bot).filter(({ state }) => state === "working")
		const marked =
			board.bots.marked(of.bot, at) !== undefined || apps.some((app) => app.bringsOutside)
		return held.flatMap(({ id, tool, server }) => {
			const app = server === undefined ? undefined : apps.find((each) => isServerOf(each, server))
			const policy = app?.tools.find(({ name }) => name === tool)?.policy
			if (app === undefined || policy === undefined) {
				return []
			}
			const says = modeAnswer("reviewed", policy, marked)
			return says === "ask" || says === "refuse"
				? []
				: [
						{
							call: id,
							tool,
							address: app.server,
							instructions: of.instructions,
							model: of.model,
						},
					]
		})
	}
	const settle = (chat: string, call: string, state: ReviewState, why: string, at: number) => {
		sql.run(
			"UPDATE bot_reviews SET state = ?, why = ?, at = ? WHERE session = ? AND call = ?",
			state,
			why.slice(0, REVIEW_WHY_MOST),
			at,
			chat,
			call,
		)
		board.beat()
	}
	return {
		/** The conversations that wait and may hold a call to review, the last to come to it first. */
		waiting: (): ReadonlyArray<WaitingChat> =>
			rows(
				sql,
				Schema.Struct({ chat: Schema.String, run: Schema.String, movedAt: Schema.Int }),
				`SELECT s.id AS chat, s.checkfu AS run, s.updated_at AS movedAt FROM ${REVIEWED}
				AND s.standing = 'waiting' ORDER BY s.updated_at DESC, s.id LIMIT 50`,
			),

		/** Takes the held calls that may be reviewed and were not yet: each is taken once, for good. */
		take: (chat: string, held: ReadonlyArray<HeldCall>, at: number): ReadonlyArray<ToReview> =>
			sql.atomically(() =>
				reviewable(chat, held, at).filter((each) => {
					if (
						any(sql, "SELECT 1 FROM bot_reviews WHERE session = ? AND call = ?", chat, each.call)
					) {
						return false
					}
					sql.run(
						"INSERT INTO bot_reviews (session, call, address, tool, state, why, at) VALUES (?, ?, ?, ?, 'asking', '', ?)",
						chat,
						each.call,
						each.address,
						each.tool,
						at,
					)
					board.beat()
					return true
				}),
			),

		/** Whether a call of the conversation is with the reviewer now: its person is not told of it yet. */
		going: (chat: string, at: number): boolean =>
			any(
				sql,
				"SELECT 1 FROM bot_reviews WHERE session = ? AND state = 'asking' AND at > ?",
				chat,
				at - REVIEW_WITHIN,
			),

		/**
		 * The reviewer said a call may run. Kept only if it still may be reviewed: its person may have
		 * changed the bot's mode, the tool or the app meanwhile, or something from outside reached the
		 * bot. Answers whether the call is to be let through.
		 */
		allow: (chat: string, held: HeldCall, why: string, at: number): boolean =>
			sql.atomically(() => {
				const may = reviewable(chat, [held], at).length > 0
				settle(
					chat,
					held.id,
					may ? "allowed" : "referred",
					may ? why : "What the bot may do changed during the review.",
					at,
				)
				return may
			}),

		/** A call is left to its person, and why. */
		refer: (chat: string, call: string, why: string, at: number): void =>
			settle(chat, call, "referred", why, at),
	}
}
export type BotReviews = ReturnType<typeof makeBotReviews>
