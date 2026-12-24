import { Schema } from "effect"
import { CodeEvent, isAbout, withOneOpening } from "./CodeFeed.ts"
import { lineHolding } from "./DocLine.ts"
import { STAY } from "./HostedBotRows.ts"
import { containing } from "./Issues.ts"
import { rows } from "./Sql.ts"
import type { Sql } from "./Sql.ts"

// What people and agents said in coding sessions and in chats with bots, kept here so a search
// finds it. A session on a person's machine says it to the board itself; a hosted one's words are
// on the agent service, and are read from there each time its agent comes to rest. Only words are
// kept: never a tool's output, nor what kira wrote to an agent.

/** The most of one message that is kept. */
export const SAID_MESSAGE_MOST = 20_000
/** The most kept of one conversation: past it the oldest go. */
export const SAID_IN_ONE_MOST = 100_000
/** How much of a message a hit shows where no one line of it holds the words. */
const LINE_MOST = 200

/** The events that are words, as the agent service and a machine's feed both name them. */
export const SAID_TYPES = ["user.message", "agent.message"] as const

/**
 * Who may read a conversation under `alias`, the reader named once: any member a coding session,
 * as they may follow it; a chat with a bot only its person, as `HostedBots.readChat` answers it.
 */
export const mayReadConversation = (alias: string, reader = "?") =>
	`(${alias}.bot IS NULL OR (${alias}.owner = ${reader} AND EXISTS (SELECT 1 FROM hosted_bots AS h JOIN bots AS b ON b.id = h.bot WHERE h.bot = ${alias}.bot AND (${STAY} <> 'live' OR b.owner = ${alias}.owner OR h.shared = 1))))`

/**
 * A conversation under `s` that is kept: not a chat whose bot was deleted for good, or whose
 * person is no longer a member. Their words went with them, and are not read again.
 */
const KEPT = `(s.bot IS NULL OR (
	EXISTS (SELECT 1 FROM hosted_bots AS h JOIN bots AS b ON b.id = h.bot WHERE h.bot = s.bot AND ${STAY} <> 'gone')
	AND EXISTS (SELECT 1 FROM people WHERE people.email = s.owner AND people.state = 'active')))`

/** A conversation at rest that has said something since it was last read. */
const DueRow = Schema.Struct({
	session: Schema.String,
	/** its run on the agent service; empty for one on a person's machine, whose words are here */
	run: Schema.String,
	/** the place of the newest words kept of this run; null when none are */
	after: Schema.NullOr(Schema.Int),
	/** when its row last moved, as it is read: what moves later makes it due again */
	moved: Schema.Int,
})
export type SaidDue = typeof DueRow.Type

const HitRow = Schema.Struct({
	session: Schema.String,
	title: Schema.String,
	bot: Schema.NullOr(Schema.String),
	name: Schema.NullOr(Schema.String),
	group: Schema.NullOr(Schema.String),
	archived: Schema.Int,
	by: Schema.Literals(["person", "agent"]),
	text: Schema.String,
	turn: Schema.NullOr(Schema.String),
	at: Schema.Int,
})

/** A conversation a search found by what was said in it: the newest words that match. */
export const SaidFound = Schema.Struct({
	session: Schema.String,
	title: Schema.String,
	/** the bot it is with; null for a coding session */
	bot: Schema.NullOr(Schema.Struct({ id: Schema.String, name: Schema.String })),
	/** the group of bots it is one bot's part of */
	group: Schema.NullOr(Schema.String),
	archived: Schema.Boolean,
	by: Schema.Literals(["person", "agent"]),
	line: Schema.String,
	/** the turn it was said in, by the id of the message that opened it, where that is known */
	turn: Schema.NullOr(Schema.String),
	at: Schema.Int,
})
export type SaidFound = typeof SaidFound.Type

/** Which conversations a search looks in: all the reader may read when none is said. */
interface SaidIn {
	/** only coding sessions, or only chats with this bot */
	readonly of?: "code" | { readonly bot: string } | undefined
	readonly person?: string | undefined
	readonly session?: string | undefined
}

const EventRow = Schema.Struct({ seq: Schema.Int, payload: Schema.fromJsonString(CodeEvent) })

export const makeSaid = (sql: Sql) => {
	const forget = (where: string, bind: string) => {
		const theirs = `SELECT id FROM code_sessions WHERE bot IS NOT NULL AND ${where} = ?`
		sql.run(`DELETE FROM said WHERE session IN (${theirs})`, bind)
	}
	return {
		/**
		 * The conversations whose words are to be read, the ones that moved last first; with no agent
		 * service, only those on people's machines.
		 */
		due: (take: number, hosted = true): ReadonlyArray<SaidDue> =>
			rows(
				sql,
				DueRow,
				`SELECT s.id AS session, CASE WHEN s.machine IS NULL THEN s.checkfu ELSE '' END AS run, s.updated_at AS moved,
					(SELECT MAX(seq) FROM said WHERE said.session = s.id AND said.run = CASE WHEN s.machine IS NULL THEN s.checkfu ELSE '' END) AS after
				FROM code_sessions AS s
				WHERE s.updated_at > s.said_at AND (s.machine IS NOT NULL${hosted ? " OR s.checkfu IS NOT NULL" : ""})
					AND COALESCE(s.standing, s.state, '') <> 'working' AND ${KEPT}
				ORDER BY s.updated_at DESC, s.id LIMIT ?`,
				take,
			),

		/** The words of a session on a person's machine, from the turn the newest kept are in. */
		onMachine: ({ session, after }: SaidDue): ReadonlyArray<CodeEvent> =>
			rows(
				sql,
				EventRow,
				`SELECT seq, payload FROM session_events
				WHERE session = ?1 AND type IN (${SAID_TYPES.map((type) => `'${type}'`).join(", ")}) AND seq >= COALESCE(
					(SELECT MAX(seq) FROM session_events WHERE session = ?1 AND type = 'user.message' AND seq <= ?2), 0)
				ORDER BY seq`,
				session,
				after ?? 0,
				// its machine names them from the first again whenever it starts again: here by place
			).map(({ seq, payload }) => ({ ...payload, id: `${session}-${seq}` })),

		/**
		 * Keeps what is new among a conversation's events, oldest first, from the message that opened
		 * the turn of the newest words kept (or from its first). A repeat adds nothing.
		 */
		keep: (due: SaidDue, events: ReadonlyArray<CodeEvent>): void =>
			sql.atomically(() => {
				sql.run("UPDATE code_sessions SET said_at = ? WHERE id = ?", due.moved, due.session)
				// its bot or its person may have gone while it was read
				if (
					rows(
						sql,
						Schema.Struct({ id: Schema.String }),
						`SELECT s.id FROM code_sessions AS s WHERE s.id = ? AND ${KEPT}`,
						due.session,
					).length === 0
				) {
					return
				}
				let turn: string | null = null
				for (const event of due.after === null ? withOneOpening(events) : events) {
					const person = event.type === "user.message"
					if (!person && event.type !== "agent.message") {
						continue
					}
					if (person && isAbout(event)) {
						continue
					}
					if (person) {
						turn = event.id
					}
					const text = event.text.trim().slice(0, SAID_MESSAGE_MOST)
					if (text === "" || (person && (event.kira ?? null) !== null)) {
						continue
					}
					if (due.after !== null && event.seq <= due.after) {
						continue
					}
					const at = Date.parse(event.at)
					sql.run(
						'INSERT OR IGNORE INTO said (session, run, seq, "by", turn, text, at) VALUES (?, ?, ?, ?, ?, ?, ?)',
						due.session,
						due.run,
						event.seq,
						person ? "person" : "agent",
						turn,
						text,
						Number.isNaN(at) ? due.moved : at,
					)
				}
				sql.run(
					`DELETE FROM said WHERE id IN (SELECT id FROM (
						SELECT id, SUM(length(text)) OVER (ORDER BY id DESC) AS total FROM said WHERE session = ?
					) WHERE total > ?)`,
					due.session,
					SAID_IN_ONE_MOST,
				)
			}),

		/** What was said in a deleted bot's conversations goes: the conversations stay on the agent service. */
		forgetBot: (bot: string): void => forget("bot", bot),
		/** What a person who was removed said to bots, and was told, goes. */
		forgetPerson: (person: string): void => forget("owner", person),

		/**
		 * The conversations the reader may open in which these words were said, the one that said
		 * them last first: each once, by the newest of its words that match.
		 */
		find: (
			text: string,
			take: number,
			reader: string,
			within: SaidIn = {},
		): ReadonlyArray<SaidFound> => {
			const found = containing(text, "said_words", "w.text", "w.id")
			if (found.where.length === 0) {
				return []
			}
			const only: ReadonlyArray<readonly [string, string]> = [
				...(typeof within.of === "object" ? [["s.bot = ?", within.of.bot] as const] : []),
				...(within.person === undefined ? [] : [["s.owner = ?", within.person] as const]),
				...(within.session === undefined ? [] : [["s.id = ?", within.session] as const]),
			]
			// the other columns are those of the row the newest `at` is on
			return rows(
				sql,
				HitRow,
				`SELECT s.id AS session, s.title, s.bot, s.grp AS "group", s.archived, w."by", w.text, w.turn, MAX(w.at) AS at,
					(SELECT name FROM hosted_bots WHERE hosted_bots.bot = s.bot) AS name
				FROM said AS w JOIN code_sessions AS s ON s.id = w.session
				WHERE ${[
					...found.where,
					mayReadConversation("s"),
					...(within.of === "code" ? ["s.bot IS NULL"] : []),
					...only.map(([where]) => where),
				].join(" AND ")}
				GROUP BY s.id ORDER BY MAX(w.at) DESC, s.id LIMIT ?`,
				...found.binds,
				reader,
				...only.map(([, bind]) => bind),
				take,
			).map(({ bot, name, text: said, archived, ...hit }) => ({
				...hit,
				bot: bot === null ? null : { id: bot, name: name ?? "" },
				archived: archived === 1,
				line: lineHolding(said, text) ?? said.slice(0, LINE_MOST),
			}))
		},
	}
}
