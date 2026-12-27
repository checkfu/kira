import { Effect, Schema } from "effect"
import { reachedBy } from "./BotReach.ts"
import { hadBy } from "./Connections.ts"
import { emailOf, personOnly } from "./People.ts"
import type { People } from "./People.ts"
import { refusal } from "./Refused.ts"
import { any, Flag, rows } from "./Sql.ts"
import type { Sql } from "./Sql.ts"
import { Email, dayOf } from "./Values.ts"
import type { Actor } from "./Values.ts"

/** An external bot's id, made when its person allows it on the consent page. */
export const OutsideWhy = Schema.Literals(["untrusted", "holdsTool", "read"])
export type OutsideWhy = typeof OutsideWhy.Type

export const BotId = Schema.String.check(Schema.isPattern(/^agent_[0-9a-f]{32}$/u))

/** BOT_NAME_MOST: the longest a bot's or an app's name is. */
export const BOT_NAME_MOST = 200

/** Of a connection, under `c`: it works, may carry words from outside, and a tool of it is on. */
const MAY_BRING = `c.state = 'working' AND c.brings_outside = 1
	AND EXISTS (SELECT 1 FROM connection_tools t WHERE t.connection = c.id AND t.archived = 0 AND t.policy != 'off')`

/** The app's own name for itself ("Claude"), shown as "Ada via Claude". */
export const ClientName = Schema.String.check(
	Schema.isTrimmed(),
	Schema.isMinLength(1),
	Schema.isMaxLength(BOT_NAME_MOST),
)

/**
 * An app a person connected over MCP. It acts for that person, and only
 * while it is connected and they are still a member. kira does not run it.
 */
export const Bot = Schema.Struct({
	id: BotId,
	client: ClientName,
	owner: Email,
	connected: Schema.Boolean,
	connectedAt: Schema.Int,
	disconnectedAt: Schema.NullOr(Schema.Int),
	/** Paused by its person: every call is refused until they resume it. It stays signed in. */
	paused: Schema.Boolean,
	/** Whether it may change things. A read-only bot reads everything and may still post messages. */
	mayWrite: Schema.Boolean,
	/** Whether its person trusts this sign-in: what an untrusted bot writes is marked as from outside. */
	trusted: Schema.Boolean,
	/**
	 * Whether it may start a coding session for its person without their yes each
	 * time. Off, every start waits for them. Only the person sets it, never the bot.
	 */
	mayStartCode: Schema.Boolean,
	/** It is a key its person made for their scripts (ScriptKeys.ts), not an app that signed in. */
	script: Schema.optional(Schema.Boolean),
})
export type Bot = typeof Bot.Type

/**
 * A connected bot as every member may know it: enough to name it in a
 * message ("Claude · Ada's") and to show that name where it is named.
 * Nothing of what its person chose for it.
 */
export const BotName = Schema.Struct({
	id: BotId,
	client: ClientName,
	owner: Email,
	connectedAt: Schema.Int,
	/** its one name (`connectionName`); empty from a workspace from before */
	name: Schema.String.pipe(Schema.withDecodingDefaultKey(Effect.succeed(""))),
})
export type BotName = typeof BotName.Type

/** What a connection is named by: its app's name, its person, and when it was made. */
interface Connection {
	readonly id: string
	readonly client: string
	readonly owner: string
	readonly connectedAt: number
}

/**
 * A connected app's one name, the same at the door and on every page: the first of a person's
 * connections of an app is called by the app's name, each later one numbered in the order they
 * were made ("Claude Code 2"), connected now or not, so a name never moves to another.
 */
export const connectionName = (bots: ReadonlyArray<Connection>, bot: Connection): string => {
	const same = bots
		.filter(
			(each) => each.owner === bot.owner && each.client.toLowerCase() === bot.client.toLowerCase(),
		)
		.toSorted((a, b) => a.connectedAt - b.connectedAt || a.id.localeCompare(b.id))
	const at = same.findIndex((each) => each.id === bot.id)
	return at <= 0 ? bot.client : `${bot.client} ${at + 1}`
}

const NameRow = Schema.Struct({
	id: BotId,
	client: ClientName,
	owner: Email,
	connectedAt: Schema.Int,
	connected: Flag,
})

/** What a person chooses about their bot, on the consent page and after. */
export const BotChoice = Schema.Literals(["paused", "mayWrite", "trusted", "mayStartCode"])
export type BotChoice = typeof BotChoice.Type
const CHOICE_COLUMN = {
	paused: "paused",
	mayWrite: "may_write",
	trusted: "trusted",
	mayStartCode: "may_start_code",
} as const

/**
 * How a bot's person stands on trusting its sign-in, as the column keeps it. An app the person
 * connected through the consent page is the person working through a tool, so trusted is where it
 * starts: `Unsaid` (a sign-in from before this was the rule, never asked) reads as trusted, and
 * only `Withheld`, the person's own "do not trust it" in Connected apps, reads as not.
 */
const TRUST = { unsaid: 0, trusted: 1, withheld: 2 } as const
/** Trust as it is kept, once its person has said. */
export const trustOf = (to: boolean): number => (to ? TRUST.trusted : TRUST.withheld)
const Trust = Schema.Literals([TRUST.unsaid, TRUST.trusted, TRUST.withheld])

const Row = Schema.Struct({
	...Bot.fields,
	connected: Flag,
	paused: Flag,
	mayWrite: Flag,
	trusted: Trust,
	mayStartCode: Flag,
	script: Flag,
})
const ListedRow = Schema.Struct({ ...Row.fields, hasNoteHistory: Flag })
const shown = (row: typeof Row.Type): Bot => ({
	...row,
	connected: row.connected === 1,
	paused: row.paused === 1,
	mayWrite: row.mayWrite === 1,
	trusted: row.trusted !== TRUST.withheld,
	mayStartCode: row.mayStartCode === 1,
	script: row.script === 1,
})
const COLUMNS =
	"id, client, owner, connected, connected_at AS connectedAt, disconnected_at AS disconnectedAt, paused, may_write AS mayWrite, trusted, may_start_code AS mayStartCode, EXISTS (SELECT 1 FROM script_keys k WHERE k.bot = bots.id) AS script"

/**
 * Who is calling, as every change records it: a person, or a bot acting
 * for the person who connected it. The caller's identity comes from the
 * gate (Cloudflare Access and the door's sign-in), never from the request.
 */
export const actorOf = (
	member: string,
	bot: string | null,
	door: Actor["door"],
	at: number,
): Actor =>
	bot === null
		? { by: emailOf(member), kind: "person", for: emailOf(member), door, at }
		: { by: bot, kind: "agent", for: emailOf(member), door, at }

/**
 * Where a bot is, each state its own variant, read off its two columns here and nowhere else.
 *
 * - Connected: signed in, and it may act.
 * - Paused by its person: still signed in, but every call is refused and nothing wakes it.
 * - Disconnected: its access has ended for good. Whether it was paused no longer matters.
 */
export type BotLife =
	| { readonly _tag: "Connected" }
	| { readonly _tag: "Paused" }
	| { readonly _tag: "Disconnected"; readonly at: number | null }

export const botLifeOf = (bot: Pick<Bot, "connected" | "paused" | "disconnectedAt">): BotLife => {
	if (!bot.connected) {
		return { _tag: "Disconnected", at: bot.disconnectedAt }
	}
	return bot.paused ? { _tag: "Paused" } : { _tag: "Connected" }
}

/**
 * Why a bot can't run an automation now; null when it can. One reason, the first that holds: there
 * is none of that id, its sign-in ended, its person paused it, or it may only read.
 */
export type CannotRun = "Unknown" | "Disconnected" | "Paused" | "ReadOnly"
export const cannotRun = (
	bot: Pick<Bot, "connected" | "paused" | "disconnectedAt" | "mayWrite"> | undefined,
): CannotRun | null => {
	if (bot === undefined) {
		return "Unknown"
	}
	const life = botLifeOf(bot)
	if (life._tag !== "Connected") {
		return life._tag
	}
	return bot.mayWrite ? null : "ReadOnly"
}

/** Whether a bot may act now: there is one, signed in and not paused. */
export const mayActNow = (bot: Bot | undefined): boolean =>
	bot !== undefined && botLifeOf(bot)._tag === "Connected"

/**
 * The same, as a condition on a row of `bots` in a query: `of` is the name the query gives the
 * table, when it gives one. The one place the two columns are written out for a query.
 */
export const MAY_ACT_NOW = (of?: string): string => {
	const column = of === undefined ? "" : `${of}.`
	return `${column}connected = 1 AND ${column}paused = 0`
}

export const makeBots = (
	sql: Sql,
	people: People,
	/** Tells automations what its person did with a bot. */
	happened: (bot: string, event: "paused" | "disconnected", actor: Actor) => void = () => undefined,
) => {
	const get = (id: string): Bot | undefined => {
		const [row] = rows(sql, Row, `SELECT ${COLUMNS} FROM bots WHERE id = ?`, id)
		return row === undefined ? undefined : shown(row)
	}
	const marked = (bot: string, at: number): string | undefined =>
		rows(
			sql,
			Schema.Struct({ why: Schema.String }),
			"SELECT why FROM session_marks WHERE bot = ? AND day = ?",
			bot,
			dayOf(at),
		)[0]?.why
	/**
	 * Whether the bot holds a tool of a connection of its own whose words may come from outside (as
	 * one does unless its person said no), or of a program on its person's machine (BotPrograms.ts):
	 * what such a tool returns is outside words, so the bot acts as marked for as long as it holds
	 * one. Its agent cannot say when one was used. The workspace's apps it takes don't mark what it
	 * writes: they count for what it may do unasked (heardOutside).
	 */
	const readsOutside = (bot: string): boolean =>
		any(
			sql,
			`SELECT 1 FROM connections c WHERE c.owner = ? AND ${MAY_BRING}
			UNION ALL SELECT 1 FROM bot_programs p JOIN machines m ON m.id = p.machine JOIN hosted_bots h ON h.bot = p.bot
			WHERE p.bot = ? AND p.removed_at IS NULL AND p.tools <> '[]' AND m.revoked_at IS NULL
				AND json_extract(h.engine, '$.machine') = p.machine`,
			bot,
			bot,
		)
	/**
	 * Whether words from outside may have reached the bot that day, whatever its person trusts it
	 * with: it was handed some, or has an app that may bring some, its own or the workspace's.
	 */
	const heardOutside = (bot: string, at: number): boolean =>
		marked(bot, at) !== undefined ||
		readsOutside(bot) ||
		any(sql, `SELECT 1 FROM connections c WHERE ${hadBy("?1")} AND ${MAY_BRING}`, bot)
	/**
	 * Are these words from outside: whether what a bot writes for a member is marked so, and what it
	 * keeps refused. What it may do without a yes is `mayActUnasked`. See `admit` for each reason.
	 */
	const writesOutside = (bot: string, member: string, at: number): boolean => {
		const found = get(bot)
		return (
			found?.trusted !== true ||
			found.owner !== emailOf(member) ||
			marked(bot, at) !== undefined ||
			readsOutside(bot)
		)
	}
	/** A bot its person may change: theirs, and only by them, on a screen. */
	/**
	 * A teammate who chats with a bot its person shares, on a door key of their own that the host
	 * has made: in their chats the bot acts for them. Never its person's key, never theirs once the
	 * bot is unshared (the key goes with it).
	 */
	const teammateKeyed = (member: string, bot: string): boolean =>
		rows(
			sql,
			Schema.Struct({ one: Schema.Int }),
			`SELECT 1 AS one FROM hosted_bot_keys k JOIN hosted_bots h ON h.bot = k.bot
			JOIN bots b ON b.id = k.bot
			WHERE k.bot = ? AND k.person = ? AND k.key_digest IS NOT NULL AND ${reachedBy("k.person")}`,
			bot,
			emailOf(member),
		).length > 0
	const own = (id: string, actor: Actor): Bot => {
		const bot = get(id)
		if (bot === undefined) {
			throw refusal("NotFound")
		}
		if (bot.owner !== emailOf(actor.by)) {
			throw refusal("NotYours")
		}
		return bot
	}

	return {
		writesOutside,
		/**
		 * Connects an app for the person who allowed it. Only that person, on a
		 * screen; connecting again changes nothing. An id is used once: a
		 * disconnected bot stays disconnected, and the app signs in anew.
		 */
		connect: (
			id: string,
			client: string,
			actor: Actor,
			/** What the person chose on the consent page: by default it may write and is trusted. */
			choices: { readonly mayWrite?: boolean; readonly trusted?: boolean } = {},
		): Bot => {
			personOnly("ConnectBot", actor)
			if (!Schema.is(BotId)(id) || !Schema.is(ClientName)(client)) {
				throw refusal("BadInput")
			}
			const before = get(id)
			if (before !== undefined) {
				if (before.owner !== emailOf(actor.by)) {
					throw refusal("NotYours")
				}
				if (!before.connected) {
					throw refusal("IdTaken", "That bot was disconnected. Connect the app again.")
				}
				return before
			}
			if (!people.has(actor.by)) {
				throw refusal("NotAMember")
			}
			people.needs("member", actor)
			sql.run(
				"INSERT INTO bots (id, client, owner, connected, connected_at, may_write, trusted) VALUES (?, ?, ?, 1, ?, ?, ?)",
				id,
				client,
				emailOf(actor.by),
				actor.at,
				choices.mayWrite === false ? 0 : 1,
				choices.trusted === false ? TRUST.withheld : TRUST.trusted,
			)
			const connected = get(id)
			if (connected === undefined) {
				throw refusal("NotFound")
			}
			return connected
		},

		/** Ends a bot's access. Only its person; disconnecting again changes nothing. */
		disconnect: (id: string, actor: Actor): Bot => {
			personOnly("DisconnectBot", actor)
			const bot = own(id, actor)
			if (bot.connected) {
				sql.run("UPDATE bots SET connected = 0, disconnected_at = ? WHERE id = ?", actor.at, id)
				// it asks nothing more: the questions it left open are withdrawn, their commands erased
				sql.run(
					`UPDATE approvals SET state = 'withdrawn', input = NULL, shown = command, answered_at = ?
					WHERE bot = ? AND state = 'asked'`,
					actor.at,
					id,
				)
				// what its watches were waiting to start on goes: nothing is left of it to start
				sql.run(
					"DELETE FROM bot_watch_hits WHERE watch IN (SELECT id FROM bot_watches WHERE bot = ?)",
					id,
				)
				happened(id, "disconnected", actor)
			}
			return get(id) ?? bot
		},

		/** Gives a bot back the access `disconnect` ended, with its choices as they were. Only its person. */
		reconnect: (id: string, actor: Actor): void => {
			personOnly("DisconnectBot", actor)
			own(id, actor)
			sql.run("UPDATE bots SET connected = 1, disconnected_at = NULL WHERE id = ?", id)
		},

		/**
		 * Changes one of its person's choices: pause or resume it, let it write
		 * or only read, trust it or not. Only its person; it applies from the
		 * bot's next call.
		 */
		set: (id: string, choice: BotChoice, to: boolean, actor: Actor): Bot => {
			personOnly("ChangeBot", actor)
			const bot = own(id, actor)
			// trust has a third value: not trusting is the person's word, which reading `unsaid` as
			// trusted must not undo
			const stored = choice === "trusted" ? trustOf(to) : to ? 1 : 0
			sql.run(`UPDATE bots SET ${CHOICE_COLUMN[choice]} = ? WHERE id = ?`, stored, id)
			// a bot that lives here is asked for its mode instead: a page from before says it so
			if (choice === "trusted") {
				sql.run(
					`UPDATE hosted_bots SET mode = ?1, behind = 1, updated_at = MAX(updated_at, ?3)
					WHERE bot = ?2 AND (mode = 'free') <> (?1 = 'free')`,
					to ? "free" : "usual",
					id,
					actor.at,
				)
			}
			if (choice === "paused" && to && !bot.paused) {
				happened(id, "paused", actor)
			}
			return get(id) ?? bot
		},

		get,

		/** Whether a bot may act now: see `mayActNow`. */
		mayActNow: (id: string): boolean => mayActNow(get(id)),

		/**
		 * Marks a bot's session of that day as having been handed something
		 * from outside the team: once, with the first thing that did it. The
		 * door calls it before it answers with such a thing.
		 */
		mark: (bot: string, at: number, why: string): void => {
			sql.run(
				"INSERT OR IGNORE INTO session_marks (bot, day, at, why) VALUES (?, ?, ?, ?)",
				bot,
				dayOf(at),
				at,
				why,
			)
		},
		outsideWhy: (bot: string, member: string, at: number): OutsideWhy => {
			const found = get(bot)
			if (found === undefined || found.owner !== emailOf(member)) {
				return "read"
			}
			if (found.trusted !== true) {
				return "untrusted"
			}
			return marked(bot, at) === undefined && readsOutside(bot) ? "holdsTool" : "read"
		},
		/** What marked a bot's session of that day, if anything has. */
		marked,
		heardOutside,
		/**
		 * May it do this unasked: whether an agent goes ahead with what its person lets it do, or asks
		 * them first. Never one they don't trust, nor while words from outside may steer it, nor in a chat
		 * that somebody else woke.
		 */
		mayActUnasked: (actor: Actor): boolean =>
			actor.bare !== true &&
			actor.untrusted !== true &&
			actor.outside !== true &&
			!heardOutside(actor.by, actor.at),
		/** Every connected bot, by its name and person only, in the order they were connected. */
		names: (): ReadonlyArray<BotName> => {
			// numbered among every connection its person made of its app, gone ones too
			const all = rows(
				sql,
				NameRow,
				"SELECT id, client, owner, connected_at AS connectedAt, connected FROM bots ORDER BY connected_at, id",
			)
			return all.flatMap(({ connected, ...bot }) =>
				connected ? [{ ...bot, name: connectionName(all, bot) }] : [],
			)
		},
		/** A person's bots, newest first. */
		of: (owner: string): ReadonlyArray<Bot & { readonly hasNoteHistory: boolean }> =>
			rows(
				sql,
				ListedRow,
				`SELECT ${COLUMNS}, EXISTS (
					SELECT 1 FROM bot_note_history h WHERE h.bot = bots.id AND h.person = bots.owner
				) AS hasNoteHistory FROM bots WHERE owner = ? ORDER BY connected_at DESC, id`,
				emailOf(owner),
			).map((row) => ({ ...shown(row), hasNoteHistory: row.hasNoteHistory === 1 })),

		/**
		 * The gate's check on every call, reads included: the person is a
		 * member, and a bot is still connected and acts for its own person.
		 * Answers who the call is by; a non-member is NotAMember, a bot no longer
		 * signed in for its person is SignedOut.
		 */
		/**
		 * Whether an app's sign-in still stands: its person is in the workspace
		 * and the bot is connected for them. Paused is still signed in. The
		 * door asks this before every call: when it is false the app is
		 * answered 401 and its grant is ended, so it signs in again or stops.
		 */
		signedIn: (member: string, bot: string): boolean => {
			const found = get(bot)
			return (
				people.has(member) &&
				found !== undefined &&
				found.connected &&
				(found.owner === emailOf(member) || teammateKeyed(member, bot))
			)
		},

		admit: (member: string, bot: string | null, door: Actor["door"], at: number): Actor => {
			if (!people.has(member)) {
				throw refusal("NotAMember")
			}
			if (bot !== null) {
				const found = get(bot)
				const life = found === undefined ? undefined : botLifeOf(found)
				if (
					found === undefined ||
					life === undefined ||
					life._tag === "Disconnected" ||
					(found.owner !== emailOf(member) && !teammateKeyed(member, bot))
				) {
					throw refusal("SignedOut", "This app's sign-in has ended. Connect it again.")
				}
				// paused is not signed out: the app keeps its sign-in and is told to wait
				if (life._tag === "Paused") {
					throw refusal("Paused")
				}
			}
			const actor = actorOf(member, bot, door, at)
			// what a bot its person doesn't trust writes is marked as from outside, and so is
			// what a trusted one writes once its session today was handed something from outside
			if (bot === null) {
				return actor
			}
			// a teammate on a key of their own (a bot its person shares) is not its person: untrusted
			if (get(bot)?.trusted !== true || get(bot)?.owner !== emailOf(member)) {
				return { ...actor, outside: true, untrusted: true }
			}
			return marked(bot, at) === undefined && !readsOutside(bot)
				? actor
				: { ...actor, outside: true }
		},
	}
}
export type Bots = ReturnType<typeof makeBots>
