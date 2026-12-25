import { Schema } from "effect"
import { reachedBy } from "./BotReach.ts"
import type { ChatRest } from "./ChatRest.ts"
import { DOES_WORK, emailOf } from "./People.ts"
import { refusal } from "./Refused.ts"
import { any, Flag, rows } from "./Sql.ts"
import type { Sql } from "./Sql.ts"

// A member's private conversation in their team's chat app, linked to a bot: one channel on the agent
// service for each linked member, so what they write there runs under their own vault and key, never
// anyone else's, the bot's person included. Nothing secret is kept here: the app's token went into the
// member's own vault, its signing secret to the service; what is kept is which channel it is, whose, and
// their own ID in the app, the only one it hears. A group conversation in the app is not linked.

/** The most a person links of one bot: one private conversation. */
export const ChatLink = Schema.Struct({
	/** the channel on the agent service */
	id: Schema.String,
	bot: Schema.String,
	person: Schema.String,
	/** the kind of app, as the agent service names it */
	type: Schema.String,
	/** the person's own ID in the app: only what they write is heard */
	sender: Schema.String,
	/** the path its app calls: appended to the agent service's address */
	path: Schema.String,
	createdAt: Schema.Int,
})
export type ChatLink = typeof ChatLink.Type

const COLUMNS = "id, bot, person, type, sender, path, created_at AS createdAt"

/** What a link in each table is to, there for its person still: a live bot they reach, a project not archived. */
export const LINKED_TO = {
	bot_chat_channels: `EXISTS (SELECT 1 FROM hosted_bots h JOIN bots b ON b.id = h.bot
		WHERE h.bot = bot_chat_channels.bot AND b.connected = 1 AND ${reachedBy("bot_chat_channels.person")})`,
	project_chat_channels:
		"EXISTS (SELECT 1 FROM projects p WHERE p.id = project_chat_channels.project AND p.archived = 0)",
} as const

/**
 * The standing links in a table that are over, by their channels: their person does no work here now,
 * or what they are to is gone from them.
 */
export const linksOver = (
	sql: Sql,
	table: keyof typeof LINKED_TO,
	take: number,
): ReadonlyArray<string> =>
	rows(
		sql,
		Schema.Struct({ id: Schema.String }),
		`SELECT id FROM ${table} WHERE revoked_at IS NULL
			AND NOT (${DOES_WORK(`${table}.person`)} AND ${LINKED_TO[table]}) ORDER BY id LIMIT ?`,
		take,
	).map(({ id }) => id)

/** A link the service is yet to be told rests, or goes on (`rests` null). */
export interface UntoldLink {
	readonly id: string
	readonly bot: string
	readonly person: string
	readonly sender: string
	readonly rests: ChatRest | null
}

/** How a link stands: why it rests, if it does, and whether the service is yet to be told. */
interface LinkStanding {
	readonly rests: ChatRest | null
	readonly untold: boolean
}

/** Whether the service was last told otherwise than a link is to stand now. */
const isUntold = (held: boolean, rests: ChatRest | null): boolean => held !== (rests !== null)

const Standing = Schema.Struct({
	id: Schema.String,
	bot: Schema.String,
	person: Schema.String,
	sender: Schema.String,
	held: Flag,
	paused: Flag,
})

export const makeBotChatChannels = (
	sql: Sql,
	/** whether a bot is stopped at its monthly limit, the pictures kira paid for counted */
	stopped: (bot: string, now: number) => boolean,
) => ({
	/** A person's link to a bot's chat app, if they have one standing. */
	of: (bot: string, person: string): ChatLink | undefined =>
		rows(
			sql,
			ChatLink,
			`SELECT ${COLUMNS} FROM bot_chat_channels WHERE bot = ? AND person = ? AND revoked_at IS NULL`,
			bot,
			emailOf(person),
		)[0],

	/**
	 * Why a link rests now, null when it doesn't; and whether the service is yet to be told so. Until it
	 * is, a link that rests may still be answered, and one that goes on may not be read.
	 */
	standingOf: ({ id, bot }: Pick<ChatLink, "id" | "bot">, now: number): LinkStanding => {
		const rests = any(sql, "SELECT 1 FROM bots WHERE id = ? AND paused = 1", bot)
			? "paused"
			: stopped(bot, now)
				? "limit"
				: null
		const held = any(sql, "SELECT 1 FROM bot_chat_channels WHERE id = ? AND held = 1", id)
		return { rests, untold: isUntold(held, rests) }
	},

	/**
	 * The standing links whose service was last told otherwise than they are to stand now, oldest first.
	 * One that is over (`over`) is never among them: it waits to be revoked, and is not to be heard again.
	 */
	untold: (now: number, take: number): ReadonlyArray<UntoldLink> => {
		const atLimit = new Map<string, boolean>()
		const isStopped = (bot: string): boolean => {
			const is = atLimit.get(bot) ?? stopped(bot, now)
			atLimit.set(bot, is)
			return is
		}
		return rows(
			sql,
			Standing,
			`SELECT id, bot, person, sender, held, (SELECT paused FROM bots WHERE bots.id = bot_chat_channels.bot) AS paused
			FROM bot_chat_channels WHERE revoked_at IS NULL AND ${DOES_WORK("bot_chat_channels.person")}
				AND ${LINKED_TO.bot_chat_channels} ORDER BY created_at, id`,
		)
			.flatMap(({ held, paused, ...link }): ReadonlyArray<UntoldLink> => {
				const rests = paused === 1 ? "paused" : isStopped(link.bot) ? "limit" : null
				return isUntold(held === 1, rests) ? [{ ...link, rests }] : []
			})
			.slice(0, take)
	},

	/** The service was told that a link rests, or goes on. */
	told: (id: string, rests: boolean): void => {
		sql.run("UPDATE bot_chat_channels SET held = ? WHERE id = ?", rests ? 1 : 0, id)
	},

	/** One by its channel, for whoever it is: the server revokes it. */
	get: (id: string): ChatLink | undefined =>
		rows(
			sql,
			ChatLink,
			`SELECT ${COLUMNS} FROM bot_chat_channels WHERE id = ? AND revoked_at IS NULL`,
			id,
		)[0],

	/** A channel was bound for a person: kept once, one at a time for a bot and a person. */
	made: (
		link: {
			readonly id: string
			readonly bot: string
			readonly person: string
			readonly type: string
			readonly sender: string
			readonly path: string
			readonly application: string
			readonly team: string
		},
		at: number,
	): void => {
		const person = emailOf(link.person)
		if (
			rows(
				sql,
				Schema.Struct({ one: Schema.Int }),
				"SELECT 1 AS one FROM bot_chat_channels WHERE bot = ? AND person = ? AND revoked_at IS NULL",
				link.bot,
				person,
			).length > 0
		) {
			throw refusal("NameTaken", "You have a chat app linked to this bot: take it away first.")
		}
		sql.run(
			`INSERT INTO bot_chat_channels (id, bot, person, type, sender, path, application, team, created_at)
			VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
			link.id,
			link.bot,
			person,
			link.type,
			link.sender,
			link.path,
			link.application,
			link.team,
			at,
		)
	},

	/** Links still standing that are over, as `linksOver` has it: the server revokes each. */
	over: (take: number): ReadonlyArray<string> => linksOver(sql, "bot_chat_channels", take),

	/** A link was taken away. */
	revoked: (id: string, at: number): void => {
		sql.run(
			"UPDATE bot_chat_channels SET revoked_at = ? WHERE id = ? AND revoked_at IS NULL",
			at,
			id,
		)
	},
})
export type BotChatChannels = ReturnType<typeof makeBotChatChannels>
