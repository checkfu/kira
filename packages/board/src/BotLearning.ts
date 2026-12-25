import { Effect, Schema } from "effect"
import { monthOf } from "./BotBudgets.ts"
import type { BotNotes } from "./BotNotes.ts"
import type { Bots } from "./Bots.ts"
import { Cost } from "./Costs.ts"
import type { makeCosts } from "./Costs.ts"
import { emailOf } from "./People.ts"
import { refusal } from "./Refused.ts"
import { KEPT, MAY_HOLD_OUTSIDE } from "./Said.ts"
import { any, rows } from "./Sql.ts"
import type { Sql } from "./Sql.ts"
import type { Actor } from "./Values.ts"

// A bot that keeps what it learns: once a conversation with its person has been quiet a while, what
// was said since it was last read is given to the bot's own model, and what that finds worth keeping
// becomes notes, each a change its person can undo. Off until its person turns it on, for it spends
// money and writes unasked. It reads what was said from then on, never from before.
//
// Each word is read once, whatever comes of it: what was read up to is kept before the model is asked.

/** How long a conversation is quiet before what was said in it is read. */
export const QUIET_FOR = 10 * 60_000
/** The most of a conversation read at once, in characters: the newest of what is new. */
export const LEARN_FROM_MOST = 10_000

/** Whether a bot keeps what it learns, and what that cost this month: null where nothing was read. */
export const BotLearning = Schema.Struct({
	on: Schema.Boolean,
	month: Schema.NullOr(Cost).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
})
export type BotLearning = typeof BotLearning.Type

const DueRow = Schema.Struct({
	session: Schema.String,
	bot: Schema.String,
	/** the bot's agent on the agent service */
	agent: Schema.String,
	person: Schema.String,
	/** the newest of the words not read yet, and when the first and the last of them were said */
	upto: Schema.Int,
	first: Schema.Int,
	last: Schema.Int,
})

/** What a bot's model is given to learn from. */
interface ToLearn {
	readonly session: string
	readonly bot: string
	readonly agent: string
	readonly person: string
	/** when the last of the words were said */
	readonly saidAt: number
	readonly words: ReadonlyArray<{ readonly by: "person" | "agent"; readonly text: string }>
	/** the notes there are, newest first */
	readonly notes: ReadonlyArray<{ readonly path: string; readonly first: string }>
}

export const makeBotLearning = (
	sql: Sql,
	board: {
		readonly bots: Pick<Bots, "get" | "writesOutside">
		readonly botNotes: Pick<BotNotes, "list">
		readonly costs: Pick<ReturnType<typeof makeCosts>, "ofSide">
		/** whether the bot is stopped at its monthly limit */
		readonly stopped: (bot: string, now: number) => boolean
		readonly beat: () => void
	},
) => {
	/** The person of a bot that lives in kira, who is this caller; nobody else reads or sets this. */
	const owned = (bot: string, actor: Actor): void => {
		const found = board.bots.get(bot)
		const hosted = rows(
			sql,
			Schema.Struct({ bot: Schema.String }),
			"SELECT bot FROM hosted_bots WHERE bot = ?",
			bot,
		)
		if (found === undefined || found.owner !== emailOf(actor.by) || hosted.length === 0) {
			throw refusal("NotFound", "There's no such bot of yours.")
		}
	}
	const isOn = (bot: string): boolean =>
		rows(
			sql,
			Schema.Struct({ bot: Schema.String }),
			"SELECT bot FROM bot_learning WHERE bot = ?",
			bot,
		).length > 0
	/** Conversations at rest with words of their person's that were not read, the longest quiet first. */
	const waiting = () =>
		rows(
			sql,
			DueRow,
			`SELECT s.id AS session, s.bot, h.agent, s.owner AS person,
				MAX(w.id) AS upto, MIN(w.at) AS first, MAX(w.at) AS last
			FROM bot_learning AS l
				CROSS JOIN hosted_bots AS h ON h.bot = l.bot AND h.agent IS NOT NULL
				CROSS JOIN bots AS b ON b.id = l.bot AND b.connected = 1 AND b.paused = 0
				CROSS JOIN code_sessions AS s ON s.bot = l.bot AND s.owner = b.owner AND s.personal = 1 AND s.aside_of IS NULL
				LEFT JOIN bot_learned AS r ON r.session = s.id
				JOIN said AS w ON w.session = s.id AND w.at >= l.since AND w.id > COALESCE(r.upto, 0)
			WHERE COALESCE(s.standing, '') <> 'working' AND s.said_at >= s.updated_at AND ${KEPT}
			GROUP BY s.id HAVING SUM(w."by" = 'person') > 0
			ORDER BY last, s.id`,
		)
	/**
	 * Whether words from outside may be among these: the bot is outside now, or was marked on a day
	 * since the first of them was said.
	 */
	const mayHoldOutside = ({ bot, person, first }: typeof DueRow.Type, now: number): boolean =>
		board.bots.writesOutside(bot, person, now) ||
		rows(
			sql,
			Schema.Struct({ day: Schema.String }),
			"SELECT day FROM session_marks WHERE bot = ? AND day >= date(? / 1000, 'unixepoch') LIMIT 1",
			bot,
			first,
		).length > 0
	/** Whether words from outside may be anywhere in the conversation, in what was read of it before too. */
	const heardBefore = (session: string): boolean =>
		any(sql, `SELECT 1 FROM code_sessions AS s WHERE s.id = ? AND ${MAY_HOLD_OUTSIDE}`, session)

	return {
		isOn,

		/** Whether a bot of the caller's keeps what it learns. */
		get: (bot: string, actor: Actor): BotLearning => {
			owned(bot, actor)
			return { on: isOn(bot), month: board.costs.ofSide(bot, "notes", monthOf(actor.at).from) }
		},

		/** Its person turns it on, for what is said from now, or off. */
		set: (bot: string, on: boolean, actor: Actor): void => {
			owned(bot, actor)
			if (on === isOn(bot)) {
				return
			}
			if (on) {
				sql.run("INSERT INTO bot_learning (bot, since) VALUES (?, ?)", bot, actor.at)
			} else {
				sql.run("DELETE FROM bot_learning WHERE bot = ?", bot)
			}
			board.beat()
		},

		/** When the next conversation will have been quiet long enough; null for none. */
		nextDue: (): number | null => {
			const [first] = waiting()
			return first === undefined ? null : first.last + QUIET_FOR
		},

		/**
		 * Takes the conversation that has been quiet longest, if one has long enough: its words are not
		 * read again. Nothing to learn from where words from outside may be among them, or while the
		 * bot is at its monthly limit: those words are passed over for good. Where some may have come
		 * earlier in the conversation, only what its person said is given.
		 */
		take: (now: number): ToLearn | undefined =>
			sql.atomically(() => {
				for (const due of waiting()) {
					if (due.last + QUIET_FOR > now) {
						return undefined
					}
					const words = rows(
						sql,
						Schema.Struct({
							by: Schema.Literals(["person", "agent"]),
							text: Schema.String,
						}),
						`SELECT "by", text FROM (
							SELECT w.id, w."by", w.text, SUM(length(w.text)) OVER (ORDER BY w.id DESC) AS total
							FROM said AS w LEFT JOIN bot_learned AS r ON r.session = w.session
							WHERE w.session = ?1 AND w.id > COALESCE(r.upto, 0) AND w.id <= ?2
								AND w.at >= (SELECT since FROM bot_learning WHERE bot = ?3)
						) WHERE total - length(text) < ?4 ORDER BY id`,
						due.session,
						due.upto,
						due.bot,
						LEARN_FROM_MOST,
					)
					sql.run(
						`INSERT INTO bot_learned (session, upto) VALUES (?, ?)
						ON CONFLICT (session) DO UPDATE SET upto = excluded.upto`,
						due.session,
						due.upto,
					)
					// its answers may still tell what it read from outside before these were said
					const theirs = heardBefore(due.session)
						? words.filter(({ by }) => by === "person")
						: words
					if (theirs.length > 0 && !board.stopped(due.bot, now) && !mayHoldOutside(due, now)) {
						return {
							session: due.session,
							bot: due.bot,
							agent: due.agent,
							person: due.person,
							saidAt: due.last,
							words: theirs,
							notes: board.botNotes
								.list(due.bot, due.person)
								.toSorted((one, other) => other.at - one.at),
						}
					}
				}
				return undefined
			}),
	}
}
