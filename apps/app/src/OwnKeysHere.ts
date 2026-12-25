import type { Preferences } from "@kira/board/Preferences"
import { Option, Schema } from "effect"
import type { AsyncResult } from "effect/reactivity"
import { UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { PreferencesOf } from "./Kira.ts"
import type { OwnKeys } from "./ui/uicontext/components/OwnKeys.ts"
import { stillOpen } from "./StillOpen.ts"

// The keys the signed-in person changed, for whatever answers a shortcut or shows one: a component
// lists `preferences: ownKeysQuery` with its queries and reads them with `ownKeysOf($)`. Until they
// are read, and for someone who changed none, every shortcut has the app's own key.

/** The `queries` entry for the keys the person changed. */
export const ownKeysQuery = { query: PreferencesOf, args: () => ({}) } as const

/** The keys the person changed, from a component that lists `ownKeysQuery`. */
export const ownKeysOf = (from: {
	readonly queries: { readonly preferences: AsyncResult.AsyncResult<Preferences, unknown> }
}): OwnKeys | undefined => Option.getOrUndefined(stillOpen(from.queries.preferences))?.keys

/** Draws with the keys the person changed, for a view that is no component of its own: the shell's. */
export const WithOwnKeys = Html.component({
	name: "WithOwnKeys",
	model: Schema.Struct({}),
	message: UiSchema.TaggedEnum({ None: {} }),
	queries: { preferences: ownKeysQuery },
}).make({
	init: () => ({}),
	update: ($) => $.model,
	parts: ownKeysOf,
})
