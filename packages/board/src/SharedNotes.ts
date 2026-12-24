import { Schema } from "effect"
import { firstLineOf, NotePath } from "./BotNotes.ts"
import { emailOf, personOnly } from "./People.ts"
import type { Records, RecordType } from "./Records.ts"
import { refusal } from "./Refused.ts"
import { any, Flag, rows } from "./Sql.ts"
import type { Sql } from "./Sql.ts"
import { Id, personFor } from "./Values.ts"
import type { Actor } from "./Values.ts"

// What more than one bot reads. The workspace's shared notes are read by every bot of every member,
// so only the person who started the workspace writes them, each change a line of history that can be
// undone. Everyone else proposes: a bot from what its person told it, a member on the page. What a
// bot proposes goes to its own person first, who sends it on: what they told it is theirs until then.
//
// "About you" is a person's own, read by all of their bots and by nobody else's. Its changes are not
// lines in `changes`, which members read: the texts it had are kept beside it.

/** SHARED_NOTES_MOST: the most shared notes a workspace keeps in use. */
export const SHARED_NOTES_MOST = 50
/** SHARED_TEXT_MOST: the longest a shared note, or what a person says of themselves, is. */
export const SHARED_TEXT_MOST = 8000
/** RULES_NOTE: the note every bot is given whole; of the others it is given the first line. */
export const RULES_NOTE = "rules.md"
/** PROPOSALS_MOST: the most proposals of one person's, and their bots', that wait. */
const PROPOSALS_MOST = 20
/** ABOUT_KEPT: how many of the texts a person had about themselves are kept. */
const ABOUT_KEPT = 20
const AWAY_SHOWN = 100

const SharedText = Schema.String.check(
	Schema.makeFilter((text) =>
		text.trim() !== "" && text.length <= SHARED_TEXT_MOST
			? undefined
			: `A shared note is one to ${SHARED_TEXT_MOST.toLocaleString("en")} characters`,
	),
)

/** A shared note as a list shows it. */
export const SharedNoteLine = Schema.Struct({
	id: Id,
	path: Schema.String,
	first: Schema.String,
	archived: Schema.Boolean,
	updatedAt: Schema.Int,
})
export type SharedNoteLine = typeof SharedNoteLine.Type
export const SharedNote = Schema.Struct({ ...SharedNoteLine.fields, text: Schema.String })
export type SharedNote = typeof SharedNote.Type

export const SharedNoteWords = Schema.Struct({ path: NotePath, text: SharedText })
export type SharedNoteWords = typeof SharedNoteWords.Type
export const NewSharedNote = Schema.Struct({ id: Id, ...SharedNoteWords.fields })
export type NewSharedNote = typeof NewSharedNote.Type
export const SharedNoteChange = Schema.Struct({
	id: Id,
	/** what its writer read, and what they made of it: refused if it changed in between */
	was: SharedNoteWords,
	to: SharedNoteWords,
})
export type SharedNoteChange = typeof SharedNoteChange.Type

/** A shared note somebody asks for: a new one, or another text for one there is. */
export const SharedProposal = Schema.Struct({
	id: Id,
	path: Schema.String,
	text: Schema.String,
	/** the text the note had when this was written; null for a new note */
	was: Schema.NullOr(Schema.String),
	/** who wrote it, a person's address or a bot's id, and the person it is from */
	by: Schema.String,
	person: Schema.String,
	/** its writer had read words from outside the team */
	outside: Schema.Boolean,
	/** its person sent it on; until then nobody else reads it */
	sent: Schema.Boolean,
	at: Schema.Int,
})
export type SharedProposal = typeof SharedProposal.Type

/** What a person says of themselves, to all of their bots, and the text before it, to go back to. */
export const AboutMe = Schema.Struct({ text: Schema.String, before: Schema.NullOr(Schema.String) })
export type AboutMe = typeof AboutMe.Type

/** The shared notes page, for its reader. */
export const SharedNotesPage = Schema.Struct({
	/** whether the reader writes shared notes; anyone else proposes */
	writes: Schema.Boolean,
	/** the name of who does */
	writer: Schema.String,
	notes: Schema.Array(SharedNoteLine),
	proposals: Schema.Array(SharedProposal),
	about: AboutMe,
})
export type SharedNotesPage = typeof SharedNotesPage.Type

const NoteRow = Schema.Struct({
	id: Id,
	path: Schema.String,
	text: Schema.String,
	archived: Flag,
	updatedAt: Schema.Int,
})
const shown = ({ archived, ...row }: typeof NoteRow.Type): SharedNote => ({
	...row,
	first: firstLineOf(row.text),
	archived: archived === 1,
})
const lineOf = ({ text: _text, ...line }: SharedNote): SharedNoteLine => line
const NOTE = "SELECT id, path, text, archived, updated_at AS updatedAt FROM shared_notes"

const ProposalRow = Schema.Struct({ ...SharedProposal.fields, outside: Flag, sent: Flag })
const PROPOSAL = `SELECT id, path, text, was, "by", person, outside, sent, at FROM shared_note_proposals`
const asked = (row: typeof ProposalRow.Type): SharedProposal => ({
	...row,
	outside: row.outside === 1,
	sent: row.sent === 1,
})

/** Whether a person writes the workspace's shared notes: who started it, or anyone once they have left. */
const writesShared = (sql: Sql, email: string): boolean =>
	any(
		sql,
		`SELECT 1 FROM people WHERE email = ? AND state = 'active' AND (owner = 1 OR NOT EXISTS (
			SELECT 1 FROM people WHERE state = 'active' AND owner = 1))`,
		emailOf(email),
	)
const writerOnly = (sql: Sql, actor: Actor): void => {
	personOnly("SharedNote", actor)
	if (!writesShared(sql, actor.by)) {
		throw refusal(
			"NotYours",
			"Every bot here reads the shared notes, so only the person who started the workspace changes them. Propose yours instead.",
		)
	}
}
const taken = (sql: Sql, path: string, but: string) =>
	any(sql, "SELECT 1 FROM shared_notes WHERE path = ? AND archived = 0 AND id <> ?", path, but)
const pathTaken = (path: string) =>
	refusal("BadInput", `There is a shared note at ${path} already: change that one.`)

export const sharedNoteType = (sql: Sql): RecordType => ({
	name: "shared_note",
	table: "shared_notes",
	fields: { path: NotePath, text: SharedText },
	mayChange: (_record, actor) => writerOnly(sql, actor),
	// a bot names a note by its path, so no two in use share one, whatever an undo puts back
	checkChange: (record, field, to) => {
		const path = field === "path" ? to : record["path"]
		if (
			(field === "path" || (field === "archived" && to === false)) &&
			typeof path === "string" &&
			taken(sql, path, String(record["id"]))
		) {
			throw pathTaken(path)
		}
	},
})

export const makeSharedNotes = (sql: Sql, records: Records) => {
	const get = (id: string): SharedNote | undefined =>
		rows(sql, NoteRow, `${NOTE} WHERE id = ?`, id).map(shown)[0]
	const existing = (id: string): SharedNote => {
		const found = get(id)
		if (found === undefined) {
			throw refusal("NotFound")
		}
		return found
	}
	const at = (path: string): SharedNote | undefined =>
		rows(sql, NoteRow, `${NOTE} WHERE path = ? AND archived = 0`, path).map(shown)[0]
	const inUse = (): ReadonlyArray<SharedNote> =>
		rows(sql, NoteRow, `${NOTE} WHERE archived = 0 ORDER BY path`).map(shown)
	const about = (person: string): AboutMe => {
		const texts = rows(
			sql,
			Schema.Struct({ text: Schema.String }),
			"SELECT text FROM about_people WHERE person = ? ORDER BY seq DESC LIMIT 2",
			emailOf(person),
		)
		return { text: texts[0]?.text ?? "", before: texts[1]?.text ?? null }
	}

	const make = (given: NewSharedNote, actor: Actor, key: string): SharedNote =>
		existing(
			records.once(key, () => {
				writerOnly(sql, actor)
				if (!Schema.is(NewSharedNote)(given)) {
					throw refusal("BadInput")
				}
				if (get(given.id) !== undefined) {
					throw refusal("IdTaken")
				}
				if (taken(sql, given.path, given.id)) {
					throw pathTaken(given.path)
				}
				if (inUse().length >= SHARED_NOTES_MOST) {
					throw refusal(
						"TooMany",
						`A workspace keeps ${SHARED_NOTES_MOST} shared notes. Put one away first.`,
					)
				}
				sql.run(
					"INSERT INTO shared_notes (id, path, text, created_at, updated_at) VALUES (?, ?, ?, ?, ?)",
					given.id,
					given.path,
					given.text,
					actor.at,
					actor.at,
				)
				records.created(
					"shared_note",
					given.id,
					{ title: given.path, text: given.text },
					actor,
					key,
				)
				return given.id
			}),
		)

	const save = ({ id, was, to }: SharedNoteChange, actor: Actor, key: string): SharedNote =>
		existing(
			records.once(key, () => {
				writerOnly(sql, actor)
				const before = existing(id)
				if (before.path !== was.path || before.text !== was.text) {
					throw refusal("Changed")
				}
				const fields = (["path", "text"] as const).filter((field) => was[field] !== to[field])
				// the first line has the command's own key, so the command sent again answers with it
				fields.forEach((field, index) =>
					records.edit(
						"shared_note",
						id,
						field,
						was[field],
						to[field],
						actor,
						index === 0 ? key : `${key}:${field}`,
					),
				)
				return id
			}),
		)

	/** The proposals a person sees: their own, and those sent to them once they write shared notes. */
	const proposals = (reader: string): ReadonlyArray<SharedProposal> =>
		rows(
			sql,
			ProposalRow,
			`${PROPOSAL} WHERE state = 'open' AND (person = ? OR (sent = 1 AND ?)) ORDER BY at, id`,
			emailOf(reader),
			writesShared(sql, reader) ? 1 : 0,
		).map(asked)

	return {
		get,
		make,
		save,

		/** Puts a shared note away, or back: no bot reads one that is away. */
		archive: (id: string, archived: boolean, actor: Actor, key: string): SharedNote =>
			existing(
				records.once(key, () => {
					writerOnly(sql, actor)
					if (!archived && inUse().length >= SHARED_NOTES_MOST) {
						throw refusal(
							"TooMany",
							`A workspace keeps ${SHARED_NOTES_MOST} shared notes. Put one away first.`,
						)
					}
					records.edit("shared_note", id, "archived", !archived, archived, actor, key)
					return id
				}),
			),

		page: (reader: string): SharedNotesPage => ({
			writes: writesShared(sql, reader),
			writer:
				rows(
					sql,
					Schema.Struct({ name: Schema.String }),
					"SELECT name FROM people WHERE owner = 1 AND state = 'active'",
				)[0]?.name ?? "",
			notes: [
				...inUse(),
				...rows(
					sql,
					NoteRow,
					`${NOTE} WHERE archived = 1 ORDER BY updated_at DESC, id LIMIT ${AWAY_SHOWN}`,
				).map(shown),
			].map(lineOf),
			proposals: proposals(reader),
			about: about(reader),
		}),

		/**
		 * Asks for a shared note, or for another text for one. A member's own goes to whoever writes
		 * them; a bot's waits for its person first, unless that person writes them. Made once under its id.
		 */
		propose: (given: NewSharedNote, actor: Actor): SharedProposal =>
			sql.atomically(() => {
				if (!Schema.is(NewSharedNote)(given)) {
					throw refusal("BadInput")
				}
				const person = personFor(actor)
				const had = rows(sql, ProposalRow, `${PROPOSAL} WHERE id = ?`, given.id)[0]
				if (had !== undefined) {
					if (had.person !== person || had.by !== actor.by) {
						throw refusal("IdTaken")
					}
					return asked(had)
				}
				if (at(given.path)?.text === given.text) {
					throw refusal("BadInput", `${given.path} says that already.`)
				}
				const waiting =
					rows(
						sql,
						Schema.Struct({ n: Schema.Int }),
						"SELECT COUNT(*) AS n FROM shared_note_proposals WHERE person = ? AND state = 'open'",
						person,
					)[0]?.n ?? 0
				if (waiting >= PROPOSALS_MOST) {
					throw refusal("TooMany", `${PROPOSALS_MOST} proposed notes wait: they are read first.`)
				}
				const made: SharedProposal = {
					...given,
					was: at(given.path)?.text ?? null,
					by: actor.by,
					person,
					outside: actor.outside === true,
					sent: actor.kind === "person" || writesShared(sql, person),
					at: actor.at,
				}
				sql.run(
					`INSERT INTO shared_note_proposals (id, path, text, was, "by", person, outside, sent, at, state)
					VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'open')`,
					made.id,
					made.path,
					made.text,
					made.was,
					made.by,
					made.person,
					made.outside ? 1 : 0,
					made.sent ? 1 : 0,
					made.at,
				)
				records.beat()
				return made
			}),

		/**
		 * Answers a proposal. A yes from who writes shared notes keeps it, as their own change; a yes
		 * from the person whose bot wrote it sends it on to them. A no from either drops it.
		 */
		answer: (id: string, yes: boolean, actor: Actor, key: string): void => {
			records.once(key, () => {
				personOnly("SharedNote", actor)
				const found = proposals(actor.by).find((each) => each.id === id)
				if (found === undefined) {
					throw refusal("NotFound", "That proposal is gone: it was answered.")
				}
				if (yes && !found.sent) {
					sql.run("UPDATE shared_note_proposals SET sent = 1 WHERE id = ?", id)
					records.beat()
					return id
				}
				if (yes) {
					writerOnly(sql, actor)
					const now = at(found.path)
					if ((now?.text ?? null) !== found.was) {
						throw refusal(
							"Changed",
							`${found.path} changed since this was proposed. Dismiss it, and ask for it again.`,
						)
					}
					if (now === undefined) {
						make({ id: `${id}_note`, path: found.path, text: found.text }, actor, `${key}:note`)
					} else {
						const was = { path: now.path, text: now.text }
						save({ id: now.id, was, to: { ...was, text: found.text } }, actor, `${key}:note`)
					}
				}
				sql.run(
					"UPDATE shared_note_proposals SET state = ?, ended_at = ? WHERE id = ?",
					yes ? "added" : "dismissed",
					actor.at,
					id,
				)
				records.beat()
				return id
			})
		},

		/** A person says who they are, to all of their bots. `was` is what they read. */
		aboutSave: (text: string, was: string, actor: Actor): AboutMe =>
			sql.atomically(() => {
				personOnly("SharedNote", actor)
				const person = emailOf(actor.by)
				if (text.length > SHARED_TEXT_MOST) {
					throw refusal(
						"BadInput",
						`What your bots know of you is ${SHARED_TEXT_MOST.toLocaleString("en")} characters at most.`,
					)
				}
				const now = about(person).text
				if (now !== text) {
					if (now !== was) {
						throw refusal("Changed")
					}
					sql.run(
						"INSERT INTO about_people (person, text, at) VALUES (?, ?, ?)",
						person,
						text,
						actor.at,
					)
					sql.run(
						`DELETE FROM about_people WHERE person = ?1 AND seq NOT IN (
							SELECT seq FROM about_people WHERE person = ?1 ORDER BY seq DESC LIMIT ${ABOUT_KEPT})`,
						person,
					)
				}
				return about(person)
			}),

		/**
		 * What a bot is given at the start: the rules whole with who changed them last, the first line of
		 * the other shared notes, and, for one of the person's own bots, what they say of themselves.
		 */
		forBot: (person: string | null) => {
			const notes = inUse()
			const rules = notes.find((note) => note.path === RULES_NOTE)
			const last =
				rules === undefined
					? undefined
					: rows(
							sql,
							Schema.Struct({ by: Schema.String }),
							`SELECT "by" FROM changes WHERE type = 'shared_note' AND record = ? ORDER BY seq DESC LIMIT 1`,
							rules.id,
						)[0]
			const said = person === null ? "" : about(person).text
			return {
				rules:
					rules === undefined
						? null
						: { text: rules.text, by: last?.by ?? "", at: rules.updatedAt },
				notes: notes
					.filter((note) => note.path !== RULES_NOTE)
					.map(({ path, first }) => ({ path, first })),
				about: said.trim() === "" ? null : said,
			}
		},

		/** One shared note a bot reads whole, by its path. */
		recall: (path: string): string | undefined => at(path)?.text,
	}
}
export type SharedNotes = ReturnType<typeof makeSharedNotes>
