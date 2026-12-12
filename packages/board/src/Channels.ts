import { Schema } from "effect"
import { personOnly } from "./People.ts"
import type { RecordType, Records } from "./Records.ts"
import { refusal } from "./Refused.ts"
import { any, Flag, rows } from "./Sql.ts"
import type { Sql, Value } from "./Sql.ts"
import { Description, Email, Id } from "./Values.ts"
import type { Actor } from "./Values.ts"

/**
 * A channel: a place at the top of the workspace where people and agents
 * talk. It is a name and a topic; what is said in it are messages whose
 * home it is, so replies, emoji, files, mentions and unread counts are the
 * same parts an issue's thread uses.
 *
 * Every member reads and posts in every channel: there are no private ones.
 * A channel has no owner. Any person may rename, describe, archive or
 * restore one, and history says who; an agent posts but never makes,
 * renames or archives a channel. A project's talk is its own thread, not a
 * channel.
 */

/** A channel's name, shown as "# name". */
export const ChannelTitle = Schema.String.check(
	Schema.isTrimmed(),
	Schema.isMinLength(1),
	Schema.isMaxLength(80),
)

export const ChannelFields = { title: ChannelTitle, description: Description }
export const ChannelField = Schema.Literals(["title", "description", "archived"])
export type ChannelField = typeof ChannelField.Type

export const Channel = Schema.Struct({
	id: Id,
	...ChannelFields,
	createdBy: Email,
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
})
export type ChannelListed = typeof ChannelListed.Type

export const NewChannel = Schema.Struct({
	id: Id,
	title: ChannelTitle,
	description: Schema.optional(Description),
})
export type NewChannel = typeof NewChannel.Type

const Row = Schema.Struct({ ...Channel.fields, archived: Flag })
const ListedRow = Schema.Struct({ ...ChannelListed.fields, archived: Flag })
const COLUMNS =
	"channels.id, channels.title, channels.description, channels.created_by AS createdBy, channels.archived, channels.created_at AS createdAt, channels.updated_at AS updatedAt"

export const channelType: RecordType = {
	name: "channel",
	table: "channels",
	fields: ChannelFields,
	// a person's to change, and to erase: never an agent's
	mayChange: (_, actor) => personOnly("Channel", actor),
}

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
	 * People and agents name a channel by its words, so no two live channels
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
						WHERE home_type = 'channel' AND home = channels.id AND messages.archived = 0) AS lastAt
				FROM channels ${archived ? "" : "WHERE channels.archived = 0"}
				ORDER BY lower(channels.title), channels.id`,
				person,
			).map((row) => ({ ...row, archived: row.archived === 1 })),
	}
}
export type Channels = ReturnType<typeof makeChannels>
