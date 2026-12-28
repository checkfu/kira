import { Schema } from "effect"
import { readBy } from "./BotReach.ts"
import { CodeEvent, isAbout, withOneOpening } from "./CodeFeed.ts"
import { lineHolding } from "./DocLine.ts"
import { LIVE_LANES, STAY } from "./HostedBotRows.ts"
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

/** The most messages one read of a conversation gives. */
const PAGE_MESSAGES = 100

/** The events that are words, as the agent service and a machine's feed both name them. */
export const SAID_TYPES = ["user.message", "agent.message"] as const

/**
 * Who may read a conversation under `alias`, the reader named once: any member a coding session,
 * as they may follow it; a chat with a bot only its person, as `HostedBots.readChat` answers it.
 */
export const mayReadConversation = (alias: string, reader = "?") =>
	`(${alias}.bot IS NULL OR (${alias}.owner = ${reader} AND EXISTS (SELECT 1 FROM hosted_bots AS h JOIN bots AS b ON b.id = h.bot WHERE h.bot = ${alias}.bot AND ${readBy(`${alias}.owner`)})))`

/**
 * A conversation under `s` that is kept: not a chat whose bot was deleted for good, or whose
 * person is no longer a member. Their words went with them, and are not read again.
 */
export const KEPT = `(s.bot IS NULL OR (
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

export const SavedWord = Schema.Struct({
	by: Schema.Literals(["person", "agent"]),
	text: Schema.String,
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
	readonly archived?: boolean
	readonly person?: string | undefined
	readonly session?: string | undefined
}

/** Which bot looks among its own conversations, and the one person it had them with. */
interface OwnTalk {
	readonly bot: string
	readonly person: string
}

const OwnRow = Schema.Struct({
	session: Schema.String,
	title: Schema.String,
	by: Schema.Literals(["person", "agent"]),
	id: Schema.Int,
	text: Schema.String,
	at: Schema.Int,
	outside: Schema.Int,
})

/** A place in a conversation's kept words: a message, and how far into it. */
const PLACE = /^(\d{1,15}):(\d{1,6})$/u

/**
 * A bot's own conversations with one person, under `s`, as it may look them up: two binds, the bot
 * and the person. Not a side question's, which its conversations never hear of.
 */
const OWN = `s.bot = ? AND s.owner = ? AND s.aside_of IS NULL AND ${KEPT}`

/**
 * Whether words from outside may be in a conversation of a bot's, under `s`: it was handed some on
 * a day of the conversation, or held a tool that brings them, since dropped or not. By day and not
 * by conversation, as marks are kept, so it may say yes for one that heard none.
 */
export const MAY_HOLD_OUTSIDE = `(EXISTS (SELECT 1 FROM session_marks AS k WHERE k.bot = s.bot
		AND k.day BETWEEN strftime('%Y-%m-%d', s.created_at / 1000, 'unixepoch') AND strftime('%Y-%m-%d', s.updated_at / 1000, 'unixepoch'))
	OR EXISTS (SELECT 1 FROM connections AS c WHERE c.owner = s.bot AND c.brings_outside = 1 AND c.created_at <= s.updated_at)
	OR EXISTS (SELECT 1 FROM bot_programs AS p WHERE p.bot = s.bot AND p.created_at <= s.updated_at))`

/** At a UTF-16 limit keep both halves of a character for the next page. */
const wholeSlice = (text: string, start: number, length: number) =>
	text.slice(start, start + length).replace(/[\uD800-\uDBFF]$/u, "")

const EventRow = Schema.Struct({ seq: Schema.Int, payload: Schema.fromJsonString(CodeEvent) })

export const makeSaid = (sql: Sql) => {
	const forget = (where: string, bind: string) => {
		const theirs = `SELECT id FROM code_sessions WHERE bot IS NOT NULL AND ${where} = ?`
		sql.run(`DELETE FROM said WHERE session IN (${theirs})`, bind)
	}
	return {
		ofCodeTurn: (session: string, turn: string) =>
			rows(
				sql,
				SavedWord,
				`SELECT w."by", w.text FROM said AS w JOIN code_sessions AS s ON s.id = w.session
				WHERE w.session = ? AND w.turn = ? AND s.bot IS NULL ORDER BY w.id`,
				session,
				turn,
			),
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
				const said: Array<
					readonly [seq: number, by: string, turn: string | null, text: string, at: number]
				> = []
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
					const text = wholeSlice(event.text.trim(), 0, SAID_MESSAGE_MOST)
					// comments on its changes are people's words, though kira put them together
					const ofKira = (event.kira ?? null) !== null && event.kira?.kind !== "comments"
					if (text === "" || (person && ofKira)) {
						continue
					}
					if (due.after !== null && event.seq <= due.after) {
						continue
					}
					const at = Date.parse(event.at)
					said.push([
						event.seq,
						person ? "person" : "agent",
						turn,
						text,
						Number.isNaN(at) ? due.moved : at,
					])
				}
				// a long conversation read for the first time holds far more than is kept: what would go
				// again at once is not written, as each word written is put in the search's index too
				let size = 0
				const from = said.findLastIndex(([, , , text]) => {
					// counted as the database's length() counts below, an emoji as one
					size += Array.from(text).length
					return size > SAID_IN_ONE_MOST
				})
				for (const line of said.slice(from + 1)) {
					sql.run(
						'INSERT OR IGNORE INTO said (session, run, seq, "by", turn, text, at) VALUES (?, ?, ?, ?, ?, ?, ?)',
						due.session,
						due.run,
						...line,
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

		/** A bot's own conversations with this person in which these words were said, the latest first. */
		findOwn: (text: string, take: number, { bot, person }: OwnTalk) => {
			const found = containing(text, "said_words", "w.text", "w.id")
			return found.where.length === 0
				? []
				: rows(
						sql,
						Schema.Struct({ ...OwnRow.fields, latest: Schema.Int }),
						// the other columns are those of the row the newest `id` is on
						`SELECT s.id AS session, s.title, w."by", w.id, w.text, w.at, MAX(w.id) AS latest,
							${MAY_HOLD_OUTSIDE} AS outside
						FROM said AS w JOIN code_sessions AS s ON s.id = w.session
						WHERE ${[...found.where, OWN].join(" AND ")}
						GROUP BY s.id ORDER BY latest DESC LIMIT ?`,
						...found.binds,
						bot,
						person,
						take,
					).map(({ id, text: said, outside, latest: _, ...hit }) => ({
						...hit,
						line: lineHolding(said, text) ?? wholeSlice(said, 0, LINE_MOST),
						place: `${id}:0`,
						outside: outside === 1,
					}))
		},

		/**
		 * What was said in one of a bot's own conversations with this person, oldest first from a
		 * place: `most` characters of it, and the place the rest begins. Undefined for any other
		 * conversation, and for one with no words kept.
		 */
		readOwn: (
			session: string,
			{ bot, person }: OwnTalk,
			most: number,
			from: string | undefined,
		) => {
			const place = from === undefined ? undefined : PLACE.exec(from)
			if (place === null) {
				return undefined
			}
			const id = Number(place?.[1] ?? 0)
			const into = Number(place?.[2] ?? 0)
			const said = rows(
				sql,
				OwnRow,
				`SELECT s.id AS session, s.title, w."by", w.id, w.text, w.at, ${MAY_HOLD_OUTSIDE} AS outside
				FROM said AS w JOIN code_sessions AS s ON s.id = w.session
				WHERE ${OWN} AND s.id = ? AND w.id >= ? ORDER BY w.id LIMIT ?`,
				bot,
				person,
				session,
				id,
				PAGE_MESSAGES + 1,
			)
			const [first] = said
			if (
				first === undefined ||
				(place !== undefined &&
					(first.id !== id ||
						into >= first.text.length ||
						/[\uDC00-\uDFFF]/u.test(first.text.charAt(into))))
			) {
				return undefined
			}
			const lines: Array<Pick<typeof OwnRow.Type, "by" | "at" | "text">> = []
			let room = most
			let next: string | null = null
			for (const { id: message, by, at, text } of said) {
				const start = message === id ? into : 0
				if (room === 0 || lines.length === PAGE_MESSAGES) {
					next = `${message}:${start}`
					break
				}
				const part = wholeSlice(text, start, room)
				if (part !== "") {
					lines.push({ by, at, text: part })
				}
				room -= part.length
				if (start + part.length < text.length) {
					next = `${message}:${start + part.length}`
					break
				}
			}
			return { title: first.title, outside: first.outside === 1, lines, next }
		},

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
			// Rank just the matching ids. Two replies can arrive in the same millisecond.
			return rows(
				sql,
				HitRow,
				`WITH hits AS (
					SELECT w.id, ROW_NUMBER() OVER (PARTITION BY w.session ORDER BY w.at DESC, w.id DESC) AS place
					FROM said AS w JOIN code_sessions AS s ON s.id = w.session
					WHERE ${[
						...found.where,
						mayReadConversation("s"),
						...(within.of === "code" ? ["s.bot IS NULL"] : []),
						...(within.archived === false ? ["s.archived = 0"] : []),
						...only.map(([where]) => where),
					].join(" AND ")}
				)
				SELECT s.id AS session, s.title, s.bot, (SELECT grp FROM (${LIVE_LANES}) WHERE chat = s.id) AS "group",
					s.archived, w."by", w.text, w.turn, w.at,
					(SELECT name FROM hosted_bots WHERE hosted_bots.bot = s.bot) AS name
				FROM hits JOIN said AS w ON w.id = hits.id JOIN code_sessions AS s ON s.id = w.session
				WHERE hits.place = 1 ORDER BY w.at DESC, s.id LIMIT ?`,
				...found.binds,
				reader,
				...only.map(([, bind]) => bind),
				take,
			).map(({ bot, name, text: said, archived, ...hit }) => ({
				...hit,
				bot: bot === null ? null : { id: bot, name: name ?? "" },
				archived: archived === 1,
				line: lineHolding(said, text) ?? wholeSlice(said, 0, LINE_MOST),
			}))
		},
	}
}
