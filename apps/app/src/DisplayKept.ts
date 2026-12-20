import { ViewGrouping, ViewOrdering } from "@kira/board/Views"
import { Effect, Schema } from "effect"
import { AppCommand } from "./AppCommand.ts"
import { Kept } from "./Kept.ts"
import type { KeptValue } from "./Kept.ts"

// How a person shows the issue lists, kept by this browser for every list: the properties pressed
// off, the grouping and the order. A saved view has its own, and is not changed by this.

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
	/** the groups and parents folded in the list, so they are folded when it comes back */
	folded: Schema.Array(Schema.String).pipe(Schema.withDecodingDefaultKey(Effect.succeed([]))),
})
export type DisplayKept = typeof DisplayKept.Type

const DISPLAY: KeptValue<DisplayKept, null> = {
	key: "issues-display",
	where: "browser",
	as: Schema.fromJsonString(DisplayKept),
	otherwise: null,
}

/** Reads what this person kept, if they ever did. */
export class ReadDisplay extends AppCommand.Service<ReadDisplay>()("issues/ReadDisplay", {
	args: {},
	success: Schema.NullOr(DisplayKept),
}) {
	static readonly layer = this.toLayer(
		Effect.map(Effect.service(Kept), (kept) => () => kept.read(DISPLAY)),
	)
}

/** Keeps the choices for this person's next lists. */
export class KeepDisplay extends AppCommand.Service<KeepDisplay>()("issues/KeepDisplay", {
	args: { kept: DisplayKept },
}) {
	static readonly layer = this.toLayer(
		Effect.map(
			Effect.service(Kept),
			(store) =>
				({ kept }) =>
					store.keep(DISPLAY, kept),
		),
	)
}
