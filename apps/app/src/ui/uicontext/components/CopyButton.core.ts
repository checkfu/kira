import { Command, Component, UiSchema } from "effect/ui"
import { Effect, Schema } from "effect"
import { Clipboard } from "./Clipboard.ts"
import { localeSource } from "./locale/key.ts"
import { themeSource } from "./theme/key.ts"

// A button that puts text on the clipboard and says so for a moment, with no view: the browser draws
// it in src/CopyButton.ts and a phone in src/native/CopyButton.ts. It writes to `Clipboard` (./Clipboard.ts).

export { clipboardLayer } from "./Clipboard.ts"

export const CopyButtonMessage = /* @__PURE__ */ UiSchema.TaggedEnum({
	ClickedCopy: {},
	CompletedCopy: { attempt: Schema.Finite, copied: Schema.Boolean },
	CompletedFeedbackDelay: { attempt: Schema.Finite },
})

/** Writes the text to the `Clipboard` below: the browser's by default, the phone's on Native. */
export const WriteClipboard = /* @__PURE__ */ Command.make(
	"uicontext/WriteClipboard",
	{ args: { value: Schema.String, attempt: Schema.Finite }, mode: "switch" },
	({ value, attempt }) =>
		Effect.gen(function* () {
			const clipboard = yield* Clipboard
			return yield* clipboard.write(value)
		}).pipe(
			Effect.match({
				onSuccess: () => CopyButtonMessage.CompletedCopy({ attempt, copied: true }),
				onFailure: () => CopyButtonMessage.CompletedCopy({ attempt, copied: false }),
			}),
		),
)

const WaitForFeedback = /* @__PURE__ */ Command.make(
	"uicontext/WaitForCopyFeedback",
	{ args: { attempt: Schema.Finite }, mode: "switch" },
	({ attempt }) =>
		Effect.sleep(1600).pipe(Effect.as(CopyButtonMessage.CompletedFeedbackDelay({ attempt }))),
)

export const CopyButtonProps = /* @__PURE__ */ Schema.Struct({
	/** The text that goes on the clipboard. */
	value: Schema.String,
	/** The button's visible text, such as "Copy". */
	label: Schema.String,
	/** A fuller name for assistive technology when several copy buttons share a label: "Copy API key". */
	accessibleName: Schema.optionalKey(Schema.String),
	/**
	 * "outline" by default; "ghost" as a bar's other word buttons, such as a doc's Comments; "quiet"
	 * for a short, small-lettered ghost among other facts, such as a turn's footer
	 */
	emphasis: Schema.optionalKey(Schema.Literals(["outline", "ghost", "quiet"])),
	/** a square button with a copy glyph, for a row with no room for words; `label` names it and shows on hover */
	iconOnly: Schema.optionalKey(Schema.Boolean),
	/** with `iconOnly`, the glyph: "link" for an address, "copy" by default */
	glyph: Schema.optionalKey(Schema.Literals(["copy", "link"])),
	/** with `iconOnly`, a round outlined button, beside a record's other round buttons in its page's bar */
	round: Schema.optionalKey(Schema.Boolean),
})

const CopyButtonDefinition = /* @__PURE__ */ Component.define({
	name: "CopyButton",
	props: CopyButtonProps,
	model: Schema.Struct({
		attempt: Schema.Finite,
		feedback: Schema.Literals(["idle", "copied", "failed"]),
	}),
	message: CopyButtonMessage,
	reads: { locale: localeSource, theme: themeSource },
	restore: false,
})

/**
 * Copies on a press, says "Copied" for a moment, or says it couldn't. Only the latest press counts,
 * so a quick second press restarts the moment. Hosts finish it with `Html.component(CopyButtonLogic)`
 * or `Native.component(CopyButtonLogic)`.
 */
export const CopyButtonLogic = /* @__PURE__ */ CopyButtonDefinition.logic({
	init: () => ({ attempt: 0, feedback: "idle" as const }),
	update: ($, message) =>
		CopyButtonMessage.match(message, {
			ClickedCopy: () => {
				const attempt = $.model.attempt + 1
				return $.evolve({ attempt, feedback: "idle" }).run(
					WriteClipboard.make({ value: $.props.value, attempt }),
				)
			},
			CompletedCopy: ({ attempt, copied }) =>
				attempt !== $.model.attempt
					? $.model
					: copied
						? $.evolve({ feedback: "copied" }).run(WaitForFeedback.make({ attempt }))
						: $.evolve({ feedback: "failed" }),
			CompletedFeedbackDelay: ({ attempt }) =>
				attempt === $.model.attempt ? $.evolve({ feedback: "idle" }) : $.model,
		}),
})
