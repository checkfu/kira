import { Command, Component, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { Effect, Schema } from "effect"
import { Button } from "./Button.ts"
import { sx } from "./Sx.ts"
import { color, font, space, corner, elevation } from "./tokens.stylex.ts"

const Message = UiSchema.TaggedEnum({
	ClickedCopy: {},
	CompletedCopy: { attempt: Schema.Number, copied: Schema.Boolean },
	CompletedFeedbackDelay: { attempt: Schema.Number },
})

class WriteClipboard extends Command.Service<WriteClipboard>()("uicontext/WriteClipboard", {
	args: { value: Schema.String, attempt: Schema.Number },
	success: Message,
	mode: "switch",
}) {
	static readonly layer = this.toLayer(({ value, attempt }) =>
		Effect.tryPromise({
			try: () => navigator.clipboard.writeText(value),
			catch: () => "ClipboardUnavailable" as const,
		}).pipe(
			Effect.match({
				onSuccess: () => Message.CompletedCopy({ attempt, copied: true }),
				onFailure: () => Message.CompletedCopy({ attempt, copied: false }),
			}),
		),
	)
}

const WaitForFeedback = Command.make(
	"uicontext/WaitForCopyFeedback",
	{ args: { attempt: Schema.Number }, mode: "switch" },
	({ attempt }) => Effect.sleep(1600).pipe(Effect.as(Message.CompletedFeedbackDelay({ attempt }))),
)

const styles = stylex.create({
	root: { display: "inline-flex", flexWrap: "wrap", alignItems: "center", gap: space.sm },
	// both labels share one cell, so the button keeps the width of the longer and nothing moves
	labels: { display: "inline-grid" },
	label: { gridRow: "1", gridColumn: "1", display: "inline-flex", alignItems: "center", justifyContent: "center", gap: space.xs },
	hidden: { visibility: "hidden" },
	check: { width: 12, height: 12, flexShrink: 0, color: color.success },
	stroke: { fill: "none", stroke: "currentColor", strokeWidth: 1.75, strokeLinecap: "round", strokeLinejoin: "round" },
	failed: { color: color.danger, fontSize: font.sm },
	// announced, not shown: the button itself says Copied
	sr: { position: "absolute", width: 1, height: 1, overflow: "hidden", clipPath: "inset(50%)", whiteSpace: "nowrap" },
})

export const CopyButton = Html.component({
	name: "CopyButton",
	props: Schema.Struct({
		/** The text that goes on the clipboard. */
		value: Schema.String,
		/** The button's visible text, such as "Copy". */
		label: Schema.String,
		/** A fuller name for assistive technology when several copy buttons share a label: "Copy API key". */
		accessibleName: Schema.optionalKey(Schema.String),
	}),
	model: Schema.Struct({
		attempt: Schema.Number,
		feedback: Schema.Literals(["idle", "copied", "failed"]),
	}),
	message: Message,
	restore: false,
}).make({
	init: () => ({ attempt: 0, feedback: "idle" }),
	update: {
		ClickedCopy: ($) => {
			const attempt = $.model.attempt + 1
			return $.evolve({ attempt, feedback: "idle" }).run(WriteClipboard.make({ value: $.props.value, attempt }))
		},
		CompletedCopy: ($, { attempt, copied }) =>
			attempt !== $.model.attempt ? $.model
				: copied ? $.evolve({ feedback: "copied" }).run(WaitForFeedback.make({ attempt }))
					: $.evolve({ feedback: "failed" }),
		CompletedFeedbackDelay: ($, { attempt }) =>
			attempt === $.model.attempt ? $.evolve({ feedback: "idle" }) : $.model,
	},
	view: (h, { feedback }) => {
		const copied = feedback === "copied"
		return h.span.attrs(sx(styles.root)).children(
			Button(h, { size: "sm", emphasis: "outline" })
				.attr("aria-label", h.props.accessibleName)
				.on("click", Message.ClickedCopy())
				.children(
					h.span.attrs(sx(styles.labels)).children(
						h.span.attrs({ "aria-hidden": copied ? "true" : undefined, ...sx(styles.label, copied && styles.hidden) }).children(h.props.label),
						h.span.attrs({ "aria-hidden": "true", ...sx(styles.label, !copied && styles.hidden) }).children(
							h.svg
								.attrs({ viewBox: "0 0 12 12", ...sx(styles.check) })
								.children(h.path.attrs({ d: "M2.5 6.25l2.25 2.25 4.75-5", ...sx(styles.stroke) })),
							"Copied",
						),
					),
				),
			h.span.attrs({ role: "status", ...sx(feedback === "failed" ? styles.failed : styles.sr) }).children(
				copied ? "Copied" : feedback === "failed" ? "Couldn't copy. Select the text and copy it." : "",
			),
		)
	},
}).pipe(Component.provide(WriteClipboard.layer))
