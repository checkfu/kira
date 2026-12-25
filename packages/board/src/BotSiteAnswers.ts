import { Option, Schema } from "effect"
import { MAY_ACT_NOW } from "./Bots.ts"
import { hostOf, readSites, saysOf } from "./BotSites.ts"
import type { Sites, SiteSays } from "./BotSites.ts"
import { rows } from "./Sql.ts"
import type { Sql } from "./Sql.ts"

// Holds a bot to its list of websites (BotSites.ts). A bot with a list has every page it asks for held
// by the agent service, and kira answers what the list settles: a page of a site it allows, or doesn't
// name, goes on; a blocked one is refused; one to ask about waits for the person.
//
// It holds for those alone. Searching, a command on its computer and what it does in its browser reach
// the web without naming a page kira could hold, and a page may send its reader on to another site.
// An agent on a person's own machine asks by that machine's rules: what it holds is theirs to answer,
// a page too.

/** The agent service's tool that reads a page: the call a list of sites answers. */
const READS_A_PAGE = "web_fetch"
const PageRead = Schema.fromJsonString(Schema.Struct({ url: Schema.String }))

/** kira's own answer to a held call; a refused one says why, to the bot. */
type SiteAnswer = { readonly _tag: "Allowed" } | { readonly _tag: "Blocked"; readonly why: string }

/** A bot's conversation that waits on something. */
interface WaitingChat {
	readonly chat: string
	readonly run: string
	readonly movedAt: number
}

export const makeBotSites = (sql: Sql) => {
	const listOf = (where: string, id: string): Sites | undefined =>
		rows(
			sql,
			Schema.Struct({ sites: Schema.String }),
			`SELECT h.sites FROM hosted_bots h ${where}`,
			id,
		).map(({ sites }) => Option.getOrUndefined(readSites(sites)))[0]
	return {
		/** What a bot's list says of a page; undefined for a bot that has none, as one connected from outside. */
		says: (bot: string, address: string): SiteSays | undefined => {
			const sites = listOf("WHERE h.bot = ?", bot)
			return sites === undefined ? undefined : saysOf(sites, address)
		},

		/**
		 * What kira answers a call held in a conversation by itself; undefined for one that is its
		 * person's: any but the reading of a page, and a page to ask about.
		 */
		answer: (
			chat: string,
			call: { readonly tool: string; readonly input: string },
		): SiteAnswer | undefined => {
			const sites =
				call.tool === READS_A_PAGE
					? listOf(
							"JOIN code_sessions s ON s.bot = h.bot WHERE s.id = ? AND s.machine IS NULL",
							chat,
						)
					: undefined
			if (sites === undefined) {
				return undefined
			}
			// the agent service cuts a long input: its address can't be made out, and it is asked about
			const page = Option.getOrUndefined(Schema.decodeOption(PageRead)(call.input))?.url ?? ""
			const says = saysOf(sites, page)
			return says === "ask"
				? undefined
				: says === "allow"
					? { _tag: "Allowed" }
					: {
							_tag: "Blocked",
							why: `Your person blocked ${hostOf(page) ?? "this website"} for you. Go on without it, and say so if you needed it: don't read it another way.`,
						}
		},

		/** The conversations of bots free to act that wait on something, the last to come to it first. */
		waiting: (): ReadonlyArray<WaitingChat> =>
			rows(
				sql,
				Schema.Struct({ chat: Schema.String, run: Schema.String, movedAt: Schema.Int }),
				`SELECT s.id AS chat, s.checkfu AS run, s.updated_at AS movedAt
				FROM code_sessions s JOIN bots b ON b.id = s.bot JOIN hosted_bots h ON h.bot = s.bot
				WHERE s.standing = 'waiting' AND s.checkfu IS NOT NULL AND s.machine IS NULL AND ${MAY_ACT_NOW("b")}
				ORDER BY s.updated_at DESC, s.id LIMIT 50`,
			),
	}
}
