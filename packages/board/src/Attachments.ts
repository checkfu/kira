import { Schema } from "effect"
import type { RecordType, Records } from "./Records.ts"
import { refusal } from "./Refused.ts"
import { any, Flag, rows } from "./Sql.ts"
import type { Sql } from "./Sql.ts"
import { Id } from "./Values.ts"
import type { Actor } from "./Values.ts"

/** What an attachment may be on. */
export const AttachmentHome = Schema.Literals(["issue", "project"])
export type AttachmentHome = typeof AttachmentHome.Type

const Title = Schema.String.check(
	Schema.isTrimmed(),
	Schema.isMinLength(1),
	Schema.isMaxLength(300),
)
const Address = Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(2000))

/**
 * A thing in another app shown on an issue or a project: a design frame, a
 * page, a support ticket. It is an address and a title, both plain text
 * from outside. Its app is the address's host, and it links out only
 * there. One address is attached to a record once. It moves nothing.
 */
export const Attachment = Schema.Struct({
	id: Id,
	homeType: AttachmentHome,
	home: Id,
	address: Address,
	/** The address's host: the app it belongs to. */
	app: Schema.String,
	title: Title,
	archived: Schema.Boolean,
	createdAt: Schema.Int,
	updatedAt: Schema.Int,
})
export type Attachment = typeof Attachment.Type

export const NewAttachment = Schema.Struct({
	id: Id,
	homeType: AttachmentHome,
	home: Id,
	address: Address,
	title: Title,
})
export type NewAttachment = typeof NewAttachment.Type

/** The host of a web address, or nothing if it isn't one a link may go to. */
const hostOf = (address: string): string | undefined => {
	try {
		const url = new URL(address)
		return url.protocol === "https:" || url.protocol === "http:" ? url.hostname : undefined
	} catch {
		return undefined
	}
}

/**
 * An address as it is attached: one with no scheme is on the web, as the page's Add link takes it
 * ("example.com/path" is https://example.com/path). A colon before a port is not a scheme.
 */
export const withScheme = (address: string): string => {
	const trimmed = address.trim()
	return /^[a-z][a-z0-9+.-]*:(?!\d)/iu.test(trimmed) ? trimmed : `https://${trimmed}`
}

const AttachmentRow = Schema.Struct({ ...Attachment.fields, archived: Flag })
const COLUMNS =
	"id, home_type AS homeType, home, address, app, title, archived, created_at AS createdAt, updated_at AS updatedAt"
const HOME_TABLE = { issue: "issues", project: "projects" } as const

export const attachmentType = (sql: Sql): RecordType => ({
	name: "attachment",
	table: "attachments",
	// nothing of an attachment is edited: it is detached (archived) or put back
	fields: {},
	// what it is on is archived: it is as frozen as that
	checkChange: (attachment) => {
		const table = attachment["home_type"] === "project" ? "projects" : "issues"
		if (
			any(sql, `SELECT 1 FROM ${table} WHERE id = ? AND archived = 1`, String(attachment["home"]))
		) {
			throw refusal("Archived", "What this is attached to is archived. Restore it first.")
		}
	},
	belongingTo: (typeName, id) =>
		typeName === "issue" || typeName === "project"
			? rows(
					sql,
					Schema.Struct({ id: Schema.String }),
					"SELECT id FROM attachments WHERE home_type = ? AND home = ?",
					typeName,
					id,
				).map((row) => row.id)
			: [],
})

const shown = (row: typeof AttachmentRow.Type): Attachment => ({
	...row,
	archived: row.archived === 1,
})

export const makeAttachments = (sql: Sql, records: Records) => {
	const read = (id: string) =>
		rows(sql, AttachmentRow, `SELECT ${COLUMNS} FROM attachments WHERE id = ?`, id).map(shown)[0]
	const existing = (id: string) => {
		const attachment = read(id)
		if (attachment === undefined) {
			throw refusal("NotFound")
		}
		return attachment
	}

	return {
		get: read,

		/**
		 * Attaches an address to an issue or a project that is there and not
		 * archived. The same address on the same record is one attachment:
		 * attached again while detached, it is the old one that comes back.
		 */
		attach: (attachment: NewAttachment, actor: Actor, key: string): Attachment =>
			existing(
				records.once(key, () => {
					if (!Schema.is(Title)(attachment.title)) {
						throw refusal(
							"BadInput",
							"An attachment needs a title, trimmed, of 1 to 300 characters.",
						)
					}
					const address = withScheme(attachment.address)
					const app = Schema.is(Address)(address) ? hostOf(address) : undefined
					if (app === undefined) {
						throw refusal(
							"BadInput",
							"An attachment's address must be a web address, http or https, such as example.com/path.",
						)
					}
					if (
						!any(
							sql,
							`SELECT 1 FROM ${HOME_TABLE[attachment.homeType]} WHERE id = ? AND archived = 0`,
							attachment.home,
						)
					) {
						throw refusal(
							"NotFound",
							`There is no ${attachment.homeType} like that to attach it to.`,
						)
					}
					const [before] = rows(
						sql,
						AttachmentRow,
						`SELECT ${COLUMNS} FROM attachments WHERE home_type = ? AND home = ? AND address = ?`,
						attachment.homeType,
						attachment.home,
						address,
					)
					if (before !== undefined) {
						if (before.archived === 0) {
							throw refusal("IdTaken", "That address is already attached here.")
						}
						records.edit("attachment", before.id, "archived", true, false, actor, key)
						return before.id
					}
					if (read(attachment.id) !== undefined) {
						throw refusal("IdTaken")
					}
					sql.run(
						`INSERT INTO attachments (id, home_type, home, address, app, title, created_at, updated_at)
						VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
						attachment.id,
						attachment.homeType,
						attachment.home,
						address,
						app,
						attachment.title,
						actor.at,
						actor.at,
					)
					records.created(
						"attachment",
						attachment.id,
						{ address, title: attachment.title, home: attachment.home },
						actor,
						key,
					)
					return attachment.id
				}),
			),

		/** Detaches (archives) an attachment, or puts it back. */
		edit: (id: string, was: boolean, to: boolean, actor: Actor, key: string): Attachment =>
			existing(
				records.once(key, () => {
					records.edit("attachment", id, "archived", was, to, actor, key)
					return id
				}),
			),

		/** What is attached to an issue or a project, oldest first; detached ones left out. */
		of: (homeType: AttachmentHome, home: string): ReadonlyArray<Attachment> =>
			rows(
				sql,
				AttachmentRow,
				`SELECT ${COLUMNS} FROM attachments WHERE home_type = ? AND home = ? AND archived = 0 ORDER BY created_at, id`,
				homeType,
				home,
			).map(shown),
	}
}
export type Attachments = ReturnType<typeof makeAttachments>
