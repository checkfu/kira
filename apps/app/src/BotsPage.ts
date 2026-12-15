import { BotId } from "@kira/board/Bots"
import { isDay } from "@kira/board/Sessions"
import { Schema } from "effect"
import { keptDrawn } from "./Drawn.ts"
import { localeSource } from "./ui/uicontext/components/Locale.ts"
import { Head } from "effect/ui"
import { Html } from "effect/ui/html"
import { Changes, ChangesShown, ImportShown, RunShown, SessionShown } from "./bots/Changes.ts"
import { part } from "./bots/parts.ts"
import { Refused } from "./bots/Refused.ts"
import { Connections } from "./bots/Connections.ts"
import { Sessions } from "./bots/Sessions.ts"
import { ConnectedBots } from "./ConnectedBots.ts"
import { NoSuchPage } from "./NoSuchPage.ts"
import { Page, PageColumn } from "./ui/uicontext/components/AppFrame.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"

// The Bots app: what connected bots did, a day at a time, what was refused, and the apps
// connected as bots. Each screen is its own file under bots/, with its own reads and state;
// this file is which one the address asks for.

/** What the Bots app shows: the sessions, one session, or what was refused. */
export const BotsShows = Schema.Union([
	Schema.TaggedStruct("Sessions", {}),
	SessionShown,
	Schema.TaggedStruct("Refused", {}),
	/** the apps connected as bots, and their people's choices about each */
	Schema.TaggedStruct("Connected", {}),
	/** the outside servers a person gave their bots, and the tools on each */
	Schema.TaggedStruct("Connections", {}),
	ChangesShown,
	ImportShown,
	RunShown,
])
export type BotsShows = typeof BotsShows.Type

export const BotsPage = Html.component({
	name: "BotsPage",
	reads: { locale: localeSource },
	props: Schema.Struct({ shows: BotsShows }),
	model: Schema.Struct({}),
	message: Schema.Never,
}).make({
	init: () => ({}),
	// a screen with reads of its own names itself
	head: ({ props }) => (props.shows._tag === "Connected" ? [Head.title("Connected apps")] : []),
	update: ($) => $.model,
	view: keptDrawn((h) => {
		const shows = h.props.shows
		switch (shows._tag) {
			case "Sessions":
				return Sessions(h, { key: "sessions" })
			case "Refused":
				return Refused(h, { key: "refused" })
			case "Connections":
				return Connections(h, { key: "connections" })
			case "Connected":
				return Page(
					h,
					{ trail: [{ label: "Connected apps" }] },
					PageColumn(
						h,
						{ style: part.body },
						h.p
							.attrs(sx(part.lede))
							.children(
								"The apps you've connected as bots. Pause one and its calls are refused while it stays signed in; disconnect ends its access. What a bot you don't trust writes is marked as from outside.",
							),
						ConnectedBots(h, { key: "connected" }),
					),
				)
			case "Session":
				// asked for a bot or a day that can't be one, the page's read throws and draws nothing
				return Schema.is(BotId)(shows.bot) && isDay(shows.day)
					? Changes(h, { key: `changes:${JSON.stringify(shows)}`, props: { shows } })
					: NoSuchPage(h, { key: "no-such-session", props: { what: "session" } })
			default:
				// keyed by what it shows: a different session starts with nothing confirmed or run
				return Changes(h, { key: `changes:${JSON.stringify(shows)}`, props: { shows } })
		}
	}),
})
