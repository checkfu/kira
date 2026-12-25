import { Schema } from "effect"
import type { BotHandoffs } from "./BotHandoffs.ts"
import { shortOf } from "./BotTasks.ts"
import { MAY_ACT_NOW } from "./Bots.ts"
import { FAILED_FOR_GOOD } from "./HostAway.ts"
import type { HostedBot, HostedBots } from "./HostedBots.ts"
import { botCalled } from "./HostedBotTypes.ts"
import { emailOf, personOnly } from "./People.ts"
import { refusal } from "./Refused.ts"
import { any, Flag, rows } from "./Sql.ts"
import type { Sql } from "./Sql.ts"
import type { Actor } from "./Values.ts"
import { workingIn } from "./WorkingIn.ts"

// A bot splits work among two to four helpers that run side by side: copies of itself, or others of
// its person's bots. Each is an ordinary chat, made as a hand-off is and counted as one, so what it
// does is in Activity with undo and draws on its bot's own limit. The bot is told once, when all have
// stopped; one still at work after thirty minutes is stopped then. A helper starts no helpers.

export const HELPERS_LEAST = 2
export const HELPERS_MOST = 4
/** How long helpers may work: any still at it then is stopped, and the bot is told what there is. */
export const HELPERS_WAIT = 30 * 60_000
/** The longest words one helper is given: its person may be asked to read them all on one card. */
const HELPER_WORDS_MOST = 4000
/** As much of a helper's last words as is kept, and as its bot is told. */
const HELPER_SAID_MOST = 2000

/** How a helper stands. */
export const HelperState = Schema.Union([
	Schema.TaggedStruct("Running", { standing: Schema.Literals(["starting", "working", "waiting"]) }),
	/** its last words; null when it said none */
	Schema.TaggedStruct("Done", { said: Schema.NullOr(Schema.String) }),
	Schema.TaggedStruct("Failed", { why: Schema.String }),
	/** stopped before it was done, by its person or for taking too long: what it had said by then */
	Schema.TaggedStruct("Stopped", { said: Schema.NullOr(Schema.String) }),
])
export type HelperState = typeof HelperState.Type
type HelperEnd = Exclude<HelperState, { readonly _tag: "Running" }>

/** A helper as its card shows it: whose it is, what it was given in a line, and how it stands. */
const HelperShown = Schema.Struct({
	chat: Schema.String,
	bot: Schema.String,
	name: Schema.String,
	emoji: Schema.String,
	title: Schema.String,
	/** the model it runs on; null for its bot's own */
	model: Schema.NullOr(Schema.String),
	state: HelperState,
})
export type HelperShown = typeof HelperShown.Type

/** Helpers started together. */
export const HelperSet = Schema.Struct({
	id: Schema.String,
	/** its person asked for them all to stop */
	stopping: Schema.Boolean,
	helpers: Schema.Array(HelperShown),
})
export type HelperSet = typeof HelperSet.Type

/** One piece of work, as a bot asks for it: for itself where no bot is named. */
interface Piece {
	readonly what: string
	readonly bot?: string | undefined
	readonly model?: string | undefined
}

/** A helper as the clock that follows it reads it. */
export interface OpenHelper extends HelperShown {
	/** its run on the agent service; null until it started */
	readonly run: string | null
	/** why it couldn't start */
	readonly failure: string | null
	readonly archived: boolean
	/** its turn is over */
	readonly atRest: boolean
}

/** What asking for helpers would come to. */
interface HelperPlan {
	readonly to: ReadonlyArray<HostedBot>
	readonly depth: number
	/** the conversation their work was asked in */
	readonly chat: string
}

/** Helpers their bot has not been told of yet. */
export interface OpenSet {
	readonly id: string
	readonly bot: string
	/** its person, by email, and by the name they are spoken of */
	readonly owner: string
	readonly person: string
	readonly askedAt: number
	readonly stopAt: number | null
	/** the run of the chat the bot is told in; null where nobody is there to tell, or it is paused */
	readonly run: string | null
	readonly helpers: ReadonlyArray<OpenHelper>
}

const HelperRow = Schema.Struct({
	chat: Schema.String,
	bot: Schema.String,
	name: Schema.String,
	emoji: Schema.String,
	title: Schema.String,
	model: Schema.NullOr(Schema.String),
	state: Schema.Literals(["running", "done", "failed", "stopped"]),
	said: Schema.NullOr(Schema.String),
	run: Schema.NullOr(Schema.String),
	failure: Schema.NullOr(Schema.String),
	standing: Schema.NullOr(Schema.String),
	archived: Flag,
})

/** How a helper stands, read from its row: the one place that says it. */
const stateOf = (row: typeof HelperRow.Type): HelperState => {
	switch (row.state) {
		case "running":
			return {
				_tag: "Running",
				standing:
					row.run === null ? "starting" : row.standing === "waiting" ? "waiting" : "working",
			}
		case "done":
			return { _tag: "Done", said: row.said }
		case "failed":
			return { _tag: "Failed", why: row.said ?? "it couldn't go on" }
		case "stopped":
			return { _tag: "Stopped", said: row.said }
	}
}

const shownOf = (row: typeof HelperRow.Type): HelperShown => ({
	chat: row.chat,
	bot: row.bot,
	name: row.name,
	emoji: row.emoji,
	title: row.title,
	model: row.model,
	state: stateOf(row),
})

/** What a helper is told: kira says it, not its person, and says whose piece this is. */
const helperPrompt = (from: string, itself: boolean, many: number, what: string) =>
	[
		`kira here, not your person: ${itself ? "you" : `${from}, another of your person's bots,`} split a piece of work among ${many} helpers that run side by side${itself ? ", from another of your conversations" : ""}, and this part is yours. Do only this part, and end with what came of it, whole: your last words go back to ${itself ? "that conversation" : from} with the others', and nothing else you say does. You have thirty minutes, and a helper starts no helpers.`,
		"",
		what,
	].join("\n")

const helperSetId = (key: string) => `helpers_${shortOf(key)}`

export const makeBotHelpers = (
	sql: Sql,
	hosted: Pick<HostedBots, "get">,
	handoffs: Pick<BotHandoffs, "taker" | "depthFrom" | "roomToday" | "begin">,
	/** whether a bot is at its monthly limit */
	stopped: (bot: string, now: number) => boolean,
	beat: () => void = () => undefined,
) => {
	const rowsOf = (set: string) =>
		rows(
			sql,
			HelperRow,
			`SELECT p.session AS chat, h.to_bot AS bot, b.name AS name, b.emoji AS emoji, s.title AS title,
				s.model AS model, p.state AS state, p.said AS said, s.checkfu AS run, ${FAILED_FOR_GOOD("s")} AS failure,
				s.standing AS standing, s.archived AS archived
			FROM bot_helpers p JOIN bot_handoffs h ON h.id = p.session
			JOIN code_sessions s ON s.id = p.session JOIN hosted_bots b ON b.bot = h.to_bot
			WHERE p.helper_set = ? ORDER BY p.place`,
			set,
		)

	/**
	 * Whether these helpers may be started, and who each is: refused in words that say why. A bot
	 * whose helpers are at work, or that is one, starts none.
	 */
	const plan = (
		from: string,
		person: string,
		pieces: ReadonlyArray<Piece>,
		at: number,
	): HelperPlan => {
		if (pieces.length < HELPERS_LEAST || pieces.length > HELPERS_MOST) {
			throw refusal(
				"BadInput",
				`Work is split among ${HELPERS_LEAST} to ${HELPERS_MOST} helpers. For one other bot, use Handoff.`,
			)
		}
		if (pieces.some(({ what }) => what.trim() === "" || what.length > HELPER_WORDS_MOST)) {
			throw refusal("BadInput", `What a helper does is one to ${HELPER_WORDS_MOST} characters.`)
		}
		const to = pieces.map((piece) => handoffs.taker(from, person, piece.bot ?? from, true))
		if (
			any(
				sql,
				`SELECT 1 FROM bot_helper_sets s WHERE s.told_at IS NULL AND s.person = ?1 AND (s.bot = ?2
					OR EXISTS (SELECT 1 FROM bot_helpers p JOIN bot_handoffs h ON h.id = p.session
						WHERE p.helper_set = s.id AND p.state = 'running' AND h.to_bot = ?2))`,
				emailOf(person),
				from,
			)
		) {
			throw refusal(
				"TooMany",
				`Helpers are at work already, and a helper starts none of its own. ${botCalled(hosted, from)} does this part itself, or waits until it is told what they said.`,
			)
		}
		const spent = [hosted.get(from), ...to].find(
			(each) => each !== undefined && stopped(each.id, at),
		)
		if (spent !== undefined) {
			throw refusal(
				"TooMany",
				`${spent.name} is stopped at its monthly limit, so no helpers start now.`,
			)
		}
		const depth = handoffs.depthFrom(from, person)
		handoffs.roomToday(from, pieces.length, at)
		const chat = workingIn(sql, from, person)
		if (chat === undefined) {
			throw refusal(
				"NotAllowedHere",
				`${botCalled(hosted, from)} starts helpers only from a conversation with a person, where it is told what they said.`,
			)
		}
		return { to, depth, chat }
	}

	/** How a helper ended, kept once: what is said of it later changes nothing. */
	const ended = (chat: string, end: HelperEnd): void => {
		const said = end._tag === "Failed" ? end.why : end.said
		sql.run(
			"UPDATE bot_helpers SET state = ?, said = ? WHERE session = ? AND state = 'running'",
			end._tag === "Done" ? "done" : end._tag === "Failed" ? "failed" : "stopped",
			said === null || said.trim() === ""
				? null
				: said.length > HELPER_SAID_MOST
					? `${said.slice(0, HELPER_SAID_MOST - 1)}…`
					: said,
			chat,
		)
		beat()
	}

	return {
		plan,
		ended,
		/** Whether the call with this key started its helpers: sent again, it starts and asks nothing. */
		began: (key: string): boolean =>
			any(sql, "SELECT 1 FROM bot_helper_sets WHERE id = ?", helperSetId(key)),

		/**
		 * Starts helpers side by side, each in a chat made as a hand-off's is. The same key again is
		 * the set there is.
		 */
		start: (
			key: string,
			from: string,
			person: string,
			pieces: ReadonlyArray<Piece>,
			at: number,
		): void =>
			sql.atomically(() => {
				const id = helperSetId(key)
				if (any(sql, "SELECT 1 FROM bot_helper_sets WHERE id = ?", id)) {
					return
				}
				const { to, depth, chat } = plan(from, person, pieces, at)
				const owner = emailOf(person)
				const name = hosted.get(from)?.name ?? "A bot"
				sql.run(
					"INSERT INTO bot_helper_sets (id, bot, person, chat, asked_at) VALUES (?, ?, ?, ?, ?)",
					id,
					from,
					owner,
					chat,
					at,
				)
				for (const [place, bot] of to.entries()) {
					const piece = pieces[place]
					if (piece === undefined) {
						continue
					}
					const helper = `chat_${shortOf(`${key}:${place}`)}p`
					handoffs.begin({
						chat: helper,
						from,
						to: bot.id,
						person: owner,
						fromChat: chat,
						depth,
						what: piece.what,
						prompt: helperPrompt(name, bot.id === from, pieces.length, piece.what),
						model: piece.model ?? null,
						at,
					})
					sql.run(
						"INSERT INTO bot_helpers (session, helper_set, place) VALUES (?, ?, ?)",
						helper,
						id,
						place,
					)
				}
				beat()
			}),

		/** The helpers started from one chat, the last three sets of them, oldest first: the cards it shows. */
		ofChat: (chat: string): ReadonlyArray<HelperSet> =>
			rows(
				sql,
				Schema.Struct({ id: Schema.String, stopping: Flag }),
				`SELECT id, stop_at IS NOT NULL AS stopping FROM bot_helper_sets
				WHERE chat = ? ORDER BY asked_at DESC, id LIMIT 3`,
				chat,
			)
				.map((set) => ({
					id: set.id,
					stopping: set.stopping === 1,
					helpers: rowsOf(set.id).map(shownOf),
				}))
				.toReversed(),

		/** Its person stops them all: each still at work is stopped by the clock, which then tells the bot. */
		stop: (id: string, actor: Actor): void => {
			personOnly("ChatWithBot", actor)
			if (
				!any(
					sql,
					"SELECT 1 FROM bot_helper_sets WHERE id = ? AND person = ?",
					id,
					emailOf(actor.by),
				)
			) {
				throw refusal("NotFound")
			}
			sql.run(
				"UPDATE bot_helper_sets SET stop_at = ? WHERE id = ? AND stop_at IS NULL AND told_at IS NULL",
				actor.at,
				id,
			)
			beat()
		},

		/** Whether any bot waits for its helpers, and when a person last asked for some to stop. */
		waiting: (): { readonly stopAt: number | null } | null => {
			const [found] = rows(
				sql,
				Schema.Struct({ many: Schema.Int, stopAt: Schema.NullOr(Schema.Int) }),
				"SELECT COUNT(*) AS many, MAX(stop_at) AS stopAt FROM bot_helper_sets WHERE told_at IS NULL",
			)
			return found === undefined || found.many === 0 ? null : { stopAt: found.stopAt }
		},

		/** The helpers whose bot has not been told, for the clock that follows them. */
		open: (take = 20): ReadonlyArray<OpenSet> =>
			rows(
				sql,
				Schema.Struct({
					id: Schema.String,
					bot: Schema.String,
					owner: Schema.String,
					person: Schema.String,
					askedAt: Schema.Int,
					stopAt: Schema.NullOr(Schema.Int),
					run: Schema.NullOr(Schema.String),
				}),
				`SELECT s.id, s.bot, s.person AS owner, COALESCE(NULLIF(p.name, ''), s.person) AS person, s.asked_at AS askedAt, s.stop_at AS stopAt,
					CASE WHEN ${MAY_ACT_NOW("b")} AND c.archived = 0 THEN c.checkfu END AS run
				FROM bot_helper_sets s LEFT JOIN code_sessions c ON c.id = s.chat
				LEFT JOIN bots b ON b.id = s.bot LEFT JOIN people p ON p.email = s.person
				WHERE s.told_at IS NULL ORDER BY s.asked_at, s.id LIMIT ?`,
				take,
			).map((set) => ({
				...set,
				helpers: rowsOf(set.id).map((row) => ({
					...shownOf(row),
					run: row.run,
					failure: row.failure,
					archived: row.archived === 1,
					atRest: row.standing === "idle",
				})),
			})),

		/**
		 * A helper that has no run yet is to be stopped: it never starts. One being started just now is
		 * left until it has a run, or could not start.
		 */
		neverStarts: (chat: string): void =>
			sql.atomically(() => {
				sql.run(
					`UPDATE code_sessions SET failure = 'It was stopped before it started.', away_at = NULL
					WHERE id = ? AND checkfu IS NULL AND starting IS NULL AND (failure IS NULL OR away_at IS NOT NULL)`,
					chat,
				)
				if (
					any(
						sql,
						"SELECT 1 FROM code_sessions WHERE id = ? AND failure IS NOT NULL AND away_at IS NULL",
						chat,
					)
				) {
					ended(chat, { _tag: "Stopped", said: null })
				}
			}),

		/**
		 * The bot was told what its helpers said, in its chat (`woke`), or never will be. A chat it was
		 * told in waits for its answer, for its person's inbox.
		 */
		told: (id: string, woke: boolean, at: number): void =>
			sql.atomically(() => {
				if (!any(sql, "SELECT 1 FROM bot_helper_sets WHERE id = ? AND told_at IS NULL", id)) {
					return
				}
				sql.run("UPDATE bot_helper_sets SET told_at = ? WHERE id = ?", at, id)
				if (woke) {
					sql.run(
						`UPDATE code_sessions SET woken_at = ?1, updated_at = ?1
						WHERE id = (SELECT chat FROM bot_helper_sets WHERE id = ?2)`,
						at,
						id,
					)
				}
				beat()
			}),
	}
}
