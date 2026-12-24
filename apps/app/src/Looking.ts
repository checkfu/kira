import { hasRole, LOOKS_ONLY } from "@kira/board/People"
import { Option, Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { Component } from "effect/ui"
import { Html } from "effect/ui/html"
import { GetMe, People, peopleOf } from "./Kira.ts"
import { InlineNotice } from "./ui/uicontext/components/InlineNotice.ts"

// Whether the reader may only look: a viewer. One provider in the shell reads their role; a screen
// reads it with `reads: { looking: lookingSource }` and `lookingOf(h)`, and leaves out what makes or
// changes something, or says why it takes nothing. The board refuses a viewer whatever a screen
// shows, in the same words.

const LookingKey = Component.sharedKey({ name: "Looking", schema: Schema.Boolean })

/** The `reads` entry for whether the reader may only look: `reads: { looking: lookingSource }`. */
export const lookingSource = { provider: LookingKey, optional: true } as const

/** Whether the reader may only look; no before their role is read, or outside a provider. */
export const lookingOf = (from: {
	readonly reads: { readonly looking?: boolean | undefined }
}): boolean => from.reads.looking === true

/** Why a composer takes nothing: a viewer's words, or null. */
export const lookingWords = (looking: boolean): string | null => (looking ? LOOKS_ONLY : null)

const LookingOwner = Html.component({
	name: "Looking",
	props: Schema.Struct({ looking: Schema.Boolean }),
	model: Schema.Struct({}),
	shares: { key: LookingKey, value: ({ props }) => props.looking, schema: Schema.Boolean },
}).make({ init: () => ({}), parts: () => null })

/** Reads the reader's role, and shares with its content whether they may only look. */
export const LookingProvider = Html.component({
	name: "LookingRole",
	model: Schema.Struct({}),
	slots: ["content"],
	queries: {
		me: { query: GetMe, args: () => ({}) },
		people: { query: People, args: () => ({}) },
	},
}).make({
	init: () => ({}),
	view: (h) => {
		const me = Option.getOrUndefined(AsyncResult.value(h.queries.me))?.email
		const role = peopleOf(h.queries.people).find((person) => person.email === me)?.role
		return LookingOwner(h, {
			key: "looking",
			props: { looking: role !== undefined && !hasRole(role, "member") },
			view: () => h.slots.content,
		})
	},
})

/** The line a viewer reads above every page; nothing for anyone else. */
export const LookingLine = Html.component({
	name: "LookingLine",
	model: Schema.Struct({}),
	reads: { looking: lookingSource },
}).make({
	init: () => ({}),
	view: (h) => h.div.children(lookingOf(h) && InlineNotice(h, { tone: "info", text: LOOKS_ONLY })),
})
