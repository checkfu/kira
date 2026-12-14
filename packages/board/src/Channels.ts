import { Effect, Schema } from "effect"
import { personOnly } from "./People.ts"
import type { RecordType, Records } from "./Records.ts"
import { refusal } from "./Refused.ts"
import { MAY_ACT_NOW } from "./Bots.ts"
import { any, Flag, rows } from "./Sql.ts"
import type { Sql, Value } from "./Sql.ts"
import { Description, Id } from "./Values.ts"
import type { Actor } from "./Values.ts"

/**
 * A channel: a place at the top of the workspace where people and bots
 * talk. It is a name and a topic; what is said in it are messages whose
 * home it is, so replies, emoji, files, mentions and unread counts are the
 * same parts an issue's thread uses.
 *
 * Every member reads and posts in every channel but a direct or a private one. A direct
 * conversation is a channel only its members read: people, fixed when one of them starts it, and
 * one for each set of people. A private channel is a named channel only its members read: its
 * maker is the first, and a member adds others or leaves, each a line of the channel's history
 * (field "members": who came in is its `now`, who went its `was`). Whether a person may read a
 * channel, or anything said in it, is one rule: `readable` below, and every read of a channel or
 * its messages goes through it. A bot is never a member; one acting for a person reads what that
 * person may.
 * A channel has no owner. Any person who reads it may rename, describe, archive or
 * restore one, and history says who; a bot posts but never makes,
 * renames or archives a channel. A project's talk is its own thread, not a
 * channel.
 *
 * A person may set a channel's listener: a bot that is told of every top-level message a
 * person posts there naming nobody, as if it had been named. It answers with what it already
 * may do, under the same approvals: hearing gives it nothing new.
 */

/** A channel's name, shown as "# name". */
export const ChannelTitle = Schema.String.check(
	Schema.isTrimmed(),
	Schema.isMinLength(1),
	Schema.isMaxLength(80),
)

export const ChannelFields = {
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
	/** Where a bridge mirrors it from, '<system>:<its id there>'; null for a channel of Kira's own. */
	bridged: Schema.NullOr(Schema.String).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
	/** A direct conversation: only its members read it. False for a channel from before. */
	direct: Schema.Boolean.pipe(Schema.withDecodingDefaultKey(Effect.succeed(false))),
	/**
	 * A private channel: only its members read it, and a member adds others. False for every other
	 * channel, a direct conversation too, and for one from before channels could be private.
	 */
	private: Schema.Boolean.pipe(Schema.withDecodingDefaultKey(Effect.succeed(false))),
	/** A direct conversation's or a private channel's members, by address; none for any other channel. */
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
	automation: "never",
	// no trigger fires on a direct conversation's message (Automations.heard)
	automation_run: "never",
	// the workspace's labels: issues carry them, never a conversation
	label: "never",
} as const satisfies Record<
	string,
	"never" | "held back by itself" | "held back by its channel" | "held back by its message"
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
	"held back by its message": (alias: string) =>
		`(SELECT said.home FROM files JOIN messages AS said ON said.id = files.home WHERE files.id = ${alias}.record AND files.home_type = 'message' AND said.home_type = 'channel')`,
} satisfies { readonly [Way in Holding]: (alias: string) => string }

/**
 * Whether a channel row under `alias` is read by its members only: a direct conversation or a
 * private channel. The rule below asks it; nothing else does.
 */
const membersOnly = (alias: string) => `(${alias}.direct IS NOT NULL OR ${alias}.private = 1)`

/**
 * The one rule for who reads a channel and what is said in it: anyone in the workspace, unless it
 * is a direct conversation or a private channel; then only its members. Written once, as SQL, for
 * each place a read names a channel. Each takes the reader's address as one bind: \`?\`, or the
 * numbered one a query already uses for the reader.
 */
export const readable = {
	/** A channel row under `alias`. */
	channel: (alias = "channels", reader = "?") =>
		`(NOT ${membersOnly(alias)} OR EXISTS (SELECT 1 FROM channel_members AS member WHERE member.channel = ${alias}.id AND member.person = ${reader}))`,
	/**
	 * A message row under `alias`, wherever it is said: only a direct conversation's and a private
	 * channel's are held back.
	 */
	message: (alias = "messages", reader = "?") =>
		`(${alias}.home_type <> 'channel' OR NOT EXISTS (SELECT 1 FROM channels AS held WHERE held.id = ${alias}.home AND ${membersOnly("held")}) OR EXISTS (SELECT 1 FROM channel_members AS member WHERE member.channel = ${alias}.home AND member.person = ${reader}))`,
	/**
	 * A line of history under `alias`: a direct conversation's or a private channel's own lines,
	 * its messages' and the files said in it are held back from anyone not in it.
	 */
	change: (alias = "changes", reader = "?") =>
		`(${alias}.type NOT IN (${HELD_TYPES.map(({ type }) => `'${type}'`).join(", ")}) OR NOT EXISTS (SELECT 1 FROM channels AS held WHERE ${membersOnly("held")} AND held.id = CASE ${alias}.type ${HELD_TYPES.map(({ type, holding }) => `WHEN '${type}' THEN ${HOME_OF[holding](alias)}`).join(" ")} END AND NOT EXISTS (SELECT 1 FROM channel_members AS member WHERE member.channel = held.id AND member.person = ${reader})))`,
	/** A thread's home: a home type and an id, as two binds ahead of the reader. */
	home: () =>
		`(?1 <> 'channel' OR NOT EXISTS (SELECT 1 FROM channels AS held WHERE held.id = ?2 AND ${membersOnly("held")}) OR EXISTS (SELECT 1 FROM channel_members AS member WHERE member.channel = ?2 AND member.person = ?3))`,
}

/** Whether a person may read what is said in a thread's home: the rule above, asked of one home. */
export const mayReadHome = (sql: Sql, homeType: string, home: string, reader: string): boolean =>
	any(sql, `SELECT 1 WHERE ${readable.home()}`, homeType, home, reader)

/** Whether a person may read one line of history: the rule above, asked of one line. */
export const mayReadChange = (sql: Sql, seq: number, reader: string): boolean =>
	any(sql, `SELECT 1 FROM changes WHERE seq = ? AND ${readable.change()}`, seq, reader)

/**
 * The reader of a call, as the rule asks it: the person, or the person their own agent acts for.
 * A bot hosted in Kira is the workspace's (its chats, tasks, watches and automation runs show to
 * others), so it reads as itself, and no bot is in a direct conversation.
 */
export const readerOf = (sql: Sql, actor: Actor): string =>
	actor.kind === "agent" && any(sql, "SELECT 1 FROM hosted_bots WHERE bot = ?", actor.by)
		? actor.by
		: (actor.for ?? actor.by)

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
	"channels.id, channels.title, channels.description, channels.project, channels.listener, channels.bridged, channels.created_by AS createdBy, channels.archived, channels.created_at AS createdAt, channels.updated_at AS updatedAt, (channels.direct IS NOT NULL) AS direct, channels.private, COALESCE((SELECT json_group_array(person) FROM (SELECT person FROM channel_members WHERE channel = channels.id ORDER BY person)), '[]') AS members"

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
	check: (field, value) => {
		if (
			field === "project" &&
			typeof value === "string" &&
			!any(sql, "SELECT 1 FROM projects WHERE id = ? AND archived = 0", value)
		) {
			throw refusal("NotFound", "There's no such project.")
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
		// what is said in a private channel is its members' alone, and no bot is one
		if (field === "listener" && to !== null && channel["private"] === 1) {
			throw refusal(
				"BadInput",
				"A private channel is read by its members only: no bot listens there.",
			)
		}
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
	mayChange: (_, actor) => personOnly("Channel", actor),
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
	const nameIsFree = (title: string, except: string) => {
		if (
			any(
				sql,
				"SELECT 1 FROM channels WHERE lower(title) = lower(?) AND archived = 0 AND id <> ?",
				title,
				except,
			)
		) {
			throw refusal("NameTaken", `There's already a channel named ${title}.`)
		}
	}

	/** Whether the reader may read the channel and what is said in it: the rule, asked of one. */
	const mayRead = (id: string, reader: string): boolean =>
		any(sql, `SELECT 1 FROM channels WHERE id = ? AND ${readable.channel()}`, id, reader)

	/**
	 * A channel the reader may read, or NotFound: a direct conversation or a private channel is
	 * nothing to anyone not in it.
	 */
	const readableBy = (id: string, reader: string): Channel => {
		const channel = existing(id)
		if (!mayRead(id, reader)) {
			throw refusal("NotFound")
		}
		return channel
	}

	/** A private channel a person in it changes who is in, or why not. */
	const privateOf = (id: string, actor: Actor): Channel => {
		personOnly("Channel", actor)
		const channel = readableBy(id, actor.by)
		if (channel.direct) {
			throw refusal(
				"BadInput",
				"A direct conversation's people are fixed: start another with everyone you want in it.",
			)
		}
		if (!channel.private) {
			throw refusal("BadInput", "Everyone in the workspace reads this channel: it has no members.")
		}
		if (channel.archived) {
			throw refusal("Archived")
		}
		return channel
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

		/** The live channel with this name, whatever its case. */
		named: (title: string): Channel | undefined => {
			const [row] = rows(
				sql,
				Row,
				// a direct conversation has no name to be found by: its members open it
				`SELECT ${COLUMNS} FROM channels WHERE lower(title) = lower(?) AND archived = 0 AND direct IS NULL`,
				title.trim().replace(/^#\s*/u, ""),
			)
			return row === undefined ? undefined : shapedChannel(row)
		},

		/**
		 * Makes a channel. Only a person may. `private`: only its members read it, its maker the
		 * first of them; `open`, the default: everyone in the workspace does.
		 */
		create: (
			channel: NewChannel,
			actor: Actor,
			key: string,
			access: "open" | "private" = "open",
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
						`INSERT INTO channels (id, title, description, created_by, created_at, updated_at, private)
						VALUES (?, ?, ?, ?, ?, ?, ?)`,
						channel.id,
						channel.title,
						description,
						actor.by,
						actor.at,
						actor.at,
						access === "private" ? 1 : 0,
					)
					if (access === "private") {
						sql.run(
							"INSERT INTO channel_members (channel, person) VALUES (?, ?)",
							channel.id,
							actor.by,
						)
					}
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
					// a direct conversation or a private channel is changed only by one in it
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
					if (field === "archived" && to === false && !channel.direct) {
						nameIsFree(channel.title, id)
					}
					records.edit("channel", id, field, was, to, actor, key)
					return id
				}),
			),

		/** Erases an archived channel with everything said in it. Only a person may. */
		purge: (id: string, actor: Actor, key: string): void => {
			personOnly("Channel", actor)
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
		 * said before they joined is not news.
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
		 * Adds a person in the workspace to a private channel: one already in it may. They read it
		 * from now on, what was said before too, so who added them and when is a line of its
		 * history. One already in it is added again by nobody: no line.
		 */
		addMember: (id: string, person: string, actor: Actor, key: string): Channel =>
			existing(
				records.once(key, () => {
					privateOf(id, actor)
					const email = person.trim().toLowerCase()
					if (!any(sql, "SELECT 1 FROM people WHERE email = ? AND state = 'active'", email)) {
						throw refusal("NotFound", `${email} is not in the workspace.`)
					}
					if (
						any(sql, "SELECT 1 FROM channel_members WHERE channel = ? AND person = ?", id, email)
					) {
						return id
					}
					sql.run("INSERT INTO channel_members (channel, person) VALUES (?, ?)", id, email)
					records.noted("channel", id, "members", null, email, actor, key)
					return id
				}),
			),

		/**
		 * The person leaves a private channel: they read nothing of it from now on, and it tells
		 * them nothing; a line of its history says they went. The last one in it who can still sign
		 * in archives it instead, so no channel is left that nobody can open: one removed from the
		 * workspace before removal took people out (`removedFromWorkspace`) is still listed in it,
		 * and opens nothing.
		 */
		leave: (id: string, actor: Actor, key: string): void => {
			records.once(key, () => {
				privateOf(id, actor)
				if (
					!any(
						sql,
						`SELECT 1 FROM channel_members AS member JOIN people ON people.email = member.person
						WHERE member.channel = ? AND member.person <> ? AND people.state = 'active'`,
						id,
						actor.by,
					)
				) {
					throw refusal(
						"BadInput",
						"Nobody else in this channel can open it: add someone before you leave, or archive it.",
					)
				}
				sql.run("DELETE FROM channel_members WHERE channel = ? AND person = ?", id, actor.by)
				sql.run("DELETE FROM channel_mutes WHERE channel = ? AND person = ?", id, actor.by)
				records.noted("channel", id, "members", actor.by, null, actor, key)
				return id
			})
		},

		/**
		 * A person removed from the workspace is out of every private channel they were in, each a
		 * line of its history by whoever removed them: invited back, they read none of it again
		 * unless one in it adds them. The last one in a private channel goes all the same (a removal
		 * is never held back by a channel): it is left with nobody to open it, kept as it was. Their
		 * direct conversations keep them: what was said there is theirs too.
		 */
		removedFromWorkspace: (person: string, actor: Actor, key: string): void => {
			for (const { channel } of rows(
				sql,
				Schema.Struct({ channel: Schema.String }),
				`SELECT member.channel FROM channel_members AS member
				JOIN channels ON channels.id = member.channel
				WHERE member.person = ? AND channels.private = 1`,
				person,
			)) {
				sql.run("DELETE FROM channel_members WHERE channel = ? AND person = ?", channel, person)
				sql.run("DELETE FROM channel_mutes WHERE channel = ? AND person = ?", channel, person)
				records.noted("channel", channel, "members", person, null, actor, `${key}:out:${channel}`)
			}
		},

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
					top.author, substr(top.body, 1, ${BODY_SHOWN}) AS body,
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
