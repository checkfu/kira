import { Effect, Schema } from "effect"
import { digestOf } from "./Docs.ts"
import { emailOf } from "./People.ts"
import { refusal } from "./Refused.ts"
import { any, rows } from "./Sql.ts"
import type { Sql } from "./Sql.ts"
import type { OutsideWhy } from "./Bots.ts"
import type { Actor } from "./Values.ts"

// What a bot keeps from one conversation to the next: notes, each with a path, private to the bot
// and its person. Nobody else reads them: not other members, not their bots, not the owner's other
// bots, and not a teammate's conversation with a shared bot, which neither reads nor writes any.
//
// A note's changes are not lines in `changes`, which many readers see (activity, search, webhooks):
// each is a line of its own history here, which only its person reads. Each can be undone, and
// says who made it: the person, or the bot acting for them.
//
// A note may have a last day (`until`), which the bot gives it. After that day, by the clock of UTC,
// it has lapsed: the bot is not given it, and its person still sees it, to keep or to drop. What a
// person saves or undoes has no last day.

/** NOTES_MOST: the most notes a bot keeps for one person. */
export const NOTES_MOST = 1000
/** NOTE_TEXT_MOST: the longest a note is, in characters. */
export const NOTE_TEXT_MOST = 100_000
/** NOTE_PATH_MOST: the longest a note's path is. */
const NOTE_PATH_MOST = 120
/** HISTORY_SHOWN: the latest changes a person is shown of one note, or of all. */
const HISTORY_SHOWN = 50
/** CHANGE_TEXT_SHOWN: how much of each text a list of changes gives, in characters. */
const CHANGE_TEXT_SHOWN = 1000
/** LINE_FROM: where in a note its first line is looked for, so a list never reads a thousand whole. */
const LINE_FROM = 2000
/** WHOAMI_NOTES: the most notes a bot's whoami lists; the rest it finds with `Recall`. */
const WHOAMI_NOTES = 100
/** The note old connected agents' memory doc becomes, and the one whoami still gives whole as `memory`. */
export const MEMORY_NOTE = "memory.md"

/** LEARNED: the folder for what was learned about a note that has a last day. */
const LEARNED = "learned/"

/** What a note's path may be: words, digits and ./-, in folders; never `..`, a leading slash or a blank. */
const PATH = /^[A-Za-z0-9][A-Za-z0-9 ._-]*(?:\/[A-Za-z0-9][A-Za-z0-9 ._-]*)*$/u

export const NotePath = Schema.String.check(
	Schema.makeFilter((path) =>
		path.length <= NOTE_PATH_MOST && PATH.test(path) && !path.includes("..")
			? undefined
			: `A note's path is ${NOTE_PATH_MOST} characters or fewer: words, digits, spaces and . _ -, in folders with /, such as people/ada.md`,
	),
)

export const NOTE_QUERY_MOST = 80
export const NoteQuery = Schema.String.check(
	Schema.isMaxLength(NOTE_QUERY_MOST),
	Schema.isPattern(/\S/u),
)
const NoteMatch = Schema.Struct({ path: Schema.String, excerpt: Schema.String })
const HITS = 10
export const NoteMatches = Schema.Struct({
	hits: Schema.Array(NoteMatch),
	truncated: Schema.Boolean,
})

/** What a list of notes shows: the path, its first line and size, and when it was last saved. */
export const NoteLine = Schema.Struct({
	path: Schema.String,
	first: Schema.String,
	size: Schema.Int,
	at: Schema.Int,
	/** who saved it last: a person's email, or the bot's id */
	by: Schema.String,
	/** its last day, "2027-03-31"; null for a note that stays */
	until: Schema.NullOr(Schema.String).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
})
export type NoteLine = typeof NoteLine.Type

export const Note = Schema.Struct({
	...NoteLine.fields,
	text: Schema.String,
	/** names the text as it is now: a save sends it back, and is refused if the note moved on */
	base: Schema.String,
})
export type Note = typeof Note.Type

export const NoteChange = Schema.Struct({
	seq: Schema.Int,
	path: Schema.String,
	/** the text before, and after: null for no note */
	was: Schema.NullOr(Schema.String),
	now: Schema.NullOr(Schema.String),
	by: Schema.String,
	kind: Schema.Literals(["bot", "person", "undo", "moved", "capture"]),
	at: Schema.Int,
	/** the change this one undid */
	undoes: Schema.NullOr(Schema.Int),
	/** whether it is the newest of its note, which is the one that can be undone */
	latest: Schema.Boolean,
})
export type NoteChange = typeof NoteChange.Type

const NoteRow = Schema.Struct({
	path: Schema.String,
	text: Schema.String,
	by: Schema.String,
	at: Schema.Int,
	until: Schema.NullOr(Schema.String),
})
/** What `NoteRow` is read from. */
const NOTE = "path, text, by, updated_at AS at, until"
/** A note as a list reads it: its beginning, and how long it is. */
const BeginningRow = Schema.Struct({ ...NoteRow.fields, size: Schema.Int })
const BEGINNING = `path, substr(text, 1, ${LINE_FROM}) AS text, length(text) AS size, by, updated_at AS at, until`
/** Of a note, at a time: that it has not lapsed. */
export const LIVE = "(until IS NULL OR until >= date(? / 1000, 'unixepoch'))"
const ChangeRow = Schema.Struct({
	seq: Schema.Int,
	path: Schema.String,
	was: Schema.NullOr(Schema.String),
	now: Schema.NullOr(Schema.String),
	by: Schema.String,
	kind: Schema.Literals(["bot", "person", "undo", "moved", "capture"]),
	at: Schema.Int,
	undoes: Schema.NullOr(Schema.Int),
})

/** A note's first line, as a list shows it: without the marks of a heading or a list. */
export const firstLineOf = (text: string): string => {
	const line =
		text
			.split("\n")
			.map((each) => each.replace(/^[\s#>*\-+]+/u, "").trim())
			.find((each) => each !== "") ?? ""
	return line.length > 120 ? `${line.slice(0, 119)}…` : line
}

const lineOf = (row: typeof NoteRow.Type & { readonly size?: number }): NoteLine => ({
	path: row.path,
	first: firstLineOf(row.text),
	size: row.size ?? row.text.length,
	at: row.at,
	by: row.by,
	until: row.until,
})

/** What a bot's notes are said to be, in a refusal, so a bot does not tell its person they were kept. */
export const NOT_KEPT =
	"Nothing was kept: you read words from outside today, so you save no notes until tomorrow."

/**
 * Why a bot outside keeps no notes, by what makes it outside: only a day's reading passes with the
 * day (KIR-1393). `did` is what was not done: "kept" or "dropped".
 */
const notesRefused = (why: OutsideWhy, did: "kept" | "dropped"): string => {
	switch (why) {
		case "untrusted":
			return `Nothing was ${did}: your person hasn't trusted you, so you keep no notes. They can trust you in Bots, Connected.`
		case "holdsTool":
			return `Nothing was ${did}: you hold a tool that brings in words from outside, so you keep no notes while you hold it.`
		case "read":
			return did === "kept"
				? NOT_KEPT
				: "Nothing was dropped: you read words from outside today, so you change no notes until tomorrow."
	}
}

/** A bot acting for its owner. */
interface BotFor {
	readonly bot: string
	readonly person: string
}

/** What a bot reads of its notes: the newest ones' lines, how many there are, and its memory whole. */
interface NotesRead {
	readonly notes: ReadonlyArray<NoteLine>
	readonly all: number
	readonly memory: Note | null
}

export const makeBotNotes = (
	sql: Sql,
	/** a bot's owner, or undefined for none */
	ownerOf: (bot: string) => string | undefined,
	/** what makes a bot's session outside, for its person, at a time */
	outsideWhy: (bot: string, person: string, at: number) => OutsideWhy,
	/** moves the pulse, for a note has no line in the workspace's history */
	beat: () => void,
) => {
	/** The person whose notes these are: a bot's owner, nobody else. */
	const ownerOnly = (bot: string, person: string): string => {
		const owner = ownerOf(bot)
		if (owner === undefined || emailOf(owner) !== emailOf(person)) {
			throw refusal("NotFound", "There are no notes here.")
		}
		return emailOf(owner)
	}
	const rowOf = (bot: string, person: string, path: string) =>
		rows(
			sql,
			NoteRow,
			`SELECT ${NOTE} FROM bot_notes WHERE bot = ? AND person = ? AND path = ?`,
			bot,
			person,
			path,
		)[0]
	/** The note the bot reads at a path, which one that lapsed is not. */
	const liveOf = ({ bot, person }: BotFor, path: string, at: number) =>
		rows(
			sql,
			NoteRow,
			`SELECT ${NOTE} FROM bot_notes WHERE bot = ? AND person = ? AND path = ? AND ${LIVE}`,
			bot,
			person,
			path,
			at,
		)[0]
	/** How many notes there are, the lapsed ones too; with `at`, how many have not lapsed by then. */
	const count = (bot: string, person: string, at?: number) =>
		rows(
			sql,
			Schema.Struct({ n: Schema.Int }),
			`SELECT COUNT(*) AS n FROM bot_notes WHERE bot = ? AND person = ?${at === undefined ? "" : ` AND ${LIVE}`}`,
			bot,
			person,
			...(at === undefined ? [] : [at]),
		)[0]?.n ?? 0
	const latestOf = (bot: string, person: string, path: string) =>
		rows(
			sql,
			Schema.Struct({ seq: Schema.Int, at: Schema.Int, kind: NoteChange.fields.kind }),
			`SELECT seq, at, kind FROM bot_note_history WHERE bot = ? AND person = ? AND path = ?
			ORDER BY seq DESC LIMIT 1`,
			bot,
			person,
			path,
		)[0]
	const latestSeq = (bot: string, person: string, path: string) =>
		latestOf(bot, person, path)?.seq ?? null
	/** When its person last changed or dropped the note at a path, where nothing changed it since. */
	const personsAt = (bot: string, person: string, path: string): number | undefined => {
		const latest = latestOf(bot, person, path)
		return latest?.kind === "person" || latest?.kind === "undo" ? latest.at : undefined
	}
	/** Whether its person took these words out of a note, or dropped the note they were in. */
	const tookOut = (bot: string, person: string, words: string): boolean =>
		any(
			sql,
			`SELECT 1 FROM bot_note_history WHERE bot = ? AND person = ? AND kind IN ('person', 'undo')
				AND instr(was, ?) > 0 AND instr(COALESCE(now, ''), ?) = 0 LIMIT 1`,
			bot,
			person,
			words,
			words,
		)

	/** Sets a note to a text, or none, in one step with its line of history. */
	const set = (
		bot: string,
		person: string,
		path: string,
		text: string | null,
		by: string,
		kind: typeof ChangeRow.Type.kind,
		at: number,
		undoes: number | null = null,
		until: string | null = null,
	) => {
		const had = rowOf(bot, person, path)
		if ((had?.text ?? null) === text) {
			// its last day alone is no change of what it says, so no line of its history
			if (had !== undefined && had.until !== until) {
				sql.run(
					"UPDATE bot_notes SET until = ?, updated_at = ? WHERE bot = ? AND person = ? AND path = ?",
					until,
					at,
					bot,
					person,
					path,
				)
				beat()
			}
			return
		}
		if (text === null) {
			sql.run("DELETE FROM bot_notes WHERE bot = ? AND person = ? AND path = ?", bot, person, path)
		} else if (had === undefined) {
			sql.run(
				"INSERT INTO bot_notes (bot, person, path, text, by, created_at, updated_at, until) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
				bot,
				person,
				path,
				text,
				by,
				at,
				at,
				until,
			)
		} else {
			sql.run(
				"UPDATE bot_notes SET text = ?, by = ?, updated_at = ?, until = ? WHERE bot = ? AND person = ? AND path = ?",
				text,
				by,
				at,
				until,
				bot,
				person,
				path,
			)
		}
		sql.run(
			`INSERT INTO bot_note_history (bot, person, path, was, now, by, kind, at, undoes, was_until)
			VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
			bot,
			person,
			path,
			had?.text ?? null,
			text,
			by,
			kind,
			at,
			undoes,
			had?.until ?? null,
		)
		beat()
	}

	/** The checks a text and a path pass to be kept. */
	const kept = (bot: string, person: string, path: string, text: string) => {
		if (text.trim() === "") {
			throw refusal("BadInput", "A note says something: to drop one, forget it.")
		}
		if (text.length > NOTE_TEXT_MOST) {
			throw refusal(
				"BadInput",
				`A note is ${NOTE_TEXT_MOST.toLocaleString("en")} characters at most: split it into notes.`,
			)
		}
		if (rowOf(bot, person, path) === undefined && count(bot, person) >= NOTES_MOST) {
			throw refusal(
				"TooMany",
				`A bot keeps ${NOTES_MOST.toLocaleString("en")} notes at most: forget one first. Those past their last day count until your person drops them.`,
			)
		}
	}

	const dayAt = (at: number): string =>
		rows(
			sql,
			Schema.Struct({ day: Schema.String }),
			"SELECT date(? / 1000, 'unixepoch') AS day",
			at,
		)[0]?.day ?? ""

	/** Whether this actor is the bot itself, acting for its owner: not for a teammate. */
	const botFor = (actor: Actor): BotFor => {
		const owner = ownerOf(actor.by)
		if (actor.kind !== "agent" || owner === undefined) {
			throw refusal("NotFound", "There are no notes here.")
		}
		if (actor.for !== null && emailOf(actor.for) !== emailOf(owner)) {
			throw refusal(
				"NotYours",
				"A shared bot's notes are its person's: it keeps none for you, and reads none of theirs.",
			)
		}
		if (actor.bare === true) {
			throw refusal(
				"NotYours",
				"Somebody else than your person woke you here: you work without the notes you keep for them.",
			)
		}
		return { bot: actor.by, person: emailOf(owner) }
	}

	// Materialize only offsets in the owner's first thousand paths. Read excerpts for the best
	// matches, at most 128 Unicode code points (512 UTF-8 bytes) each.
	// With `at`, for the bot, those lapsed by then are left out.
	const search = ({ bot, person }: BotFor, query: string, at?: number): typeof NoteMatches.Type => {
		const matches = rows(
			sql,
			NoteMatch,
			`WITH offsets AS MATERIALIZED (
				SELECT path, updated_at, instr(lower(path), lower(?)) AS in_path,
					instr(lower(text), lower(?)) AS in_text
				FROM bot_notes WHERE bot = ? AND person = ?${at === undefined ? "" : ` AND ${LIVE}`}
				ORDER BY path LIMIT ?
			), best AS (
				SELECT * FROM offsets WHERE in_path > 0 OR in_text > 0
				ORDER BY in_path > 0 DESC, updated_at DESC, path LIMIT ?
			)
			SELECT best.path, substr(note.text, max(1, in_text - 24), 128) AS excerpt
			FROM best JOIN bot_notes AS note ON note.bot = ? AND note.person = ? AND note.path = best.path
			ORDER BY in_path > 0 DESC, best.updated_at DESC, best.path`,
			query,
			query,
			bot,
			person,
			...(at === undefined ? [] : [at]),
			NOTES_MOST,
			HITS + 1,
			bot,
			person,
		)
		return { hits: matches.slice(0, HITS), truncated: matches.length > HITS }
	}
	return {
		ownerFor: (actor: Actor) => botFor(actor).person,
		search: (bot: string, person: string, query: string) =>
			search({ bot, person: ownerOnly(bot, person) }, query),
		searchForBot: (query: string, actor: Actor) => search(botFor(actor), query, actor.at),
		/** A bot's notes for its owner, oldest path first: for the bot itself, or the owner. */
		list: (bot: string, person: string): ReadonlyArray<NoteLine> => {
			const owner = ownerOnly(bot, person)
			return rows(
				sql,
				BeginningRow,
				`SELECT ${BEGINNING} FROM bot_notes WHERE bot = ? AND person = ? ORDER BY path`,
				bot,
				owner,
			).map(lineOf)
		},

		/** One note, whole, or undefined when there is none at that path. */
		get: (bot: string, person: string, path: string): Note | undefined => {
			const owner = ownerOnly(bot, person)
			const found = rowOf(bot, owner, path)
			return found === undefined
				? undefined
				: { ...lineOf(found), text: found.text, base: digestOf(found.text) }
		},

		/** How many notes a bot keeps for its owner. */
		count: (bot: string, person: string): number => count(bot, ownerOnly(bot, person)),

		/**
		 * The person saves a note: a new one (base ""), or a new text for one they read (its base).
		 * A note the bot changed since is not overwritten: they read it again.
		 */
		save: (bot: string, path: string, text: string, base: string, actor: Actor): Note => {
			const person = ownerOnly(bot, actor.by)
			Schema.decodeSync(NotePath)(path)
			const had = rowOf(bot, person, path)
			if (had?.text === text && had.until === null) {
				// it says so already: saved before, and the answer lost, it is no one else's change. One
				// with a last day is saved: that is how its person makes it stay
				return { ...lineOf(had), text, base: digestOf(text) }
			}
			if ((had === undefined ? "" : digestOf(had.text)) !== base) {
				throw refusal("Changed")
			}
			kept(bot, person, path, text)
			sql.atomically(() => set(bot, person, path, text, person, "person", actor.at))
			const saved = rowOf(bot, person, path)
			if (saved === undefined) {
				throw refusal("NotFound")
			}
			return { ...lineOf(saved), text: saved.text, base: digestOf(saved.text) }
		},

		/** The person drops a note. Its text stays in history, until nothing can undo it. */
		drop: (bot: string, path: string, actor: Actor): void => {
			const person = ownerOnly(bot, actor.by)
			sql.atomically(() => {
				if (rowOf(bot, person, path) === undefined) {
					throw refusal("NotFound", "There's no such note.")
				}
				set(bot, person, path, null, person, "person", actor.at)
			})
		},

		/**
		 * The bot keeps a note for its owner. Refused while it is outside (`notesRefused`), or for a
		 * teammate. The same text again is nothing. `until` is its last day, none for one that stays.
		 * What its person wrote or dropped last is replaced only over `base`, the note as it is now
		 * ("" for none): a conversation that read it before would put the old words back.
		 */
		remember: (
			path: string,
			text: string,
			actor: Actor,
			until: string | null = null,
			base?: string,
		): void => {
			const { bot, person } = botFor(actor)
			if (actor.outside === true) {
				throw refusal("NotAllowedHere", notesRefused(outsideWhy(bot, person, actor.at), "kept"))
			}
			Schema.decodeSync(NotePath)(path)
			if (until !== null && path === MEMORY_NOTE) {
				throw refusal(
					"BadInput",
					`${MEMORY_NOTE} has no last day: keep what ends in a note of its own.`,
				)
			}
			if (until !== null && until < dayAt(actor.at)) {
				throw refusal("BadInput", `That day is past: today is ${dayAt(actor.at)}, in UTC.`)
			}
			sql.atomically(() => {
				const had = rowOf(bot, person, path)
				if (
					had?.text !== text &&
					base !== (had === undefined ? "" : digestOf(had.text)) &&
					(base !== undefined || personsAt(bot, person, path) !== undefined)
				) {
					throw refusal(
						"Changed",
						had === undefined
							? "Nothing was kept: there is no note there now, and your person may have dropped it. Keep it again only if they ask for it, with an empty base."
							: "Nothing was kept: the note may not be as you read it, for your person can change it. Recall gives it whole, with its base: write it from there, with that base.",
					)
				}
				kept(bot, person, path, text)
				set(bot, person, path, text, bot, "bot", actor.at, null, until)
			})
		},

		/**
		 * The bot keeps a text as its memory note, as a connected agent that writes its old memory doc
		 * does: `base` is what it read of it.
		 */
		rememberOver: (text: string, base: string, actor: Actor): void => {
			const { bot, person } = botFor(actor)
			if (actor.outside === true) {
				throw refusal("NotAllowedHere", notesRefused(outsideWhy(bot, person, actor.at), "kept"))
			}
			sql.atomically(() => {
				const had = rowOf(bot, person, MEMORY_NOTE)
				if ((had === undefined ? digestOf("") : digestOf(had.text)) !== base) {
					throw refusal(
						"Changed",
						`Your memory changed since you read it, so nothing was kept. Its base is now ${had === undefined ? digestOf("") : digestOf(had.text)}: read it again with whoami, then write.`,
					)
				}
				kept(bot, person, MEMORY_NOTE, text)
				set(bot, person, MEMORY_NOTE, text, bot, "bot", actor.at)
			})
		},

		/**
		 * What was learned from a conversation (BotLearning.ts), kept as notes of the bot's. Nothing
		 * there is lost: at the path of a note there is, the text is added at its end. What was learned
		 * lasts, so where that note has a last day it goes to a path of its own. One that can't be
		 * kept, or says what its note does already, is passed over; so is one of words from before its
		 * person changed or dropped that note (`saidAt` is when the last of them were said), and one
		 * that says again what they took out. Answers how many were kept.
		 */
		capture: (
			bot: string,
			person: string,
			learned: ReadonlyArray<{ readonly path: string; readonly text: string }>,
			at: number,
			saidAt: number,
		): number =>
			sql.atomically(() => {
				let many = 0
				for (const { path: asked, text: given } of learned) {
					const text = given.trim()
					const ends = (where: string) =>
						(liveOf({ bot, person }, where, at)?.until ?? null) !== null
					const path = ends(asked) ? `${LEARNED}${asked}` : asked
					const had = liveOf({ bot, person }, path, at)
					const now = had === undefined ? text : `${had.text}\n\n${text}`
					if (
						text === "" ||
						!Schema.is(NotePath)(path) ||
						ends(path) ||
						had?.text.includes(text) === true ||
						now.length > NOTE_TEXT_MOST ||
						(personsAt(bot, person, path) ?? 0) > saidAt ||
						tookOut(bot, person, text) ||
						(rowOf(bot, person, path) === undefined && count(bot, person) >= NOTES_MOST)
					) {
						continue
					}
					set(bot, person, path, now, bot, "capture", at)
					many += 1
				}
				return many
			}),

		/** The bot drops a note of its owner's. Refused while it is outside, or for a teammate. */
		forget: (path: string, actor: Actor): void => {
			const { bot, person } = botFor(actor)
			sql.atomically(() => {
				if (rowOf(bot, person, path) === undefined) {
					throw refusal("NotFound", "You have no note at that path: whoami lists them.")
				}
				if (actor.outside === true) {
					throw refusal(
						"NotAllowedHere",
						notesRefused(outsideWhy(bot, person, actor.at), "dropped"),
					)
				}
				set(bot, person, path, null, bot, "bot", actor.at)
			})
		},

		/** What the bot reads of its notes: the lines whoami lists, newest first, and how many there are. */
		forBot: (actor: Actor): NotesRead => {
			const { bot, person } = botFor(actor)
			const notes = rows(
				sql,
				BeginningRow,
				`SELECT ${BEGINNING} FROM bot_notes WHERE bot = ? AND person = ? AND ${LIVE}
				ORDER BY updated_at DESC, path LIMIT ?`,
				bot,
				person,
				actor.at,
				WHOAMI_NOTES,
			).map(lineOf)
			const memory = rowOf(bot, person, MEMORY_NOTE)
			return {
				notes,
				all: count(bot, person, actor.at),
				memory:
					memory === undefined
						? null
						: { ...lineOf(memory), text: memory.text, base: digestOf(memory.text) },
			}
		},

		/** One note the bot reads whole, for its owner. */
		recall: (path: string, actor: Actor): Note | undefined => {
			const found = liveOf(botFor(actor), path, actor.at)
			return found === undefined
				? undefined
				: { ...lineOf(found), text: found.text, base: digestOf(found.text) }
		},

		/** A note's changes, or all the bot's, newest first: its person's to read. */
		history: (bot: string, path: string | null, actor: Actor): ReadonlyArray<NoteChange> => {
			const person = ownerOnly(bot, actor.by)
			return rows(
				sql,
				ChangeRow,
				`SELECT seq, path, substr(was, 1, ${CHANGE_TEXT_SHOWN}) AS was, substr(now, 1, ${CHANGE_TEXT_SHOWN}) AS now,
					by, kind, at, undoes FROM bot_note_history
				WHERE bot = ? AND person = ? AND (?3 IS NULL OR path = ?3) ORDER BY seq DESC LIMIT ?4`,
				bot,
				person,
				path,
				HISTORY_SHOWN,
			).map((line) => ({ ...line, latest: latestSeq(bot, person, line.path) === line.seq }))
		},

		/**
		 * The person undoes the newest change of a note: it goes back as it was. One that has moved on
		 * is not undone (Changed), and an undo can itself be undone.
		 */
		undo: (bot: string, seq: number, actor: Actor): void => {
			const person = ownerOnly(bot, actor.by)
			sql.atomically(() => {
				const line = rows(
					sql,
					Schema.Struct({
						path: Schema.String,
						was: Schema.NullOr(Schema.String),
						wasUntil: Schema.NullOr(Schema.String),
					}),
					`SELECT path, was, was_until AS wasUntil FROM bot_note_history
					WHERE seq = ? AND bot = ? AND person = ?`,
					seq,
					bot,
					person,
				)[0]
				if (line === undefined) {
					throw refusal("NotFound", "That change isn't here.")
				}
				if (latestSeq(bot, person, line.path) !== seq) {
					throw refusal("Changed", "The note changed again since: undo that one first.")
				}
				if (line.was !== null) {
					kept(bot, person, line.path, line.was)
				}
				set(bot, person, line.path, line.was, person, "undo", actor.at, seq, line.wasUntil)
			})
		},

		/** What a bot's notes for a person hold, as one list of their paths: for a backup of theirs. */
		paths: (bot: string, person: string): ReadonlyArray<string> =>
			rows(
				sql,
				Schema.Struct({ path: Schema.String }),
				"SELECT path FROM bot_notes WHERE bot = ? AND person = ? ORDER BY path",
				bot,
				person,
			).map((row) => row.path),
	}
}
export type BotNotes = ReturnType<typeof makeBotNotes>
