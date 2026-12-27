import { Schema } from "effect"
import { LIVE } from "./BotNotes.ts"
import type { Recalled } from "./HostedBotTypes.ts"
import { emailOf } from "./People.ts"
import { Flag, rows } from "./Sql.ts"
import type { Sql } from "./Sql.ts"

// The notes that bear on what a person just said to a bot, found by its words and told with the
// message (ToldWith.ts), so a bot that does not look still knows them. Its own notes only in its
// person's own conversations, never a teammate's nor one that somebody else woke; the shared ones,
// which every bot reads, in any.
//
// A note told once in a conversation is not told there again until it changes or a day has passed:
// each one stays in what the agent reads for as long as the conversation lasts. For the same reason
// a conversation is told of each note its person changed or dropped since it last heard: what the
// agent read of it before, or wrote itself, is still there and no longer holds.

/** The most notes told with one message, of the bot's own and of the shared. */
const OWN_MOST = 5
const SHARED_MOST = 3
/** RECALLED_MOST: the most characters of notes told with one message. */
export const RECALLED_MOST = 4000
/** A note up to this long is told whole; of a longer one, the part that holds the most of the words. */
const WHOLE_MOST = 600
const PART_MOST = 800
/** The most of a message's words looked for: its longest, which say most of what it is about. */
const WORDS_MOST = 24
/** The most notes told as changed with one message: the rest go with the next. */
const CHANGED_MOST = 10
/** How long a note told stays told, unless it changes: a long conversation drops what it read long ago. */
const TOLD_FOR = 24 * 60 * 60_000

/** Words that say nothing of what a message is about. */
const COMMON = new Set(
	`about after again all also and any are because been before being but can could did does doing done
	down each else every few for from get give going had has have her here him his how into its just know
	let like make many may maybe me might more most much must need not now off one only other our out over
	own per please put really said same say see she should some still such sure take tell than thank thanks
	that the their them then there these they thing things think this those through today too under until
	very want was way well were what when where which while who why will with would yes yet you your`.split(
		/\s+/u,
	),
)

/** What a message is about: its words, each once, but for the common ones. */
const wordsOf = (text: string): ReadonlyArray<string> =>
	[...new Set(text.toLowerCase().match(/[\p{L}\p{N}]{3,}/gu))]
		.filter((word) => !COMMON.has(word))
		.toSorted((a, b) => b.length - a.length)
		.slice(0, WORDS_MOST)

const FoundRow = Schema.Struct({ path: Schema.String, text: Schema.String, saved: Schema.Int })
const Talk = Schema.Struct({
	bot: Schema.String,
	person: Schema.String,
	owner: Schema.String,
	run: Schema.String,
	personal: Flag,
})
const Heard = Schema.Struct({
	bot: Schema.String,
	person: Schema.String,
	owner: Schema.String,
	personal: Flag,
	createdAt: Schema.Int,
	/** the newest change of the bot's notes it has heard of (bot_note_history.seq) */
	seq: Schema.NullOr(Schema.Int),
})
const ChangedRow = Schema.Struct({
	path: Schema.String,
	/** what it says now; null for one that is dropped */
	text: Schema.NullOr(Schema.String),
	saved: Schema.NullOr(Schema.Int),
	/** its newest change */
	seq: Schema.Int,
})
/** What a conversation has not heard of its bot's notes: what its person changed, and up to where. */
export interface NotesChanged {
	readonly notes: ReadonlyArray<typeof ChangedRow.Type>
	readonly upto: number
}

export const makeBotRecall = (sql: Sql) => {
	/** The notes of one index that hold the words, best first, but for those this run has been told. */
	const found = (
		index: "bot_note_words" | "shared_note_words",
		words: ReadonlyArray<string>,
		chat: string,
		run: string,
		now: number,
		own: { readonly bot: string; readonly person: string } | null,
	) => {
		const table = own === null ? "shared_notes" : "bot_notes"
		return rows(
			sql,
			FoundRow,
			`SELECT n.path, n.updated_at AS saved,
				CASE WHEN length(n.text) <= ${WHOLE_MOST} THEN n.text
					ELSE substr(snippet(${index}, 1, '', '', ' … ', 64), 1, ${PART_MOST}) END AS text
			FROM ${index} JOIN ${table} AS n ON n.rowid = ${index}.rowid
			WHERE ${index} MATCH ? AND NOT EXISTS (
				SELECT 1 FROM bot_recalled AS r WHERE r.chat = ? AND r.run = ? AND r.shared = ?
					AND r.path = n.path AND r.saved = n.updated_at AND r.at > ?)
				AND ${own === null ? "n.archived = 0 AND n.path <> 'rules.md'" : `n.bot = ? AND n.person = ? AND ${LIVE}`}
			ORDER BY bm25(${index}), n.path LIMIT ?`,
			words.map((word) => `"${word}"`).join(" OR "),
			chat,
			run,
			own === null ? 1 : 0,
			now - TOLD_FOR,
			...(own === null ? [] : [own.bot, own.person, now]),
			own === null ? SHARED_MOST : OWN_MOST,
		).map((note): Recalled => ({ ...note, shared: own === null }))
	}
	return {
		/**
		 * The notes to tell with a message of these words to a bot's conversation, the most fitting
		 * first; none for a coding session. `run` is its session on the agent service, null for one
		 * about to start.
		 */
		toTell: (chat: string, text: string, now: number): ReadonlyArray<Recalled> => {
			const words = wordsOf(text)
			const [talk] = rows(
				sql,
				Talk,
				`SELECT s.bot, s.owner AS person, b.owner, COALESCE(s.checkfu, '') AS run, s.personal
				FROM code_sessions AS s JOIN bots AS b ON b.id = s.bot WHERE s.id = ?`,
				chat,
			)
			if (talk === undefined || words.length === 0) {
				return []
			}
			const { bot, person, owner, run, personal } = talk
			const own =
				personal === 1 && emailOf(person) === emailOf(owner)
					? { bot, person: emailOf(owner) }
					: undefined
			let room = RECALLED_MOST
			return [
				...(own === undefined ? [] : found("bot_note_words", words, chat, run, now, own)),
				...found("shared_note_words", words, chat, run, now, null),
			].filter((note) => {
				room -= note.path.length + note.text.length
				return room >= 0
			})
		},

		/**
		 * The notes its person changed or dropped since this conversation last heard, the oldest first;
		 * null when there is nothing to keep of it. Not one they only added, which is told when a
		 * message is about it, and never in a teammate's conversation nor one that somebody else woke.
		 */
		changedFor: (chat: string, now: number): NotesChanged | null => {
			const [heard] = rows(
				sql,
				Heard,
				`SELECT s.bot, s.owner AS person, b.owner, s.personal, s.created_at AS createdAt, t.seq
				FROM code_sessions AS s JOIN bots AS b ON b.id = s.bot
				LEFT JOIN bot_note_tells AS t ON t.session = s.id WHERE s.id = ?`,
				chat,
			)
			if (
				heard === undefined ||
				heard.personal === 0 ||
				emailOf(heard.person) !== emailOf(heard.owner)
			) {
				return null
			}
			const { bot, createdAt, seq } = heard
			const person = emailOf(heard.owner)
			const newest =
				rows(
					sql,
					Schema.Struct({ seq: Schema.NullOr(Schema.Int) }),
					"SELECT MAX(seq) AS seq FROM bot_note_history WHERE bot = ? AND person = ?",
					bot,
					person,
				)[0]?.seq ?? 0
			if (seq === newest) {
				return null
			}
			const notes = rows(
				sql,
				ChangedRow,
				`SELECT w.path, w.last AS seq, n.updated_at AS saved,
					CASE WHEN length(n.text) <= ${WHOLE_MOST} THEN n.text ELSE substr(n.text, 1, ${PART_MOST}) || ' …' END AS text
				FROM (SELECT path, MIN(seq) AS first, MAX(seq) AS last FROM bot_note_history
						WHERE bot = ? AND person = ? AND seq > ?${seq === null ? " AND at > ?" : ""} GROUP BY path) AS w
					JOIN bot_note_history AS f ON f.seq = w.first
					JOIN bot_note_history AS l ON l.seq = w.last
					LEFT JOIN bot_notes AS n ON n.bot = l.bot AND n.person = l.person AND n.path = l.path AND ${LIVE}
				WHERE l.kind IN ('person', 'undo') AND NOT (f.kind = 'person' AND f.was IS NULL)
				ORDER BY w.last LIMIT ${CHANGED_MOST}`,
				bot,
				person,
				seq ?? 0,
				...(seq === null ? [createdAt] : []),
				now,
			)
			return { notes, upto: notes.length < CHANGED_MOST ? newest : (notes.at(-1)?.seq ?? newest) }
		},

		/** These went with a message the agent service took: the conversation has heard of them. */
		changedTold: (chat: string, { upto }: NotesChanged): void => {
			sql.run(
				`INSERT INTO bot_note_tells (session, seq) VALUES (?, ?)
				ON CONFLICT (session) DO UPDATE SET seq = excluded.seq`,
				chat,
				upto,
			)
		},

		/** These went with a message the agent service took: they are not told there again for a while. */
		told: (chat: string, notes: ReadonlyArray<Recalled>, now: number): void => {
			for (const { path, shared, saved } of notes) {
				sql.run(
					`INSERT OR REPLACE INTO bot_recalled (chat, shared, path, run, saved, at)
					SELECT id, ?, ?, COALESCE(checkfu, ''), ?, ? FROM code_sessions WHERE id = ?`,
					shared ? 1 : 0,
					path,
					saved,
					now,
					chat,
				)
			}
			if (notes.length > 0) {
				sql.run("DELETE FROM bot_recalled WHERE at <= ?", now - TOLD_FOR)
			}
		},
	}
}
