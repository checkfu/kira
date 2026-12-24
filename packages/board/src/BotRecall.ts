import { Schema } from "effect"
import { LIVE } from "./BotNotes.ts"
import { emailOf } from "./People.ts"
import { rows } from "./Sql.ts"
import type { Sql } from "./Sql.ts"

// The notes that bear on what a person just said to a bot, found by its words and told with the
// message (ToldWith.ts), so a bot that does not look still knows them. Its own notes only in its
// person's conversations, never a teammate's; the shared ones, which every bot reads, in any.
//
// A note told once in a conversation is not told there again until it changes or a day has passed:
// each one stays in what the agent reads for as long as the conversation lasts.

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

/** A note told with a message: the whole of a short one, a part of a long one. */
const Recalled = Schema.Struct({
	path: Schema.String,
	shared: Schema.Boolean,
	text: Schema.String,
	/** when the note was last saved, which says whether what was told is what it says now */
	saved: Schema.Int,
})
export type Recalled = typeof Recalled.Type

const FoundRow = Schema.Struct({ path: Schema.String, text: Schema.String, saved: Schema.Int })
const Talk = Schema.Struct({
	bot: Schema.String,
	person: Schema.String,
	owner: Schema.String,
	run: Schema.String,
})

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
				`SELECT s.bot, s.owner AS person, b.owner, COALESCE(s.checkfu, '') AS run
				FROM code_sessions AS s JOIN bots AS b ON b.id = s.bot WHERE s.id = ?`,
				chat,
			)
			if (talk === undefined || words.length === 0) {
				return []
			}
			const { bot, person, owner, run } = talk
			const own = emailOf(person) === emailOf(owner) ? { bot, person: emailOf(owner) } : undefined
			let room = RECALLED_MOST
			return [
				...(own === undefined ? [] : found("bot_note_words", words, chat, run, now, own)),
				...found("shared_note_words", words, chat, run, now, null),
			].filter((note) => {
				room -= note.path.length + note.text.length
				return room >= 0
			})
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
