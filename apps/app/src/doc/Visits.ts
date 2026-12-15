import type { Html } from "effect/ui/html"
import { Effect, Schema } from "effect"
import { Component, Mount } from "effect/ui"
import { Kept } from "../Kept.ts"
import type { KeptValue } from "../Kept.ts"

// The docs and tables this person opened last, kept by this browser: what Docs' own page offers to
// go back to.

/** How many are kept: more than are shown, as one archived since is not. */
const KEPT = 20
/** How many Docs' page shows. */
export const VISITS_SHOWN = 6

/** Their ids, the latest first. */
export const Visited = Schema.Array(Schema.String)
const VISITED: KeptValue<ReadonlyArray<string>, ReadonlyArray<string>> = {
	key: "docs-visited",
	where: "browser",
	as: Schema.fromJsonString(Visited),
	otherwise: [],
}

/** What is kept once `id` is opened: it first, and once. */
export const withVisit = (before: ReadonlyArray<string>, id: string): ReadonlyArray<string> =>
	[id, ...before.filter((each) => each !== id)].slice(0, KEPT)

/** Reads what this browser keeps. */
export const ReadVisited = Mount.make("DocVisits.Read", {}, () =>
	Effect.flatMap(Effect.service(Kept), (store) => store.read(VISITED)),
)

const NoteVisit = Mount.make("DocVisits.Note", { args: { id: Schema.String } }, (_, { id }) =>
	Effect.service(Kept).pipe(
		Effect.flatMap((store) =>
			Effect.flatMap(store.read(VISITED), (before) => store.keep(VISITED, withVisit(before, id))),
		),
		Effect.as(Component.noop),
	),
)

/** On a doc's or a table's page: opening it is a visit. It shows nothing. */
export const visitNoted = <M>(h: Html.H<M>, id: string) =>
	h.span.key(`visit:${id}`).attrs({ hidden: "" }).onMount(NoteVisit({ id }))
