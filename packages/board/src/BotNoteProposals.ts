import { Schema } from "effect"
import { firstLineOf, NOTE_TEXT_MOST, NotePath } from "./BotNotes.ts"
import type { BotNotes } from "./BotNotes.ts"
import { emailOf } from "./People.ts"
import { refusal } from "./Refused.ts"
import { rows } from "./Sql.ts"
import type { Sql } from "./Sql.ts"
import type { Actor } from "./Values.ts"
import { personFor } from "./Values.ts"

// A note a shared bot proposes for its own memory, from a teammate's conversation with it. The
// teammate says yes to it first, seeing the whole text and who will read it (what is private to a
// person never becomes a proposal without their own press); then it waits for whoever may change the
// bot, who reads the whole text and where it came from, and adds it as a note or dismisses it.

/** The most proposals wait for one bot. */
export const PROPOSALS_MOST = 50

/** One proposed note, as the bot's person reads it before saying yes. */
export const NoteProposal = Schema.Struct({
	id: Schema.String,
	bot: Schema.String,
	path: Schema.String,
	/** the whole text */
	text: Schema.String,
	/** who it came from, as a person's address: the teammate whose conversation it was */
	from: Schema.String,
	at: Schema.Int,
})
export type NoteProposal = typeof NoteProposal.Type

const Row = NoteProposal
const COLUMNS = "id, bot, path, text, from_person AS 'from', at"

export const makeNoteProposals = (
	sql: Sql,
	ownerOf: (bot: string) => string | undefined,
	notes: Pick<BotNotes, "get" | "save">,
) => {
	const one = (id: string) =>
		rows(
			sql,
			Row,
			`SELECT ${COLUMNS} FROM bot_note_proposals WHERE id = ? AND state = 'open'`,
			id,
		)[0]
	const ownerOnly = (bot: string, actor: Actor): string => {
		const owner = ownerOf(bot)
		if (owner === undefined || emailOf(owner) !== emailOf(personFor(actor))) {
			throw refusal("NotFound", "There are no notes here.")
		}
		return emailOf(owner)
	}
	return {
		/** The proposals that wait for a bot, oldest first: its person's to read. */
		of: (bot: string, actor: Actor): ReadonlyArray<NoteProposal> => {
			ownerOnly(bot, actor)
			return rows(
				sql,
				Row,
				`SELECT ${COLUMNS} FROM bot_note_proposals WHERE bot = ? AND state = 'open' ORDER BY at, id`,
				bot,
			)
		},

		/**
		 * A teammate's yes was given: the proposal now waits for the bot's person. Made once under its
		 * id, which the approval it came from names.
		 */
		propose: (
			proposal: {
				readonly id: string
				readonly bot: string
				readonly path: string
				readonly text: string
			},
			from: string,
			at: number,
		): void => {
			Schema.decodeSync(NotePath)(proposal.path)
			if (proposal.text.trim() === "" || proposal.text.length > NOTE_TEXT_MOST) {
				throw refusal(
					"BadInput",
					`A note is one to ${NOTE_TEXT_MOST.toLocaleString("en")} characters.`,
				)
			}
			if (
				ownerOf(proposal.bot) === undefined ||
				emailOf(ownerOf(proposal.bot) ?? "") === emailOf(from)
			) {
				throw refusal(
					"BadInput",
					"A proposal is from a teammate's conversation: in your own, keep the note.",
				)
			}
			if (one(proposal.id) !== undefined) {
				return
			}
			const waiting =
				rows(
					sql,
					Schema.Struct({ n: Schema.Int }),
					"SELECT COUNT(*) AS n FROM bot_note_proposals WHERE bot = ? AND state = 'open'",
					proposal.bot,
				)[0]?.n ?? 0
			if (waiting >= PROPOSALS_MOST) {
				throw refusal(
					"TooMany",
					`${PROPOSALS_MOST} proposed notes wait: its person reads them first.`,
				)
			}
			sql.run(
				`INSERT OR IGNORE INTO bot_note_proposals (id, bot, path, text, from_person, at, state)
				VALUES (?, ?, ?, ?, ?, ?, 'open')`,
				proposal.id,
				proposal.bot,
				proposal.path,
				proposal.text,
				emailOf(from),
				at,
			)
		},

		/**
		 * Its person says yes: the note is kept for them (at its path, or, if they have one there already,
		 * beside it: nothing of theirs is overwritten), or no, and it is dropped. Either way, once.
		 */
		answer: (id: string, add: boolean, actor: Actor): { readonly path: string | null } =>
			sql.atomically(() => {
				const found = one(id)
				if (found === undefined) {
					throw refusal("NotFound", "That proposal is gone: it was answered.")
				}
				ownerOnly(found.bot, actor)
				let kept: string | null = null
				if (add) {
					const taken = (path: string) => notes.get(found.bot, personFor(actor), path) !== undefined
					const stem = found.path.replace(/\.[^./]*$/u, "")
					const ext = found.path.slice(stem.length)
					let path = found.path
					for (let index = 2; taken(path) && index < 100; index += 1) {
						path = `${stem}-${index}${ext}`
					}
					notes.save(found.bot, path, found.text, "", actor)
					kept = path
				}
				sql.run(
					"UPDATE bot_note_proposals SET state = ?, ended_at = ? WHERE id = ?",
					add ? "added" : "dismissed",
					actor.at,
					id,
				)
				return { path: kept }
			}),

		/** The first line of a proposal, as a list shows it. */
		first: firstLineOf,
	}
}
export type NoteProposals = ReturnType<typeof makeNoteProposals>
