import { Schema } from "effect"
import { reachedBy } from "./BotReach.ts"
import { BotId, MAY_ACT_NOW } from "./Bots.ts"
import { readable } from "./Channels.ts"
import { HomeType } from "./Messages.ts"
import { emailOf } from "./People.ts"
import { namesAPerson } from "./Notices.ts"
import type { Line } from "./Notices.ts"
import { refusal } from "./Refused.ts"
import { any, rows } from "./Sql.ts"
import type { Sql } from "./Sql.ts"
import type { Actor } from "./Values.ts"

/** How many mentions one read hands a bot, oldest first. */
export const MENTIONS_A_READ = 20

/** How long a mention waits to be read. An older one is left out, and deleted by the next read. */
export const MENTION_KEPT_MS = 30 * 24 * 60 * 60 * 1000

/** How many times a channel's listener is woken there in an hour, at most. */
export const WAKES_AN_HOUR = 30
const HOUR_MS = 60 * 60 * 1000

/** A message that names a bot, and when it did. */
const BotMention = Schema.Struct({ message: Schema.String, at: Schema.Int })
type BotMention = typeof BotMention.Type

/** A message that named a bot, or was for it as its channel's listener, while it was at its limit. */
const HeldMention = Schema.Struct({
	bot: Schema.String,
	message: Schema.String,
	at: Schema.Int,
	homeType: HomeType,
	home: Schema.String,
	parent: Schema.NullOr(Schema.String),
	body: Schema.String,
})
type HeldMention = typeof HeldMention.Type

/** A bot is named by its id: "@agent_…". Only one bot has it, whatever its app calls itself. */
const NAMED = /@(agent_[0-9a-f]{32})(?![0-9a-z_])/gu

/** The bots a message names, each once, in the order written. */
export const botsIn = (body: string): ReadonlyArray<string> => [
	...new Set([...body.matchAll(NAMED)].flatMap((match) => match[1] ?? [])),
]

/** A new message: its words, whether it is a reply, and its channel's listener if it has one. */
const Posted = Schema.Struct({
	home: Schema.String,
	body: Schema.String,
	parent: Schema.NullOr(Schema.String),
	listener: Schema.NullOr(Schema.String),
})

/**
 * Whether a channel's listener is woken by what a person posts, in a query that has `bots` as `b`
 * and may have `hosted_bots` as `h`: one that lives in kira answers with what it knows of its
 * person, so it hears only who may use it. A connected app, which nobody can share, hears everyone.
 */
const HEARS = (person: string): string => `(h.bot IS NULL OR ${reachedBy(person)})`

/**
 * What a bot heard as a listener and has not read, from whoever may use it no more, is dropped: a
 * message that names it stays. Asked in the write that changes who may use the bot.
 */
export const dropUnheard = (sql: Sql, bot: string): void => {
	sql.run(
		`DELETE FROM bot_mentions WHERE bot = ?1 AND seen_at IS NULL AND message IN (
			SELECT m.id FROM messages m WHERE instr(m.body, '@' || ?1) = 0
			AND m.id IN (SELECT n.message FROM bot_mentions n WHERE n.bot = ?1 AND n.seen_at IS NULL)
			AND NOT EXISTS (SELECT 1 FROM hosted_bots h JOIN bots b ON b.id = h.bot
				WHERE h.bot = ?1 AND ${reachedBy("m.author")}))`,
		bot,
	)
}

/** The bot an actor is. Mentions are a bot's own: a person has notices. */
const botOf = (actor: Actor): string => {
	if (actor.kind !== "agent" || !Schema.is(BotId)(actor.by)) {
		throw refusal("BadInput", "Only a bot has mentions of its own. A person has an inbox.")
	}
	return actor.by
}

/**
 * Messages that name a bot: the bot's own state about threads, as
 * notices are a person's. Plain rows beside history, never in it and never
 * undone. A row is made in one place, `tell`, in the same transaction as the
 * message, and only for a bot that is connected then.
 *
 * A mention is a request from whoever wrote it. It gives the bot nothing
 * it could not do before: what it does in answer is checked as always.
 */
export const makeBotMentions = (
	sql: Sql,
	/** Tells automations that a message newly names a bot. */
	mentioned: (bot: string, message: string, actor: Actor) => void = () => undefined,
	/** whether a bot is stopped at its monthly limit: what names it then is held, and its thread told */
	atLimit: (bot: string, now: number) => boolean = () => false,
) => {
	/** `by` says whether the message names them, or woke them as their channel's listener. */
	const name = (
		message: string,
		bots: ReadonlyArray<string>,
		actor: Actor,
		by: "name" | "listening",
	) => {
		for (const bot of bots) {
			// naming yourself tells you nothing
			if (bot === actor.by) {
				continue
			}
			// a bot hears only what it may read: never what is said in a direct conversation
			sql.run(
				`INSERT INTO bot_mentions (bot, message, at, held_at)
				SELECT bots.id, messages.id, ?, ? FROM bots JOIN messages ON messages.id = ?
				WHERE bots.id = ? AND bots.connected = 1 AND ${readable.message("messages", "bots.id")}
				ON CONFLICT DO NOTHING`,
				actor.at,
				atLimit(bot, actor.at) ? actor.at : null,
				message,
				bot,
			)
			const [kept] = rows(sql, Schema.Struct({ n: Schema.Int }), "SELECT changes() AS n")
			if (by === "name" && (kept?.n ?? 0) > 0) {
				mentioned(bot, message, actor)
			}
		}
	}
	/**
	 * Whether a channel's listener is woken now by a person's message: not one who may not use it,
	 * not while it is paused (nothing piles up for it), and at most WAKES_AN_HOUR times an hour in
	 * one channel, so a busy channel can't flood it.
	 */
	const mayWake = (bot: string, channel: string, person: string, at: number): boolean =>
		any(
			sql,
			`SELECT 1 FROM bots b LEFT JOIN hosted_bots h ON h.bot = b.id
			WHERE b.id = ?1 AND ${MAY_ACT_NOW("b")} AND ${HEARS("?2")}`,
			bot,
			person,
		) &&
		(rows(
			sql,
			Schema.Struct({ count: Schema.Int }),
			`SELECT COUNT(*) AS count FROM bot_mentions n
			JOIN messages m ON m.id = n.message AND m.home_type = 'channel' AND m.home = ?
			WHERE n.bot = ? AND n.at > ?`,
			channel,
			bot,
			at - HOUR_MS,
		)[0]?.count ?? 0) < WAKES_AN_HOUR
	/** Unread, still kept, and of a message that stands. */
	const WAITING = `FROM bot_mentions n JOIN messages m ON m.id = n.message AND m.archived = 0
		WHERE n.bot = ? AND n.seen_at IS NULL AND n.at > ?`

	return {
		/** Called for every line of history: a new message names its bots, an edit only those it newly names. */
		tell: (line: Line): void => {
			if (line.type !== "message") {
				return
			}
			if (line.field === "created") {
				const [message] = rows(
					sql,
					Posted,
					`SELECT m.home, m.body, m.parent, c.listener FROM messages m
					LEFT JOIN channels c ON m.home_type = 'channel' AND c.id = m.home
					WHERE m.id = ?`,
					line.record,
				)
				if (message === undefined) {
					return
				}
				const named = botsIn(message.body)
				// a person's top-level message in a channel, naming nobody, is for its listener, if they
				// may use it
				const heard =
					named.length === 0 &&
					message.listener !== null &&
					message.parent === null &&
					line.actor.kind === "person" &&
					!namesAPerson(message.body) &&
					mayWake(message.listener, message.home, emailOf(line.actor.by), line.actor.at)
				name(
					line.record,
					heard ? [message.listener] : named,
					line.actor,
					heard ? "listening" : "name",
				)
				return
			}
			if (line.field === "body" && typeof line.now === "string") {
				const before = new Set(typeof line.was === "string" ? botsIn(line.was) : [])
				// a bot the message names no more is asked nothing: held at its limit, it does not wake it
				const now = new Set(botsIn(line.now))
				for (const bot of before) {
					if (!now.has(bot)) {
						sql.run(
							"DELETE FROM bot_mentions WHERE bot = ? AND message = ? AND seen_at IS NULL",
							bot,
							line.record,
						)
					}
				}
				name(
					line.record,
					botsIn(line.now).filter((bot) => !before.has(bot)),
					line.actor,
					"name",
				)
			}
		},

		/**
		 * A bot reached its limit: what named it before and is not read yet is held as what names it now is,
		 * and its thread is told so, and a month that turns before it is lifted starts nothing.
		 */
		holdAtLimit: (bot: string, at: number): void => {
			sql.run(
				"UPDATE bot_mentions SET held_at = ? WHERE bot = ? AND seen_at IS NULL AND held_at IS NULL",
				at,
				bot,
			)
		},

		/** What named a bot at its limit and whose thread is not told yet, oldest first. */
		heldUntold: (take: number): ReadonlyArray<HeldMention> =>
			rows(
				sql,
				HeldMention,
				`SELECT n.bot, n.message, n.held_at AS at, m.home_type AS homeType, m.home, m.parent, m.body
				FROM bot_mentions n JOIN messages m ON m.id = n.message AND m.archived = 0
				WHERE n.held_at IS NOT NULL AND n.held_told IS NULL ORDER BY n.held_at, n.message LIMIT ?`,
				take,
			),

		heldTold: (bot: string, message: string, at: number): void => {
			sql.run(
				"UPDATE bot_mentions SET held_told = ? WHERE bot = ? AND message = ?",
				at,
				bot,
				message,
			)
		},

		/** How many messages named each bot at its limit in a month now over, and are not read. */
		heldBefore: (month: number): ReadonlyArray<{ readonly bot: string; readonly count: number }> =>
			rows(
				sql,
				Schema.Struct({ bot: Schema.String, count: Schema.Int }),
				`SELECT n.bot, COUNT(*) AS count FROM bot_mentions n
				JOIN messages m ON m.id = n.message AND m.archived = 0
				JOIN bots b ON b.id = n.bot AND b.connected = 1
				WHERE n.held_at < ? AND n.seen_at IS NULL GROUP BY n.bot`,
				month,
			),

		/** How many messages name this bot and wait to be read. */
		count: (actor: Actor): number =>
			rows(
				sql,
				Schema.Struct({ count: Schema.Int }),
				`SELECT COUNT(*) AS count ${WAITING}`,
				botOf(actor),
				actor.at - MENTION_KEPT_MS,
			)[0]?.count ?? 0,

		/**
		 * The oldest messages that name this bot and it has not read, and how
		 * many more wait. Reading marks seen what is handed back, nothing else;
		 * mentions too old to keep are deleted here, so no job is needed.
		 */
		read: (
			actor: Actor,
		): { readonly mentions: ReadonlyArray<BotMention>; readonly more: number } => {
			const bot = botOf(actor)
			const since = actor.at - MENTION_KEPT_MS
			return sql.atomically(() => {
				sql.run("DELETE FROM bot_mentions WHERE bot = ? AND at <= ?", bot, since)
				const mentions = rows(
					sql,
					BotMention,
					`SELECT n.message, n.at ${WAITING} ORDER BY n.at, n.message LIMIT ?`,
					bot,
					since,
					MENTIONS_A_READ,
				)
				for (const mention of mentions) {
					sql.run(
						"UPDATE bot_mentions SET seen_at = ? WHERE bot = ? AND message = ?",
						actor.at,
						bot,
						mention.message,
					)
				}
				const more =
					rows(
						sql,
						Schema.Struct({ count: Schema.Int }),
						`SELECT COUNT(*) AS count ${WAITING}`,
						bot,
						since,
					)[0]?.count ?? 0
				return { mentions, more }
			})
		},
	}
}
export type BotMentions = ReturnType<typeof makeBotMentions>
