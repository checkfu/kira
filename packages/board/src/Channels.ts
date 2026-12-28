import { Effect, Schema } from "effect"
import { emailOf, personOnly } from "./People.ts"
import type { RecordType, Records } from "./Records.ts"
import { refusal } from "./Refused.ts"
import { openProject } from "./ProjectOpen.ts"
import { reachedBy, readBy } from "./BotReach.ts"
import { MAY_ACT_NOW } from "./Bots.ts"
import { SKILL_SEEN_BY } from "./Skills.ts"
import { any, Flag, rows } from "./Sql.ts"
import type { Sql, Value } from "./Sql.ts"
import { Description, Id, personFor } from "./Values.ts"
import type { Actor } from "./Values.ts"

/**
 * A channel: a place at the top of the workspace where people and bots
 * talk. It is a name and a topic; what is said in it are messages whose
 * home it is, so replies, emoji, files, mentions and unread counts are the
 * same parts an issue's thread uses.
 *
 * A small team's workspace: everything is open. Every member reads and posts in every channel
 * but a direct conversation, a channel only its members read: people, fixed when one of them
 * starts it, and one for each set of people. A channel stored as private, from before every
 * channel was open, reads as open: its flag and its members' rows stay, and nothing reads them.
 * Whether a person may read a channel, or anything said in it, is one rule: `readable` below, and
 * every read of a channel or its messages goes through it. A bot is never a member; one acting
 * for a person reads what that person may.
 * A channel has no owner. Any person who reads it may rename, describe, archive or
 * restore one, and history says who; a bot posts but never makes,
 * renames or archives a channel. A project's talk is its own thread, not a
 * channel.
 *
 * A person may set a channel's listener: a bot that is told of every top-level message a
 * person posts there naming nobody, as if it had been named. It answers with what it already
 * may do, under the same approvals: hearing gives it nothing new. They choose among the bots they
 * may use: their own, and those shared with them. Whichever listens, anyone may take it out.
 */

/** A channel's name, shown as "# name". */
const ChannelTitle = Schema.String.check(
	Schema.isTrimmed(),
	Schema.isMinLength(1),
	Schema.isMaxLength(80),
)

const ChannelFields = {
	title: ChannelTitle,
	description: Description,
	/** The project it is about, if any: it shows on that project's page. */
	project: Schema.NullOr(Id),
	/**
	 * The bot that hears what people say there to nobody in particular, or none. A person sets
	 * it, and only to a bot that is connected and not paused; disconnecting the bot clears it.
	 */
	listener: Schema.NullOr(Id),
}
export const ChannelField = Schema.Literals([
	"title",
	"description",
	"project",
	"listener",
	"archived",
])
export type ChannelField = typeof ChannelField.Type

export const Channel = Schema.Struct({
	id: Id,
	...ChannelFields,
	// a channel from before a channel could name a project names none
	project: Schema.NullOr(Id).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
	// nor a listener, from before a channel could have one
	listener: Schema.NullOr(Id).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
	/** Where a bridge mirrors it from, '<system>:<its id there>'; null for a channel of kira's own. */
	bridged: Schema.NullOr(Schema.String).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
	/** A direct conversation: only its members read it. False for a channel from before. */
	direct: Schema.Boolean.pipe(Schema.withDecodingDefaultKey(Effect.succeed(false))),
	/**
	 * Always false: every channel is open. Kept so a page from before, which reads it, still
	 * decodes the answer.
	 */
	private: Schema.Boolean.pipe(Schema.withDecodingDefaultKey(Effect.succeed(false))),
	/** A direct conversation's members, by address; none for any other channel. */
	members: Schema.Array(Schema.String).pipe(Schema.withDecodingDefaultKey(Effect.succeed([]))),
	/** a member's address; "bridge" for a channel a bridge mirrors in */
	createdBy: Schema.String,
	archived: Schema.Boolean,
	createdAt: Schema.Int,
	updatedAt: Schema.Int,
})
export type Channel = typeof Channel.Type

/** A channel as the sidebar lists it for one person. */
export const ChannelListed = Schema.Struct({
	...Channel.fields,
	/** Messages there since the person last looked that aren't their own. */
	unread: Schema.Int,
	/**
	 * The ones that call the person: by name, or all at once with @channel or @here. One of their own
	 * bot's among them, where it needs them (`Actor.bare`), which `unread` leaves out as theirs.
	 */
	mentions: Schema.Int.pipe(Schema.withDecodingDefaultKey(Effect.succeed(0))),
	/** When the latest message was posted; null in a channel nobody has posted in. */
	lastAt: Schema.NullOr(Schema.Int),
	/** The person muted it: it tells them only of a mention, and its count is not shown. */
	muted: Schema.Boolean.pipe(Schema.withDecodingDefaultKey(Effect.succeed(false))),
	/**
	 * Where the person last looked: what came after is new to them, and the count above counts it.
	 * When they joined, if they have not looked; null for someone the board does not know.
	 */
	seenAt: Schema.NullOr(Schema.Int).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
})
export type ChannelListed = typeof ChannelListed.Type

export const NewChannel = Schema.Struct({
	id: Id,
	title: ChannelTitle,
	description: Schema.optional(Description),
})
export type NewChannel = typeof NewChannel.Type

const Row = Schema.Struct({
	...Channel.fields,
	archived: Flag,
	direct: Flag,
	private: Flag,
	members: Schema.fromJsonString(Schema.Array(Schema.String)),
})

/**
 * Every type of record that has history, and whether a line of it can be of a direct
 * conversation: `never`, or held back by what it is of. `RecordType.name` is a key of this table,
 * so a new type of record does not compile without a row here. Reactions, follows, read marks,
 * mutes and notices are no records: they write no line of history (and each is read through the
 * rule where it is read).
 */
export const HISTORY_IN_A_DIRECT = {
	issue: "never",
	project: "never",
	// a session can't start from a direct conversation (CodeStart)
	code_session: "never",
	// what is said of a session's lines: no session starts from a direct conversation. One on a
	// person's machine has a rule of its own (`readable.comment`)
	code_comment: "never",
	message: "held back by its channel",
	suggestion: "never",
	update: "never",
	// links join issues and projects only (LinkEndType)
	link: "never",
	file: "held back by its message",
	contact: "never",
	// attachments hang on issues and projects only (AttachmentHome)
	attachment: "never",
	channel: "held back by itself",
	connection: "never",
	tool: "never",
	standing: "never",
	doc: "never",
	view: "never",
	table: "never",
	row: "never",
	error: "never",
	deploy: "never",
	dashboard: "never",
	// a workspace's model keys: the whole workspace's, never a conversation's
	model_key: "never",
	automation: "never",
	// no trigger fires on a direct conversation's message (Automations.heard)
	automation_run: "never",
	// the workspace's labels: issues carry them, never a conversation
	label: "never",
	// a project's steps: issues of the project belong to one, never a conversation
	milestone: "never",
	// the workspace's cycles: issues are planned into them, never a conversation
	cycle: "never",
	// what a bot was told: bots are the workspace's, never a conversation's
	hosted_bot: "never",
	// a group of a person's own bots: theirs alone, never a conversation
	bot_group: "never",
	// how a job is done, for any bot: the workspace's, never a conversation's
	skill: "never",
	// what every bot here reads: the workspace's, never a conversation's
	shared_note: "never",
	// the workspace's templates for new issues: never a conversation's
	template: "never",
	// the workspace's own row, which holds its issue prefix: never a conversation's
	workspace: "never",
	// a pin is a message's, in a channel or a direct conversation: held back by its channel
	pin: "held back by its pin",
} as const satisfies Record<
	string,
	| "never"
	| "held back by itself"
	| "held back by its channel"
	| "held back by its message"
	| "held back by its pin"
>
export type RecordTypeName = keyof typeof HISTORY_IN_A_DIRECT
type Holding = Exclude<(typeof HISTORY_IN_A_DIRECT)[RecordTypeName], "never">
const HELD_TYPES = Object.entries(HISTORY_IN_A_DIRECT).flatMap(([type, holding]) =>
	holding === "never" ? [] : [{ type, holding }],
)

/** For each way a line is held back, the channel it is of, as SQL over the line under `alias`. */
const HOME_OF = {
	"held back by itself": (alias: string) => `${alias}.record`,
	"held back by its channel": (alias: string) =>
		`(SELECT home FROM messages WHERE id = ${alias}.record AND home_type = 'channel')`,
	"held back by its pin": (alias: string) =>
		`(SELECT channel FROM channel_pins WHERE id = ${alias}.record)`,
	"held back by its message": (alias: string) =>
		`(SELECT said.home FROM files JOIN messages AS said ON said.id = files.home WHERE files.id = ${alias}.record AND files.home_type = 'message' AND said.home_type = 'channel')`,
} satisfies { readonly [Way in Holding]: (alias: string) => string }

/**
 * Whether a channel row under `alias` is read by its members only: a direct conversation, and
 * nothing else. Its `private` column is not asked: every channel is open. The rule below asks it;
 * nothing else does.
 */
const membersOnly = (alias: string) => `(${alias}.direct IS NOT NULL)`

/** Whether a thread's home, as two SQL values, is a bot's old memory doc, which nobody opens (Docs.ts). */
const onMemoryDoc = (type: string, id: string) =>
	`(${type} = 'doc' AND EXISTS (SELECT 1 FROM docs AS old WHERE old.id = ${id} AND old.memory_of IS NOT NULL))`

/**
 * The one rule for who reads a channel and what is said in it: anyone in the workspace, unless it
 * is a direct conversation; then only its members. Written once, as SQL, for
 * each place a read names a channel. Each takes the reader's address as one bind: \`?\`, or the
 * numbered one a query already uses for the reader.
 */
export const readable = {
	/** A channel row under `alias`. */
	channel: (alias = "channels", reader = "?") =>
		`(NOT ${membersOnly(alias)} OR EXISTS (SELECT 1 FROM channel_members AS member WHERE member.channel = ${alias}.id AND member.person = ${reader}))`,
	/**
	 * A message row under `alias`, wherever it is said: a direct conversation's are held back from
	 * anyone not in it, and what was said on a bot's old memory doc from everyone, as the doc is.
	 */
	message: (alias = "messages", reader = "?") =>
		`(NOT ${onMemoryDoc(`${alias}.home_type`, `${alias}.home`)} AND (${alias}.home_type <> 'channel' OR NOT EXISTS (SELECT 1 FROM channels AS held WHERE held.id = ${alias}.home AND ${membersOnly("held")}) OR EXISTS (SELECT 1 FROM channel_members AS member WHERE member.channel = ${alias}.home AND member.person = ${reader})))`,
	/**
	 * A comment on a session's lines, under `alias`: on a session of a person's machine only theirs
	 * to read, as the files it is on are (CodeComments.ts).
	 */
	comment: (alias = "code_comments", reader = "?") =>
		`EXISTS (SELECT 1 FROM code_sessions AS talked WHERE talked.id = ${alias}.session AND (talked.machine IS NULL OR talked.owner = ${reader}))`,
	/**
	 * A line of history under `alias`: a direct conversation's own lines, its messages' and the
	 * files said in it are held back from anyone not in it, a comment's from who may not read
	 * the comment, a bot's old memory doc's, a chat's with a bot and a group of bots' from all but
	 * their person, a hosted bot's from who may not open the bot, but for the bot itself (which folders of its
	 * person's computer it works in, from all but them), and a
	 * skill's draft's from all but whom it is for and the bot that wrote it. The reader is named
	 * once, so it stays one bind however many rules ask for it. It reads the line's type, record and
	 * field: a line made up to ask with has all three.
	 */
	change: (alias = "changes", reader = "?") =>
		`(${alias}.type NOT IN (${["code_comment", "doc", "skill", "code_session", "bot_group", "hosted_bot", ...HELD_TYPES.map(({ type }) => type)].map((type) => `'${type}'`).join(", ")}) OR EXISTS (SELECT 1 FROM (SELECT ${reader} AS person) AS reading WHERE CASE WHEN ${alias}.type = 'code_comment' THEN EXISTS (SELECT 1 FROM code_comments AS said_there WHERE said_there.id = ${alias}.record AND ${readable.comment("said_there", "reading.person")}) WHEN ${alias}.type = 'doc' THEN ${readable.memoryDoc(`${alias}.record`, "reading.person")} WHEN ${alias}.type = 'skill' THEN NOT EXISTS (SELECT 1 FROM skills WHERE skills.id = ${alias}.record AND NOT ${SKILL_SEEN_BY("reading.person")}) OR EXISTS (SELECT 1 FROM changes AS wrote WHERE wrote.type = 'skill' AND wrote.record = ${alias}.record AND wrote.field = 'created' AND wrote.by = reading.person) WHEN ${alias}.type = 'message' AND EXISTS (SELECT 1 FROM messages AS noted WHERE noted.id = ${alias}.record AND ${onMemoryDoc("noted.home_type", "noted.home")}) THEN 0 WHEN ${alias}.type = 'code_session' THEN NOT EXISTS (SELECT 1 FROM code_sessions AS chat WHERE chat.id = ${alias}.record AND chat.bot IS NOT NULL AND chat.owner <> reading.person) WHEN ${alias}.type = 'bot_group' THEN NOT EXISTS (SELECT 1 FROM bot_groups AS theirs WHERE theirs.id = ${alias}.record AND theirs.person <> reading.person) WHEN ${alias}.type = 'hosted_bot' THEN (${alias}.field <> 'machine_folders' OR EXISTS (SELECT 1 FROM bots AS whose WHERE whose.id = ${alias}.record AND whose.owner = reading.person)) AND (${alias}.record = reading.person OR NOT EXISTS (SELECT 1 FROM hosted_bots AS h JOIN bots AS b ON b.id = h.bot WHERE h.bot = ${alias}.record AND NOT ${readBy("reading.person")})) ELSE NOT EXISTS (SELECT 1 FROM channels AS held WHERE ${membersOnly("held")} AND held.id = CASE ${alias}.type ${HELD_TYPES.map(({ type, holding }) => `WHEN '${type}' THEN ${HOME_OF[holding](alias)}`).join(" ")} END AND NOT EXISTS (SELECT 1 FROM channel_members AS member WHERE member.channel = held.id AND member.person = reading.person)) END))`,
	/**
	 * A line of a doc's history, under the column naming the doc: a bot's old memory doc's are
	 * its person's alone, as the doc is (Docs.ts). The reader is one bind.
	 */
	memoryDoc: (record: string, reader = "?") =>
		`(${record} NOT IN (SELECT id FROM docs WHERE memory_of IS NOT NULL AND memory_of NOT IN (SELECT id FROM bots WHERE owner = ${reader})))`,
	/** A thread's home: a home type and an id, as two binds ahead of the reader. */
	home: () =>
		`(NOT ${onMemoryDoc("?1", "?2")} AND (?1 <> 'channel' OR NOT EXISTS (SELECT 1 FROM channels AS held WHERE held.id = ?2 AND ${membersOnly("held")}) OR EXISTS (SELECT 1 FROM channel_members AS member WHERE member.channel = ?2 AND member.person = ?3)))`,
}

/** Whether a person may read what is said in a thread's home: the rule above, asked of one home. */
export const mayReadHome = (sql: Sql, homeType: string, home: string, reader: string): boolean =>
	any(sql, `SELECT 1 WHERE ${readable.home()}`, homeType, home, reader)

/** Whether a person may read one line of history: the rule above, asked of one line. */
export const mayReadChange = (sql: Sql, seq: number, reader: string): boolean =>
	any(sql, `SELECT 1 FROM changes WHERE seq = ? AND ${readable.change()}`, seq, reader)

/**
 * The reader of a call, as the rule asks it: the person, or the person their own agent acts for.
 * A bot hosted in kira is the workspace's (its chats, tasks, watches and automation runs show to
 * others), so it reads as itself, and no bot is in a direct conversation. Nor is an
 * automation's run, whoever it runs as: every member reads what its steps took in and gave back.
 */
export const readerOf = (sql: Sql, actor: Actor): string =>
	actor.run !== undefined
		? `run:${actor.run}`
		: actor.kind === "agent" && any(sql, "SELECT 1 FROM hosted_bots WHERE bot = ?", actor.by)
			? actor.by
			: personFor(actor)

/** The most people one direct conversation holds, its starter among them. */
export const DIRECT_MOST = 9

export const NewDirect = Schema.Struct({
	id: Id,
	/** The others in it, by address: one to eight people. Its starter is in it too. */
	with: Schema.Array(Schema.String).check(
		Schema.isMinLength(1),
		Schema.isMaxLength(DIRECT_MOST - 1),
	),
})
export type NewDirect = typeof NewDirect.Type
/** BODY_SHOWN: how much of a thread's first message a person's threads list shows. */
const BODY_SHOWN = 280

/** THREADS_LISTED: the most threads one person's list holds, latest talk first. */
const THREADS_LISTED = 100

/** A thread in a channel that a person follows, as their threads list shows it. */
export const ThreadMine = Schema.Struct({
	/** Its first message, which names the thread. */
	top: Id,
	channel: Id,
	channelTitle: Schema.String,
	author: Schema.String,
	/** Who wrote it for its author: the author, or their bot; empty from a server before this. */
	by: Schema.String.pipe(Schema.withDecodingDefaultKey(Effect.succeed(""))),
	/** The start of what the first message says. */
	body: Schema.String,
	replies: Schema.Int,
	/** When it was last replied to, or started if nobody has replied. */
	lastAt: Schema.Int,
	/** Replies since the person last looked that aren't their own. */
	unread: Schema.Int,
	/** Its channel is muted for the person: its count is not shown. */
	muted: Schema.Boolean,
})
export type ThreadMine = typeof ThreadMine.Type

const ThreadRow = Schema.Struct({ ...ThreadMine.fields, muted: Flag })

const ListedRow = Schema.Struct({
	...ChannelListed.fields,
	archived: Flag,
	muted: Flag,
	direct: Flag,
	private: Flag,
	members: Schema.fromJsonString(Schema.Array(Schema.String)),
})
const COLUMNS =
	"channels.id, channels.title, channels.description, channels.project, channels.listener, channels.bridged, channels.created_by AS createdBy, channels.archived, channels.created_at AS createdAt, channels.updated_at AS updatedAt, (channels.direct IS NOT NULL) AS direct, 0 AS private, CASE WHEN channels.direct IS NULL THEN '[]' ELSE COALESCE((SELECT json_group_array(person) FROM (SELECT person FROM channel_members WHERE channel = channels.id ORDER BY person)), '[]') END AS members"

/** A channel as stored, as its answer reads. */
const shapedChannel = <
	R extends { readonly archived: 0 | 1; readonly direct: 0 | 1; readonly private: 0 | 1 },
>(
	row: R,
): Omit<R, "archived" | "direct" | "private"> & {
	readonly archived: boolean
	readonly direct: boolean
	readonly private: boolean
} => ({
	...row,
	archived: row.archived === 1,
	direct: row.direct === 1,
	private: row.private === 1,
})

export const channelType = (sql: Sql): RecordType => ({
	name: "channel",
	table: "channels",
	fields: ChannelFields,
	archivedTakes: ["title"],
	check: (field, value, back = false) => {
		if (field === "project" && typeof value === "string") {
			openProject(sql, value, "There's no such project.", back)
		}
		if (
			field === "listener" &&
			typeof value === "string" &&
			!any(sql, `SELECT 1 FROM bots WHERE id = ? AND ${MAY_ACT_NOW()}`, value)
		) {
			throw refusal("BadInput", "Only a bot that is connected and not paused can listen.")
		}
	},
	checkChange: (channel, field, to) => {
		// a channel mirrored from outside hears only its bridge, so a listener there would never wake
		if (
			field === "listener" &&
			to !== null &&
			channel["bridged"] !== null &&
			channel["bridged"] !== undefined
		) {
			throw refusal(
				"BadInput",
				"A channel mirrored from outside has no listener: only its bridge posts there.",
			)
		}
	},
	// a person's to change, and to erase: never a bot's
	mayChange: (channel, actor, field, undoing, to) => {
		personOnly("Channel", actor)
		if (
			undoing &&
			actor.door === "import" &&
			field === "archived" &&
			to === true &&
			any(
				sql,
				"SELECT 1 FROM messages WHERE home_type = 'channel' AND home = ? AND archived = 0",
				String(channel["id"]),
			)
		) {
			throw refusal("Changed", "This channel still has messages, so it stays open.")
		}
		// an undo that puts a bot back chooses it as the picker does; a connected app is only its person's
		if (
			field === "listener" &&
			typeof to === "string" &&
			to !== channel["listener"] &&
			!any(
				sql,
				`SELECT 1 FROM bots AS b LEFT JOIN hosted_bots AS h ON h.bot = b.id WHERE b.id = ?1 AND ${reachedBy("?2")}`,
				to,
				emailOf(actor.by),
			)
		) {
			throw refusal(
				"NotYours",
				"Only your own bots, and bots shared with you, are yours to set here.",
			)
		}
	},
})

export const makeChannels = (sql: Sql, records: Records) => {
	const read = (id: string): Channel | undefined => {
		const [row] = rows(sql, Row, `SELECT ${COLUMNS} FROM channels WHERE id = ?`, id)
		return row === undefined ? undefined : shapedChannel(row)
	}
	const existing = (id: string): Channel => {
		const channel = read(id)
		if (channel === undefined) {
			throw refusal("NotFound")
		}
		return channel
	}
	/**
	 * People and bots name a channel by its words, so no two live channels
	 * share a name, whatever its case.
	 */
	const nameIsFree = (title: string, except: string, then = "") => {
		const [there] = rows(
			sql,
			Schema.Struct({ title: Schema.String }),
			"SELECT title FROM channels WHERE lower(title) = lower(?) AND archived = 0 AND id <> ?",
			title,
			except,
		)
		if (there !== undefined) {
			throw refusal(
				"NameTaken",
				`There's already a channel named ${there.title}${there.title === title ? "" : " (names ignore case)"}.${then}`,
			)
		}
	}

	/** Whether the reader may read the channel and what is said in it: the rule, asked of one. */
	const mayRead = (id: string, reader: string): boolean =>
		any(sql, `SELECT 1 FROM channels WHERE id = ? AND ${readable.channel()}`, id, reader)

	/**
	 * A channel the reader may read, or NotFound: a direct conversation is nothing to anyone not
	 * in it.
	 */
	const readableBy = (id: string, reader: string): Channel => {
		const channel = existing(id)
		if (!mayRead(id, reader)) {
			throw refusal("NotFound")
		}
		return channel
	}

	/**
	 * Why nobody is added to a channel or leaves one: a direct conversation's people are fixed, and
	 * every other channel is open to everyone. A page or an agent from before, when channels could
	 * be private, asks still: it is told so in words. To anyone not in a direct conversation it is
	 * not there.
	 */
	const noMembers = (id: string, actor: Actor): never => {
		personOnly("Channel", actor)
		const channel = readableBy(id, actor.by)
		throw channel.direct
			? refusal(
					"BadInput",
					"A direct conversation's people are fixed: start another with everyone you want in it.",
				)
			: refusal(
					"BadInput",
					"Channels are open to everyone in the workspace: there is nobody to add, and nothing to leave.",
				)
	}

	return {
		get: read,
		readableBy,
		mayRead,

		/**
		 * Starts a direct conversation with the people named, or opens the one they have: one for
		 * each set of people, its starter among them. Only a person may, and only with people in the
		 * workspace; a conversation with nobody else is one's own notes. Its members are fixed.
		 */
		start: (direct: NewDirect, actor: Actor, key: string): Channel =>
			existing(
				records.once(key, () => {
					personOnly("Channel", actor)
					if (!Schema.is(NewDirect)(direct)) {
						throw refusal(
							"BadInput",
							`A direct conversation holds one to ${DIRECT_MOST - 1} others.`,
						)
					}
					const members = [
						...new Set([actor.by, ...direct.with].map((each) => each.trim().toLowerCase())),
					].toSorted()
					for (const member of members) {
						if (!any(sql, "SELECT 1 FROM people WHERE email = ? AND state = 'active'", member)) {
							throw refusal("NotFound", `${member} is not in the workspace.`)
						}
					}
					const set = members.join(",")
					const [had] = rows(
						sql,
						Schema.Struct({ id: Schema.String }),
						"SELECT id FROM channels WHERE direct = ?",
						set,
					)
					if (had !== undefined) {
						return had.id
					}
					if (read(direct.id) !== undefined) {
						throw refusal("IdTaken")
					}
					// its title is its id: no name to take from a channel, and none to find it by
					sql.run(
						`INSERT INTO channels (id, title, description, created_by, created_at, updated_at, direct)
						VALUES (?, ?, '', ?, ?, ?, ?)`,
						direct.id,
						direct.id,
						actor.by,
						actor.at,
						actor.at,
						set,
					)
					for (const member of members) {
						sql.run(
							"INSERT INTO channel_members (channel, person) VALUES (?, ?)",
							direct.id,
							member,
						)
					}
					records.created("channel", direct.id, { title: direct.id, description: "" }, actor, key)
					return direct.id
				}),
			),

		/**
		 * The live channel with this name, whatever its case, or with this id: an automation's step
		 * keeps the id, so a rename does not lose it.
		 */
		named: (title: string): Channel | undefined => {
			const [row] = rows(
				sql,
				Row,
				// a direct conversation has no name to be found by: its members open it
				`SELECT ${COLUMNS} FROM channels WHERE (lower(title) = lower(?) OR id = ?) AND archived = 0 AND direct IS NULL ORDER BY id = ?`,
				title.trim().replace(/^#\s*/u, ""),
				title.trim(),
				title.trim(),
			)
			return row === undefined ? undefined : shapedChannel(row)
		},
		/** The archived channel with this name, whatever its case, or with this id: the newest one so named. */
		archivedNamed: (title: string): Channel | undefined => {
			const [row] = rows(
				sql,
				Row,
				`SELECT ${COLUMNS} FROM channels WHERE (lower(title) = lower(?) OR id = ?) AND archived = 1 AND direct IS NULL ORDER BY id = ? DESC, created_at DESC`,
				title.trim().replace(/^#\s*/u, ""),
				title.trim(),
				title.trim(),
			)
			return row === undefined ? undefined : shapedChannel(row)
		},

		/**
		 * Refuses, in words, the call from before that made a private channel: every channel is open,
		 * and one asked for as private is never made open in its stead.
		 */
		refusePrivate: (actor: Actor): never => {
			personOnly("Channel", actor)
			throw refusal(
				"BadInput",
				"Every channel is open to everyone in the workspace: make an open channel, or start a direct conversation with the people you want.",
			)
		},

		/**
		 * Makes a channel, open to everyone in the workspace, as every channel is. Only a person may.
		 * `_access` is what a caller from before asks, "private" too: taken, and not read.
		 */
		create: (
			channel: NewChannel,
			actor: Actor,
			key: string,
			_access: "open" | "private" = "open",
		): Channel =>
			existing(
				records.once(key, () => {
					personOnly("Channel", actor)
					if (!Schema.is(NewChannel)(channel)) {
						throw refusal("BadInput", "A channel needs a name of 80 characters at most.")
					}
					nameIsFree(channel.title, channel.id)
					if (read(channel.id) !== undefined) {
						throw refusal("IdTaken")
					}
					const description = channel.description ?? ""
					sql.run(
						`INSERT INTO channels (id, title, description, created_by, created_at, updated_at)
						VALUES (?, ?, ?, ?, ?, ?)`,
						channel.id,
						channel.title,
						description,
						actor.by,
						actor.at,
						actor.at,
					)
					records.created("channel", channel.id, { title: channel.title, description }, actor, key)
					return channel.id
				}),
			),

		/** Renames or describes a channel, or archives or restores it. Only a person may. */
		edit: (
			id: string,
			field: ChannelField,
			was: Value,
			to: Value,
			actor: Actor,
			key: string,
		): Channel =>
			existing(
				records.once(key, () => {
					// a direct conversation is changed only by one in it
					const channel = readableBy(id, readerOf(sql, actor))
					if (channel.direct) {
						// named by its members, about nothing but them, heard by no bot: a member may
						// only put it away or bring it back
						if (field !== "archived") {
							throw refusal(
								"BadInput",
								"A direct conversation is named by its members and has no topic, project or listener.",
							)
						}
					}
					if (field === "title" && typeof to === "string") {
						nameIsFree(to, id)
					}
					// an archived channel is renamed in its details, so its name is free to come back (KIR-1391)
					if (field === "archived" && to === false && !channel.direct) {
						nameIsFree(channel.title, id, " Rename this one in its details first.")
					}
					records.edit("channel", id, field, was, to, actor, key)
					return id
				}),
			),

		/** Erases an archived channel with everything said in it. Only a person may. */
		purge: (id: string, actor: Actor, key: string): void => {
			personOnly("PurgeChannel", actor)
			records.once(key, () => {
				// a direct conversation is put away, never erased: its history names it as one, and
				// with it gone its lines would be anybody's to read
				if (readableBy(id, readerOf(sql, actor)).direct) {
					throw refusal("BadInput", "A direct conversation can be archived, not erased.")
				}
				records.purge("channel", id, actor, key)
				return id
			})
		},

		/**
		 * The channels as one person's sidebar lists them, by name: each with
		 * how much there is new to that person. With no read mark, what was
		 * said before they joined is not news. The plus keeps SQLite from the
		 * index of what each notice came of: by it, every message anyone was
		 * told of is read again for each channel.
		 */
		list: (person: string, archived = false): ReadonlyArray<ChannelListed> =>
			rows(
				sql,
				ListedRow,
				`SELECT ${COLUMNS},
					(SELECT COUNT(*) FROM messages
						WHERE home_type = 'channel' AND home = channels.id AND messages.archived = 0 AND author != ?1
							AND messages.created_at > COALESCE(
								(SELECT at FROM read_marks WHERE person = ?1 AND subject_type = 'channel' AND subject = channels.id),
								(SELECT joined_at FROM people WHERE email = ?1), -1)) AS unread,
					(SELECT COUNT(DISTINCT cause.source) FROM notice_causes AS cause
						JOIN notices ON notices.id = cause.notice
						JOIN messages ON messages.id = cause.source
						WHERE notices.person = ?1 AND notices.subject_type = 'channel' AND notices.subject = channels.id
							AND +cause.source_type = 'message' AND cause.reason = 'mention' AND cause.live = 1
							AND messages.archived = 0
							AND messages.created_at > COALESCE(
								(SELECT at FROM read_marks WHERE person = ?1 AND subject_type = 'channel' AND subject = channels.id),
								(SELECT joined_at FROM people WHERE email = ?1), -1)) AS mentions,
					COALESCE(
						(SELECT at FROM read_marks WHERE person = ?1 AND subject_type = 'channel' AND subject = channels.id),
						(SELECT joined_at FROM people WHERE email = ?1)) AS seenAt,
					(SELECT MAX(messages.created_at) FROM messages
						WHERE home_type = 'channel' AND home = channels.id AND messages.archived = 0) AS lastAt,
					EXISTS (SELECT 1 FROM channel_mutes WHERE person = ?1 AND channel = channels.id) AS muted
				FROM channels WHERE ${readable.channel("channels", "?1")} ${archived ? "" : "AND channels.archived = 0"}
				ORDER BY muted, lower(channels.title), channels.id`,
				person,
			).map(({ muted, ...row }) => ({ ...shapedChannel(row), muted: muted === 1 })),

		/** The live channels that name a project, by name: those the reader may read. */
		of: (project: string, reader: string): ReadonlyArray<Channel> =>
			rows(
				sql,
				Row,
				`SELECT ${COLUMNS} FROM channels WHERE project = ? AND archived = 0 AND direct IS NULL AND ${readable.channel()} ORDER BY lower(title), id`,
				project,
				reader,
			).map(shapedChannel),

		/**
		 * Adds nobody: every channel is open, and a direct conversation's people are fixed. Kept, as
		 * the call a page from before makes, so it is answered in words.
		 */
		addMember: (id: string, _person: string, actor: Actor, _key: string): never =>
			noMembers(id, actor),

		/**
		 * Leaves nothing: every channel is open, and a direct conversation keeps its people. Kept, as
		 * the call a page from before makes, so it is answered in words.
		 */
		leave: (id: string, actor: Actor, _key: string): never => noMembers(id, actor),

		/**
		 * The channel threads a person follows (started, replied to or followed), latest talk
		 * first: each with its replies and how many are new to them. Only live channels and
		 * threads whose first message stands; a message nobody has replied to is no thread yet. With no read mark, what came before they joined
		 * is not news.
		 */
		threads: (person: string): ReadonlyArray<ThreadMine> =>
			rows(
				sql,
				ThreadRow,
				`SELECT top.id AS top, top.home AS channel, channels.title AS channelTitle,
					top.author, top.by, substr(top.body, 1, ${BODY_SHOWN}) AS body,
					(SELECT COUNT(*) FROM messages AS reply
						WHERE reply.parent = top.id AND reply.archived = 0) AS replies,
					COALESCE((SELECT MAX(reply.created_at) FROM messages AS reply
						WHERE reply.parent = top.id AND reply.archived = 0), top.created_at) AS lastAt,
					(SELECT COUNT(*) FROM messages AS reply
						WHERE reply.parent = top.id AND reply.archived = 0 AND reply.author != ?1
							AND reply.created_at > COALESCE(
								(SELECT at FROM read_marks WHERE person = ?1 AND subject_type = 'message' AND subject = top.id),
								(SELECT joined_at FROM people WHERE email = ?1), -1)) AS unread,
					EXISTS (SELECT 1 FROM channel_mutes WHERE person = ?1 AND channel = top.home) AS muted
				FROM follows
				JOIN messages AS top ON top.id = follows.subject AND top.home_type = 'channel'
					AND top.parent IS NULL AND top.archived = 0
				JOIN channels ON channels.id = top.home AND channels.archived = 0
				WHERE follows.person = ?1 AND follows.subject_type = 'message' AND follows.following = 1
					AND EXISTS (SELECT 1 FROM messages AS reply WHERE reply.parent = top.id AND reply.archived = 0)
					AND ${readable.channel("channels", "?1")}
				ORDER BY lastAt DESC, top.id
				LIMIT ${THREADS_LISTED}`,
				person,
			).map((row) => ({ ...row, muted: row.muted === 1 })),

		/**
		 * The person has seen a channel thread's replies up to now: its count clears. Personal
		 * state: no history, and it never moves back.
		 */
		threadSeen: (top: string, actor: Actor): void => {
			personOnly("Follow", actor)
			sql.run(
				`INSERT INTO read_marks (person, subject_type, subject, at) VALUES (?, 'message', ?, ?)
				ON CONFLICT DO UPDATE SET at = MAX(at, excluded.at)`,
				actor.by,
				top,
				actor.at,
			)
		},

		/**
		 * Moves the person's read position in a channel back to just before one of its messages, so
		 * that message and what came after read as new again. Personal state: no history. Answers how
		 * many are new to them now.
		 */
		unseenFrom: (id: string, message: string, actor: Actor): number => {
			personOnly("Follow", actor)
			readableBy(id, actor.by)
			const said = rows(
				sql,
				Schema.Struct({ at: Schema.Int }),
				"SELECT created_at AS at FROM messages WHERE id = ? AND home_type = 'channel' AND home = ?",
				message,
				id,
			)[0]
			if (said === undefined) {
				throw refusal("NotFound", "There's no such message in that channel.")
			}
			sql.run(
				`INSERT INTO read_marks (person, subject_type, subject, at) VALUES (?, 'channel', ?, ?)
				ON CONFLICT DO UPDATE SET at = excluded.at`,
				actor.by,
				id,
				said.at - 1,
			)
			return (
				rows(
					sql,
					Schema.Struct({ n: Schema.Int }),
					`SELECT COUNT(*) AS n FROM messages WHERE home_type = 'channel' AND home = ?1
						AND archived = 0 AND author != ?2 AND created_at > ?3`,
					id,
					actor.by,
					said.at - 1,
				)[0]?.n ?? 0
			)
		},

		/**
		 * Mutes a channel for the person, or stops: muted, it tells them only of a mention.
		 * Personal state: no history.
		 */
		mute: (id: string, on: boolean, actor: Actor): void => {
			personOnly("Channel", actor)
			readableBy(id, actor.by)
			if (on) {
				sql.run(
					"INSERT OR IGNORE INTO channel_mutes (person, channel, at) VALUES (?, ?, ?)",
					actor.by,
					id,
					actor.at,
				)
			} else {
				sql.run("DELETE FROM channel_mutes WHERE person = ? AND channel = ?", actor.by, id)
			}
		},
	}
}
export type Channels = ReturnType<typeof makeChannels>
