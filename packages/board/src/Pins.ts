import { Schema } from "effect"
import type { Channels } from "./Channels.ts"
import type { Records, RecordType } from "./Records.ts"
import { refusal } from "./Refused.ts"
import { any, rows } from "./Sql.ts"
import type { Sql } from "./Sql.ts"
import type { Actor } from "./Values.ts"
import { personFor } from "./Values.ts"

// A pin keeps a message in view in its channel. Anyone in the channel pins and unpins; each is a line
// of history, undone like any change. A pin is one record for a message: taking it off archives it,
// and pinning again brings the same one back.

/** The most a channel keeps pinned at once. */
const PINS_MOST = 50

export const Pin = Schema.Struct({
	id: Schema.String,
	channel: Schema.String,
	message: Schema.String,
	/** who pinned it, as a person or the bot acting for them */
	by: Schema.String,
	at: Schema.Int,
})
export type Pin = typeof Pin.Type

/** A pin with what it pins: the message's author, words and time, for a list of them. One whose message was deleted is not listed. */
export const PinnedMessage = Schema.Struct({
	...Pin.fields,
	author: Schema.String,
	body: Schema.String,
	said: Schema.Int,
})
export type PinnedMessage = typeof PinnedMessage.Type

const Row = Schema.Struct({ ...Pin.fields, archived: Schema.Literals([0, 1]) })
const PinnedRow = Schema.Struct({ message: Schema.String, by: Schema.String })
const COLUMNS = "id, channel, message, by, archived, updated_at AS at"

/** A message's pin, by its own id: one for each message, however often it is pinned and taken off. */
const pinIdOf = (message: string) => `pin_${message}`

export const pinType = (sql: Sql): RecordType => ({
	name: "pin",
	table: "channel_pins",
	fields: { archived: Schema.Boolean },
	// a pin comes back only while there is room, as pinning does
	checkChange: (pin, field, to) => {
		if (field === "archived" && to === false) {
			roomIn(sql, String(pin["channel"]))
		}
	},
	follow: (pin, field, to, actor) => {
		if (field === "archived" && to === false) {
			sql.run("UPDATE channel_pins SET by = ? WHERE id = ?", actor.by, String(pin["id"]))
		}
	},
})

const roomIn = (sql: Sql, channel: string) => {
	const held = rows(
		sql,
		Schema.Struct({ n: Schema.Int }),
		"SELECT COUNT(*) AS n FROM channel_pins WHERE channel = ? AND archived = 0",
		channel,
	)[0]?.n
	if ((held ?? 0) >= PINS_MOST) {
		throw refusal("NotAllowedHere", `A channel keeps ${PINS_MOST} pinned at most: unpin one first.`)
	}
}

export const makePins = (
	sql: Sql,
	records: Records,
	channels: Pick<Channels, "readableBy">,
	/** the message pinned: where it was said, and whether it stands */
	messageOf: (
		id: string,
	) => { readonly homeType: string; readonly home: string; readonly archived: boolean } | undefined,
) => {
	const rowOf = (id: string) =>
		rows(sql, Row, `SELECT ${COLUMNS} FROM channel_pins WHERE id = ?`, id)[0]
	return {
		/** A channel's pins, the newest first, for a reader who may read it. */
		list: (channel: string, reader: string): ReadonlyArray<Pin> => {
			channels.readableBy(channel, reader)
			return rows(
				sql,
				Row,
				`SELECT ${COLUMNS} FROM channel_pins WHERE channel = ? AND archived = 0
				ORDER BY updated_at DESC, id DESC`,
				channel,
			).map(({ archived: _, ...pin }) => pin)
		},

		/** Which of these messages are pinned now, and by whom each was. */
		pinnedAmong: (messages: ReadonlyArray<string>): ReadonlyMap<string, string> =>
			new Map(
				rows(
					sql,
					PinnedRow,
					`SELECT message, by FROM channel_pins
					WHERE message IN (SELECT value FROM json_each(?)) AND archived = 0`,
					JSON.stringify(messages),
				).map((row) => [row.message, row.by]),
			),

		/** Whether a message is pinned now. */
		pinned: (message: string): boolean =>
			any(sql, "SELECT 1 FROM channel_pins WHERE message = ? AND archived = 0", message),

		/**
		 * Pins a message of a channel the actor may read, or takes its pin off. Already so, it is
		 * nothing. A message that was retracted, or is no channel's, is not pinned.
		 */
		set: (message: string, on: boolean, actor: Actor, key: string): void => {
			records.once(key, () => {
				const said = messageOf(message)
				if (said === undefined || said.homeType !== "channel") {
					throw refusal("NotFound", "There's no such message in a channel.")
				}
				channels.readableBy(said.home, personFor(actor))
				const id = pinIdOf(message)
				const had = rowOf(id)
				if (!on) {
					if (had !== undefined && had.archived === 0) {
						records.edit("pin", id, "archived", false, true, actor, key)
					}
					return id
				}
				if (said.archived) {
					throw refusal("NotAllowedHere", "A retracted message is not pinned.")
				}
				if (had !== undefined && had.archived === 0) {
					return id
				}
				if (had !== undefined) {
					records.edit("pin", id, "archived", true, false, actor, key)
					return id
				}
				roomIn(sql, said.home)
				sql.run(
					`INSERT INTO channel_pins (id, channel, message, by, created_at, updated_at)
					VALUES (?, ?, ?, ?, ?, ?)`,
					id,
					said.home,
					message,
					actor.by,
					actor.at,
					actor.at,
				)
				records.created("pin", id, { channel: said.home, message }, actor, key)
				return id
			})
		},
	}
}
export type Pins = ReturnType<typeof makePins>
