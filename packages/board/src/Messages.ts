import { Schema } from "effect"
import type { RecordType, Records, Row } from "./Records.ts"
import { refusal } from "./Refused.ts"
import { containing } from "./Tasks.ts"
import { any, Flag, rows } from "./Sql.ts"
import type { Sql, Value } from "./Sql.ts"
import { Email, Id } from "./Values.ts"
import type { Actor } from "./Values.ts"

/** What a message says: never empty. */
export const MessageBody = Schema.String.check(
	Schema.isTrimmed(),
	Schema.isMinLength(1),
	Schema.isMaxLength(100_000),
)

/** The records a thread hangs on. */
export const HomeType = Schema.Literals(["task", "project"])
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
	/** The person it is from. */
	author: Email,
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

/** A message a search found, with the record its thread hangs on. */
export const MessageFound = Schema.Struct({
	...Message.fields,
	/** The task's or project's title. */
	homeTitle: Schema.String,
	/** The task's number, for its key; null for a project. */
	homeNumber: Schema.NullOr(Schema.Int),
})
export type MessageFound = typeof MessageFound.Type

const MessageRow = Schema.Struct({ ...Message.fields, archived: Flag })
const FoundRow = Schema.Struct({ ...MessageFound.fields, archived: Flag })
const COLUMNS =
	"id, home_type AS homeType, home, parent, author, by, body, archived, created_at AS createdAt, updated_at AS updatedAt"
const TABLES = { task: "tasks", project: "projects" } as const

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
		const table = message["home_type"] === "project" ? "projects" : "tasks"
		if (any(sql, `SELECT 1 FROM ${table} WHERE id = ? AND archived = 1`, String(message["home"]))) {
			throw refusal(
				"Archived",
				"What this thread is on is archived. Restore it to change the thread.",
			)
		}
	},
	belongingTo: (typeName, id) =>
		typeName === "task" || typeName === "project"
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
					COALESCE(tasks.title, projects.title) AS homeTitle, tasks.number AS homeNumber
				FROM messages
				LEFT JOIN tasks ON messages.home_type = 'task' AND tasks.id = messages.home
				LEFT JOIN projects ON messages.home_type = 'project' AND projects.id = messages.home
				WHERE messages.archived = 0 AND COALESCE(tasks.archived, projects.archived) = 0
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
