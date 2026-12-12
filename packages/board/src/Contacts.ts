import { Schema } from "effect"
import { personOnly } from "./People.ts"
import type { RecordType, Records } from "./Records.ts"
import { refusal } from "./Refused.ts"
import { Flag, rows } from "./Sql.ts"
import type { Sql } from "./Sql.ts"
import { Id } from "./Values.ts"
import type { Actor } from "./Values.ts"

/** Where a contact is known from, such as an import's source: lower-case letters, digits and dashes. */
const Source = Schema.String.check(Schema.isPattern(/^[a-z0-9-]{1,40}$/u))
const Name = Schema.String.check(Schema.isTrimmed(), Schema.isMinLength(1), Schema.isMaxLength(200))

/**
 * A person outside the team: who wrote an imported message, who sent an
 * email. Its id is made from where it is known and its id there, so seeing
 * the same one again makes no second contact. It is not a member: nothing
 * is assigned to it, and it never signs in.
 */
export const Contact = Schema.Struct({
	id: Id,
	source: Source,
	/** Its id in the outside system. */
	sourceId: Id,
	name: Name,
	archived: Schema.Boolean,
	createdAt: Schema.Int,
	updatedAt: Schema.Int,
})
export type Contact = typeof Contact.Type

/** What an import says of someone it met. */
export const SeenContact = Schema.Struct({ source: Source, sourceId: Id, name: Name })
export type SeenContact = typeof SeenContact.Type

/** A contact's id: where it is from, and its id there. */
export const contactId = (source: string, sourceId: string) => `${source}:${sourceId}`

const ContactRow = Schema.Struct({ ...Contact.fields, archived: Flag })
const COLUMNS =
	"id, source, source_id AS sourceId, name, archived, created_at AS createdAt, updated_at AS updatedAt"

export const contactType: RecordType = {
	name: "contact",
	table: "contacts",
	// a contact's name is a fact from outside, not a field anyone edits: only archived changes
	fields: {},
}

export const makeContacts = (sql: Sql, records: Records) => {
	const read = (id: string): Contact | undefined => {
		const [row] = rows(sql, ContactRow, `SELECT ${COLUMNS} FROM contacts WHERE id = ?`, id)
		return row === undefined ? undefined : { ...row, archived: row.archived === 1 }
	}
	const existing = (id: string) => {
		const contact = read(id)
		if (contact === undefined) {
			throw refusal("NotFound")
		}
		return contact
	}

	return {
		get: read,

		/**
		 * Records someone from outside as an import met them. The first sight
		 * makes the contact, in history; a later one only keeps its name up to
		 * date, a fact from outside that is not undone. People only, as imports are.
		 */
		mirror: (seen: SeenContact, actor: Actor, key: string): Contact => {
			personOnly("ImportIssue", actor)
			if (!Schema.is(SeenContact)(seen)) {
				throw refusal("BadInput", "A contact needs where it is from, its id there and a name.")
			}
			const id = contactId(seen.source, seen.sourceId)
			return sql.atomically(() => {
				const before = read(id)
				if (before === undefined) {
					sql.run(
						`INSERT INTO contacts (id, source, source_id, name, created_at, updated_at)
						VALUES (?, ?, ?, ?, ?, ?)`,
						id,
						seen.source,
						seen.sourceId,
						seen.name,
						actor.at,
						actor.at,
					)
					records.created("contact", id, { source: seen.source, name: seen.name }, actor, key)
				} else if (before.name !== seen.name) {
					sql.run(
						"UPDATE contacts SET name = ?, updated_at = ? WHERE id = ?",
						seen.name,
						actor.at,
						id,
					)
				}
				return existing(id)
			})
		},

		/** Archives or restores a contact. */
		edit: (id: string, was: boolean, to: boolean, actor: Actor, key: string): Contact =>
			existing(
				records.once(key, () => {
					records.edit("contact", id, "archived", was, to, actor, key)
					return id
				}),
			),

		/** Erases an archived contact for good. Only a person may. */
		purge: (id: string, actor: Actor, key: string): void => {
			personOnly("PurgeContact", actor)
			records.once(key, () => {
				records.purge("contact", id, actor, key)
				return id
			})
		},

		/** Contacts by name, archived ones left out. */
		list: (take: number): ReadonlyArray<Contact> =>
			rows(
				sql,
				ContactRow,
				`SELECT ${COLUMNS} FROM contacts WHERE archived = 0 ORDER BY name COLLATE NOCASE, id LIMIT ?`,
				take,
			).map((row) => ({ ...row, archived: row.archived === 1 })),
	}
}
export type Contacts = ReturnType<typeof makeContacts>
