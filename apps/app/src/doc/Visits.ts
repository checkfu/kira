import type { Html } from "effect/ui/html"
import { Effect, Option, Schema } from "effect"
import { Component, Mount } from "effect/ui"

// The docs and tables this person opened last, kept by this browser: what Docs' own page offers to
// go back to. A browser that refuses storage offers none.

const KEY = "docs-visited"

/** How many are kept: more than are shown, as one archived since is not. */
const KEPT = 20
/** How many Docs' page shows. */
export const VISITS_SHOWN = 6

/** Their ids, the latest first. */
export const Visited = Schema.Array(Schema.String)
const readVisited = Schema.decodeUnknownOption(Schema.fromJsonString(Visited))

const visited = (): ReadonlyArray<string> => {
	try {
		return Option.getOrElse(readVisited(localStorage.getItem(KEY)), () => [])
	} catch {
		return []
	}
}

/** What is kept once `id` is opened: it first, and once. */
export const withVisit = (before: ReadonlyArray<string>, id: string): ReadonlyArray<string> =>
	[id, ...before.filter((each) => each !== id)].slice(0, KEPT)

/** Reads what this browser keeps. */
export const ReadVisited = Mount.make("DocVisits.Read", {}, () => Effect.sync(visited))

const NoteVisit = Mount.make("DocVisits.Note", { args: { id: Schema.String } }, (_, { id }) =>
	Effect.sync(() => {
		try {
			localStorage.setItem(KEY, JSON.stringify(withVisit(visited(), id)))
		} catch {
			// private browsing: nothing is kept
		}
		return Component.noop
	}),
)

/** On a doc's or a table's page: opening it is a visit. It shows nothing. */
export const visitNoted = <M>(h: Html.H<M>, id: string) =>
	h.span.key(`visit:${id}`).attrs({ hidden: "" }).onMount(NoteVisit({ id }))
