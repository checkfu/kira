import { DocKind, putAway } from "./Docs.ts"
import { ROW_ARCHIVED } from "./DataTables.ts"
import { FIRST_PAGE } from "./CanvasStore.ts"
import { Effect, Schema } from "effect"
import type { RecordType, Records, Row } from "./Records.ts"
import { refusal } from "./Refused.ts"
import { containing, phraseOf } from "./Issues.ts"
import { openIssue } from "./IssueOpen.ts"
import { mayReadHome, readable } from "./Channels.ts"
import { namesPath } from "./DocLinks.ts"
import { allOf, any, Flag, rows } from "./Sql.ts"
import type { Sql, Value } from "./Sql.ts"
import { Id, ownWork, personFor } from "./Values.ts"
import type { Actor } from "./Values.ts"

/** What a message says: never empty. */
const MessageBody = Schema.String.check(
	Schema.isTrimmed(),
	Schema.isMinLength(1),
	Schema.isMaxLength(100_000),
)

/** What messages hang on: an issue's or a project's thread, a channel, or a doc (its comments). */
export const HomeType = Schema.Literals(["issue", "project", "channel", "doc", "row"])
export type HomeType = typeof HomeType.Type

/** The homes whose comment threads are settled, one by one, when what they were about is dealt with. */
export const SETTLED_IN: ReadonlyArray<string> = ["doc", "issue"]

/** What may change on a message, one field at a time. */
/** A message's words as stored: empty only when it was posted with a file. */
const MessageWords = Schema.String.check(Schema.isTrimmed(), Schema.isMaxLength(100_000))
const MessageFields = { body: MessageBody, resolved: Schema.Boolean }
export const MessageField = Schema.Literals(["body", "archived", "resolved"])

/** How far from a page's corner a pin may be, either way, in the page's pixels. */
const PLANE_REACH = 1_000_000
const PlaneNumber = Schema.Finite.check(
	Schema.isBetween({ minimum: -PLANE_REACH, maximum: PLANE_REACH }),
)

/**
 * What a comment in a doc is about: the words it quotes, the block they were in (its item in
 * the doc's body, when the page that made the comment knew it), and that block's place then.
 * All three are hints about a place, never checked against the doc: the words may be changed
 * and the block deleted by the time anyone reads it, and a reader finds what is left.
 *
 * On a design file the item is a layer, and `place` is where the comment was pinned: the page,
 * and a point on it in the page's own pixels. The pin follows its layer while the layer is
 * there, and stays at its place once the layer is deleted.
 * On a whiteboard the item is a shape and the page is always WHITEBOARD_PAGE.
 */
/** The page a comment pinned on a whiteboard names: a whiteboard is one board, with no pages. */
export const WHITEBOARD_PAGE = "board"

export const Spot = Schema.Struct({
	quote: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(500)),
	at: Schema.Int.check(Schema.isGreaterThanOrEqualTo(0)),
	item: Schema.optional(Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(200))),
	place: Schema.optional(
		Schema.Struct({
			page: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(200)),
			x: PlaneNumber,
			y: PlaneNumber,
		}),
	),
})
export type Spot = typeof Spot.Type
export type MessageField = typeof MessageField.Type

export const Message = Schema.Struct({
	id: Id,
	homeType: HomeType,
	home: Id,
	/** The message this one replies to, or null. */
	parent: Schema.NullOr(Id),
	/** Who it is from: a member's address, or the id of a contact an import brought in. */
	author: Schema.String,
	/** Who wrote it: the author, or the bot acting for them. */
	by: Schema.String,
	body: MessageWords,
	/** Retracted: the thread keeps its place, and restoring it brings it back. */
	archived: Schema.Boolean,
	/** What a doc's comment is about; null on a reply and anywhere but a doc. */
	spot: Schema.NullOr(Spot),
	/** A doc's comment thread is settled: set on its first message, and only there. */
	resolved: Schema.Boolean,
	createdAt: Schema.Int,
	/** When anything of it last changed: its words, or that it was retracted, restored or settled. */
	updatedAt: Schema.Int,
	/** When its words were last changed after it was posted; null while they are as posted. */
	editedAt: Schema.NullOr(Schema.Int),
	/** Where a bridge mirrored it from, '<system>:<its id there>'; null for one written here. */
	source: Schema.NullOr(Schema.String).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
	/** Held for a mirrored message not seen yet: no words, from nobody yet. */
	placeholder: Schema.Boolean.pipe(Schema.withDecodingDefaultKey(Effect.succeed(false))),
	/** A reply in a channel that was also sent to the channel: among its messages, as well as in its thread. Left out when not. */
	alsoInChannel: Schema.optional(Schema.Boolean),
})
export type Message = typeof Message.Type

/** A place between two messages of a channel, in time order: just before the one it names. */
export const Edge = Schema.Struct({ at: Schema.Int, id: Schema.String })
export type Edge = typeof Edge.Type
/** The edge every message is before. */
const PAST_THE_NEWEST: Edge = { at: Number.MAX_SAFE_INTEGER, id: "" }

/**
 * Where reading a channel starts, its pages going out from there both ways: at its newest message,
 * after what the reader had seen, or at one message (a reply is read at its thread's first).
 */
export const PageFrom = Schema.Union([
	Schema.TaggedStruct("Newest", {}),
	Schema.TaggedStruct("Seen", { at: Schema.Int }),
	Schema.TaggedStruct("At", { message: Id }),
])
export type PageFrom = typeof PageFrom.Type

/** Which way a page goes from its edge. The two never overlap, and together leave nothing out. */
export const PageWay = Schema.Literals(["older", "newer"])
export type PageWay = typeof PageWay.Type

/** How many of a channel's messages one page holds, its replies aside. */
export const MESSAGES_A_PAGE = 50

/** One page: its messages going out from its edge, and the edge of the page after it that way, if any. */
interface MessagePage {
	readonly messages: ReadonlyArray<Message>
	readonly next: Edge | null
}

/** What a channel shows under a message that was replied to: how many, when last, and who first. */
export const Replies = Schema.Struct({
	count: Schema.Int,
	lastAt: Schema.Int,
	/** who replied, in the order they first did: three at most */
	authors: Schema.Array(Schema.String),
})
export type Replies = typeof Replies.Type
/** How many of a thread's repliers a channel shows. */
const REPLIERS_SHOWN = 3
const ReplierRow = Schema.Struct({
	parent: Id,
	author: Schema.String,
	said: Schema.Int,
	lastAt: Schema.Int,
})

export const NewMessage = Schema.Struct({
	id: Id,
	homeType: HomeType,
	home: Id,
	parent: Schema.optional(Schema.NullOr(Id)),
	/** Its words. May be empty when it carries a file. */
	body: MessageWords,
	/** Files the caller uploaded, to attach to it: ten at most. */
	files: Schema.optional(Schema.Array(Id).check(Schema.isMaxLength(10))),
	/** The words a doc's comment is about: only on a doc, and only on a thread's first message. */
	spot: Schema.optional(Spot),
	/** A reply in a channel, sent to the channel as well as to its thread. */
	alsoInChannel: Schema.optional(Schema.Boolean),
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
	/** The record's title, the table's for a row, or the channel's name. */
	homeTitle: Schema.String,
	/** A design and a whiteboard each open on their own page. */
	homeKind: Schema.NullOr(DocKind).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
	/** The issue's number, for its key. */
	homeNumber: Schema.NullOr(Schema.Int),
	/** Its home is archived: found all the same, and said to be, as an archived issue or doc is. */
	homeArchived: Schema.Boolean.pipe(Schema.withDecodingDefaultKey(Effect.succeed(false))),
})
export type MessageFound = typeof MessageFound.Type

/** A message as its row holds it: flags as numbers, the spot as columns of its own. */
const AS_STORED = {
	archived: Flag,
	resolved: Flag,
	spot: Schema.NullOr(Schema.String),
	spotAt: Schema.NullOr(Schema.Int),
	spotItem: Schema.NullOr(Schema.String),
	spotPage: Schema.NullOr(Schema.String),
	spotX: Schema.NullOr(Schema.Finite),
	spotY: Schema.NullOr(Schema.Finite),
	placeholder: Flag,
	inChannel: Flag,
}
const MessageRow = Schema.Struct({ ...Message.fields, ...AS_STORED })
const FoundRow = Schema.Struct({ ...MessageFound.fields, ...AS_STORED, homeArchived: Flag })
const COLUMNS =
	"id, home_type AS homeType, home, parent, author, by, body, archived, resolved, spot_quote AS spot, spot_at AS spotAt, spot_item AS spotItem, spot_page AS spotPage, spot_x AS spotX, spot_y AS spotY, created_at AS createdAt, updated_at AS updatedAt, source, placeholder, in_channel AS inChannel, " +
	"COALESCE(mirror_edited_at, (SELECT MAX(at) FROM changes WHERE type = 'message' AND record = messages.id AND field = 'body')) AS editedAt"
const HOMES = `LEFT JOIN issues ON messages.home_type = 'issue' AND issues.id = messages.home
				LEFT JOIN projects ON messages.home_type = 'project' AND projects.id = messages.home
				LEFT JOIN channels ON messages.home_type = 'channel' AND channels.id = messages.home
				LEFT JOIN docs ON messages.home_type = 'doc' AND docs.id = messages.home
				LEFT JOIN data_rows AS r ON messages.home_type = 'row' AND r.id = messages.home
				LEFT JOIN data_tables AS t ON t.id = r.table_id`
const HOME_ARCHIVED = `COALESCE(issues.archived, projects.archived, channels.archived, ${putAway("docs")}, ${ROW_ARCHIVED}, 0)`
/** Messages that are not retracted, each with its home's title, and whether that home is archived. */
const FOUND = `SELECT messages.id, messages.home_type AS homeType, messages.home, messages.parent,
					messages.author, messages.by, messages.body,
					messages.archived, messages.resolved, messages.spot_quote AS spot, messages.spot_at AS spotAt, messages.spot_item AS spotItem,
					messages.spot_page AS spotPage, messages.spot_x AS spotX, messages.spot_y AS spotY,
					messages.created_at AS createdAt, messages.updated_at AS updatedAt,
					COALESCE(messages.mirror_edited_at, (SELECT MAX(at) FROM changes WHERE type = 'message' AND record = messages.id AND field = 'body')) AS editedAt,
					messages.source, messages.placeholder, messages.in_channel AS inChannel,
					COALESCE(issues.title, projects.title, channels.title, docs.title, t.title) AS homeTitle,
					docs.kind AS homeKind, issues.number AS homeNumber,
					${HOME_ARCHIVED} AS homeArchived
				FROM messages ${HOMES}
				WHERE messages.archived = 0 AND messages.placeholder = 0`
/** How many of the newest messages a search looks through before it looks through them all. */
const LOOKED_FIRST = 5000
/** When the first of those was said: the beginning, where there are fewer. */
const NEWEST_FROM = `COALESCE((SELECT created_at FROM messages ORDER BY created_at DESC LIMIT 1 OFFSET ${LOOKED_FIRST}), 0)`
const HOME_STANDS = `AND ${HOME_ARCHIVED} = 0`

/** A row as the message it is. */
const shaped = <R extends typeof MessageRow.Type>({
	inChannel,
	spotAt,
	spotItem,
	spotPage,
	spotX,
	spotY,
	...row
}: R) => ({
	...row,
	archived: row.archived === 1,
	resolved: row.resolved === 1,
	placeholder: row.placeholder === 1,
	...(inChannel === 1 ? { alsoInChannel: true } : {}),
	spot:
		row.spot === null
			? null
			: {
					quote: row.spot,
					at: spotAt ?? 0,
					...(spotItem === null ? {} : { item: spotItem }),
					...(spotPage === null || spotX === null || spotY === null
						? {}
						: { place: { page: spotPage, x: spotX, y: spotY } }),
				},
})
/** A found message: as it is, and whether its home is archived. */
const shapedFound = (row: typeof FoundRow.Type): MessageFound => {
	return Object.assign(shaped(row), { homeArchived: row.homeArchived === 1 })
}
/** The table each kind of home is kept in. */
const TABLES = {
	issue: "issues",
	project: "projects",
	channel: "channels",
	doc: "docs",
	row: "data_rows",
} as const satisfies { readonly [Home in HomeType]: string }
const isHomeType = Schema.is(HomeType)
/** The table of a stored message's home. */
const tableOf = (homeType: Value) => TABLES[isHomeType(homeType) ? homeType : "issue"]

/**
 * Who may take down something written for a person (retract a message,
 * archive an update): its writer, or the person it was written for, who
 * answers for what their bots write. A bot never touches a person's
 * own, nor another bot's.
 */
export const writerOrTheirPerson = (record: Row, actor: Actor, what: string) => {
	// a message's author is the person it was written for, or its writer's own
	const writer = ownWork(
		{ by: String(record["by"]), for: String(record["author"]) },
		{
			...actor,
			for: personFor(actor),
		},
	)
	const theirs = actor.kind === "person" && record["author"] === actor.by
	// an import is taken back whole, by the person undoing it: what it brought in was written elsewhere
	const undoingImport = actor.kind === "person" && actor.door === "import"
	if (!writer && !theirs && !undoingImport) {
		throw refusal("NotYours", `Only who wrote ${what}, or the person it was for, can take it down.`)
	}
}

/** A message's words change only by who wrote them; taking it down, also by its person. */
const writtenBy = (record: Row, actor: Actor, field: string) => {
	// settling a doc's or an issue's comment thread, or opening it again, is anyone's
	if (field === "resolved") {
		return
	}
	if (
		field === "body" &&
		!ownWork(
			{ by: String(record["by"]), for: String(record["author"]) },
			{
				...actor,
				for: personFor(actor),
			},
		)
	) {
		throw refusal("NotYours", "Only who wrote a message can change it.")
	}
	writerOrTheirPerson(record, actor, "a message")
}

const IdRow = Schema.Struct({ id: Schema.String })

const archivedHome = (sql: Sql, table: (typeof TABLES)[HomeType], id: string) =>
	any(
		sql,
		`SELECT 1 FROM ${table} WHERE id = ? AND ${table === "docs" ? putAway("docs") : "archived"} = 1`,
		id,
	)

const archivedRow = (sql: Sql, id: string) =>
	any(
		sql,
		`SELECT 1 FROM data_rows AS r JOIN data_tables AS t ON t.id = r.table_id WHERE r.id = ? AND ${ROW_ARCHIVED}`,
		id,
	)

export const messageType = (sql: Sql): RecordType => ({
	name: "message",
	table: "messages",
	fields: MessageFields,
	// what a bridge learned from outside: facts, which nobody edits and undo leaves alone
	facts: ["placeholder", "mirror_edited_at", "mirror_deleted_at"],
	mayChange: writtenBy,
	// a thread on an archived record is as frozen as the record
	checkChange: (message, field) => {
		if (
			field === "resolved" &&
			(!SETTLED_IN.includes(String(message["home_type"])) || message["parent"] !== null)
		) {
			throw refusal(
				"BadInput",
				"Only a comment thread in a doc or an issue is resolved, on the thread's first message.",
			)
		}
		const table = tableOf(message["home_type"] ?? null)
		if (
			table === "data_rows"
				? archivedRow(sql, String(message["home"]))
				: archivedHome(sql, table, String(message["home"]))
		) {
			throw refusal(
				"Archived",
				"What this thread is on is archived. Restore it to change the thread.",
			)
		}
	},
	belongingTo: (typeName, id) =>
		Schema.is(HomeType)(typeName)
			? rows(
					sql,
					IdRow,
					"SELECT id FROM messages WHERE home_type = ? AND home = ?",
					typeName,
					id,
				).map((row) => row.id)
			: [],
})

/** A project whose thread has talk in it, as Chat lists it. */
export const ProjectThread = Schema.Struct({
	id: Id,
	title: Schema.String,
	/** When the latest message that stands was posted there. */
	lastAt: Schema.Int,
})
export type ProjectThread = typeof ProjectThread.Type

const KindRow = Schema.Struct({ kind: Schema.String })

export const makeMessages = (sql: Sql, records: Records) => {
	const read = (id: string): Message | undefined => {
		const [row] = rows(sql, MessageRow, `SELECT ${COLUMNS} FROM messages WHERE id = ?`, id)
		return row === undefined ? undefined : shaped(row)
	}
	const existing = (id: string): Message => {
		const message = read(id)
		if (message === undefined) {
			throw refusal("NotFound")
		}
		return message
	}
	/** Where a channel's pages start, as an edge. */
	const edgeOf = (channel: string, from: PageFrom): Edge => {
		switch (from._tag) {
			case "Newest": {
				return PAST_THE_NEWEST
			}
			case "Seen": {
				return { at: from.at + 1, id: "" }
			}
			case "At": {
				const named = read(from.message)
				const first = named === undefined || named.parent === null ? named : read(named.parent)
				return first === undefined || first.homeType !== "channel" || first.home !== channel
					? PAST_THE_NEWEST
					: { at: first.createdAt, id: first.id }
			}
		}
	}
	return {
		get: read,

		/** Posts a message into an issue's or project's thread, or as a reply in it. */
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
					if (message.homeType === "issue") {
						openIssue(sql, message.home, "There is no issue like that to post in.")
					}
					// a direct conversation is its members' alone: a bot is never one, and to anyone
					// else it is not there
					if (
						!any(sql, `SELECT 1 FROM ${TABLES[message.homeType]} WHERE id = ?`, message.home) ||
						!mayReadHome(sql, message.homeType, message.home, actor.by)
					) {
						throw refusal("NotFound", `There is no ${message.homeType} like that to post in.`)
					}
					if (
						message.homeType !== "issue" &&
						archivedHome(sql, TABLES[message.homeType], message.home)
					) {
						throw refusal(
							"Archived",
							`This ${message.homeType} is archived. Restore it to post in it.`,
						)
					}
					if (message.homeType === "row" && archivedRow(sql, message.home)) {
						throw refusal(
							"Archived",
							"This row is in an archived table. Restore the table or its document before posting.",
						)
					}
					const parent = message.parent ?? null
					const spot = message.spot ?? null
					if (spot !== null && (message.homeType !== "doc" || parent !== null)) {
						throw refusal(
							"BadInput",
							"Only a doc's comment names the words it is about, and only a thread's first message.",
						)
					}
					// a place is a point on a design's page or on a whiteboard: a doc of words has none
					const pinnedOn =
						spot?.place === undefined
							? undefined
							: rows(sql, KindRow, "SELECT kind FROM docs WHERE id = ?", message.home)[0]?.kind
					if (spot?.place !== undefined && pinnedOn === "whiteboard") {
						// a whiteboard is one board, with no pages of its own
						if (spot.place.page !== WHITEBOARD_PAGE) {
							throw refusal(
								"BadInput",
								`A comment on a whiteboard is pinned to its one board: the page is "${WHITEBOARD_PAGE}".`,
							)
						}
					} else if (spot?.place !== undefined) {
						if (pinnedOn !== "design") {
							throw refusal(
								"BadInput",
								"Only a comment on a design or a whiteboard is pinned to a place.",
							)
						}
						// the page is one of the file's own; a design not drawn on yet has its first page alone
						const onPage = any(
							sql,
							"SELECT 1 FROM design_pages WHERE file = ? AND page = ? AND deleted = 0",
							message.home,
							spot.place.page,
						)
						const undrawn =
							spot.place.page === FIRST_PAGE &&
							!any(sql, "SELECT 1 FROM design_pages WHERE file = ?", message.home)
						if (!onPage && !undrawn) {
							throw refusal("NotFound", "There is no page like that in this design to pin to.")
						}
					}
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
					// a mirrored channel is the outside one's: only its bridge starts a thread there
					if (
						message.homeType === "channel" &&
						parent === null &&
						any(sql, "SELECT 1 FROM channels WHERE id = ? AND bridged IS NOT NULL", message.home)
					) {
						throw refusal(
							"NotAllowedHere",
							"This channel is mirrored from outside: only its bridge posts here. Reply in a thread.",
						)
					}
					if (
						message.alsoInChannel === true &&
						(parent === null || message.homeType !== "channel")
					) {
						throw refusal("BadInput", "Only a reply in a channel is sent to the channel as well.")
					}
					const author = personFor(actor)
					sql.run(
						`INSERT INTO messages (id, home_type, home, parent, author, by, body, spot_quote, spot_at, spot_item, spot_page, spot_x, spot_y, in_channel, created_at, updated_at)
						VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
						message.id,
						message.homeType,
						message.home,
						parent,
						author,
						actor.by,
						message.body,
						spot?.quote ?? null,
						spot?.at ?? null,
						spot?.item ?? null,
						spot?.place?.page ?? null,
						spot?.place?.x ?? null,
						spot?.place?.y ?? null,
						message.alsoInChannel === true ? 1 : 0,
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
				// what is brought in is the workspace's to read: never into a direct conversation
				if (
					!any(sql, `SELECT 1 FROM ${TABLES[message.homeType]} WHERE id = ?`, message.home) ||
					!mayReadHome(sql, message.homeType, message.home, "")
				) {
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
					const message = existing(id)
					// a message in a direct conversation is changed only by a member, and never by a bot
					if (!mayReadHome(sql, message.homeType, message.home, actor.by)) {
						throw refusal("NotFound", "That message is gone.")
					}
					records.edit("message", id, field, was, to, actor, key)
					return id
				}),
			),

		/**
		 * Messages with these words, newest first: not retracted ones. Those on an archived record
		 * are found too and say so (`homeArchived`), unless only active homes are requested.
		 */
		find: (
			text: string,
			take: number,
			reader: string,
			/** only what was said in this channel */
			channel?: string,
			homes: "all" | "active" = "all",
		): ReadonlyArray<MessageFound> => {
			/** The first of them, among all there are or among the newest: those are read by when they were said. */
			const first = (among: "all" | "newest") => {
				const found = containing(
					text,
					"message_words",
					"messages.body",
					among === "all" ? "messages.rowid" : "+messages.rowid",
				)
				return found.where.length === 0
					? []
					: rows(
							sql,
							Schema.Struct({ id: Schema.String }),
							`SELECT messages.id FROM messages ${homes === "active" ? HOMES : ""}
							WHERE messages.archived = 0 AND messages.placeholder = 0
								AND ${allOf(found.where)}
								AND ${readable.message()}
								${homes === "active" ? HOME_STANDS : ""}
								${channel === undefined ? "" : "AND messages.home_type = 'channel' AND messages.home = ?"}
								${among === "all" ? "" : `AND messages.created_at >= ${NEWEST_FROM}`}
							ORDER BY messages.created_at DESC, messages.id DESC LIMIT ?`,
							...found.binds,
							reader,
							...(channel === undefined ? [] : [channel]),
							take,
						)
			}
			// a page of the newest is the page: only where they do not fill it are the rest looked through.
			// One channel's are few enough to look through at once
			const newest = channel === undefined ? first("newest") : []
			const ids = newest.length < take ? first("all") : newest
			return rows(
				sql,
				FoundRow,
				`${FOUND} AND messages.id IN (SELECT value FROM json_each(?))
				ORDER BY messages.created_at DESC, messages.id DESC`,
				JSON.stringify(ids.map(({ id }) => id)),
			).map(shapedFound)
		},

		/**
		 * The messages that name a page of this app by its path ("/code/x", "/doc/x"), newest
		 * first: where it was talked about. Only ones that stand, in a home that stands, and that
		 * the reader may read.
		 */
		naming: (address: string, take: number, reader: string): ReadonlyArray<MessageFound> =>
			rows(
				sql,
				FoundRow,
				`${FOUND}
					${HOME_STANDS}
					AND messages.rowid IN (SELECT rowid FROM message_words WHERE message_words MATCH ?)
					AND instr(messages.body, ?) > 0
					AND ${readable.message()}
				ORDER BY messages.created_at DESC, messages.id DESC LIMIT ?`,
				phraseOf(address),
				address,
				reader,
				take * 5,
			)
				.filter((row) => namesPath(row.body, address))
				.slice(0, take)
				.map(shapedFound),

		/**
		 * The live projects whose thread holds a message that stands, the one
		 * talked in latest first. A project nobody has said anything in is not here.
		 */
		projectThreads: (): ReadonlyArray<ProjectThread> =>
			rows(
				sql,
				ProjectThread,
				`SELECT id, title, lastAt FROM (
					SELECT id, title, (SELECT MAX(created_at) FROM messages
						WHERE home_type = 'project' AND home = projects.id AND archived = 0) AS lastAt
					FROM projects WHERE archived = 0
				) WHERE lastAt IS NOT NULL ORDER BY lastAt DESC, id`,
			),

		/**
		 * One page of a channel's messages, replies left out: those before an edge, the newest first,
		 * or those from it on, the oldest first. `next` is the edge of the page after it that way, or
		 * null at the channel's end. It reads a page's rows, however long the channel is.
		 */
		page: (channel: string, from: PageFrom, way: PageWay, after: Edge | null): MessagePage => {
			const edge = after ?? edgeOf(channel, from)
			const read: ReadonlyArray<Message> = rows(
				sql,
				MessageRow,
				`SELECT ${COLUMNS} FROM messages
				WHERE home_type = 'channel' AND home = ? AND (parent IS NULL OR in_channel = 1)
					AND (created_at, id) ${way === "older" ? "<" : ">="} (?, ?)
				ORDER BY ${way === "older" ? "created_at DESC, id DESC" : "created_at, id"}
				LIMIT ${MESSAGES_A_PAGE + 1}`,
				channel,
				edge.at,
				edge.id,
			).map(shaped)
			// an edge is just before the message it names: the page's last going older, the first left
			// over going newer
			const named = read.at(way === "older" ? MESSAGES_A_PAGE - 1 : MESSAGES_A_PAGE)
			return {
				messages: read.slice(0, MESSAGES_A_PAGE),
				next:
					named === undefined || read.length <= MESSAGES_A_PAGE
						? null
						: { at: named.createdAt, id: named.id },
			}
		},

		/** The replies to each of these messages that has any, retracted ones left out. */
		repliesTo: (messages: ReadonlyArray<string>): ReadonlyMap<string, Replies> => {
			const found = new Map<string, Replies>()
			for (const row of rows(
				sql,
				ReplierRow,
				`SELECT parent, author, COUNT(*) AS said, MAX(created_at) AS lastAt FROM messages
				WHERE parent IN (SELECT value FROM json_each(?)) AND archived = 0
				GROUP BY parent, author ORDER BY parent, MIN(created_at), author`,
				JSON.stringify(messages),
			)) {
				const had = found.get(row.parent) ?? { count: 0, lastAt: 0, authors: [] }
				found.set(row.parent, {
					count: had.count + row.said,
					lastAt: Math.max(had.lastAt, row.lastAt),
					authors: had.authors.length < REPLIERS_SHOWN ? [...had.authors, row.author] : had.authors,
				})
			}
			return found
		},

		/** A message and the replies to it, oldest first: retracted ones too, as `thread` has them. */
		withReplies: (first: string): ReadonlyArray<Message> =>
			rows(
				sql,
				MessageRow,
				`SELECT ${COLUMNS} FROM messages WHERE id = ?1 OR parent = ?1
				ORDER BY parent IS NOT NULL, created_at, id`,
				first,
			).map(shaped),

		/**
		 * One page of a record's thread: whole conversations, each a first message and its replies, those
		 * spoken in last first, and every message oldest first. `next` is the edge of the page before it.
		 *
		 * The newest page always includes every open doc comment for its mark in the text and the
		 * conversation a link names. Only the other conversations count towards a page.
		 */
		threadPage: (
			homeType: HomeType,
			home: string,
			before: Edge | null,
			named: string | null,
		): MessagePage => {
			const onFirst = `SELECT id FROM messages WHERE ?1 = 'doc' AND home_type = ?1 AND home = ?2
				AND parent IS NULL AND resolved = 0 AND archived = 0
				UNION SELECT COALESCE(parent, id) FROM messages WHERE id = ?3`
			const found = rows(
				sql,
				Edge,
				`SELECT COALESCE(parent, id) AS id, MAX(created_at) AS at FROM messages
				WHERE home_type = ?1 AND home = ?2 AND COALESCE(parent, id) NOT IN (${onFirst})
				GROUP BY COALESCE(parent, id)
				HAVING ?4 IS NULL OR (MAX(created_at), COALESCE(parent, id)) < (?4, ?5)
				ORDER BY at DESC, id DESC LIMIT ${MESSAGES_A_PAGE + 1}`,
				homeType,
				home,
				named,
				before?.at ?? null,
				before?.id ?? null,
			)
			const page = found.slice(0, MESSAGES_A_PAGE)
			const kept: ReadonlyArray<Message> = rows(
				sql,
				MessageRow,
				`SELECT ${COLUMNS} FROM messages WHERE home_type = ?1 AND home = ?2 AND COALESCE(parent, id) IN (
					SELECT value FROM json_each(?4)
					UNION SELECT id FROM (${onFirst}) WHERE ?5
				) ORDER BY created_at, id`,
				homeType,
				home,
				named,
				JSON.stringify(page.map(({ id }) => id)),
				before === null ? 1 : 0,
			).map(shaped)
			return { messages: kept, next: found.length > page.length ? (page.at(-1) ?? null) : null }
		},

		/** A record's thread, oldest first: retracted messages too, so the thread keeps their place. */
		thread: (
			homeType: HomeType,
			home: string,
			take = -1,
			before?: string,
		): ReadonlyArray<Message> => {
			let edge = PAST_THE_NEWEST
			if (before !== undefined) {
				const message = read(before)
				if (message === undefined || message.homeType !== homeType || message.home !== home) {
					throw refusal("BadInput", "Use the first message id from this thread as beforeMessage.")
				}
				edge = { at: message.createdAt, id: message.id }
			}
			return rows(
				sql,
				MessageRow,
				`SELECT ${COLUMNS} FROM messages WHERE home_type = ? AND home = ?
				 AND (created_at, id) < (?, ?) ORDER BY created_at DESC, id DESC LIMIT ?`,
				homeType,
				home,
				edge.at,
				edge.id,
				take,
			)
				.map(shaped)
				.reverse()
		},
	}
}
