import { Schema } from "effect"
import { BotId } from "./Bots.ts"
import type { HostedBots } from "./HostedBots.ts"
import { emailOf } from "./People.ts"
import { refusal } from "./Refused.ts"
import { checkedSecret, NewSecret } from "./SecretRefs.ts"
import { any, Flag, rows } from "./Sql.ts"
import type { Sql } from "./Sql.ts"
import type { Actor } from "./Values.ts"

// A bot asking its person for a secret: the key to a service it needs, which only the person can
// give. The ask is words (what it is called, where it would be sent, how, and why the bot wants
// it); the value is never in it. The person gives the value to a card in the bot's chat, which
// sends it to the agent service by the ask's id (apps/server, AutomationSecretRoutes), so what is
// kept is what the card showed: a site named in the ask can't be swapped for another at Save. A
// person's secrets are theirs: who may use one stays as it is (AutomationSecrets.ts).

/** How many asks a person has open at once, across their bots. */
export const SECRET_ASKS_MOST = 10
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
})

const SELECT = `SELECT id, bot, person, name, site, header, before, why, asked_at AS askedAt, outside
	FROM secret_asks`

/** What a bot asks for. */
export const NewSecretAsk = Schema.Struct({
	id: AskId,
	secret: NewSecret,
	why: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(WHY_MOST)),
})
export type NewSecretAsk = typeof NewSecretAsk.Type

const shown = ({ person: _person, outside, ...ask }: typeof Row.Type): SecretAskShown => ({
	...ask,
	outside: outside === 1,
})

export const makeSecretAsks = (sql: Sql, hosted: Pick<HostedBots, "get">) => {
	const open = (id: string) => rows(sql, Row, `${SELECT} WHERE id = ? AND ended_at IS NULL`, id)[0]

	/** The person a bot of Kira's acts for in the ask: its own person, and only it. */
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
		if (found === undefined || found.person !== emailOf(actor.for ?? actor.by)) {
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
		 * one of that name (nothing to ask). Asked again while open, it answers the open one.
		 */
		ask: (
			given: NewSecretAsk,
			bot: string,
			actor: Actor,
		): { readonly ask: SecretAskShown } | { readonly saved: true } => {
			const person = personOf(bot, actor)
			if (!Schema.is(NewSecretAsk)(given)) {
				throw refusal(
					"BadInput",
					"A secret's name is capital letters, digits and _, and why is a sentence.",
				)
			}
			const made = checkedSecret(given.secret)
			if ("why" in made) {
				throw refusal("BadInput", made.why)
			}
			return sql.atomically(() => {
				if (
					any(
						sql,
						"SELECT 1 FROM automation_secrets WHERE owner = ? AND name = ?",
						person,
						made.secret.name,
					)
				) {
					return { saved: true as const }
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
					return { ask: shown(standing) }
				}
				const count = rows(
					sql,
					Schema.Struct({ count: Schema.Int }),
					"SELECT COUNT(*) AS count FROM secret_asks WHERE person = ? AND ended_at IS NULL",
					person,
				)[0]?.count
				if ((count ?? 0) >= SECRET_ASKS_MOST) {
					throw refusal("NotAllowedHere", "Your person has asks waiting: wait for them to answer.")
				}
				const outside = actor.outside === true || actor.untrusted === true
				sql.run(
					`INSERT INTO secret_asks (id, bot, person, name, site, header, before, why, asked_at, outside)
					VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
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
				)
				return {
					ask: {
						id: given.id,
						bot,
						...made.secret,
						why: given.why,
						askedAt: actor.at,
						outside,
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
				emailOf(actor.for ?? actor.by),
				bot,
			).map(shown),

		/**
		 * What a person's Save stores for an ask: the secret as the ask named it, never as the card
		 * was sent back. People only.
		 */
		toSave: (id: string, actor: Actor): NewSecret => {
			const found = ownOpen(id, actor)
			return { name: found.name, site: found.site, header: found.header, before: found.before }
		},

		/** The secret was kept: the ask is answered, and so is any other open one of that name. */
		saved: (id: string, actor: Actor): void => {
			const found = ownOpen(id, actor)
			sql.run(
				"UPDATE secret_asks SET ended_at = ?, ended = 'saved' WHERE person = ? AND name = ? AND ended_at IS NULL",
				actor.at,
				found.person,
				found.name,
			)
		},

		/** Its person says no. The bot is told in its chat, by the page. */
		declined: (id: string, actor: Actor): SecretAskShown => {
			const found = ownOpen(id, actor)
			sql.run("UPDATE secret_asks SET ended_at = ?, ended = 'declined' WHERE id = ?", actor.at, id)
			return shown(found)
		},
	}
}
