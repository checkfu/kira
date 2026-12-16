import { Schema } from "effect"
import { keptDrawn } from "./Drawn.ts"
import { localeSource } from "./ui/uicontext/components/Locale.ts"
import { Html } from "effect/ui/html"
import { Changes, ChangesShown, ImportShown, RunShown } from "./bots/Changes.ts"
import { Connections } from "./bots/Connections.ts"

// The Bots app: the connectors a person gave their bots, what an import or an automation's run
// brought in that still stands, and everything someone changed since a moment. Each screen is
// its own file under bots/, with its own reads and state; this file is which one the address asks for.

/** What the Bots app shows. */
const BotsShows = Schema.Union([
	/** the outside servers a person gave their bots, and the tools on each */
	Schema.TaggedStruct("Connectors", {}),
	ChangesShown,
	ImportShown,
	RunShown,
])
type BotsShows = typeof BotsShows.Type

export const BotsPage = Html.component({
	name: "BotsPage",
	reads: { locale: localeSource },
	props: Schema.Struct({ shows: BotsShows }),
	model: Schema.Struct({}),
	message: Schema.Never,
}).make({
	init: () => ({}),
	update: ($) => $.model,
	view: keptDrawn((h) => {
		const shows = h.props.shows
		switch (shows._tag) {
			case "Connectors":
				return Connections(h, { key: "connectors" })
			default:
				// keyed by what it shows: a different group starts with nothing confirmed or run
				return Changes(h, { key: `changes:${JSON.stringify(shows)}`, props: { shows } })
		}
	}),
})
