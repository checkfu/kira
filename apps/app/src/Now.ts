import { Clock, Schema, Stream } from "effect"
import { Component, Subscription, UiSchema } from "effect/ui"
import type { View } from "effect/ui"
import { Html } from "effect/ui/html"

// The time, for screens that say how long ago something was. One provider in the shell reads
// the clock and ticks; a screen reads it with `reads: { now: nowSource }` and `nowOf(h)`. So a
// view never asks the clock itself: it draws the same from the same model and reads, and every
// "5m ago" on the page moves on together.

/** How often the shared time moves on. Relative times are said to the minute. */
const EVERY = "20 seconds"

/** The time in milliseconds, or null before the clock was first read. */
const NowValue = Schema.NullOr(Schema.Int)

/** The identity screens read the time by, without importing the provider. */
export const NowKey = Component.sharedKey({ name: "Now", schema: NowValue })

/** The `reads` entry for the shell's clock: `reads: { now: nowSource }`. */
export const nowSource = { provider: NowKey, optional: true } as const

/** The shared time as a screen reads it: null before the first reading, or outside a provider. */
export const nowOf = (from: { readonly reads: { readonly now?: number | null | undefined } }) =>
	from.reads.now ?? null

const NowMessage = UiSchema.TaggedEnum({ Read: { at: Schema.Int } })

const NowOwner = Html.component({
	name: "Now",
	props: Schema.Struct({}),
	model: Schema.Struct({ at: NowValue }),
	message: NowMessage,
	shares: { key: NowKey, value: ({ model }) => model.at, schema: NowValue },
}).make({
	init: () => ({ at: null }),
	subscriptions: () => [
		// reads at once, then on every tick
		Subscription.make("clock", "now", () =>
			Stream.tick(EVERY).pipe(
				Stream.mapEffect(() => Clock.currentTimeMillis),
				Stream.map((at) => NowMessage.Read({ at: Math.floor(at) })),
			),
		),
	],
	update: ($, message) => NowMessage.match(message, { Read: ({ at }) => $.evolve({ at }) }),
	parts: (_, model) => model.at,
})

/** Shares the time with everything inside it. It draws nothing of its own. */
export const NowProvider = <M, R = never>(
	h: Html.H<M>,
	options: { readonly key?: string; readonly view: () => View.Content<M, R> },
): View.Content<M, R> =>
	NowOwner(h, {
		...(options.key === undefined ? {} : { key: options.key }),
		props: {},
		view: () => options.view(),
	}) as View.Content<M, R>
