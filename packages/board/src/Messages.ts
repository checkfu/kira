import { Schema } from "effect"
import type { RecordType, Records, Row } from "./Records.ts"
import { refusal } from "./Refused.ts"
import { containing } from "./Tasks.ts"
import { any, Flag, rows } from "./Sql.ts"
import type { Sql, Value } from "./Sql.ts"
import { Id } from "./Values.ts"
import type { Actor } from "./Values.ts"

/** What a message says: never empty. */
export const MessageBody = Schema.String.check(
	Schema.isTrimmed(),
	Schema.isMinLength(1),
	Schema.isMaxLength(100_000),
)

/** What messages hang on: a task's or a project's thread, or a channel. */
export const HomeType = Schema.Literals(["task", "project", "channel"])
export type HomeType = typeof HomeType.Type

/** What may change on a message, one field at a time. */
/** A message's words as stored: empty only when it was posted with a file. */
const MessageWords = Schema.String.check(Schema.isTrimmed(), Schema.isMaxLength(100_000))
export const MessageFields = { body: MessageBody }
export const MessageField = Schema.Literals(["body", "archived"])
export type MessageField = typeof MessageField.Type

export const Message = Schema.Struct({
	id: Id,
	homeType: HomeType,
	home: Id,
	/** The message this one replies to, or null. */
	parent: Schema.NullOr(Id),
	/** Who it is from: a member's address, or the id of a contact an import brought in. */
	author: Schema.String,
	/** Who wrote it: the author, or the agent acting for them. */
	by: Schema.String,
	body: MessageWords,
	/** Retracted: the thread keeps its place, and restoring it brings it back. */
	archived: Schema.Boolean,
	createdAt: Schema.Int,
	updatedAt: Schema.Int,
})
export type Message = typeof Message.Type

export const NewMessage = Schema.Struct({
	id: Id,
	homeType: HomeType,
	home: Id,
	parent: Schema.optional(Schema.NullOr(Id)),
	/** Its words. May be empty when it carries a file. */
	body: MessageWords,
	/** Files the caller uploaded, to attach to it: ten at most. */
	files: Schema.optional(Schema.Array(Id).check(Schema.isMaxLength(10))),
})
export type NewMessage = typeof NewMessage.Type

/** A message as an import brings it: with who wrote it there, and when. */
export const ImportedMessage = Schema.Struct({
	id: Id,
	homeType: HomeType,
	home: Id,
	parent: Schema.optional(Schema.NullOr(Id)),
	body: MessageBody,
	/** A member's address, or a contact's id (see Contacts). */
	author: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(320)),
	postedAt: Schema.Int,
})
export type ImportedMessage = typeof ImportedMessage.Type

/** A message a search found, with the record its thread hangs on. */
export const MessageFound = Schema.Struct({
	...Message.fields,
	/** The task's or project's title, or the channel's name. */
	homeTitle: Schema.String,
	/** The task's number, for its key; null for a project. */
	homeNumber: Schema.NullOr(Schema.Int),
})
export type MessageFound = typeof MessageFound.Type

const MessageRow = Schema.Struct({ ...Message.fields, archived: Flag })
const FoundRow = Schema.Struct({ ...MessageFound.fields, archived: Flag })
const COLUMNS =
	"id, home_type AS homeType, home, parent, author, by, body, archived, created_at AS createdAt, updated_at AS updatedAt"
const TABLES = { task: "tasks", project: "projects", channel: "channels" } as const
const tableOf = (homeType: Value): string =>
	homeType === "project" ? "projects" : homeType === "channel" ? "channels" : "tasks"

/**
 * Who may take down something written for a person (retract a message,
 * archive an update): its writer, or the person it was written for, who
 * answers for what their agents write. An agent never touches a person's
 * own, nor another agent's.
 */
export const writerOrTheirPerson = (record: Row, actor: Actor, what: string) => {
	const writer = record["by"] === actor.by
	const theirs = actor.kind === "person" && record["author"] === actor.by
	if (!writer && !theirs) {
		throw refusal("NotYours", `Only who wrote ${what}, or the person it was for, can take it down.`)
	}
}

/** A message's words change only by who wrote them; taking it down, also by its person. */
const writtenBy = (record: Row, actor: Actor, field: string) => {
	if (field === "body" && record["by"] !== actor.by) {
		throw refusal("NotYours", "Only who wrote a message can change it.")
	}
	writerOrTheirPerson(record, actor, "a message")
}

export const messageType = (sql: Sql): RecordType => ({
	name: "message",
	table: "messages",
	fields: MessageFields,
	mayChange: writtenBy,
	// a thread on an archived record is as frozen as the record
	checkChange: (message) => {
		const table = tableOf(message["home_type"] ?? null)
		if (any(sql, `SELECT 1 FROM ${table} WHERE id = ? AND archived = 1`, String(message["home"]))) {
			throw refusal(
				"Archived",
				"What this thread is on is archived. Restore it to change the thread.",
			)
		}
	},
	belongingTo: (typeName, id) =>
		typeName === "task" || typeName === "project" || typeName === "channel"
			? rows(
					sql,
					Schema.Struct({ id: Schema.String }),
					"SELECT id FROM messages WHERE home_type = ? AND home = ?",
					typeName,
					id,
				).map((row) => row.id)
			: [],
})

export const makeMessages = (sql: Sql, records: Records) => {
	const read = (id: string): Message | undefined => {
		const [row] = rows(sql, MessageRow, `SELECT ${COLUMNS} FROM messages WHERE id = ?`, id)
		return row === undefined ? undefined : { ...row, archived: row.archived === 1 }
	}
	const existing = (id: string): Message => {
		const message = read(id)
		if (message === undefined) {
			throw refusal("NotFound")
		}
		return message
	}
	return {
		get: read,

		/** Posts a message into a task's or project's thread, or as a reply in it. */
		post: (message: NewMessage, actor: Actor, key: string): Message =>
			existing(
				records.once(key, () => {
					if (
						!Schema.is(NewMessage)(message) ||
						(message.body === "" && (message.files ?? []).length === 0)
					) {
						throw refusal(
							"BadInput",
							"A message needs some words or a file, and ten files at most.",
						)
					}
					if (read(message.id) !== undefined) {
						throw refusal("IdTaken")
					}
					if (
						!any(
							sql,
							`SELECT 1 FROM ${TABLES[message.homeType]} WHERE id = ? AND archived = 0`,
							message.home,
						)
					) {
						throw refusal("NotFound", `There is no ${message.homeType} like that to post in.`)
					}
					const parent = message.parent ?? null
					if (parent !== null) {
						const above = read(parent)
						if (
							above === undefined ||
							above.archived ||
							above.homeType !== message.homeType ||
							above.home !== message.home
						) {
							throw refusal("NotFound", "There is no message like that to reply to here.")
						}
						if (above.parent !== null) {
							throw refusal(
								"BadInput",
								"Reply to the thread's first message: replies go one level deep.",
							)
						}
					}
					const author = actor.for ?? actor.by
					sql.run(
						`INSERT INTO messages (id, home_type, home, parent, author, by, body, created_at, updated_at)
						VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
						message.id,
						message.homeType,
						message.home,
						parent,
						author,
						actor.by,
						message.body,
						actor.at,
						actor.at,
					)
					records.created(
						"message",
						message.id,
						{ homeType: message.homeType, home: message.home, parent, body: message.body },
						actor,
						key,
					)
					return message.id
				}),
			),

		/**
		 * Brings in a message from elsewhere, as its author wrote it and when.
		 * Its id comes from the source, so a second run adds nothing. The
		 * author is someone the workspace knows: a member, or a contact. The
		 * caller makes the actor the import's, so nobody is told.
		 */
		import: (message: ImportedMessage, actor: Actor, key: string) => {
			if (!Schema.is(ImportedMessage)(message)) {
				throw refusal("BadInput", "An imported message needs its words, its author and its time.")
			}
			if (read(message.id) !== undefined) {
				return { message: existing(message.id), added: false }
			}
			return sql.atomically(() => {
				if (!any(sql, `SELECT 1 FROM ${TABLES[message.homeType]} WHERE id = ?`, message.home)) {
					throw refusal("NotFound", `There is no ${message.homeType} like that to import into.`)
				}
				const parent = message.parent ?? null
				if (parent !== null) {
					const above = read(parent)
					if (above === undefined || above.home !== message.home || above.parent !== null) {
						throw refusal("NotFound", "There is no first message like that to reply to here.")
					}
				}
				if (
					!any(
						sql,
						"SELECT 1 FROM people WHERE email = ?1 UNION ALL SELECT 1 FROM contacts WHERE id = ?1",
						message.author,
					)
				) {
					throw refusal(
						"NotFound",
						"Its author is neither a member nor a contact. Mirror the contact first.",
					)
				}
				sql.run(
					`INSERT INTO messages (id, home_type, home, parent, author, by, body, created_at, updated_at)
					VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
					message.id,
					message.homeType,
					message.home,
					parent,
					message.author,
					message.author,
					message.body,
					message.postedAt,
					message.postedAt,
				)
				records.created(
					"message",
					message.id,
					{ homeType: message.homeType, home: message.home, parent, body: message.body },
					{ ...actor, at: message.postedAt },
					key,
				)
				return { message: existing(message.id), added: true }
			})
		},

		/** Changes a message's words, or retracts (archives) or restores it. */
		edit: (
			id: string,
			field: MessageField,
			was: Value,
			to: Value,
			actor: Actor,
			key: string,
		): Message =>
			existing(
				records.once(key, () => {
					records.edit("message", id, field, was, to, actor, key)
					return id
				}),
			),

		/**
		 * Messages with these words, newest first: not retracted ones, nor ones
		 * on an archived task or project. No words, no messages.
		 */
		find: (text: string, take: number): ReadonlyArray<MessageFound> => {
			const found = containing(text, "message_words", "messages.body", "messages.rowid")
			if (found.where.length === 0) {
				return []
			}
			return rows(
				sql,
				FoundRow,
				`SELECT messages.id, home_type AS homeType, home, messages.parent, author, by, body,
					messages.archived, messages.created_at AS createdAt, messages.updated_at AS updatedAt,
					COALESCE(tasks.title, projects.title, channels.title) AS homeTitle, tasks.number AS homeNumber
				FROM messages
				LEFT JOIN tasks ON messages.home_type = 'task' AND tasks.id = messages.home
				LEFT JOIN projects ON messages.home_type = 'project' AND projects.id = messages.home
				LEFT JOIN channels ON messages.home_type = 'channel' AND channels.id = messages.home
				WHERE messages.archived = 0 AND COALESCE(tasks.archived, projects.archived, channels.archived) = 0
					AND ${found.where.join(" AND ")}
				ORDER BY messages.created_at DESC, messages.id DESC LIMIT ?`,
				...found.binds,
				take,
			).map((row) => ({ ...row, archived: false }))
		},

		/** A record's thread, oldest first: retracted messages too, so the thread keeps their place. */
		thread: (homeType: HomeType, home: string): ReadonlyArray<Message> =>
			rows(
				sql,
				MessageRow,
				`SELECT ${COLUMNS} FROM messages WHERE home_type = ? AND home = ? ORDER BY created_at, id`,
				homeType,
				home,
			).map((row) => ({ ...row, archived: row.archived === 1 })),
	}
}
