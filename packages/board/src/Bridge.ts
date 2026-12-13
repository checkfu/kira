import { Schema } from "effect"
import { contactId } from "./Contacts.ts"
import type { Records } from "./Records.ts"
import { refusal } from "./Refused.ts"
import { any, rows } from "./Sql.ts"
import type { Sql } from "./Sql.ts"
import type { Actor } from "./Values.ts"

// A bridge mirrors an outside chat workspace's channels into Kira and sends nothing back. What it
// writes are facts from outside: a message, then maybe an edit and a delete, each delivered at
// least once and in any order. A message is made once and never overwritten; an edit only moves
// forward; a delete retracts it for good. An edit, a delete or a reply for a message not yet seen
// makes it first as a placeholder, which the message itself fills in once, keeping the newer edit
// or the delete that came first. Nothing it writes can be undone, tells anybody, or wakes a bot:
// its lines are the bridge's own, a system's, which notices and mentions pass over.
//
// No RPC or door command reaches these: only the bridge's job, with the workspace's credential,
// which no agent holds.

/** Where a bridged thing comes from: an outside system's name, and its id there. */
const Outside = Schema.String.check(Schema.isPattern(/^[a-z0-9-]{1,40}$/u))
const OutsideId = Schema.String.check(Schema.isPattern(/^[A-Za-z0-9._-]{1,120}$/u))

/** The bridge, as the actor of what it writes. */
export const BRIDGE = "bridge"
const bridged = (at: number): Actor => ({
	by: BRIDGE,
	kind: "system",
	for: null,
	door: "system",
	at,
})

/** A bridged channel's id, from the outside system's own id for it. */
export const bridgedChannelId = (system: string, outsideId: string) =>
	`bridged-${system}-${outsideId}`
/** A mirrored message's id, from the outside system's own id for it. */
export const mirroredMessageId = (system: string, outsideId: string) =>
	`mirrored-${system}-${outsideId}`

export interface Mirrored {
	readonly system: string
	/** the message's id there */
	readonly id: string
	/** the channel's id there */
	readonly channel: string
	/** the message it replies to there, if it does */
	readonly parent?: string | undefined
	/** who sent it there: their id, and their name */
	readonly from: { readonly id: string; readonly name: string }
	readonly sentAt: number
	readonly body: string
}

const MessageNow = Schema.Struct({
	placeholder: Schema.Int,
	archived: Schema.Int,
	editedAt: Schema.NullOr(Schema.Int),
})

/** An outside system's name and its ids, as a bridge may name them. */
const check = (system: string, ...ids: ReadonlyArray<string>) => {
	if (!Schema.is(Outside)(system) || !ids.every((id) => Schema.is(OutsideId)(id))) {
		throw refusal("BadInput", "That isn't an outside system's name and id.")
	}
}

export const makeBridge = (sql: Sql, records: Records) => {
	const now = (id: string) =>
		rows(
			sql,
			MessageNow,
			"SELECT placeholder, archived, mirror_edited_at AS editedAt FROM messages WHERE id = ?",
			id,
		)[0]
	/** Someone from outside, as a contact: made the first time, their name kept up to date. */
	const contact = (system: string, from: Mirrored["from"], at: number) => {
		const id = contactId(system, from.id)
		sql.run(
			`INSERT INTO contacts (id, source, source_id, name, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)
			ON CONFLICT (id) DO UPDATE SET name = excluded.name, updated_at = excluded.updated_at
				WHERE contacts.name != excluded.name`,
			id,
			system,
			from.id,
			from.name.slice(0, 200) || from.id,
			at,
			at,
		)
		return id
	}
	/** A message held for one not yet seen: no words, from nobody yet, in its channel. */
	const placeholder = (system: string, outsideId: string, channel: string | null, at: number) => {
		const id = mirroredMessageId(system, outsideId)
		if (now(id) !== undefined) {
			return id
		}
		const home = channel === null ? null : bridgedChannelId(system, channel)
		if (home === null || !any(sql, "SELECT 1 FROM channels WHERE id = ?", home)) {
			throw refusal("NotFound", "That channel isn't mirrored here.")
		}
		sql.run(
			`INSERT INTO messages (id, home_type, home, author, by, body, source, placeholder, created_at, updated_at)
			VALUES (?, 'channel', ?, ?, ?, '', ?, 1, ?, ?)`,
			id,
			home,
			BRIDGE,
			BRIDGE,
			`${system}:${outsideId}`,
			at,
			at,
		)
		records.created(
			"message",
			id,
			{ homeType: "channel", home, parent: null, body: "" },
			bridged(at),
			`bridge:${id}:held`,
		)
		return id
	}

	return {
		/** An outside channel, mirrored: made once, its id from the outside one. Its name is kept fresh. */
		channel: (system: string, outsideId: string, title: string, at: number): string =>
			sql.atomically(() => {
				check(system, outsideId)
				const id = bridgedChannelId(system, outsideId)
				if (any(sql, "SELECT 1 FROM channels WHERE id = ?", id)) {
					return id
				}
				// a name a channel here has already is told apart by where it is from
				const named = title.trim().slice(0, 80) || outsideId
				const free = !any(
					sql,
					"SELECT 1 FROM channels WHERE lower(title) = lower(?) AND archived = 0",
					named,
				)
				const shown = free ? named : `${named} (${system})`
				sql.run(
					`INSERT INTO channels (id, title, description, created_by, bridged, created_at, updated_at)
					VALUES (?, ?, '', ?, ?, ?, ?)`,
					id,
					shown,
					BRIDGE,
					`${system}:${outsideId}`,
					at,
					at,
				)
				records.created(
					"channel",
					id,
					{ title: shown, description: "" },
					bridged(at),
					`bridge:${id}`,
				)
				return id
			}),

		/**
		 * A message from outside. Made once: delivered again it changes nothing. One held as a
		 * placeholder is filled in, once, keeping a newer edit's words or the delete that came first.
		 */
		message: (seen: Mirrored): string =>
			sql.atomically(() => {
				check(
					seen.system,
					seen.id,
					seen.channel,
					seen.from.id,
					...(seen.parent === undefined ? [] : [seen.parent]),
				)
				const id = mirroredMessageId(seen.system, seen.id)
				const before = now(id)
				if (before !== undefined && before.placeholder === 0) {
					return id
				}
				const home = bridgedChannelId(seen.system, seen.channel)
				if (!any(sql, "SELECT 1 FROM channels WHERE id = ?", home)) {
					throw refusal("NotFound", "That channel isn't mirrored here.")
				}
				// a reply's first message may not have come yet: it is held for it
				const parent =
					seen.parent === undefined
						? null
						: placeholder(seen.system, seen.parent, seen.channel, seen.sentAt)
				const author = contact(seen.system, seen.from, seen.sentAt)
				const body = seen.body.slice(0, 20_000)
				if (before === undefined) {
					sql.run(
						`INSERT INTO messages (id, home_type, home, parent, author, by, body, source, sent_at, created_at, updated_at)
						VALUES (?, 'channel', ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
						id,
						home,
						parent,
						author,
						author,
						body,
						`${seen.system}:${seen.id}`,
						seen.sentAt,
						seen.sentAt,
						seen.sentAt,
					)
					records.created(
						"message",
						id,
						{ homeType: "channel", home, parent, body },
						bridged(seen.sentAt),
						`bridge:${id}`,
					)
					return id
				}
				// filling in a placeholder: an edit that came first keeps its words
				sql.run(
					`UPDATE messages SET parent = ?, author = ?, by = ?, sent_at = ?, created_at = ?, placeholder = 0,
						body = CASE WHEN mirror_edited_at IS NULL THEN ? ELSE body END
					WHERE id = ?`,
					parent,
					author,
					author,
					seen.sentAt,
					seen.sentAt,
					body,
					id,
				)
				records.set("message", id, "placeholder", 0, bridged(seen.sentAt), `bridge:${id}`)
				return id
			}),

		/** An edit from outside: taken only when newer than the last one taken. */
		edit: (
			system: string,
			outsideId: string,
			channel: string,
			editedAt: number,
			body: string,
		): void =>
			sql.atomically(() => {
				check(system, outsideId, channel)
				const id = placeholder(system, outsideId, channel, editedAt)
				const before = now(id)
				if (before === undefined || (before.editedAt !== null && before.editedAt >= editedAt)) {
					return
				}
				sql.run("UPDATE messages SET body = ? WHERE id = ?", body.slice(0, 20_000), id)
				records.set(
					"message",
					id,
					"mirror_edited_at",
					editedAt,
					bridged(editedAt),
					`bridge:${id}:edit:${editedAt}`,
				)
			}),

		/** A delete from outside: the message is retracted for good, shown as retracted. */
		delete: (system: string, outsideId: string, channel: string, at: number): void =>
			sql.atomically(() => {
				check(system, outsideId, channel)
				const id = placeholder(system, outsideId, channel, at)
				if (now(id)?.archived === 1) {
					return
				}
				sql.run("UPDATE messages SET archived = 1 WHERE id = ?", id)
				records.set("message", id, "mirror_deleted_at", at, bridged(at), `bridge:${id}:delete`)
			}),
	}
}
export type Bridge = ReturnType<typeof makeBridge>
