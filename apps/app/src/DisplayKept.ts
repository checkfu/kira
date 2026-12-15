import { ViewGrouping, ViewOrdering } from "@kira/board/Views"
import { Command, Mount } from "effect/ui"
import { Effect, Schema } from "effect"

// How a person shows the issue lists, kept by this browser for every list: the properties pressed
// off, the grouping and the order. A saved view has its own, and is not changed by this. A browser
// that refuses storage just shows the lists as they start, and the choice holds on its page.

const KEY = "issues-display"

/** What is kept of a person's Display choices. */
export const DisplayKept = Schema.Struct({
	hidden: Schema.Array(Schema.String),
	grouping: Schema.NullOr(ViewGrouping),
	ordering: Schema.NullOr(ViewOrdering),
	/** kept since: a second grouping, whether sub-issues are listed, whether empty groups are drawn */
	subGrouping: Schema.NullOr(ViewGrouping).pipe(
		Schema.withDecodingDefaultKey(Effect.succeed(null)),
	),
	subIssues: Schema.Boolean.pipe(Schema.withDecodingDefaultKey(Effect.succeed(true))),
	emptyGroups: Schema.Boolean.pipe(Schema.withDecodingDefaultKey(Effect.succeed(false))),
})
export type DisplayKept = typeof DisplayKept.Type

const decode = Schema.decodeUnknownOption(DisplayKept)

/** Reads what this person kept, if they ever did. */
export const ReadDisplay = Mount.make("DisplayKept.Read", {}, () =>
	Effect.sync((): DisplayKept | null => {
		try {
			const text = localStorage.getItem(KEY)
			if (text === null) {
				return null
			}
			const read = decode(JSON.parse(text))
			return read._tag === "Some" ? read.value : null
		} catch {
			return null
		}
	}),
)

/** Keeps the choices for this person's next lists. */
export const KeepDisplay = Command.make(
	"issues/KeepDisplay",
	{ args: { kept: DisplayKept } },
	({ kept }) =>
		Effect.sync(() => {
			try {
				localStorage.setItem(KEY, JSON.stringify(kept))
			} catch {
				// private browsing: the choice holds on this page
			}
		}),
)
