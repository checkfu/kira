import { Component } from "effect/ui"
import type { View } from "effect/ui"
import { Html } from "effect/ui/html"
import { Schema } from "effect"

// Beside: a page shown beside a list that isn't its own (an issue beside the inbox). The page is the
// same component it is at its own address, and its bar (`PageBar`) reads this to say where it stands:
// on a phone, where the list gives way to it, a way back to the list; and a link to its own address.

const BesideValue = /* @__PURE__ */ Schema.Struct({
	/** the list it stands beside: where the way back goes, and what it is called */
	back: Schema.Struct({ href: Schema.String, label: Schema.String }),
	/** its own address; null when it has none, or before it is known */
	own: Schema.NullOr(Schema.String),
})
export type Beside = typeof BesideValue.Type

/** The identity a page reads its place by, without importing the provider. */
export const BesideKey = /* @__PURE__ */ Component.sharedKey({
	name: "Beside",
	schema: BesideValue,
})

/** The `reads` entry of a page or a bar that stands beside a list at times. */
export const besideSource = { provider: BesideKey, optional: true } as const

const BesideOwner = /* @__PURE__ */ Html.component({
	name: "Beside",
	props: BesideValue,
	model: Schema.Struct({}),
	message: Schema.Never,
	shares: { key: BesideKey, value: ({ props }) => props, schema: BesideValue },
}).make({
	init: () => ({}),
	update: ($) => $.model,
	parts: ({ props }) => props,
})

/** Says to the page inside it which list it stands beside. It draws nothing of its own. */
export const BesideProvider = <M, R = never>(
	h: Html.H<M>,
	options: {
		readonly key?: string
		readonly props: Beside
		readonly view: () => View.Content<M, R>
	},
): View.Content<M, R> =>
	BesideOwner(h, {
		...(options.key === undefined ? {} : { key: options.key }),
		props: options.props,
		view: () => options.view(),
	}) as View.Content<M, R>
