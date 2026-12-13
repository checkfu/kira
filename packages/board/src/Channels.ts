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
 * Every member reads and posts in every channel: there are no private ones.
 * A channel has no owner. Any person may rename, describe, archive or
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
})
export type ChannelListed = typeof ChannelListed.Type

export const NewChannel = Schema.Struct({
	id: Id,
	title: ChannelTitle,
	description: Schema.optional(Description),
})
export type NewChannel = typeof NewChannel.Type

const Row = Schema.Struct({ ...Channel.fields, archived: Flag })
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

const ListedRow = Schema.Struct({ ...ChannelListed.fields, archived: Flag, muted: Flag })
const COLUMNS =
	"channels.id, channels.title, channels.description, channels.project, channels.listener, channels.bridged, channels.created_by AS createdBy, channels.archived, channels.created_at AS createdAt, channels.updated_at AS updatedAt"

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
	// a channel mirrored from outside hears only its bridge, so a listener there would never wake
	checkChange: (channel, field, to) => {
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
		return row === undefined ? undefined : { ...row, archived: row.archived === 1 }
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

	return {
		get: read,

		/** The live channel with this name, whatever its case. */
		named: (title: string): Channel | undefined => {
			const [row] = rows(
				sql,
				Row,
				`SELECT ${COLUMNS} FROM channels WHERE lower(title) = lower(?) AND archived = 0`,
				title.trim().replace(/^#\s*/u, ""),
			)
			return row === undefined ? undefined : { ...row, archived: false }
		},

		/** Makes a channel. Only a person may. */
		create: (channel: NewChannel, actor: Actor, key: string): Channel =>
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
					if (field === "title" && typeof to === "string") {
						nameIsFree(to, id)
					}
					if (field === "archived" && to === false) {
						nameIsFree(existing(id).title, id)
					}
					records.edit("channel", id, field, was, to, actor, key)
					return id
				}),
			),

		/** Erases an archived channel with everything said in it. Only a person may. */
		purge: (id: string, actor: Actor, key: string): void => {
			personOnly("Channel", actor)
			records.once(key, () => {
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
					(SELECT MAX(messages.created_at) FROM messages
						WHERE home_type = 'channel' AND home = channels.id AND messages.archived = 0) AS lastAt,
					EXISTS (SELECT 1 FROM channel_mutes WHERE person = ?1 AND channel = channels.id) AS muted
				FROM channels ${archived ? "" : "WHERE channels.archived = 0"}
				ORDER BY muted, lower(channels.title), channels.id`,
				person,
			).map((row) => ({ ...row, archived: row.archived === 1, muted: row.muted === 1 })),

		/** The live channels that name a project, by name. */
		of: (project: string): ReadonlyArray<Channel> =>
			rows(
				sql,
				Row,
				`SELECT ${COLUMNS} FROM channels WHERE project = ? AND archived = 0 ORDER BY lower(title), id`,
				project,
			).map((row) => ({ ...row, archived: false })),

		/**
		 * The channel threads a person follows (started, replied to or followed), latest talk
		 * first: each with its replies and how many are new to them. Only live channels and
		 * threads whose first message stands. With no read mark, what came before they joined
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
			existing(id)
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
