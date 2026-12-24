import { Schema } from "effect"
import { EmojiMark } from "./Emoji.ts"
import { emailOf, personOnly } from "./People.ts"
import { refusal } from "./Refused.ts"
import { rows } from "./Sql.ts"
import type { BotChat } from "./HostedBots.ts"
import type { Sql } from "./Sql.ts"
import type { Actor } from "./Values.ts"

// The emoji a person puts on a bot's answers. The answers are the agent service's; the marks are
// kept here by the turn, as pins are, and are their person's alone: no line of history. A mark sends
// nothing by itself: the bot hears of the new ones with the next message that goes to it.

/** How many emoji one answer carries at most. */
const KINDS_AN_ANSWER = 20
/** The most marks a bot is told of with one message; the rest go with the next. */
const TOLD_AT_ONCE = 20
/** How much of the answer is kept beside a mark, for the bot to know which one it was. */
export const SAID_MOST = 160

export const BotReaction = Schema.Struct({ turn: Schema.String, emoji: EmojiMark })

/** A mark its bot has not heard of: the emoji, and how the answer it is on began. */
const Unheard = Schema.Struct({
	place: Schema.Int,
	emoji: Schema.String,
	said: Schema.String,
})

export const makeBotReactions = (
	sql: Sql,
	/** a chat its person may read, and one they may still talk in: each refuses one that is not theirs */
	chats: {
		readonly readChat: (id: string, actor: Actor) => BotChat
		readonly ownChat: (id: string, actor: Actor) => BotChat
	},
) => ({
	/** The caller's marks on a chat's answers, the first first. */
	of: (chat: string, actor: Actor): ReadonlyArray<typeof BotReaction.Type> => {
		chats.readChat(chat, actor)
		return rows(
			sql,
			BotReaction,
			"SELECT turn, emoji FROM bot_reply_reactions WHERE person = ? AND chat = ? ORDER BY rowid",
			emailOf(actor.by),
			chat,
		)
	},

	/** Puts the caller's emoji on an answer, or takes it off. `said` is how the answer begins. */
	set: (
		mark: {
			readonly chat: string
			readonly turn: string
			readonly emoji: string
			readonly on: boolean
			readonly said: string
		},
		actor: Actor,
	): void => {
		personOnly("ChatWithBot", actor)
		chats.ownChat(mark.chat, actor)
		const of = [emailOf(actor.by), mark.chat, mark.turn] as const
		if (!mark.on) {
			sql.run(
				"DELETE FROM bot_reply_reactions WHERE person = ? AND chat = ? AND turn = ? AND emoji = ?",
				...of,
				mark.emoji,
			)
			return
		}
		const [held] = rows(
			sql,
			Schema.Struct({ kinds: Schema.Int }),
			"SELECT count(*) AS kinds FROM bot_reply_reactions WHERE person = ? AND chat = ? AND turn = ? AND emoji <> ?",
			...of,
			mark.emoji,
		)
		if ((held?.kinds ?? 0) >= KINDS_AN_ANSWER) {
			throw refusal("BadInput", `An answer carries at most ${KINDS_AN_ANSWER} different emoji.`)
		}
		sql.run(
			`INSERT INTO bot_reply_reactions (person, chat, turn, emoji, said, at) VALUES (?, ?, ?, ?, ?, ?)
			ON CONFLICT DO NOTHING`,
			...of,
			mark.emoji,
			mark.said,
			actor.at,
		)
	},

	/** The marks on a chat's answers its bot has not heard of, the first first. */
	toTell: (chat: string): ReadonlyArray<typeof Unheard.Type> =>
		rows(
			sql,
			Unheard,
			`SELECT rowid AS place, emoji, said FROM bot_reply_reactions
			WHERE chat = ? AND told = 0 ORDER BY rowid LIMIT ${TOLD_AT_ONCE}`,
			chat,
		),

	/** The bot heard of these: they are told once. */
	told: (chat: string, heard: ReadonlyArray<typeof Unheard.Type>): void => {
		const last = heard.at(-1)
		if (last !== undefined) {
			sql.run(
				"UPDATE bot_reply_reactions SET told = 1 WHERE chat = ? AND rowid <= ?",
				chat,
				last.place,
			)
		}
	},
})
