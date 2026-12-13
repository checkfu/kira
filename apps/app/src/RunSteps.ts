import type { TraceStep } from "@kira/board/Automations"
import * as stylex from "@stylexjs/stylex"
import { Cause, Option, Schema, Stream } from "effect"
import { AsyncResult } from "effect/reactivity"
import { Command, Subscription, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { Refused } from "@kira/board/Refused"
import { AutomationRunStepsOf, readFailed, RefreshRunSteps } from "./Kira.ts"
import { text } from "./text.stylex.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { color, font } from "./ui/uicontext/components/tokens.stylex.ts"

// A run's steps as Checkfu ran them, read through Kira: each step, what went wrong there, and what
// it gave back, with credentials hidden and long outputs cut.

const styles = stylex.create({
	root: { gridColumn: "1 / -1", display: "flex", flexDirection: "column", gap: 6, paddingBlock: 6 },
	step: { display: "flex", flexDirection: "column", gap: 2, margin: 0 },
	name: { fontSize: text.base, color: color.fg },
	failed: { fontSize: text.base, color: color.danger },
	output: {
		margin: 0,
		padding: 8,
		maxHeight: 160,
		overflow: "auto",
		fontFamily: font.mono,
		fontSize: font.xs,
		color: color.muted,
		backgroundColor: color.hover,
		borderRadius: 6,
		whiteSpace: "pre-wrap",
		overflowWrap: "anywhere",
	},
	muted: { margin: 0, fontSize: text.base, color: color.muted },
})

/** How often open steps of a run going read the host again. */
const FOLLOW_EVERY = "4 seconds"

/** What a step gave back, as text: a cut output is already text. */
const outputText = (output: TraceStep["output"]) =>
	typeof output === "string" ? output : JSON.stringify(output, null, 2)

const RunStepsMessage = UiSchema.TaggedEnum({ Ticked: { run: Schema.String }, Refreshed: {} })

export const RunSteps = Html.component({
	name: "RunSteps",
	props: Schema.Struct({
		run: Schema.String,
		/** queued, running or waiting: its steps are read again while it goes */
		going: Schema.Boolean,
	}),
	model: Schema.Struct({}),
	message: RunStepsMessage,
	queries: {
		trace: { query: AutomationRunStepsOf, args: ({ props }) => ({ run: props.run }) },
	},
}).make({
	init: () => ({}),
	// a run that ended is read once more when the workspace says it moved, and then left alone
	subscriptions: ($) =>
		$.props.going
			? [
					Subscription.make("follow-steps", $.props.run, (run) =>
						Stream.tick(FOLLOW_EVERY).pipe(
							Stream.drop(1),
							Stream.map(() => RunStepsMessage.Ticked({ run })),
						),
					),
				]
			: [],
	update: ($, message) =>
		RunStepsMessage.match(message, {
			Ticked: ({ run }) =>
				$.set($.model).run(
					RefreshRunSteps.make({ run }).pipe(Command.as(RunStepsMessage.Refreshed())),
				),
			Refreshed: () => $.model,
		}),
	view: (h) => {
		const trace = h.queries.trace
		const steps = Option.getOrUndefined(AsyncResult.value(trace))?.steps
		// refused, it says why: not started yet, or Checkfu not read just now
		const failure = AsyncResult.isFailure(trace)
			? Option.match(Cause.findErrorOption(trace.cause), {
					onNone: () => null,
					onSome: (error) => (Schema.is(Refused)(error) ? error.message : null),
				})
			: null
		return h.div.attrs({ role: "region", "aria-label": "Steps", ...sx(styles.root) }).children(
			steps === undefined
				? h.p
						.attrs(sx(styles.muted))
						.children(
							readFailed(trace) ? (failure ?? "Its steps couldn't be read.") : "Reading its steps…",
						)
				: steps.length === 0
					? h.p.attrs(sx(styles.muted)).children("No step has run yet.")
					: h.ol.attrs({ "aria-label": "Steps run" }).children(
							steps.map((step, at) =>
								h.li
									.key(`${at}:${step.step}`)
									.attrs(sx(styles.step))
									.children(
										h.span.attrs(sx(styles.name)).children(step.step),
										step.failed !== null &&
											h.span.attrs(sx(styles.failed)).children(`Failed: ${step.failed}`),
										step.output !== null &&
											h.pre.attrs(sx(styles.output)).children(outputText(step.output)),
									),
							),
						),
		)
	},
})
