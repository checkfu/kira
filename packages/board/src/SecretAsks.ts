import { Effect, Schema } from "effect"
import { BotId } from "./Bots.ts"
import type { HostedBots } from "./HostedBots.ts"
import { emailOf } from "./People.ts"
import { refusal } from "./Refused.ts"
import { checkedOwnSecret } from "./ProjectSecrets.ts"
import { checkedSecret, NewSecret } from "./SecretRefs.ts"
import type { Connection } from "./Connections.ts"
import { any, Flag, rows } from "./Sql.ts"
import type { Sql } from "./Sql.ts"
import type { Actor } from "./Values.ts"
import { personFor } from "./Values.ts"
import { workingIn } from "./WorkingIn.ts"

// A bot asking its person for a secret: the key to a service it needs, which only the person can
// give. The ask is words (what it is called, where it would be sent, how, and why the bot wants
// it); the value is never in it. The person gives the value to a card in the bot's chat, which
// sends it to the agent service by the ask's id (apps/server, AutomationSecretRoutes), so what is
// kept is what the card showed: a site named in the ask can't be swapped for another at Save. A
// person's secrets are theirs: who may use one stays as it is (AutomationSecrets.ts). One asked for as
// the bot's `own` goes in the bot's vault instead, for its commands (apps/server, BotSecretRoutes).

/** How many asks a person has open at once, across their bots: a retired one's are shown nowhere, and not counted. */
const SECRET_ASKS_MOST = 10
/** The longest reason a bot gives. */
export const WHY_MOST = 300

export const AskId = Schema.String.check(Schema.isPattern(/^ask_[0-9a-z_]{4,120}$/u))

/** An ask as its person is shown it, in a bot's chat. */
export const SecretAskShown = Schema.Struct({
	id: AskId,
	bot: BotId,
	...NewSecret.fields,
	why: Schema.String,
	askedAt: Schema.Int,
	/** the bot had read words from outside, or is one its person doesn't trust, when it asked */
	outside: Schema.Boolean,
	/** the connection of the bot's own the key is for, when it is for one: its address is that one's */
	connection: Schema.NullOr(Schema.String).pipe(
		Schema.withDecodingDefaultKey(Effect.succeed(null)),
	),
	/** to be the bot's own, which its commands use, sent to any address of the site's host */
	own: Schema.Boolean.pipe(Schema.withDecodingDefaultKey(Effect.succeed(false))),
})
export type SecretAskShown = typeof SecretAskShown.Type

const Row = Schema.Struct({
	id: AskId,
	bot: BotId,
	person: Schema.String,
	...NewSecret.fields,
	why: Schema.String,
	askedAt: Schema.Int,
	outside: Flag,
	connection: Schema.NullOr(Schema.String),
	own: Flag,
})

const SELECT = `SELECT id, bot, person, name, site, header, before, why, asked_at AS askedAt, outside, connection, own
	FROM secret_asks`

/** Whose an ask was, what for, and what its person said to it; null while it is open. */
const Before = Schema.Struct({
	bot: Schema.String,
	person: Schema.String,
	name: Schema.String,
	ended: Schema.NullOr(Schema.Literals(["saved", "declined"])),
})

/** What a bot asks for. */
export const NewSecretAsk = Schema.Struct({
	id: AskId,
	secret: NewSecret,
	why: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(WHY_MOST)),
	/** one of the bot's own connections: then the address is its, whatever address the bot gave */
	connection: Schema.optional(Schema.String),
	/** for the bot's own commands, not its person's automations */
	own: Schema.optional(Schema.Boolean),
})
export type NewSecretAsk = typeof NewSecretAsk.Type

const shown = ({ person: _person, outside, own, ...ask }: typeof Row.Type): SecretAskShown => ({
	...ask,
	outside: outside === 1,
	own: own === 1,
})

/** A secret to keep, and the connection it is for or the bot whose own it is, if it was asked for as one. */
interface ToSave {
	readonly secret: NewSecret
	readonly connection: string | null
	readonly ownOf: string | null
}

export const makeSecretAsks = (
	sql: Sql,
	hosted: Pick<HostedBots, "get">,
	/** a connection as it is now, by id */
	connectionOf: (id: string) => Pick<Connection, "id" | "owner" | "server" | "state"> | undefined,
	/** moves the workspace's pulse: the chat an ask is in waits from now, or no longer does */
	beat: () => void,
) => {
	const open = (id: string) => rows(sql, Row, `${SELECT} WHERE id = ? AND ended_at IS NULL`, id)[0]

	/** The person a bot of kira's acts for in the ask: its own person, and only it. */
	const personOf = (bot: string, actor: Actor): string => {
		const found = hosted.get(bot)
		if (found === undefined) {
			throw refusal("NotFound")
		}
		if (!(actor.kind === "agent" && actor.by === bot && actor.for === found.owner)) {
			throw refusal(actor.kind === "agent" ? "PeopleOnly" : "NotYours")
		}
		return found.owner
	}

	/** An ask of this person's, open; or why not. */
	const ownOpen = (id: string, actor: Actor) => {
		const found = open(id)
		if (found === undefined || found.person !== emailOf(personFor(actor))) {
			throw refusal("NotFound", "There's no such open request for a secret.")
		}
		if (actor.kind !== "person") {
			throw refusal("PeopleOnly")
		}
		return found
	}

	return {
		/**
		 * A bot asks its person for a secret. Answers the ask, or `saved` where they already have
		 * one of that name (nothing to ask). Asked again while open, it answers the open one; asked for
		 * another use while open, it is refused. The same id again once its person answered is that answer.
		 */
		ask: (
			given: NewSecretAsk,
			bot: string,
			actor: Actor,
		):
			| { readonly ask: SecretAskShown }
			| { readonly saved: true }
			| { readonly answered: "saved" | "declined" } => {
			const person = personOf(bot, actor)
			if (!Schema.is(NewSecretAsk)(given)) {
				throw refusal(
					"BadInput",
					"A secret's name is capital letters, digits and _, and why is a sentence.",
				)
			}
			const own = given.own === true
			if (own && given.connection !== undefined) {
				throw refusal(
					"BadInput",
					"A connection's key is the connection's: ask for that, or for one of your own, not both.",
				)
			}
			// for one of the bot's own connections: where the key goes is that connection's address,
			// whatever the bot says, and the connection must be the bot's and still there
			const target = given.connection === undefined ? undefined : connectionOf(given.connection)
			if (
				given.connection !== undefined &&
				(target === undefined || target.owner !== bot || target.state === "disconnected")
			) {
				throw refusal("NotFound", "That isn't one of your connections.")
			}
			const made = own
				? checkedOwnSecret(given.secret)
				: checkedSecret(
						target === undefined ? given.secret : { ...given.secret, site: target.server },
					)
			if ("why" in made) {
				throw refusal("BadInput", made.why)
			}
			return sql.atomically(() => {
				if (
					given.connection === undefined &&
					!own &&
					any(
						sql,
						"SELECT 1 FROM automation_secrets WHERE owner = ? AND name = ?",
						person,
						made.secret.name,
					)
				) {
					return { saved: true as const }
				}
				const [before] = rows(
					sql,
					Before,
					"SELECT bot, person, name, ended FROM secret_asks WHERE id = ?",
					given.id,
				)
				if (
					before !== undefined &&
					(before.bot !== bot || before.person !== person || before.name !== made.secret.name)
				) {
					throw refusal("IdTaken")
				}
				if (before !== undefined && before.ended !== null) {
					return { answered: before.ended }
				}
				const standing = rows(
					sql,
					Row,
					`${SELECT} WHERE person = ? AND bot = ? AND name = ? AND ended_at IS NULL`,
					person,
					bot,
					made.secret.name,
				)[0]
				if (standing !== undefined) {
					// the open card would be saved as what it says, not as what is asked for now
					if ((standing.own === 1) !== own || standing.connection !== (given.connection ?? null)) {
						throw refusal(
							"NotAllowedHere",
							`Your person has an open card for ${made.secret.name} that is for something else: ${standing.own === 1 ? "a secret of your own" : standing.connection === null ? "their automations" : "one of your connections"}. Wait for their answer, or ask under another name.`,
						)
					}
					return { ask: shown(standing) }
				}
				const count = rows(
					sql,
					Schema.Struct({ count: Schema.Int }),
					`SELECT COUNT(*) AS count FROM secret_asks WHERE person = ? AND ended_at IS NULL
						AND bot IN (SELECT id FROM bots WHERE connected = 1)`,
					person,
				)[0]?.count
				if ((count ?? 0) >= SECRET_ASKS_MOST) {
					throw refusal("NotAllowedHere", "Your person has asks waiting: wait for them to answer.")
				}
				const outside = actor.outside === true || actor.untrusted === true
				sql.run(
					`INSERT INTO secret_asks (id, bot, person, name, site, header, before, why, asked_at, outside, connection, own, chat)
					VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
					given.id,
					bot,
					person,
					made.secret.name,
					made.secret.site,
					made.secret.header,
					made.secret.before,
					given.why,
					actor.at,
					outside ? 1 : 0,
					given.connection ?? null,
					own ? 1 : 0,
					workingIn(sql, bot, person) ?? null,
				)
				beat()
				return {
					ask: {
						id: given.id,
						bot,
						...made.secret,
						why: given.why,
						askedAt: actor.at,
						outside,
						connection: given.connection ?? null,
						own,
					},
				}
			})
		},

		/** The caller's open asks from one bot, oldest first. */
		of: (bot: string, actor: Actor): ReadonlyArray<SecretAskShown> =>
			rows(
				sql,
				Row,
				`${SELECT} WHERE person = ? AND bot = ? AND ended_at IS NULL ORDER BY asked_at, id`,
				emailOf(personFor(actor)),
				bot,
			).map(shown),

		/**
		 * What a person's Save stores for an ask: the secret as the ask named it, never as the card
		 * was sent back. People only.
		 */
		toSave: (id: string, actor: Actor): ToSave => {
			const found = ownOpen(id, actor)
			const secret = {
				name: found.name,
				site: found.site,
				header: found.header,
				before: found.before,
			}
			if (found.connection === null) {
				return { secret, connection: null, ownOf: found.own === 1 ? found.bot : null }
			}
			// for a connection: as it is now, not as it was when the bot asked. If it is gone, is
			// another bot's, or is at another address than the card showed, nothing is sent
			const now = connectionOf(found.connection)
			const same = now === undefined ? undefined : checkedSecret({ ...secret, site: now.server })
			if (
				now === undefined ||
				now.owner !== found.bot ||
				now.state === "disconnected" ||
				same === undefined ||
				"why" in same ||
				same.secret.site !== found.site
			) {
				throw refusal(
					"NotAllowedHere",
					"That connection has changed since the card was shown, so nothing was sent. Ask the bot again.",
				)
			}
			return { secret, connection: found.connection, ownOf: null }
		},

		/**
		 * The secret was kept: the ask is answered. One for the person's automations answers any other
		 * open one of that name too; a connection's key or a bot's own is that bot's alone.
		 */
		saved: (id: string, actor: Actor): void => {
			const found = ownOpen(id, actor)
			beat()
			if (found.connection !== null || found.own === 1) {
				sql.run("UPDATE secret_asks SET ended_at = ?, ended = 'saved' WHERE id = ?", actor.at, id)
				return
			}
			sql.run(
				"UPDATE secret_asks SET ended_at = ?, ended = 'saved' WHERE person = ? AND name = ? AND connection IS NULL AND own = 0 AND ended_at IS NULL",
				actor.at,
				found.person,
				found.name,
			)
		},

		/** Its person says no. The bot is told in its chat, by the page. */
		declined: (id: string, actor: Actor): SecretAskShown => {
			const found = ownOpen(id, actor)
			sql.run("UPDATE secret_asks SET ended_at = ?, ended = 'declined' WHERE id = ?", actor.at, id)
			beat()
			return shown(found)
		},
	}
}
