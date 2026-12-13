import type { HomeType } from "./Messages.ts"
import { Schema } from "effect"
import { personOnly } from "./People.ts"
import { refusal } from "./Refused.ts"
import { any, rows } from "./Sql.ts"
import type { Sql } from "./Sql.ts"
import type { Actor } from "./Values.ts"

/** How many different emoji one message carries at most. */
const KINDS_A_MESSAGE = 20

/** One emoji: a few characters, none of them unseen or a space. */
export const EmojiMark = Schema.String.check(
	Schema.isMinLength(1),
	Schema.isMaxLength(32),
	Schema.isPattern(/^[^\s\p{Cc}]+$/u),
)

/** An emoji on a message, and the members who put it there, the first first. */
export const EmojiOn = Schema.Struct({
	message: Schema.String,
	emoji: EmojiMark,
	members: Schema.Array(Schema.String),
})
export type EmojiOn = typeof EmojiOn.Type

const Row = Schema.Struct({ message: Schema.String, emoji: Schema.String, member: Schema.String })

/**
 * Emoji on messages: a small mark keyed by message, emoji and member. A
 * member adds or removes only their own, and it never changes the message.
 * Adding and removing undo each other, so it is kept outside history.
 */
const Home = Schema.Struct({ home: Schema.String })

/**
 * `told` hears the home of a message whose emoji changed. Emoji are outside history, so no
 * change line says so: without it the pages on that thread learn of the emoji only when something
 * else is written there.
 */
export const makeEmoji = (sql: Sql, told: (home: string) => void = () => {}) => {
	const tell = (message: string): void => {
		const [found] = rows(sql, Home, "SELECT home FROM messages WHERE id = ?", message)
		if (found !== undefined) {
			told(found.home)
		}
	}
	return {
		/** Puts the caller's emoji on a message, or takes it off. Set the same way again, nothing changes. */
		set: (message: string, emoji: string, on: boolean, actor: Actor): void => {
			personOnly("Emoji", actor)
			if (!Schema.is(EmojiMark)(emoji)) {
				throw refusal("BadInput", "That isn't an emoji.")
			}
			if (!on) {
				sql.run(
					"DELETE FROM emoji WHERE message = ? AND emoji = ? AND member = ?",
					message,
					emoji,
					actor.by,
				)
				tell(message)
				return
			}
			if (!any(sql, "SELECT 1 FROM messages WHERE id = ? AND archived = 0", message)) {
				throw refusal("NotFound", "There is no message like that to put an emoji on.")
			}
			const kinds =
				rows(
					sql,
					Schema.Struct({ count: Schema.Int }),
					"SELECT COUNT(DISTINCT emoji) AS count FROM emoji WHERE message = ? AND emoji != ?",
					message,
					emoji,
				)[0]?.count ?? 0
			if (kinds >= KINDS_A_MESSAGE) {
				throw refusal("BadInput", `A message carries at most ${KINDS_A_MESSAGE} different emoji.`)
			}
			sql.run(
				"INSERT OR IGNORE INTO emoji (message, emoji, member, at) VALUES (?, ?, ?, ?)",
				message,
				emoji,
				actor.by,
				actor.at,
			)
			tell(message)
		},

		/** The emoji on the messages of an issue's or project's thread, in one read. */
		inThread: (homeType: HomeType, home: string): ReadonlyArray<EmojiOn> => {
			const found = new Map<string, { message: string; emoji: string; members: Array<string> }>()
			for (const row of rows(
				sql,
				Row,
				`SELECT message, emoji, member FROM emoji
			WHERE message IN (SELECT id FROM messages WHERE home_type = ? AND home = ?)
			ORDER BY at, rowid`,
				homeType,
				home,
			)) {
				const key = `${row.message}\n${row.emoji}`
				const entry = found.get(key) ?? { message: row.message, emoji: row.emoji, members: [] }
				entry.members.push(row.member)
				found.set(key, entry)
			}
			return [...found.values()]
		},
	}
}
