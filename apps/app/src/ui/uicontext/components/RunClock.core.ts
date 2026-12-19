import { Component, Subscription, UiSchema } from "effect/ui"
import { Schema, Stream } from "effect"
import { localeSource } from "./locale/key.ts"
import { themeSource } from "./theme/key.ts"

// A run's clock: "Working · 12s" counts up each second from the time its host last gave, so it moves
// between the host's own, slower ticks. The browser draws it in TurnFooter.ts, a phone in
// native/TurnFooter.ts.

export const RunClockProps = /* @__PURE__ */ Schema.Struct({
	/** milliseconds the run has gone, as the host last measured */
	elapsed: Schema.Finite,
})
export type RunClockProps = typeof RunClockProps.Type

export const RunClockModel = /* @__PURE__ */ Schema.Struct({
	/** milliseconds counted here since the host's last measure */
	since: Schema.Finite,
})
export type RunClockModel = typeof RunClockModel.Type

export const RunClockMessage = /* @__PURE__ */ UiSchema.TaggedEnum({ Ticked: {}, Measured: {} })

/** How long the run has gone: the host's measure, plus the seconds counted since. */
export const runElapsed = (model: RunClockModel, props: RunClockProps) =>
	props.elapsed + model.since

const RunClockDefinition = /* @__PURE__ */ Component.define({
	name: "RunClock",
	props: RunClockProps,
	model: RunClockModel,
	message: RunClockMessage,
	reads: { locale: localeSource, theme: themeSource },
})

/** The clock with no view: hosts finish it with `Html.component(RunClockLogic)` or `Native.component(RunClockLogic)`. */
export const RunClockLogic = /* @__PURE__ */ RunClockDefinition.logic({
	init: () => ({ since: 0 }),
	update: ($, message) =>
		RunClockMessage.match(message, {
			Ticked: () => $.evolve({ since: $.model.since + 1000 }),
			// a new measure from the host starts the count again from it
			Measured: () => $.evolve({ since: 0 }),
		}),
	onPropsChange: (props, previous) =>
		props.elapsed !== previous.elapsed ? RunClockMessage.Measured() : undefined,
	subscriptions: () => [
		Subscription.make("run-clock", null, () =>
			Stream.tick("1 second").pipe(
				Stream.drop(1),
				Stream.map(() => RunClockMessage.Ticked()),
			),
		),
	],
})
