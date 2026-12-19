import { Schema } from "effect"
import { Component, UiSchema } from "effect/ui"
import type { View } from "effect/ui"
import { Html } from "effect/ui/html"

// A webhook address made before its automation's page is open: New automation makes the first one,
// then opens the page, which takes it and shows it the once. Kept in the tab while it is passed
// along, never in its history: Back and a reload find nothing here.

/** The address made, and the automation it is for; null once taken, or before any was made. */
const Made = Schema.NullOr(Schema.Struct({ automation: Schema.String, address: Schema.String }))
export type Made = typeof Made.Type

export const MadeAddressMessage = UiSchema.TaggedEnum({
	Made: { automation: Schema.String, address: Schema.String },
	Taken: { automation: Schema.String },
})

/** The identity the new page sends to and the automation's page reads, without the provider. */
export const MadeAddressKey = Component.sharedKey({
	name: "MadeAddress",
	schema: Made,
	message: MadeAddressMessage,
	receives: ["Made", "Taken"],
})

/** The `reads` entry: a page outside the shell (a story, a test stage) reads nothing and sends to none. */
export const madeAddressSource = { provider: MadeAddressKey, optional: true } as const

const MadeAddressOwner = Html.component({
	name: "MadeAddress",
	props: Schema.Struct({}),
	model: Schema.Struct({ made: Made }),
	message: MadeAddressMessage,
	shares: {
		key: MadeAddressKey,
		value: ({ model }) => model.made,
		schema: Made,
		receives: ["Made", "Taken"],
	},
	restore: false,
}).make({
	init: () => ({ made: null }),
	update: ($, message) =>
		MadeAddressMessage.match(message, {
			Made: ({ automation, address }) => $.evolve({ made: { automation, address } }),
			Taken: ({ automation }) =>
				$.model.made?.automation === automation ? $.evolve({ made: null }) : $.model,
		}),
})

/** Holds an address made for a page not open yet, for everything inside it. It draws nothing. */
export const MadeAddressProvider = <M, R = never>(
	h: Html.H<M>,
	options: { readonly key?: string; readonly view: () => View.Content<M, R> },
): View.Content<M, R> =>
	MadeAddressOwner(h, {
		...(options.key === undefined ? {} : { key: options.key }),
		props: {},
		view: () => options.view(),
	}) as View.Content<M, R>
