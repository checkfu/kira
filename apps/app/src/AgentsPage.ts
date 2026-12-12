import { Schema } from "effect"
import { Head } from "effect/ui"
import { Html } from "effect/ui/html"
import { Changes, ChangesShown, ImportShown, SessionShown } from "./agents/Changes.ts"
import { part } from "./agents/parts.ts"
import { Refused } from "./agents/Refused.ts"
import { Sessions } from "./agents/Sessions.ts"
import { ConnectedAgents } from "./ConnectedAgents.ts"
import { Page, PageColumn } from "./ui/uicontext/components/AppFrame.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"

// The Agents app: what connected agents did, a day at a time, what was refused, and the apps
// connected as agents. Each screen is its own file under agents/, with its own reads and state;
// this file is which one the address asks for.

/** What the Agents app shows: the sessions, one session, or what was refused. */
export const AgentsShows = Schema.Union([
	Schema.TaggedStruct("Sessions", {}),
	SessionShown,
	Schema.TaggedStruct("Refused", {}),
	/** the apps connected as agents, and their people's choices about each */
	Schema.TaggedStruct("Connected", {}),
	ChangesShown,
	ImportShown,
])
export type AgentsShows = typeof AgentsShows.Type

export const AgentsPage = Html.component({
	name: "AgentsPage",
	props: Schema.Struct({ shows: AgentsShows }),
	model: Schema.Struct({}),
	message: Schema.Never,
}).make({
	init: () => ({}),
	// a screen with reads of its own names itself
	head: ({ props }) => (props.shows._tag === "Connected" ? [Head.title("Connected agents")] : []),
	update: ($) => $.model,
	view: (h) => {
		const shows = h.props.shows
		switch (shows._tag) {
			case "Sessions":
				return Sessions(h, { key: "sessions" })
			case "Refused":
				return Refused(h, { key: "refused" })
			case "Connected":
				return Page(
					h,
					{ trail: [{ label: "Connected" }] },
					PageColumn(
						h,
						{ style: part.body },
						h.p
							.attrs(sx(part.lede))
							.children(
								"The apps you've connected as agents. Pause one and its calls are refused while it stays signed in; disconnect ends its access. What an agent you don't trust writes is marked as from outside.",
							),
						ConnectedAgents(h, { key: "connected" }),
					),
				)
			default:
				// keyed by what it shows: a different session starts with nothing confirmed or run
				return Changes(h, { key: `changes:${JSON.stringify(shows)}`, props: { shows } })
		}
	},
})
