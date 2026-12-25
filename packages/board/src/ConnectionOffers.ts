import { Schema } from "effect"
import { BotId } from "./Bots.ts"
import { canConnect, whyNot } from "./Catalog.ts"
import type { CatalogDetail } from "./Catalog.ts"
import { WORKSPACE } from "./Connections.ts"
import type { Connection, Connections } from "./Connections.ts"
import { webAddress } from "./FromWeb.ts"
import type { HostedBots } from "./HostedBots.ts"
import { emailOf } from "./People.ts"
import { refusal } from "./Refused.ts"
import { WHY_MOST } from "./SecretAsks.ts"
import { Flag, rows } from "./Sql.ts"
import type { Sql } from "./Sql.ts"
import { Id, personFor } from "./Values.ts"
import type { Actor } from "./Values.ts"
import { workingIn } from "./WorkingIn.ts"

// A bot offering to use an app its person has not connected for it: a card in their chat with the
// app, the bot's reason, and Connect or Not now. The offer connects nothing. Its person connects the
// app the usual way (signs in or gives its key, reads its tools and confirms them), and the offer
// only carries which bot takes it. It stays until those tools are confirmed, so a person who goes to
// the app's own page to sign in comes back to it.

/** How many of one bot's offers are open at once. */
export const OFFERS_OPEN = 3

export const OfferId = Schema.String.check(Schema.isPattern(/^offer_[0-9a-z_]{4,120}$/u))

/** An offer as its person is shown it, in the bot's chat. */
export const ConnectionOfferShown = Schema.Struct({
	id: OfferId,
	bot: BotId,
	/** the app of the agent service's list; null for a server by its address */
	app: Schema.NullOr(Schema.String),
	/** the app's name as that list has it, or the server's host: never the bot's word for it */
	name: Schema.String,
	/** the app's own site, or the server's whole address */
	address: Schema.String,
	why: Schema.String,
	at: Schema.Int,
	/** the bot had read words from outside, or is one its person doesn't trust, when it asked */
	outside: Schema.Boolean,
	/** the connection its person began for it, whose tools they have yet to confirm */
	connection: Schema.NullOr(Id),
	/** one the workspace has already, which this bot could take as it is */
	have: Schema.NullOr(Id),
})
export type ConnectionOfferShown = typeof ConnectionOfferShown.Type

const Row = Schema.Struct({
	id: OfferId,
	bot: BotId,
	person: Schema.String,
	chat: Schema.NullOr(Schema.String),
	app: Schema.NullOr(Schema.String),
	name: Schema.String,
	address: Schema.String,
	why: Schema.String,
	at: Schema.Int,
	outside: Flag,
	connection: Schema.NullOr(Id),
	ended: Schema.NullOr(Schema.Literals(["connected", "declined"])),
})
type Row = typeof Row.Type

const SELECT = `SELECT id, bot, person, chat, app, name, address, why, asked_at AS at, outside, connection, ended
	FROM connection_offers`

const Why = Schema.String.check(
	Schema.isTrimmed(),
	Schema.isMinLength(1),
	Schema.isMaxLength(WHY_MOST),
)

/** What a bot offers to use: an app of the agent service's list, or a server by its address. */
interface Offered {
	readonly app: string | null
	readonly name: string
	readonly address: string
}

/**
 * What an offer names, from what the bot sent: an app as the agent service lists it (`apps`, read
 * for this call), or a server at a public https address.
 */
export const offeredOf = (
	given: { readonly app?: string | undefined; readonly server?: string | undefined },
	apps: ReadonlyMap<string, CatalogDetail> | undefined,
): Offered => {
	if ((given.app === undefined) === (given.server === undefined)) {
		throw refusal("BadInput", "Name one: an app by its id, or a server by its address.")
	}
	if (given.server !== undefined) {
		const at = webAddress(given.server.trim(), { anyPort: true })
		if (at === undefined || at.href.length > 500) {
			throw refusal("BadInput", "A server is named by its public https address.")
		}
		return { app: null, name: at.hostname, address: at.href }
	}
	const app = given.app?.trim() ?? ""
	const entry = apps?.get(app)
	if (entry === undefined) {
		throw refusal(
			"NotFound",
			"No app of that id can be read just now. Find its id with get: catalog, and a word of its name.",
		)
	}
	if (!canConnect(entry.how)) {
		throw refusal("NotAllowedHere", whyNot(entry.how) ?? undefined)
	}
	return { app: entry.id, name: entry.name, address: entry.domain ?? entry.name }
}

/** An address as a browser writes it, so one typed without its last slash is the same. */
const written = (address: string) => (URL.canParse(address) ? new URL(address).href : address)

const stillOpen = (row: Row): Row => {
	if (row.ended !== null) {
		throw refusal("Changed", "This offer was answered already.")
	}
	return row
}

export const makeConnectionOffers = (
	sql: Sql,
	hosted: Pick<HostedBots, "get">,
	connections: Pick<Connections, "get" | "list" | "listForBot" | "attach">,
	/** moves the workspace's pulse: the chat an offer is in waits from now, or no longer does */
	beat: () => void,
) => {
	/** Whether a connection is to what was offered. */
	const isTo = (offered: Pick<Offered, "app" | "address">, connection: Connection): boolean =>
		connection.state !== "disconnected" &&
		(offered.app === null
			? written(connection.server) === offered.address
			: connection.catalogId === offered.app)

	/** One of the workspace's this person may have the bot take: a working one before the rest. */
	const haveOf = (row: Row): Connection | undefined => {
		const fit = connections
			.list(WORKSPACE)
			.filter(
				(each) =>
					isTo(row, each) && (each.ownAccount === null || emailOf(each.ownAccount) === row.person),
			)
		return fit.find((each) => each.state === "working") ?? fit[0]
	}

	/** An offer to this person, whatever became of it; or that there is none. */
	const own = (id: string, actor: Actor): Row => {
		const found = rows(sql, Row, `${SELECT} WHERE id = ?`, id)[0]
		if (found === undefined || found.person !== emailOf(personFor(actor))) {
			throw refusal("NotFound", "There's no such offer.")
		}
		if (actor.kind !== "person") {
			throw refusal("PeopleOnly")
		}
		return found
	}
	const link = (id: string, connection: Pick<Connection, "id" | "state">, at: number) =>
		sql.run(
			"UPDATE connection_offers SET connection = ?, ended = ?, ended_at = ? WHERE id = ?",
			connection.id,
			connection.state === "working" ? "connected" : null,
			connection.state === "working" ? at : null,
			id,
		)

	return {
		/**
		 * A bot offers to use an app. Answers what it was, and whether the card is up or the bot has
		 * the app already. Offered again while its card is up, it is that card.
		 */
		offer: (
			given: { readonly id: string; readonly why: string } & Offered,
			actor: Actor,
		): "offered" | "held" => {
			const bot = hosted.get(actor.by)
			if (actor.kind !== "agent" || bot === undefined) {
				throw refusal("NotAllowedHere", "Only a bot that lives in kira offers to use an app.")
			}
			if (actor.for !== bot.owner) {
				throw refusal("NotYours", "A bot offers this only to its own person.")
			}
			const why = given.why.trim()
			if (!Schema.is(Why)(why)) {
				throw refusal("BadInput", `Why is one to ${WHY_MOST} characters.`)
			}
			return sql.atomically(() => {
				if (connections.listForBot(bot.id).some((each) => isTo(given, each))) {
					return "held"
				}
				const before = rows(
					sql,
					Row,
					`${SELECT} WHERE bot = ? AND person = ? AND app IS ? AND address = ?`,
					bot.id,
					bot.owner,
					given.app,
					given.address,
				)
				if (before.some((each) => each.ended === null)) {
					return "offered"
				}
				const chat = workingIn(sql, bot.id, bot.owner) ?? null
				if (before.some((each) => each.ended === "declined" && each.chat === chat)) {
					throw refusal(
						"Changed",
						"Your person said no to this in this conversation: go on without it, and do not offer it again here.",
					)
				}
				const open = rows(
					sql,
					Schema.Struct({ id: OfferId }),
					"SELECT id FROM connection_offers WHERE bot = ? AND person = ? AND ended IS NULL",
					bot.id,
					bot.owner,
				).length
				if (open >= OFFERS_OPEN) {
					throw refusal(
						"TooMany",
						`${OFFERS_OPEN} of your offers wait for your person: let them answer one first.`,
					)
				}
				sql.run(
					`INSERT INTO connection_offers (id, bot, person, chat, app, name, address, why, asked_at, outside)
					VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
					given.id,
					bot.id,
					bot.owner,
					chat,
					given.app,
					given.name,
					given.address,
					why,
					actor.at,
					actor.outside === true || actor.untrusted === true ? 1 : 0,
				)
				beat()
				return "offered"
			})
		},

		/** The caller's open offers from one bot, oldest first. */
		of: (bot: string, actor: Actor): ReadonlyArray<ConnectionOfferShown> =>
			rows(
				sql,
				Row,
				`${SELECT} WHERE bot = ? AND person = ? AND ended IS NULL ORDER BY asked_at, id`,
				bot,
				emailOf(personFor(actor)),
			).map((row) => {
				const { person: _person, chat: _chat, ended: _ended, outside, connection, ...offer } = row
				// one its person began and then disconnected is not begun any more
				const begun =
					connection !== null && connections.get(connection)?.state !== "disconnected"
						? connection
						: null
				return {
					...offer,
					outside: outside === 1,
					connection: begun,
					have: begun === null ? (haveOf(row)?.id ?? null) : null,
				}
			}),

		/**
		 * Its person began a connection for an offer: the bot takes it, and the card stays until the
		 * tools are confirmed. In one write with the start, so neither is there without the other.
		 */
		begun: (id: string, connection: Connection, actor: Actor, key: string): void => {
			const found = own(id, actor)
			if (found.connection === connection.id) {
				return
			}
			stillOpen(found)
			link(id, connections.attach(connection.id, found.bot, true, actor, `${key}:take`), actor.at)
		},

		/** Its person has the bot take the one the workspace has already. */
		take: (id: string, actor: Actor, key: string): Connection =>
			sql.atomically(() => {
				const found = own(id, actor)
				const taken = found.connection === null ? undefined : connections.get(found.connection)
				if (taken !== undefined && taken.state !== "disconnected") {
					return taken
				}
				const have = haveOf(stillOpen(found))
				if (have === undefined) {
					throw refusal("Changed", `The workspace has no ${found.name} connected now: connect it.`)
				}
				const now = connections.attach(have.id, found.bot, true, actor, key)
				link(id, now, actor.at)
				return now
			}),

		/** A connection's tools were confirmed: the offers it was begun for are done with. */
		confirmed: (connection: string, at: number): void => {
			sql.run(
				"UPDATE connection_offers SET ended = 'connected', ended_at = ? WHERE connection = ? AND ended IS NULL",
				at,
				connection,
			)
		},

		/** Its person says not now. The bot is told in its chat, by the page. */
		declined: (id: string, actor: Actor): void => {
			if (own(id, actor).ended === null) {
				sql.run(
					"UPDATE connection_offers SET ended = 'declined', ended_at = ? WHERE id = ?",
					actor.at,
					id,
				)
				beat()
			}
		},
	}
}
